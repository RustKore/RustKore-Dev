import { DiscordApiError, DiscordClient, DiscordRequestUncertainError } from "../integrations/discord/client.js";
import channelConfig from "../integrations/discord/channels.json";

type Database = D1Database;
type EventEnv = {
	DISCORD_EVENT_DELIVERY_ENABLED?: string;
	DISCORD_BOT_TOKEN?: string;
	DISCORD_APPLICATION_ID?: string;
	DISCORD_TASKS_FORUM_CHANNEL_ID?: string;
	discord_api?: { fetch(request: Request): Promise<Response> };
};
type ClaimedEvent = {
	id: string; sourceActivityId: string; entityId: string; destinationKey: string; aggregateRevision: number;
	status: "pending" | "uncertain" | "processing"; attempts: number; reconcileRequired: number; leaseToken: string;
};
type ForumChannel = { id?: string; guild_id?: string; type?: number; flags?: number; available_tags?: Array<{ id?: string; moderated?: boolean }> };
type ForumThread = { id?: string; guild_id?: string; parent_id?: string; type?: number; name?: string; owner_id?: string; thread_metadata?: { archive_timestamp?: string } };
type ForumMessage = { id?: string; channel_id?: string; author?: { id?: string }; content?: string };

const GUILD_ID = channelConfig.guildId;
const TASK_DESTINATION = "tasks";
const MAX_ATTEMPTS = 12;
const LEASE_SECONDS = 45;
const MIN_WRITE_LEASE_SECONDS = 3;
const RETRY_BASE_SECONDS = 30;
const MAX_RETRY_SECONDS = 365 * 86_400;
const MAX_REST_CALLS_PER_DELIVERY = 16;
const DELIVERY_WALL_BUDGET_MS = 10_000;
const MAX_REST_CALL_MS = 1_500;
const MIN_REST_CALL_MS = 250;
const FINALIZE_RESERVE_MS = 1_000;
const MAX_ARCHIVED_PAGES = 3;
const ARCHIVED_PAGE_SIZE = 100;
const MAX_MATCHING_TOPICS = 5;
const permissions = { VIEW_CHANNEL: 1n << 10n, SEND_MESSAGES: 1n << 11n, READ_MESSAGE_HISTORY: 1n << 16n };
const requiredPermissions = Object.values(permissions).reduce((all, permission) => all | permission, 0n);
const REQUIRE_TAG_FLAG = 1 << 4;
const safeCodes = new Set(["configuration", "identity_mismatch", "destination_mismatch", "permissions", "rate_limited", "upstream_rejected", "upstream_uncertain", "invalid_response", "storage"]);

function cleanCode(value: string) { return safeCodes.has(value) ? value : "storage"; }
function now() { return Math.floor(Date.now() / 1000); }
function retryTime(attempts: number, retryAfterMs?: number) {
	const seconds = retryAfterMs === undefined ? Math.min(MAX_RETRY_SECONDS, RETRY_BASE_SECONDS * 2 ** Math.min(attempts - 1, 10)) : Math.ceil(retryAfterMs / 1000);
	return now() + Math.max(1, Math.min(MAX_RETRY_SECONDS, seconds));
}
function validSnowflake(value: unknown): value is string { return typeof value === "string" && /^\d{17,20}$/.test(value); }
function markerFor(row: Pick<ClaimedEvent, "entityId" | "sourceActivityId">) { return `rk:t:${row.entityId}:${row.sourceActivityId}`; }
function topicNameFor(row: Pick<ClaimedEvent, "entityId" | "sourceActivityId">) { return `Task ${row.entityId.slice(0, 8)} ${markerFor(row)}`; }

