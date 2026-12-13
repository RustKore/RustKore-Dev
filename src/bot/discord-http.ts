import { readBotAdmissionLimits, readBotKillSwitches } from './config';
import { deriveLedgerKey, normalizeRequest, type AuthorizedContext } from './contracts';
import { BotBudgetLedger, type D1DatabaseLike } from './budget';
import { RequestRateLimiter } from './limits';
import { queryDeterministic, type BotQueryResult } from './queries';
import { retrieveAfterDeterministicWithArchitecture, type KnowledgeEvidence } from './knowledge';
import { inferenceAllowed, providerFailureDisposition, usageNeurons } from './inference';
import {
	buildSelectionEnvelope,
	composeSelectedEvidence,
	evidenceInSelectionEnvelope,
	type EvidenceSelection,
	type SelectableEvidence,
} from './hybrid';
import { WorkersAiSelector, WorkersAiProviderError } from './workers-ai';
import { recordBotOperationalMetric } from './metrics';

export const DISCORD_INTERACTION_PATH = '/api/bot/interactions';
export const DISCORD_BODY_LIMIT = 16 * 1024;
const OFFICIAL_GUILD = '1578496950393639105';
const DIRECT_CHANNELS = new Set(['1578496951165526028', '1578604376610709534']);
const TIMESTAMP_WINDOW_SECONDS = 300;
const MAX_REPLY_CHARS = 1_900;
const limiter = new RequestRateLimiter({ perActor: 6, perConversation: 60, windowMs: 60_000, maxKeys: 10_000 });

export function validateAiSelection(
	selection: unknown,
	evidence: SelectableEvidence[],
	usage: { inputTokens: number; outputTokens: number },
): selection is EvidenceSelection {
	if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return false;
	const value = selection as { status?: unknown; evidenceIds?: unknown };
	if (Object.keys(selection).length !== 2 || Object.keys(selection).some((key) => key !== 'status' && key !== 'evidenceIds')) return false;
	if (!['select', 'insufficient', 'clarify', 'social'].includes(String(value.status)) || !Array.isArray(value.evidenceIds)) return false;
	const ids = value.evidenceIds;
	if (ids.length > 5 || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) return false;
	const byId = new Map(evidence.map((item) => [item.id, item]));
	if (ids.some((id) => !byId.has(id))) return false;
	const selected = new Set(ids as string[]);
	for (const id of selected) {
		for (const required of byId.get(id)?.requiredEvidenceIds ?? []) if (!selected.has(required)) return false;
	}
	if (value.status === 'select' ? ids.length === 0 : ids.length !== 0) return false;
	return usageNeurons(usage) !== null;
}

type Env = {
	rustkore_db: D1DatabaseLike;
	API_RATE_LIMITER?: { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> };
	BOT_ENABLED?: string;
	BOT_AI_ENABLED?: string;
	BOT_GATEWAY_ENABLED?: string;
	BOT_DAILY_REQUEST_LIMIT?: string;
	BOT_DAILY_ACTOR_LIMIT?: string;
	DISCORD_APPLICATION_ID?: string;
	DISCORD_APPLICATION_PUBLIC_KEY?: string;
	BOT_LEDGER_HMAC_SECRET?: string;
	DISCORD_TASKS_FORUM_CHANNEL_ID?: string;
	DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID?: string;
	DISCORD_ISSUES_FORUM_CHANNEL_ID?: string;
	AI?: { run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
};

type InteractionResponse =
	| { type: 1 }
	| { type: 4; data: { content: string; flags?: 64; allowed_mentions: { parse: [] } } }
	| { type: 5; data: { flags?: 64; allowed_mentions: { parse: [] } } };
const response = (body: InteractionResponse, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const privateReply = (content: string) =>
	response({ type: 4, data: { content: content.slice(0, MAX_REPLY_CHARS), flags: 64, allowed_mentions: { parse: [] } } });
const hex = (value: string) => /^[0-9a-f]{128}$/i.test(value);
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);

async function verifySignature(request: Request, body: Uint8Array, publicKeyHex: string): Promise<boolean> {
	const signatureHex = request.headers.get('X-Signature-Ed25519') ?? '';
	const timestamp = request.headers.get('X-Signature-Timestamp') ?? '';
	if (!hex(signatureHex) || !/^\d{10,13}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
	const seconds = Number(timestamp);
	if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1_000 - seconds) > TIMESTAMP_WINDOW_SECONDS) return false;
	try {
		const keyBytes = Uint8Array.from(publicKeyHex.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
		const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'Ed25519' }, false, ['verify']);
		const signed = new Uint8Array(timestamp.length + body.byteLength);
		signed.set(new TextEncoder().encode(timestamp));
		signed.set(body, timestamp.length);
		const signature = Uint8Array.from(signatureHex.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
		return crypto.subtle.verify('Ed25519', key, signature, signed);
	} catch {
		return false;
	}
}

