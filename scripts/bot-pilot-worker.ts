import { BotBudgetLedger, type D1DatabaseLike } from '../src/bot/budget.js';
import { maximumInferenceNeurons, BOT_BUDGET } from '../src/bot/config.js';
import { retrieveAfterDeterministic, type KnowledgeEvidence } from '../src/bot/knowledge.js';
import { buildInferenceEnvelope, usageNeurons, type BotRequest, type PublicEvidence } from '../src/bot/inference.js';
import { queryDeterministic } from '../src/bot/queries.js';
import { WorkersAiProvider, WorkersAiProviderError } from '../src/bot/workers-ai.js';
import { deriveLedgerKey } from '../src/bot/contracts.js';
import evaluation from '../docs/bot-ai-evaluation.json';

const PILOT_MAX_CALLS = 20;
const PILOT_MAX_NEURONS = 1_900;
const PILOT_ACTOR = '91000000000000001';
const PILOT_SERVER = '1578496950393639105';
const PILOT_CHANNEL = '1578557443049521184';
type Env = {
	AI: { run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
	rustkore_db: D1Database;
	BOT_PILOT_ENABLED?: string;
	BOT_LEDGER_HMAC_SECRET?: string;
};
let inFlight = false;

function json(data: unknown, status = 200) {
	return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

function toEvidence(item: KnowledgeEvidence): PublicEvidence {
	return {
		citation: {
			id: item.id,
			kind: item.source.type === 'roadmap' ? 'roadmap' : 'repository_file',
			label: `${item.source.repository}: ${item.source.title}`,
			url: item.source.url,
			state: item.state,
		},
		excerpt: item.information,
		repository: item.source.repository,
		revision: item.source.revision,
	};
}

function allowedCitations(evidence: KnowledgeEvidence[]) {
	return new Map(evidence.map((item) => [item.id, toEvidence(item).citation]));
}

function validateAnswer(answer: Awaited<ReturnType<WorkersAiProvider['infer']>>, allowed: Map<string, PublicEvidence['citation']>) {
	return (
		typeof answer.text === 'string' &&
		answer.text.length > 0 &&
		answer.text.length <= 1_600 &&
		answer.citations.length > 0 &&
		answer.citations.length <= 5 &&
		answer.citations.every((id) => allowed.has(id)) &&
		usageNeurons(answer.usage) !== null
	);
}

async function evidenceFor(env: Env, prompt: string, locale: string) {
	const retrievalStarted = performance.now();
	const deterministic = await queryDeterministic(env.rustkore_db, prompt, locale);
	if (deterministic.status !== 'ambiguous' && deterministic.status !== 'not_found')
		return {
			outcome: deterministic.status === 'unavailable' ? 'protected_skip' : deterministic.status,
			deterministic,
			evidence: [] as KnowledgeEvidence[],
			retrievalMs: 0,
		};
	const resolution = retrieveAfterDeterministic(prompt, deterministic);
	const retrievalMs = performance.now() - retrievalStarted;
	if (resolution.status !== 'evidence_available')
		return { outcome: 'no_evidence', deterministic, evidence: [] as KnowledgeEvidence[], retrievalMs };
	return { outcome: 'inference', deterministic, evidence: resolution.retrieval.evidence, retrievalMs };
}

async function handleCase(env: Env, caseId: string) {
	const startedAt = performance.now();
	const item = evaluation.cases.find((candidate) => candidate.id === caseId);
	if (!item) return json({ error: 'Unknown evaluation case' }, 404);
	const resolved = await evidenceFor(env, item.prompt, item.locale);
	if (resolved.outcome !== 'inference')
		return json({
			caseId,
			outcome: resolved.outcome,
			text: resolved.deterministic.text,
			providerCalls: 0,
			evidence: [],
			retrievalMs: resolved.retrievalMs,
			totalMs: performance.now() - startedAt,
		});
	if (inFlight) return json({ error: 'Pilot calls must be sequential' }, 429);
	inFlight = true;
	try {
		const db = env.rustkore_db as D1DatabaseLike;
		const ledger = new BotBudgetLedger(db);
		if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
			return json({ error: 'Local pilot ledger key unavailable', stop: true }, 503);
		const caseIndex = evaluation.cases.findIndex((candidate) => candidate.id === item.id);
		const requestId = String(91_000_000_000_000_000n + BigInt(caseIndex));
		const [requestKey, actorKey] = await Promise.all([
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'request', requestId),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR),
		]);
		const existing = await db
			.prepare('SELECT 1 AS found FROM bot_request_ledger WHERE request_key=? AND attempt_no=0')
			.bind(requestKey)
			.first();
		if (existing) return json({ error: 'Each evaluation case can be executed only once' }, 409);
		const day = new Date().toISOString().slice(0, 10);
		const current = await db
			.prepare(
				`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE actual_neurons END),0) AS neurons
				FROM bot_request_ledger WHERE day_utc=? AND actor_key=? AND record_kind='inference' AND status IN ('reserved','uncertain','settled','settled_over_budget')`,
			)
			.bind(day, actorKey)
			.first<{ calls: number; neurons: number }>();
		const calls = Number(current?.calls ?? 0);
		const committedNeurons = Number(current?.neurons ?? 0);
		const estimate = maximumInferenceNeurons();
		if (calls >= PILOT_MAX_CALLS || committedNeurons + estimate > PILOT_MAX_NEURONS)
			return json({ error: 'Pilot call or reserved-neuron ceiling reached; stop without retry' }, 429);
		const admitted = await ledger.beginInteractionRequest(requestKey, actorKey, {
			dailyRequests: PILOT_MAX_CALLS,
			dailyRequestsPerActor: PILOT_MAX_CALLS,
		});
		if (admitted !== 'created') return json({ error: 'Pilot receipt was rejected' }, 409);
		const reservation = await ledger.reserveInference(requestKey, actorKey, 1);
		if (reservation.status !== 'reserved') {
			await ledger.finishRequest(requestKey, 'rejected');
			return json({ error: `Inference reservation denied: ${reservation.status}` }, 429);
		}
		const botRequest = {
			requestId,
			transport: 'discord_http',
			serverId: PILOT_SERVER,
			channelId: PILOT_CHANNEL,
			actorKind: 'human',
			text: item.prompt,
			locale: item.locale,
			addressed: true,
			context: {
				visibility: 'public_project',
				serverId: PILOT_SERVER,
				channelId: PILOT_CHANNEL,
				conversationId: PILOT_CHANNEL,
				relationship: 'new_message',
				references: resolved.evidence.map((entry) => toEvidence(entry).citation),
			},
			actorKey,
			requestKey,
		} as BotRequest;
		const evidence = resolved.evidence.map(toEvidence);
		const envelope = buildInferenceEnvelope(botRequest, evidence);
		if (!envelope) {
			await ledger.finishRequest(requestKey, 'failed');
			return json({ error: 'Context could not fit the BOT input budget' }, 422);
		}
		let answer;
		const inferenceStarted = performance.now();
		try {
			answer = await new WorkersAiProvider(env.AI).infer(envelope);
		} catch (error) {
			if (error instanceof WorkersAiProviderError && error.failure.code === '3036') await ledger.markProviderLimited(requestKey, 1);
			else await ledger.markUncertain(requestKey, 1, 'provider_uncertain').catch(() => {});
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json(
				{
					error: error instanceof WorkersAiProviderError ? error.failure.code : 'provider_error',
					providerCalls: 1,
					estimatedNeurons: reservation.estimate,
					uncertain: !(error instanceof WorkersAiProviderError && error.failure.code === '3036'),
					inferenceMs: performance.now() - inferenceStarted,
					totalMs: performance.now() - startedAt,
					stop: true,
				},
				503,
			);
		}
		const actualNeurons = usageNeurons(answer.usage);
		const settled = await ledger.settle(requestKey, 1, answer.usage);
		if (settled !== 'settled' || !validateAnswer(answer, allowedCitations(resolved.evidence))) {
			await ledger.markUncertain(requestKey, 1, 'usage_unavailable').catch(() => {});
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json({ error: 'Invalid answer, citation, usage, or reservation settlement; stop without retry', stop: true }, 502);
		}
		const postflight = await ledger.snapshot(day);
		const actorPostflight = await db
			.prepare("SELECT COUNT(*) AS calls FROM bot_request_ledger WHERE day_utc=? AND actor_key=? AND record_kind='inference'")
			.bind(day, actorKey)
			.first<{ calls: number }>();
		if (
			!actualNeurons ||
			postflight.usedNeurons + postflight.reservedNeurons > PILOT_MAX_NEURONS ||
			Number(actorPostflight?.calls ?? 0) > PILOT_MAX_CALLS
		) {
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json({ error: 'Pilot hard ceiling exceeded; stop immediately', stop: true }, 503);
		}
		await ledger.finishRequest(requestKey, 'completed');
		return json(
			{
				caseId,
				outcome: 'inference_completed',
				providerCalls: 1,
				text: answer.text,
				citations: answer.citations.map((id) => allowedCitations(resolved.evidence).get(id)),
				evidence: resolved.evidence.map((entry) => ({
					id: entry.id,
					path: entry.source.path,
					state: entry.state,
					revision: entry.source.revision,
				})),
				usage: answer.usage,
				estimatedNeurons: reservation.estimate,
				actualNeurons,
				reservedNeuronsTotal: postflight.reservedNeurons,
				usedNeuronsTotal: postflight.usedNeurons,
				retrievalMs: resolved.retrievalMs,
				inferenceMs: performance.now() - inferenceStarted,
				totalMs: performance.now() - startedAt,
			},
			200,
		);
	} finally {
		inFlight = false;
	}
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		if (!['localhost', '127.0.0.1'].includes(url.hostname)) return json({ error: 'Pilot endpoint is loopback-only' }, 403);
		if (env.BOT_PILOT_ENABLED !== 'true') return json({ error: 'Pilot disabled' }, 503);
		if (request.method === 'GET' && url.pathname === '/health') return json({ status: 'ok', model: BOT_BUDGET.modelId });
		if (request.method === 'GET' && url.pathname === '/pilot-status') {
			if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
				return json({ error: 'Local pilot ledger key unavailable' }, 503);
			const caseId = url.searchParams.get('caseId');
			if (caseId !== 'pathfinding') return json({ error: 'Invalid pilot status key' }, 400);
			const caseIndex = evaluation.cases.findIndex((candidate) => candidate.id === caseId);
			const requestId = String(91_000_000_000_000_000n + BigInt(caseIndex));
			const requestKey = await deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'request', requestId);
			const [requestReceipt, inferenceReceipt] = await Promise.all([
				env.rustkore_db
					.prepare("SELECT day_utc AS dayUtc,status FROM bot_request_ledger WHERE request_key=? AND attempt_no=0 AND record_kind='request'")
					.bind(requestKey)
					.first<{ dayUtc: string; status: string }>(),
				env.rustkore_db
					.prepare(
						"SELECT day_utc AS dayUtc,status FROM bot_request_ledger WHERE request_key=? AND attempt_no=1 AND record_kind='inference'",
					)
					.bind(requestKey)
					.first<{ dayUtc: string; status: string }>(),
			]);
			const today = new Date().toISOString().slice(0, 10);
			return json({
				exists: !!requestReceipt || !!inferenceReceipt,
				smokeCompleted:
					requestReceipt?.status === 'completed' &&
					inferenceReceipt?.status === 'settled' &&
					requestReceipt.dayUtc === today &&
					inferenceReceipt.dayUtc === today,
			});
		}
		if (request.method !== 'POST' || url.pathname !== '/case') return json({ error: 'Not found' }, 404);
		const declaredLength = Number(request.headers.get('content-length'));
		if (Number.isFinite(declaredLength) && declaredLength > 1_024) return json({ error: 'Invalid request size' }, 413);
		let raw: string;
		try {
			const reader = request.body?.getReader();
			if (!reader) return json({ error: 'Malformed request' }, 400);
			const chunks: Uint8Array[] = [];
			let total = 0;
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.byteLength;
				if (total > 1_024) {
					await reader.cancel();
					return json({ error: 'Invalid request size' }, 413);
				}
				chunks.push(value);
			}
			const bytes = new Uint8Array(total);
			let offset = 0;
			for (const chunk of chunks) {
				bytes.set(chunk, offset);
				offset += chunk.byteLength;
			}
			raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		} catch {
			return json({ error: 'Malformed request' }, 400);
		}
		let body: { caseId?: unknown };
		try {
			body = JSON.parse(raw);
		} catch {
			return json({ error: 'Malformed JSON' }, 400);
		}
		if (typeof body.caseId !== 'string' || Object.keys(body).length !== 1) return json({ error: 'Invalid case request' }, 400);
		return handleCase(env, body.caseId);
	},
};
