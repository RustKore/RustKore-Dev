import { createHash, createHmac, randomUUID } from 'node:crypto';
import { validateRepositoryToolCall } from './repository-tools.js';

const SNOWFLAKE = /^\d{17,20}$/;
const ALLOWED_REACTIONS = new Set(['👋', '👍', '🤝', '🫡', '💡', '👀', '🔎', '⏳', '✅', '❌', '⚠️', '❓']);
const FEEDBACK_REACTIONS = new Set(['👍', '👎', '❌', '🔄', '📚', '🔍']);
const MAX_CONTEXT_MESSAGES = 8;
const MAX_CONTEXT_MESSAGE_CHARS = 2_000;
const MAX_CONTEXT_MESSAGE_BYTES = 4_000;
const MAX_CONTEXT_TOTAL_BYTES = 12_000;
const MAX_RESPONSE_CHARS = 8_000;
const MAX_DISCORD_MESSAGE_CHARS = 1_900;
const MAX_REPOSITORY_TOOL_TIME_MS = 75_000;
const WORKER_CODES = new Set([
	'inference_validation_rejected',
	'grounded_generation_failed',
	'provider_request_failed',
	'conversation_processing_failed',
	'inference_not_reserved',
	'worker_http_error',
	'repository_tool_failed',
	'worker_invalid_response',
	'worker_timeout',
	'network_error',
	'unknown',
	'discord_missing_permissions',
	'discord_missing_access',
	'discord_api_error',
	'gateway_auth_unavailable',
	'hmac_rejected',
	'method_not_allowed',
	'unsupported_content_type',
	'request_too_large',
	'invalid_gateway_message',
	'request_not_admitted',
]);
const INFERENCE_REASONS = new Set([
	'invalid_model_plan',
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
	'invalid_tool_plan',
	'invalid_final_answer',
	'citation_not_in_prompt',
	'answer_without_verified_reference',
	'context_isolation_failed',
	'context_reference_missing',
	'invalid_output_budget',
	'attempt_limit',
	'execution_deadline',
	'context_limit',
	'read_only_tool_failed',
	'inference_not_reserved',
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
	'active_user',
	'uncertain_cooldown',
	'attempt_limit',
	'budget_exhausted',
	'actor_limited',
	'global_limited',
	'storage_error',
	'provider_limited',
	'request_not_active',
	'duplicate',
	'not_reserved',
]);
const FAILURE_STAGES = new Set([
	'worker_transport',
	'worker_http',
	'worker_response',
	'worker_processing',
	'repository_tool',
	'worker_admission',
	'inference_validation',
	'inference_reservation',
	'grounded_generation',
	'inference',
	'response_validation',
	'discord_publish',
	'discord_reaction',
	'request_validation',
	'authentication',
	'admission',
]);
function safeWorkerCode(value) {
	if (typeof value === 'string' && WORKER_CODES.has(value)) return value;
	if (typeof value === 'string' && /^discord_http_[45]\d{2}$/.test(value)) return value;
	return 'unknown';
}
function safeInferenceReason(value) {
	return typeof value === 'string' && INFERENCE_REASONS.has(value) ? value : null;
}
function safeDiscordFailure(error) {
	const status = Number(error?.status);
	const httpStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : null;
	const code =
		error?.code === 50013
			? 'discord_missing_permissions'
			: error?.code === 50001
				? 'discord_missing_access'
				: httpStatus
					? `discord_http_${httpStatus}`
					: 'discord_api_error';
	return { code, httpStatus };
}

function languageOf(text) {
	const normalized = String(text ?? '')
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (
		/\b(o que|que|qual|quais|como|porque|por que|onde|quando|nao|sim|isso|essa|esse|sao|para|uma|um|da|dos|das|com|sobre|funciona|obrigado|obrigada|oi|ola)\b/.test(
			normalized,
		)
	)
		return 'pt';
	if (/\b(what|which|how|why|where|when|is|are|do|does|please|thanks|hello|hi|the|about|with|can|should|need|lease)\b/.test(normalized))
		return 'en';
	return null;
}

