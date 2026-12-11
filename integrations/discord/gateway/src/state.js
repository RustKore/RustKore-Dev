import { DatabaseSync } from 'node:sqlite';

const MAX_SNOWFLAKE = /^\d{17,20}$/;
const MAX_RECOVERY_ENVELOPE_BYTES = 16_384;

export class GatewayState {
	constructor(path, limits = {}) {
		this.db = new DatabaseSync(path);
		this.maxPendingEvents = limits.maxPendingEvents ?? 1000;
		this.maxPendingBytes = limits.maxPendingBytes ?? 8 * 1024 * 1024;
		this.retentionHours = limits.retentionHours ?? 168;
		this.db.exec(`
			PRAGMA journal_mode=WAL;
			PRAGMA synchronous=FULL;
			PRAGMA busy_timeout=5000;
			CREATE TABLE IF NOT EXISTS gateway_session (
				shard_id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, sequence INTEGER NOT NULL CHECK(sequence >= 0),
				resume_url TEXT NOT NULL, shard_count INTEGER NOT NULL CHECK(shard_count > 0), updated_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_thread_cursor (
				thread_id TEXT PRIMARY KEY CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				message_id TEXT NOT NULL CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
				updated_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_thread_reconcile (
				thread_id TEXT PRIMARY KEY CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				high_water_id TEXT NOT NULL CHECK(length(high_water_id) BETWEEN 17 AND 20 AND high_water_id NOT GLOB '*[^0-9]*'),
				before_id TEXT NOT NULL CHECK(length(before_id) BETWEEN 17 AND 20 AND before_id NOT GLOB '*[^0-9]*'),
				updated_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_reconcile_position (
				id INTEGER PRIMARY KEY CHECK(id=1), thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				updated_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_reconcile_pending (
				thread_id TEXT PRIMARY KEY CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				created_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_lifecycle_reconcile (
				thread_id TEXT PRIMARY KEY CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				cursor_message_id TEXT CHECK(cursor_message_id IS NULL OR (length(cursor_message_id) BETWEEN 17 AND 20 AND cursor_message_id NOT GLOB '*[^0-9]*')),
				updated_at INTEGER NOT NULL
			);
		`);
		this.#upgradeDeliveryTable();
	}

