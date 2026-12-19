import { createServer } from 'node:http';
import { Client, GatewayDispatchEvents, GatewayIntentBits } from '@discordjs/core';
import { REST } from '@discordjs/rest';
import { WebSocketManager } from '@discordjs/ws';
import { BotConversationFailure, BotConversationHandler, BotGatewayWorkerClient } from './bot-conversation.js';
import { LocalRepositoryTools } from './repository-tools.js';

const snowflake = /^\d{17,20}$/;
const log = (level, event, details = {}) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), level, event, ...details })}\n`);
const numberEnv = (value, fallback, min, max) => {
	if (value == null || value === '') return fallback;
	const parsed = Number(value);
	if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw new Error('Invalid numeric service configuration');
	return parsed;
};

const enabled = process.env.BOT_ENABLED === 'true' && process.env.BOT_GATEWAY_ENABLED === 'true';
const port = numberEnv(process.env.PORT, 8080, 1, 65535);
const metrics = {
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
let shutdownStarted = false;

const server = createServer((request, response) => {
	if (request.method !== 'GET' || request.url !== '/healthz') {
		response.writeHead(404, { 'content-type': 'application/json' });
		response.end('{"error":"not found"}');
		return;
	}
	const degraded = enabled && (metrics.connectionState !== 'ready' && metrics.connectionState !== 'resumed' || metrics.botConversationFailureStreak > 0);
	response.writeHead(degraded ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
	response.end(JSON.stringify({ service: 'rustkore-discord-gateway', enabled, botConversationEnabled: enabled, status: enabled ? degraded ? 'degraded' : 'ok' : 'disabled', gateway: metrics.connectionState, ...metrics }));
});

async function start() {
	if (!enabled) {
		server.listen(port, '0.0.0.0', () => log('info', 'health_server_started', { port, gateway: 'disabled' }));
		return;
	}
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new Error('Gateway enabled but the Discord bot token is missing');
	const guildId = process.env.BOT_GATEWAY_SERVER_ID;
	const botId = process.env.DISCORD_APPLICATION_ID;
	const channelIds = (process.env.BOT_GATEWAY_CHANNEL_IDS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
	const workerUrl = process.env.BOT_GATEWAY_WORKER_URL;
	const secret = process.env.BOT_GATEWAY_HMAC_SECRET;
	if (!snowflake.test(guildId ?? '') || !snowflake.test(botId ?? '') || !channelIds.length || channelIds.length > 50 || channelIds.some((id) => !snowflake.test(id)) || new Set(channelIds).size !== channelIds.length || !workerUrl || !secret)
		throw new Error('Bot Gateway is enabled but its explicit guild, channel allowlist, Worker URL, or HMAC secret is invalid or missing');
	const timeoutMs = numberEnv(process.env.BOT_GATEWAY_WORKER_TIMEOUT_MS, 90_000, 30_000, 120_000);
	const rest = new REST({ version: '10' }).setToken(token);
	const tools = new LocalRepositoryTools();
	const worker = new BotGatewayWorkerClient({ baseUrl: workerUrl, secret, timeoutMs, repositoryTools: tools });
	const botHandler = new BotConversationHandler({
		guildId,
		channelIds: new Set(channelIds),
		botId,
		answer: (event) => worker.answer(event),
		sendMessage: (channelId, body) => rest.post(`/channels/${channelId}/messages`, { body }),
		addReaction: (channelId, messageId, emoji) => rest.put(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`),
		removeReaction: (channelId, messageId, emoji) => rest.delete(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`),
		onDiagnostic: (diagnostic) => {
			if (diagnostic.type === 'reaction_failed') {
				metrics.botConversationReactionFailures++;
				log('warn', 'bot_conversation_reaction_failed', { stage: 'discord_reaction', code: diagnostic.code, httpStatus: diagnostic.httpStatus });
			} else if (diagnostic.type === 'failure_notice_sent') log('info', 'bot_conversation_failure_notice_sent');
			else if (diagnostic.type === 'failure_notice_failed') log('warn', 'bot_conversation_failure_notice_failed', { stage: 'discord_publish', code: diagnostic.code, httpStatus: diagnostic.httpStatus });
		},
	});
	const websocket = new WebSocketManager({
		token,
		rest,
		intents: GatewayIntentBits.Guilds | GatewayIntentBits.GuildMessages | GatewayIntentBits.MessageContent | GatewayIntentBits.GuildMessageReactions,
		shardCount: 1,
		shardIds: [0],
		encoding: 'json',
	});
	const client = new Client({ rest, gateway: websocket });
	gateway = websocket;
	metrics.connectionState = 'connecting';
	client.on(GatewayDispatchEvents.MessageCreate, ({ data }) => {
		void (async () => {
			let referencedMessage = null;
			const referenceId = data.message_reference?.message_id;
			if (referenceId && data.guild_id === guildId && data.author?.bot !== true && !data.webhook_id && typeof data.content === 'string' && channelIds.includes(data.channel_id)) {
				try { referencedMessage = await rest.get(`/channels/${data.channel_id}/messages/${referenceId}`); }
				catch { /* An unavailable reference is treated as unaddressed context. */ }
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
				} else log('warn', 'bot_conversation_failed', { stage: 'gateway_handler', code: 'unknown', httpStatus: null, latencyMs: null, inferenceReason: null, admitted: false });
			}
		})().catch(() => log('error', 'bot_conversation_dispatch_failed'));
	});
	client.on(GatewayDispatchEvents.MessageReactionAdd, ({ data }) => {
		const feedback = botHandler.handleReaction(data);
		if (feedback) log('info', 'bot_reaction_feedback', { feedback: feedback.feedback });
	});
	client.on(GatewayDispatchEvents.Ready, () => {
		metrics.connectionState = 'ready';
		metrics.botConversationFailureStreak = 0;
		log('info', 'gateway_ready', { botConversationEnabled: true });
	});
	client.on(GatewayDispatchEvents.Resumed, () => {
		metrics.connectionState = 'resumed';
		log('info', 'gateway_resumed', { replayed: true });
	});
	websocket.on('error', () => {
		metrics.connectionState = 'reconnecting';
		log('error', 'gateway_error');
	});
	websocket.on('close', () => {
		metrics.connectionState = 'reconnecting';
		log('warn', 'gateway_disconnected');
	});
	server.listen(port, '0.0.0.0', () => log('info', 'health_server_started', { port, gateway: 'connecting' }));
	await websocket.connect();
}

async function shutdown() {
	if (shutdownStarted) return;
	shutdownStarted = true;
	metrics.connectionState = 'stopping';
	try { await gateway?.destroy(); } catch { log('warn', 'gateway_shutdown_failed'); }
	if (server.listening) await new Promise((resolve) => server.close(resolve));
}
process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
server.on('error', (error) => {
	log('error', 'health_server_failed', { code: error.code ?? 'unknown' });
	process.exitCode = 1;
});
start().catch(async () => {
	log('error', 'startup_failed', { code: 'startup' });
	try { await shutdown(); } catch { log('error', 'startup_cleanup_failed'); }
	process.exitCode = 1;
});
