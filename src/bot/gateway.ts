import { BotBudgetLedger, type CumulativeInferenceCaps, type D1DatabaseLike } from './budget';
import { BOT_GROUNDED_BUDGET, readBotAdmissionLimits, readBotKillSwitches } from './config';
import { normalizeRequest, type AuthorizedContext } from './contracts';
import { collectInitialGroundedSources, createGroundedToolExecutor, runGroundedConversation } from './grounded-generation';
import { queryDeterministic, type BotQueryResult } from './queries';
import { providerFailureDisposition } from './inference';
import { GROUNDED_INFERENCE_TIMEOUT_MS, WorkersAiProvider, WorkersAiProviderError } from './workers-ai';
import { selectBotReaction } from './reactions';

export const BOT_GATEWAY_MESSAGE_PATH = '/api/internal/discord/bot/messages';
const MAX_BODY_BYTES = 24 * 1024;
const MAX_CONTEXT_MESSAGES = 8;
const MAX_CONTEXT_MESSAGE_CHARS = 2_000;
const MAX_CONTEXT_MESSAGE_BYTES = 4_000;
const MAX_CONTEXT_TOTAL_BYTES = 12_000;
const MAX_GATEWAY_REPLY_CHARS = 1_900;
const SNOWFLAKE = /^\d{17,20}$/;

type GatewayEnv = {
	rustkore_db: D1DatabaseLike;
	BOT_ENABLED?: string;
	BOT_AI_ENABLED?: string;
	BOT_GATEWAY_ENABLED?: string;
	BOT_DAILY_REQUEST_LIMIT?: string;
	BOT_DAILY_ACTOR_LIMIT?: string;
	BOT_LEDGER_HMAC_SECRET?: string;
	BOT_GATEWAY_HMAC_SECRET?: string;
	BOT_GATEWAY_SERVER_ID?: string;
	BOT_GATEWAY_CHANNEL_IDS?: string;
	DISCORD_APPLICATION_ID?: string;
	AI?: { run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
};

type GatewayMessage = {
	messageId: string;
	guildId: string;
	channelId: string;
	authorId: string;
	content: string;
	locale?: string;
	replyToMessageId?: string | null;
	contextRelationship?: 'new_message' | 'reply_to_bot' | 'reply_to_project_message' | 'unknown';
	contextUnavailable?: boolean;
	context?: Array<{ messageId: string; speaker: 'participant' | 'assistant'; content: string }>;
};

function json(body: unknown, status = 200) {
	return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

function deterministicReplyText(result: BotQueryResult): string {
	const links: string[] = [];
	for (const citation of result.citations.slice(0, 3)) {
		let url: URL;
		try {
			url = new URL(citation.url);
		} catch {
			continue;
		}
		if (url.protocol !== 'https:') continue;
		const label = citation.label.replace(/[\[\]\r\n]/g, ' ').slice(0, 120);
		const link = `[${label}](${url.href.replace(/\)/g, '%29')})`;
		const candidate = `${result.text}\n\n${[...links, link].join(' · ')}`;
		if (candidate.length <= MAX_GATEWAY_REPLY_CHARS) links.push(link);
	}
	return links.length ? `${result.text}\n\n${links.join(' · ')}` : result.text;
}

function equalBytes(a: Uint8Array, b: Uint8Array) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}

async function readBody(request: Request): Promise<string | null> {
	const declared = request.headers.get('content-length');
	if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY_BYTES)) return null;
	if (!request.body) return '';
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_BODY_BYTES) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.length;
	}
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return null;
	}
}

async function authenticated(request: Request, raw: string, secret: string) {
	const timestampText = request.headers.get('x-rk-timestamp') ?? '';
	const nonce = request.headers.get('x-rk-nonce') ?? '';
	const signature = request.headers.get('x-rk-signature') ?? '';
	if (!/^\d{10}$/.test(timestampText) || !/^[0-9a-f-]{36}$/i.test(nonce) || !/^[0-9a-f]{64}$/i.test(signature)) return false;
	if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestampText)) > 300) return false;
	const message = `rk-bot-gateway-v1\n${request.method}\n${new URL(request.url).pathname}\n${timestampText}\n${nonce}\n${raw}`;
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
	const supplied = Uint8Array.from(signature.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16));
	return equalBytes(expected, supplied);
}

