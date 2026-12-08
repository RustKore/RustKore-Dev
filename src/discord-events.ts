import { DiscordApiError, DiscordClient, DiscordRequestUncertainError } from "../integrations/discord/client.js";
import channelConfig from "../integrations/discord/channels.json";

type Database = D1Database;
type EventEnv = {
	DISCORD_EVENT_DELIVERY_ENABLED?: string;
	DISCORD_BOT_TOKEN?: string;
	DISCORD_APPLICATION_ID?: string;
	discord_api?: { fetch(request: Request): Promise<Response> };
};
type ClaimedEvent = {
	id: string; sourceActivityId: string; entityId: string; destinationKey: string; aggregateRevision: number;
	status: "pending" | "uncertain" | "processing"; attempts: number; starterMessageId: string | null;
	threadCreateStartedAt: number | null; reconcileRequired: number; leaseToken: string;
};

const GUILD_ID = channelConfig.guildId;
const GENERAL = channelConfig.channels.general;
const MAX_ATTEMPTS = 12;
const LEASE_SECONDS = 45;
const RETRY_BASE_SECONDS = 30;
const MAX_RETRY_SECONDS = 365 * 86_400;
const MAX_REST_CALLS_PER_DELIVERY = 6;
const DELIVERY_WALL_BUDGET_MS = 10_000;
const permissions = { VIEW_CHANNEL: 1n << 10n, SEND_MESSAGES: 1n << 11n, EMBED_LINKS: 1n << 14n, READ_MESSAGE_HISTORY: 1n << 16n };
const requiredPermissions = Object.values(permissions).reduce((all, permission) => all | permission, 0n);
const safeCodes = new Set(["configuration", "identity_mismatch", "destination_mismatch", "permissions", "rate_limited", "upstream_rejected", "upstream_uncertain", "invalid_response", "storage"]);

function cleanCode(value: string) { return safeCodes.has(value) ? value : "storage"; }
function now() { return Math.floor(Date.now() / 1000); }
function retryTime(attempts: number, retryAfterMs?: number) {
	const seconds = retryAfterMs === undefined ? Math.min(MAX_RETRY_SECONDS, RETRY_BASE_SECONDS * 2 ** Math.min(attempts - 1, 10)) : Math.ceil(retryAfterMs / 1000);
	return now() + Math.max(1, Math.min(MAX_RETRY_SECONDS, seconds));
}
function markerFor(id: string) { return `rk:task-created:${id}`; }
function validSnowflake(value: unknown): value is string { return typeof value === "string" && /^\d{17,20}$/.test(value); }