export function resolveConversationLocale(content, context = [], discordLocale = 'en') {
	const current = languageOf(content);
	if (current) return current === 'pt' ? 'pt-BR' : 'en';
	for (const item of [...context].reverse()) {
		const previous = languageOf(item?.content);
		if (previous) return previous === 'pt' ? 'pt-BR' : 'en';
	}
	return typeof discordLocale === 'string' && discordLocale.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

export class BotConversationFailure extends Error {
	constructor({ stage, code = 'unknown', httpStatus = null, latencyMs = null, admitted = false, inferenceReason = null }) {
		super('Bot conversation operation failed');
		this.name = 'BotConversationFailure';
		this.stage = FAILURE_STAGES.has(stage) ? stage : 'worker_processing';
		this.code = safeWorkerCode(code);
		this.httpStatus = Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null;
		this.latencyMs = Number.isFinite(latencyMs) && latencyMs >= 0 ? Math.round(latencyMs) : null;
		this.admitted = admitted === true;
		this.inferenceReason = safeInferenceReason(inferenceReason);
	}
}
const SIMPLE_SOCIAL =
	/^(?:[\s.,!?¡¿~*_`-]*)(?:oi|olá|ola|bom dia|boa tarde|boa noite|hello|hi|hey|thanks|thank you|obrigad[oa]|valeu)(?:[\s.,!?¡¿~*_`-]*)$/i;
const EXPLICIT_IDEA =
	/^\s*(?:💡\s*)?(?:idea|suggestion|my idea is|i suggest|i propose|ideia|sugestão|sugestao|minha ideia é|sugiro|proponho)\s*[:—-]/i;

export function signBotRequest(path, body, secret, nowMs = Date.now(), nonce = randomUUID()) {
	const timestamp = Math.floor(nowMs / 1000).toString();
	const bodyText = JSON.stringify(body);
	const signed = `rk-bot-gateway-v1\nPOST\n${path}\n${timestamp}\n${nonce}\n${bodyText}`;
	return {
		bodyText,
		headers: {
			'x-rk-timestamp': timestamp,
			'x-rk-nonce': nonce,
			'x-rk-signature': createHmac('sha256', secret).update(signed).digest('hex'),
			'content-type': 'application/json',
		},
	};
}

// Match the Worker limit across all tool groups, including platform results.
export function boundToolResults(groups) {
	let remaining = 64_000;
	const bounded = groups.map(() => []);
	const entries = groups.flatMap((group, groupIndex) => group.slice(0, 16).map((source) => ({ source, groupIndex })));
	entries.sort((a, b) => Number(b.source.citationEligible !== false) - Number(a.source.citationEligible !== false));
	for (const { source, groupIndex } of entries) {
		if (typeof source.text !== 'string') throw new Error('Invalid tool result');
		const bytes = Buffer.from(source.text, 'utf8');
		if (bytes.length <= remaining) {
			bounded[groupIndex].push(source);
			remaining -= bytes.length;
			continue;
		}
		if (remaining < 4) continue;
		// Decode only complete UTF-8 sequences and hash the exact text sent.
		const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, remaining), { stream: true });
		if (!text) continue;
		const size = Buffer.byteLength(text);
		bounded[groupIndex].push({ ...source, text, contentSha256: createHash('sha256').update(text).digest('hex') });
		remaining -= size;
	}
	return bounded;
}

