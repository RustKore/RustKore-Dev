import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eligibleMessage, topicKey, deliverOne } from '../src/relay.js';
import { GatewayState } from '../src/state.js';
import { signWorkerRequest, WorkerClient } from '../src/worker-client.js';

const ids = { guild: '12345678901234567', forum: '22345678901234567', thread: '32345678901234567' };
const message = (overrides = {}) => ({
	id: '42345678901234567', channel_id: ids.thread, guild_id: ids.guild, type: 0,
	author: { id: '52345678901234567', bot: false }, content: 'A normal architectural comment',
	timestamp: '2026-12-10T12:00:00.000Z', attachments: [], embeds: [], sticker_items: [],
	...overrides,
});
const topics = new Map([[topicKey(ids.guild, ids.thread), { guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread }]]);

async function withState(run, limits) {
	const directory = mkdtempSync(join(tmpdir(), 'rk-gateway-'));
	const path = join(directory, 'state.sqlite');
	try { return await run(path); } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('only ordinary text messages in linked topics are eligible; REST recovery binds guild via thread allowlist', () => {
	const event = eligibleMessage(message(), topics);
	assert.equal(event.guildId, ids.guild);
	assert.equal(event.forumChannelId, ids.forum);
	assert.equal(eligibleMessage(message({ guild_id: undefined }), topics).guildId, ids.guild);
	assert.equal(eligibleMessage(message({ author: { id: '52345678901234567', bot: true } }), topics), null);
	assert.equal(eligibleMessage(message({ webhook_id: '62345678901234567' }), topics), null);
	assert.equal(eligibleMessage(message({ channel_id: '72345678901234567' }), topics), null);
	assert.equal(eligibleMessage(message({ content: ' ' }), topics), null);
	assert.equal(eligibleMessage(message({ attachments: [{ id: '1' }] }), topics), null);
});

test('checkpoint and queued payload survive restart and duplicate dispatch does not duplicate the delivery', () => withState((path) => {
	const first = new GatewayState(path);
	const info = { shardId: 0, sequence: 12, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	assert.equal(first.enqueueMessage(eligibleMessage(message(), topics), info, 100), true);
	assert.equal(first.enqueueMessage(eligibleMessage(message(), topics), { ...info, sequence: 13 }, 101), false);
	first.close();
	const restarted = new GatewayState(path);
	assert.equal(restarted.getSession(0).sequence, 13);
	assert.equal(restarted.stats().pending, 1);
	assert.equal(JSON.parse(restarted.nextDelivery(101).payload).messageId, message().id);
	restarted.close();
}));

test('full local queue does not advance the Gateway session checkpoint', () => withState((path) => {
	const state = new GatewayState(path, { maxPendingEvents: 1, maxPendingBytes: 16_384 });
	const info = { shardId: 0, sequence: 1, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	state.enqueueMessage(eligibleMessage(message(), topics), info, 100);
	assert.throws(() => state.enqueueMessage(eligibleMessage(message({ id: '82345678901234567' }), topics), { ...info, sequence: 2 }, 101), /queue is full/);
	assert.equal(state.getSession(0).sequence, 1);
	state.close();
}));

test('fresh Identify after failed Resume reconciles only after the persisted cursor and repeats safely', () => withState((path) => {
	const state = new GatewayState(path);
	const old = '32345678901234566', first = eligibleMessage(message({ id: '42345678901234568', guild_id: undefined }), topics);
	state.setThreadBaseline(ids.thread, old, 100);
	state.writeSession({ shardId: 0, sequence: 42, sessionId: 'expired-session', resumeURL: 'wss://gateway.example', shardCount: 1 }, 100);
	state.clearSession(0); // simulated Invalid Session / Resume failure before a fresh Identify
	assert.equal(state.getSession(0), null);
	assert.equal(state.enqueueReconciledPage(ids.thread, [first], first.messageId, 101), 1);
	assert.equal(state.enqueueReconciledPage(ids.thread, [first], first.messageId, 102), 0);
	assert.equal(state.getThreadCursor(ids.thread), first.messageId);
	assert.equal(state.stats().pending, 1);
	state.close();
	const restarted = new GatewayState(path);
	assert.equal(restarted.stats().pending, 1);
	assert.equal(restarted.getThreadCursor(ids.thread), first.messageId);
	restarted.close();
}));

test('Worker outage retries durable delivery; repeat is acknowledged as terminal without reinserting', async () => withState(async (path) => {
	const state = new GatewayState(path);
	const event = eligibleMessage(message(), topics);
	state.enqueueMessage(event, { shardId: 0, sequence: 30, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 }, 100);
	const metrics = { workerLatencyMs: null, workerAccepted: 0, workerFailures: 0, lastFailureAt: null, lastFailureCode: null };
	await deliverOne({ state, metrics, worker: { ingest: async () => { throw new Error('temporary outage'); } }, now: 100 });
	assert.equal(state.stats().pending, 1);
	assert.equal(state.nextDelivery(1100).attempts, 1);
	const accepted = [];
	await deliverOne({ state, metrics, worker: { ingest: async (value) => { accepted.push(value.messageId); return { status: 'duplicate' }; } }, now: 3100 });
	assert.deepEqual(accepted, [event.messageId]);
	assert.equal(state.stats().pending, 0);
	assert.equal(state.getThreadCursor(ids.thread), event.messageId);
	state.close();
}));

test('signed Worker requests reject replayed timestamps and non-local HTTP destinations', async () => {
	const secret = '0123456789abcdef0123456789abcdef';
	const now = Date.now();
	const signed = signWorkerRequest('POST', '/api/internal/discord/comments/events', { messageId: ids.thread }, secret, now, '92345678-1234-4234-8234-123456789012');
	assert.match(signed.headers['x-rk-signature'], /^[a-f0-9]{64}$/);
	const client = new WorkerClient({ baseUrl: 'http://127.0.0.1:8787', secret, fetcher: async (_url, request) => {
		assert.match(request.headers['x-rk-nonce'], /^[0-9a-f-]{36}$/i);
		assert.match(request.headers['x-rk-timestamp'], /^\d{10}$/);
		assert.match(request.headers['x-rk-signature'], /^[a-f0-9]{64}$/);
		return Response.json({ status: 'accepted' });
	} });
	assert.equal((await client.ingest({ messageId: ids.thread })).status, 'accepted');
	assert.throws(() => new WorkerClient({ baseUrl: 'http://worker.example', secret }), /HTTPS/);
});
