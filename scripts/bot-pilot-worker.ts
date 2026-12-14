import { BotBudgetLedger, type D1DatabaseLike } from '../src/bot/budget.js';
import { maximumInferenceNeurons, BOT_BUDGET, BOT_MODEL_RATES, type BotModelId } from '../src/bot/config.js';
import { retrieveAfterDeterministicWithArchitecture, type KnowledgeEvidence } from '../src/bot/knowledge.js';
import { buildInferenceEnvelope, usageNeurons, type BotRequest, type PublicEvidence } from '../src/bot/inference.js';
import { queryDeterministic } from '../src/bot/queries.js';
import { WorkersAiProvider, WorkersAiProviderError } from '../src/bot/workers-ai.js';
import { deriveLedgerKey } from '../src/bot/contracts.js';
import { normalizeRequest, type AuthorizedContext } from '../src/bot/contracts.js';
import { BOT_GATEWAY_MESSAGE_PATH, handleGatewayBotMessage, hasUnresolvedContextReference } from '../src/bot/gateway.js';
import {
	buildSelectionEnvelope,
	evidenceInSelectionEnvelope,
	validateEvidenceSelection,
	type SelectableEvidence,
} from '../src/bot/hybrid.js';
import m7Corpus from '../docs/bot-m7-conversation-corpus.json';
import m7FinalCases from '../docs/bot-m7-final-selector-cases.json';
import evaluation from '../docs/bot-ai-evaluation.json';
import comparisonEvaluation from '../docs/bot-ai-model-comparison.json';
import finalEvaluation from '../docs/bot-ai-final-evaluation-v3.json';