function parseMessage(value: unknown): GatewayMessage | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const item = value as Record<string, unknown>;
	if (
		Object.keys(item).some(
			(key) =>
				![
					'messageId',
					'guildId',
					'channelId',
					'authorId',
					'content',
					'locale',
					'replyToMessageId',
					'contextRelationship',
					'contextUnavailable',
					'context',
				].includes(key),
		)
	)
		return null;
	for (const key of ['messageId', 'guildId', 'channelId', 'authorId'] as const)
		if (typeof item[key] !== 'string' || !SNOWFLAKE.test(item[key] as string)) return null;
	if (
		typeof item.content !== 'string' ||
		!item.content.trim() ||
		item.content.length > 2_000 ||
		new TextEncoder().encode(item.content).length > 6_000
	)
		return null;
	if (item.locale !== undefined && (typeof item.locale !== 'string' || item.locale.length > 32)) return null;
	if (
		item.contextRelationship !== undefined &&
		!['new_message', 'reply_to_bot', 'reply_to_project_message', 'unknown'].includes(String(item.contextRelationship))
	)
		return null;
	if (item.contextUnavailable !== undefined && typeof item.contextUnavailable !== 'boolean') return null;
	if (
		item.replyToMessageId !== undefined &&
		item.replyToMessageId !== null &&
		(typeof item.replyToMessageId !== 'string' || !SNOWFLAKE.test(item.replyToMessageId))
	)
		return null;
	if (item.context !== undefined && (!Array.isArray(item.context) || item.context.length > MAX_CONTEXT_MESSAGES)) return null;
	const context = (item.context ?? []) as unknown[];
	if (context.length && !item.replyToMessageId) return null;
	if (item.contextUnavailable === true && (context.length || item.replyToMessageId)) return null;
	let totalContextBytes = 0;
	for (const entry of context) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
		const message = entry as Record<string, unknown>;
		if (Object.keys(message).some((key) => !['messageId', 'speaker', 'content', 'guildId', 'channelId'].includes(key))) return null;
		if (typeof message.messageId !== 'string' || !SNOWFLAKE.test(message.messageId)) return null;
		if (message.guildId !== item.guildId || message.channelId !== item.channelId) return null;
		if (message.speaker !== 'participant' && message.speaker !== 'assistant') return null;
		if (
			typeof message.content !== 'string' ||
			message.content.length > MAX_CONTEXT_MESSAGE_CHARS ||
			new TextEncoder().encode(message.content).byteLength > MAX_CONTEXT_MESSAGE_BYTES
		)
			return null;
		totalContextBytes += new TextEncoder().encode(message.content).byteLength;
	}
	if (totalContextBytes > MAX_CONTEXT_TOTAL_BYTES) return null;
	if (item.replyToMessageId && !context.some((entry) => (entry as Record<string, unknown>).messageId === item.replyToMessageId))
		return null;
	return item as unknown as GatewayMessage;
}

function authorizedChannel(env: GatewayEnv, event: GatewayMessage) {
	const channels = (env.BOT_GATEWAY_CHANNEL_IDS ?? '')
		.split(',')
		.map((value) => value.trim())
		.filter(Boolean);
	return env.BOT_GATEWAY_SERVER_ID === event.guildId && channels.includes(event.channelId);
}

function contextualQuestion(event: GatewayMessage) {
	const context = event.context ?? [];
	return context.length
		? `${context.map((item) => `${item.speaker === 'assistant' ? 'Assistant' : 'Participant'}: ${item.content}`).join('\n')}\nCurrent participant message: ${event.content}`
		: event.content;
}

export function hasUnresolvedContextReference(question: string, contextMessageCount: number): boolean {
	return (
		contextMessageCount === 0 &&
		/^\s*(?:(?:and|but)\s+)?(?:(?:what if|what about|how does|why does|is|does|can|could|e se|como|por que)\s+)?(that|this|it|those|these|there|isso|esse|essa|esses|essas|aquilo)\b/i.test(
			question,
		)
	);
}

