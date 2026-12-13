import { BotBudgetLedger, type CumulativeInferenceCaps, type D1DatabaseLike } from './budget';
import { readBotAdmissionLimits, readBotKillSwitches } from './config';
import { normalizeRequest, type AuthorizedContext } from './contracts';
import { composeSelectedEvidence, buildSelectionEnvelope, evidenceInSelectionEnvelope, type SelectableEvidence } from './hybrid';
import { retrieveAfterDeterministicWithArchitecture } from './knowledge';
import { queryDeterministic } from './queries';
import { WorkersAiProviderError, WorkersAiSelector } from './workers-ai';
import { providerFailureDisposition, usageNeurons } from './inference';
import { selectBotReaction } from './reactions';

export const BOT_GATEWAY_MESSAGE_PATH = '/api/internal/discord/bot/messages';
const MAX_BODY_BYTES = 24 * 1024;
const MAX_CONTEXT_MESSAGES = 3;
const MAX_CONTEXT_CHARS = 1_000;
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
	context?: Array<{ messageId: string; speaker: 'participant' | 'assistant'; content: string }>;
};

function json(body: unknown, status = 200) {
	return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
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
			(key) => !['messageId', 'guildId', 'channelId', 'authorId', 'content', 'locale', 'replyToMessageId', 'context'].includes(key),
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
		item.replyToMessageId !== undefined &&
		item.replyToMessageId !== null &&
		(typeof item.replyToMessageId !== 'string' || !SNOWFLAKE.test(item.replyToMessageId))
	)
		return null;
	if (item.context !== undefined && (!Array.isArray(item.context) || item.context.length > MAX_CONTEXT_MESSAGES)) return null;
	const context = (item.context ?? []) as unknown[];
	if (context.length && !item.replyToMessageId) return null;
	let totalContextChars = 0;
	for (const entry of context) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
		const message = entry as Record<string, unknown>;
		if (Object.keys(message).some((key) => !['messageId', 'speaker', 'content', 'guildId', 'channelId'].includes(key))) return null;
		if (typeof message.messageId !== 'string' || !SNOWFLAKE.test(message.messageId)) return null;
		if (message.guildId !== item.guildId || message.channelId !== item.channelId) return null;
		if (message.speaker !== 'participant' && message.speaker !== 'assistant') return null;
		if (typeof message.content !== 'string' || message.content.length > MAX_CONTEXT_CHARS) return null;
		totalContextChars += message.content.length;
	}
	if (totalContextChars > MAX_CONTEXT_CHARS) return null;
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

function localeForQuestion(question: string, fallback = 'en') {
	const text = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (/\b(como|qual|quais|porque|projeto|funciona|devera|esta|sao|entre|navegacao|arquiteturais|autenticados)\b/.test(text)) return 'pt-BR';
	if (/\b(what|which|how|why|where|when|does|should|work|project|between|implemented|planned)\b/.test(text)) return 'en';
	return fallback;
}

function queryReply(result: Awaited<ReturnType<typeof queryDeterministic>>) {
	const links = result.citations.slice(0, 3).map((item) => `[${item.label}](${item.url})`);
	return `${result.text}${links.length ? `\n\n${links.join(' · ')}` : ''}`.slice(0, 1_900);
}