const PILOT_MAX_CALLS = 20;
const PILOT_MAX_NEURONS = 1_900;
const PILOT_RUN_ID = 'bot-m52-20261212-run2';
const PILOT_ACTOR_M51 = '91000000000000001';
const PILOT_ACTOR_M52 = '91000000000000002';
const PILOT_ACTOR_M53 = '91000000000000003';
const PILOT_ACTOR_M54 = '91000000000000004';
const COMPARISON_RUN_ID = 'bot-m5-model-comparison-20261212';
const FINAL_EVALUATION_RUN_ID = 'bot-m5-final-evaluation-v3-20261212';
const COMPARISON_MAX_CALLS = 12;
const COMPARISON_MAX_NEURONS = 1_662;
const BOT_M7_RUN_ID = 'bot-m7-hybrid-validation-20261212';
const BOT_M7_MAX_CALLS = 12;
const BOT_M7_MAX_NEURONS = 1_140;
const BOT_M7_FINAL_RUN_ID = 'bot-m7-final-selector-20261212';
const BOT_M7_FINAL_MAX_CALLS = 6;
const BOT_M7_FINAL_MAX_NEURONS = 570;
const BOT_M7_GATEWAY_HMAC = 'synthetic-bot-m7-gateway-hmac-secret';
const BOT_M7_ACTORS = ['92000000000000001', '92000000000000002', '92000000000000003'];
const BOT_M7_FINAL_ACTOR = '93000000000000001';
const COMPARISON_CASE_IDS = new Set(comparisonEvaluation.cases.map((item) => item.id));
const PILOT_SERVER = '1578496950393639105';
const PILOT_CHANNEL = '1578557443049521184';
type Env = {
	AI: { run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
	rustkore_db: D1Database;
	BOT_PILOT_ENABLED?: string;
	BOT_PILOT_MODEL?: string;
	BOT_PILOT_COMPARISON?: string;
	BOT_PILOT_FINAL_EVALUATION?: string;
	BOT_PILOT_M7_ENABLED?: string;
	BOT_PILOT_M7_FINAL_ENABLED?: string;
	BOT_LEDGER_HMAC_SECRET?: string;
};
let inFlight = false;

function json(data: unknown, status = 200) {
	return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

function toEvidence(item: KnowledgeEvidence, labelLocalC4Fixture = false): PublicEvidence {
	const localC4Fixture = labelLocalC4Fixture && item.source.type === 'architecture';
	return {
		citation: {
			id: item.id,
			kind: item.source.type === 'roadmap' ? 'roadmap' : item.source.type === 'architecture' ? 'architecture' : 'repository_file',
			label: `${item.source.repository}: ${item.source.title}`,
			url: item.source.url,
			state: item.state,
		},
		excerpt: item.information,
		limitations: localC4Fixture
			? [
					'Local D1 migration fixture from migrations/0017_architecture_workspace.sql, not a live production snapshot; the public API link may differ. C4 does not prove source implementation or production availability.',
				]
			: item.limitations,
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

function deterministicRecord(result: Awaited<ReturnType<typeof queryDeterministic>>) {
	return {
		status: result.status,
		intent: result.intent,
		citations: result.citations,
		asOf: result.asOf,
	};
}

async function evidenceFor(env: Env, prompt: string, locale: string, allowedSourceIds?: string[]) {
	const retrievalStarted = performance.now();
	const deterministic = await queryDeterministic(env.rustkore_db, prompt, locale);
	if (deterministic.status !== 'ambiguous' && deterministic.status !== 'not_found')
		return {
			outcome: deterministic.status === 'unavailable' ? 'protected_skip' : deterministic.status,
			deterministic,
			evidence: [] as KnowledgeEvidence[],
			retrieval: null,
			retrievalMs: 0,
		};
	const resolution = await retrieveAfterDeterministicWithArchitecture(env.rustkore_db, prompt, deterministic);
	const retrievalMs = performance.now() - retrievalStarted;
	if (resolution.status !== 'evidence_available')
		return { outcome: 'no_evidence', deterministic, evidence: [] as KnowledgeEvidence[], retrieval: resolution.retrieval, retrievalMs };
	const evidence = allowedSourceIds?.length
		? resolution.retrieval.evidence.filter((entry) => allowedSourceIds.some((id) => entry.id.includes(id)))
		: resolution.retrieval.evidence;
	return {
		outcome: evidence.length ? 'inference' : 'no_evidence',
		deterministic,
		evidence,
		retrieval: resolution.retrieval,
		retrievalMs,
	};
}

type EvaluationItem = {
	id: string;
	prompt: string;
	locale: string;
	evidenceMode?: 'limited';
	expectedSourceIds: string[];
};

function requestFor(item: EvaluationItem, evidence: KnowledgeEvidence[]): BotRequest {
	return {
		requestId: `bot-m5-comparison:${item.id}`,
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
			references: evidence.map((entry) => toEvidence(entry).citation),
		},
		actorKey: 'synthetic-comparison-actor',
		requestKey: `synthetic-comparison:${item.id}`,
	};
}

async function caseContext(item: EvaluationItem, evidence: KnowledgeEvidence[], model: BotModelId, labelLocalC4Fixture = false) {
	const envelope = buildInferenceEnvelope(
		requestFor(item, evidence),
		evidence.map((entry) => toEvidence(entry, labelLocalC4Fixture)),
	);
	if (!envelope) return null;
	envelope.model = model;
	const serializedMessages = JSON.stringify(envelope.messages);
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serializedMessages)));
	return {
		envelope,
		contextHash: [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
	};
}

type BotM7Case = {
	id: string;
	prompt: string;
	locale: string;
	mode: string;
	context?: Array<{ speaker: 'participant' | 'assistant'; content: string }>;
	sources?: string[];
};

function m7ContextQuestion(item: BotM7Case): string {
	return item.context?.length
		? `${item.context.map((message) => `${message.speaker === 'assistant' ? 'Assistant' : 'Participant'}: ${message.content}`).join('\n')}\nCurrent participant message: ${item.prompt}`
		: item.prompt;
}

function m7Locale(question: string, fallback: string): string {
	const normalized = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (/\b(como|qual|quais|porque|projeto|funciona|devera|esta|sao|entre|navegacao|arquiteturais|autenticados)\b/.test(normalized))
		return 'pt-BR';
	if (/\b(what|which|how|why|where|when|does|should|work|project|between|implemented|planned)\b/.test(normalized)) return 'en';
	return fallback;
}

function matchesM7LimitedSource(item: KnowledgeEvidence, selector: string): boolean {
	if (selector.startsWith('c4:')) {
		const term = selector.slice(3).toLowerCase();
		return (
			item.source.type === 'architecture' &&
			`${item.id} ${item.source.title} ${item.source.path} ${item.source.section ?? ''} ${item.information}`.toLowerCase().includes(term)
		);
	}
	const [, path, ...topicParts] = selector.split(':');
	const topic = topicParts.join(':').split('.').at(-1)?.toLowerCase() ?? '';
	return (
		item.source.type === 'roadmap' &&
		item.source.path === path &&
		(!topic || `${item.id} ${item.source.title} ${item.source.section ?? ''} ${item.information}`.toLowerCase().includes(topic))
	);
}

async function inspectM7Case(env: Env, item: BotM7Case, index: number) {
	const started = performance.now();
	const rawQuestion = m7ContextQuestion(item);
	const locale = m7Locale(rawQuestion, item.locale);
	const deterministic = await queryDeterministic(env.rustkore_db, item.prompt, locale);
	if (
		['answer', 'stale', 'social', 'out_of_scope', 'unavailable'].includes(deterministic.status) ||
		!['ambiguous', 'not_found'].includes(deterministic.status)
	)
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: deterministic.status,
			deterministic: deterministicRecord(deterministic),
			candidates: [],
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: null,
			elapsedMs: performance.now() - started,
		};
	if (hasUnresolvedContextReference(rawQuestion, item.context?.length ?? 0))
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: 'clarify',
			deterministic: deterministicRecord(deterministic),
			candidates: [],
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: null,
			elapsedMs: performance.now() - started,
		};
	const retrieval = await retrieveAfterDeterministicWithArchitecture(env.rustkore_db, rawQuestion, deterministic);
	if (retrieval.status !== 'evidence_available')
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: deterministic.status === 'ambiguous' ? 'clarify' : 'no_evidence',
			deterministic: deterministicRecord(deterministic),
			candidates: [],
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: retrieval.retrieval.metrics,
			elapsedMs: performance.now() - started,
		};
	let evidence = retrieval.retrieval.evidence as KnowledgeEvidence[];
	// The limited cases intentionally constrain only the local evaluation fixture, not production retrieval.
	if (item.mode === 'hybrid_limited' && item.sources?.length)
		evidence = evidence.filter((candidate) => item.sources?.some((source) => matchesM7LimitedSource(candidate, source)));
	if (!evidence.length)
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: 'no_evidence',
			deterministic: deterministicRecord(deterministic),
			candidates: [],
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: retrieval.retrieval.metrics,
			elapsedMs: performance.now() - started,
		};
	const context: AuthorizedContext = {
		visibility: 'public_project',
		serverId: PILOT_SERVER,
		channelId: PILOT_CHANNEL,
		conversationId: PILOT_CHANNEL,
		relationship: item.context?.length ? 'reply_to_bot' : 'new_message',
		references: [],
	};
	const normalized = await normalizeRequest(
		{
			requestId: String(997_000_000_000_000_000n + BigInt(index)),
			transport: 'discord_gateway',
			serverId: PILOT_SERVER,
			channelId: PILOT_CHANNEL,
			actorId: BOT_M7_ACTORS[index % BOT_M7_ACTORS.length],
			actorKind: 'human',
			text: rawQuestion,
			locale,
			addressed: true,
		},
		context,
		BOT_M7_GATEWAY_HMAC,
	);
	if (!normalized.ok)
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: 'invalid_request',
			deterministic: deterministicRecord(deterministic),
			candidates: [],
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: retrieval.retrieval.metrics,
			elapsedMs: performance.now() - started,
		};
	const envelope = buildSelectionEnvelope(normalized.value, evidence as SelectableEvidence[]);
	if (!envelope)
		return {
			caseId: item.id,
			prompt: item.prompt,
			context: item.context ?? [],
			locale,
			route: 'context_unavailable',
			deterministic: deterministicRecord(deterministic),
			candidates: evidence,
			includedEvidenceIds: [],
			selectionEnvelope: null,
			contextHash: null,
			retrievalMetrics: retrieval.retrieval.metrics,
			elapsedMs: performance.now() - started,
		};
	const envelopeEvidence = evidenceInSelectionEnvelope(envelope, evidence as SelectableEvidence[]);
	const serialized = JSON.stringify(envelope.messages);
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
	return {
		caseId: item.id,
		prompt: item.prompt,
		context: item.context ?? [],
		locale,
		route: 'hybrid_selection',
		deterministic: deterministicRecord(deterministic),
		candidates: envelopeEvidence,
		includedEvidenceIds: envelope.includedEvidenceIds,
		selectionEnvelope: envelope.messages,
		contextHash: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
		retrievalMetrics: retrieval.retrieval.metrics,
		inputBytes: new TextEncoder().encode(serialized).byteLength,
		elapsedMs: performance.now() - started,
	};
}

