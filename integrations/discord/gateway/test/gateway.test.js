import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { eligibleMessage, eligibleLifecycleEvent, isCompleteRestMessage, isUnknownDiscordMessage, topicKey, deliverOne, rotateTopicEntries, pendingLifecycleTopicEntries, queueLifecycleReconciliation, topicRefreshDelayMs, shutdownForRetentionExpiry, waitForQueueCapacity } from '../src/relay.js';
import { GatewayState } from '../src/state.js';
import { signWorkerRequest, WorkerClient } from '../src/worker-client.js';

const ids = { guild: '12345678901234567', forum: '22345678901234567', thread: '32345678901234567' };
const message = (overrides = {}) => ({
	id: '42345678901234567', channel_id: ids.thread, guild_id: ids.guild, type: 0,
	author: { id: '52345678901234567', bot: false }, content: 'A normal architectural comment',
	timestamp: '2026-12-10T12:00:00.000Z', attachments: [], embeds: [], sticker_items: [],
	...overrides,
});
const topics = new Map([[topicKey(ids.guild, ids.thread), { guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread, syncAfterMessageId: '32345678901234566' }]]);

async function withState(run, limits) {
	const directory = mkdtempSync(join(tmpdir(), 'rk-gateway-'));
	const path = join(directory, 'state.sqlite');
	try { return await run(path); } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('official-shaped messages accept optional bot and REPLY with link embeds, but exclude bots, system and webhooks', () => {
	const officialMessageFixture = JSON.parse(readFileSync(new URL('./fixtures/message-create-default.json', import.meta.url), 'utf8'));
	assert.equal(eligibleMessage(officialMessageFixture, topics).authorDiscordId, '52345678901234567');
	const event = eligibleMessage(message(), topics);
	assert.equal(event.guildId, ids.guild);
	assert.equal(event.forumChannelId, ids.forum);
	assert.equal(eligibleMessage(message({ guild_id: undefined }), topics).guildId, ids.guild);
	assert.equal(eligibleMessage(message({ author: { id: '52345678901234567' } }), topics).authorDiscordId, '52345678901234567');
	const reply = eligibleMessage(message({ type: 19, message_reference: { message_id: '62345678901234567', channel_id: ids.thread, guild_id: ids.guild }, embeds: [{ type: 'rich', url: 'https://example.test/' }] }), topics);
	assert.equal(reply.replyToMessageId, '62345678901234567');
	assert.ok(eligibleMessage(message({ embeds: [{ type: 'rich', url: 'https://example.test/' }] }), topics));
	assert.equal(eligibleMessage(message({ author: { id: '52345678901234567', bot: true } }), topics), null);
	assert.equal(eligibleMessage(message({ author: { id: '52345678901234567', system: true } }), topics), null);
	assert.equal(eligibleMessage(message({ webhook_id: '62345678901234567' }), topics), null);
	assert.equal(eligibleMessage(message({ type: 7 }), topics), null);
	assert.equal(eligibleMessage(message({ channel_id: '72345678901234567' }), topics), null);
	assert.equal(eligibleMessage(message({ content: ' ' }), topics), null);
	assert.equal(eligibleMessage(message({ attachments: [{ id: '1' }] }), topics), null);
	assert.equal(eligibleMessage(message({ id: '32345678901234566' }), topics), null);
});

test('lifecycle relay accepts only authorized textual updates and keys multiple revisions separately', () => withState((path) => {
	const editedAt = '2026-12-10T12:05:00.000Z';
	const update = eligibleLifecycleEvent({ ...message(), edited_timestamp: editedAt }, 'message_update', topics, 51);
	assert.equal(update.content, 'A normal architectural comment');
	assert.equal(update.eventId, `message_update:${message().id}:${Date.parse(editedAt)}`);
	assert.equal(eligibleLifecycleEvent({ ...message(), edited_timestamp: editedAt, author: { id: '52345678901234567', bot: true } }, 'message_update', topics, 52), null);
	assert.equal(eligibleLifecycleEvent({ ...message(), edited_timestamp: null }, 'message_update', topics, 53), null);
	const deleted = eligibleLifecycleEvent({ id: message().id, channel_id: ids.thread, guild_id: ids.guild }, 'message_delete', topics, 54);
	assert.equal(deleted.kind, 'message_delete');
	const state = new GatewayState(path);
	const info = { shardId: 0, sequence: 51, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	assert.equal(state.enqueueMessage(update, info, 100), true);
	assert.equal(state.enqueueMessage(update, { ...info, sequence: 52 }, 101), false);
	const nextUpdate = eligibleLifecycleEvent({ ...message(), edited_timestamp: '2026-12-10T12:06:00.000Z' }, 'message_update', topics, 52);
	assert.notEqual(nextUpdate.eventId, update.eventId);
	assert.equal(state.enqueueMessage(nextUpdate, { ...info, sequence: 52 }, 102), true);
	assert.equal(state.stats().pending, 2);
	const first = state.nextDelivery(102);
	assert.equal(JSON.parse(first.payload).gatewaySequence, 51);
	state.ackDelivery(first.deliveryKey, 103);
	assert.equal(JSON.parse(state.nextDelivery(103).payload).gatewaySequence, 52);
	state.close();
}));

test('only Discord Unknown Message 404s become deletion lifecycle events', () => {
	assert.equal(isUnknownDiscordMessage({ status: 404, code: 10008 }), true);
	assert.equal(isUnknownDiscordMessage({ status: 404, rawError: { code: 10008 } }), true);
	assert.equal(isUnknownDiscordMessage({ status: 404, code: 10003 }), false);
	assert.equal(isUnknownDiscordMessage({ status: 404 }), false);
	assert.equal(isUnknownDiscordMessage({ status: 10008 }), false);
});

test('complete REST messages with ineligible attachment-only edits do not stall recovery', () => {
	const attachmentOnly = message({ content: '', attachments: [{ id: '72345678901234567' }], edited_timestamp: '2026-12-10T12:05:00.000Z' });
	assert.equal(isCompleteRestMessage(attachmentOnly), true);
	assert.equal(eligibleLifecycleEvent(attachmentOnly, 'message_update', topics, 0), null);
	assert.equal(isCompleteRestMessage({ ...attachmentOnly, author: undefined }), false);
});

test('pending Gateway creation is delivered before its recovered edit despite unrelated sequence domains', () => withState((path) => {
	const state = new GatewayState(path);
	const id = message().id, create = eligibleMessage(message(), topics);
	const update = eligibleLifecycleEvent({ ...message(), edited_timestamp: '2026-12-10T12:05:00.000Z' }, 'message_update', topics, 0);
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.beginReconciliation(ids.thread, id, (BigInt(id) + 1n).toString(), 2);
	state.enqueueMessage(create, { shardId: 0, sequence: 11, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 }, 3);
	state.enqueueReconciledPage(ids.thread, [update], id, id, true, 4);
	const first = state.nextDelivery(4);
	assert.equal(JSON.parse(first.payload).kind, 'message_create');
	state.ackDelivery(first.deliveryKey, 5);
	assert.equal(JSON.parse(state.nextDelivery(5).payload).kind, 'message_update');
	state.close();
}));

test('live deletion waits for a backoff creation recovered at sequence zero', () => withState((path) => {
	const state = new GatewayState(path), id = message().id;
	const create = eligibleMessage(message({ id }), topics);
	const deletion = eligibleLifecycleEvent({ id, channel_id: ids.thread, guild_id: ids.guild }, 'message_delete', topics, 10);
	const recoveredSession = { shardId: 0, sequence: 0, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	const liveSession = { ...recoveredSession, sequence: 10 };
	state.enqueueMessage(create, recoveredSession, 100);
	state.enqueueMessage(deletion, liveSession, 101);
	const creation = state.nextDelivery(101);
	assert.equal(JSON.parse(creation.payload).kind, 'message_create');
	state.retryDelivery(creation.deliveryKey, 1, 'temporary Worker failure', 101);
	assert.equal(state.nextDelivery(102), null, 'the deletion remains blocked while creation is in backoff');
	const retriedCreation = state.nextDelivery(2_102);
	assert.equal(retriedCreation.deliveryKey, creation.deliveryKey);
	state.ackDelivery(retriedCreation.deliveryKey, 2_103);
	assert.equal(JSON.parse(state.nextDelivery(2_103).payload).kind, 'message_delete');
	state.close();
}));

test('recovered edit cannot form a delivery cycle across other pending creations', () => withState((path) => {
	const state = new GatewayState(path), firstId = '42345678901234567', secondId = '52345678901234567';
	const first = eligibleMessage(message({ id: firstId }), topics), second = eligibleMessage(message({ id: secondId }), topics);
	const update = eligibleLifecycleEvent({ ...message({ id: secondId }), edited_timestamp: '2026-12-10T12:05:00.000Z' }, 'message_update', topics, 0);
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.beginReconciliation(ids.thread, secondId, (BigInt(secondId) + 1n).toString(), 2);
	state.enqueueMessage(first, { shardId: 0, sequence: 10, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 }, 3);
	state.enqueueMessage(second, { shardId: 0, sequence: 11, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 }, 4);
	state.enqueueReconciledPage(ids.thread, [update], secondId, secondId, true, 5);
	for (const expected of ['42345678901234567', '52345678901234567']) {
		const row = state.nextDelivery(5);
		assert.equal(row.messageId, expected);
		assert.equal(JSON.parse(row.payload).kind, 'message_create');
		state.ackDelivery(row.deliveryKey, 6);
	}
	assert.equal(JSON.parse(state.nextDelivery(6).payload).kind, 'message_update');
	state.close();
}));

test('topic allowlist refresh is fast during pagination, slower when idle, and retries failures', () => {
	assert.equal(topicRefreshDelayMs({ hasNextPage: true }), 1_000);
	assert.equal(topicRefreshDelayMs(), 60_000);
	assert.equal(topicRefreshDelayMs({ failed: true }), 5_000);
});

test('lifecycle recovery resumes unfinished topics without restarting completed topics', () => withState((path) => {
	const state = new GatewayState(path);
	const second = { ...topics.values().next().value, threadId: '92345678901234567' };
	const authorized = new Map([[topicKey(ids.guild, ids.thread), topics.values().next().value], [topicKey(ids.guild, second.threadId), second]]);
	assert.deepEqual(pendingLifecycleTopicEntries(authorized,state).map(([,topic]) => topic.threadId),[ids.thread,second.threadId]);
	state.advanceLifecycleReconciliation(ids.thread,null,true);
	assert.deepEqual(pendingLifecycleTopicEntries(authorized,state).map(([,topic]) => topic.threadId),[second.threadId]);
	state.close();
}));

test('resume failure persists lifecycle sweep before creation recovery can exhaust its budget', () => withState((path) => {
	let state = new GatewayState(path);
	const manyTopics = new Map(Array.from({ length: 50 }, (_, index) => {
		const threadId = (80000000000000000n + BigInt(index)).toString();
		return [topicKey(ids.guild, threadId), { ...topics.values().next().value, threadId }];
	}));
	queueLifecycleReconciliation(manyTopics, state);
	assert.equal(state.stats().lifecycleReconciliationTopics, 50);
	state.close();
	state = new GatewayState(path);
	assert.equal(state.stats().lifecycleReconciliationTopics, 50, 'the sweep remains retryable after restart when earlier recovery used the request budget');
	state.close();
}));

test('reconciliation rotates across topics and stores its position across restart', () => withState((path) => {
	const entries = new Map([
		[topicKey('12345678901234567', '92345678901234567'), { threadId: '92345678901234567' }],
		[topicKey('12345678901234567', '32345678901234567'), { threadId: '32345678901234567' }],
		[topicKey('12345678901234567', '62345678901234567'), { threadId: '62345678901234567' }],
	]);
	let state = new GatewayState(path);
	assert.deepEqual(rotateTopicEntries(entries, null).map(([, topic]) => topic.threadId), ['32345678901234567', '62345678901234567', '92345678901234567']);
	state.setReconciliationPosition('62345678901234567', 10);
	assert.deepEqual(rotateTopicEntries(entries, state.getReconciliationPosition()).map(([, topic]) => topic.threadId), ['92345678901234567', '32345678901234567', '62345678901234567']);
	state.close();
	state = new GatewayState(path);
	assert.equal(state.getReconciliationPosition(), '62345678901234567');
	state.close();
}));

test('lifecycle reconciliation cursor is durable and removed only after a complete pass', () => withState((path) => {
	let state = new GatewayState(path);
	state.beginLifecycleReconciliation(ids.thread, 100);
	assert.equal(state.getLifecycleReconciliationCursor(ids.thread), null);
	state.advanceLifecycleReconciliation(ids.thread, message().id, false, 101);
	state.close();
	state = new GatewayState(path);
	assert.equal(state.getLifecycleReconciliationCursor(ids.thread), message().id);
	assert.equal(state.stats().lifecycleReconciliationTopics, 1);
	state.advanceLifecycleReconciliation(ids.thread, message().id, true, 102);
	assert.equal(state.stats().lifecycleReconciliationTopics, 0);
	state.close();
}));

test('bounded reconciliation passes retain only unvisited topics until the sweep is complete', () => withState((path) => {
	const ids = Array.from({ length: 51 }, (_, index) => String(32345678901234567n + BigInt(index)));
	let state = new GatewayState(path);
	state.queueReconciliationTopics(ids, 1);
	for (const threadId of ids.slice(0, 50)) assert.equal(state.completeReconciliationTopic(threadId), true);
	assert.equal(state.stats().reconciliationTopics, 1);
	state.close();
	state = new GatewayState(path);
	assert.deepEqual(state.pendingReconciliationTopics(), [ids[50]]);
	assert.equal(state.completeReconciliationTopic(ids[50]), true);
	assert.equal(state.stats().reconciliationTopics, 0);
	state.close();
}));

test('checkpoint and queued payload survive restart and duplicate dispatch does not duplicate the delivery', () => withState((path) => {
	const first = new GatewayState(path);
	const info = { shardId: 0, sequence: 12, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	assert.equal(first.enqueueMessage(eligibleMessage(message(), topics), info, 100), true);
	assert.equal(first.enqueueMessage(eligibleMessage(message(), topics), { ...info, sequence: 13 }, 101), false);
	first.close();
	const restarted = new GatewayState(path);
	assert.equal(restarted.getSession(0).sequence, 13);
	assert.equal(restarted.stats().pending, 1);
	const pending = restarted.nextDelivery(101);
	assert.equal(JSON.parse(pending.payload).messageId, message().id);
	assert.equal(restarted.stats().pendingBytes, Buffer.byteLength(pending.payload, 'utf8'));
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

test('Gateway resume waits for persisted deliveries to drain when the local queue is full', async () => {
	let capacity = 0, relayAttempts = 0, delayCalls = 0;
	const ready = await waitForQueueCapacity({
		state: { reconciliationPageLimit: () => capacity },
		async relay() { relayAttempts++; if (relayAttempts === 2) capacity = 1; },
		delay: async (ms) => { assert.equal(ms, 250); delayCalls++; },
	});
	assert.equal(ready, true);
	assert.equal(relayAttempts, 2, 'the persisted queue is relayed before Gateway connect can resume intake');
	assert.equal(delayCalls, 1);
	let stopped = true;
	assert.equal(await waitForQueueCapacity({ state: { reconciliationPageLimit: () => 0 }, relay: async () => {}, shouldStop: () => stopped, delay: async () => {} }), false);
});

test('fresh Identify after failed Resume reconciles only after the persisted cursor and repeats safely', () => withState((path) => {
	const state = new GatewayState(path);
	const old = '32345678901234566', first = eligibleMessage(message({ id: '42345678901234568', guild_id: undefined }), topics);
	state.setThreadBaseline(ids.thread, old, 100);
	state.writeSession({ shardId: 0, sequence: 42, sessionId: 'expired-session', resumeURL: 'wss://gateway.example', shardCount: 1 }, 100);
	state.clearSession(0); // simulated Invalid Session / Resume failure before a fresh Identify
	assert.equal(state.getSession(0), null);
	state.beginReconciliation(ids.thread, first.messageId, (BigInt(first.messageId) + 1n).toString(), 101);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [first], first.messageId, first.messageId, true, 101), { inserted: 1, complete: true, expired: false });
	assert.equal(state.getThreadCursor(ids.thread), first.messageId);
	assert.equal(state.stats().pending, 1);
	state.beginReconciliation(ids.thread, first.messageId, (BigInt(first.messageId) + 1n).toString(), 102);
	assert.equal(state.enqueueReconciledPage(ids.thread, [first], first.messageId, first.messageId, true, 102).inserted, 0);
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
	assert.equal(state.getThreadCursor(ids.thread), null, 'HTTP delivery acknowledgement cannot jump the REST recovery cursor');
	state.close();
}));

test('a failed older delivery blocks later messages in that thread but not independent topics', () => withState((path) => {
	const state = new GatewayState(path);
	const info = { shardId: 0, sequence: 1, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	const older = eligibleMessage(message({ id: '42345678901234567' }), topics);
	const later = eligibleMessage(message({ id: '42345678901234568' }), topics);
	const other = { ...eligibleMessage(message({ id: '42345678901234569' }), topics), threadId: '92345678901234567' };
	state.enqueueMessage(older, info, 100);
	state.enqueueMessage(later, { ...info, sequence: 2 }, 101);
	state.enqueueMessage(other, { ...info, sequence: 3 }, 102);
	state.retryDelivery(older.messageId, 1, 'temporary', 103);
	assert.equal(state.nextDelivery(2000).messageId, other.messageId);
	assert.equal(state.nextDelivery(5000).messageId, older.messageId);
	state.close();
}));

test('REST scan pages are persisted with the cursor atomically and resume after restart', () => withState((path) => {
	let state = new GatewayState(path);
	const boundary = '32345678901234566';
	const firstId = '42345678901234567', secondId = '42345678901234568';
	state.setThreadBaseline(ids.thread, boundary, 1);
	state.beginReconciliation(ids.thread, secondId, (BigInt(secondId) + 1n).toString(), 2);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [eligibleMessage(message({ id: firstId }), topics)], firstId, secondId, false, 3), { inserted: 1, complete: false, expired: false });
	assert.equal(state.getThreadCursor(ids.thread), boundary, 'partial scan cannot advance the safe cursor');
	state.close();
	state = new GatewayState(path);
	assert.equal(state.getReconciliation(ids.thread).beforeId, firstId);
	assert.equal(state.stats().reconciliations, 1, 'an unfinished recovery scan stays visible after restart');
	assert.throws(() => state.completeReconciliationTopic(ids.thread), /unfinished REST scan/);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [eligibleMessage(message({ id: secondId }), topics)], boundary, secondId, true, 4), { inserted: 1, complete: true, expired: false });
	assert.equal(state.getThreadCursor(ids.thread), secondId);
	assert.equal(state.stats().reconciliations, 0, 'only a committed complete scan clears recovery-needed state');
	assert.equal(state.stats().pending, 2);
	state.close();
}));

test('reconciliation pages fit the remaining queue and resume after it drains', () => withState((path) => {
	const state = new GatewayState(path, { maxPendingEvents: 10, maxPendingBytes: 1024 * 1024 });
	const firstId = 50000000000000001n, highWaterId = (firstId + 10n).toString(), baseline = (firstId - 1n).toString();
	const events = Array.from({ length: 11 }, (_, index) => eligibleMessage(message({ id: (firstId + BigInt(index)).toString() }), topics));
	state.setThreadBaseline(ids.thread, baseline, 1);
	state.beginReconciliation(ids.thread, highWaterId, (BigInt(highWaterId) + 1n).toString(), 2);
	const firstPageLimit = state.reconciliationPageLimit();
	assert.equal(firstPageLimit, 10);
	assert.equal(state.reconciliationPageLimit(2), 5, 'a recovery page reserves space for both creation and lifecycle envelopes');
	const firstPage = events.slice(1);
	const oldestFirstPageId = firstPage[0].messageId;
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, firstPage, oldestFirstPageId, highWaterId, false, 3), { inserted: 10, complete: false, expired: false });
	assert.equal(state.getReconciliation(ids.thread).beforeId, oldestFirstPageId);
	assert.equal(state.reconciliationPageLimit(), 0, 'a full queue does not request a page it cannot persist');
	let due;
	while ((due = state.nextDelivery(3))) state.ackDelivery(due.messageId, 4);
	assert.equal(state.reconciliationPageLimit(), 10);
	assert.equal(state.reconciliationPageLimit(2), 5);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [events[0]], baseline, highWaterId, true, 5), { inserted: 1, complete: true, expired: false });
	assert.equal(state.getThreadCursor(ids.thread), highWaterId);
	assert.equal(state.getReconciliation(ids.thread), null);
	assert.equal(state.nextDelivery(5).messageId, firstId.toString());
	const byteLimited = new GatewayState(`${path}.bytes`, { maxPendingEvents: 100, maxPendingBytes: 32_767 });
	assert.equal(byteLimited.reconciliationPageLimit(), 1, 'the byte budget bounds REST page size too');
	assert.equal(byteLimited.reconciliationPageLimit(2), 0, 'recovery cannot fetch a page whose two-envelope maximum would exceed its byte budget');
	byteLimited.close();
	const paired = new GatewayState(`${path}.paired`, { maxPendingEvents: 10, maxPendingBytes: 1024 * 1024 });
	const firstPairId = 70000000000000000n, lastPairId = firstPairId + 4n;
	const pairMessages = Array.from({ length: 5 }, (_, index) => message({ id: (firstPairId + BigInt(index)).toString(), edited_timestamp: '2026-12-10T12:05:00.000Z' }));
	const pairEnvelopes = pairMessages.flatMap((entry) => [eligibleMessage(entry, topics), eligibleLifecycleEvent(entry, 'message_update', topics, 0)]);
	paired.setThreadBaseline(ids.thread, (firstPairId - 1n).toString(), 1);
	paired.beginReconciliation(ids.thread, lastPairId.toString(), (lastPairId + 1n).toString(), 2);
	assert.equal(paired.reconciliationPageLimit(2), 5);
	assert.equal(paired.enqueueReconciledPage(ids.thread, pairEnvelopes, lastPairId.toString(), lastPairId.toString(), true, 3).inserted, 10);
	assert.equal(paired.stats().pending, 10);
	paired.close();
	state.close();
}));