function allowedConversation(payload: any, env: Env): boolean {
	if (payload.guild_id !== OFFICIAL_GUILD || !snowflake(payload.channel_id)) return false;
	const channel = payload.channel;
	if (!channel || channel.id !== payload.channel_id || !Number.isInteger(channel.type)) return false;
	if (channel.type === 0 && DIRECT_CHANNELS.has(channel.id)) return true;
	const parents = new Set(
		[env.DISCORD_TASKS_FORUM_CHANNEL_ID, env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID, env.DISCORD_ISSUES_FORUM_CHANNEL_ID].filter(Boolean),
	);
	if (channel.type === 15) return parents.has(channel.id);
	if (channel.type !== 11 || !snowflake(channel.parent_id)) return false;
	return parents.has(channel.parent_id);
}

function extractQuestion(payload: any): { question: string; context: AuthorizedContext } | null {
	const channelId = payload.channel_id as string;
	if (payload.data?.type === 1 && payload.data?.name === 'ask') {
		const options = payload.data.options;
		if (
			!Array.isArray(options) ||
			options.length !== 1 ||
			!['question', 'pergunta'].includes(options[0]?.name) ||
			typeof options[0]?.value !== 'string'
		)
			return null;
		return {
			question: options[0].value,
			context: {
				visibility: 'public_project',
				serverId: payload.guild_id,
				channelId,
				conversationId: channelId,
				relationship: 'new_message',
				references: [],
			},
		};
	}
	if (payload.data?.type === 3 && ['Ask RustKore', 'Perguntar ao RustKore'].includes(payload.data?.name)) {
		const targetId = payload.data.target_id;
		const message = snowflake(targetId) ? payload.data.resolved?.messages?.[targetId] : null;
		if (
			!message ||
			message.id !== targetId ||
			message.channel_id !== channelId ||
			!snowflake(message.author?.id) ||
			message.author?.bot ||
			message.webhook_id ||
			typeof message.content !== 'string' ||
			new TextEncoder().encode(message.content).byteLength > 4_000
		)
			return null;
		return {
			question: message.content,
			context: {
				visibility: 'public_project',
				serverId: payload.guild_id,
				channelId,
				conversationId: channelId,
				relationship: 'linked_project_artifact',
				references: [
					{
						id: targetId,
						kind: 'discord_correlation',
						label: 'Selected public Discord message',
						url: `https://discord.com/channels/${payload.guild_id}/${channelId}/${targetId}`,
					},
				],
			},
		};
	}
	return null;
}

function formattedQuery(result: BotQueryResult): string {
	const citations = result.citations.slice(0, 3).map((item) => `[${item.label}](${item.url})`);
	const citationText = citations.join(' · ');
	const textLimit = Math.max(0, MAX_REPLY_CHARS - (citationText ? citationText.length + 2 : 0));
	return `${result.text.slice(0, textLimit)}${citationText ? `\n\n${citationText}` : ''}`;
}
function localeOf(payload: any) {
	return typeof payload.locale === 'string' ? payload.locale : typeof payload.guild_locale === 'string' ? payload.guild_locale : 'en';
}
function localeForQuestion(question: string, fallback: string): string {
	const text = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (/[ãõç]/i.test(question) || /\b(como|qual|quais|porque|projeto|funciona|devera|est[aá]|sao|entre|navegacao)\b/.test(text))
		return 'pt-BR';
	if (/\b(what|which|how|why|where|when|does|should|work|project|between|implemented|planned)\b/.test(text)) return 'en';
	return fallback;
}
function messageFor(payload: any, pt: string, en: string) {
	return localeOf(payload).toLowerCase().startsWith('pt') ? pt : en;
}

