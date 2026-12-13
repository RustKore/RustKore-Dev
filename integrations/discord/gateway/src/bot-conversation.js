import { createHmac, randomUUID } from 'node:crypto';

const SNOWFLAKE = /^\d{17,20}$/;
const ALLOWED_REACTIONS = new Set(['👋', '👍', '🤝', '🫡', '💡', '👀', '🔎', '⏳', '✅', '❌', '⚠️', '❓']);
const FEEDBACK_REACTIONS = new Set(['👍', '👎', '❌', '🔄', '📚', '🔍']);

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

export class BotGatewayWorkerClient {
	constructor({ baseUrl, secret, fetcher = fetch, timeoutMs = 25_000 }) {
		this.baseUrl = new URL(baseUrl);
		if (this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash || this.baseUrl.pathname !== '/')
			throw new Error('Bot Worker URL must be an HTTPS origin without embedded credentials or path');
		if (this.baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(this.baseUrl.hostname))
			throw new Error('Bot Worker URL must use HTTPS outside localhost');
		if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Bot Gateway HMAC secret must contain at least 32 bytes');
		this.secret = secret;
		this.fetcher = fetcher;
		this.timeoutMs = timeoutMs;
	}

	async answer(event) {
		const path = '/api/internal/discord/bot/messages';
		const signed = signBotRequest(path, event, this.secret);
		const response = await this.fetcher(new URL(path, this.baseUrl), {
			method: 'POST',
			redirect: 'manual',
			headers: signed.headers,
			body: signed.bodyText,
			signal: AbortSignal.timeout(this.timeoutMs),
		});
		if (response.status >= 300 && response.status < 400) throw new Error('Bot Worker redirects are not followed');
		const result = await response.json().catch(() => null);
		if (!response.ok || !result || !['answer', 'duplicate', 'ignored', 'unavailable', 'rejected'].includes(result.status))
			throw new Error(`Bot Worker failed with HTTP ${response.status}`);
		if (
			result.status === 'answer' &&
			(typeof result.content !== 'string' ||
				result.content.length > 1_900 ||
				(result.reaction !== null && !ALLOWED_REACTIONS.has(result.reaction)))
		)
			throw new Error('Bot Worker returned an invalid reply');
		return result;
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

function mentionsBot(content, botId) {
	return content.includes(`<@${botId}>`) || content.includes(`<@!${botId}>`);
}

export class BotConversationHandler {
	constructor({ guildId, channelIds, botId, answer, sendMessage, addReaction, now = Date.now, maxSessions = 100, ttlMs = 10 * 60_000 }) {
		if (!SNOWFLAKE.test(guildId ?? '') || !SNOWFLAKE.test(botId ?? '') || !(channelIds instanceof Set) || !channelIds.size)
			throw new Error('Bot Gateway requires an explicit guild, bot identity, and channel allowlist');
		this.guildId = guildId;
		this.channelIds = channelIds;
		this.botId = botId;
		this.answer = answer;
		this.sendMessage = sendMessage;
		this.addReaction = addReaction;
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
		const replyToBot =
			!!referenceId &&
			referencedMessage?.id === referenceId &&
			referencedMessage.channel_id === data.channel_id &&
			(!referencedMessage.guild_id || referencedMessage.guild_id === data.guild_id) &&
			referencedMessage.author?.id === this.botId &&
			!referencedMessage.webhook_id;
		if (!direct && !replyToBot) return { status: 'ignored' };
		this.#rememberSeen(data.id);
		// Context is private to the participant's reply chain, even inside a public channel.
		const key = `${data.guild_id}:${data.channel_id}:${data.author.id}`;
		const session = this.sessions.get(key);
		const context =
			replyToBot && session && session.botMessageIds.has(referenceId) && this.now() - session.updatedAt <= this.ttlMs
				? session.messages.slice(-3)
				: [];
		const content = data.content.replace(new RegExp(`<@!?${this.botId}>`, 'g'), '').trim();
		if (replyToBot && !context.length) {
			const portuguese = (data.guild_locale ?? data.locale ?? '').toLowerCase().startsWith('pt');
			const clarification = portuguese
				? 'Não consigo recuperar o contexto dessa resposta. Pode repetir a pergunta e mencionar o assunto?'
				: 'I cannot recover the context for that reply. Please restate the question and include its subject.';
			const sent = await this.sendMessage(data.channel_id, {
				content: clarification,
				message_reference: { message_id: data.id, channel_id: data.channel_id, guild_id: data.guild_id, fail_if_not_exists: true },
				allowed_mentions: { parse: [] },
			});
			return { status: 'answered', messageId: SNOWFLAKE.test(sent?.id ?? '') ? sent.id : null, reaction: null };
		}
		if (!content && !context.length) return { status: 'ignored' };
		const request = {
			messageId: data.id,
			guildId: data.guild_id,
			channelId: data.channel_id,
			authorId: data.author.id,
			content: content || 'Please continue the referenced technical discussion.',
			locale: data.guild_locale ?? data.locale ?? 'en',
			replyToMessageId: replyToBot && context.length ? referenceId : null,
			context: context.map((item) => ({ ...item, guildId: data.guild_id, channelId: data.channel_id })),
		};
		const result = await this.answer(request);
		if (result.status !== 'answer') return { status: result.status };
		if (result.reaction) await this.#safeReact(data.channel_id, data.id, result.reaction);
		let sent = null;
		if (result.content)
			sent = await this.sendMessage(data.channel_id, {
				content: result.content,
				message_reference: { message_id: data.id, channel_id: data.channel_id, guild_id: data.guild_id, fail_if_not_exists: true },
				allowed_mentions: { parse: [] },
			});
		if (sent && SNOWFLAKE.test(sent.id ?? '')) {
			const messages = [
				...context,
				{ messageId: data.id, speaker: 'participant', content: content.slice(0, 300) },
				{ messageId: sent.id, speaker: 'assistant', content: result.content.slice(0, 300) },
			].slice(-3);
			const botMessageIds = new Set([...(replyToBot ? (session?.botMessageIds ?? []) : []), sent.id]);
			this.sessions.delete(key);
			this.sessions.set(key, { messages, botMessageIds, updatedAt: this.now() });
			while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
		}
		return { status: 'answered', messageId: sent?.id ?? null, reaction: result.reaction ?? null };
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
		} catch {
			/* A reaction is optional; reply delivery remains independent. */
		}
	}
}