export function localeForQuestion(question: string, fallback = 'en') {
	const text = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (
		/\b(o que|que|como|qual|quais|porque|projeto|funciona|devera|esta|sao|entre|navegacao|arquiteturais|autenticados|nao|onde|quando|obrigado|obrigada|oi|ola)\b/.test(
			text,
		)
	)
		return 'pt-BR';
	if (/\b(what|which|how|why|where|when|do|does|need|lease|should|work|project|between|implemented|planned)\b/.test(text)) return 'en';
	return fallback;
}

export async function handleGatewayBotMessage(
	request: Request,
	env: GatewayEnv,
	options: {
		inferenceCaps?: CumulativeInferenceCaps;
	} = {},
): Promise<Response | null> {
	const url = new URL(request.url);
	if (url.pathname !== BOT_GATEWAY_MESSAGE_PATH) return null;
	if (request.method !== 'POST') return json({ status: 'rejected', stage: 'request_validation', code: 'method_not_allowed' }, 405);
	if ((request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json')
		return json({ status: 'rejected', stage: 'request_validation', code: 'unsupported_content_type' }, 415);
	const raw = await readBody(request);
	if (raw === null) return json({ status: 'rejected', stage: 'request_validation', code: 'request_too_large' }, 413);
	if (!env.BOT_GATEWAY_HMAC_SECRET || new TextEncoder().encode(env.BOT_GATEWAY_HMAC_SECRET).length < 32)
		return json({ status: 'unavailable', stage: 'authentication', code: 'gateway_auth_unavailable' }, 503);
	if (!(await authenticated(request, raw, env.BOT_GATEWAY_HMAC_SECRET)))
		return json({ status: 'rejected', stage: 'authentication', code: 'hmac_rejected' }, 401);
	let event: GatewayMessage | null;
	try {
		event = parseMessage(JSON.parse(raw));
	} catch {
		event = null;
	}
	if (!event) return json({ status: 'rejected', stage: 'request_validation', code: 'invalid_gateway_message' }, 400);
	if (!readBotKillSwitches(env).bot || !readBotKillSwitches(env).gateway) return json({ status: 'ignored' });
	if (!authorizedChannel(env, event) || !env.BOT_LEDGER_HMAC_SECRET) return json({ status: 'ignored' });
	const rawQuestion = contextualQuestion(event);
	const context: AuthorizedContext = {
		visibility: 'public_project',
		serverId: event.guildId,
		channelId: event.channelId,
		conversationId: event.channelId,
		relationship: event.contextUnavailable
			? 'unknown'
			: (event.contextRelationship ?? (event.replyToMessageId ? 'reply_to_bot' : 'new_message')),
		references: event.replyToMessageId
			? [
					{
						id: event.replyToMessageId,
						kind: 'discord_correlation',
						label: 'Direct message context',
						url: `https://discord.com/channels/${event.guildId}/${event.channelId}/${event.replyToMessageId}`,
					},
				]
			: [],
	};
	const normalized = await normalizeRequest(
		{
			requestId: event.messageId,
			transport: 'discord_gateway',
			serverId: event.guildId,
			channelId: event.channelId,
			actorId: event.authorId,
			actorKind: 'human',
			text: event.content,
			locale: localeForQuestion(rawQuestion, event.locale ?? 'en'),
			addressed: true,
		},
		context,
		env.BOT_LEDGER_HMAC_SECRET,
	);
	if (!normalized.ok) return json({ status: 'rejected', stage: 'request_validation', code: 'invalid_gateway_message' }, 400);
	const locale = normalized.value.locale ?? 'en';
	const ledger = new BotBudgetLedger(env.rustkore_db);
	const admission = await ledger.beginInteractionRequest(
		normalized.value.requestKey,
		normalized.value.actorKey,
		readBotAdmissionLimits(env),
	);
	if (admission === 'duplicate') return json({ status: 'duplicate' });
	if (admission !== 'created') {
		const reason = safeAdmissionReason(admission);
		return json({ status: 'unavailable', stage: 'admission', code: 'request_not_admitted', reason }, 503);
	}
	const admitted = true;
	try {
		if (event.contextUnavailable) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			const portuguese = locale.toLowerCase().startsWith('pt');
			return json({
				status: 'answer',
				content: portuguese
					? 'Não tenho o contexto dessa conversa disponível. Pode repetir o assunto ou responder à mensagem relevante?'
					: 'I do not have that conversation context available. Please restate the topic or reply to the relevant message.',
				reaction: '❓',
			});
		}
		const deterministic = await queryDeterministic(env.rustkore_db as D1Database, event.content, normalized.value.locale);
		if (deterministic.status === 'social') {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({
				status: 'answer',
				content: '',
				reaction: selectBotReaction(deterministic.text === '👋' ? 'greeting' : 'acknowledgement'),
			});
		}
		if (deterministic.status === 'unavailable' || (deterministic.status === 'out_of_scope' && !event.replyToMessageId)) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({ status: 'answer', content: deterministic.text, reaction: null });
		}
		if (hasUnresolvedContextReference(rawQuestion, event.context?.length ?? 0)) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({
				status: 'answer',
				content: locale.toLowerCase().startsWith('pt')
					? 'Qual componente ou comportamento você quer esclarecer?'
					: 'Which component or behavior would you like clarified?',
				reaction: '❓',
			});
		}
		if (!readBotKillSwitches(env).ai || !env.AI) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			if (deterministic.status === 'answer' || deterministic.status === 'stale') {
				return json({
					status: 'answer',
					content: deterministicReplyText(deterministic),
					citations: deterministic.citations,
					reaction: null,
				});
			}
			return json({
				status: 'answer',
				content: locale.toLowerCase().startsWith('pt')
					? 'Encontrei fontes públicas relacionadas, mas não uma resposta direta.'
					: 'I found related public sources, but not a direct answer.',
				reaction: '⚠️',
			});
		}
		try {
			const toolExecutor = createGroundedToolExecutor(env.rustkore_db as D1Database, locale);
			const prepared = await collectInitialGroundedSources(env.rustkore_db as D1Database, rawQuestion, locale, deterministic, toolExecutor);
			const result = await runGroundedConversation(
				{
					request: normalized.value,
					initialSources: prepared.sources,
					context: event.context?.length
						? {
								serverId: event.guildId,
								channelId: event.channelId,
								conversationId: event.channelId,
								actorKey: normalized.value.actorKey,
								snippets: event.context.map((item) => ({
									messageId: item.messageId,
									relationship: item.speaker === 'assistant' ? 'assistant_reply' : 'participant_context',
									text: item.content,
								})),
							}
						: undefined,
					provider: new WorkersAiProvider(env.AI, GROUNDED_INFERENCE_TIMEOUT_MS),
					ledger,
					model: BOT_GROUNDED_BUDGET.modelId,
					maxReplyChars: BOT_GROUNDED_BUDGET.maxGatewayReplyChars,
					cumulativeCaps: options.inferenceCaps,
				},
				toolExecutor,
			);
			if (result.status === 'rejected') {
				const contentRejected = CONTENT_VALIDATION_REASONS.has(result.reason);
				const inferenceReservationRejected = INFERENCE_RESERVATION_REASONS.has(result.reason);
				const responseStatus = contentRejected ? 502 : 503;
				const stage = contentRejected
					? 'inference_validation'
					: inferenceReservationRejected
						? 'inference_reservation'
						: 'grounded_generation';
				const code = contentRejected
					? 'inference_validation_rejected'
					: inferenceReservationRejected
						? 'inference_not_reserved'
						: 'grounded_generation_failed';
				const reason = safeGroundedFailureReason(result.reason);
				console.warn('bot_grounded_generation_rejected', {
					stage,
					code,
					reason,
					httpStatus: responseStatus,
				});
				return json(
					{
						status: contentRejected ? 'rejected' : 'unavailable',
						admitted,
						stage,
						code,
						reason,
					},
					responseStatus,
				);
			}
			const reaction = result.status === 'clarify' ? '❓' : result.status === 'insufficient' ? '⚠️' : null;
			console.info('bot_grounded_generation_completed', {
				stage: 'response_validation',
				code: 'grounded_answer_accepted',
				outcome: result.status,
				modelCalls: result.modelCalls,
				toolCalls: result.toolCalls,
				citationCount: result.citations.length,
				httpStatus: 200,
			});
			return json({ status: 'answer', content: result.text, citations: result.citations, reaction });
		} catch (error) {
			let providerReason = 'unknown';
			if (error instanceof WorkersAiProviderError) {
				providerReason = safeGroundedFailureReason(error.failure.code);
				const disposition = providerFailureDisposition(error.failure);
				if (disposition === 'daily_limit') {
					await ledger.markProviderLimited(normalized.value.requestKey, 1).catch(() => {});
				} else if (disposition === 'release') {
					await ledger.release(normalized.value.requestKey, 1, 'provider_rejected').catch(() => {});
				} else {
					await ledger.markUncertain(normalized.value.requestKey, 1, 'provider_uncertain').catch(() => {});
				}
			}
			await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
			console.warn('bot_inference_failed', {
				stage: 'inference',
				code: 'provider_request_failed',
				reason: error instanceof WorkersAiProviderError ? safeGroundedFailureReason(error.failure.code) : 'unknown',
				httpStatus: 503,
			});
			return json({ status: 'unavailable', admitted, stage: 'inference', code: 'provider_request_failed', reason: providerReason }, 503);
		}
	} catch {
		await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
		return json({ status: 'unavailable', admitted, stage: 'worker_processing', code: 'conversation_processing_failed' }, 503);
	}
}

