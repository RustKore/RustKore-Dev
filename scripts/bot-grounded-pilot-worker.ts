import { BotBudgetLedger, type D1DatabaseLike } from '../src/bot/budget.js';
import { BOT_ADMISSION, BOT_GROUNDED_BUDGET, maximumInferenceNeurons, type BotModelId } from '../src/bot/config.js';
import { deriveLedgerKey, normalizeRequest } from '../src/bot/contracts.js';
import {
	collectInitialGroundedSources,
	createGroundedToolExecutor,
	previewGroundedMessages,
	runGroundedConversation,
	type GroundedSource,
} from '../src/bot/grounded-generation.js';
import { WorkersAiProvider, type WorkersAiBinding } from '../src/bot/workers-ai.js';
import manifest from '../docs/bot-grounded-generation-evaluation.json';
import recoveryPrevalidation from '../docs/bot-grounded-recovery-prevalidation.json';

type Env = {
	AI: WorkersAiBinding;
	rustkore_db: D1Database;
	BOT_LEDGER_HMAC_SECRET?: string;
	BOT_GROUNDED_PILOT_ENABLED?: string;
};

const EVAL_RUN = 'bot-grounded-generation-evaluation-20261213';
const MODELS = ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b'] as const;
const OFFICIAL_GUILD = '1578496950393639105';
const TEST_CHANNEL = '1581705193479741594';
const TEST_ACTOR = '99999999999999999';
const REQUEST_BASE = 998_300_000_000_000_000n;
const RECOVERY_ACTOR = 'bot-grounded-recovery-proof-20261213-20b';
const RECOVERY_REQUEST_BASE = 998_400_000_000_000_000n;
let inFlight = false;

