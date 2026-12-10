import { DatabaseSync } from 'node:sqlite';

const MAX_SNOWFLAKE = /^\d{17,20}$/;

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
				shard_id INTEGER PRIMARY KEY,
				session_id TEXT NOT NULL,
				sequence INTEGER NOT NULL CHECK(sequence >= 0),
				resume_url TEXT NOT NULL,
				shard_count INTEGER NOT NULL CHECK(shard_count > 0),
				updated_at INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS gateway_delivery (
				message_id TEXT PRIMARY KEY CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
				thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				payload_json TEXT,
				gateway_sequence INTEGER NOT NULL CHECK(gateway_sequence >= 0),
				status TEXT NOT NULL CHECK(status IN ('pending','expired')) DEFAULT 'pending',
				attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
				next_attempt_at INTEGER NOT NULL,
				last_error TEXT,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);
			CREATE INDEX IF NOT EXISTS gateway_delivery_due ON gateway_delivery(status,next_attempt_at,created_at,message_id);
			CREATE TABLE IF NOT EXISTS gateway_thread_cursor (
				thread_id TEXT PRIMARY KEY CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
				message_id TEXT NOT NULL CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
				updated_at INTEGER NOT NULL
			);
		`);
	}

	getSession(shardId) {
		return this.db.prepare(`SELECT session_id AS sessionId,sequence,resume_url AS resumeURL,shard_count AS shardCount,shard_id AS shardId FROM gateway_session WHERE shard_id=?`).get(shardId) ?? null;
	}

	writeSession(info, now = Date.now()) {
		if (!info || !Number.isInteger(info.shardId) || !Number.isSafeInteger(info.sequence) || info.sequence < 0 || !info.sessionId || !info.resumeURL || !Number.isInteger(info.shardCount) || info.shardCount < 1)
			throw new TypeError('Invalid Gateway session checkpoint');
		this.db.prepare(`INSERT INTO gateway_session(shard_id,session_id,sequence,resume_url,shard_count,updated_at) VALUES(?,?,?,?,?,?)
			ON CONFLICT(shard_id) DO UPDATE SET session_id=excluded.session_id,sequence=excluded.sequence,resume_url=excluded.resume_url,shard_count=excluded.shard_count,updated_at=excluded.updated_at`)
			.run(info.shardId, info.sessionId, info.sequence, info.resumeURL, info.shardCount, now);
	}

	clearSession(shardId) {
		this.db.prepare('DELETE FROM gateway_session WHERE shard_id=?').run(shardId);
	}

	getThreadCursor(threadId) {
		if (!MAX_SNOWFLAKE.test(threadId)) throw new TypeError('Invalid Discord thread ID');
		return this.db.prepare('SELECT message_id AS messageId FROM gateway_thread_cursor WHERE thread_id=?').get(threadId)?.messageId ?? null;
	}

	setThreadBaseline(threadId, messageId, now = Date.now()) {
		if (!MAX_SNOWFLAKE.test(threadId) || !MAX_SNOWFLAKE.test(messageId)) throw new TypeError('Invalid Discord cursor');
		this.db.prepare(`INSERT INTO gateway_thread_cursor(thread_id,message_id,updated_at) VALUES(?,?,?) ON CONFLICT(thread_id) DO NOTHING`).run(threadId, messageId, now);
	}

	commitIgnoredMessage(threadId, messageId, sessionInfo, now = Date.now()) {
		this.#validateMessageIds(threadId, messageId, sessionInfo);
		return this.#transaction(() => {
			this.#advanceCursor(threadId, messageId, now);
			this.#writeSession(sessionInfo, now);
		});
	}

	enqueueMessage(envelope, sessionInfo, now = Date.now()) {
		this.#validateMessageIds(envelope.threadId, envelope.messageId, sessionInfo);
		const payload = JSON.stringify(envelope);
		if (Buffer.byteLength(payload, 'utf8') > 16_384) throw new RangeError('Gateway event envelope exceeds the local size limit');
		return this.#transaction(() => {
			const existing = this.db.prepare('SELECT 1 FROM gateway_delivery WHERE message_id=?').get(envelope.messageId);
			if (existing) {
				this.#writeSession(sessionInfo, now);
				return false;
			}
			const size = this.db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(payload_json)),0) AS bytes FROM gateway_delivery WHERE status='pending'`).get();
			if (size.count >= this.maxPendingEvents || size.bytes + Buffer.byteLength(payload, 'utf8') > this.maxPendingBytes)
				throw new Error('Gateway durable delivery queue is full; intake is paused');
			this.db.prepare(`INSERT INTO gateway_delivery(message_id,thread_id,payload_json,gateway_sequence,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,?,'pending',0,?,?,?)`)
				.run(envelope.messageId, envelope.threadId, payload, sessionInfo.sequence, now, now, now);
			this.#writeSession(sessionInfo, now);
			return true;
		});
	}

	#validateMessageIds(threadId, messageId, sessionInfo) {
		if (!MAX_SNOWFLAKE.test(threadId) || !MAX_SNOWFLAKE.test(messageId)) throw new TypeError('Invalid Discord message or thread ID');
		if (!sessionInfo || !Number.isSafeInteger(sessionInfo.sequence) || sessionInfo.sequence < 0) throw new TypeError('Missing Gateway sequence checkpoint');
	}

	#writeSession(info, now) {
		if (!info || !Number.isInteger(info.shardId) || !Number.isSafeInteger(info.sequence) || info.sequence < 0 || !info.sessionId || !info.resumeURL || !Number.isInteger(info.shardCount) || info.shardCount < 1)
			throw new TypeError('Invalid Gateway session checkpoint');
		this.db.prepare(`INSERT INTO gateway_session(shard_id,session_id,sequence,resume_url,shard_count,updated_at) VALUES(?,?,?,?,?,?)
			ON CONFLICT(shard_id) DO UPDATE SET session_id=excluded.session_id,sequence=excluded.sequence,resume_url=excluded.resume_url,shard_count=excluded.shard_count,updated_at=excluded.updated_at`)
			.run(info.shardId, info.sessionId, info.sequence, info.resumeURL, info.shardCount, now);
	}

	#advanceCursor(threadId, messageId, now) {
		const current = this.db.prepare('SELECT message_id AS messageId FROM gateway_thread_cursor WHERE thread_id=?').get(threadId)?.messageId;
		if (!current || BigInt(messageId) > BigInt(current)) {
			this.db.prepare(`INSERT INTO gateway_thread_cursor(thread_id,message_id,updated_at) VALUES(?,?,?) ON CONFLICT(thread_id) DO UPDATE SET message_id=excluded.message_id,updated_at=excluded.updated_at`).run(threadId, messageId, now);
		}
	}

	#transaction(operation) {
		this.db.exec('BEGIN IMMEDIATE');
		try {
			const result = operation();
			this.db.exec('COMMIT');
			return result;
		} catch (error) {
			this.db.exec('ROLLBACK');
			throw error;
		}
	}

	nextDelivery(now = Date.now()) {
		return this.db.prepare(`SELECT message_id AS messageId,thread_id AS threadId,payload_json AS payload,attempts,created_at AS createdAt FROM gateway_delivery
			WHERE status='pending' AND next_attempt_at<=? ORDER BY created_at,message_id LIMIT 1`).get(now) ?? null;
	}

	ackDelivery(messageId, now = Date.now()) {
		return this.#transaction(() => {
			const row = this.db.prepare('SELECT thread_id AS threadId FROM gateway_delivery WHERE message_id=? AND status=\'pending\'').get(messageId);
			if (!row) return false;
			this.db.prepare('DELETE FROM gateway_delivery WHERE message_id=?').run(messageId);
			this.#advanceCursor(row.threadId, messageId, now);
			return true;
		});
	}

	enqueueReconciledMessage(envelope, now = Date.now()) {
		this.#validateMessageIds(envelope.threadId, envelope.messageId, { sequence: 0 });
		const payload = JSON.stringify(envelope);
		if (Buffer.byteLength(payload, 'utf8') > 16_384) throw new RangeError('Gateway recovery envelope exceeds the local size limit');
		const tx = this.#transaction(() => {
			if (this.db.prepare('SELECT 1 FROM gateway_delivery WHERE message_id=?').get(envelope.messageId)) return false;
			const size = this.db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(payload_json)),0) AS bytes FROM gateway_delivery WHERE status='pending'`).get();
			if (size.count >= this.maxPendingEvents || size.bytes + Buffer.byteLength(payload, 'utf8') > this.maxPendingBytes)
				throw new Error('Gateway durable delivery queue is full; intake is paused');
			this.db.prepare(`INSERT INTO gateway_delivery(message_id,thread_id,payload_json,gateway_sequence,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,0,'pending',0,?,?,?)`)
				.run(envelope.messageId, envelope.threadId, payload, now, now, now);
			return true;
		});
		return tx();
	}

	enqueueReconciledPage(threadId, envelopes, lastMessageId, now = Date.now()) {
		if (!MAX_SNOWFLAKE.test(threadId) || !MAX_SNOWFLAKE.test(lastMessageId)) throw new TypeError('Invalid REST recovery cursor');
		const payloads = envelopes.map((envelope) => {
			this.#validateMessageIds(envelope.threadId, envelope.messageId, { sequence: 0 });
			if (envelope.threadId !== threadId) throw new TypeError('REST recovery page crosses thread boundaries');
			const payload = JSON.stringify(envelope);
			if (Buffer.byteLength(payload, 'utf8') > 16_384) throw new RangeError('Gateway recovery envelope exceeds the local size limit');
			return { envelope, payload };
		});
		return this.#transaction(() => {
			const size = this.db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(payload_json)),0) AS bytes FROM gateway_delivery WHERE status='pending'`).get();
			let addedBytes = 0, addedCount = 0;
			for (const { envelope, payload } of payloads) {
				if (this.db.prepare('SELECT 1 FROM gateway_delivery WHERE message_id=?').get(envelope.messageId)) continue;
				addedBytes += Buffer.byteLength(payload, 'utf8');
				addedCount++;
			}
			if (size.count + addedCount > this.maxPendingEvents || size.bytes + addedBytes > this.maxPendingBytes)
				throw new Error('Gateway durable delivery queue is full; intake is paused');
			for (const { envelope, payload } of payloads) {
				if (this.db.prepare('SELECT 1 FROM gateway_delivery WHERE message_id=?').get(envelope.messageId)) continue;
				this.db.prepare(`INSERT INTO gateway_delivery(message_id,thread_id,payload_json,gateway_sequence,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,?,0,'pending',0,?,?,?)`)
					.run(envelope.messageId, threadId, payload, now, now, now);
			}
			this.#advanceCursor(threadId, lastMessageId, now);
			return addedCount;
		});
	}

	retryDelivery(messageId, attempts, error, now = Date.now()) {
		const delay = Math.min(60_000, 1000 * 2 ** Math.min(attempts, 6));
		this.db.prepare(`UPDATE gateway_delivery SET attempts=attempts+1,next_attempt_at=?,last_error=?,updated_at=? WHERE message_id=? AND status='pending'`)
			.run(now + delay, String(error).slice(0, 120), now, messageId);
	}

	expireOldPayloads(now = Date.now()) {
		const cutoff = now - this.retentionHours * 60 * 60 * 1000;
		return this.db.prepare(`UPDATE gateway_delivery SET payload_json=NULL,status='expired',last_error='retention_expired',updated_at=? WHERE status='pending' AND created_at<?`).run(now, cutoff).changes;
	}

	stats(now = Date.now()) {
		const counts = this.db.prepare(`SELECT COUNT(*) AS pending,COALESCE(SUM(length(payload_json)),0) AS pendingBytes,
			SUM(CASE WHEN status='expired' THEN 1 ELSE 0 END) AS expired,MAX(updated_at) AS lastDeliveryAt FROM gateway_delivery`).get();
		const session = this.db.prepare('SELECT sequence,updated_at AS sessionUpdatedAt FROM gateway_session WHERE shard_id=0').get() ?? null;
		return { pending: counts.pending, pendingBytes: counts.pendingBytes, expired: counts.expired ?? 0, lastDeliveryAt: counts.lastDeliveryAt ?? null, session };
	}

	close() {
		this.db.close();
	}
}