function m7SelectionText(value: unknown): string | null {
	if (!value || typeof value !== 'object') return null;
	const output = (value as { output?: unknown }).output;
	if (!Array.isArray(output)) return null;
	const messages = output.filter((entry) => !!entry && typeof entry === 'object' && (entry as { type?: unknown }).type === 'message');
	if (messages.length !== 1) return null;
	const content = (messages[0] as { content?: unknown }).content;
	if (!Array.isArray(content)) return null;
	const text = content.find((entry) => !!entry && typeof entry === 'object' && (entry as { type?: unknown }).type === 'output_text');
	return text && typeof (text as { text?: unknown }).text === 'string' ? (text as { text: string }).text : null;
}

async function m7SignedRequest(
	item: BotM7Case,
	index: number,
	actors: string[] = BOT_M7_ACTORS,
	messageNamespace = 998_100_000_000_000_000n,
) {
	const messageBase = messageNamespace + BigInt(index * 4);
	const context = (item.context ?? []).map((message, contextIndex) => ({
		messageId: String(messageBase + BigInt(contextIndex)),
		speaker: message.speaker,
		content: message.content,
		guildId: PILOT_SERVER,
		channelId: PILOT_CHANNEL,
	}));
	const messageId = String(messageBase + 3n);
	const payload = {
		messageId,
		guildId: PILOT_SERVER,
		channelId: PILOT_CHANNEL,
		authorId: actors[index % actors.length],
		content: item.prompt,
		locale: item.locale,
		...(context.length ? { replyToMessageId: context.at(-1)!.messageId, context } : {}),
	};
	const body = JSON.stringify(payload);
	const timestamp = String(Math.floor(Date.now() / 1_000));
	const nonce = crypto.randomUUID();
	const signingText = `rk-bot-gateway-v1\nPOST\n${BOT_GATEWAY_MESSAGE_PATH}\n${timestamp}\n${nonce}\n${body}`;
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(BOT_M7_GATEWAY_HMAC),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingText)));
	return new Request(`https://rustkore.dev${BOT_GATEWAY_MESSAGE_PATH}`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-rk-timestamp': timestamp,
			'x-rk-nonce': nonce,
			'x-rk-signature': [...signature].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
		},
		body,
	});
}

async function handleM7Case(
	env: Env,
	caseId: string,
	contextHash: string,
	config: {
		cases?: BotM7Case[];
		actors?: string[];
		capActors?: string[];
		messageNamespace?: bigint;
		maxAttempts?: number;
		maxNeurons?: number;
	} = {},
) {
	const cases = config.cases ?? (m7Corpus.cases as BotM7Case[]);
	const actors = config.actors ?? BOT_M7_ACTORS;
	const index = cases.findIndex((item) => item.id === caseId);
	if (index < 0) return json({ error: 'Unknown BOT-M7 case' }, 404);
	const item = cases[index];
	const inspected = await inspectM7Case(env, item, index);
	if (inspected.route === 'hybrid_selection' && inspected.contextHash !== contextHash)
		return json({ error: 'Frozen BOT-M7 selection context changed; no inference was sent', contextHash: inspected.contextHash }, 409);
	if (item.mode === 'invalid_provider_selection')
		return json({
			...inspected,
			response: { status: 'simulation_only', content: null },
			providerCalls: 0,
			inferenceNeeded: false,
			validation: {
				rejectedUnknownId:
					validateEvidenceSelection(
						{
							status: 'select',
							indices: [inspected.candidates.length],
						},
						inspected.candidates as SelectableEvidence[],
					) === null,
			},
		});
	const capsActorKeys = await Promise.all(
		(config.capActors ?? actors.filter((_, actorIndex) => actorIndex !== index % actors.length)).map((actor) =>
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'actor', actor),
		),
	);
	let providerCalls = 0;
	let providerModel: string | null = null;
	let providerInput: unknown = null;
	let providerOutput: unknown = null;
	let providerLatencyMs = 0;
	const binding = {
		async run(model: string, input: unknown, options?: { signal?: AbortSignal }) {
			providerCalls++;
			providerModel = model;
			providerInput = input;
			const providerStarted = performance.now();
			providerOutput = await env.AI.run(model, input, options);
			providerLatencyMs = performance.now() - providerStarted;
			return providerOutput;
		},
	};
	const gatewayEnv = {
		...env,
		AI: binding,
		BOT_ENABLED: 'true',
		BOT_AI_ENABLED: 'true',
		BOT_GATEWAY_ENABLED: 'true',
		BOT_GATEWAY_HMAC_SECRET: BOT_M7_GATEWAY_HMAC,
		BOT_GATEWAY_SERVER_ID: PILOT_SERVER,
		BOT_GATEWAY_CHANNEL_IDS: PILOT_CHANNEL,
	};
	const response = await handleGatewayBotMessage(await m7SignedRequest(item, index, actors, config.messageNamespace), gatewayEnv, {
		inferenceCaps: {
			maxAttempts: config.maxAttempts ?? BOT_M7_MAX_CALLS,
			maxNeurons: config.maxNeurons ?? BOT_M7_MAX_NEURONS,
			additionalActorKeys: capsActorKeys,
		},
		...(item.mode === 'hybrid_limited'
			? {
					restrictEvidence: (evidence: SelectableEvidence[]) =>
						evidence.filter((candidate) => item.sources?.some((source) => matchesM7LimitedSource(candidate, source))),
				}
			: {}),
	});
	const gatewayResult = response ? await response.json<Record<string, unknown>>() : { status: 'rejected' };
	const outputText = m7SelectionText(providerOutput);
	let returnedSelection: unknown = null;
	try {
		returnedSelection = outputText ? JSON.parse(outputText) : null;
	} catch {
		returnedSelection = null;
	}
	const acceptedSelection = returnedSelection
		? validateEvidenceSelection(returnedSelection, inspected.candidates as SelectableEvidence[])
		: null;
	const usagePayload = providerOutput && typeof providerOutput === 'object' ? (providerOutput as { usage?: unknown }).usage : null;
	const rawUsage = usagePayload && typeof usagePayload === 'object' ? (usagePayload as Record<string, unknown>) : {};
	const reasoningDetails = rawUsage.output_tokens_details;
	const reasoningTokens =
		reasoningDetails && typeof reasoningDetails === 'object'
			? (reasoningDetails as { reasoning_tokens?: unknown }).reasoning_tokens
			: undefined;
	const providerUsage =
		Number.isSafeInteger(rawUsage.input_tokens) && Number.isSafeInteger(rawUsage.output_tokens)
			? {
					inputTokens: Number(rawUsage.input_tokens),
					outputTokens: Number(rawUsage.output_tokens),
					...(Number.isSafeInteger(reasoningTokens) ? { reasoningTokens: Number(reasoningTokens) } : {}),
				}
			: null;
	const weightedTokens = providerUsage
		? providerUsage.inputTokens * BOT_MODEL_RATES[BOT_BUDGET.modelId].input +
			providerUsage.outputTokens * BOT_MODEL_RATES[BOT_BUDGET.modelId].output
		: NaN;
	const actualNeurons = Number.isSafeInteger(weightedTokens) ? Math.ceil(weightedTokens / 1_000_000) : null;
	const messageNamespace = config.messageNamespace ?? 998_100_000_000_000_000n;
	const messageId = String(messageNamespace + BigInt(index * 4 + 3));
	const requestKey = await deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'request', messageId);
	const ledgerInference = await env.rustkore_db
		.prepare('SELECT status,actual_neurons AS actualNeurons FROM bot_request_ledger WHERE request_key=? AND attempt_no=1')
		.bind(requestKey)
		.first<{ status: string; actualNeurons: number | null }>();
	const budgetSettlement =
		ledgerInference?.status === 'settled'
			? 'settled'
			: ledgerInference?.status === 'settled_over_budget'
				? 'over_budget'
				: ['uncertain', 'reserved'].includes(ledgerInference?.status ?? '')
					? 'uncertain'
					: (ledgerInference?.status ?? null);
	return json({
		...inspected,
		response: { httpStatus: response?.status ?? 500, ...gatewayResult },
		providerCalls,
		providerModel,
		providerInput,
		providerOutputText: outputText,
		providerUsage,
		budgetSettlement,
		ledgerActualNeurons: ledgerInference?.actualNeurons ?? null,
		estimatedNeurons: providerCalls ? maximumInferenceNeurons(BOT_BUDGET.maxInputTokens, BOT_BUDGET.maxOutputTokens) : 0,
		actualNeurons,
		inferenceMs: providerLatencyMs,
		selectionReturned: returnedSelection,
		selectionAccepted: acceptedSelection,
		selectionWasValid: acceptedSelection !== null,
		backendComposition: typeof gatewayResult.content === 'string' ? gatewayResult.content : null,
		references: inspected.candidates
			.filter((evidence) => acceptedSelection?.evidenceIds.includes(evidence.id))
			.map((evidence) => ({ id: evidence.id, title: evidence.source.title, url: evidence.source.url, state: evidence.state })),
		inferenceNeeded: inspected.route === 'hybrid_selection',
	});
}