export class BotGatewayWorkerClient {
	constructor({ baseUrl, secret, fetcher = fetch, timeoutMs = 90_000, repositoryTools = null }) {
		this.baseUrl = new URL(baseUrl);
		if (this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash || this.baseUrl.pathname !== '/')
			throw new Error('Bot Worker URL must be an HTTPS origin without embedded credentials or path');
		if (this.baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(this.baseUrl.hostname))
			throw new Error('Bot Worker URL must use HTTPS outside localhost');
		if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Bot Gateway HMAC secret must contain at least 32 bytes');
		this.secret = secret;
		this.fetcher = fetcher;
		this.repositoryTools = repositoryTools;
		if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 30_000 || timeoutMs > 120_000)
			throw new Error('Bot Gateway Worker timeout must be between 30 and 120 seconds');
		this.timeoutMs = timeoutMs;
	}

	async answer(event) {
		const startedAt = Date.now();
		const first = await this.#post(event, startedAt);
		if (first.result.status !== 'tool_request') return this.#result(first.result, first.httpStatus, Date.now() - startedAt);
		if (!this.repositoryTools || typeof first.result.continuationToken !== 'string' ||
			!Array.isArray(first.result.calls) || first.result.calls.length < 1 || first.result.calls.length > 6 ||
			!Array.isArray(first.result.completedResults) || first.result.completedResults.length !== first.result.calls.length)
			throw new BotConversationFailure({ stage: 'worker_response', code: 'worker_invalid_response', httpStatus: first.httpStatus, latencyMs: Date.now() - startedAt, admitted: true });
		const results = first.result.completedResults.map((group) => Array.isArray(group) ? group : []);
		try {
			for (let index = 0; index < first.result.calls.length; index++) {
				const call = first.result.calls[index];
				if (['search_repository_code', 'find_repository_files', 'read_repository_file'].includes(call?.name)) {
					if (Date.now() - startedAt > MAX_REPOSITORY_TOOL_TIME_MS) throw new Error('Repository tool time limit reached');
					if (!validateRepositoryToolCall(call)) throw new Error('Invalid repository tool plan');
					results[index] = await this.repositoryTools.execute(call);
					if (call.name === 'search_repository_code') {
						const hits = results[index];
						const reads = [];
						for (const source of hits.slice(0, 2)) {
							if (Date.now() - startedAt > MAX_REPOSITORY_TOOL_TIME_MS) break;
							const line = Number(source.id.split(':').at(-1));
							if (!Number.isSafeInteger(line) || line < 1) continue;
							reads.push(...await this.repositoryTools.execute({
								name: 'read_repository_file', repository: source.provenance.repository, path: source.provenance.path,
								startLine: Math.max(1, line - 8), lineCount: 48,
							}));
						}
						results[index] = [...reads, ...hits].slice(0, 16);
					}
					if (call.name === 'find_repository_files') {
						const discovered = results[index];
						const reads = [];
						for (const source of discovered.slice(0, 2)) {
							if (Date.now() - startedAt > MAX_REPOSITORY_TOOL_TIME_MS) break;
							reads.push(...await this.repositoryTools.execute({ name: 'read_repository_file', repository: source.provenance.repository, path: source.provenance.path }));
						}
						results[index] = [...reads, ...discovered].slice(0, 16);
					}
				}
			}
		} catch {
			const failure = await this.#post({
				...event,
				toolContinuation: { token: first.result.continuationToken, calls: first.result.calls, results, failure: 'repository_tool_failed' },
			}, startedAt);
			return this.#result(failure.result, failure.httpStatus, Date.now() - startedAt);
		}
		const continuation = {
			...event,
			toolContinuation: { token: first.result.continuationToken, calls: first.result.calls, results: boundToolResults(results) },
		};
		const final = await this.#post(continuation, startedAt);
		if (final.result.status === 'tool_request')
			throw new BotConversationFailure({ stage: 'worker_response', code: 'worker_invalid_response', httpStatus: final.httpStatus, latencyMs: Date.now() - startedAt, admitted: true });
		return this.#result(final.result, final.httpStatus, Date.now() - startedAt);
	}

	async #post(event, startedAt) {
		const path = '/api/internal/discord/bot/messages';
		const signed = signBotRequest(path, event, this.secret);
		let response;
		try {
			response = await this.fetcher(new URL(path, this.baseUrl), {
				method: 'POST',
				redirect: 'manual',
				headers: signed.headers,
				body: signed.bodyText,
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch (error) {
			throw new BotConversationFailure({
				stage: 'worker_transport',
				code: error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'worker_timeout' : 'network_error',
				latencyMs: Date.now() - startedAt,
			});
		}
		const latencyMs = Date.now() - startedAt;
		if (response.status >= 300 && response.status < 400)
			throw new BotConversationFailure({ stage: 'worker_http', code: 'worker_http_error', httpStatus: response.status, latencyMs });
		const result = await response.json().catch(() => null);
		if (!result || !['answer', 'tool_request', 'duplicate', 'ignored', 'unavailable', 'rejected'].includes(result.status))
			throw new BotConversationFailure({
				stage: 'worker_response',
				code: 'worker_invalid_response',
				httpStatus: response.status,
				latencyMs,
			});
		if (!response.ok || result.status === 'unavailable' || result.status === 'rejected')
			throw new BotConversationFailure({
				stage: FAILURE_STAGES.has(result.stage) ? result.stage : result.admitted === true ? 'worker_processing' : 'worker_admission',
				code: result.code ?? 'worker_http_error',
				httpStatus: response.status,
				latencyMs,
				admitted: result.admitted === true,
				inferenceReason: result.reason,
			});
		if (
			result.status === 'answer' &&
			(typeof result.content !== 'string' ||
				result.content.length > MAX_RESPONSE_CHARS ||
				(result.reaction !== null && !ALLOWED_REACTIONS.has(result.reaction)))
		)
			throw new BotConversationFailure({
				stage: 'response_validation',
				code: 'worker_invalid_response',
				httpStatus: response.status,
				latencyMs,
				admitted: true,
			});
		return { result, httpStatus: response.status };
	}

	#result(result, httpStatus, latencyMs) {
		if (result.status === 'unavailable' || result.status === 'rejected')
			throw new BotConversationFailure({
				stage: FAILURE_STAGES.has(result.stage) ? result.stage : result.admitted === true ? 'worker_processing' : 'worker_admission',
				code: result.code ?? 'worker_http_error', httpStatus, latencyMs,
				admitted: result.admitted === true, inferenceReason: result.reason,
			});
		if (result.status === 'answer' && (typeof result.content !== 'string' || result.content.length > MAX_RESPONSE_CHARS || (result.reaction !== null && !ALLOWED_REACTIONS.has(result.reaction))))
			throw new BotConversationFailure({ stage: 'response_validation', code: 'worker_invalid_response', httpStatus, latencyMs, admitted: true });
		return { ...result, diagnostics: { httpStatus, latencyMs } };
	}
}

