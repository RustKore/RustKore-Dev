import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Client, GatewayDispatchEvents, GatewayIntentBits, MessageType } from '@discordjs/core';
import { REST } from '@discordjs/rest';
import { WebSocketManager } from '@discordjs/ws';
import { eligibleMessage, eligibleLifecycleEvent, isCompleteRestMessage, isUnknownDiscordMessage, gatewayIntents, topicKey, deliverOne, rotateTopicEntries, pendingLifecycleTopicEntries, queueLifecycleReconciliation, topicRefreshDelayMs, shutdownForRetentionExpiry, waitForQueueCapacity } from './relay.js';
import { GatewayState } from './state.js';
import { WorkerClient } from './worker-client.js';
import { BotConversationFailure, BotConversationHandler, BotGatewayWorkerClient } from './bot-conversation.js';
import { LocalRepositoryTools } from './repository-tools.js';

const snowflake = /^\d{17,20}$/;
const MAX_RECONCILE_REQUESTS = 50;
const MAX_RECONCILE_PAGES_PER_THREAD = 5;
const ELIGIBLE_MESSAGE_TYPES = new Set([MessageType.Default, MessageType.Reply]);
const log = (level, event, details = {}) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), level, event, ...details })}\n`);
const numberEnv = (value, fallback, min, max) => {
	if (value == null || value === '') return fallback;
	const parsed = Number(value);
	if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error('Invalid numeric service configuration');
	return parsed;
};

const m4Enabled = process.env.M4_COMMENT_SYNC_ENABLED === 'true';
const botConversationEnabled = process.env.BOT_ENABLED === 'true' && process.env.BOT_GATEWAY_ENABLED === 'true';
const enabled = m4Enabled || botConversationEnabled;
const port = numberEnv(process.env.PORT, 8080, 1, 65535);
const statePath = process.env.DISCORD_SYNC_STATE_PATH ?? './data/gateway-state.sqlite';
mkdirSync(dirname(statePath), { recursive: true });
const state = new GatewayState(statePath, {
	maxPendingEvents: numberEnv(process.env.MAX_PENDING_EVENTS, 1000, 10, 100_000),
	maxPendingBytes: numberEnv(process.env.MAX_PENDING_BYTES, 8 * 1024 * 1024, 64 * 1024, 256 * 1024 * 1024),
	retentionHours: numberEnv(process.env.QUEUE_RETENTION_HOURS, 168, 1, 720),
});
const metrics = {
	workerAccepted: 0,
	workerFailures: 0,
	workerFailureStreak: 0,
	workerLatencyMs: null,
	eventToWorkerMs: null,
	cpuPercent: null,
	cpuWindowMs: null,
	rssBytes: process.memoryUsage().rss,
	heapUsedBytes: process.memoryUsage().heapUsed,
	lastFailureAt: null,
	lastFailureCode: null,
	lastGatewayEventAt: null,
	lastReconcileAt: null,
	reconciledMessages: 0,
	reconcileIncomplete: state.stats().reconciliations > 0 || state.stats().reconciliationTopics > 0 || state.stats().lifecycleReconciliationTopics > 0,
	resumeCount: 0,
	resumeFailures: 0,
	connectionState: enabled ? 'starting' : 'disabled',
	botConversationSuccesses: 0,
	botConversationFailures: 0,
	botConversationReactionFailures: 0,
	botConversationFailureStreak: 0,
	lastBotConversationFailureAt: null,
	botConversationLatencyMs: null,
	botConversationHttpStatus: null,
};
let gateway = null;
let topicMap = new Map();
let topicSnapshot = null;
let topicsUpdatedAt = null;
let pendingSession = new Map();
let onTopicsChanged = () => {};
let cpuCheckpoint = process.cpuUsage();
let cpuCheckpointAt = Date.now();

const server = createServer((request, response) => {
	if (request.method !== 'GET' || request.url !== '/healthz') {
		response.writeHead(404, { 'content-type': 'application/json' });
		response.end('{"error":"not found"}');
		return;
	}
	const memory = process.memoryUsage();
	metrics.rssBytes = memory.rss; metrics.heapUsedBytes = memory.heapUsed;
	const stats = state.stats();
	const degraded = (m4Enabled && (stats.expired > 0 || metrics.reconcileIncomplete || metrics.workerFailureStreak > 0)) || (botConversationEnabled && metrics.botConversationFailureStreak > 0) || (enabled && metrics.connectionState !== 'ready' && metrics.connectionState !== 'resumed');
	const body = {
		service: 'rustkore-discord-gateway',
		enabled,
		commentSyncEnabled: m4Enabled,
		botConversationEnabled,
		status: enabled ? degraded ? 'degraded' : 'ok' : 'disabled',
		gateway: metrics.connectionState,
		allowedTopics: topicMap.size,
		topicsUpdatedAt,
		pendingEvents: stats.pending,
		pendingBytes: stats.pendingBytes,
		expiredEvents: stats.expired,
		lastGatewayEventAt: metrics.lastGatewayEventAt,
		lastWorkerLatencyMs: metrics.workerLatencyMs,
		eventToWorkerMs: metrics.eventToWorkerMs,
		workerAccepted: metrics.workerAccepted,
		workerFailures: metrics.workerFailures,
		workerFailureStreak: metrics.workerFailureStreak,
		botConversationSuccesses: metrics.botConversationSuccesses,
		botConversationFailures: metrics.botConversationFailures,
		botConversationReactionFailures: metrics.botConversationReactionFailures,
		botConversationFailureStreak: metrics.botConversationFailureStreak,
		lastBotConversationFailureAt: metrics.lastBotConversationFailureAt,
		lastBotConversationLatencyMs: metrics.botConversationLatencyMs,
		lastBotConversationHttpStatus: metrics.botConversationHttpStatus,
		cpuPercent: metrics.cpuPercent,
		cpuWindowMs: metrics.cpuWindowMs,
		rssBytes: metrics.rssBytes,
		heapUsedBytes: metrics.heapUsedBytes,
		resumeCount: metrics.resumeCount,
		resumeFailures: metrics.resumeFailures,
		lastReconcileAt: metrics.lastReconcileAt,
		reconciledMessages: metrics.reconciledMessages,
		reconcileIncomplete: metrics.reconcileIncomplete,
	};
	response.writeHead(degraded ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
	response.end(JSON.stringify(body));
});

setInterval(() => {
	const at = Date.now(), elapsed = Math.max(1, at - cpuCheckpointAt), cpu = process.cpuUsage(cpuCheckpoint), memory = process.memoryUsage();
	cpuCheckpoint = process.cpuUsage(); cpuCheckpointAt = at;
	metrics.cpuPercent = Math.round(((cpu.user + cpu.system) / 1000 / elapsed) * 1000) / 10;
	metrics.cpuWindowMs = elapsed;
	metrics.rssBytes = memory.rss; metrics.heapUsedBytes = memory.heapUsed;
	const stats = state.stats();
	log('info', 'service_metrics', { gateway: metrics.connectionState, pending: stats.pending, pendingBytes: stats.pendingBytes, expired: stats.expired, workerAccepted: metrics.workerAccepted, workerFailures: metrics.workerFailures, workerFailureStreak: metrics.workerFailureStreak, botConversationSuccesses: metrics.botConversationSuccesses, botConversationFailures: metrics.botConversationFailures, botConversationReactionFailures: metrics.botConversationReactionFailures, botConversationFailureStreak: metrics.botConversationFailureStreak, botConversationLatencyMs: metrics.botConversationLatencyMs, botConversationHttpStatus: metrics.botConversationHttpStatus, workerLatencyMs: metrics.workerLatencyMs, eventToWorkerMs: metrics.eventToWorkerMs, cpuPercent: metrics.cpuPercent, rssBytes: metrics.rssBytes, heapUsedBytes: metrics.heapUsedBytes });
}, 60_000).unref();

function normalizeTopics(value) {
	const next = new Map();
	for (const topic of value) {
		if (!topic || !snowflake.test(topic.guildId ?? '') || !snowflake.test(topic.forumChannelId ?? '') || !snowflake.test(topic.threadId ?? '') || !snowflake.test(topic.syncAfterMessageId ?? ''))
			throw new Error('Worker supplied an invalid authorized topic');
		const key = topicKey(topic.guildId, topic.threadId);
		if (next.has(key)) throw new Error('Worker supplied a duplicate authorized topic');
		next.set(key, { guildId: topic.guildId, forumChannelId: topic.forumChannelId, threadId: topic.threadId, syncAfterMessageId: topic.syncAfterMessageId });
	}
	return next;
}

function snowflakeTopics(value) {
	if (!Array.isArray(value) || !value.every((id) => snowflake.test(id))) throw new Error('Worker supplied an invalid revoked topic list');
	return value;
}

async function restGet(rest, path, query) {
	return rest.get(path, { query });
}

async function reconcileLifecycleMessages({ rest, worker, topics, state, requestBudget }) {
	let requests = 0, inspected = 0, complete = true;
	const sessionInfo = state.getSession(0) ?? pendingSession.get(0);
	if (!sessionInfo) return { requests, inspected, complete: false };
	for (const [, topic] of pendingLifecycleTopicEntries(topics,state)) {
		let cursor = state.getLifecycleReconciliationCursor(topic.threadId);
		while (requests < requestBudget) {
			let page;
			try { page = await worker.listLifecycleMessagePage(topic,cursor); requests++; }
			catch { requests++; complete = false; break; }
			if (!page.messages.length && page.nextCursor !== null) { complete = false; break; }
			for (const { messageId } of page.messages) {
				if (requests >= requestBudget) { complete = false; break; }
				let envelope = null;
				try {
					const message = await rest.get(`/channels/${topic.threadId}/messages/${messageId}`); requests++; inspected++;
					if (!message || message.id !== messageId || message.channel_id !== topic.threadId || (message.guild_id && message.guild_id !== topic.guildId)) { complete = false; break; }
					if (!isCompleteRestMessage(message)) { complete = false; break; }
					if (message.edited_timestamp) {
						envelope = eligibleLifecycleEvent(message,'message_update',topics,0);
					}
				} catch (error) {
					requests++; inspected++;
					if (isUnknownDiscordMessage(error)) envelope = eligibleLifecycleEvent({ id: messageId, channel_id: topic.threadId, guild_id: topic.guildId },'message_delete',topics,0);
					else { complete = false; break; }
				}
				if (envelope) state.enqueueMessage(envelope,sessionInfo);
				state.advanceLifecycleReconciliation(topic.threadId,messageId,false);
				cursor = messageId;
			}
			if (!complete) break;
			if (page.nextCursor === null) { state.advanceLifecycleReconciliation(topic.threadId,cursor,true); break; }
			cursor = page.nextCursor;
			if (requests >= requestBudget) { complete = false; break; }
		}
		if (requests >= requestBudget && state.lifecycleReconciliationTopics().includes(topic.threadId)) complete = false;
		if (!complete) break;
	}
	return { requests, inspected, complete: complete && state.stats().lifecycleReconciliationTopics === 0 };
}

async function reconcileAfterResumeFailure({ rest, topics, state, worker }) {
	metrics.lastReconcileAt = Date.now();
	let requests = 0, restored = 0;
	// Persist the lifecycle obligation before creation recovery can consume the request budget.
	queueLifecycleReconciliation(topics,state);
	const pendingTopics = new Map(state.pendingReconciliationTopics().map((threadId) => [threadId, { threadId }]));
	const topicByThreadId = new Map([...topics.values()].map((topic) => [topic.threadId, topic]));
	for (const [threadId] of rotateTopicEntries(pendingTopics, state.getReconciliationPosition())) {
		const topic = topicByThreadId.get(threadId);
		if (!topic) continue;
		const cursor = state.setThreadBaseline(topic.threadId, topic.syncAfterMessageId);
		let pages = 0;
		let scan = state.getReconciliation(topic.threadId);
		if (!scan) {
			if (requests >= MAX_RECONCILE_REQUESTS) { metrics.reconcileIncomplete = true; break; }
			let latest = null;
			try {
				const messages = await restGet(rest, `/channels/${topic.threadId}/messages`, new URLSearchParams({ limit: '1' }));
				requests++;
				if (!Array.isArray(messages)) throw new Error('Invalid Discord message page');
				latest = messages[0]?.id ?? null;
			} catch {
				requests++; metrics.reconcileIncomplete = true;
				log('warn', 'topic_high_water_failed', { threadId: topic.threadId });
				state.setReconciliationPosition(topic.threadId);
				continue;
			}
			if (!latest || BigInt(latest) <= BigInt(cursor)) { state.completeReconciliationTopic(topic.threadId); state.setReconciliationPosition(topic.threadId); continue; }
			scan = state.beginReconciliation(topic.threadId, latest, (BigInt(latest) + 1n).toString());
		}
		while (pages < MAX_RECONCILE_PAGES_PER_THREAD) {
			if (requests >= MAX_RECONCILE_REQUESTS) { metrics.reconcileIncomplete = true; break; }
			// Each REST message can yield both a creation and an edited-body envelope.
			const pageLimit = Math.min(100, state.reconciliationPageLimit(2));
			if (pageLimit < 1) { metrics.reconcileIncomplete = true; break; }
			let messages;
			try {
				messages = await restGet(rest, `/channels/${topic.threadId}/messages`, new URLSearchParams({ before: scan.beforeId, limit: String(pageLimit) }));
				requests++;
			} catch {
				requests++;
				metrics.reconcileIncomplete = true;
				log('warn', 'topic_reconcile_failed', { threadId: topic.threadId, page: pages + 1 });
				break;
			}
			if (!Array.isArray(messages)) {
				metrics.reconcileIncomplete = true;
				break;
			}
			if (!messages.every((message) => snowflake.test(message.id ?? '') && message.channel_id === topic.threadId)) throw new Error('Discord returned a message outside the requested thread');
			messages.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
			const inRange = messages.filter((message) => BigInt(message.id) > BigInt(cursor) && BigInt(message.id) <= BigInt(scan.highWaterId));
			const envelopes = inRange.flatMap((message) => [
				eligibleMessage(message, topics, ELIGIBLE_MESSAGE_TYPES),
				eligibleLifecycleEvent(message, 'message_update', topics, 0),
			]).filter(Boolean);
			const oldest = messages[0]?.id ?? null;
			const complete = !oldest || BigInt(oldest) <= BigInt(cursor) || messages.length < pageLimit;
			const result = state.enqueueReconciledPage(topic.threadId, envelopes, oldest ?? scan.beforeId, scan.highWaterId, complete);
			restored += result.inserted;
			if (result.complete) break;
			scan = state.getReconciliation(topic.threadId);
			pages++;
		}
		if (pages >= MAX_RECONCILE_PAGES_PER_THREAD && state.getReconciliation(topic.threadId)) metrics.reconcileIncomplete = true;
		if (!state.getReconciliation(topic.threadId)) state.completeReconciliationTopic(topic.threadId);
		state.setReconciliationPosition(topic.threadId);
		if (requests >= MAX_RECONCILE_REQUESTS) { metrics.reconcileIncomplete = true; break; }
	}
	if (requests < MAX_RECONCILE_REQUESTS && topics.size) {
		const lifecycle = await reconcileLifecycleMessages({ rest, worker, topics, state, requestBudget: MAX_RECONCILE_REQUESTS - requests });
		requests += lifecycle.requests;
		if (!lifecycle.complete) metrics.reconcileIncomplete = true;
		log(lifecycle.complete ? 'info' : 'warn', 'lifecycle_reconcile_progress', { inspectedMessages: lifecycle.inspected, requests: lifecycle.requests, pendingTopics: state.stats().lifecycleReconciliationTopics });
	}
	metrics.reconciledMessages += restored;
	const recovery = state.stats();
	metrics.reconcileIncomplete = recovery.reconciliationTopics > 0 || recovery.reconciliations > 0 || recovery.lifecycleReconciliationTopics > 0;
	log(metrics.reconcileIncomplete ? 'warn' : 'info', 'reconcile_finished', { topics: topics.size, requests, restoredMessages: restored, complete: !metrics.reconcileIncomplete });
}

async function start() {
	if (!enabled) {
		server.listen(port, '0.0.0.0', () => log('info', 'health_server_started', { port, gateway: 'disabled' }));
		return;
	}
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new Error('Gateway enabled but the Discord bot token is missing');
	const secret = process.env.DISCORD_SYNC_HMAC_SECRET;
	const workerUrl = process.env.DISCORD_SYNC_WORKER_URL;
	if (m4Enabled && (!secret || !workerUrl)) throw new Error('Comment sync is enabled but its Worker URL or HMAC secret is missing');
	const worker = m4Enabled ? new WorkerClient({ baseUrl: workerUrl, secret }) : null;
	const rest = new REST({ version: '10' }).setToken(token);
	let botHandler = null;
	if (botConversationEnabled) {
		const botServerId = process.env.BOT_GATEWAY_SERVER_ID;
		const botId = process.env.DISCORD_APPLICATION_ID;
		const botChannelIds = (process.env.BOT_GATEWAY_CHANNEL_IDS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
		const botWorkerUrl = process.env.BOT_GATEWAY_WORKER_URL;
		const botSecret = process.env.BOT_GATEWAY_HMAC_SECRET;
		if (!snowflake.test(botServerId ?? '') || !snowflake.test(botId ?? '') || !botChannelIds.length || botChannelIds.length > 50 || botChannelIds.some((id) => !snowflake.test(id)) || new Set(botChannelIds).size !== botChannelIds.length || !botWorkerUrl || !botSecret)
			throw new Error('Bot Gateway is enabled but its explicit guild, channel allowlist, Worker URL, or HMAC secret is invalid or missing');
		const botWorkerTimeoutMs = numberEnv(process.env.BOT_GATEWAY_WORKER_TIMEOUT_MS, 90_000, 30_000, 120_000);
		const repositories = new LocalRepositoryTools();
		const botWorker = new BotGatewayWorkerClient({ baseUrl: botWorkerUrl, secret: botSecret, timeoutMs: botWorkerTimeoutMs, repositoryTools: repositories });
		botHandler = new BotConversationHandler({
			guildId: botServerId,
			channelIds: new Set(botChannelIds),
			botId,
			answer: (event) => botWorker.answer(event),
			sendMessage: (channelId, body) => rest.post(`/channels/${channelId}/messages`, { body }),
			addReaction: (channelId, messageId, emoji) => rest.put(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`),
			removeReaction: (channelId, messageId, emoji) => rest.delete(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`),
			onDiagnostic: (diagnostic) => {
				if (diagnostic.type === 'reaction_failed') {
					metrics.botConversationReactionFailures++;
					log('warn', 'bot_conversation_reaction_failed', { stage: 'discord_reaction', code: diagnostic.code, httpStatus: diagnostic.httpStatus });
				} else if (diagnostic.type === 'failure_notice_sent') {
					log('info', 'bot_conversation_failure_notice_sent');
				} else if (diagnostic.type === 'failure_notice_failed') {
					log('warn', 'bot_conversation_failure_notice_failed', { stage: 'discord_publish', code: diagnostic.code, httpStatus: diagnostic.httpStatus });
				}
			},
		});
	}
	let startingWithResume = false;
	const websocket = new WebSocketManager({
		token,
		rest,
		intents: gatewayIntents(GatewayIntentBits) | (botConversationEnabled ? GatewayIntentBits.GuildMessageReactions : 0),
		shardCount: 1,
		shardIds: [0],
		encoding: 'json',
		async retrieveSessionInfo(shardId) {
			const stored = state.getSession(shardId);
			startingWithResume = !!stored;
			return stored;
		},
		updateSessionInfo(shardId, info) {
			if (info === null) {
				state.clearSession(shardId);
				pendingSession.delete(shardId);
				metrics.resumeFailures++;
				startingWithResume = false;
				metrics.connectionState = 'reconnecting';
				return;
			}
			pendingSession.set(shardId, info);
		},
	});
	const client = new Client({ rest, gateway: websocket });
	gateway = websocket;
	metrics.connectionState = 'connecting';

	let topicRefreshTimer;
	const scheduleTopicRefresh = (delayMs) => {
		clearTimeout(topicRefreshTimer);
		topicRefreshTimer = setTimeout(() => { void refreshTopics(); }, delayMs);
		topicRefreshTimer.unref();
	};
	const refreshTopics = async () => {
		if (!worker) { topicMap.clear(); topicsUpdatedAt = Date.now(); return; }
		try {
			if (!topicSnapshot) topicSnapshot = { cursor: null, topics: new Map(), revoked: new Set() };
			const requestedCursor = topicSnapshot.cursor;
			const page = await worker.listTopicPage(requestedCursor);
			const topics = normalizeTopics(page.topics), revoked = snowflakeTopics(page.revokedThreadIds);
			if (requestedCursor && ([...topics.values()].some((topic) => BigInt(topic.threadId) >= BigInt(requestedCursor)) || revoked.some((threadId) => BigInt(threadId) >= BigInt(requestedCursor))))
				throw new Error('Worker topic page crossed its requested cursor');
			for (const [key, topic] of topics) {
				if (topicSnapshot.revoked.has(topic.threadId)) throw new Error('Worker topic snapshot contains conflicting authorization states');
				if (topicSnapshot.topics.has(key)) throw new Error('Worker topic snapshot contains a duplicate topic');
				topicSnapshot.topics.set(key, topic);
			}
			for (const threadId of revoked) {
				if ([...topicSnapshot.topics.values()].some((topic) => topic.threadId === threadId)) throw new Error('Worker topic snapshot contains conflicting authorization states');
				topicSnapshot.revoked.add(threadId);
			}
			const changed = [];
			for (const [key, topic] of topics) {
				const previous = topicMap.get(key);
				if (!previous || previous.syncAfterMessageId !== topic.syncAfterMessageId) changed.push(topic);
				topicMap.set(key, topic);
			}
			if (page.nextCursor !== null && (page.nextCursor === requestedCursor || requestedCursor && BigInt(page.nextCursor) >= BigInt(requestedCursor))) throw new Error('Worker topic pagination cursor did not advance in descending order');
			topicSnapshot.cursor = page.nextCursor;
			topicsUpdatedAt = Date.now();
			if (page.nextCursor === null) {
				for (const threadId of topicSnapshot.revoked) {
					const entry = [...topicMap.entries()].find(([, topic]) => topic.threadId === threadId);
					if (entry) topicMap.delete(entry[0]);
					state.deauthorizeThread(threadId);
				}
				topicSnapshot = null;
			}
			if (changed.length) {
				for (const topic of changed) state.requeueReconciliationTopic(topic.threadId);
				onTopicsChanged();
			}
			scheduleTopicRefresh(topicRefreshDelayMs({ hasNextPage: page.nextCursor !== null }));
		} catch {
			topicSnapshot = null;
			log('warn', 'topic_refresh_failed');
			scheduleTopicRefresh(topicRefreshDelayMs({ failed: true }));
		}
	};
	await refreshTopics();

	client.on(GatewayDispatchEvents.MessageCreate, ({ data }) => {
		void (async () => {
			const sessionInfo = pendingSession.get(0);
			if (!sessionInfo) throw new Error('Gateway has no session checkpoint for the received event');
			metrics.lastGatewayEventAt = Date.now();
			if (botHandler) {
				let referencedMessage = null;
				const referenceId = data.message_reference?.message_id;
				if (referenceId && data.guild_id === process.env.BOT_GATEWAY_SERVER_ID && data.author?.bot !== true && !data.webhook_id && typeof data.content === 'string' && (process.env.BOT_GATEWAY_CHANNEL_IDS ?? '').split(',').map((value) => value.trim()).includes(data.channel_id)) {
					try {
						referencedMessage = await rest.get(`/channels/${data.channel_id}/messages/${referenceId}`);
					} catch { /* Unavailable references are treated as unaddressed context. */ }
				}
				try {
					const outcome = await botHandler.handle(data, referencedMessage);
					if (outcome.status === 'answered') {
						metrics.botConversationSuccesses++;
						metrics.botConversationFailureStreak = 0;
						metrics.botConversationLatencyMs = outcome.diagnostics?.latencyMs ?? metrics.botConversationLatencyMs;
						metrics.botConversationHttpStatus = outcome.diagnostics?.httpStatus ?? metrics.botConversationHttpStatus;
						log('info', 'bot_conversation_answered', { reaction: outcome.reaction ?? 'none', httpStatus: outcome.diagnostics?.httpStatus ?? null, latencyMs: outcome.diagnostics?.latencyMs ?? null });
					} else if (['unavailable', 'rejected'].includes(outcome.status)) {
						metrics.botConversationFailures++;
						metrics.botConversationFailureStreak++;
						metrics.lastBotConversationFailureAt = Date.now();
						log('warn', 'bot_conversation_failed', { stage: 'worker_response', code: outcome.status === 'rejected' ? 'inference_validation_rejected' : 'unknown', httpStatus: outcome.diagnostics?.httpStatus ?? null, latencyMs: outcome.diagnostics?.latencyMs ?? null });
					}
				} catch (error) {
					metrics.botConversationFailures++;
					metrics.botConversationFailureStreak++;
					metrics.lastBotConversationFailureAt = Date.now();
					if (error instanceof BotConversationFailure) {
						metrics.botConversationLatencyMs = error.latencyMs ?? metrics.botConversationLatencyMs;
						metrics.botConversationHttpStatus = error.httpStatus ?? metrics.botConversationHttpStatus;
						log('warn', 'bot_conversation_failed', { stage: error.stage, code: error.code, httpStatus: error.httpStatus, latencyMs: error.latencyMs, inferenceReason: error.inferenceReason, admitted: error.admitted });
					} else {
						log('warn', 'bot_conversation_failed', { stage: 'gateway_handler', code: 'unknown', httpStatus: null, latencyMs: null, inferenceReason: null, admitted: false });
					}
				}
			}
			const envelope = eligibleMessage(data, topicMap, ELIGIBLE_MESSAGE_TYPES);
			if (!envelope) {
				state.writeSession({ ...sessionInfo, sequence: Math.max(sessionInfo.sequence, pendingSession.get(0)?.sequence ?? 0) });
				return;
			}
			state.enqueueMessage(envelope, sessionInfo);
		})().catch((error) => {
			log('error', 'event_persist_failed', { code: error.message.includes('queue is full') ? 'queue_full' : 'storage' });
			process.exit(1);
		});
	});
	if (botHandler) {
		client.on(GatewayDispatchEvents.MessageReactionAdd, ({ data }) => {
			const feedback = botHandler.handleReaction(data);
			if (feedback) log('info', 'bot_reaction_feedback', { feedback: feedback.feedback });
		});
	}

	const persistLifecycle = (data, kind) => {
		void (async () => {
			const sessionInfo = pendingSession.get(0);
			if (!sessionInfo) throw new Error('Gateway has no session checkpoint for the received event');
			metrics.lastGatewayEventAt = Date.now();
			const envelope = eligibleLifecycleEvent(data, kind, topicMap, sessionInfo.sequence);
			if (!envelope) {
				state.writeSession({ ...sessionInfo, sequence: Math.max(sessionInfo.sequence, pendingSession.get(0)?.sequence ?? 0) });
				return;
			}
			state.enqueueMessage(envelope, sessionInfo);
		})().catch((error) => {
			log('error', 'lifecycle_event_persist_failed', { code: error.message.includes('queue is full') ? 'queue_full' : 'storage' });
			process.exit(1);
		});
	};
	client.on(GatewayDispatchEvents.MessageUpdate, ({ data }) => persistLifecycle(data, 'message_update'));
	client.on(GatewayDispatchEvents.MessageDelete, ({ data }) => persistLifecycle(data, 'message_delete'));
	client.on(GatewayDispatchEvents.MessageDeleteBulk, ({ data }) => {
		if (!Array.isArray(data.ids)) return;
		for (const id of data.ids) persistLifecycle({ id, channel_id: data.channel_id, guild_id: data.guild_id }, 'message_delete');
	});

	let reconciliationRunning = false;
	const runReconciliation = async () => {
		if (!worker) return;
		if (reconciliationRunning) return;
		reconciliationRunning = true;
		try { await reconcileAfterResumeFailure({ rest, topics: topicMap, state, worker }); }
		catch (error) { metrics.reconcileIncomplete = true; log('error', 'reconcile_failed', { code: error.message.includes('queue is full') ? 'queue_full' : 'storage' }); }
		finally { reconciliationRunning = false; }
	};
	onTopicsChanged = () => { if (worker && (metrics.connectionState === 'ready' || metrics.connectionState === 'resumed')) void runReconciliation(); };
	client.on(GatewayDispatchEvents.Ready, () => {
		metrics.connectionState = 'ready';
		log('info', 'gateway_ready', { topics: topicMap.size, resumed: startingWithResume, botConversationEnabled });
		if (worker && !startingWithResume) {
			state.queueReconciliationTopics([...topicMap.values()].map((topic) => topic.threadId));
			metrics.reconcileIncomplete = true;
			void runReconciliation();
		}
	});
	client.on(GatewayDispatchEvents.Resumed, () => {
		metrics.connectionState = 'resumed';
		metrics.resumeCount++;
		startingWithResume = true;
		log('info', 'gateway_resumed', { replayed: true });
		if (worker) {
			metrics.reconcileIncomplete = true;
			state.queueReconciliationTopics([...topicMap.values()].map((topic) => topic.threadId));
			void runReconciliation();
		}
	});
	websocket.on('error', () => {
		metrics.connectionState = 'reconnecting';
		metrics.lastFailureAt = Date.now();
		metrics.lastFailureCode = 'gateway';
		log('error', 'gateway_error');
	});
	websocket.on('close', () => {
		metrics.connectionState = 'reconnecting';
		log('warn', 'gateway_disconnected');
	});

	server.listen(port, '0.0.0.0', () => log('info', 'health_server_started', { port, gateway: 'connecting' }));

	let relaying = false;
	const relayLoop = async () => {
		if (!worker) return false;
		if (relaying) return;
		relaying = true;
		try {
			const expired = state.expireOldPayloads();
			if (expired) {
				log('error', 'queue_retention_expired', { events: expired });
				await shutdownForRetentionExpiry({ state, metrics, shutdown });
				return;
			}
			await deliverOne({ state, worker, metrics });
		} finally {
			relaying = false;
		}
	};
	setInterval(() => void relayLoop().catch(() => log('error', 'relay_loop_failed')), 250).unref();
	if (worker && !await waitForQueueCapacity({ state, relay: relayLoop, shouldStop: () => shutdownStarted })) return;
	await websocket.connect();
	setInterval(() => { if (metrics.reconcileIncomplete) void runReconciliation(); }, 60_000).unref();
}

server.on('error', (error) => {
	log('error', 'health_server_failed', { code: error.code ?? 'unknown' });
	process.exitCode = 1;
});
let shutdownStarted = false;
async function shutdown() {
	if (shutdownStarted) return;
	shutdownStarted = true;
	metrics.connectionState = 'stopping';
	try { await gateway?.destroy(); } catch { log('warn', 'gateway_shutdown_failed'); }
	if (server.listening) await new Promise((resolve) => server.close(resolve));
	state.close();
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });

start().catch(async () => {
	log('error', 'startup_failed', { code: 'startup' });
	try { await shutdown(); } catch { log('error', 'startup_cleanup_failed'); }
	process.exitCode = 1;
});