async function handleCase(env: Env, caseId: string, expectedContextHash?: string) {
	const startedAt = performance.now();
	const comparison = env.BOT_PILOT_COMPARISON === 'true';
	const finalEval = env.BOT_PILOT_FINAL_EVALUATION === 'true';
	if (comparison && finalEval) return json({ error: 'Conflicting pilot modes' }, 400);
	const cases = finalEval ? finalEvaluation.cases : comparison ? comparisonEvaluation.cases : evaluation.cases;
	const item = cases.find((candidate) => candidate.id === caseId);
	if (!item) return json({ error: 'Unknown evaluation case' }, 404);
	const model = (env.BOT_PILOT_MODEL ?? BOT_BUDGET.modelId) as BotModelId;
	if (
		!Object.hasOwn(BOT_MODEL_RATES, model) ||
		(comparison && !COMPARISON_CASE_IDS.has(caseId)) ||
		(finalEval && (model !== finalEvaluation.model || !finalEvaluation.cases.some((candidate) => candidate.id === caseId)))
	)
		return json({ error: 'Invalid fixed comparison selection' }, 400);
	const runId = comparison ? COMPARISON_RUN_ID : finalEval ? FINAL_EVALUATION_RUN_ID : PILOT_RUN_ID;
	const resolved = await evidenceFor(env, item.prompt, item.locale, item.evidenceMode === 'limited' ? item.expectedSourceIds : undefined);
	if (resolved.outcome !== 'inference')
		return json({
			caseId,
			outcome: resolved.outcome,
			text: resolved.deterministic.text,
			deterministic: deterministicRecord(resolved.deterministic),
			operationalDataOrigin:
				resolved.deterministic.intent &&
				[
					'task_status',
					'task_detail',
					'reservation_summary',
					'contribution_summary',
					'recent_activity',
					'ranking',
					'architecture_model',
					'github_issues',
					'github_releases',
				].includes(resolved.deterministic.intent)
					? 'synthetic_local_d1_fixture_production_api_not_queried'
					: 'static_public_source',
			providerCalls: 0,
			evidence: [],
			retrieval: resolved.retrieval ? { status: resolved.retrieval.status, metrics: resolved.retrieval.metrics } : null,
			retrievalMs: resolved.retrievalMs,
			totalMs: performance.now() - startedAt,
		});
	const context = await caseContext(item, resolved.evidence, model, finalEval);
	if (!context) return json({ error: 'Context could not fit the BOT input budget' }, 422);
	if ((comparison || finalEval) && (!expectedContextHash || expectedContextHash !== context.contextHash))
		return json({ error: 'Frozen evaluation context changed; no inference was sent' }, 409);
	if (inFlight) return json({ error: 'Pilot calls must be sequential' }, 429);
	inFlight = true;
	try {
		const db = env.rustkore_db as D1DatabaseLike;
		const ledger = new BotBudgetLedger(db);
		if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
			return json({ error: 'Local pilot ledger key unavailable', stop: true }, 503);
		const caseIndex = cases.findIndex((candidate) => candidate.id === item.id);
		const requestId = String(92_000_000_000_000_000n + BigInt(caseIndex));
		const requestIdentity = comparison
			? `${runId}:${model === '@cf/openai/gpt-oss-20b' ? 'gpt-oss-20b' : 'gpt-oss-120b'}:${item.id}`
			: finalEval
				? `${runId}:${item.id}`
				: `${PILOT_RUN_ID}:${item.id}`;
		const comparisonActorId = model === '@cf/openai/gpt-oss-20b' ? PILOT_ACTOR_M53 : PILOT_ACTOR_M54;
		const otherComparisonActorId = model === '@cf/openai/gpt-oss-20b' ? PILOT_ACTOR_M54 : PILOT_ACTOR_M53;
		const currentActorId = comparison ? comparisonActorId : PILOT_ACTOR_M52;
		const [requestKey, actorKey, priorPilotActorKey] = await Promise.all([
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'request', requestIdentity),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', currentActorId),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M51),
		]);
		const [comparisonOtherKey, legacyActorKey] = await Promise.all([
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', otherComparisonActorId),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M52),
		]);
		const [comparison20ActorKey, comparison120ActorKey, finalActorKey, finalRequestKeys] = await Promise.all([
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M53),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M54),
			deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M52),
			Promise.all(
				finalEvaluation.cases.map((candidate) =>
					deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'request', `${FINAL_EVALUATION_RUN_ID}:${candidate.id}`),
				),
			),
		]);
		const cumulativeActorKeys = [priorPilotActorKey, legacyActorKey, comparison20ActorKey, comparison120ActorKey];
		const existing = await db
			.prepare('SELECT 1 AS found FROM bot_request_ledger WHERE request_key=? AND attempt_no=0')
			.bind(requestKey)
			.first();
		if (existing) return json({ error: 'Each evaluation case can be executed only once' }, 409);
		const day = new Date().toISOString().slice(0, 10);
		const current = await db
			.prepare(
				`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons,
				MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited
				FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference'`,
			)
			.bind(...cumulativeActorKeys)
			.first<{ calls: number; neurons: number; providerLimited: number }>();
		const calls = Number(current?.calls ?? 0);
		const committedNeurons = Number(current?.neurons ?? 0);
		const estimate = maximumInferenceNeurons(BOT_BUDGET.maxInputTokens, BOT_BUDGET.maxOutputTokens, model);
		const comparisonUsage = comparison
			? await db
					.prepare(
						`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
						FROM bot_request_ledger WHERE actor_key IN (?,?) AND record_kind='inference'`,
					)
					.bind(await deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M53), comparisonOtherKey)
					.first<{ calls: number; neurons: number }>()
			: null;
		const selectedModelActor = comparison
			? await db
					.prepare(`SELECT COUNT(*) AS calls FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference'`)
					.bind(actorKey)
					.first<{ calls: number }>()
			: null;
		const finalRunStatus = finalEval
			? await db
					.prepare(
						`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
						FROM bot_request_ledger WHERE request_key IN (?,?,?,?,?) AND record_kind='inference'`,
					)
					.bind(...finalRequestKeys)
					.first<{ calls: number; neurons: number }>()
			: null;
		if (calls >= PILOT_MAX_CALLS || committedNeurons + estimate > PILOT_MAX_NEURONS || Number(current?.providerLimited ?? 0) > 0)
			return json({ error: 'Pilot call or reserved-neuron ceiling reached; stop without retry' }, 429);
		if (
			comparison &&
			(Number(comparisonUsage?.calls ?? 0) >= COMPARISON_MAX_CALLS ||
				Number(comparisonUsage?.neurons ?? 0) + estimate > COMPARISON_MAX_NEURONS ||
				Number(selectedModelActor?.calls ?? 0) >= 6)
		)
			return json({ error: 'Comparative evaluation ceiling reached; stop without retry' }, 429);
		if (
			finalEval &&
			(Number(finalRunStatus?.calls ?? 0) >= finalEvaluation.limits.maxRealCalls ||
				Number(finalRunStatus?.neurons ?? 0) + estimate > finalEvaluation.limits.maxEstimatedNeurons)
		)
			return json({ error: 'Final evaluation ceiling reached; stop without retry' }, 429);
		// Keep this disposable pilot's HMAC-scoped receipts alive while active,
		// so normal ledger cleanup cannot reset its cumulative hard cap.
		const retainUntil = Math.floor(Date.now() / 1_000) + BOT_BUDGET.ledgerRetentionDays * 86_400;
		await db
			.prepare('UPDATE bot_request_ledger SET expires_at=MAX(expires_at,?) WHERE actor_key IN (?,?,?,?)')
			.bind(retainUntil, ...cumulativeActorKeys)
			.run();
		const admitted = await ledger.beginInteractionRequest(requestKey, actorKey, {
			dailyRequests: PILOT_MAX_CALLS,
			dailyRequestsPerActor: PILOT_MAX_CALLS,
		});
		if (admitted !== 'created') return json({ error: 'Pilot receipt was rejected' }, 409);
		const reservation = await ledger.reserveInference(
			requestKey,
			actorKey,
			1,
			{
				maxAttempts: PILOT_MAX_CALLS,
				maxNeurons: PILOT_MAX_NEURONS,
				additionalActorKeys: cumulativeActorKeys.filter((key) => key !== actorKey),
			},
			model,
		);
		if (reservation.status !== 'reserved') {
			await ledger.finishRequest(requestKey, 'rejected');
			return json({ error: `Inference reservation denied: ${reservation.status}` }, 429);
		}
		const envelope = context.envelope;
		let answer;
		const inferenceStarted = performance.now();
		try {
			answer = await new WorkersAiProvider(env.AI).infer(envelope);
		} catch (error) {
			const providerError = error instanceof WorkersAiProviderError ? error : null;
			const diagnostic = providerError?.diagnostic;
			const usage = diagnostic?.usage;
			let actualNeurons: number | null = null;
			let budgetSettlement: 'settled' | 'over_budget' | 'uncertain' = 'uncertain';
			if (usage) {
				const settlement = await ledger.settle(requestKey, 1, usage, model).catch(() => 'uncertain' as const);
				budgetSettlement = settlement === 'settled' ? 'settled' : settlement === 'over_budget' ? 'over_budget' : 'uncertain';
				if (budgetSettlement === 'settled' || budgetSettlement === 'over_budget') actualNeurons = usageNeurons(usage, model);
			}
			if (providerError?.failure.code === '3036') await ledger.markProviderLimited(requestKey, 1);
			else if (budgetSettlement === 'uncertain') await ledger.markUncertain(requestKey, 1, 'provider_uncertain').catch(() => {});
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json(
				{
					caseId,
					contextHash: context.contextHash,
					context: envelope.messages,
					outcome: 'inference_rejected',
					error: providerError?.failure.code ?? 'provider_error',
					providerCalls: 1,
					estimatedNeurons: reservation.estimate,
					actualNeurons,
					usage: usage ?? null,
					budgetSettlement,
					validation: { status: 'rejected', reason: diagnostic?.validationReason ?? 'provider_failure' },
					finalText: diagnostic?.finalText ?? null,
					returnedCitationIds: diagnostic?.returnedCitationIds ?? [],
					responseStatus: diagnostic?.responseStatus ?? null,
					outputItemTypes: diagnostic?.outputItemTypes ?? [],
					uncertain: budgetSettlement === 'uncertain' && providerError?.failure.code !== '3036',
					inferenceMs: performance.now() - inferenceStarted,
					totalMs: performance.now() - startedAt,
					stop:
						budgetSettlement !== 'settled' ||
						providerError?.failure.code === '3036' ||
						providerError?.failure.code !== 'invalid_model_answer',
				},
				503,
			);
		}
		const actualNeurons = usageNeurons(answer.usage, model);
		const settled = await ledger.settle(requestKey, 1, answer.usage, model);
		const includedIds = new Set(context.envelope.includedEvidenceIds);
		const transmittedEvidence = resolved.evidence.filter((entry) => includedIds.has(entry.id));
		if (settled !== 'settled' || !validateAnswer(answer, allowedCitations(transmittedEvidence))) {
			if (settled !== 'settled') await ledger.markUncertain(requestKey, 1, 'usage_unavailable').catch(() => {});
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json(
				{
					caseId,
					contextHash: context.contextHash,
					context: envelope.messages,
					outcome: 'answer_rejected',
					providerCalls: 1,
					text: answer.text,
					returnedCitationIds: answer.citations,
					usage: answer.usage,
					estimatedNeurons: reservation.estimate,
					actualNeurons,
					budgetSettlement: settled,
					validation: { status: 'rejected', reason: settled !== 'settled' ? 'budget_settlement_failed' : 'invalid_answer_or_citation' },
					inferenceMs: performance.now() - inferenceStarted,
					totalMs: performance.now() - startedAt,
					stop: settled !== 'settled',
				},
				502,
			);
		}
		const postflight = await ledger.snapshot(day);
		const actorPostflight = await db
			.prepare("SELECT COUNT(*) AS calls FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference'")
			.bind(...cumulativeActorKeys)
			.first<{ calls: number }>();
		const pilotPostflight = await db
			.prepare(
				`SELECT COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE actual_neurons END),0) AS neurons
				FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference' AND status IN ('reserved','uncertain','settled','settled_over_budget')`,
			)
			.bind(...cumulativeActorKeys)
			.first<{ neurons: number }>();
		if (
			!actualNeurons ||
			Number(pilotPostflight?.neurons ?? 0) > PILOT_MAX_NEURONS ||
			Number(actorPostflight?.calls ?? 0) > PILOT_MAX_CALLS
		) {
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			return json({ error: 'Pilot hard ceiling exceeded; stop immediately', stop: true }, 503);
		}
		await ledger.finishRequest(requestKey, 'completed');
		return json(
			{
				caseId,
				contextHash: context.contextHash,
				context: envelope.messages,
				outcome: 'inference_completed',
				providerCalls: 1,
				text: answer.text,
				validation: { status: 'accepted' },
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
				pilotReservedOrUsedNeuronsTotal: Number(pilotPostflight?.neurons ?? 0),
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
		if (request.method === 'GET' && url.pathname === '/health')
			return json({ status: 'ok', model: env.BOT_PILOT_MODEL ?? BOT_BUDGET.modelId });
		if (url.pathname.startsWith('/m7-final-') && env.BOT_PILOT_M7_FINAL_ENABLED !== 'true')
			return json({ error: 'BOT-M7 final pilot mode disabled' }, 503);
		if (url.pathname.startsWith('/m7-') && !url.pathname.startsWith('/m7-final-') && env.BOT_PILOT_M7_ENABLED !== 'true')
			return json({ error: 'BOT-M7 pilot mode disabled' }, 503);
		if (request.method === 'GET' && url.pathname === '/m7-preflight') {
			const cases = await Promise.all((m7Corpus.cases as BotM7Case[]).map((item, index) => inspectM7Case(env, item, index)));
			return json({
				version: m7Corpus.version,
				model: '@cf/openai/gpt-oss-20b',
				callCeiling: BOT_M7_MAX_CALLS,
				neuronCeiling: BOT_M7_MAX_NEURONS,
				callsRequiredByModes: cases.filter((item) => item.route === 'hybrid_selection' && item.caseId !== 'invalid-selection').length,
				cases,
			});
		}
		if (request.method === 'GET' && url.pathname === '/m7-final-preflight') {
			const cases = await Promise.all((m7FinalCases.cases as BotM7Case[]).map((item, index) => inspectM7Case(env, item, index)));
			return json({
				version: m7FinalCases.version,
				model: m7FinalCases.model,
				callCeiling: BOT_M7_FINAL_MAX_CALLS,
				neuronCeiling: BOT_M7_FINAL_MAX_NEURONS,
				callsRequiredByRoutes: cases.filter((item) => item.route === 'hybrid_selection').length,
				cases,
			});
		}
		if (request.method === 'GET' && url.pathname === '/m7-status') {
			if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
				return json({ error: 'Local pilot ledger key unavailable' }, 503);
			const actorKeys = await Promise.all(BOT_M7_ACTORS.map((actor) => deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'actor', actor)));
			const usage = await env.rustkore_db
				.prepare(
					`SELECT COUNT(*) AS calls,
					COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons,
					MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited,
					SUM(CASE WHEN status IN ('reserved','uncertain') THEN 1 ELSE 0 END) AS uncertainOrActive
					FROM bot_request_ledger WHERE actor_key IN (?,?,?) AND record_kind='inference'`,
				)
				.bind(...actorKeys)
				.first<{ calls: number; neurons: number; providerLimited: number; uncertainOrActive: number }>();
			const daily = await new BotBudgetLedger(env.rustkore_db as D1DatabaseLike).snapshot(new Date().toISOString().slice(0, 10));
			return json({
				runId: BOT_M7_RUN_ID,
				calls: Number(usage?.calls ?? 0),
				reservedOrUsedNeurons: Number(usage?.neurons ?? 0),
				providerLimited: Number(usage?.providerLimited ?? 0) > 0,
				uncertainOrActive: Number(usage?.uncertainOrActive ?? 0),
				maxCalls: BOT_M7_MAX_CALLS,
				maxNeurons: BOT_M7_MAX_NEURONS,
				dailyLedger: daily,
			});
		}
		if (request.method === 'GET' && url.pathname === '/m7-final-status') {
			if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
				return json({ error: 'Local pilot ledger key unavailable' }, 503);
			const actors = [...BOT_M7_ACTORS, BOT_M7_FINAL_ACTOR];
			const keys = await Promise.all(actors.map((actor) => deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'actor', actor)));
			const usage = await env.rustkore_db
				.prepare(
					`SELECT COUNT(*) AS calls,
					COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons,
					MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited,
					SUM(CASE WHEN status IN ('reserved','uncertain') THEN 1 ELSE 0 END) AS uncertainOrActive
					FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference'`,
				)
				.bind(...keys)
				.first<{ calls: number; neurons: number; providerLimited: number; uncertainOrActive: number }>();
			const newRun = await env.rustkore_db
				.prepare(
					`SELECT COUNT(*) AS calls,
					COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
					FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference'`,
				)
				.bind(keys.at(-1)!)
				.first<{ calls: number; neurons: number }>();
			const caseMessageIds = m7FinalCases.cases.map((_, index) => String(998_200_000_000_000_000n + BigInt(index * 4 + 3)));
			const caseRequestKeys = await Promise.all(
				caseMessageIds.map((messageId) => deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'request', messageId)),
			);
			const caseRows = await env.rustkore_db
				.prepare(
					`SELECT request_key AS requestKey,status,estimated_neurons AS estimatedNeurons,actual_neurons AS actualNeurons
					FROM bot_request_ledger WHERE record_kind='inference' AND attempt_no=1 AND request_key IN (?,?,?,?,?,?)`,
				)
				.bind(...caseRequestKeys)
				.all<{ requestKey: string; status: string; estimatedNeurons: number; actualNeurons: number | null }>();
			const caseReceiptByKey = new Map((caseRows.results ?? []).map((row) => [row.requestKey, row]));
			const daily = await new BotBudgetLedger(env.rustkore_db as D1DatabaseLike).snapshot(new Date().toISOString().slice(0, 10));
			return json({
				runId: BOT_M7_FINAL_RUN_ID,
				calls: Number(newRun?.calls ?? 0),
				reservedOrUsedNeurons: Number(newRun?.neurons ?? 0),
				cumulativeCalls: Number(usage?.calls ?? 0),
				cumulativeReservedOrUsedNeurons: Number(usage?.neurons ?? 0),
				providerLimited: Number(usage?.providerLimited ?? 0) > 0,
				uncertainOrActive: Number(usage?.uncertainOrActive ?? 0),
				caseReceipts: m7FinalCases.cases.map((item, index) => {
					const row = caseReceiptByKey.get(caseRequestKeys[index]);
					return {
						caseId: item.id,
						status: row?.status ?? null,
						estimatedNeurons: row?.estimatedNeurons ?? null,
						actualNeurons: row?.actualNeurons ?? null,
					};
				}),
				maxCalls: BOT_M7_FINAL_MAX_CALLS,
				maxNeurons: BOT_M7_FINAL_MAX_NEURONS,
				dailyLedger: daily,
			});
		}
		if (request.method === 'POST' && url.pathname === '/m7-case') {
			if ((request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json')
				return json({ error: 'Content-Type: application/json is required' }, 415);
			const declaredLength = Number(request.headers.get('content-length'));
			if (Number.isFinite(declaredLength) && declaredLength > 1_024) return json({ error: 'Invalid request size' }, 413);
			let body: { caseId?: unknown; contextHash?: unknown };
			try {
				const raw = await request.text();
				if (new TextEncoder().encode(raw).byteLength > 1_024) return json({ error: 'Invalid request size' }, 413);
				body = JSON.parse(raw);
			} catch {
				return json({ error: 'Malformed request' }, 400);
			}
			if (
				!body ||
				typeof body !== 'object' ||
				typeof body.caseId !== 'string' ||
				(typeof body.contextHash !== 'string' && body.contextHash !== null) ||
				(body.contextHash !== null && !/^[a-f0-9]{64}$/.test(body.contextHash)) ||
				Object.keys(body).some((key) => !['caseId', 'contextHash'].includes(key))
			)
				return json({ error: 'Invalid BOT-M7 case request' }, 400);
			return handleM7Case(env, body.caseId, typeof body.contextHash === 'string' ? body.contextHash : '');
		}
		if (request.method === 'POST' && url.pathname === '/m7-final-case') {
			if ((request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json')
				return json({ error: 'Content-Type: application/json is required' }, 415);
			const declaredLength = Number(request.headers.get('content-length'));
			if (Number.isFinite(declaredLength) && declaredLength > 1_024) return json({ error: 'Invalid request size' }, 413);
			let body: { caseId?: unknown; contextHash?: unknown };
			try {
				const raw = await request.text();
				if (new TextEncoder().encode(raw).byteLength > 1_024) return json({ error: 'Invalid request size' }, 413);
				body = JSON.parse(raw);
			} catch {
				return json({ error: 'Malformed request' }, 400);
			}
			if (
				!body ||
				typeof body !== 'object' ||
				typeof body.caseId !== 'string' ||
				(typeof body.contextHash !== 'string' && body.contextHash !== null) ||
				(body.contextHash !== null && !/^[a-f0-9]{64}$/.test(body.contextHash)) ||
				Object.keys(body).some((key) => !['caseId', 'contextHash'].includes(key))
			)
				return json({ error: 'Invalid BOT-M7 case request' }, 400);
			return handleM7Case(env, body.caseId, typeof body.contextHash === 'string' ? body.contextHash : '', {
				cases: m7FinalCases.cases as BotM7Case[],
				actors: [BOT_M7_FINAL_ACTOR],
				capActors: BOT_M7_ACTORS,
				messageNamespace: 998_200_000_000_000_000n,
				maxAttempts: 9,
				maxNeurons: 855,
			});
		}
		if (request.method === 'GET' && url.pathname === '/comparison-preflight') {
			const cases = await Promise.all(
				comparisonEvaluation.cases.map(async (item) => {
					const result = await evidenceFor(
						env,
						item.prompt,
						item.locale,
						item.evidenceMode === 'limited' ? item.expectedSourceIds : undefined,
					);
					const context = result.outcome === 'inference' ? await caseContext(item, result.evidence, BOT_BUDGET.modelId) : null;
					return {
						caseId: item.id,
						outcome: result.outcome === 'inference' && !context ? 'context_unavailable' : result.outcome,
						evidence: result.evidence.map((entry) => ({
							id: entry.id,
							path: entry.source.path,
							state: entry.state,
							revision: entry.source.revision,
							url: entry.source.url,
							limitations: entry.limitations,
							information: entry.information,
						})),
						contextHash: context?.contextHash ?? null,
						messages: context?.envelope.messages ?? null,
						maxOutputTokens: context?.envelope.max_output_tokens ?? null,
						reasoningEffort: context?.envelope.reasoning_effort ?? null,
						inputBytes: context
							? new TextEncoder().encode(context.envelope.messages.map((message) => message.content).join('')).byteLength
							: 0,
						inputByteUpperBoundWithMargin: context
							? new TextEncoder().encode(context.envelope.messages.map((message) => message.content).join('')).byteLength + 128
							: 0,
						includedEvidenceIds: context?.envelope.includedEvidenceIds ?? [],
						evidenceMode: item.evidenceMode ?? 'full',
					};
				}),
			);
			return json({ cases });
		}
		if (request.method === 'GET' && url.pathname === '/final-preflight') {
			if (env.BOT_PILOT_FINAL_EVALUATION !== 'true' || env.BOT_PILOT_MODEL !== finalEvaluation.model)
				return json({ error: 'Final evaluation mode is not selected' }, 403);
			const cases = [];
			for (const item of finalEvaluation.cases) {
				const result = await evidenceFor(
					env,
					item.prompt,
					item.locale,
					item.evidenceMode === 'limited' ? item.expectedSourceIds : undefined,
				);
				const context = result.outcome === 'inference' ? await caseContext(item, result.evidence, finalEvaluation.model, true) : null;
				const includedIds = new Set(context?.envelope.includedEvidenceIds ?? []);
				cases.push({
					caseId: item.id,
					prompt: item.prompt,
					locale: item.locale,
					outcome: result.outcome === 'inference' && !context ? 'context_unavailable' : result.outcome,
					deterministicStatus: result.deterministic.status,
					evidence: result.evidence
						.filter((entry) => includedIds.has(entry.id))
						.map((entry) => ({
							id: entry.id,
							path: entry.source.path,
							state: entry.state,
							repository: entry.source.repository,
							revision: entry.source.revision,
							url: entry.source.url,
							limitations: entry.limitations,
							information: entry.information,
							dataOrigin:
								entry.source.type === 'architecture'
									? 'local_d1_migration_fixture_not_live_production'
									: 'pinned_public_repository_snapshot',
							...(entry.source.type === 'architecture' ? { fixtureReference: 'migrations/0017_architecture_workspace.sql' } : {}),
							revisionKind: entry.source.type === 'architecture' ? 'c4_element_revision' : 'git_commit',
						})),
					contextHash: context?.contextHash ?? null,
					messages: context?.envelope.messages ?? null,
					maxOutputTokens: context?.envelope.max_output_tokens ?? null,
					reasoningEffort: context?.envelope.reasoning_effort ?? null,
					inputBytes: context
						? new TextEncoder().encode(context.envelope.messages.map((message) => message.content).join('')).byteLength
						: 0,
					inputByteUpperBoundWithMargin: context
						? new TextEncoder().encode(context.envelope.messages.map((message) => message.content).join('')).byteLength + 128
						: 0,
					includedEvidenceIds: context?.envelope.includedEvidenceIds ?? [],
					omittedEvidenceIds: result.evidence.filter((entry) => !includedIds.has(entry.id)).map((entry) => entry.id),
					evidenceMode: item.evidenceMode ?? 'full',
					retrievalMetrics: result.retrieval?.metrics ?? null,
					operationalDataOrigin: 'no_live_operational_data; pinned_public_files_and_local_disposable_d1_only',
				});
			}
			return json({ version: finalEvaluation.version, policyVersion: finalEvaluation.policyVersion, model: finalEvaluation.model, cases });
		}
		if (request.method === 'GET' && url.pathname === '/pilot-status') {
			if (!env.BOT_LEDGER_HMAC_SECRET || env.BOT_LEDGER_HMAC_SECRET.length < 32)
				return json({ error: 'Local pilot ledger key unavailable' }, 503);
			const caseId = url.searchParams.get('caseId');
			if (caseId !== 'pathfinding') return json({ error: 'Invalid pilot status key' }, 400);
			const requestIdentity = `${PILOT_RUN_ID}:${caseId}`;
			const requestKey = await deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'request', requestIdentity);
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
			const [actorKey, priorPilotActorKey, comparison20Key, comparison120Key] = await Promise.all([
				deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M52),
				deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M51),
				deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M53),
				deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', PILOT_ACTOR_M54),
			]);
			const pilotUsage = await env.rustkore_db
				.prepare(
					`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
					FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference'`,
				)
				.bind(actorKey, priorPilotActorKey, comparison20Key, comparison120Key)
				.first<{ calls: number; neurons: number }>();
			const [comparison20, comparison120] = await Promise.all(
				[comparison20Key, comparison120Key].map((key) =>
					env.rustkore_db
						.prepare(
							`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
						FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference'`,
						)
						.bind(key)
						.first<{ calls: number; neurons: number }>(),
				),
			);
			const finalRequestKeys = await Promise.all(
				finalEvaluation.cases.map((item) =>
					deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET!, 'request', `${FINAL_EVALUATION_RUN_ID}:${item.id}`),
				),
			);
			const finalEvaluationUsage = await env.rustkore_db
				.prepare(
					`SELECT COUNT(*) AS calls,COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END),0) AS neurons
					FROM bot_request_ledger WHERE request_key IN (?,?,?,?,?) AND record_kind='inference'`,
				)
				.bind(...finalRequestKeys)
				.first<{ calls: number; neurons: number }>();
			const providerLimit = await env.rustkore_db
				.prepare(
					"SELECT MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS limited FROM bot_request_ledger WHERE actor_key IN (?,?,?,?) AND record_kind='inference'",
				)
				.bind(actorKey, priorPilotActorKey, comparison20Key, comparison120Key)
				.first<{ limited: number }>();
			return json({
				exists: !!requestReceipt || !!inferenceReceipt,
				pilotCalls: Number(pilotUsage?.calls ?? 0),
				pilotReservedOrUsedNeurons: Number(pilotUsage?.neurons ?? 0),
				comparison: {
					calls: Number(comparison20?.calls ?? 0) + Number(comparison120?.calls ?? 0),
					reservedOrUsedNeurons: Number(comparison20?.neurons ?? 0) + Number(comparison120?.neurons ?? 0),
					gptOss20bCalls: Number(comparison20?.calls ?? 0),
					gptOss120bCalls: Number(comparison120?.calls ?? 0),
				},
				finalEvaluation: {
					calls: Number(finalEvaluationUsage?.calls ?? 0),
					reservedOrUsedNeurons: Number(finalEvaluationUsage?.neurons ?? 0),
				},
				providerLimited: Number(providerLimit?.limited ?? 0) > 0,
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
		let body: { caseId?: unknown; contextHash?: unknown };
		try {
			body = JSON.parse(raw);
		} catch {
			return json({ error: 'Malformed JSON' }, 400);
		}
		const comparison = env.BOT_PILOT_COMPARISON === 'true';
		const finalEval = env.BOT_PILOT_FINAL_EVALUATION === 'true';
		if (
			typeof body.caseId !== 'string' ||
			(comparison || finalEval
				? typeof body.contextHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.contextHash)
				: body.contextHash !== undefined) ||
			Object.keys(body).some((key) => !['caseId', 'contextHash'].includes(key))
		)
			return json({ error: 'Invalid case request' }, 400);
		return handleCase(env, body.caseId, body.contextHash as string | undefined);
	},
};