function evidenceCitation(evidence: KnowledgeEvidence) {
	return {
		id: evidence.id,
		kind:
			evidence.source.type === 'roadmap'
				? ('roadmap' as const)
				: evidence.source.type === 'architecture'
					? ('architecture' as const)
					: ('repository_file' as const),
		label:
			`${evidence.source.repository === 'rustkore' ? 'RustKore' : 'RustKore-DEV'}: ${evidence.source.title}${evidence.source.section ? ` — ${evidence.source.section}` : ''}`.slice(
				0,
				160,
			),
		url: evidence.source.url,
		state: evidence.state,
	};
}

function knowledgeReply(payload: any, status: 'ambiguous' | 'none' | 'unavailable') {
	if (status === 'unavailable')
		return messageFor(
			payload,
			'A fonte está temporariamente indisponível. Tente novamente mais tarde.',
			'The source is temporarily unavailable. Please try again later.',
		);
	if (status === 'ambiguous')
		return messageFor(
			payload,
			'Não consegui identificar com segurança o aspecto do RustKore. Você pode especificar o componente ou comportamento?',
			'I could not identify the RustKore aspect with confidence. Could you specify the component or behavior?',
		);
	return messageFor(
		payload,
		'Não encontrei evidências públicas suficientes para responder a essa pergunta.',
		'I could not find enough public evidence to answer that question.',
	);
}

function relatedSourcesReply(payload: any, evidence: KnowledgeEvidence[]) {
	const links = evidence.slice(0, 3).map(evidenceCitation);
	const languagePt = localeOf(payload).toLowerCase().startsWith('pt');
	const text = languagePt
		? 'Encontrei fontes relacionadas, mas não uma resposta objetiva que corresponda diretamente à pergunta.'
		: 'I found related sources, but not a direct, deterministic answer to this question.';
	return `${text}\n\n${links.map((item) => `[${item.label}](${item.url})`).join(' · ')}`.slice(0, MAX_REPLY_CHARS);
}

type InteractionExecutionContext = { waitUntil(promise: Promise<unknown>): void };
const webhookBase = (applicationId: string, token: string) =>
	`https://discord.com/api/v10/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(token)}/messages/@original`;

async function editOriginalResponse(payload: any, content: string): Promise<boolean> {
	const token = payload.token;
	if (typeof token !== 'string' || token.length < 1 || token.length > 256) return false;
	try {
		const result = await fetch(webhookBase(payload.application_id, token), {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ content: content.slice(0, MAX_REPLY_CHARS), allowed_mentions: { parse: [] } }),
			signal: AbortSignal.timeout(4_000),
		});
		return result.ok;
	} catch {
		// The original reply may have expired or Discord may be unavailable; never retry a tokenized URL.
		return false;
	}
}

