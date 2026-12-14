import { createHmac, randomUUID } from 'node:crypto';

const SNOWFLAKE = /^\d{17,20}$/;
const ALLOWED_REACTIONS = new Set(['👋', '👍', '🤝', '🫡', '💡', '👀', '🔎', '⏳', '✅', '❌', '⚠️', '❓']);
const FEEDBACK_REACTIONS = new Set(['👍', '👎', '❌', '🔄', '📚', '🔍']);
const MAX_CONTEXT_MESSAGES = 8;
const MAX_CONTEXT_MESSAGE_CHARS = 2_000;
const MAX_CONTEXT_MESSAGE_BYTES = 4_000;
const MAX_CONTEXT_TOTAL_BYTES = 12_000;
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

export class BotGatewayWorkerClient {
	constructor({ baseUrl, secret, fetcher = fetch, timeoutMs = 90_000 }) {
		this.baseUrl = new URL(baseUrl);
		if (this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash || this.baseUrl.pathname !== '/')
			throw new Error('Bot Worker URL must be an HTTPS origin without embedded credentials or path');
		if (this.baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(this.baseUrl.hostname))
			throw new Error('Bot Worker URL must use HTTPS outside localhost');
		if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Bot Gateway HMAC secret must contain at least 32 bytes');
		this.secret = secret;
		this.fetcher = fetcher;
		if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 30_000 || timeoutMs > 120_000)
			throw new Error('Bot Gateway Worker timeout must be between 30 and 120 seconds');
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
	constructor({
		guildId,
		channelIds,
		botId,
		answer,
		sendMessage,
		addReaction,
		removeReaction = async () => {},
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
			locale: data.guild_locale ?? data.locale ?? 'en',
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
		} finally {
			if (temporaryReaction) await this.#safeRemoveReaction(data.channel_id, data.id, temporaryReaction);
		}
		if (result.status !== 'answer') return { status: result.status };
		const finalReaction = result.reaction ?? (EXPLICIT_IDEA.test(content) ? '💡' : null);
		if (finalReaction) await this.#safeReact(data.channel_id, data.id, finalReaction);
		let sent = null;
		if (result.content)
			sent = await this.sendMessage(data.channel_id, {
				content: result.content,
				message_reference: { message_id: data.id, channel_id: data.channel_id, guild_id: data.guild_id, fail_if_not_exists: true },
				allowed_mentions: { parse: [] },
			});
		if (sent && SNOWFLAKE.test(sent.id ?? '')) {
			const messages = this.#boundContext([
				...boundedContext,
				...(content ? [{ messageId: data.id, speaker: 'participant', content }] : []),
				{ messageId: sent.id, speaker: 'assistant', content: result.content },
			]);
			const priorBotIds = [...(linkedSession?.botMessageIds ?? session?.botMessageIds ?? [])].slice(-63);
			const botMessageIds = new Set([...priorBotIds, sent.id]);
			this.sessions.delete(key);
			this.sessions.set(key, { messages, botMessageIds, updatedAt: this.now() });
			while (this.sessions.size > this.maxSessions) this.sessions.delete(this.sessions.keys().next().value);
		}
		return { status: 'answered', messageId: sent?.id ?? null, reaction: finalReaction };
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
		} catch {
			/* A reaction is optional; reply delivery remains independent. */
		}
	}

	async #safeRemoveReaction(channelId, messageId, emoji) {
		try {
			await this.removeReaction(channelId, messageId, emoji);
		} catch {
			/* A temporary reaction must never affect the answer path. */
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