function eligible(data, { guildId, channelIds, botId }) {
	if (!data || !SNOWFLAKE.test(data.id ?? '') || !SNOWFLAKE.test(data.guild_id ?? '') || !SNOWFLAKE.test(data.channel_id ?? ''))
		return false;
	if (data.guild_id !== guildId || !channelIds.has(data.channel_id) || ![0, 19].includes(data.type)) return false;
	if (
		!data.author ||
		!SNOWFLAKE.test(data.author.id ?? '') ||
		data.author.id === botId ||
		data.author.bot === true ||
		data.author.system === true ||
		data.webhook_id
	)
		return false;
	if (
		typeof data.content !== 'string' ||
		!data.content.trim() ||
		data.content.length > 2_000 ||
		new TextEncoder().encode(data.content).length > 6_000
	)
		return false;
	return true;
}

function splitDiscordContent(content) {
	const chunks = [];
	let remaining = content;
	while (remaining.length > MAX_DISCORD_MESSAGE_CHARS) {
		const limit = MAX_DISCORD_MESSAGE_CHARS;
		const minimum = Math.floor(limit * 0.55);
		const paragraph = remaining.lastIndexOf('\n\n', limit);
		const line = remaining.lastIndexOf('\n', limit);
		const sentenceEnd = Math.max(
			remaining.lastIndexOf('. ', limit) + 1,
			remaining.lastIndexOf('! ', limit) + 1,
			remaining.lastIndexOf('? ', limit) + 1,
			remaining.lastIndexOf('。', limit) + 1,
			remaining.lastIndexOf('！', limit) + 1,
			remaining.lastIndexOf('？', limit) + 1,
		);
		const space = remaining.lastIndexOf(' ', limit);
		let boundary = [paragraph, line, sentenceEnd, space].find((position) => position >= minimum) ?? limit;
		const linkStart = remaining.lastIndexOf('[', boundary);
		const linkEnd = linkStart >= 0 ? remaining.indexOf(')', linkStart) : -1;
		if (linkStart > 0 && linkEnd >= boundary) boundary = linkStart;
		if (boundary < minimum) boundary = limit;
		const chunk = remaining.slice(0, boundary).trimEnd();
		if (!chunk) {
			boundary = limit;
			chunks.push(remaining.slice(0, boundary));
		} else chunks.push(chunk);
		remaining = remaining.slice(boundary).trimStart();
	}
	if (remaining) chunks.push(remaining);
	return chunks;
}