test('an expired pending payload retreats the safe cursor and forces reconciliation instead of loss', () => withState((path) => {
	const state = new GatewayState(path, { retentionHours: 1 });
	const high = '42345678901234567';
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.beginReconciliation(ids.thread, high, (BigInt(high) + 1n).toString(), 2);
	state.enqueueReconciledPage(ids.thread, [eligibleMessage(message({ id: high }), topics)], high, high, true, 3);
	assert.equal(state.expireOldPayloads(3 + 2 * 60 * 60 * 1000), 1);
	assert.equal(state.getThreadCursor(ids.thread), (BigInt(high) - 1n).toString());
	assert.equal(state.stats().expired, 1);
	state.close();
}));

test('queue retention expiry clears the resume checkpoint and exits for supervisor recovery', async () => {
	let clearedShard = null, shutdownCalls = 0;
	const metrics = { connectionState: 'ready' }, runtime = { exitCode: 0 };
	await shutdownForRetentionExpiry({
		state: { clearSession(shardId) { clearedShard = shardId; } },
		metrics,
		async shutdown() { shutdownCalls++; },
		runtime,
	});
	assert.equal(clearedShard, 0);
	assert.equal(shutdownCalls, 1);
	assert.equal(metrics.connectionState, 'reconciliation_required');
	assert.equal(runtime.exitCode, 1);
});