export function taskCreatedOutboxStatement(db: Database, taskId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,'tasks',1,'pending',unixepoch(),unixepoch(),unixepoch() FROM activity a WHERE a.task_id=? AND a.action='task.created'
		ORDER BY a.created_at DESC,a.id DESC LIMIT 1 ON CONFLICT(source_activity_id) DO NOTHING`).bind(taskId);
}

export async function inspectDiscordOutbox(db: Database, enabled = false, forumChannelId?: string) {
	const [counts, eligible, due] = await Promise.all([
		db.prepare("SELECT status,COUNT(*) AS count FROM discord_event_outbox GROUP BY status ORDER BY status").all<{ status: string; count: number }>(),
		db.prepare(`SELECT id,entity_type AS entityType,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS revision,status,next_attempt_at AS nextAttemptAt,attempts,last_error_code AS lastErrorCode
			FROM discord_event_outbox WHERE status IN ('pending','uncertain','processing','blocked') ORDER BY created_at,id LIMIT 10`).all<any>(),
		db.prepare(`SELECT q.id,q.entity_type AS entityType,q.entity_id AS entityId,q.destination_key AS destinationKey,q.aggregate_revision AS revision,q.status,q.next_attempt_at AS nextAttemptAt,q.attempts
			FROM discord_event_outbox q WHERE q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()
			AND NOT EXISTS(SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled'))
			ORDER BY q.created_at,q.id LIMIT 10`).bind(MAX_ATTEMPTS).all<any>(),
	]);
	return { dryRun: true as const, deliveryEnabled: enabled, forumConfigured: validSnowflake(forumChannelId), outboundRequests: 0 as const, counts: counts.results, inspectable: eligible.results, wouldProcess: enabled && validSnowflake(forumChannelId) ? due.results : [] };
}

type ClientContext = { client: DiscordClient; writeMayHaveBeenSent: () => boolean };
function clientFor(env: EventEnv, deadline: number): ClientContext {
	if (!env.DISCORD_BOT_TOKEN || !/^\d{17,20}$/.test(env.DISCORD_APPLICATION_ID ?? "") || !validSnowflake(env.DISCORD_TASKS_FORUM_CHANNEL_ID)) throw new Error("configuration");
	let calls = 0, writeMayHaveBeenSent = false;
	const fetcher: typeof fetch = async (input, init) => {
		if (calls >= MAX_REST_CALLS_PER_DELIVERY) throw new Error("budget_exhausted");
		const remaining = deadline - performance.now();
		const timeoutMs = Math.floor(Math.min(MAX_REST_CALL_MS, remaining - FINALIZE_RESERVE_MS));
		if (!Number.isFinite(timeoutMs) || timeoutMs < MIN_REST_CALL_MS) throw new Error("budget_exhausted");
		const method = init?.method ?? (input instanceof Request ? input.method : "GET");
		const signal = AbortSignal.timeout(timeoutMs);
		const boundedInit = { ...init, signal };
		const request = input instanceof Request ? new Request(input, { signal }) : new Request(input, boundedInit);
		calls++;
		if (method.toUpperCase() === "POST") writeMayHaveBeenSent = true;
		return env.discord_api ? env.discord_api.fetch(request) : fetch(request);
	};
	return { client: new DiscordClient({ token: env.DISCORD_BOT_TOKEN, fetcher, timeoutMs: MAX_REST_CALL_MS, maxRetries: 0 }), writeMayHaveBeenSent: () => writeMayHaveBeenSent };
}

async function preflight(client: DiscordClient, env: EventEnv): Promise<{ botId: string; forum: ForumChannel }> {
	const forumId = env.DISCORD_TASKS_FORUM_CHANNEL_ID!;
	const bot = await client.get<{ id?: string; bot?: boolean }>("/users/@me");
	if (!validSnowflake(bot.id) || bot.id !== env.DISCORD_APPLICATION_ID || bot.bot !== true) throw new Error("identity_mismatch");
	const guild = await client.get<{ id?: string }>(`/guilds/${GUILD_ID}`);
	if (guild.id !== GUILD_ID) throw new Error("destination_mismatch");
	const forum = await client.get<ForumChannel>(`/channels/${forumId}`);
	if (forum.id !== forumId || forum.guild_id !== GUILD_ID || forum.type !== 15 || !Number.isInteger(forum.flags) || !Array.isArray(forum.available_tags)) throw new Error("destination_mismatch");
	if ((forum.flags! & REQUIRE_TAG_FLAG) !== 0) throw new Error("destination_mismatch");
	const access = await client.get<{ permissions?: string }>(`/channels/${forumId}/permissions/member/${bot.id}`);
	if (typeof access.permissions !== "string" || !/^\d+$/.test(access.permissions) || (BigInt(access.permissions) & requiredPermissions) !== requiredPermissions) throw new Error("permissions");
	return { botId: bot.id, forum };
}

async function taskEventIsStillPublic(db: Database, row: ClaimedEvent) {
	// Tasks have no visibility column: the public task list and detail endpoints expose every task.
	return Boolean(await db.prepare(`SELECT t.id FROM tasks t JOIN activity a ON a.task_id=t.id
		WHERE t.id=? AND a.id=? AND a.action='task.created' LIMIT 1`).bind(row.entityId, row.sourceActivityId).first<{ id: string }>());
}

async function claim(db: Database): Promise<ClaimedEvent | null> {
	const leaseToken = crypto.randomUUID();
	await db.prepare(`UPDATE discord_event_outbox SET status='blocked',lease_token=NULL,lease_until=NULL,last_error_code='upstream_uncertain',updated_at=unixepoch()
		WHERE id=(SELECT id FROM discord_event_outbox WHERE status='processing' AND lease_until<=unixepoch() AND attempts>=? ORDER BY lease_until,id LIMIT 1)`)
		.bind(MAX_ATTEMPTS).run();
	return db.prepare(`UPDATE discord_event_outbox SET status='processing',lease_token=?,lease_until=unixepoch()+?,attempts=attempts+1,updated_at=unixepoch()
		WHERE id=(SELECT q.id FROM discord_event_outbox q
			WHERE ((q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()) OR (q.status='processing' AND q.lease_until<=unixepoch() AND q.attempts<?))
			AND NOT EXISTS (SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key
				AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled'))
			ORDER BY q.created_at,q.id LIMIT 1)
		AND ((status IN ('pending','uncertain') AND attempts<? AND next_attempt_at<=unixepoch()) OR (status='processing' AND lease_until<=unixepoch() AND attempts<?))
		RETURNING id,source_activity_id AS sourceActivityId,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS aggregateRevision,status,attempts,reconcile_required AS reconcileRequired,lease_token AS leaseToken`)
		.bind(leaseToken, LEASE_SECONDS, MAX_ATTEMPTS, MAX_ATTEMPTS, MAX_ATTEMPTS, MAX_ATTEMPTS).first<ClaimedEvent>();
}

async function finishFailure(db: Database, row: ClaimedEvent, state: "pending" | "uncertain" | "blocked", code: string, options: { retryAfterMs?: number; reconcileRequired?: boolean } = {}) {
	const next = retryTime(row.attempts, options.retryAfterMs);
	const finalState = row.attempts >= MAX_ATTEMPTS && state !== "blocked" ? "blocked" : state;
	await db.prepare(`UPDATE discord_event_outbox SET status=?,next_attempt_at=?,lease_token=NULL,lease_until=NULL,reconcile_required=?,last_error_code=?,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=?`).bind(finalState, next, options.reconcileRequired ? 1 : 0, cleanCode(code), row.id, row.leaseToken).run();
}

async function assertLeaseAndMarkPossibleWrite(db: Database, row: ClaimedEvent) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET reconcile_required=1,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>=unixepoch()+? AND reconcile_required=0`)
		.bind(row.id, row.leaseToken, MIN_WRITE_LEASE_SECONDS).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function publishLink(db: Database, row: ClaimedEvent, thread: ForumThread, message: ForumMessage, forumId: string, botId: string) {
	if (thread.id !== message.id || !validSnowflake(thread.id) || message.channel_id !== thread.id || message.author?.id !== botId
		|| thread.guild_id !== GUILD_ID || thread.parent_id !== forumId || thread.type !== 11 || thread.owner_id !== botId
		|| thread.name !== topicNameFor(row) || !message.content?.includes(markerFor(row))) throw new Error("destination_mismatch");
	const result = await db.batch([
		db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
			SELECT 'task',entity_id,destination_key,?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() ON CONFLICT(entity_type,entity_id,destination_key) DO NOTHING`)
			.bind(GUILD_ID, forumId, thread.id, message.id, row.id, row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET status='published',published_at=unixepoch(),updated_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_required=0,last_error_code=NULL
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='task' AND l.entity_id=discord_event_outbox.entity_id AND l.destination_key='tasks' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.starter_message_id=? AND l.source_activity_id=discord_event_outbox.source_activity_id AND l.processed_revision=discord_event_outbox.aggregate_revision)`)
			.bind(row.id, row.leaseToken, GUILD_ID, forumId, thread.id, message.id),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error("storage");
}

async function listAllReconciliationCandidates(client: DiscordClient, row: ClaimedEvent, forumId: string) {
	const expectedName = topicNameFor(row);
	const candidates = new Map<string, ForumThread>();
	const active = await client.get<{ threads?: ForumThread[] }>(`/guilds/${GUILD_ID}/threads/active`);
	if (!Array.isArray(active.threads)) throw new Error("invalid_response");
	for (const thread of active.threads) if (thread.parent_id === forumId && thread.name === expectedName) {
		if (!validSnowflake(thread.id)) throw new Error("invalid_response");
		candidates.set(thread.id, thread);
	}

	let before: string | undefined, complete = false;
	for (let page = 0; page < MAX_ARCHIVED_PAGES; page++) {
		const query = new URLSearchParams({ limit: String(ARCHIVED_PAGE_SIZE) });
		if (before) query.set("before", before);
		const archived = await client.get<{ threads?: ForumThread[]; has_more?: boolean }>(`/channels/${forumId}/threads/archived/public?${query.toString()}`);
		if (!Array.isArray(archived.threads) || typeof archived.has_more !== "boolean") throw new Error("invalid_response");
		for (const thread of archived.threads) if (thread.parent_id === forumId && thread.name === expectedName) {
			if (!validSnowflake(thread.id)) throw new Error("invalid_response");
			candidates.set(thread.id, thread);
		}
		if (!archived.has_more) { complete = true; break; }
		const lastTimestamp = archived.threads.at(-1)?.thread_metadata?.archive_timestamp;
		if (typeof lastTimestamp !== "string" || !Number.isFinite(Date.parse(lastTimestamp)) || lastTimestamp === before) break;
		before = lastTimestamp;
	}
	return { candidates: [...candidates.values()], complete };
}

async function reconcileForumTopic(client: DiscordClient, row: ClaimedEvent, forumId: string, botId: string) {
	const search = await listAllReconciliationCandidates(client, row, forumId);
	if (!search.complete || search.candidates.length !== 1 || search.candidates.length > MAX_MATCHING_TOPICS) return { state: "blocked" as const, found: false };
	const thread = search.candidates[0];
	const message = await client.get<ForumMessage>(`/channels/${thread.id}/messages/${thread.id}`);
	if (message.id !== thread.id || message.channel_id !== thread.id || message.author?.id !== botId || !message.content?.includes(markerFor(row))) {
		return { state: "blocked" as const, found: false };
	}
	return { state: "found" as const, found: true, thread, message };
}

function upstreamFailure(error: unknown, writeMayHaveBeenSent: boolean, priorReconciliationRequired: boolean) {
	if (error instanceof DiscordApiError) {
		if (error.status === 429) return { status: priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "rate_limited", retryAfterMs: error.retryAfterMs, reconcileRequired: priorReconciliationRequired };
		if (error.status >= 500) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
		return { status: "blocked" as const, code: "upstream_rejected", reconcileRequired: priorReconciliationRequired };
	}
	if (error instanceof DiscordRequestUncertainError) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && /^Network request to \/[A-Za-z0-9_/@?=&.-]+ failed$/.test(error.message)) return { status: priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: priorReconciliationRequired };
	if (error instanceof Error && error.message === "invalid_response") return { status: writeMayHaveBeenSent ? "uncertain" as const : priorReconciliationRequired ? "uncertain" as const : "blocked" as const, code: "invalid_response", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && error.message.startsWith("Discord returned invalid JSON for ")) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "invalid_response", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && error.message === "budget_exhausted") return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	const code = error instanceof Error && safeCodes.has(error.message) ? error.message : "storage";
	if (code === "lease_lost") return { status: "blocked" as const, code: "upstream_uncertain", reconcileRequired: true };
	return { status: code === "storage" ? writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const : "blocked" as const, code, reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
}

export async function processOneDiscordEvent(db: Database, env: EventEnv) {
	if (env.DISCORD_EVENT_DELIVERY_ENABLED !== "true") return { processed: false, reason: "disabled" };
	if (!validSnowflake(env.DISCORD_TASKS_FORUM_CHANNEL_ID)) return { processed: false, reason: "configuration" };
	let row: ClaimedEvent | null;
	try { row = await claim(db); }
	catch { return { processed: false, reason: "storage" }; }
	if (!row) return { processed: false, reason: "empty" };
	const deadline = performance.now() + DELIVERY_WALL_BUDGET_MS;
	let writeMayHaveBeenSent = false;
	let writeStatus = () => false;
	try {
		if (!await taskEventIsStillPublic(db, row)) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "ineligible_event" };
		}
		const context = clientFor(env, deadline), client = context.client;
		writeStatus = context.writeMayHaveBeenSent;
		const { botId, forum } = await preflight(client, env);
		const forumId = env.DISCORD_TASKS_FORUM_CHANNEL_ID!;
		if (row.reconcileRequired === 1) {
			const recovered = await reconcileForumTopic(client, row, forumId, botId);
			if (recovered.state === "blocked") {
				await finishFailure(db, row, "blocked", "upstream_uncertain", { reconcileRequired: true });
				return { processed: true, reason: "forum_reconciliation_inconclusive" };
			}
			await publishLink(db, row, recovered.thread, recovered.message, forumId, botId);
			return { processed: true, reason: "published" };
		}
		if (!await taskEventIsStillPublic(db, row)) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "ineligible_event" };
		}
		if (deadline - performance.now() < MAX_REST_CALL_MS + FINALIZE_RESERVE_MS + 250) {
			await finishFailure(db, row, "pending", "upstream_uncertain");
			return { processed: true, reason: "budget_exhausted_before_write" };
		}
		await assertLeaseAndMarkPossibleWrite(db, row);
		const marker = markerFor(row);
		const response = await client.post<{ id?: string; guild_id?: string; parent_id?: string; type?: number; name?: string; owner_id?: string; message?: ForumMessage }>(`/channels/${forum.id}/threads`, {
			name: topicNameFor(row), auto_archive_duration: 1440,
			message: {
				content: `A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(row.entityId)}\n${marker}`,
				allowed_mentions: { parse: [] },
			},
		});
		writeMayHaveBeenSent = context.writeMayHaveBeenSent();
		if (!response.message || response.id !== response.message.id || response.parent_id !== forum.id || response.guild_id !== GUILD_ID || response.type !== 11 || response.name !== topicNameFor(row)) throw new Error("invalid_response");
		await publishLink(db, row, response, response.message, env.DISCORD_TASKS_FORUM_CHANNEL_ID!, botId);
		return { processed: true, reason: "published" };
	} catch (error) {
		writeMayHaveBeenSent ||= writeStatus();
		if (error instanceof Error && error.message === "lease_lost") return { processed: false, reason: "lease_lost" };
		const failure = upstreamFailure(error, writeMayHaveBeenSent, row.reconcileRequired === 1);
		try { await finishFailure(db, row, failure.status, failure.code, { retryAfterMs: failure.retryAfterMs, reconcileRequired: failure.reconcileRequired }); } catch { /* Lease expiry enables controlled recovery. */ }
		return { processed: true, reason: failure.code };
	}
}