export function taskCreatedOutboxStatement(db: Database, taskId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,'general',1,'pending',unixepoch(),unixepoch(),unixepoch() FROM activity a WHERE a.task_id=? AND a.action='task.created'
		ORDER BY a.created_at DESC,a.id DESC LIMIT 1 ON CONFLICT(source_activity_id) DO NOTHING`).bind(taskId);
}

export async function inspectDiscordOutbox(db: Database, enabled = false) {
	const [counts, eligible, due] = await Promise.all([
		db.prepare("SELECT status,COUNT(*) AS count FROM discord_event_outbox GROUP BY status ORDER BY status").all<{ status: string; count: number }>(),
		db.prepare(`SELECT id,entity_type AS entityType,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS revision,status,next_attempt_at AS nextAttemptAt,attempts,last_error_code AS lastErrorCode
			FROM discord_event_outbox WHERE status IN ('pending','uncertain','processing','blocked') ORDER BY created_at,id LIMIT 10`).all<any>(),
		db.prepare(`SELECT q.id,q.entity_type AS entityType,q.entity_id AS entityId,q.destination_key AS destinationKey,q.aggregate_revision AS revision,q.status,q.next_attempt_at AS nextAttemptAt,q.attempts
			FROM discord_event_outbox q WHERE q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()
			AND NOT EXISTS(SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled'))
			ORDER BY q.created_at,q.id LIMIT 10`).bind(MAX_ATTEMPTS).all<any>(),
	]);
	return { dryRun: true as const, deliveryEnabled: enabled, outboundRequests: 0 as const, counts: counts.results, inspectable: eligible.results, wouldProcess: enabled ? due.results : [] };
}

function clientFor(env: EventEnv) {
	if (!env.DISCORD_BOT_TOKEN || !/^\d{17,20}$/.test(env.DISCORD_APPLICATION_ID ?? "")) throw new Error("configuration");
	const startedAt = performance.now();
	let calls = 0;
	const fetcher: typeof fetch = async (input, init) => env.discord_api
		? (calls >= MAX_REST_CALLS_PER_DELIVERY || performance.now() - startedAt >= DELIVERY_WALL_BUDGET_MS
			? Promise.reject(new Error("budget_exhausted"))
			: (calls++, env.discord_api.fetch(input instanceof Request ? input : new Request(input, init))))
		: (calls >= MAX_REST_CALLS_PER_DELIVERY || performance.now() - startedAt >= DELIVERY_WALL_BUDGET_MS
			? Promise.reject(new Error("budget_exhausted"))
			: (calls++, fetch(input, init)));
	return new DiscordClient({ token: env.DISCORD_BOT_TOKEN, fetcher, timeoutMs: 1_500, maxRetries: 0 });
}

async function preflight(client: DiscordClient, expectedBotId: string) {
	const bot = await client.get<{ id?: string; bot?: boolean }>("/users/@me");
	if (bot.id !== expectedBotId || bot.bot !== true) throw new Error("identity_mismatch");
	const guild = await client.get<{ id?: string }>(`/guilds/${GUILD_ID}`);
	if (guild.id !== GUILD_ID) throw new Error("destination_mismatch");
	const channel = await client.get<{ id?: string; guild_id?: string; type?: number }>(`/channels/${GENERAL.id}`);
	if (channel.id !== GENERAL.id || channel.guild_id !== GUILD_ID || channel.type !== GENERAL.type || GENERAL.type !== 0) throw new Error("destination_mismatch");
	const access = await client.get<{ permissions?: string }>(`/channels/${GENERAL.id}/permissions/member/${bot.id}`);
	if (typeof access.permissions !== "string" || !/^\d+$/.test(access.permissions) || (BigInt(access.permissions) & requiredPermissions) !== requiredPermissions) throw new Error("permissions");
	return bot.id;
}

async function claim(db: Database): Promise<ClaimedEvent | null> {
	const leaseToken = crypto.randomUUID();
	return db.prepare(`UPDATE discord_event_outbox SET reconcile_required=CASE WHEN status IN ('uncertain','processing') THEN 1 ELSE reconcile_required END,status='processing',lease_token=?,lease_until=unixepoch()+?,attempts=attempts+1,updated_at=unixepoch()
		WHERE id=(SELECT q.id FROM discord_event_outbox q
			WHERE ((q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()) OR (q.status='processing' AND q.lease_until<=unixepoch()))
			AND NOT EXISTS (SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key
				AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled'))
			ORDER BY q.created_at,q.id LIMIT 1)
		AND ((status IN ('pending','uncertain') AND attempts<? AND next_attempt_at<=unixepoch()) OR (status='processing' AND lease_until<=unixepoch()))
		RETURNING id,source_activity_id AS sourceActivityId,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS aggregateRevision,status,attempts,starter_message_id AS starterMessageId,thread_create_started_at AS threadCreateStartedAt,reconcile_required AS reconcileRequired,lease_token AS leaseToken`)
		.bind(leaseToken, LEASE_SECONDS, MAX_ATTEMPTS, MAX_ATTEMPTS).first<ClaimedEvent>();
}

async function finishFailure(db: Database, row: ClaimedEvent, state: "pending" | "uncertain" | "blocked", code: string, retryAfterMs?: number, clearThreadAttempt = false) {
	const next = retryTime(row.attempts, retryAfterMs);
	const finalState = row.attempts >= MAX_ATTEMPTS ? "blocked" : state;
	await db.prepare(`UPDATE discord_event_outbox SET status=?,next_attempt_at=?,lease_token=NULL,lease_until=NULL,last_error_code=?,thread_create_started_at=CASE WHEN ? THEN NULL ELSE thread_create_started_at END,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=?`).bind(finalState, next, cleanCode(code), clearThreadAttempt ? 1 : 0, row.id, row.leaseToken).run();
}

async function saveStarterMessage(db: Database, row: ClaimedEvent, messageId: string) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET starter_message_id=?,thread_create_started_at=NULL,reconcile_required=0,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND starter_message_id IS NULL`).bind(messageId, row.id, row.leaseToken).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("storage");
	row.starterMessageId = messageId;
	row.threadCreateStartedAt = null;
}

async function markThreadAttempt(db: Database, row: ClaimedEvent) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET thread_create_started_at=unixepoch(),reconcile_required=1,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND starter_message_id=? AND thread_create_started_at IS NULL`).bind(row.id, row.leaseToken, row.starterMessageId).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("storage");
}

async function publishLink(db: Database, row: ClaimedEvent, thread: { id: string; guild_id?: string; parent_id?: string; type?: number }) {
	if (thread.id !== row.starterMessageId || thread.guild_id !== GUILD_ID || thread.parent_id !== GENERAL.id || thread.type !== 11) throw new Error("destination_mismatch");
	const result = await db.batch([
		db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
			SELECT 'task',entity_id,destination_key,?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox
			WHERE id=? AND status='processing' AND lease_token=? AND starter_message_id=? ON CONFLICT(entity_type,entity_id,destination_key) DO NOTHING`)
			.bind(GUILD_ID, GENERAL.id, thread.id, row.starterMessageId, row.id, row.leaseToken, row.starterMessageId),
		db.prepare(`UPDATE discord_event_outbox SET status='published',published_at=unixepoch(),updated_at=unixepoch(),lease_token=NULL,lease_until=NULL,last_error_code=NULL
			WHERE id=? AND status='processing' AND lease_token=? AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='task' AND l.entity_id=discord_event_outbox.entity_id AND l.destination_key='general' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.source_activity_id=discord_event_outbox.source_activity_id AND l.processed_revision=discord_event_outbox.aggregate_revision)`)
			.bind(row.id, row.leaseToken, GUILD_ID, GENERAL.id, thread.id),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error("storage");
}