async function finishDeferredInference(input: {
	payload: any;
	ledger: BotBudgetLedger;
	requestKey: string;
	attempt: number;
	estimateNeurons: number;
	startedAt: number;
	provider: WorkersAiSelector;
	envelope: NonNullable<ReturnType<typeof buildSelectionEnvelope>>;
	evidence: SelectableEvidence[];
	question: string;
}): Promise<void> {
	const { payload, ledger, requestKey, attempt, estimateNeurons, startedAt, provider, envelope, evidence, question } = input;
	let responseEditAttempted = false;
	const inferenceStartedAt = performance.now();
	try {
		const answer = await provider.select(envelope, evidence);
		const inferenceMs = performance.now() - inferenceStartedAt;
		if (answer.validation === 'rejected') {
			const settlement = answer.usage ? await ledger.settle(requestKey, attempt, answer.usage) : 'uncertain';
			if (!answer.usage || (settlement !== 'settled' && settlement !== 'over_budget'))
				await ledger.markUncertain(requestKey, attempt, 'usage_unavailable').catch(() => {});
			responseEditAttempted = true;
			await editOriginalResponse(payload, knowledgeReply(payload, 'none'));
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			if (answer.usage && (settlement === 'settled' || settlement === 'over_budget')) {
				recordBotOperationalMetric({
					event: 'inference_failed',
					reason: 'invalid_response',
					inferenceMs,
					reservedNeurons: estimateNeurons,
					totalMs: performance.now() - startedAt,
				});
			} else {
				recordBotOperationalMetric({
					event: 'inference_uncertain',
					inferenceMs,
					reservedNeurons: estimateNeurons,
					totalMs: performance.now() - startedAt,
				});
			}
			return;
		}
		const actualNeurons = usageNeurons(answer.usage);
		const settlement = await ledger.settle(requestKey, attempt, answer.usage);
		if (settlement !== 'settled' || actualNeurons === null) {
			await ledger.markUncertain(requestKey, attempt, 'usage_unavailable').catch(() => {});
			await ledger.finishRequest(requestKey, 'failed').catch(() => {});
			await editOriginalResponse(payload, knowledgeReply(payload, 'none'));
			recordBotOperationalMetric({
				event: 'inference_uncertain',
				inferenceMs,
				reservedNeurons: estimateNeurons,
				totalMs: performance.now() - startedAt,
			});
			return;
		}
		const composed = composeSelectedEvidence(answer.selection, evidence, payload.locale ?? payload.guild_locale ?? 'en', question);
		responseEditAttempted = true;
		const delivered = await editOriginalResponse(payload, composed.text);
		await ledger.finishRequest(requestKey, delivered ? 'completed' : 'failed').catch(() => {});
		if (delivered && actualNeurons !== null) {
			recordBotOperationalMetric({
				event: 'inference_completed',
				inferenceMs,
				estimatedNeurons: estimateNeurons,
				actualNeurons,
				inputTokens: answer.usage.inputTokens,
				outputTokens: answer.usage.outputTokens,
				...(answer.usage.reasoningTokens === undefined ? {} : { reasoningTokens: answer.usage.reasoningTokens }),
				totalMs: performance.now() - startedAt,
			});
		} else {
			recordBotOperationalMetric({
				event: 'inference_failed',
				reason: 'delivery_failed',
				inferenceMs,
				reservedNeurons: estimateNeurons,
				totalMs: performance.now() - startedAt,
			});
		}
	} catch (error) {
		const inferenceMs = performance.now() - inferenceStartedAt;
		let failureReason: 'daily_limit' | 'temporary_limit' | 'provider_rejected' | 'provider_error' | 'invalid_response' = 'provider_error';
		let uncertain = false;
		if (error instanceof WorkersAiProviderError) {
			if (error.failure.code === 'invalid_provider_response' || error.failure.code === 'invalid_model_answer')
				failureReason = 'invalid_response';
			const disposition = providerFailureDisposition(error.failure);
			if (disposition === 'daily_limit') {
				failureReason = 'daily_limit';
				await ledger.markProviderLimited(requestKey, attempt).catch(() => {});
			} else if (disposition === 'release') {
				failureReason = 'provider_rejected';
				await ledger.release(requestKey, attempt, 'provider_rejected').catch(() => {});
			} else {
				failureReason = disposition === 'temporary_limit' ? 'temporary_limit' : 'provider_error';
				uncertain = disposition === 'uncertain' || disposition === 'temporary_limit';
				await ledger.markUncertain(requestKey, attempt, 'provider_uncertain').catch(() => {});
			}
		} else {
			uncertain = true;
			await ledger.markUncertain(requestKey, attempt, 'provider_uncertain').catch(() => {});
		}
		if (!responseEditAttempted) {
			responseEditAttempted = true;
			await editOriginalResponse(payload, knowledgeReply(payload, 'unavailable'));
		}
		await ledger.finishRequest(requestKey, 'failed').catch(() => {});
		if (uncertain)
			recordBotOperationalMetric({
				event: 'inference_uncertain',
				inferenceMs,
				reservedNeurons: estimateNeurons,
				totalMs: performance.now() - startedAt,
			});
		recordBotOperationalMetric({
			event: 'inference_failed',
			reason: failureReason,
			inferenceMs,
			reservedNeurons: estimateNeurons,
			totalMs: performance.now() - startedAt,
		});
	}
}