	#upgradeDeliveryTable() {
		const definition = this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='gateway_delivery'").get()?.sql ?? '';
		const columns = this.db.prepare('PRAGMA table_info(gateway_delivery)').all().map((column) => column.name);
		if (definition.includes("'delivered'") && columns.includes('payload_bytes') && columns.includes('payload_retention_at') && columns.includes('delivery_key')) return;
		this.db.exec('BEGIN IMMEDIATE');
		try {
			if (definition) this.db.exec('ALTER TABLE gateway_delivery RENAME TO gateway_delivery_legacy; DROP INDEX IF EXISTS gateway_delivery_due;');
			this.db.exec(`
			CREATE TABLE gateway_delivery (
				delivery_key TEXT PRIMARY KEY CHECK(length(delivery_key) BETWEEN 1 AND 120),
				message_id TEXT NOT NULL CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
				thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'), payload_retention_at INTEGER NOT NULL,
				payload_json TEXT, payload_bytes INTEGER NOT NULL DEFAULT 0 CHECK(payload_bytes >= 0), gateway_sequence INTEGER NOT NULL CHECK(gateway_sequence >= 0),
				status TEXT NOT NULL CHECK(status IN ('pending','expired','delivered')) DEFAULT 'pending',
				attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0), next_attempt_at INTEGER NOT NULL,
				last_error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
			);
			`);
			if (definition) this.db.exec(`INSERT INTO gateway_delivery(delivery_key,message_id,thread_id,payload_retention_at,payload_json,payload_bytes,gateway_sequence,status,attempts,next_attempt_at,last_error,created_at,updated_at)
				SELECT message_id,message_id,thread_id,created_at,payload_json,COALESCE(length(CAST(payload_json AS BLOB)),0),gateway_sequence,status,attempts,next_attempt_at,last_error,created_at,updated_at FROM gateway_delivery_legacy;
				DROP TABLE gateway_delivery_legacy;`);
			this.db.exec('CREATE INDEX gateway_delivery_due ON gateway_delivery(status,next_attempt_at,created_at,delivery_key); CREATE INDEX gateway_delivery_message ON gateway_delivery(message_id,status); COMMIT');
		} catch (error) {
			this.db.exec('ROLLBACK');
			throw error;
		}
	}

	getSession(shardId) {
		return this.db.prepare('SELECT session_id AS sessionId,sequence,resume_url AS resumeURL,shard_count AS shardCount,shard_id AS shardId FROM gateway_session WHERE shard_id=?').get(shardId) ?? null;
	}

	writeSession(info, now = Date.now()) {
		this.#validateSession(info);
		this.#writeSession(info, now);
	}

	clearSession(shardId) { this.db.prepare('DELETE FROM gateway_session WHERE shard_id=?').run(shardId); }

	getThreadCursor(threadId) {
		this.#validateId(threadId);
		return this.db.prepare('SELECT message_id AS messageId FROM gateway_thread_cursor WHERE thread_id=?').get(threadId)?.messageId ?? null;
	}

	setThreadBaseline(threadId, messageId, now = Date.now()) {
		this.#validateId(threadId); this.#validateId(messageId);
		this.db.prepare('INSERT INTO gateway_thread_cursor(thread_id,message_id,updated_at) VALUES(?,?,?) ON CONFLICT(thread_id) DO NOTHING').run(threadId, messageId, now);
		return this.getThreadCursor(threadId);
	}

	deauthorizeThread(threadId) {
		this.#validateId(threadId);
		return this.#transaction(() => {
			const removed = this.db.prepare("DELETE FROM gateway_delivery WHERE thread_id=? AND status IN ('pending','expired')").run(threadId).changes;
			this.db.prepare('DELETE FROM gateway_thread_reconcile WHERE thread_id=?').run(threadId);
			this.db.prepare('DELETE FROM gateway_thread_cursor WHERE thread_id=?').run(threadId);
			this.db.prepare('DELETE FROM gateway_reconcile_pending WHERE thread_id=?').run(threadId);
			this.db.prepare('DELETE FROM gateway_lifecycle_reconcile WHERE thread_id=?').run(threadId);
			return removed;
		});
	}

	queueReconciliationTopics(threadIds, now = Date.now()) {
		for (const threadId of threadIds) this.#validateId(threadId);
		return this.#transaction(() => {
			for (const threadId of threadIds) this.db.prepare('INSERT OR IGNORE INTO gateway_reconcile_pending(thread_id,created_at) VALUES(?,?)').run(threadId, now);
		});
	}

	requeueReconciliationTopic(threadId, now = Date.now()) {
		this.#validateId(threadId);
		this.db.prepare('INSERT INTO gateway_reconcile_pending(thread_id,created_at) VALUES(?,?) ON CONFLICT(thread_id) DO UPDATE SET created_at=excluded.created_at').run(threadId, now);
	}

	pendingReconciliationTopics() { return this.db.prepare('SELECT thread_id AS threadId FROM gateway_reconcile_pending ORDER BY CAST(thread_id AS INTEGER)').all().map((row) => row.threadId); }

	beginLifecycleReconciliation(threadId, now = Date.now()) {
		this.#validateId(threadId);
		this.db.prepare('INSERT OR IGNORE INTO gateway_lifecycle_reconcile(thread_id,cursor_message_id,updated_at) VALUES(?,NULL,?)').run(threadId,now);
	}

	queueLifecycleReconciliationTopics(threadIds, now = Date.now()) {
		for (const threadId of threadIds) this.#validateId(threadId);
		return this.#transaction(() => {
			for (const threadId of threadIds) this.db.prepare('INSERT OR IGNORE INTO gateway_lifecycle_reconcile(thread_id,cursor_message_id,updated_at) VALUES(?,NULL,?)').run(threadId,now);
		});
	}

	getLifecycleReconciliationCursor(threadId) {
		this.#validateId(threadId);
		return this.db.prepare('SELECT cursor_message_id AS cursor FROM gateway_lifecycle_reconcile WHERE thread_id=?').get(threadId)?.cursor ?? null;
	}

	advanceLifecycleReconciliation(threadId, cursor, complete = false, now = Date.now()) {
		this.#validateId(threadId); if (cursor !== null) this.#validateId(cursor);
		if (complete) return this.db.prepare('DELETE FROM gateway_lifecycle_reconcile WHERE thread_id=?').run(threadId).changes === 1;
		return this.db.prepare('UPDATE gateway_lifecycle_reconcile SET cursor_message_id=?,updated_at=? WHERE thread_id=?').run(cursor,now,threadId).changes === 1;
	}

	lifecycleReconciliationTopics() { return this.db.prepare('SELECT thread_id AS threadId FROM gateway_lifecycle_reconcile ORDER BY CAST(thread_id AS INTEGER)').all().map((row) => row.threadId); }

	completeReconciliationTopic(threadId) {
		this.#validateId(threadId);
		if (this.getReconciliation(threadId)) throw new Error('Cannot complete a topic with an unfinished REST scan');
		return this.db.prepare('DELETE FROM gateway_reconcile_pending WHERE thread_id=?').run(threadId).changes === 1;
	}

	getReconciliation(threadId) {
		this.#validateId(threadId);
		return this.db.prepare('SELECT thread_id AS threadId,high_water_id AS highWaterId,before_id AS beforeId FROM gateway_thread_reconcile WHERE thread_id=?').get(threadId) ?? null;
	}

	getReconciliationPosition() { return this.db.prepare('SELECT thread_id AS threadId FROM gateway_reconcile_position WHERE id=1').get()?.threadId ?? null; }

	setReconciliationPosition(threadId, now = Date.now()) {
		this.#validateId(threadId);
		this.db.prepare('INSERT INTO gateway_reconcile_position(id,thread_id,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET thread_id=excluded.thread_id,updated_at=excluded.updated_at').run(threadId, now);
	}

	beginReconciliation(threadId, highWaterId, beforeId, now = Date.now()) {
		this.#validateId(threadId); this.#validateId(highWaterId); this.#validateId(beforeId);
		this.db.prepare('INSERT INTO gateway_thread_reconcile(thread_id,high_water_id,before_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(thread_id) DO NOTHING')
			.run(threadId, highWaterId, beforeId, now);
		return this.getReconciliation(threadId);
	}

	commitIgnoredMessage(threadId, messageId, sessionInfo, now = Date.now()) {
		this.#validateId(threadId); this.#validateId(messageId); this.#validateSession(sessionInfo);
		return this.#transaction(() => this.#writeSession(sessionInfo, now));
	}

	enqueueMessage(envelope, sessionInfo, now = Date.now()) {
		this.#validateEvent(envelope, sessionInfo);
		const payload = JSON.stringify(envelope);
		const deliveryKey = envelope.eventId ?? envelope.messageId;
		if (typeof deliveryKey !== 'string' || deliveryKey.length < 1 || deliveryKey.length > 120) throw new TypeError('Invalid Gateway delivery key');
		return this.#transaction(() => {
			const existing = this.db.prepare('SELECT status FROM gateway_delivery WHERE delivery_key=?').get(deliveryKey);
			if (existing && existing.status !== 'expired') { this.#writeSession(sessionInfo, now); return false; }
			const size = this.#pendingSize();
			const bytes = Buffer.byteLength(payload, 'utf8');
			if ((!existing && size.count >= this.maxPendingEvents) || size.bytes + bytes > this.maxPendingBytes)
				throw new Error('Gateway durable delivery queue is full; intake is paused');
			if (existing) {
				this.db.prepare(`UPDATE gateway_delivery SET message_id=?,thread_id=?,payload_json=?,payload_bytes=?,gateway_sequence=?,status='pending',attempts=0,next_attempt_at=?,last_error=NULL,created_at=?,payload_retention_at=?,updated_at=? WHERE delivery_key=? AND status='expired'`)
					.run(envelope.messageId,envelope.threadId,payload, bytes, sessionInfo.sequence, now, now, now, now, deliveryKey);
			} else {
				this.db.prepare(`INSERT INTO gateway_delivery(delivery_key,message_id,thread_id,payload_retention_at,payload_json,payload_bytes,gateway_sequence,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'pending',0,?,?,?)`)
					.run(deliveryKey,envelope.messageId, envelope.threadId, now, payload, bytes, sessionInfo.sequence, now, now, now);
			}
			this.#writeSession(sessionInfo, now);
			return true;
		});
	}

	#validateSession(info) {
		if (!info || !Number.isInteger(info.shardId) || !Number.isSafeInteger(info.sequence) || info.sequence < 0 || !info.sessionId || !info.resumeURL || !Number.isInteger(info.shardCount) || info.shardCount < 1)
			throw new TypeError('Invalid Gateway session checkpoint');
	}

	#validateId(id) { if (typeof id !== 'string' || !MAX_SNOWFLAKE.test(id)) throw new TypeError('Invalid Discord snowflake'); }

	#validateEvent(envelope, sessionInfo) {
		this.#validateSession(sessionInfo); this.#validateId(envelope.threadId); this.#validateId(envelope.messageId);
		if (envelope.replyToMessageId) this.#validateId(envelope.replyToMessageId);
		if (sessionInfo.sequence < 0) throw new TypeError('Invalid Gateway sequence');
	}

	#writeSession(info, now) {
		this.db.prepare(`INSERT INTO gateway_session(shard_id,session_id,sequence,resume_url,shard_count,updated_at) VALUES(?,?,?,?,?,?)
			ON CONFLICT(shard_id) DO UPDATE SET session_id=excluded.session_id,sequence=excluded.sequence,resume_url=excluded.resume_url,shard_count=excluded.shard_count,updated_at=excluded.updated_at`)
			.run(info.shardId, info.sessionId, info.sequence, info.resumeURL, info.shardCount, now);
	}

	#transaction(operation) {
		this.db.exec('BEGIN IMMEDIATE');
		try { const result = operation(); this.db.exec('COMMIT'); return result; }
		catch (error) { this.db.exec('ROLLBACK'); throw error; }
	}

	#pendingSize() {
		return this.db.prepare("SELECT COUNT(*) AS count,COALESCE(SUM(payload_bytes),0) AS bytes FROM gateway_delivery WHERE status='pending'").get();
	}

	reconciliationPageLimit(maxEnvelopesPerMessage = 1) {
		if (!Number.isSafeInteger(maxEnvelopesPerMessage) || maxEnvelopesPerMessage < 1 || maxEnvelopesPerMessage > 2) throw new TypeError('Invalid recovery envelope multiplier');
		const pending = this.#pendingSize();
		const availableEvents = Math.max(0, this.maxPendingEvents - pending.count);
		const availableBytes = Math.max(0, this.maxPendingBytes - pending.bytes);
		return Math.min(Math.floor(availableEvents / maxEnvelopesPerMessage), Math.floor(availableBytes / (MAX_RECOVERY_ENVELOPE_BYTES * maxEnvelopesPerMessage)));
	}

	nextDelivery(now = Date.now()) {
		return this.db.prepare(`SELECT current.delivery_key AS deliveryKey,current.message_id AS messageId,current.thread_id AS threadId,current.payload_json AS payload,current.attempts,current.created_at AS createdAt
			FROM gateway_delivery current WHERE current.status='pending' AND current.next_attempt_at<=?
			AND NOT EXISTS(SELECT 1 FROM gateway_delivery older WHERE older.thread_id=current.thread_id AND older.status='pending'
				AND (older.gateway_sequence<current.gateway_sequence OR (older.gateway_sequence=current.gateway_sequence AND older.created_at<current.created_at))
				AND NOT (older.gateway_sequence=0 AND current.gateway_sequence>0)
				AND NOT (json_extract(current.payload_json,'$.kind')='message_create' AND older.message_id=current.message_id AND json_extract(older.payload_json,'$.kind')='message_update'))
			AND NOT (json_extract(current.payload_json,'$.kind') IN ('message_update','message_delete') AND EXISTS(
				SELECT 1 FROM gateway_delivery creation WHERE creation.message_id=current.message_id AND creation.thread_id=current.thread_id
				AND creation.status='pending' AND json_extract(creation.payload_json,'$.kind')='message_create'))
			ORDER BY current.created_at,current.delivery_key LIMIT 1`).get(now) ?? null;
	}

	ackDelivery(deliveryKey, now = Date.now()) {
		if (typeof deliveryKey !== 'string' || deliveryKey.length < 1 || deliveryKey.length > 120) throw new TypeError('Invalid Gateway delivery key');
		return this.#transaction(() => this.db.prepare(`UPDATE gateway_delivery SET payload_json=NULL,payload_bytes=0,status='delivered',last_error=NULL,updated_at=? WHERE delivery_key=? AND status='pending'`).run(now, deliveryKey).changes === 1);
	}

	retryDelivery(deliveryKey, attempts, error, now = Date.now()) {
		const delay = Math.min(60_000, 1000 * 2 ** Math.min(attempts, 6));
		this.db.prepare(`UPDATE gateway_delivery SET attempts=attempts+1,next_attempt_at=?,last_error=?,updated_at=? WHERE delivery_key=? AND status='pending'`)
			.run(now + delay, String(error).slice(0, 120), now, deliveryKey);
	}

	/** Persist an entire REST page and its pagination checkpoint atomically. */
	enqueueReconciledPage(threadId, envelopes, nextBeforeId, highWaterId, complete, now = Date.now()) {
		this.#validateId(threadId); this.#validateId(nextBeforeId); this.#validateId(highWaterId);
		const payloads = envelopes.map((envelope) => {
			this.#validateId(envelope.threadId); this.#validateId(envelope.messageId);
			if (envelope.replyToMessageId) this.#validateId(envelope.replyToMessageId);
			if (envelope.threadId !== threadId) throw new TypeError('REST recovery page crosses thread boundaries');
			const payload = JSON.stringify(envelope);
			if (Buffer.byteLength(payload, 'utf8') > 16_384) throw new RangeError('Gateway recovery envelope exceeds the local size limit');
			return { envelope, payload, bytes: Buffer.byteLength(payload, 'utf8'), deliveryKey: envelope.eventId ?? envelope.messageId };
		});
		return this.#transaction(() => {
			const scan = this.db.prepare('SELECT high_water_id AS highWaterId FROM gateway_thread_reconcile WHERE thread_id=?').get(threadId);
			if (!scan || scan.highWaterId !== highWaterId) throw new Error('REST reconciliation checkpoint changed');
			const size = this.#pendingSize();
			let addedBytes = 0, addedCount = 0;
			for (const { envelope, bytes, deliveryKey } of payloads) {
				const row = this.db.prepare('SELECT status FROM gateway_delivery WHERE delivery_key=?').get(deliveryKey);
				if (!row || row.status === 'expired') { addedBytes += bytes; addedCount++; }
			}
			if (size.count + addedCount > this.maxPendingEvents || size.bytes + addedBytes > this.maxPendingBytes)
				throw new Error('Gateway durable delivery queue is full; intake is paused');
			for (const { envelope, payload, deliveryKey } of payloads) {
				const row = this.db.prepare('SELECT status FROM gateway_delivery WHERE delivery_key=?').get(deliveryKey);
				if (row?.status === 'pending' || row?.status === 'delivered') continue;
				if (row?.status === 'expired') {
					this.db.prepare(`UPDATE gateway_delivery SET message_id=?,thread_id=?,payload_json=?,payload_bytes=?,payload_retention_at=?,status='pending',attempts=0,next_attempt_at=?,last_error=NULL,updated_at=? WHERE delivery_key=? AND status='expired'`)
						.run(envelope.messageId,threadId, payload, Buffer.byteLength(payload, 'utf8'), now, now, now, deliveryKey);
				} else {
					this.db.prepare(`INSERT INTO gateway_delivery(delivery_key,message_id,thread_id,payload_retention_at,payload_json,payload_bytes,gateway_sequence,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,?,?,?,0,'pending',0,?,?,?)`)
						.run(deliveryKey,envelope.messageId, threadId, now, payload, Buffer.byteLength(payload, 'utf8'), now, now, now);
				}
			}
			for (const { envelope, deliveryKey } of payloads) {
				if (!['message_update', 'message_delete'].includes(envelope.kind)) continue;
				this.db.prepare(`DELETE FROM gateway_delivery WHERE thread_id=? AND message_id=? AND status='expired'
					AND (delivery_key LIKE 'message_update:%' OR delivery_key LIKE 'message_delete:%') AND delivery_key<>?`)
					.run(threadId, envelope.messageId, deliveryKey);
			}
			if (complete) {
				const earliestExpired = this.db.prepare(`SELECT message_id AS messageId FROM gateway_delivery WHERE thread_id=? AND status='expired' AND CAST(message_id AS INTEGER)<=CAST(? AS INTEGER) ORDER BY CAST(message_id AS INTEGER) LIMIT 1`).get(threadId, highWaterId);
				if (earliestExpired) {
					this.#retreatCursor(threadId, previousSnowflake(earliestExpired.messageId), now);
					this.db.prepare('DELETE FROM gateway_thread_reconcile WHERE thread_id=?').run(threadId);
					return { inserted: addedCount, complete: false, expired: true };
				}
				this.db.prepare(`UPDATE gateway_thread_cursor SET message_id=CASE WHEN CAST(message_id AS INTEGER)<CAST(? AS INTEGER) THEN ? ELSE message_id END,updated_at=? WHERE thread_id=?`)
					.run(highWaterId, highWaterId, now, threadId);
				this.db.prepare('DELETE FROM gateway_thread_reconcile WHERE thread_id=?').run(threadId);
				this.db.prepare(`DELETE FROM gateway_delivery WHERE thread_id=? AND status='delivered' AND CAST(message_id AS INTEGER)<=CAST(? AS INTEGER)`).run(threadId, highWaterId);
			} else {
				this.db.prepare('UPDATE gateway_thread_reconcile SET before_id=?,updated_at=? WHERE thread_id=?').run(nextBeforeId, now, threadId);
			}
			return { inserted: addedCount, complete, expired: false };
		});
	}

	#retreatCursor(threadId, candidate, now) {
		const cursor = this.db.prepare('SELECT message_id AS messageId FROM gateway_thread_cursor WHERE thread_id=?').get(threadId)?.messageId;
		if (cursor && BigInt(candidate) < BigInt(cursor)) this.db.prepare('UPDATE gateway_thread_cursor SET message_id=?,updated_at=? WHERE thread_id=?').run(candidate, now, threadId);
	}

	expireOldPayloads(now = Date.now()) {
		const cutoff = now - this.retentionHours * 60 * 60 * 1000;
		return this.#transaction(() => {
			const expired = this.db.prepare(`SELECT thread_id AS threadId,message_id AS messageId FROM gateway_delivery WHERE status='pending' AND payload_retention_at<? ORDER BY thread_id,CAST(message_id AS INTEGER)`).all(cutoff);
			this.db.prepare(`UPDATE gateway_delivery SET payload_json=NULL,payload_bytes=0,status='expired',last_error='retention_expired',updated_at=? WHERE status='pending' AND payload_retention_at<?`).run(now, cutoff);
			for (const row of expired) {
				this.#retreatCursor(row.threadId, previousSnowflake(row.messageId), now);
				this.db.prepare('DELETE FROM gateway_thread_reconcile WHERE thread_id=?').run(row.threadId);
			}
			return expired.length;
		});
	}

	stats(now = Date.now()) {
		const counts = this.db.prepare(`SELECT SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
			COALESCE(SUM(CASE WHEN status='pending' THEN length(payload_json) ELSE 0 END),0) AS pendingBytes,
			SUM(CASE WHEN status='expired' THEN 1 ELSE 0 END) AS expired,MAX(updated_at) AS lastDeliveryAt FROM gateway_delivery`).get();
		const session = this.db.prepare('SELECT sequence,updated_at AS sessionUpdatedAt FROM gateway_session WHERE shard_id=0').get() ?? null;
		const reconciliations = this.db.prepare('SELECT COUNT(*) AS active FROM gateway_thread_reconcile').get().active;
		const reconciliationTopics = this.db.prepare('SELECT COUNT(*) AS pending FROM gateway_reconcile_pending').get().pending;
		const lifecycleReconciliationTopics = this.db.prepare('SELECT COUNT(*) AS pending FROM gateway_lifecycle_reconcile').get().pending;
		return { pending: counts.pending ?? 0, pendingBytes: counts.pendingBytes, expired: counts.expired ?? 0, lastDeliveryAt: counts.lastDeliveryAt ?? null, session, reconciliations, reconciliationTopics, lifecycleReconciliationTopics, now };
	}

	close() { this.db.close(); }
}

function previousSnowflake(value) { return (BigInt(value) > 0n ? BigInt(value) - 1n : 0n).toString(); }
