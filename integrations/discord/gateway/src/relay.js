const MESSAGE_ID = /^\d{17,20}$/;

export function topicKey(guildId, threadId) {
	return `${guildId}:${threadId}`;
}

export function topicRefreshDelayMs({ hasNextPage = false, failed = false } = {}) {
	if (failed) return 5_000;
	return hasNextPage ? 1_000 : 60_000;
}

export async function waitForQueueCapacity({ state, relay, shouldStop = () => false, delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
	while (true) {
		if (shouldStop()) return false;
		if (state.reconciliationPageLimit() >= 1) return true;
		await relay();
		if (shouldStop()) return false;
		if (state.reconciliationPageLimit() >= 1) return true;
		await delay(250);
	}
}

export async function shutdownForRetentionExpiry({ state, metrics, shutdown, runtime = process }) {
	state.clearSession(0);
	metrics.connectionState = 'reconciliation_required';
	try { await shutdown(); }
	finally { runtime.exitCode = 1; }
}

export function rotateTopicEntries(topics, lastThreadId) {
	const entries = [...topics.entries()].sort((a, b) => BigInt(a[1].threadId) < BigInt(b[1].threadId) ? -1 : BigInt(a[1].threadId) > BigInt(b[1].threadId) ? 1 : 0);
	if (!lastThreadId) return entries;
	const next = entries.findIndex(([, topic]) => BigInt(topic.threadId) > BigInt(lastThreadId));
	return next < 0 ? entries : [...entries.slice(next), ...entries.slice(0, next)];
}

export function eligibleMessage(data, topics, messageTypes = new Set([0, 19])) {
	if (!data || !messageTypes.has(data.type) || !MESSAGE_ID.test(data.id ?? '') || !MESSAGE_ID.test(data.channel_id ?? '')) return null;
	if (!data.author || data.author.bot === true || data.author.system === true || data.webhook_id || !MESSAGE_ID.test(data.author.id ?? '')) return null;
	// REST message history omits guild_id; bind recovery by the unique thread ID
	// in the Worker supplied guild/forum/thread allowlist before forwarding.
	const topic = data.guild_id
		? topics.get(topicKey(data.guild_id, data.channel_id))
		: [...topics.values()].find((candidate) => candidate.threadId === data.channel_id);
	if (!topic || !MESSAGE_ID.test(topic.guildId) || !MESSAGE_ID.test(topic.forumChannelId) || !MESSAGE_ID.test(topic.syncAfterMessageId ?? '') || topic.threadId !== data.channel_id || (data.guild_id && topic.guildId !== data.guild_id) || BigInt(data.id) <= BigInt(topic.syncAfterMessageId)) return null;
	const content = typeof data.content === 'string' ? data.content.trim() : '';
	if (!content || content.length > 4000 || (data.attachments?.length ?? 0) > 0 || (data.sticker_items?.length ?? 0) > 0 || data.poll) return null;
	const replyToMessageId = MESSAGE_ID.test(data.message_reference?.message_id ?? '') ? data.message_reference.message_id : null;
	return {
		messageId: data.id,
		guildId: topic.guildId,
		forumChannelId: topic.forumChannelId,
		threadId: data.channel_id,
		authorDiscordId: data.author.id,
		replyToMessageId,
		content,
		createdAt: data.timestamp,
		kind: 'message_create',
		textOnly: true,
		bot: false,
		webhook: false,
	};
}

export function gatewayIntents(intents) {
	return intents.Guilds | intents.GuildMessages | intents.MessageContent;
}

export async function deliverOne({ state, worker, metrics, now = Date.now() }) {
	const row = state.nextDelivery(now);
	if (!row) return false;
	const envelope = JSON.parse(row.payload);
	const started = Date.now();
	try {
		await worker.ingest(envelope);
		metrics.workerLatencyMs = Date.now() - started;
		metrics.eventToWorkerMs = Math.max(0, Date.now() - Date.parse(envelope.createdAt));
		metrics.workerAccepted++;
		metrics.workerFailureStreak = 0;
		state.ackDelivery(row.messageId, now);
	} catch (error) {
		metrics.workerFailures++;
		metrics.workerFailureStreak = (metrics.workerFailureStreak ?? 0) + 1;
		state.retryDelivery(row.messageId, row.attempts, error.message, now);
		metrics.lastFailureAt = now;
		metrics.lastFailureCode = 'worker_unavailable';
	}
	return true;
}