export async function awaitWithinDeadline<T>(task: Promise<T>, deadline: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([
		task,
		new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error('interaction_deadline')), Math.max(1, deadline - performance.now()));
		}),
	]).finally(() => {
		if (timer) clearTimeout(timer);
	});
}

async function finishRequestWithinDeadline(
	ledger: BotBudgetLedger,
	requestKey: string,
	status: 'completed' | 'rejected' | 'failed',
	deadline: number,
): Promise<void> {
	const update = ledger.finishRequest(requestKey, status);
	try {
		await awaitWithinDeadline(update, deadline);
	} catch {
		void update.catch(() => {});
	}
}

async function readBodyWithinLimit(
	request: Request,
	deadline: number,
): Promise<{ ok: true; body: Uint8Array } | { ok: false; status: 400 | 408 | 413 }> {
	const reader = request.body?.getReader();
	if (!reader) return { ok: true, body: new Uint8Array() };
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await awaitWithinDeadline(reader.read(), deadline);
			if (done) break;
			total += value.byteLength;
			if (total > DISCORD_BODY_LIMIT) {
				void reader.cancel().catch(() => {});
				return { ok: false, status: 413 };
			}
			chunks.push(value);
		}
	} catch (error) {
		void reader.cancel().catch(() => {});
		return { ok: false, status: error instanceof Error && error.message === 'interaction_deadline' ? 408 : 400 };
	} finally {
		reader.releaseLock();
	}
	const body = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { ok: true, body };
}