function upstreamFailure(error: unknown, row: ClaimedEvent, hasUncertainWrite: boolean) {
	if (error instanceof DiscordApiError) {
		if (error.status === 429) return { status: error.retryAfterMs !== undefined && error.retryAfterMs > MAX_RETRY_SECONDS * 1000 ? "blocked" as const : "pending" as const, code: "rate_limited", retryAfterMs: error.retryAfterMs };
		if (error.status >= 500) return { status: hasUncertainWrite ? "uncertain" as const : "pending" as const, code: "upstream_uncertain" };
		return { status: "blocked" as const, code: "upstream_rejected" };
	}
	if (error instanceof DiscordRequestUncertainError) return { status: "uncertain" as const, code: "upstream_uncertain" };
	if (error instanceof Error && /^Network request to \/[A-Za-z0-9_/@?=&.-]+ failed$/.test(error.message)) return { status: "pending" as const, code: "upstream_uncertain" };
	if (error instanceof Error && error.message === "invalid_response") return { status: "blocked" as const, code: "invalid_response" };
	if (error instanceof Error && error.message.startsWith("Discord returned invalid JSON for ")) return { status: "pending" as const, code: "invalid_response" };
	if (error instanceof Error && error.message === "budget_exhausted") return { status: hasUncertainWrite ? "uncertain" as const : "pending" as const, code: "upstream_uncertain" };
	const code = error instanceof Error && safeCodes.has(error.message) ? error.message : "storage";
	return { status: code === "storage" ? hasUncertainWrite ? "uncertain" as const : "pending" as const : "blocked" as const, code };
}