const GROUNDED_FAILURE_REASONS = new Set([
	'invalid_model_plan',
	'invalid_tool_plan',
	'invalid_final_answer',
	'model_plan_format_invalid',
	'model_answer_format_invalid',
	'invented_source_reference',
	'citation_not_relevant',
	'answer_lacks_relevant_evidence',
	'native_tool_call_shape_invalid',
	'native_tool_arguments_invalid',
	'native_tool_call_limit_exceeded',
	'native_choice_count_invalid',
	'native_usage_invalid',
	'native_response_shape_invalid',
	'unsupported_native_tool_call',
	'invalid_tool_call_arguments',
	'tool_call_limit_exceeded',
	'unauthorized_tool',
	'unauthorized_repository',
	'context_isolation_failed',
	'context_reference_missing',
	'invalid_output_budget',
	'attempt_limit',
	'execution_deadline',
	'context_limit',
	'read_only_tool_failed',
	'citation_not_in_prompt',
	'answer_without_verified_reference',
	'inference_not_reserved',
	'active_user',
	'uncertain_cooldown',
	'attempt_limit',
	'budget_exhausted',
	'provider_limited',
	'request_not_active',
	'storage_error',
	'duplicate',
	'not_reserved',
	'daily_limit',
	'temporary_limit',
	'provider_rejected',
	'provider_uncertain',
	'provider_output_truncated',
	'usage_unavailable',
	'usage_outside_contract',
	'reservation_failed',
	'model_mismatch',
	'invalid_provider_response',
	'invalid_model_answer',
	'provider_error',
	'429',
	'3036',
	'3040',
	'3006',
	'3007',
	'3008',
	'5035',
	'5007',
]);