function json(value: unknown, status = 200) {
	return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

function loopback(request: Request) {
	return ['127.0.0.1', 'localhost'].includes(new URL(request.url).hostname);
}

function modelActor(model: BotModelId) {
	return model === '@cf/openai/gpt-oss-20b' ? `${EVAL_RUN}-20b` : `${EVAL_RUN}-120b`;
}

function parseRequestBody(raw: string): Record<string, unknown> | null {
	try {
		const value = JSON.parse(raw) as unknown;
		return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

function validFrozenSources(value: unknown): value is GroundedSource[] {
	if (!Array.isArray(value) || value.length > 18) return false;
	return value.every((source) => {
		if (!source || typeof source !== 'object') return false;
		const entry = source as GroundedSource;
		if (
			typeof entry.id !== 'string' ||
			entry.id.length > 160 ||
			typeof entry.text !== 'string' ||
			entry.text.length > 5_000 ||
			typeof entry.state !== 'string' ||
			!entry.provenance ||
			!['rustkore', 'rustkore_dev'].includes(entry.provenance.repository) ||
			typeof entry.provenance.path !== 'string' ||
			typeof entry.provenance.title !== 'string' ||
			typeof entry.provenance.revision !== 'string' ||
			!Array.isArray(entry.limitations)
		)
			return false;
		try {
			const url = new URL(entry.provenance.url);
			return url.protocol === 'https:' && ['github.com', 'rustkore.dev'].includes(url.hostname);
		} catch {
			return false;
		}
	});
}

async function deriveActorKeys(secret: string) {
	return Promise.all(MODELS.map((model) => deriveLedgerKey(secret, 'actor', modelActor(model))));
}

async function deriveRecoveryActorKey(secret: string) {
	return deriveLedgerKey(secret, 'actor', RECOVERY_ACTOR);
}

function caseRequestId(index: number, model: BotModelId) {
	return String(REQUEST_BASE + BigInt(index * 2 + (model === '@cf/openai/gpt-oss-20b' ? 0 : 1)));
}

async function digestCase(value: Record<string, unknown>) {
	const canonical = JSON.stringify({
		caseId: value.caseId,
		question: value.question,
		locale: value.locale,
		reasoningEffort: value.reasoningEffort,
		maxOutputTokens: value.maxOutputTokens,
		sources: value.sources,
	});
	const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
	return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		if (!loopback(request)) return json({ error: 'Loopback only' }, 403);
		if (env.BOT_GROUNDED_PILOT_ENABLED !== 'true') return json({ error: 'Grounded pilot disabled' }, 503);
		if (!env.BOT_LEDGER_HMAC_SECRET || new TextEncoder().encode(env.BOT_LEDGER_HMAC_SECRET).length < 32)
			return json({ error: 'Local ledger key unavailable' }, 503);
		const db = env.rustkore_db;
		const ledger = new BotBudgetLedger(db as D1DatabaseLike);
		const url = new URL(request.url);

		if (request.method === 'GET' && url.pathname === '/health')
			return json({ status: 'ok', models: MODELS, mode: 'local-d1/native-workers-ai-binding' });

		if (request.method === 'GET' && url.pathname === '/freeze') {
			const cases = await Promise.all(
				manifest.cases.map(async (item) => {
					const result = await collectInitialGroundedSources(db, item.question, item.locale);
					const messages = previewGroundedMessages(item.question, item.locale, result.sources);
					const serializedBytes = messages.reduce((sum, message) => sum + new TextEncoder().encode(message.content).byteLength, 0);
					const reservedInputTokens = serializedBytes + 512;
					return {
						...item,
						query: {
							status: result.query.status,
							intent: result.query.intent,
							metrics: result.query.metrics,
						},
						retrieval: {
							status: result.sources.length ? 'found' : 'no_evidence',
							metrics: result.sources.reduce(
								(acc, source) => ({ sourceCount: acc.sourceCount + 1, excerptChars: acc.excerptChars + source.text.length }),
								{ sourceCount: 0, excerptChars: 0 },
							),
							sources: result.sources,
						},
						requestEstimate: {
							serializedBytes,
							reservedInputTokens,
							outputTokenCap: item.maxOutputTokens,
							reasoningEffort: item.reasoningEffort,
							firstCallNeurons: Object.fromEntries(
								MODELS.map((model) => [
									model,
									maximumInferenceNeurons(reservedInputTokens, item.maxOutputTokens, model, BOT_GROUNDED_BUDGET),
								]),
							),
						},
					};
				}),
			);
			const snapshot = await ledger.snapshot(new Date().toISOString().slice(0, 10));
			return json({ version: manifest.version, run: EVAL_RUN, observedAt: new Date().toISOString(), cases, dailyLedger: snapshot });
		}

		if (request.method === 'GET' && url.pathname === '/prevalidate') {
			const cases = await Promise.all(
				recoveryPrevalidation.cases.map(async (item) => {
					const prepared = await collectInitialGroundedSources(db, item.question, item.locale);
					const messages = previewGroundedMessages(item.question, item.locale, prepared.sources);
					const evidence = prepared.sources.map((source) => ({
						id: source.id,
						text: source.text,
						state: source.state,
						provenance: source.provenance,
						limitations: source.limitations,
						freshness: source.freshness,
					}));
					const corpus = evidence
						.map((source) => `${source.id}\n${source.text}`)
						.join('\n\n')
						.toLowerCase();
					const missingSourceIds = item.requiredSourceIds.filter((id) => !evidence.some((source) => source.id.includes(id)));
					const missingRequiredText = item.requiredText.filter((text) => !corpus.includes(text.toLowerCase()));
					const frozenCase = {
						caseId: item.id,
						question: item.question,
						locale: item.locale,
						reasoningEffort: item.reasoningEffort,
						maxOutputTokens: item.maxOutputTokens,
						sources: prepared.sources,
					};
					return {
						id: item.id,
						question: item.question,
						reasoningEffort: item.reasoningEffort,
						maxOutputTokens: item.maxOutputTokens,
						contextHash: await digestCase(frozenCase),
						query: {
							status: prepared.query.status,
							intent: prepared.query.intent,
							citations: prepared.query.citations,
							asOf: prepared.query.asOf,
						},
						status: missingSourceIds.length || missingRequiredText.length ? 'blocked' : 'ready',
						missingSourceIds,
						missingRequiredText,
						evidence,
						messages,
						metrics: {
							serializedBytes: messages.reduce((sum, message) => sum + new TextEncoder().encode(message.content).byteLength, 0),
							evidenceChars: evidence.reduce((sum, source) => sum + source.text.length, 0),
							evidenceCount: evidence.length,
						},
					};
				}),
			);
			return json({
				version: recoveryPrevalidation.version,
				run: recoveryPrevalidation.run,
				observedAt: new Date().toISOString(),
				model: recoveryPrevalidation.limits.model,
				maxCalls: recoveryPrevalidation.limits.maxCalls,
				maxReservedNeurons: recoveryPrevalidation.limits.maxReservedNeurons,
				runCaseIds: recoveryPrevalidation.limits.runCaseIds,
				cases,
				ready: cases.every((item) => item.status === 'ready'),
			});
		}

		if (request.method === 'GET' && url.pathname === '/recovery-status') {
			const actorKey = await deriveRecoveryActorKey(env.BOT_LEDGER_HMAC_SECRET);
			const [daily, run] = await Promise.all([
				ledger.snapshot(),
				db
					.prepare(
						`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS reservedOrUsed,SUM(CASE WHEN status IN ('reserved','uncertain') THEN 1 ELSE 0 END) AS uncertainOrActive,MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference'`,
					)
					.bind(actorKey)
					.first<{ calls: number; reservedOrUsed: number; uncertainOrActive: number; providerLimited: number }>(),
			]);
			return json({
				run: recoveryPrevalidation.run,
				calls: Number(run?.calls ?? 0),
				reservedOrUsedNeurons: Number(run?.reservedOrUsed ?? 0),
				uncertainOrActive: Number(run?.uncertainOrActive ?? 0),
				providerLimited: Number(run?.providerLimited ?? 0) > 0,
				dailyLedger: daily,
			});
		}

		if (request.method === 'POST' && url.pathname === '/recovery-proof') {
			if (inFlight) return json({ error: 'Sequential execution required', stop: true }, 429);
			const raw = await request.text();
			if (new TextEncoder().encode(raw).length > 64_000) return json({ error: 'Request too large', stop: true }, 413);
			const body = parseRequestBody(raw);
			if (!body || typeof body.caseId !== 'string' || !recoveryPrevalidation.limits.runCaseIds.includes(body.caseId))
				return json({ error: 'Case is not authorized for the recovery proof', stop: true }, 400);
			const caseIndex = recoveryPrevalidation.limits.runCaseIds.indexOf(body.caseId);
			const item = recoveryPrevalidation.cases.find((candidate) => candidate.id === body.caseId);
			if (!item) return json({ error: 'Frozen recovery case missing', stop: true }, 500);
			inFlight = true;
			const proofStartedAt = performance.now();
			try {
				const prepared = await collectInitialGroundedSources(db, item.question, item.locale);
				const frozenCase = {
					caseId: item.id,
					question: item.question,
					locale: item.locale,
					reasoningEffort: item.reasoningEffort,
					maxOutputTokens: item.maxOutputTokens,
					sources: prepared.sources,
				};
				const contextHash = await digestCase(frozenCase);
				if (body.contextHash !== contextHash)
					return json({ error: 'The prepared context differs from the frozen prevalidation', stop: true }, 409);
				const actorKey = await deriveRecoveryActorKey(env.BOT_LEDGER_HMAC_SECRET);
				const requestId = String(RECOVERY_REQUEST_BASE + BigInt(caseIndex));
				const context = {
					visibility: 'public_project' as const,
					serverId: OFFICIAL_GUILD,
					channelId: TEST_CHANNEL,
					conversationId: TEST_CHANNEL,
					relationship: 'new_message' as const,
					references: [],
				};
				const normalized = await normalizeRequest(
					{
						requestId,
						transport: 'discord_http',
						serverId: OFFICIAL_GUILD,
						channelId: TEST_CHANNEL,
						actorId: TEST_ACTOR,
						actorKind: 'human',
						text: item.question,
						locale: item.locale,
						addressed: true,
					},
					context,
					env.BOT_LEDGER_HMAC_SECRET,
				);
				if (!normalized.ok) return json({ error: 'Frozen request failed normalization', stop: true }, 422);
				const requestValue = { ...normalized.value, actorKey };
				const admitted = await ledger.beginInteractionRequest(requestValue.requestKey, actorKey, {
					dailyRequests: BOT_ADMISSION.defaultDailyRequests,
					dailyRequestsPerActor: BOT_ADMISSION.defaultDailyRequestsPerActor,
				});
				if (admitted !== 'created') return json({ error: `Admission failed: ${admitted}`, stop: true }, 429);

				const providerCalls: Array<{
					input: Array<{ role: string; content: string }>;
					maxOutputTokens: number;
					reasoningEffort: string;
					output: string;
					usage: unknown;
					latencyMs: number;
				}> = [];
				const toolCalls: Array<{ name: string; query: string; sourceIds: string[] }> = [];
				const outcome = await runGroundedConversation(
					{
						request: requestValue,
						initialSources: prepared.sources,
						ledger,
						provider: {
							completeText: async (input) => {
								const callStartedAt = performance.now();
								const output = await new WorkersAiProvider(env.AI).completeText(input);
								providerCalls.push({
									input: input.messages,
									maxOutputTokens: input.max_output_tokens,
									reasoningEffort: input.reasoning_effort,
									output: output.text,
									usage: output.usage,
									latencyMs: Math.round(performance.now() - callStartedAt),
								});
								return output;
							},
						},
						model: recoveryPrevalidation.limits.model as BotModelId,
						maxOutputTokens: item.maxOutputTokens,
						reasoningEffort: item.reasoningEffort,
						cumulativeCaps: {
							maxAttempts: recoveryPrevalidation.limits.maxCalls,
							maxNeurons: recoveryPrevalidation.limits.maxReservedNeurons,
						},
					},
					async (tool) => {
						const result = await createGroundedToolExecutor(db, item.locale)(tool);
						toolCalls.push({ name: tool.name, query: tool.query, sourceIds: result.map((source) => source.id) });
						return result;
					},
				);
				const receipts = await db
					.prepare(
						"SELECT attempt_no AS attempt,status,estimated_neurons AS estimatedNeurons,actual_neurons AS actualNeurons,error_code AS errorCode FROM bot_request_ledger WHERE request_key=? AND record_kind='inference' ORDER BY attempt_no",
					)
					.bind(requestValue.requestKey)
					.all<{ attempt: number; status: string; estimatedNeurons: number; actualNeurons: number | null; errorCode: string | null }>();
				const run = await db
					.prepare(
						"SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference'",
					)
					.bind(actorKey)
					.first<{ calls: number; neurons: number }>();
				const runCalls = Number(run?.calls ?? 0);
				const runNeurons = Number(run?.neurons ?? 0);
				const uncertain = receipts.results.some((receipt) => ['reserved', 'uncertain', 'provider_limited'].includes(receipt.status));
				const stop =
					uncertain ||
					runCalls >= recoveryPrevalidation.limits.maxCalls ||
					runNeurons >= recoveryPrevalidation.limits.maxReservedNeurons ||
					outcome.status === 'rejected';
				return json(
					{
						caseId: item.id,
						question: item.question,
						model: recoveryPrevalidation.limits.model,
						contextHash,
						sources: prepared.sources,
						outcome,
						providerCalls,
						toolCalls,
						totalLatencyMs: Math.round(performance.now() - proofStartedAt),
						receipts: receipts.results,
						runTotals: { calls: runCalls, reservedOrUsedNeurons: runNeurons },
						stop,
					},
					200,
				);
			} catch (error) {
				return json({ error: error instanceof Error ? error.message : 'Recovery proof failed', stop: true }, 503);
			} finally {
				inFlight = false;
			}
		}

		if (request.method === 'GET' && url.pathname === '/status') {
			const [actorKeys, daily] = await Promise.all([deriveActorKeys(env.BOT_LEDGER_HMAC_SECRET), ledger.snapshot()]);
			const placeholders = actorKeys.map(() => '?').join(',');
			const run = await db
				.prepare(
					`SELECT COUNT(*) AS calls,
					COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS reservedOrUsed,
					SUM(CASE WHEN status IN ('reserved','uncertain') THEN 1 ELSE 0 END) AS uncertainOrActive,
					MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited
					FROM bot_request_ledger WHERE actor_key IN (${placeholders}) AND record_kind='inference'`,
				)
				.bind(...actorKeys)
				.first<{ calls: number; reservedOrUsed: number; uncertainOrActive: number; providerLimited: number }>();
			return json({
				run: EVAL_RUN,
				calls: Number(run?.calls ?? 0),
				reservedOrUsedNeurons: Number(run?.reservedOrUsed ?? 0),
				uncertainOrActive: Number(run?.uncertainOrActive ?? 0),
				providerLimited: Number(run?.providerLimited ?? 0) > 0,
				dailyLedger: daily,
			});
		}

		if (request.method !== 'POST' || url.pathname !== '/run') return json({ error: 'Not found' }, 404);
		if (inFlight) return json({ error: 'Sequential execution required', stop: true }, 429);
		const raw = await request.text();
		if (new TextEncoder().encode(raw).length > 64_000) return json({ error: 'Request too large', stop: true }, 413);
		const body = parseRequestBody(raw);
		if (
			!body ||
			typeof body.caseId !== 'string' ||
			!MODELS.includes(body.model as (typeof MODELS)[number]) ||
			!validFrozenSources(body.sources)
		)
			return json({ error: 'Invalid frozen evaluation case', stop: true }, 400);
		const index = manifest.cases.findIndex((item) => item.id === body.caseId);
		if (index < 0) return json({ error: 'Unknown frozen case', stop: true }, 400);
		const item = manifest.cases[index];
		const model = body.model as BotModelId;
		if (
			body.question !== item.question ||
			body.locale !== item.locale ||
			body.reasoningEffort !== item.reasoningEffort ||
			body.maxOutputTokens !== item.maxOutputTokens ||
			body.contextHash === undefined
		)
			return json({ error: 'Case does not match frozen manifest', stop: true }, 409);
		if (body.contextHash !== (await digestCase(body))) return json({ error: 'Frozen context hash mismatch', stop: true }, 409);
		inFlight = true;
		try {
			const [actorKey, otherActorKey] = await deriveActorKeys(env.BOT_LEDGER_HMAC_SECRET).then((keys) => {
				const own = model === '@cf/openai/gpt-oss-20b' ? 0 : 1;
				return [keys[own], keys[1 - own]];
			});
			const requestId = caseRequestId(index, model);
			const context = {
				visibility: 'public_project' as const,
				serverId: OFFICIAL_GUILD,
				channelId: TEST_CHANNEL,
				conversationId: TEST_CHANNEL,
				relationship: 'new_message' as const,
				references: [],
			};
			const normalized = await normalizeRequest(
				{
					requestId,
					transport: 'discord_http',
					serverId: OFFICIAL_GUILD,
					channelId: TEST_CHANNEL,
					actorId: TEST_ACTOR,
					actorKind: 'human',
					text: item.question,
					locale: item.locale,
					addressed: true,
				},
				context,
				env.BOT_LEDGER_HMAC_SECRET,
			);
			if (!normalized.ok) return json({ error: 'Frozen request failed normalization', stop: true }, 422);
			const requestValue = { ...normalized.value, actorKey };
			const admitted = await ledger.beginInteractionRequest(requestValue.requestKey, actorKey, {
				dailyRequests: BOT_ADMISSION.defaultDailyRequests,
				dailyRequestsPerActor: BOT_ADMISSION.defaultDailyRequestsPerActor,
			});
			if (admitted !== 'created') return json({ error: `Admission failed: ${admitted}`, stop: true }, 429);

			const calls: Array<{
				input: Array<{ role: string; content: string }>;
				maxOutputTokens: number;
				reasoningEffort: string;
				output: string;
				usage: unknown;
			}> = [];
			const toolCalls: Array<{ name: string; query: string; sourceIds: string[] }> = [];
			const provider = new WorkersAiProvider(env.AI);
			const outcome = await runGroundedConversation(
				{
					request: requestValue,
					initialSources: body.sources,
					ledger,
					provider: {
						completeText: async (input) => {
							const output = await provider.completeText(input);
							calls.push({
								input: input.messages,
								maxOutputTokens: input.max_output_tokens,
								reasoningEffort: input.reasoning_effort,
								output: output.text,
								usage: output.usage,
							});
							return output;
						},
					},
					model,
					maxOutputTokens: item.maxOutputTokens,
					reasoningEffort: item.reasoningEffort,
					cumulativeCaps: {
						maxAttempts: manifest.limits.maxCalls,
						maxNeurons: manifest.limits.maxReservedNeurons,
						additionalActorKeys: [otherActorKey],
					},
				},
				async (tool) => {
					const result = await createGroundedToolExecutor(db, item.locale)(tool);
					toolCalls.push({ name: tool.name, query: tool.query, sourceIds: result.map((source) => source.id) });
					return result;
				},
			);
			const receipts = await db
				.prepare(
					"SELECT attempt_no AS attempt,status,estimated_neurons AS estimatedNeurons,actual_neurons AS actualNeurons,error_code AS errorCode FROM bot_request_ledger WHERE request_key=? AND record_kind='inference' ORDER BY attempt_no",
				)
				.bind(requestValue.requestKey)
				.all<{ attempt: number; status: string; estimatedNeurons: number; actualNeurons: number | null; errorCode: string | null }>();
			const runKeys = await deriveActorKeys(env.BOT_LEDGER_HMAC_SECRET);
			const totals = await db
				.prepare(
					`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
					FROM bot_request_ledger WHERE actor_key IN (?,?) AND record_kind='inference'`,
				)
				.bind(...runKeys)
				.first<{ calls: number; neurons: number }>();
			const uncertain = receipts.results.some((receipt) => ['reserved', 'uncertain', 'provider_limited'].includes(receipt.status));
			const infrastructureFailure =
				outcome.status === 'rejected' &&
				(calls.length < outcome.modelCalls ||
					['provider_limited', 'budget_exhausted', 'storage_error', 'request_not_active', 'active_user', 'attempt_limit'].includes(
						outcome.reason,
					));
			return json(
				{
					caseId: item.id,
					model,
					outcome,
					providerCalls: calls,
					toolCalls,
					receipts: receipts.results,
					runTotals: { calls: Number(totals?.calls ?? 0), reservedOrUsedNeurons: Number(totals?.neurons ?? 0) },
					stop:
						uncertain ||
						infrastructureFailure ||
						Number(totals?.calls ?? 0) > manifest.limits.maxCalls ||
						Number(totals?.neurons ?? 0) > manifest.limits.maxReservedNeurons,
				},
				200,
			);
		} catch (error) {
			return json({ error: error instanceof Error ? error.message : 'Evaluation failed', stop: true }, 503);
		} finally {
			inFlight = false;
		}
	},
};
