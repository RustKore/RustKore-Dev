const MESSAGE_ID = /^\d{17,20}$/;

export function topicKey(guildId, threadId) {
	return `${guildId}:${threadId}`;
}

export function isCompleteRestMessage(message) {
	return Boolean(message && MESSAGE_ID.test(message.id ?? '') && MESSAGE_ID.test(message.channel_id ?? '')
		&& typeof message.content === 'string' && typeof message.timestamp === 'string' && Number.isFinite(Date.parse(message.timestamp))
		&& message.author && MESSAGE_ID.test(message.author.id ?? ''));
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

export function pendingLifecycleTopicEntries(topics, state) {
	let pending = state.lifecycleReconciliationTopics();
	if (pending.length === 0) {
		state.queueLifecycleReconciliationTopics([...topics.values()].map((topic) => topic.threadId));
		pending = state.lifecycleReconciliationTopics();
	}
	const byThreadId = new Map([...topics.values()].map((topic) => [topic.threadId, topic]));
	return pending.map((threadId) => [topicKey(byThreadId.get(threadId)?.guildId ?? '', threadId), byThreadId.get(threadId)]).filter(([, topic]) => topic);
}

export function queueLifecycleReconciliation(topics, state) {
	state.queueLifecycleReconciliationTopics([...topics.values()].map((topic) => topic.threadId));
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

export function eligibleLifecycleEvent(data, kind, topics, gatewaySequence) {
	if (!data || !['message_update', 'message_delete'].includes(kind) || !MESSAGE_ID.test(data.id ?? '') || !MESSAGE_ID.test(data.channel_id ?? '') || !Number.isSafeInteger(gatewaySequence) || gatewaySequence < 0) return null;
	const topic = data.guild_id ? topics.get(topicKey(data.guild_id, data.channel_id)) : [...topics.values()].find((candidate) => candidate.threadId === data.channel_id);
	if (!topic || topic.threadId !== data.channel_id || !MESSAGE_ID.test(topic.guildId) || !MESSAGE_ID.test(topic.forumChannelId) || !MESSAGE_ID.test(topic.syncAfterMessageId ?? '') || (data.guild_id && data.guild_id !== topic.guildId) || BigInt(data.id) <= BigInt(topic.syncAfterMessageId)) return null;
	const revisionKey = kind === 'message_update' && typeof data.edited_timestamp === 'string' && Number.isFinite(Date.parse(data.edited_timestamp)) ? Date.parse(data.edited_timestamp).toString() : String(gatewaySequence);
	const eventId = `${kind}:${data.id}:${revisionKey}`;
	if (eventId.length > 120) return null;
	if (kind === 'message_delete') return { eventId, kind, messageId: data.id, guildId: topic.guildId, forumChannelId: topic.forumChannelId, threadId: topic.threadId, gatewaySequence };
	if (data.author?.bot === true || data.author?.system === true || data.webhook_id) return null;
	if (typeof data.content !== 'string' || !data.content.trim() || data.content.length > 4000 || new TextEncoder().encode(data.content).length > 16_000) return null;
	if (typeof data.edited_timestamp !== 'string' || !Number.isFinite(Date.parse(data.edited_timestamp))) return null;
	return { eventId, kind, messageId: data.id, guildId: topic.guildId, forumChannelId: topic.forumChannelId, threadId: topic.threadId,
		content: data.content.trim(), editedAt: data.edited_timestamp, authorDiscordId: MESSAGE_ID.test(data.author?.id ?? '') ? data.author.id : null,
		bot: data.author?.bot === true, webhook: Boolean(data.webhook_id), gatewaySequence };
}

export function isUnknownDiscordMessage(error) {
	return error?.status === 404 && Number(error?.code ?? error?.rawError?.code) === 10008;
}

export function gatewayIntents(intents, includeMessageContent = true) {
	return intents.Guilds | (includeMessageContent ? intents.GuildMessages | intents.MessageContent : 0);
}

export async function deliverOne({ state, worker, metrics, now = Date.now() }) {
	const row = state.nextDelivery(now);
	if (!row) return false;
	const envelope = JSON.parse(row.payload);
	const started = Date.now();
	try {
		if (envelope.kind === 'message_create') await worker.ingest(envelope);
		else await worker.ingestLifecycle(envelope);
		metrics.workerLatencyMs = Date.now() - started;
		metrics.eventToWorkerMs = Math.max(0, Date.now() - Date.parse(envelope.createdAt));
		metrics.workerAccepted++;
		metrics.workerFailureStreak = 0;
		state.ackDelivery(row.deliveryKey, now);
	} catch (error) {
		metrics.workerFailures++;
		metrics.workerFailureStreak = (metrics.workerFailureStreak ?? 0) + 1;
		state.retryDelivery(row.deliveryKey, row.attempts, error.message, now);
		metrics.lastFailureAt = now;
		metrics.lastFailureCode = 'worker_unavailable';
	}
	return true;
}