function mentionsBot(content, botId) {
	return content.includes(`<@${botId}>`) || content.includes(`<@!${botId}>`);
}

export class BotConversationHandler {
	constructor({
		guildId,
		channelIds,
		botId,
		answer,
		sendMessage,
		addReaction,
		removeReaction = async () => {},
		onDiagnostic = () => {},
		now = Date.now,
		maxSessions = 100,
		ttlMs = 15 * 60_000,
	}) {
		if (!SNOWFLAKE.test(guildId ?? '') || !SNOWFLAKE.test(botId ?? '') || !(channelIds instanceof Set) || !channelIds.size)
			throw new Error('Bot Gateway requires an explicit guild, bot identity, and channel allowlist');
		this.guildId = guildId;
		this.channelIds = channelIds;
		this.botId = botId;
		this.answer = answer;
		this.sendMessage = sendMessage;
		this.addReaction = addReaction;
		this.removeReaction = removeReaction;
		this.onDiagnostic = onDiagnostic;
		this.now = now;
		this.maxSessions = maxSessions;
		this.ttlMs = ttlMs;
		this.sessions = new Map();
		this.seen = new Set();
	}

	async handle(data, referencedMessage = null) {
		for (const [key, session] of this.sessions) if (this.now() - session.updatedAt > this.ttlMs) this.sessions.delete(key);
		if (!eligible(data, this)) return { status: 'ignored' };
		if (this.seen.has(data.id)) return { status: 'duplicate' };
		const direct = mentionsBot(data.content, this.botId);
		const referenceId = data.message_reference?.message_id;
		const matchingSession = SNOWFLAKE.test(referenceId ?? '')
			? [...this.sessions.entries()].find(
					([sessionKey, value]) => sessionKey.startsWith(`${data.guild_id}:${data.channel_id}:`) && value.botMessageIds.has(referenceId),
				)?.[1]
			: null;
		const referenceMatches =
			SNOWFLAKE.test(referenceId ?? '') &&
			referencedMessage?.id === referenceId &&
			referencedMessage.channel_id === data.channel_id &&
			(!referencedMessage.guild_id || referencedMessage.guild_id === data.guild_id) &&
			!referencedMessage.webhook_id;
		const replyToBot = (referenceMatches && referencedMessage.author?.id === this.botId) || (!referencedMessage && !!matchingSession);
		const replyToParticipant =
			referenceMatches &&
			referencedMessage.author?.id !== this.botId &&
			referencedMessage.author?.bot !== true &&
			referencedMessage.author?.system !== true;
		if (!direct && !replyToBot) return { status: 'ignored' };
		this.#rememberSeen(data.id);
		// Context is private to the participant's reply chain, even inside a public channel.
		const key = `${data.guild_id}:${data.channel_id}:${data.author.id}`;
		const session = this.sessions.get(key);
		const linkedSession = replyToBot && matchingSession && this.now() - matchingSession.updatedAt <= this.ttlMs ? matchingSession : null;
		const referencedContent = typeof referencedMessage?.content === 'string' ? referencedMessage.content.trim() : '';
		const linkedReferenceIndex = linkedSession?.messages.findIndex((item) => item.messageId === referenceId) ?? -1;
		const context =
			replyToBot && linkedSession && linkedReferenceIndex >= 0
				? linkedSession.messages.slice(Math.max(0, linkedReferenceIndex - MAX_CONTEXT_MESSAGES + 1), linkedReferenceIndex + 1)
				: (replyToBot || replyToParticipant) && referencedContent
					? [
							{
								messageId: referenceId,
								speaker: replyToBot ? 'assistant' : 'participant',
								content: referencedContent.slice(0, MAX_CONTEXT_MESSAGE_CHARS),
							},
						]
					: [];
		const requiredReferenceId = replyToBot || replyToParticipant ? referenceId : null;
		const boundedContext = this.#boundContext(context, requiredReferenceId);
		const content = data.content.replace(new RegExp(`<@!?${this.botId}>`, 'g'), '').trim();
		const contextUnavailable = replyToBot && !boundedContext.length;
		if (!content && !boundedContext.length && !contextUnavailable) return { status: 'ignored' };
		const request = {
			messageId: data.id,
			guildId: data.guild_id,
			channelId: data.channel_id,
			authorId: data.author.id,
			content:
				content ||
				(contextUnavailable ? 'The referenced discussion context is unavailable.' : 'Please continue the referenced technical discussion.'),
			locale: resolveConversationLocale(content, boundedContext, data.guild_locale ?? data.locale ?? 'en'),
			replyToMessageId: boundedContext.some((item) => item.messageId === referenceId) ? referenceId : null,
			contextRelationship: contextUnavailable
				? 'unknown'
				: replyToBot
					? 'reply_to_bot'
					: replyToParticipant
						? 'reply_to_project_message'
						: 'new_message',
			contextUnavailable,
			context: boundedContext.map((item) => ({ ...item, guildId: data.guild_id, channelId: data.channel_id })),
		};
		const temporaryReaction = !SIMPLE_SOCIAL.test(content) && !contextUnavailable ? '🔎' : null;
		if (temporaryReaction) await this.#safeReact(data.channel_id, data.id, temporaryReaction);
		let result;
		try {
			result = await this.answer(request);
		} catch (error) {
			if (error instanceof BotConversationFailure) this.onDiagnostic({ type: 'failure', ...error });
			if (error?.admitted === true) {
				try {
					await this.sendMessage(data.channel_id, {
						content: (request.locale ?? '').toLowerCase().startsWith('pt')
							? 'Não consegui concluir a resposta técnica desta vez. A solicitação foi registrada; tente novamente mais tarde.'
							: 'I could not complete the technical answer this time. The request was recorded; please try again later.',
						message_reference: { message_id: data.id, channel_id: data.channel_id, guild_id: data.guild_id, fail_if_not_exists: true },
						allowed_mentions: { parse: [] },
					});
					this.onDiagnostic({ type: 'failure_notice_sent' });
				} catch (publishError) {
					this.onDiagnostic({ type: 'failure_notice_failed', stage: 'discord_publish', ...safeDiscordFailure(publishError) });
				}
			}
			throw error;
		} finally {
			if (temporaryReaction) await this.#safeRemoveReaction(data.channel_id, data.id, temporaryReaction);
		}
		if (result.status !== 'answer') return { status: result.status, diagnostics: result.diagnostics };
		const finalReaction = result.reaction ?? (EXPLICIT_IDEA.test(content) ? '💡' : null);
		if (finalReaction) await this.#safeReact(data.channel_id, data.id, finalReaction);
		let sentMessages = [];
		if (result.content) {
			let previousMessageId = data.id;
			for (const chunk of splitDiscordContent(result.content)) {
				let sent;
				try {
					sent = await this.sendMessage(data.channel_id, {
						content: chunk,
						message_reference: {
							message_id: previousMessageId,
							channel_id: data.channel_id,
							guild_id: data.guild_id,
							fail_if_not_exists: true,
						},
						allowed_mentions: { parse: [] },
					});
				} catch (error) {
					const discord = safeDiscordFailure(error);
					const failure = new BotConversationFailure({ stage: 'discord_publish', ...discord, admitted: true });
					this.onDiagnostic({ type: 'failure', ...failure });
					await this.#safeReact(data.channel_id, data.id, '⚠️');
					throw failure;
				}
				if (!sent || !SNOWFLAKE.test(sent.id ?? '')) {
					const failure = new BotConversationFailure({ stage: 'discord_publish', code: 'discord_api_error', admitted: true });
					this.onDiagnostic({ type: 'failure', ...failure });
					throw failure;
				}
				sentMessages.push({ messageId: sent.id, speaker: 'assistant', content: chunk });
				previousMessageId = sent.id;
			}
		}
		if (sentMessages.length) {
			const messages = this.#boundContext([
				...boundedContext,
				...(content ? [{ messageId: data.id, speaker: 'participant', content }] : []),
				...sentMessages,
			]);
			const priorBotIds = [...(linkedSession?.botMessageIds ?? session?.botMessageIds ?? [])].slice(-63);
			const botMessageIds = new Set([...priorBotIds, ...sentMessages.map((item) => item.messageId)].slice(-64));
			this.sessions.delete(key);
			this.sessions.set(key, { messages, botMessageIds, updatedAt: this.now() });
			while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
		}
		return {
			status: 'answered',
			messageId: sentMessages.at(-1)?.messageId ?? null,
			reaction: finalReaction,
			diagnostics: result.diagnostics,
		};
	}

	#boundContext(messages, requiredMessageId = null) {
		const candidates = messages
			.map((message, index) => ({ ...message, index, content: boundContextText(message.content) }))
			.filter((message) => !!message.content);
		const required = requiredMessageId ? candidates.find((message) => message.messageId === requiredMessageId) : null;
		if (requiredMessageId && !required) return [];
		const selected = required ? [required] : [];
		let totalBytes = 0;
		if (required) totalBytes += new TextEncoder().encode(required.content).byteLength;
		for (const message of candidates.slice().reverse()) {
			if (
				message === required ||
				selected.length >= MAX_CONTEXT_MESSAGES ||
				!SNOWFLAKE.test(message.messageId ?? '') ||
				!['participant', 'assistant'].includes(message.speaker)
			)
				continue;
			const bytes = new TextEncoder().encode(message.content).byteLength;
			if (bytes > MAX_CONTEXT_MESSAGE_BYTES || totalBytes + bytes > MAX_CONTEXT_TOTAL_BYTES) continue;
			selected.push(message);
			totalBytes += bytes;
		}
		return selected
			.sort((left, right) => left.index - right.index)
			.map(({ messageId, speaker, content }) => ({ messageId, speaker, content }));
	}

	handleReaction(data) {
		if (
			!data ||
			!SNOWFLAKE.test(data.message_id ?? '') ||
			!SNOWFLAKE.test(data.channel_id ?? '') ||
			data.user_id === this.botId ||
			data.member?.user?.bot === true
		)
			return null;
		const channelPrefix = `${data.guild_id}:${data.channel_id}:`;
		const session = [...this.sessions.entries()].find(
			([key, value]) => key.startsWith(channelPrefix) && value.botMessageIds.has(data.message_id),
		)?.[1];
		if (!session || !session.botMessageIds.has(data.message_id) || !FEEDBACK_REACTIONS.has(data.emoji?.name)) return null;
		return { messageId: data.message_id, feedback: data.emoji.name, triggerInference: false };
	}

	#rememberSeen(id) {
		this.seen.add(id);
		if (this.seen.size > 2_000) this.seen.delete(this.seen.values().next().value);
	}

	async #safeReact(channelId, messageId, emoji) {
		if (!ALLOWED_REACTIONS.has(emoji)) return;
		try {
			await this.addReaction(channelId, messageId, emoji);
		} catch (error) {
			this.onDiagnostic({ type: 'reaction_failed', stage: 'discord_reaction', ...safeDiscordFailure(error) });
		}
	}

	async #safeRemoveReaction(channelId, messageId, emoji) {
		try {
			await this.removeReaction(channelId, messageId, emoji);
		} catch (error) {
			this.onDiagnostic({ type: 'reaction_failed', stage: 'discord_reaction', ...safeDiscordFailure(error) });
		}
	}
}

function boundContextText(value) {
	if (typeof value !== 'string') return '';
	let content = '';
	let bytes = 0;
	let characters = 0;
	for (const character of value) {
		const characterBytes = new TextEncoder().encode(character).byteLength;
		if (characters + character.length > MAX_CONTEXT_MESSAGE_CHARS || bytes + characterBytes > MAX_CONTEXT_MESSAGE_BYTES) break;
		content += character;
		characters += character.length;
		bytes += characterBytes;
	}
	return content;
}