const CONTENT_VALIDATION_REASONS = new Set([
	'invalid_model_plan',
	'invalid_tool_plan',
	'invalid_final_answer',
	'model_plan_format_invalid',
	'model_answer_format_invalid',
	'invented_source_reference',
	'citation_not_relevant',
	'answer_lacks_relevant_evidence',
	'native_tool_call_shape_invalid',
	'native_tool_arguments_invalid',
	'native_tool_call_limit_exceeded',
	'unsupported_native_tool_call',
	'invalid_tool_call_arguments',
	'tool_call_limit_exceeded',
	'unauthorized_tool',
	'unauthorized_repository',
	'citation_not_in_prompt',
	'answer_without_verified_reference',
]);

function safeGroundedFailureReason(reason: string): string {
	return GROUNDED_FAILURE_REASONS.has(reason) ? reason : 'unknown';
}

const ADMISSION_FAILURE_REASONS = new Set([
	'active_user',
	'attempt_limit',
	'budget_exhausted',
	'actor_limited',
	'global_limited',
	'storage_error',
]);

function safeAdmissionReason(reason: string): string {
	return ADMISSION_FAILURE_REASONS.has(reason) ? reason : 'unknown';
}

const INFERENCE_RESERVATION_REASONS = new Set([
	'active_user',
	'uncertain_cooldown',
	'attempt_limit',
	'budget_exhausted',
	'provider_limited',
	'request_not_active',
	'storage_error',
	'duplicate',
	'not_reserved',
]);
