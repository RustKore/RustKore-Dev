import { readBotAdmissionLimits, readBotKillSwitches } from './config';
import { deriveLedgerKey, normalizeRequest, type AuthorizedContext } from './contracts';
import { BotBudgetLedger, type D1DatabaseLike } from './budget';
import { RequestRateLimiter } from './limits';
import { queryDeterministic, type BotQueryResult } from './queries';

export const DISCORD_INTERACTION_PATH = '/api/bot/interactions';
export const DISCORD_BODY_LIMIT = 16 * 1024;
const OFFICIAL_GUILD = '1578496950393639105';
const DIRECT_CHANNELS = new Set(['1578496951165526028', '1578604376610709534']);
const TIMESTAMP_WINDOW_SECONDS = 300;
const MAX_REPLY_CHARS = 1_900;
const limiter = new RequestRateLimiter({ perActor: 6, perConversation: 60, windowMs: 60_000, maxKeys: 10_000 });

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
};

type InteractionResponse = { type: 1 } | { type: 4; data: { content: string; flags?: 64; allowed_mentions: { parse: [] } } };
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
function messageFor(payload: any, pt: string, en: string) {
	return localeOf(payload).toLowerCase().startsWith('pt') ? pt : en;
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

export async function handleDiscordInteraction(request: Request, env: Env): Promise<Response> {
	const deadline = performance.now() + 2_700;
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
	if (!env.DISCORD_APPLICATION_PUBLIC_KEY || !(await verifySignature(request, bytes, env.DISCORD_APPLICATION_PUBLIC_KEY)))
		return new Response(null, { status: 401 });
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
	if (!env.BOT_ENABLED || !env.BOT_LEDGER_HMAC_SECRET || new TextEncoder().encode(env.BOT_LEDGER_HMAC_SECRET).byteLength < 32)
		return privateReply(
			messageFor(payload, 'O assistente está temporariamente indisponível.', 'The assistant is temporarily unavailable.'),
		);
	const normalized = await normalizeRequest(
		{
			requestId: payload.id,
			transport: 'discord_http',
			serverId: payload.guild_id,
			channelId: payload.channel_id,
			actorId: payload.member?.user?.id,
			actorKind: payload.member?.user?.bot ? 'bot' : 'human',
			text: command.question,
			locale: localeOf(payload),
			addressed: true,
		},
		command.context,
		env.BOT_LEDGER_HMAC_SECRET,
	);
	if (!normalized.ok)
		return privateReply(messageFor(payload, 'Não foi possível validar esta pergunta.', 'This question could not be validated.'));
	const conversationKey = await deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', payload.channel_id);
	if (!limiter.admit(normalized.value.actorKey, conversationKey).allowed)
		return privateReply(
			messageFor(
				payload,
				'Você atingiu o limite temporário de perguntas. Tente novamente em instantes.',
				'You have reached the temporary question limit. Try again shortly.',
			),
		);
	if (
		env.API_RATE_LIMITER &&
		!(await env.API_RATE_LIMITER.limit({ key: `bot-interactions:${request.headers.get('cf-connecting-ip') ?? 'unknown'}` })).success
	)
		return privateReply(
			messageFor(
				payload,
				'Este canal está recebendo muitas solicitações. Tente novamente em instantes.',
				'This channel is receiving too many requests. Try again shortly.',
			),
		);
	const ledger = new BotBudgetLedger(env.rustkore_db);
	const admitted = await ledger.beginInteractionRequest(
		normalized.value.requestKey,
		normalized.value.actorKey,
		readBotAdmissionLimits(env),
	);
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
			await ledger.finishRequest(normalized.value.requestKey, 'rejected');
			return privateReply(
				messageFor(payload, 'O assistente está temporariamente indisponível.', 'The assistant is temporarily unavailable.'),
			);
		}
		const result = await awaitWithinDeadline(
			queryDeterministic(env.rustkore_db as D1Database, normalized.value.text, localeOf(payload)),
			deadline,
		);
		await ledger.finishRequest(normalized.value.requestKey, 'completed');
		if (result.status === 'answer' || result.status === 'stale')
			return response({ type: 4, data: { content: formattedQuery(result), allowed_mentions: { parse: [] } } });
		return privateReply(result.text);
	} catch {
		await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
		return privateReply(messageFor(payload, 'Não foi possível concluir a consulta agora.', 'The query could not be completed right now.'));
	}
}