export async function handleDiscordInteraction(request: Request, env: Env, ctx?: InteractionExecutionContext): Promise<Response> {
	const deadline = performance.now() + 2_700;
	const startedAt = performance.now();
	if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
	const contentType = (request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
	if (contentType !== 'application/json') return new Response(null, { status: 415 });
	const contentLength = request.headers.get('content-length');
	if (contentLength && !/^\d+$/.test(contentLength)) return new Response(null, { status: 400 });
	const declared = Number(contentLength ?? 0);
	if (declared > DISCORD_BODY_LIMIT) return new Response(null, { status: 413 });
	const read = await readBodyWithinLimit(request, deadline);
	if (!read.ok) return new Response(null, { status: read.status });
	const bytes = read.body;
	if (!env.DISCORD_APPLICATION_PUBLIC_KEY) return new Response(null, { status: 401 });
	let signatureValid = false;
	try {
		signatureValid = await awaitWithinDeadline(verifySignature(request, bytes, env.DISCORD_APPLICATION_PUBLIC_KEY), deadline);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!signatureValid) return new Response(null, { status: 401 });
	let payload: any;
	try {
		payload = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
	} catch {
		return new Response(null, { status: 400 });
	}
	if (
		!payload ||
		typeof payload !== 'object' ||
		Array.isArray(payload) ||
		payload.application_id !== env.DISCORD_APPLICATION_ID ||
		!snowflake(payload.id) ||
		!Number.isInteger(payload.type)
	)
		return new Response(null, { status: 400 });
	if (payload.type === 1) return response({ type: 1 });
	if (payload.type !== 2 || !allowedConversation(payload, env))
		return privateReply(
			messageFor(
				payload,
				'Este comando está disponível somente nos canais públicos autorizados do RustKore.',
				'This command is available only in RustKore public, authorized channels.',
			),
		);
	const command = extractQuestion(payload);
	if (!command)
		return privateReply(
			messageFor(
				payload,
				'Não consegui identificar uma pergunta suportada nessa interação. Use `/ask` para fazer uma pergunta específica sobre o projeto.',
				'I could not identify a supported question in this interaction. Use `/ask` to ask a specific question about the project.',
			),
		);
	const responseLocale = localeForQuestion(command.question, localeOf(payload));
	if (!env.BOT_ENABLED || !env.BOT_LEDGER_HMAC_SECRET || new TextEncoder().encode(env.BOT_LEDGER_HMAC_SECRET).byteLength < 32)
		return privateReply(
			messageFor(payload, 'O assistente está temporariamente indisponível.', 'The assistant is temporarily unavailable.'),
		);
	let normalized: Awaited<ReturnType<typeof normalizeRequest>>;
	try {
		normalized = await awaitWithinDeadline(
			normalizeRequest(
				{
					requestId: payload.id,
					transport: 'discord_http',
					serverId: payload.guild_id,
					channelId: payload.channel_id,
					actorId: payload.member?.user?.id,
					actorKind: payload.member?.user?.bot ? 'bot' : 'human',
					text: command.question,
					locale: responseLocale,
					addressed: true,
				},
				command.context,
				env.BOT_LEDGER_HMAC_SECRET,
			),
			deadline,
		);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!normalized.ok)
		return privateReply(messageFor(payload, 'Não foi possível validar esta pergunta.', 'This question could not be validated.'));
	let conversationKey: string;
	try {
		conversationKey = await awaitWithinDeadline(deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', payload.channel_id), deadline);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!limiter.admit(normalized.value.actorKey, conversationKey).allowed)
		return privateReply(
			messageFor(
				payload,
				'Você atingiu o limite temporário de perguntas. Tente novamente em instantes.',
				'You have reached the temporary question limit. Try again shortly.',
			),
		);
	if (env.API_RATE_LIMITER) {
		let rateLimitSuccess = false;
		try {
			rateLimitSuccess = (
				await awaitWithinDeadline(
					env.API_RATE_LIMITER.limit({ key: `bot-interactions:${request.headers.get('cf-connecting-ip') ?? 'unknown'}` }),
					deadline,
				)
			).success;
		} catch {
			return privateReply(messageFor(payload, 'Este canal está temporariamente indisponível.', 'This channel is temporarily unavailable.'));
		}
		if (!rateLimitSuccess)
			return privateReply(
				messageFor(
					payload,
					'Este canal está recebendo muitas solicitações. Tente novamente em instantes.',
					'This channel is receiving too many requests. Try again shortly.',
				),
			);
	}
	const ledger = new BotBudgetLedger(env.rustkore_db);
	const admitted = await awaitWithinDeadline(
		ledger.beginInteractionRequest(normalized.value.requestKey, normalized.value.actorKey, readBotAdmissionLimits(env)),
		deadline,
	).catch(() => 'storage_error' as const);
	if (admitted === 'duplicate')
		return privateReply(messageFor(payload, 'Esta interação já foi processada.', 'This interaction was already processed.'));
	if (admitted !== 'created')
		return privateReply(
			admitted === 'storage_error'
				? messageFor(payload, 'Não foi possível acessar o assistente agora.', 'The assistant could not be reached right now.')
				: messageFor(
						payload,
						'O limite de solicitações foi atingido. Tente novamente mais tarde.',
						'The request limit has been reached. Try again later.',
					),
		);
	try {
		if (!readBotKillSwitches(env).bot) {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'rejected', deadline);
			return privateReply(
				messageFor(payload, 'O assistente está temporariamente indisponível.', 'The assistant is temporarily unavailable.'),
			);
		}
		const deterministic = await awaitWithinDeadline(
			queryDeterministic(env.rustkore_db as D1Database, normalized.value.text, responseLocale),
			deadline,
		);
		const result =
			deterministic.status === 'out_of_scope' && command.context.relationship === 'linked_project_artifact'
				? { ...deterministic, status: 'ambiguous' as const, text: '' }
				: deterministic;
		if (result.status === 'answer' || result.status === 'stale') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			recordBotOperationalMetric({ event: 'deterministic_answer', totalMs: performance.now() - startedAt });
			return response({ type: 4, data: { content: formattedQuery(result), allowed_mentions: { parse: [] } } });
		}
		if (result.status === 'social') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			return privateReply(result.text);
		}
		// Protected deterministic sources must not be reconstructed through static retrieval or sent to AI.
		if (result.status === 'unavailable') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			return privateReply(result.text);
		}
		const resolution = await retrieveAfterDeterministicWithArchitecture(env.rustkore_db as D1Database, normalized.value.text, result);
		if (resolution.retrieval) {
			recordBotOperationalMetric({
				event: 'retrieval_completed',
				retrievalMs: resolution.retrieval.metrics.elapsedMs,
				evidenceCount: resolution.retrieval.evidence.length,
				excerptChars: resolution.retrieval.metrics.excerptChars,
			});
		}
		if (resolution.status !== 'evidence_available' || !inferenceAllowed(readBotKillSwitches(env)) || !env.AI || !ctx) {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			if (result.status === 'out_of_scope') {
				recordBotOperationalMetric({ event: 'inference_avoided', reason: 'out_of_scope', totalMs: performance.now() - startedAt });
				return privateReply(result.text);
			}
			if (resolution.status === 'evidence_available') {
				recordBotOperationalMetric({ event: 'inference_avoided', reason: 'disabled', totalMs: performance.now() - startedAt });
				return privateReply(relatedSourcesReply(payload, resolution.retrieval.evidence));
			}
			if (resolution.status === 'no_evidence') {
				recordBotOperationalMetric({
					event: 'retrieval_empty',
					retrievalMs: resolution.retrieval.metrics.elapsedMs,
					totalMs: performance.now() - startedAt,
				});
				recordBotOperationalMetric({
					event: 'inference_avoided',
					reason: result.status === 'ambiguous' ? 'ambiguous' : 'no_evidence',
					totalMs: performance.now() - startedAt,
				});
			}
			return privateReply(knowledgeReply(payload, result.status === 'ambiguous' ? 'ambiguous' : 'none'));
		}
		const evidence = resolution.retrieval.evidence;
		const selectionEvidence = evidence as SelectableEvidence[];
		const inferenceInput = buildSelectionEnvelope(normalized.value, selectionEvidence);
		if (!inferenceInput) {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			recordBotOperationalMetric({ event: 'inference_avoided', reason: 'context_too_large', totalMs: performance.now() - startedAt });
			return privateReply(knowledgeReply(payload, 'none'));
		}
		const admittedEvidence = evidenceInSelectionEnvelope(inferenceInput, selectionEvidence);
		const reservation = await awaitWithinDeadline(
			ledger.reserveInference(normalized.value.requestKey, normalized.value.actorKey, 1),
			deadline,
		).catch(() => ({ status: 'storage_error' as const }));
		if (reservation.status !== 'reserved') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'rejected', deadline);
			const reason =
				reservation.status === 'budget_exhausted'
					? 'budget_exhausted'
					: reservation.status === 'provider_limited'
						? 'provider_limited'
						: reservation.status === 'active_user'
							? 'active_user'
							: 'budget_denied';
			recordBotOperationalMetric({ event: 'inference_avoided', reason, totalMs: performance.now() - startedAt });
			return privateReply(messageFor(payload, 'Não foi possível elaborar a resposta agora.', 'I could not prepare an answer right now.'));
		}
		recordBotOperationalMetric({
			event: 'inference_reserved',
			estimateNeurons: reservation.estimate,
			totalMs: performance.now() - startedAt,
		});
		const deferred = await awaitWithinDeadline(Promise.resolve(response({ type: 5, data: { allowed_mentions: { parse: [] } } })), deadline);
		const provider = new WorkersAiSelector(env.AI);
		try {
			ctx.waitUntil(
				finishDeferredInference({
					payload,
					ledger,
					requestKey: normalized.value.requestKey,
					attempt: 1,
					estimateNeurons: reservation.estimate,
					startedAt,
					provider,
					envelope: inferenceInput,
					evidence: admittedEvidence,
					question: command.question,
				}),
			);
		} catch {
			await ledger.markUncertain(normalized.value.requestKey, 1, 'provider_uncertain').catch(() => {});
			await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
			return privateReply(messageFor(payload, 'Não foi possível iniciar o processamento.', 'Could not start processing.'));
		}
		return deferred;
	} catch {
		await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'failed', deadline);
		return privateReply(messageFor(payload, 'Não foi possível concluir a consulta agora.', 'The query could not be completed right now.'));
	}
}