export async function handleGatewayBotMessage(
	request: Request,
	env: GatewayEnv,
	options: {
		inferenceCaps?: CumulativeInferenceCaps;
		restrictEvidence?: (evidence: SelectableEvidence[]) => SelectableEvidence[];
	} = {},
): Promise<Response | null> {
	const url = new URL(request.url);
	if (url.pathname !== BOT_GATEWAY_MESSAGE_PATH) return null;
	if (request.method !== 'POST') return json({ status: 'rejected' }, 405);
	if ((request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json')
		return json({ status: 'rejected' }, 415);
	const raw = await readBody(request);
	if (raw === null) return json({ status: 'rejected' }, 413);
	if (!env.BOT_GATEWAY_HMAC_SECRET || new TextEncoder().encode(env.BOT_GATEWAY_HMAC_SECRET).length < 32)
		return json({ status: 'unavailable' }, 503);
	if (!(await authenticated(request, raw, env.BOT_GATEWAY_HMAC_SECRET))) return json({ status: 'rejected' }, 401);
	let event: GatewayMessage | null;
	try {
		event = parseMessage(JSON.parse(raw));
	} catch {
		event = null;
	}
	if (!event) return json({ status: 'rejected' }, 400);
	if (!readBotKillSwitches(env).bot || !readBotKillSwitches(env).gateway) return json({ status: 'ignored' });
	if (!authorizedChannel(env, event) || !env.BOT_LEDGER_HMAC_SECRET) return json({ status: 'ignored' });
	const rawQuestion = contextualQuestion(event);
	const context: AuthorizedContext = {
		visibility: 'public_project',
		serverId: event.guildId,
		channelId: event.channelId,
		conversationId: event.channelId,
		relationship: event.replyToMessageId ? 'reply_to_bot' : 'new_message',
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
			text: rawQuestion,
			locale: localeForQuestion(rawQuestion, event.locale ?? 'en'),
			addressed: true,
		},
		context,
		env.BOT_LEDGER_HMAC_SECRET,
	);
	if (!normalized.ok) return json({ status: 'rejected' }, 400);
	const locale = normalized.value.locale ?? 'en';
	const ledger = new BotBudgetLedger(env.rustkore_db);
	const admission = await ledger.beginInteractionRequest(
		normalized.value.requestKey,
		normalized.value.actorKey,
		readBotAdmissionLimits(env),
	);
	if (admission === 'duplicate') return json({ status: 'duplicate' });
	if (admission !== 'created') return json({ status: 'unavailable' }, 503);
	try {
		const deterministic = await queryDeterministic(env.rustkore_db as D1Database, event.content, normalized.value.locale);
		if (deterministic.status === 'answer' || deterministic.status === 'stale') {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({ status: 'answer', content: queryReply(deterministic), reaction: null });
		}
		if (deterministic.status === 'social') {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({
				status: 'answer',
				content: '',
				reaction: selectBotReaction(deterministic.text === '👋' ? 'greeting' : 'acknowledgement'),
			});
		}
		if (deterministic.status === 'out_of_scope' || deterministic.status === 'unavailable') {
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
		const retrieval = await retrieveAfterDeterministicWithArchitecture(env.rustkore_db as D1Database, rawQuestion, deterministic);
		if (retrieval.status !== 'evidence_available') {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			const content =
				deterministic.status === 'ambiguous'
					? locale.toLowerCase().startsWith('pt')
						? 'Qual componente ou comportamento você quer esclarecer?'
						: 'Which component or behavior would you like clarified?'
					: locale.toLowerCase().startsWith('pt')
						? 'Não encontrei evidências públicas suficientes para responder.'
						: 'I could not find enough public evidence to answer.';
			return json({ status: 'answer', content, reaction: deterministic.status === 'ambiguous' ? '❓' : '⚠️' });
		}
		if (!readBotKillSwitches(env).ai || !env.AI) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({
				status: 'answer',
				content: locale.toLowerCase().startsWith('pt')
					? 'Encontrei fontes públicas relacionadas, mas não uma resposta direta.'
					: 'I found related public sources, but not a direct answer.',
				reaction: '⚠️',
			});
		}
		const retrievedEvidence = retrieval.retrieval.evidence as SelectableEvidence[];
		const evidence = options.restrictEvidence ? options.restrictEvidence(retrievedEvidence) : retrievedEvidence;
		const envelope = buildSelectionEnvelope(normalized.value, evidence);
		if (!envelope) {
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({
				status: 'answer',
				content: locale.toLowerCase().startsWith('pt')
					? 'Não consigo responder sem remover limitações importantes das fontes.'
					: 'I cannot answer without dropping important source limitations.',
				reaction: '⚠️',
			});
		}
		const admittedEvidence = evidenceInSelectionEnvelope(envelope, evidence);
		const reservation = await ledger.reserveInference(normalized.value.requestKey, normalized.value.actorKey, 1, options.inferenceCaps);
		if (reservation.status !== 'reserved') {
			await ledger.finishRequest(normalized.value.requestKey, 'rejected');
			return json({ status: 'unavailable' }, 503);
		}
		try {
			const result = await new WorkersAiSelector(env.AI).select(envelope, admittedEvidence);
			if (result.validation === 'rejected') {
				if (result.usage) {
					const settled = await ledger.settle(normalized.value.requestKey, 1, result.usage);
					if (settled !== 'settled' && settled !== 'over_budget')
						await ledger.markUncertain(normalized.value.requestKey, 1, 'usage_unavailable').catch(() => {});
				} else {
					await ledger.markUncertain(normalized.value.requestKey, 1, 'usage_unavailable').catch(() => {});
				}
				await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
				return json({ status: 'rejected' }, 502);
			}
			const settled = await ledger.settle(normalized.value.requestKey, 1, result.usage);
			if (settled !== 'settled' || usageNeurons(result.usage) === null) {
				await ledger.markUncertain(normalized.value.requestKey, 1, 'usage_unavailable').catch(() => {});
				await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
				return json({ status: 'unavailable' }, 503);
			}
			const composed = composeSelectedEvidence(result.selection, admittedEvidence, locale, event.content);
			await ledger.finishRequest(normalized.value.requestKey, 'completed');
			return json({ status: 'answer', content: composed.text, reaction: composed.status === 'insufficient' ? '⚠️' : null });
		} catch (error) {
			if (error instanceof WorkersAiProviderError) {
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
			return json({ status: 'unavailable' }, 503);
		}
	} catch {
		await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
		return json({ status: 'unavailable' }, 503);
	}
}