test('recovered expired payloads renew retention without changing event ordering', () => withState((path) => {
	const state = new GatewayState(path, { retentionHours: 1 });
	const high = '42345678901234567', firstSeenAt = 3, recoveredAt = firstSeenAt + 2 * 60 * 60 * 1000 + 1;
	const event = eligibleMessage(message({ id: high }), topics);
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.beginReconciliation(ids.thread, high, (BigInt(high) + 1n).toString(), 2);
	state.enqueueReconciledPage(ids.thread, [event], high, high, true, firstSeenAt);
	assert.equal(state.expireOldPayloads(recoveredAt - 1), 1);
	state.beginReconciliation(ids.thread, high, (BigInt(high) + 1n).toString(), recoveredAt);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [event], high, high, true, recoveredAt), { inserted: 1, complete: true, expired: false });
	assert.equal(state.expireOldPayloads(recoveredAt + 60 * 60 * 1000 - 1), 0, 'the recovered payload receives a fresh retention window');
	const recovered = state.nextDelivery(recoveredAt);
	assert.equal(recovered.payload, JSON.stringify(event));
	assert.equal(recovered.createdAt, firstSeenAt, 'event ordering still uses its original creation time');
	state.close();
}));

test('a newer recovered message revision retires only older expired lifecycle revisions', () => withState((path) => {
	const state = new GatewayState(path, { retentionHours: 1 }), id = message().id, firstSeenAt = 3, recoveredAt = firstSeenAt + 2 * 60 * 60 * 1000 + 1;
	const older = eligibleLifecycleEvent({ ...message({ id }), edited_timestamp: '2026-12-10T12:05:00.000Z' }, 'message_update', topics, 51);
	const newer = eligibleLifecycleEvent({ ...message({ id }), edited_timestamp: '2026-12-10T12:06:00.000Z', content: 'The latest recovered revision' }, 'message_update', topics, 0);
	const session = { shardId: 0, sequence: 51, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 };
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.enqueueMessage(older, session, firstSeenAt);
	assert.equal(state.expireOldPayloads(recoveredAt - 1), 1);
	assert.equal(state.stats().expired, 1);
	state.beginReconciliation(ids.thread, id, (BigInt(id) + 1n).toString(), recoveredAt);
	assert.deepEqual(state.enqueueReconciledPage(ids.thread, [newer], id, id, true, recoveredAt), { inserted: 1, complete: true, expired: false });
	assert.equal(state.stats().expired, 0);
	assert.equal(state.stats().pending, 1);
	assert.equal(state.getThreadCursor(ids.thread), id);
	assert.equal(JSON.parse(state.nextDelivery(recoveredAt).payload).eventId, newer.eventId);
	state.close();
}));