export async function processOneDiscordEvent(db: Database, env: EventEnv) {
	if (env.DISCORD_EVENT_DELIVERY_ENABLED !== "true") return { processed: false, reason: "disabled" };
	let row: ClaimedEvent | null;
	try { row = await claim(db); }
	catch { return { processed: false, reason: "storage" }; }
	if (!row) return { processed: false, reason: "empty" };
	let uncertainWrite = row.reconcileRequired === 1;
	let threadCreateRequestPending = false;
	try {
		const client = clientFor(env);
		await preflight(client, env.DISCORD_APPLICATION_ID!);
		if (!row.starterMessageId) {
			if (uncertainWrite) {
				const candidates = await client.get<Array<{ id?: string; channel_id?: string; author?: { id?: string }; embeds?: Array<{ footer?: { text?: string } }> }>>(`/channels/${GENERAL.id}/messages?limit=100`);
				if (!Array.isArray(candidates)) throw new Error("invalid_response");
				const matches = candidates.filter(message => message.channel_id === GENERAL.id && message.author?.id === env.DISCORD_APPLICATION_ID && message.embeds?.some(embed => embed.footer?.text === markerFor(row!.id)));
				if (matches.length !== 1 || !validSnowflake(matches[0]?.id)) {
					await finishFailure(db, row, "blocked", "upstream_uncertain");
					return { processed: true, reason: "uncertain_message_reconciliation" };
				}
				await saveStarterMessage(db, row, matches[0].id);
				uncertainWrite = false;
			} else {
				const deliveryMarker = markerFor(row.id);
				const message = await client.post<{ id?: string; channel_id?: string; author?: { id?: string } }>(`/channels/${GENERAL.id}/messages`, {
					content: `A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(row.entityId)}`,
					embeds: [{ title: "New RustKore task", description: "Open the task in RustKore to review its details.", url: `https://rustkore.dev/#task/${encodeURIComponent(row.entityId)}`, footer: { text: deliveryMarker } }],
					allowed_mentions: { parse: [] }, nonce: row.id.replaceAll("-", "").slice(0, 25), enforce_nonce: true,
				});
				uncertainWrite = true;
				if (!validSnowflake(message.id) || message.channel_id !== GENERAL.id || message.author?.id !== env.DISCORD_APPLICATION_ID) throw new Error("invalid_response");
				await saveStarterMessage(db, row, message.id);
				uncertainWrite = false;
			}
		}
		if (!row.starterMessageId) throw new Error("storage");
		let thread: { id: string; guild_id?: string; parent_id?: string; type?: number };
		if (row.threadCreateStartedAt !== null) {
			try { thread = await client.get(`/channels/${row.starterMessageId}`); }
			catch (error) {
				if (error instanceof DiscordApiError && error.status === 404) {
					await finishFailure(db, row, "blocked", "upstream_uncertain");
					return { processed: true, reason: "uncertain_thread_reconciliation" };
				}
				throw error;
			}
		} else {
			await markThreadAttempt(db, row);
			row.threadCreateStartedAt = now();
			uncertainWrite = true;
			threadCreateRequestPending = true;
			thread = await client.post(`/channels/${GENERAL.id}/messages/${row.starterMessageId}/threads`, { name: `Task ${row.entityId.slice(0, 8)}`, auto_archive_duration: 1440 });
			threadCreateRequestPending = false;
		}
		await publishLink(db, row, thread);
		return { processed: true, reason: "published" };
	} catch (error) {
		const failure = upstreamFailure(error, row, uncertainWrite);
		try { await finishFailure(db, row, failure.status, failure.code, failure.retryAfterMs, threadCreateRequestPending && error instanceof DiscordApiError && error.status === 429); } catch { /* Lease expiry allows controlled recovery. */ }
		return { processed: true, reason: failure.code };
	}
}