test('revoking an allowlisted topic drops only its undelivered payloads and resets recovery state', () => withState((path) => {
	const state = new GatewayState(path, { retentionHours: 1 });
	const event = eligibleMessage(message(), topics);
	state.setThreadBaseline(ids.thread, '32345678901234566', 1);
	state.beginReconciliation(ids.thread, event.messageId, (BigInt(event.messageId) + 1n).toString(), 1);
	state.queueReconciliationTopics([ids.thread], 1);
	state.enqueueMessage(event, { shardId: 0, sequence: 1, sessionId: 'session-a', resumeURL: 'wss://gateway.example', shardCount: 1 }, 2);
	assert.equal(state.expireOldPayloads(60 * 60 * 1000 + 3), 1);
	assert.equal(state.stats().expired, 1);
	assert.equal(state.deauthorizeThread(ids.thread), 1);
	assert.equal(state.getThreadCursor(ids.thread), null);
	assert.equal(state.getReconciliation(ids.thread), null);
	assert.equal(state.stats().reconciliationTopics, 0);
	assert.equal(state.stats().pending, 0);
	assert.equal(state.stats().expired, 0, 'an expired delivery from a revoked topic cannot keep Gateway health degraded');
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
	let architectureRequest;
	const architectureClient = new WorkerClient({ baseUrl: 'http://127.0.0.1:8787', secret, fetcher: async (url, request) => {
		architectureRequest = { url: url.toString(), request };
		return Response.json({ id: 'decision-test', visibility: 'public' }, { status: 201 });
	} });
	assert.deepEqual(await architectureClient.architectureAction({ interactionId: ids.thread, operation: 'create' }), { httpStatus: 201, body: { id: 'decision-test', visibility: 'public' } });
	assert.equal(architectureRequest.url, 'http://127.0.0.1:8787/api/internal/discord/architecture/actions');
	assert.equal(architectureRequest.request.method, 'POST');
	assert.deepEqual(JSON.parse(architectureRequest.request.body), { interactionId: ids.thread, operation: 'create' });
	let pageRequest;
	const pagedClient = new WorkerClient({ baseUrl: 'http://127.0.0.1:8787', secret, fetcher: async (_url, request) => {
		pageRequest = request;
		return Response.json({ status: 'ok', topics: [], revokedThreadIds: [ids.thread], nextCursor: ids.thread });
	} });
	const page = await pagedClient.listTopicPage(null);
	assert.deepEqual(JSON.parse(pageRequest.body), { cursor: null });
	assert.deepEqual(page.revokedThreadIds, [ids.thread]);
	assert.equal(page.nextCursor, ids.thread);
});
