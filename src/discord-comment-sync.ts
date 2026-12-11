import { DiscordApiError, DiscordClient, DiscordRequestUncertainError } from '../integrations/discord/client.js';
import { correlationIconUrl, parseCorrelationIconUrl } from '../integrations/discord/correlation.js';

type CommentSyncEnv = {
	rustkore_db: D1Database;
	API_RATE_LIMITER?: { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> };
	M4_COMMENT_SYNC_ENABLED?: string;
	ARCHITECTURE_DELIBERATION_ENABLED?: string;
	DISCORD_SYNC_HMAC_SECRET?: string;
	DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID?: string;
	DISCORD_BOT_TOKEN?: string;
	DISCORD_APPLICATION_ID?: string;
	discord_api?: { fetch(request: Request): Promise<Response> };
};
type SyncIdentity = { collaboratorId: string; githubUserId: number; githubLogin: string; name: string; avatarUrl: string | null; sessionHash: string };
type CommentCapability = (identity: SyncIdentity, capability: 'collaborate', refresh?: boolean) => Promise<unknown>;

const SNOWFLAKE = /^\d{17,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...extra } });

function bytesEqual(left: Uint8Array, right: Uint8Array) {
	if (left.length !== right.length) return false;
	let diff = 0;
	for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
	return diff === 0;
}

async function verifyRequest(request: Request, rawBody: string, secret: string) {
	const timestampText = request.headers.get('x-rk-timestamp') ?? '';
	const nonce = request.headers.get('x-rk-nonce') ?? '';
	const signatureText = request.headers.get('x-rk-signature') ?? '';
	if (!/^\d{10}$/.test(timestampText) || !UUID.test(nonce) || !/^[a-f0-9]{64}$/i.test(signatureText)) return false;
	const timestamp = Number(timestampText), now = Math.floor(Date.now() / 1000);
	if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > 300) return false;
	const signed = `rk-m4-v1\n${request.method.toUpperCase()}\n${new URL(request.url).pathname}\n${timestampText}\n${nonce}\n${rawBody}`;
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed)));
	const actual = Uint8Array.from(signatureText.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16));
	return bytesEqual(expected, actual);
}

function parseEvent(value: unknown) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Event must be an object');
	const input = value as Record<string, unknown>;
	const ids = ['messageId', 'guildId', 'forumChannelId', 'threadId', 'authorDiscordId'] as const;
	for (const field of ids) if (typeof input[field] !== 'string' || !SNOWFLAKE.test(input[field] as string)) throw new Error(`${field} is invalid`);
	if (input.kind !== 'message_create' || input.textOnly !== true || input.bot !== false || input.webhook !== false) throw new Error('Only ordinary human text messages can be imported');
	if (typeof input.content !== 'string' || !input.content.trim() || input.content.length > 4000 || new TextEncoder().encode(input.content).length > 16_000) throw new Error('content must be plain text up to 4000 characters');
	if (typeof input.createdAt !== 'string' || !Number.isFinite(Date.parse(input.createdAt))) throw new Error('createdAt is invalid');
	return {
		messageId: input.messageId as string,
		guildId: input.guildId as string,
		forumChannelId: input.forumChannelId as string,
		threadId: input.threadId as string,
		authorDiscordId: input.authorDiscordId as string,
		replyToMessageId: typeof input.replyToMessageId === 'string' && SNOWFLAKE.test(input.replyToMessageId) ? input.replyToMessageId : null,
		content: (input.content as string).trim(),
		createdAt: Math.floor(Date.parse(input.createdAt as string) / 1000),
	};
}

function parseLifecycleEvent(value: unknown) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Event must be an object');
	const input = value as Record<string, unknown>;
	for (const field of ['messageId','guildId','forumChannelId','threadId'] as const) if (typeof input[field] !== 'string' || !SNOWFLAKE.test(input[field] as string)) throw new Error(`${field} is invalid`);
	if (typeof input.eventId !== 'string' || input.eventId.length > 120 || !/^(message_update|message_delete):\d{17,20}:\d+$/.test(input.eventId)) throw new Error('eventId is invalid');
	if (input.kind !== 'message_update' && input.kind !== 'message_delete') throw new Error('Unsupported lifecycle event');
	if (!Number.isSafeInteger(input.gatewaySequence) || Number(input.gatewaySequence) < 0) throw new Error('gatewaySequence is invalid');
	if (input.kind === 'message_update') {
		if (typeof input.content !== 'string' || !input.content.trim() || input.content.length > 4000 || new TextEncoder().encode(input.content).length > 16_000) throw new Error('content must be plain text up to 4000 characters');
		if (typeof input.editedAt !== 'string' || !Number.isFinite(Date.parse(input.editedAt))) throw new Error('editedAt is invalid');
	}
	if (input.authorDiscordId !== null && input.authorDiscordId !== undefined && (typeof input.authorDiscordId !== 'string' || !SNOWFLAKE.test(input.authorDiscordId))) throw new Error('authorDiscordId is invalid');
	return input as { eventId: string; kind: 'message_update'|'message_delete'; messageId: string; guildId: string; forumChannelId: string; threadId: string; content?: string; editedAt?: string; authorDiscordId?: string|null; bot?: boolean; webhook?: boolean; gatewaySequence: number };
}

async function recordReceipt(db: D1Database, nonce: string, event: ReturnType<typeof parseEvent>, outcome: string) {
	const result = await db.batch([
		db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
		db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
		db.prepare(`INSERT INTO discord_comment_event_receipts(message_id,guild_id,forum_channel_id,thread_id,outcome,created_at)
			SELECT ?,?,?,?,?,unixepoch() WHERE changes()=1 ON CONFLICT(message_id) DO NOTHING`).bind(event.messageId, event.guildId, event.forumChannelId, event.threadId, outcome),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error('Request nonce has already been used');
	const receipt = await db.prepare('SELECT outcome FROM discord_comment_event_receipts WHERE message_id=?').bind(event.messageId).first<{ outcome: string }>();
	return receipt?.outcome ?? outcome;
}

async function consumeReplayNonce(db: D1Database, nonce: string) {
	const result = await db.batch([
		db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
		db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
	]);
	return (result[1]?.meta.changes ?? 0) === 1;
}

async function readBodyLimited(request: Request, maxBytes: number): Promise<string | null> {
	const declared = request.headers.get('content-length');
	if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) return null;
	if (!request.body) return '';
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let length = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			length += value.byteLength;
			if (length > maxBytes) { await reader.cancel(); return null; }
			chunks.push(value);
		}
	} finally { reader.releaseLock(); }
	const bytes = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
	try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
	catch { return null; }
}

export async function discordCommentSyncApi(request: Request, env: CommentSyncEnv, authorize: CommentCapability) {
	const path = new URL(request.url).pathname;
	if (!path.startsWith('/api/internal/discord/comments/')) return null;
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, { allow: 'POST' });
	if ((env.M4_COMMENT_SYNC_ENABLED !== 'true' || env.ARCHITECTURE_DELIBERATION_ENABLED !== 'true')) return json({ error: 'Not found' }, 404);
	if (!env.DISCORD_SYNC_HMAC_SECRET || new TextEncoder().encode(env.DISCORD_SYNC_HMAC_SECRET).length < 32) return json({ error: 'Comment synchronization is not configured' }, 503);
	if ((request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase() !== 'application/json') return json({ error: 'Content-Type: application/json is required' }, 415);
	const rawBody = await readBodyLimited(request, 16_384);
	if (rawBody === null) return json({ error: 'Request body exceeds the size limit or is not valid UTF-8' }, 413);
	if (!(await verifyRequest(request, rawBody, env.DISCORD_SYNC_HMAC_SECRET))) return json({ error: 'Invalid signed request' }, 401);
	if (env.API_RATE_LIMITER && !(await env.API_RATE_LIMITER.limit({ key: `discord-comment-sync:${path}` })).success) return json({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '60' });
	let body: unknown;
	try { body = JSON.parse(rawBody); } catch { return json({ error: 'Malformed JSON body' }, 400); }
	const nonce = request.headers.get('x-rk-nonce')!;
	const db = env.rustkore_db;

	if (path === '/api/internal/discord/comments/topics') {
		if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'cursor')
			|| ((body as any).cursor !== undefined && (body as any).cursor !== null && (typeof (body as any).cursor !== 'string' || !SNOWFLAKE.test((body as any).cursor)))) return json({ error: 'Invalid topic request' }, 400);
		const cursor = (body as any).cursor ?? null;
		if (!env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID) return json({ error: 'Discussion forum is not configured' }, 503);
		const batch = await db.batch([
			db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
			db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
				db.prepare(`INSERT OR IGNORE INTO discord_comment_sync_activation(singleton,activated_after_id,activated_at)
					VALUES(1,printf('%lld',(((CAST(unixepoch('subsec')*1000 AS INTEGER)-1420070400000)<<22)+4194303)),unixepoch())`),
			db.prepare(`UPDATE discord_comment_topic_sync AS t SET active=0 WHERE t.forum_channel_id=? AND t.active=1 AND NOT EXISTS(
				SELECT 1 FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id WHERE l.entity_type='decision' AND l.destination_key='discussions'
				AND l.guild_id=t.guild_id AND l.channel_id=t.forum_channel_id AND l.thread_id=t.thread_id AND d.visibility='public' AND d.status='discussion')`).bind(env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID),
			db.prepare(`UPDATE discord_comment_topic_sync AS t SET active=1,sync_after_message_id=printf('%lld',(((CAST(unixepoch('subsec')*1000 AS INTEGER)-1420070400000)<<22)+4194303)),created_at=unixepoch()
				WHERE t.forum_channel_id=? AND t.active=0 AND EXISTS(SELECT 1 FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id
				WHERE l.entity_type='decision' AND l.destination_key='discussions' AND l.guild_id=t.guild_id AND l.channel_id=t.forum_channel_id AND l.thread_id=t.thread_id
				AND d.visibility='public' AND d.status='discussion')`).bind(env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID),
			db.prepare(`INSERT OR IGNORE INTO discord_comment_topic_sync(guild_id,forum_channel_id,thread_id,sync_after_message_id,active,created_at)
				SELECT l.guild_id,l.channel_id,l.thread_id,
					CASE WHEN CAST(l.thread_id AS INTEGER)>CAST(a.activated_after_id AS INTEGER) THEN l.thread_id ELSE a.activated_after_id END,1,unixepoch()
				FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id
				JOIN discord_comment_sync_activation a ON a.singleton=1
				WHERE l.entity_type='decision' AND l.destination_key='discussions' AND l.thread_id IS NOT NULL AND l.channel_id=?
				AND d.visibility='public' AND d.status='discussion'` ).bind(env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID),
			db.prepare(`SELECT t.guild_id AS guildId,t.forum_channel_id AS forumChannelId,t.thread_id AS threadId,t.sync_after_message_id AS syncAfterMessageId,
				CASE WHEN t.active=1 AND d.visibility='public' AND d.status='discussion' AND l.thread_id IS NOT NULL THEN 1 ELSE 0 END AS authorized
				FROM discord_comment_topic_sync t LEFT JOIN discord_entity_links l ON l.entity_type='decision' AND l.destination_key='discussions'
				AND l.guild_id=t.guild_id AND l.channel_id=t.forum_channel_id AND l.thread_id=t.thread_id
				LEFT JOIN architecture_decisions d ON d.id=l.decision_id
				WHERE t.forum_channel_id=? AND (? IS NULL OR CAST(t.thread_id AS INTEGER)<CAST(? AS INTEGER))
				ORDER BY CAST(t.thread_id AS INTEGER) DESC,t.thread_id DESC LIMIT 501`).bind(env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID,cursor,cursor),
		]);
		if ((batch[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
		const rows = (batch[6]?.results ?? []) as any[], page = rows.slice(0,500);
		return json({ status: 'ok', topics: page.filter((row: any) => Number(row.authorized) === 1).map(({ guildId, forumChannelId, threadId, syncAfterMessageId }: any) => ({ guildId, forumChannelId, threadId, syncAfterMessageId })),
			revokedThreadIds: page.filter((row: any) => Number(row.authorized) !== 1).map((row: any) => row.threadId), nextCursor: rows.length > 500 ? page.at(-1)?.threadId ?? null : null });
	}

	if (path === '/api/internal/discord/comments/lifecycle/links') {
		if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body as object).some((key) => !['guildId','forumChannelId','threadId','cursor'].includes(key))) return json({ error: 'Invalid lifecycle reconciliation request' }, 400);
		const input = body as Record<string, unknown>;
		for (const field of ['guildId','forumChannelId','threadId'] as const) if (typeof input[field] !== 'string' || !SNOWFLAKE.test(input[field] as string)) return json({ error: `${field} is invalid` }, 400);
		if (input.cursor !== undefined && input.cursor !== null && (typeof input.cursor !== 'string' || !SNOWFLAKE.test(input.cursor))) return json({ error: 'cursor is invalid' }, 400);
		const exists = await db.prepare(`SELECT 1 FROM discord_comment_topic_sync t JOIN discord_entity_links l ON l.entity_type='decision' AND l.destination_key='discussions' AND l.guild_id=t.guild_id AND l.channel_id=t.forum_channel_id AND l.thread_id=t.thread_id JOIN architecture_decisions d ON d.id=l.decision_id
			WHERE t.guild_id=? AND t.forum_channel_id=? AND t.thread_id=? AND t.active=1 AND d.visibility='public' LIMIT 1`).bind(input.guildId,input.forumChannelId,input.threadId).first();
		const saved = await db.batch([
			db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
			db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
		]);
		if ((saved[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
		if (!exists || !env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID || input.forumChannelId !== env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID) return json({ status: 'ok', messages: [], nextCursor: null });
		const rows = await db.prepare(`SELECT s.message_id AS messageId FROM discord_comment_sync s JOIN architecture_comments c ON c.id=s.comment_id
			JOIN architecture_decisions d ON d.id=s.decision_id JOIN discord_comment_topic_sync t ON t.guild_id=s.guild_id AND t.forum_channel_id=s.forum_channel_id AND t.thread_id=s.thread_id AND t.active=1
			WHERE s.guild_id=? AND s.forum_channel_id=? AND s.thread_id=? AND s.message_id IS NOT NULL AND d.visibility='public'
			AND (? IS NULL OR CAST(s.message_id AS INTEGER)<CAST(? AS INTEGER)) ORDER BY CAST(s.message_id AS INTEGER) DESC LIMIT 21`)
			.bind(input.guildId,input.forumChannelId,input.threadId,input.cursor ?? null,input.cursor ?? null).all<{ messageId: string }>();
		const page = rows.results.slice(0,20);
		return json({ status: 'ok', messages: page, nextCursor: rows.results.length > 20 ? page.at(-1)?.messageId ?? null : null });
	}

	if (path === '/api/internal/discord/comments/lifecycle') {
		let event: ReturnType<typeof parseLifecycleEvent>;
		try { event = parseLifecycleEvent(body); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid lifecycle event' }, 400); }
		const existing = await db.prepare('SELECT outcome FROM discord_comment_lifecycle_receipts WHERE event_id=?').bind(event.eventId).first<{ outcome: string }>();
		if (existing) {
			if (!(await consumeReplayNonce(db, nonce))) return json({ error: 'Request nonce has already been used' }, 409);
			return json({ status: 'duplicate', outcome: existing.outcome });
		}
		const row = await db.prepare(`SELECT s.comment_id AS commentId,s.decision_id AS decisionId,s.origin,s.author_collaborator_id AS authorId,s.guild_id AS guildId,
			s.forum_channel_id AS forumChannelId,s.thread_id AS threadId,c.body,c.visibility,c.archived_at AS archivedAt,d.status AS decisionStatus,d.visibility AS decisionVisibility,
			x.external_user_id AS authorDiscordId,p.github_user_id AS githubUserId,p.github_login AS githubLogin,p.name,p.avatar_url AS avatarUrl,p.suspended_at AS suspendedAt,p.operationally_closed_at AS closedAt,
			l.revision AS lifecycleRevision,l.discord_edited_at AS discordEditedAt,l.site_edited_at AS siteEditedAt,l.state AS lifecycleState
			FROM discord_comment_sync s JOIN architecture_comments c ON c.id=s.comment_id JOIN architecture_decisions d ON d.id=s.decision_id
			LEFT JOIN collaborators p ON p.id=s.author_collaborator_id LEFT JOIN external_identities x ON x.collaborator_id=s.author_collaborator_id AND x.provider='discord'
			LEFT JOIN discord_comment_lifecycle l ON l.comment_id=s.comment_id
			JOIN discord_comment_topic_sync t ON t.guild_id=s.guild_id AND t.forum_channel_id=s.forum_channel_id AND t.thread_id=s.thread_id AND t.active=1
			WHERE s.message_id=? AND s.guild_id=? AND s.forum_channel_id=? AND s.thread_id=? AND s.forum_channel_id=? LIMIT 1`)
			.bind(event.messageId,event.guildId,event.forumChannelId,event.threadId,env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID).first<any>();
		if (!row) {
			const saved = await db.batch([
				db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
				db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
				db.prepare(`INSERT INTO discord_comment_lifecycle_receipts(event_id,message_id,event_kind,outcome,created_at) SELECT ?,?,?,'ignored',unixepoch() WHERE changes()=1 ON CONFLICT(event_id) DO NOTHING`).bind(event.eventId,event.messageId,event.kind),
			]);
			if ((saved[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
			return json({ status: 'ignored', outcome: 'unlinked_message' });
		}
		let outcome: 'updated'|'deleted'|'ignored'|'conflict' = 'ignored';
		let author: any = null;
		if (event.kind === 'message_update' && row.origin === 'discord' && !event.bot && !event.webhook && row.authorId
			&& (!event.authorDiscordId || event.authorDiscordId === row.authorDiscordId) && row.authorDiscordId && row.suspendedAt === null && row.closedAt === null) {
			try {
				await authorize({ collaboratorId: row.authorId, githubUserId: Number(row.githubUserId), githubLogin: row.githubLogin, name: row.name, avatarUrl: row.avatarUrl, sessionHash: '' }, 'collaborate', true);
				author = row.authorId;
				if (row.visibility === 'public' && row.decisionVisibility === 'public' && row.decisionStatus === 'discussion' && row.archivedAt === null) outcome = 'updated';
			} catch (error) { if (!(error instanceof Error && error.message.startsWith('Forbidden:'))) throw error; }
		} else if (event.kind === 'message_delete' && row.archivedAt === null) outcome = 'deleted';
		if (event.kind === 'message_update' && row.origin === 'discord' && outcome === 'updated') {
			const editTime = Math.floor(Date.parse(event.editedAt!) / 1000);
			const siteEditedAtMs = row.siteEditedAt === null ? null : Number(row.siteEditedAt) * (Number(row.siteEditedAt) < 100_000_000_000 ? 1000 : 1);
			if (row.lifecycleState === 'deleted' || (row.discordEditedAt && Date.parse(row.discordEditedAt) >= Date.parse(event.editedAt!)) || (siteEditedAtMs !== null && siteEditedAtMs >= Date.parse(event.editedAt!))) outcome = 'conflict';
			if (outcome !== 'updated') {
				const receiptResult = await db.batch([
					db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
					db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
					db.prepare(`INSERT INTO discord_comment_lifecycle_receipts(event_id,message_id,event_kind,outcome,created_at) SELECT ?,?,?,?,unixepoch() WHERE changes()=1 ON CONFLICT(event_id) DO NOTHING`).bind(event.eventId,event.messageId,event.kind,outcome),
				]);
				if ((receiptResult[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
				return json({ status: outcome, outcome });
			}
			const result = await db.batch([
				db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
				db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
				db.prepare(`UPDATE architecture_comments SET body=?,edited_at=? WHERE id=? AND body=? AND archived_at IS NULL AND visibility='public'
					AND COALESCE((SELECT revision FROM discord_comment_lifecycle WHERE comment_id=?),1)=?
					AND EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND visibility='public' AND status='discussion')
					AND EXISTS(SELECT 1 FROM collaborators c JOIN external_identities x ON x.collaborator_id=c.id WHERE c.id=? AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL AND x.provider='discord' AND x.external_user_id=?)`)
					.bind(event.content!.trim(),editTime,row.commentId,row.body,row.commentId,Number(row.lifecycleRevision ?? 1),row.decisionId,row.authorId,row.authorDiscordId),
				db.prepare(`INSERT INTO discord_comment_lifecycle(comment_id,revision,discord_edited_at,state,updated_at) SELECT ?,2,?,'synced',unixepoch() WHERE changes()=1
					ON CONFLICT(comment_id) DO UPDATE SET revision=discord_comment_lifecycle.revision+1,discord_edited_at=excluded.discord_edited_at,state='synced',updated_at=unixepoch()
					WHERE discord_comment_lifecycle.state<>'deleted' AND (discord_comment_lifecycle.discord_edited_at IS NULL OR discord_comment_lifecycle.discord_edited_at<excluded.discord_edited_at)`)
					.bind(row.commentId,event.editedAt),
				db.prepare(`INSERT INTO architecture_comment_history(id,comment_id,revision,operation,actor_id,source,created_at)
					SELECT ?,?,l.revision,'discord_edited',?,'discord',? FROM discord_comment_lifecycle l WHERE l.comment_id=? AND changes()=1`).bind(crypto.randomUUID(),row.commentId,author,editTime,row.commentId),
					db.prepare(`INSERT INTO discord_comment_lifecycle_receipts(event_id,message_id,event_kind,outcome,created_at)
					SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM architecture_comments WHERE id=? AND body=? AND archived_at IS NULL) THEN 'updated' ELSE 'conflict' END,unixepoch()
					WHERE EXISTS(SELECT 1 FROM discord_comment_request_nonces WHERE nonce=?) ON CONFLICT(event_id) DO NOTHING`).bind(event.eventId,event.messageId,event.kind,row.commentId,event.content!.trim(),nonce),
			]);
			if ((result[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
			const receipt = await db.prepare('SELECT outcome FROM discord_comment_lifecycle_receipts WHERE event_id=?').bind(event.eventId).first<{ outcome: string }>();
			if (!receipt) throw new Error('Lifecycle update was not durably receipted');
			return json({ status: receipt.outcome === 'updated' ? 'updated' : receipt.outcome === 'conflict' ? 'conflict' : 'ignored', outcome: receipt.outcome });
		}
		if (event.kind === 'message_delete' && outcome === 'deleted') {
			const result = await db.batch([
				db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
				db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
				db.prepare(`UPDATE architecture_comments SET body='[deleted]',edited_at=unixepoch(),archived_at=unixepoch() WHERE id=? AND archived_at IS NULL AND body=? AND EXISTS(SELECT 1 FROM discord_comment_sync WHERE comment_id=? AND message_id=?)`).bind(row.commentId,row.body,row.commentId,event.messageId),
				db.prepare(`INSERT INTO discord_comment_lifecycle(comment_id,revision,state,updated_at) SELECT ?,2,'deleted',unixepoch() WHERE changes()=1
					ON CONFLICT(comment_id) DO UPDATE SET revision=discord_comment_lifecycle.revision+1,state='deleted',updated_at=unixepoch()`)
					.bind(row.commentId),
				db.prepare(`INSERT INTO architecture_comment_history(id,comment_id,revision,operation,actor_id,source,created_at) SELECT ?,?,l.revision,'deleted',NULL,'discord',unixepoch() FROM discord_comment_lifecycle l WHERE l.comment_id=? AND changes()=1`).bind(crypto.randomUUID(),row.commentId,row.commentId),
				db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='delivered',lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE comment_id=? AND status IN ('pending','uncertain')`).bind(row.commentId),
				db.prepare(`INSERT INTO discord_comment_lifecycle_receipts(event_id,message_id,event_kind,outcome,created_at) SELECT ?,?,?,'deleted',unixepoch() WHERE EXISTS(SELECT 1 FROM architecture_comments WHERE id=? AND archived_at IS NOT NULL) ON CONFLICT(event_id) DO NOTHING`).bind(event.eventId,event.messageId,event.kind,row.commentId),
			]);
			if ((result[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
			const receipt = await db.prepare('SELECT outcome FROM discord_comment_lifecycle_receipts WHERE event_id=?').bind(event.eventId).first<{ outcome: string }>();
			if (!receipt) throw new Error('Lifecycle deletion was not durably receipted');
			return json({ status: receipt.outcome === 'deleted' ? 'deleted' : 'ignored', outcome: receipt.outcome });
		}
		const saved = await db.batch([
			db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
			db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
			db.prepare(`INSERT INTO discord_comment_lifecycle_receipts(event_id,message_id,event_kind,outcome,created_at) SELECT ?,?,?,?,unixepoch() WHERE changes()=1 ON CONFLICT(event_id) DO NOTHING`).bind(event.eventId,event.messageId,event.kind,outcome),
		]);
		if ((saved[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
		return json({ status: outcome, outcome });
	}
	if (path !== '/api/internal/discord/comments/events') return json({ error: 'Not found' }, 404);
	if (!env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID) return json({ error: 'Discussion forum is not configured' }, 503);
	let event: ReturnType<typeof parseEvent>;
	try { event = parseEvent(body); } catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid event' }, 400); }
	const existing = await db.prepare('SELECT outcome FROM discord_comment_event_receipts WHERE message_id=?').bind(event.messageId).first<{ outcome: string }>();
	if (existing) {
		if (!(await consumeReplayNonce(db, nonce))) return json({ error: 'Request nonce has already been used' }, 409);
		return json({ status: existing.outcome === 'accepted' ? 'duplicate' : 'ignored', outcome: existing.outcome });
	}
	const decision = await db.prepare(`SELECT d.id,d.status,d.visibility,l.guild_id AS guildId,l.channel_id AS forumChannelId,l.thread_id AS threadId
		FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id
		JOIN discord_comment_topic_sync t ON t.guild_id=l.guild_id AND t.forum_channel_id=l.channel_id AND t.thread_id=l.thread_id AND t.active=1
		WHERE l.entity_type='decision' AND l.destination_key='discussions' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.decision_id IS NOT NULL
		AND l.channel_id=? AND CAST(? AS INTEGER)>CAST(t.sync_after_message_id AS INTEGER) LIMIT 1`).bind(event.guildId, event.forumChannelId, event.threadId, env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID,event.messageId).first<any>();
	if (!decision) {
		const outcome = await recordReceipt(db, nonce, event, 'ignored_topic');
		return json({ status: 'ignored', outcome });
	}
	if (decision.visibility !== 'public') {
		const outcome = await recordReceipt(db, nonce, event, 'ignored_private');
		return json({ status: 'ignored', outcome });
	}
	if (decision.status !== 'discussion') {
		const outcome = await recordReceipt(db, nonce, event, 'ignored_closed');
		return json({ status: 'ignored', outcome });
	}
	const author = await db.prepare(`SELECT c.id AS collaboratorId,c.github_user_id AS githubUserId,c.github_login AS githubLogin,c.name,c.avatar_url AS avatarUrl,
		c.suspended_at AS suspendedAt,c.operationally_closed_at AS closedAt FROM external_identities x JOIN collaborators c ON c.id=x.collaborator_id
		WHERE x.provider='discord' AND x.external_user_id=? LIMIT 1`).bind(event.authorDiscordId).first<any>();
	if (!author) {
		const outcome = await recordReceipt(db, nonce, event, 'ignored_unlinked');
		return json({ status: 'ignored', outcome });
	}
	if (author.suspendedAt !== null || author.closedAt !== null) {
		const outcome = await recordReceipt(db, nonce, event, 'ignored_inactive');
		return json({ status: 'ignored', outcome });
	}
	try {
		await authorize({ ...author, sessionHash: '' }, 'collaborate', true);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Forbidden:')) {
			const outcome = await recordReceipt(db, nonce, event, 'ignored_unauthorized');
			return json({ status: 'ignored', outcome });
		}
		throw error;
	}

	const commentId = crypto.randomUUID();
	const results = await db.batch([
		db.prepare('DELETE FROM discord_comment_request_nonces WHERE used_at<unixepoch()-600'),
		db.prepare('INSERT INTO discord_comment_request_nonces(nonce,used_at) VALUES(?,unixepoch()) ON CONFLICT(nonce) DO NOTHING').bind(nonce),
		db.prepare(`INSERT INTO architecture_comments(id,decision_id,author_id,body,visibility,created_at,kind)
			SELECT ?,d.id,?,?, 'public',?,'note' FROM architecture_decisions d JOIN discord_entity_links l ON l.decision_id=d.id
			JOIN collaborators c ON c.id=? JOIN external_identities x ON x.collaborator_id=c.id AND x.provider='discord'
			JOIN discord_comment_topic_sync t ON t.guild_id=l.guild_id AND t.forum_channel_id=l.channel_id AND t.thread_id=l.thread_id AND t.active=1
			WHERE changes()=1 AND d.id=? AND d.visibility='public' AND d.status='discussion' AND l.entity_type='decision' AND l.destination_key='discussions'
			AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND x.external_user_id=? AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL
			AND CAST(? AS INTEGER)>CAST(t.sync_after_message_id AS INTEGER)`)
			.bind(commentId, author.collaboratorId, event.content, event.createdAt, author.collaboratorId, decision.id, event.guildId, event.forumChannelId, event.threadId, event.authorDiscordId,event.messageId),
		db.prepare(`INSERT INTO discord_comment_sync(comment_id,decision_id,guild_id,forum_channel_id,thread_id,message_id,reply_to_message_id,author_collaborator_id,origin,ordinal,revision,sync_state,created_at,updated_at)
			SELECT ?,?,?,?,?,?,?,?,'discord',COALESCE((SELECT MAX(ordinal)+1 FROM discord_comment_sync WHERE decision_id=?),1),1,'synced',unixepoch(),unixepoch() WHERE changes()=1`).bind(commentId, decision.id, event.guildId, event.forumChannelId, event.threadId, event.messageId, event.replyToMessageId, author.collaboratorId, decision.id),
		db.prepare(`INSERT INTO discord_comment_event_receipts(message_id,guild_id,forum_channel_id,thread_id,outcome,created_at)
			SELECT ?,?,?,?,CASE WHEN changes()=1 THEN 'accepted' ELSE 'ignored_closed' END,unixepoch() ON CONFLICT(message_id) DO NOTHING`)
			.bind(event.messageId, event.guildId, event.forumChannelId, event.threadId),
	]);
	if ((results[1]?.meta.changes ?? 0) !== 1) return json({ error: 'Request nonce has already been used' }, 409);
	if ((results[2]?.meta.changes ?? 0) === 1) return json({ status: 'accepted', commentId });
	const receipt = await db.prepare('SELECT outcome FROM discord_comment_event_receipts WHERE message_id=?').bind(event.messageId).first<{ outcome: string }>();
	if (!receipt) throw new Error('Comment write did not produce an idempotency receipt');
	return json({ status: receipt.outcome === 'accepted' ? 'duplicate' : 'ignored', outcome: receipt.outcome });
}

type OutboxEnv = CommentSyncEnv & { DISCORD_BOT_TOKEN?: string };
type OutboundIdentity = { collaboratorId: string; githubUserId: number; githubLogin: string; name: string; avatarUrl: string | null; sessionHash: string };
type OutboundAuthorizationBudget = { limit: number; used: number };
type OutboundAuthorization = (identity: OutboundIdentity, capability: 'collaborate', refresh: boolean, budget: OutboundAuthorizationBudget) => Promise<unknown>;

function commentCorrelation(decisionId: string, commentId: string) {
	return correlationIconUrl({ kind: 'event', entityType: 'decision', entityId: decisionId, revision: '1', sourceId: commentId, event: 'comment_posted' });
}

function commentRevisionCorrelation(decisionId: string, commentId: string, revision: number) {
	return correlationIconUrl({ kind: 'event', entityType: 'decision', entityId: decisionId, revision: String(revision), sourceId: commentId, event: 'comment_posted' });
}

export async function processDiscordCommentLifecycleOne(db: D1Database, env: OutboxEnv, authorize: OutboundAuthorization, requestBudget: number) {
	if (env.M4_COMMENT_SYNC_ENABLED !== 'true' || env.ARCHITECTURE_DELIBERATION_ENABLED !== 'true') return { processed: false, reason: 'disabled', requests: 0 };
	if (requestBudget < 3) return { processed: false, reason: 'request_budget', requests: 0 };
	if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_APPLICATION_ID || !env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID) return { processed: false, reason: 'configuration', requests: 0 };
	const row = await db.prepare(`SELECT o.comment_id AS commentId,o.operation,o.revision,o.status,s.message_id AS messageId,s.decision_id AS decisionId,s.guild_id AS guildId,
		s.forum_channel_id AS forumChannelId,s.thread_id AS threadId,s.origin,c.body,c.visibility,c.author_id AS authorId,p.github_user_id AS githubUserId,p.github_login AS githubLogin,
		p.name AS authorName,p.avatar_url AS avatarUrl,p.suspended_at AS authorSuspendedAt,p.operationally_closed_at AS authorClosedAt,
		d.visibility AS decisionVisibility,d.status AS decisionStatus,l.guild_id AS linkedGuildId,l.channel_id AS linkedForumId,l.thread_id AS linkedThreadId,
		COALESCE(cl.revision,1) AS currentRevision,c.archived_at AS archivedAt,o.lease_until AS leaseUntil
		FROM discord_comment_lifecycle_outbox o JOIN discord_comment_sync s ON s.comment_id=o.comment_id JOIN architecture_comments c ON c.id=o.comment_id
		JOIN architecture_decisions d ON d.id=s.decision_id JOIN collaborators p ON p.id=c.author_id LEFT JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id
		LEFT JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=s.decision_id AND l.destination_key='discussions'
		WHERE s.message_id IS NOT NULL AND ((o.status IN ('pending','uncertain') AND o.next_attempt_at<=unixepoch()) OR (o.status='processing' AND o.lease_until<=unixepoch())) ORDER BY o.updated_at,o.comment_id LIMIT 1`).first<any>();
	if (!row) return { processed: false, reason: 'empty', requests: 0 };
	if (row.operation === 'delete' && !row.messageId) return { processed: false, reason: 'awaiting_message_id', requests: 0 };
	if (row.origin !== 'site' || !row.messageId || row.guildId !== row.linkedGuildId || row.forumChannelId !== row.linkedForumId || row.threadId !== row.linkedThreadId
		|| row.forumChannelId !== env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID || row.visibility !== 'public' || row.decisionVisibility !== 'public'
		|| !Number.isSafeInteger(Number(row.githubUserId)) || Number(row.githubUserId) <= 0 || !row.githubLogin || row.authorSuspendedAt !== null || row.authorClosedAt !== null
		|| (row.operation === 'edit' && (row.archivedAt !== null || row.decisionStatus !== 'discussion' || Number(row.revision) !== Number(row.currentRevision)))) {
		await db.batch([
			db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='blocked',last_error='destination_mismatch',lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE comment_id=? AND (status IN ('pending','uncertain') OR (status='processing' AND lease_until<=unixepoch()))`).bind(row.commentId),
			db.prepare(`UPDATE discord_comment_lifecycle SET state='blocked',updated_at=unixepoch() WHERE comment_id=? AND revision=? AND state<>'deleted'`).bind(row.commentId,row.revision),
		]);
		return { processed: true, reason: 'blocked', requests: 0 };
	}
	const budget = { limit: requestBudget, used: 0 };
	try {
		await authorize({ collaboratorId: row.authorId, githubUserId: Number(row.githubUserId), githubLogin: row.githubLogin, name: row.authorName, avatarUrl: row.avatarUrl, sessionHash: '' }, 'collaborate', true, budget);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Forbidden:')) {
			await db.batch([
				db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='blocked',last_error='authorization_revoked',lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE comment_id=? AND (status IN ('pending','uncertain') OR (status='processing' AND lease_until<=unixepoch()))`).bind(row.commentId),
				db.prepare(`UPDATE discord_comment_lifecycle SET state='blocked',updated_at=unixepoch() WHERE comment_id=? AND revision=? AND state<>'deleted'`).bind(row.commentId,row.revision),
			]);
			return { processed: true, reason: 'authorization_revoked', requests: budget.used };
		}
		await db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='pending',next_attempt_at=unixepoch()+60,last_error='authorization_unavailable',lease_token=NULL,lease_until=NULL,updated_at=unixepoch() WHERE comment_id=? AND (status IN ('pending','uncertain') OR (status='processing' AND lease_until<=unixepoch()))`).bind(row.commentId).run();
		return { processed: false, reason: 'authorization_unavailable', requests: budget.used };
	}
	if (requestBudget - budget.used < 1) return { processed: false, reason: 'request_budget', requests: budget.used };
	const lease = crypto.randomUUID();
	const claimed = await db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='processing',lease_token=?,lease_until=unixepoch()+120,attempts=attempts+1,updated_at=unixepoch()
		WHERE comment_id=? AND operation=? AND revision=? AND ((status IN ('pending','uncertain') AND next_attempt_at<=unixepoch()) OR (status='processing' AND lease_until<=unixepoch()))`).bind(lease,row.commentId,row.operation,row.revision).run();
	if (claimed.meta.changes !== 1) return { processed: false, reason: 'claim_race', requests: budget.used };
	const client = new DiscordClient({ token: env.DISCORD_BOT_TOKEN, fetcher: env.discord_api ? (input, init) => env.discord_api!.fetch(new Request(input, init)) : (input, init) => fetch(input, init), maxRetries: 0, executionContext: 'worker-scheduled' });
	const finish = async (status: 'pending'|'delivered'|'blocked'|'uncertain', lastError: string|null = null, delaySeconds = 0) => db.batch([
		db.prepare(`UPDATE discord_comment_lifecycle SET state=? WHERE comment_id=? AND revision=? AND state<>'deleted' AND ?='edit'
			AND EXISTS(SELECT 1 FROM discord_comment_lifecycle_outbox WHERE comment_id=? AND status='processing' AND lease_token=?)`)
			.bind(status === 'delivered' ? 'synced' : status,row.commentId,row.revision,row.operation,row.commentId,lease),
		db.prepare(`UPDATE discord_comment_lifecycle_outbox SET
			status=CASE WHEN revision>? THEN 'pending' ELSE ? END,
			last_error=CASE WHEN revision>? THEN NULL ELSE ? END,
			next_attempt_at=unixepoch()+CASE WHEN revision>? THEN 0 ELSE ? END,
			lease_token=NULL,lease_until=NULL,updated_at=unixepoch()
			WHERE comment_id=? AND status='processing' AND lease_token=?`)
			.bind(row.revision,status,row.revision,lastError,row.revision,delaySeconds,row.commentId,lease),
	]);
	let discordRequests = 0, discordOperation = row.operation === 'delete' ? 'delete_message' : 'edit_message';
	let discordStartedAt = performance.now();
	try {
		// A site-origin message ID is recorded only after the POST response proves the exact bot author and thread.
		// Revalidate that immutable mapping and current D1 authorization above; mutate only that known message ID.
		if (row.operation === 'delete') {
			discordRequests++;
			discordStartedAt = performance.now();
			try { await client.delete(`/channels/${row.threadId}/messages/${row.messageId}`); }
			catch (error) {
				if (error instanceof DiscordApiError && error.status === 404 && error.discordCode === 10008) { await finish('delivered'); return { processed: true, reason: 'already_deleted', requests: budget.used + 1, discordDurationMs: Math.round(performance.now() - discordStartedAt) }; }
				throw error;
			}
			await finish('delivered'); return { processed: true, reason: 'deleted', requests: budget.used + 1, discordDurationMs: Math.round(performance.now() - discordStartedAt) };
		}
		const latest = await db.prepare(`SELECT c.body,cl.revision FROM architecture_comments c JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id
			JOIN architecture_decisions d ON d.id=c.decision_id WHERE c.id=? AND c.archived_at IS NULL AND c.visibility='public' AND d.visibility='public' AND d.status='discussion'`).bind(row.commentId).first<any>();
		if (!latest) { await finish('blocked','destination_mismatch'); return { processed: true, reason: 'comment_no_longer_public', requests: budget.used + 1 };
		}
		const footer = commentRevisionCorrelation(row.decisionId,row.commentId,Number(latest.revision));
		discordRequests++;
		discordStartedAt = performance.now();
		const edited = await client.patch<any>(`/channels/${row.threadId}/messages/${row.messageId}`, { embeds: [{
			author: { name: `Architecture comment by ${String(row.githubLogin).slice(0, 200)}` }, description: latest.body,
			footer: { text: 'RustKore Architecture Workspace', icon_url: footer },
		}], allowed_mentions: { parse: [], users: [], roles: [], replied_user: false } });
		if (!edited || edited.id !== row.messageId || edited.channel_id !== row.threadId || edited.author?.id !== env.DISCORD_APPLICATION_ID || edited.author?.bot !== true || edited.webhook_id) throw new DiscordRequestUncertainError(`/channels/${row.threadId}/messages/${row.messageId}`);
		await finish('delivered'); return { processed: true, reason: 'edited', requests: budget.used + 1, discordDurationMs: Math.round(performance.now() - discordStartedAt) };
	} catch (error) {
		if (error instanceof DiscordApiError && error.status === 429) { await finish('pending','rate_limited',Math.ceil((error.retryAfterMs ?? 60_000)/1000)); return { processed: true, reason: 'rate_limited', requests: budget.used + discordRequests, discordDurationMs: Math.round(performance.now() - discordStartedAt) }; }
		if (error instanceof DiscordApiError && error.status >= 400 && error.status < 500) { await finish('blocked','upstream_rejected'); return { processed: true, reason: 'upstream_rejected', requests: budget.used + discordRequests, discordDurationMs: Math.round(performance.now() - discordStartedAt) }; }
		const errorCategory = error instanceof DiscordRequestUncertainError
			? error.status ? `discord_http_uncertain_${error.status}` : error.failure === 'network' ? `discord_network_uncertain${error.transportCode ? `_${error.transportCode}` : ''}` : error.failure === 'invalid_json' ? 'discord_invalid_response' : 'discord_write_uncertain'
			: error instanceof DiscordApiError ? `discord_http_${error.status}`
			: error instanceof Error && error.message.startsWith('Network request to ') ? 'discord_network'
			: error instanceof Error ? 'internal_error' : 'unknown_error';
		await finish('uncertain','upstream_uncertain',60); return { processed: true, reason: 'uncertain', requests: budget.used + discordRequests, errorCategory, errorOperation: discordOperation,
			discordDurationMs: Math.round(performance.now() - discordStartedAt),
			...(error instanceof DiscordRequestUncertainError && error.diagnostic ? { diagnostic: error.diagnostic } : {}) };
	}
}

async function reconcileUncertainComment(db: D1Database, client: DiscordClient, row: any, applicationId: string, pageBudget: number) {
	const channel = await client.get<any>(`/channels/${row.threadId}`);
	if (channel.id !== row.threadId || channel.guild_id !== row.guildId || channel.parent_id !== row.forumChannelId || channel.type !== 11) return { status: 'invalid_context' as const, requests: 1 };
	let beforeId: string | null = row.reconcileBeforeId ?? null;
	let candidateId: string | null = row.reconcileCandidateMessageId ?? null;
	const finish = async (messageId: string) => {
		const saved = await db.batch([
			db.prepare(`UPDATE discord_comment_sync SET message_id=?,sync_state='synced',updated_at=unixepoch() WHERE comment_id=? AND origin='site' AND message_id IS NULL AND sync_state='uncertain'`).bind(messageId, row.commentId),
			db.prepare(`UPDATE discord_comment_outbox SET status='delivered',delivered_at=unixepoch(),updated_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_before_id=NULL,reconcile_candidate_message_id=NULL WHERE id=? AND status='uncertain'
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=? AND s.message_id=? AND s.sync_state='synced')`).bind(row.id,row.commentId,messageId),
			db.prepare(`INSERT INTO discord_comment_lifecycle_outbox(comment_id,operation,revision,status,next_attempt_at,updated_at)
				SELECT c.id,CASE WHEN c.archived_at IS NOT NULL THEN 'delete' ELSE 'edit' END,COALESCE(cl.revision,1),'pending',unixepoch(),unixepoch()
				FROM architecture_comments c LEFT JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id
				WHERE c.id=? AND (c.archived_at IS NOT NULL OR COALESCE(cl.revision,1)>?)
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=c.id AND s.message_id=? AND s.sync_state='synced')
				ON CONFLICT(comment_id) DO NOTHING`).bind(row.commentId,Number(row.commentRevision ?? 1),messageId),
			db.prepare(`UPDATE discord_comment_lifecycle SET state='synced',updated_at=unixepoch()
				WHERE comment_id=? AND revision=? AND state='pending'
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=? AND s.message_id=? AND s.sync_state='synced')`)
				.bind(row.commentId,Number(row.commentRevision ?? 1),row.commentId,messageId),
		]);
		return (saved[0]?.meta.changes ?? 0) === 1 && (saved[1]?.meta.changes ?? 0) === 1;
	};
	const pageCount = Math.max(1, Math.min(3, pageBudget));
	for (let page = 0; page < pageCount; page++) {
		const query = new URLSearchParams({ limit: '100' });
		if (beforeId) query.set('before', beforeId);
		const messages = await client.get<any[]>(`/channels/${row.threadId}/messages?${query}`);
		if (!Array.isArray(messages)) return { status: 'incomplete' as const, nextBeforeId: beforeId, requests: page + 2 };
		if (messages.some((message) => !SNOWFLAKE.test(message.id ?? '') || message.channel_id !== row.threadId)) return { status: 'invalid_context' as const, requests: page + 2 };
		for (let index = 1; index < messages.length; index++) if (BigInt(messages[index - 1].id) <= BigInt(messages[index].id)) return { status: 'incomplete' as const, nextBeforeId: beforeId, requests: page + 2 };
		if (beforeId && messages.length > 0 && BigInt(messages[0].id) >= BigInt(beforeId)) return { status: 'incomplete' as const, nextBeforeId: beforeId, requests: page + 2 };
		const matches = messages.filter((message) => {
			if (message.author?.id !== applicationId || message.author?.bot !== true || message.webhook_id) return false;
			const value = parseCorrelationIconUrl(message.embeds?.[0]?.footer?.icon_url);
			return value.state === 'valid' && value.value.kind === 'event' && value.value.entityType === 'decision'
				&& value.value.event === 'comment_posted' && value.value.revision === '1'
				&& value.value.entityId === row.decisionId && value.value.sourceId === row.commentId;
		});
		if (matches.length > 1) return { status: 'ambiguous' as const, requests: page + 2 };
		if (matches.length === 1) {
			if (candidateId && candidateId !== matches[0].id) return { status: 'ambiguous' as const, requests: page + 2 };
			candidateId = matches[0].id;
		}
		if (messages.length < 100) {
			if (!candidateId) return { status: 'absent' as const, requests: page + 2 };
			const saved = await finish(candidateId);
			return { status: saved ? 'found' as const : 'ambiguous' as const, requests: page + 2 };
		}
		beforeId = messages[messages.length - 1].id;
		await db.prepare(`UPDATE discord_comment_outbox SET reconcile_before_id=?,reconcile_candidate_message_id=?,updated_at=unixepoch() WHERE id=? AND status='uncertain'`)
			.bind(beforeId,candidateId,row.id).run();
	}
	return { status: 'incomplete' as const, nextBeforeId: beforeId, requests: pageCount + 1 };
}

async function processDiscordCommentOne(db: D1Database, env: OutboxEnv, authorize: OutboundAuthorization, requestBudget: number) {
	if ((env.M4_COMMENT_SYNC_ENABLED !== 'true' || env.ARCHITECTURE_DELIBERATION_ENABLED !== 'true')) return { processed: false, reason: 'disabled', requests: 0 };
	if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_APPLICATION_ID || !env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID) return { processed: false, reason: 'configuration', requests: 0 };
	const fetcher: typeof fetch = (input, init) => env.discord_api ? env.discord_api.fetch(new Request(input, init)) : fetch(input, init);
	const client = new DiscordClient({ token: env.DISCORD_BOT_TOKEN, fetcher, maxRetries: 0 });
	const row = await db.prepare(`SELECT o.id,o.comment_id AS commentId,o.decision_id AS decisionId,o.guild_id AS guildId,o.forum_channel_id AS forumChannelId,o.thread_id AS threadId,o.status,
		o.reconcile_before_id AS reconcileBeforeId,o.reconcile_candidate_message_id AS reconcileCandidateMessageId,
		c.body,c.visibility,c.archived_at AS archivedAt,c.author_id AS authorId,p.github_user_id AS githubUserId,p.github_login AS githubLogin,p.name AS authorName,p.avatar_url AS avatarUrl,p.suspended_at AS authorSuspendedAt,p.operationally_closed_at AS authorClosedAt,d.status AS decisionStatus,d.visibility AS decisionVisibility,
		l.guild_id AS linkedGuildId,l.channel_id AS linkedForumId,l.thread_id AS linkedThreadId,COALESCE(cl.revision,1) AS commentRevision,
		EXISTS(SELECT 1 FROM discord_comment_lifecycle_outbox lo WHERE lo.comment_id=c.id AND lo.operation='delete' AND lo.status IN ('pending','processing','uncertain')) AS deletePending
		FROM discord_comment_outbox o JOIN architecture_comments c ON c.id=o.comment_id
		JOIN architecture_decisions d ON d.id=o.decision_id LEFT JOIN collaborators p ON p.id=c.author_id
		LEFT JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id
		LEFT JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=o.decision_id AND l.destination_key='discussions'
		WHERE ((o.status='uncertain' AND o.next_attempt_at<=unixepoch()) OR (o.status='pending' AND o.next_attempt_at<=unixepoch()) OR (o.status='processing' AND o.lease_until<=unixepoch()) OR (o.status='awaiting_topic' AND l.thread_id IS NOT NULL AND d.visibility='public' AND d.status='discussion'))
		AND (o.status='awaiting_topic' OR (o.status='uncertain' AND ?>=9) OR (o.status<>'uncertain' AND o.status<>'awaiting_topic' AND ?>=8))
		AND NOT EXISTS(SELECT 1 FROM discord_comment_outbox older JOIN discord_comment_sync older_sync ON older_sync.comment_id=older.comment_id
			JOIN discord_comment_sync current_sync ON current_sync.comment_id=o.comment_id WHERE older.decision_id=o.decision_id AND older_sync.ordinal<current_sync.ordinal AND older.status NOT IN ('delivered','blocked'))
		ORDER BY CASE WHEN o.status='uncertain' THEN 1 ELSE 0 END,o.created_at,o.id LIMIT 1`).bind(requestBudget,requestBudget).first<any>();
	if (!row) return { processed: false, reason: 'empty', requests: 0 };
	if (row.status === 'awaiting_topic' && !row.linkedThreadId) return { processed: false, reason: 'awaiting_topic', requests: 0 };
	if (row.status === 'awaiting_topic' && row.linkedThreadId) {
		const activated = await db.batch([
			db.prepare(`UPDATE discord_comment_sync SET guild_id=?,forum_channel_id=?,thread_id=?,sync_state='pending',updated_at=unixepoch() WHERE comment_id=? AND sync_state='awaiting_topic' AND thread_id IS NULL`).bind(row.linkedGuildId,row.linkedForumId,row.linkedThreadId,row.commentId),
			db.prepare(`UPDATE discord_comment_outbox SET guild_id=?,forum_channel_id=?,thread_id=?,status='pending',updated_at=unixepoch() WHERE id=? AND status='awaiting_topic' AND EXISTS(SELECT 1 FROM discord_comment_sync WHERE comment_id=? AND thread_id=?)`).bind(row.linkedGuildId,row.linkedForumId,row.linkedThreadId,row.id,row.commentId,row.linkedThreadId),
		]);
		if ((activated[1]?.meta.changes ?? 0) !== 1) return { processed: false, reason: 'topic_activation_race', requests: 0 };
		return { processed: true, reason: 'topic_activated', requests: 0 };
	}
	if (row.visibility !== 'public' || (row.archivedAt !== null && !(row.status === 'uncertain' && row.deletePending)) || row.decisionVisibility !== 'public' || row.decisionStatus !== 'discussion' || row.authorSuspendedAt !== null || row.authorClosedAt !== null
		|| !Number.isSafeInteger(Number(row.githubUserId)) || Number(row.githubUserId) <= 0 || !row.githubLogin
		|| row.linkedGuildId !== row.guildId || row.linkedForumId !== row.forumChannelId || row.linkedThreadId !== row.threadId
		|| row.forumChannelId !== env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID || !row.githubLogin) {
		await db.batch([
			db.prepare(`UPDATE discord_comment_outbox SET status='blocked',last_error_code='destination_mismatch',updated_at=unixepoch(),lease_token=NULL,lease_until=NULL WHERE id=? AND status IN ('pending','processing','uncertain')`).bind(row.id),
			db.prepare(`UPDATE discord_comment_sync SET sync_state='blocked',updated_at=unixepoch() WHERE comment_id=? AND message_id IS NULL`).bind(row.commentId),
			db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='delivered',last_error=NULL,updated_at=unixepoch() WHERE comment_id=? AND operation='delete' AND status='pending' AND ?=1 AND NOT EXISTS(SELECT 1 FROM discord_comment_sync WHERE comment_id=? AND message_id IS NOT NULL)`).bind(row.commentId,row.archivedAt === null ? 0 : 1,row.commentId),
		]);
		return { processed: true, reason: 'blocked', requests: 0 };
	}
	const authorizationBudget = { limit: requestBudget, used: 0 };
	try {
		await authorize({ collaboratorId: row.authorId, githubUserId: Number(row.githubUserId), githubLogin: row.githubLogin, name: row.authorName, avatarUrl: row.avatarUrl, sessionHash: '' }, 'collaborate', true, authorizationBudget);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith('Forbidden:')) {
			await db.batch([
				db.prepare(`UPDATE discord_comment_outbox SET status='blocked',last_error_code='authorization_revoked',updated_at=unixepoch(),lease_token=NULL,lease_until=NULL WHERE id=? AND status IN ('pending','processing','uncertain')`).bind(row.id),
				db.prepare(`UPDATE discord_comment_sync SET sync_state='blocked',updated_at=unixepoch() WHERE comment_id=? AND message_id IS NULL`).bind(row.commentId),
				db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='delivered',last_error=NULL,updated_at=unixepoch() WHERE comment_id=? AND operation='delete' AND status='pending' AND ?=1 AND NOT EXISTS(SELECT 1 FROM discord_comment_sync WHERE comment_id=? AND message_id IS NOT NULL)`).bind(row.commentId,row.archivedAt === null ? 0 : 1,row.commentId),
			]);
			return { processed: true, reason: 'authorization_revoked', requests: authorizationBudget.used };
		}
		await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+60,last_error_code='authorization_unavailable',updated_at=unixepoch() WHERE id=? AND status IN ('pending','uncertain')`).bind(row.id).run();
		return { processed: false, reason: 'authorization_unavailable', requests: authorizationBudget.used };
	}
	const discordRequestBudget = requestBudget - authorizationBudget.used;
	if (row.status === 'uncertain') {
		if (discordRequestBudget < 2) return { processed: false, reason: 'request_budget', requests: authorizationBudget.used };
		try {
			const result = await reconcileUncertainComment(db, client, row, env.DISCORD_APPLICATION_ID, discordRequestBudget - 1);
			if (result.status === 'absent') {
				await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+300,last_error_code='search_absent',reconcile_before_id=NULL,updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id).run();
				return { processed: true, reason: 'absence_observed_no_republish', requests: authorizationBudget.used + result.requests };
			}
			if (result.status === 'incomplete') {
				await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+60,last_error_code='search_incomplete',reconcile_before_id=?,updated_at=unixepoch() WHERE id=? AND status='uncertain'`)
					.bind(result.nextBeforeId ?? null, row.id).run();
				return { processed: true, reason: 'search_incomplete', requests: authorizationBudget.used + result.requests };
			}
			if (result.status === 'ambiguous' || result.status === 'invalid_context') {
				await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+300,last_error_code=?,updated_at=unixepoch() WHERE id=? AND status='uncertain'`)
					.bind(result.status === 'ambiguous' ? 'search_ambiguous' : 'destination_mismatch', row.id).run();
				return { processed: true, reason: result.status, requests: authorizationBudget.used + result.requests };
			}
			return { processed: true, reason: 'reconciled', requests: authorizationBudget.used + result.requests };
		} catch (error) {
			await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+60,last_error_code='search_incomplete',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id).run();
			return { processed: true, reason: error instanceof DiscordApiError && error.status === 404 ? 'topic_missing_uncertain' : 'reconcile_unavailable', requests: requestBudget };
		}
	}
	if (discordRequestBudget < 1) return { processed: false, reason: 'request_budget', requests: authorizationBudget.used };
	const lease = crypto.randomUUID();
	const claimed = await db.prepare(`UPDATE discord_comment_outbox SET status='processing',lease_token=?,lease_until=unixepoch()+120,attempts=attempts+1,updated_at=unixepoch()
		WHERE id=? AND ((status='pending' AND next_attempt_at<=unixepoch()) OR (status='processing' AND lease_until<=unixepoch()))`).bind(lease,row.id).run();
	if (claimed.meta.changes !== 1) return { processed: false, reason: 'claim_race', requests: 0 };
	const uncertain = await db.batch([
		db.prepare(`UPDATE discord_comment_outbox SET status='uncertain',lease_token=NULL,lease_until=NULL,last_error_code='upstream_uncertain',updated_at=unixepoch() WHERE id=? AND status='processing' AND lease_token=?`).bind(row.id,lease),
		db.prepare(`UPDATE discord_comment_sync SET sync_state='uncertain',updated_at=unixepoch() WHERE comment_id=? AND origin='site' AND message_id IS NULL`).bind(row.commentId),
	]);
	if ((uncertain[0]?.meta.changes ?? 0) !== 1) return { processed: false, reason: 'claim_lost', requests: 0 };
	const stillAuthorized = await db.prepare(`SELECT 1 FROM architecture_comments c JOIN architecture_decisions d ON d.id=c.decision_id
		JOIN collaborators p ON p.id=c.author_id JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=d.id AND l.destination_key='discussions'
		WHERE c.id=? AND c.archived_at IS NULL AND c.visibility='public' AND d.visibility='public' AND d.status='discussion' AND p.suspended_at IS NULL AND p.operationally_closed_at IS NULL
		AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.channel_id=? LIMIT 1`)
		.bind(row.commentId,row.guildId,row.forumChannelId,row.threadId,env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID).first();
	if (!stillAuthorized) {
		await db.batch([
			db.prepare(`UPDATE discord_comment_outbox SET status='blocked',last_error_code='destination_changed',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id),
			db.prepare(`UPDATE discord_comment_sync SET sync_state='blocked',updated_at=unixepoch() WHERE comment_id=? AND message_id IS NULL`).bind(row.commentId),
			db.prepare(`UPDATE discord_comment_lifecycle_outbox SET status='delivered',last_error=NULL,lease_token=NULL,lease_until=NULL,updated_at=unixepoch()
				WHERE comment_id=? AND operation='delete' AND status='pending' AND NOT EXISTS(SELECT 1 FROM discord_comment_sync WHERE comment_id=? AND message_id IS NOT NULL)`).bind(row.commentId,row.commentId),
		]);
		return { processed: true, reason: 'authorization_changed', requests: authorizationBudget.used };
	}
	try {
		const message = await client.post<any>(`/channels/${row.threadId}/messages`, {
			embeds: [{
				author: { name: `Architecture comment by ${String(row.githubLogin).slice(0, 200)}` },
				description: row.body,
				footer: { text: 'RustKore Architecture Workspace', icon_url: commentCorrelation(row.decisionId,row.commentId) },
			}],
			allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
		});
		if (!message || !SNOWFLAKE.test(message.id ?? '') || message.channel_id !== row.threadId || message.author?.id !== env.DISCORD_APPLICATION_ID || message.author?.bot !== true || message.webhook_id) throw new DiscordRequestUncertainError(`/channels/${row.threadId}/messages`);
	const saved = await db.batch([
			db.prepare(`UPDATE discord_comment_sync SET message_id=?,sync_state='synced',updated_at=unixepoch() WHERE comment_id=? AND origin='site' AND message_id IS NULL AND sync_state='uncertain'`).bind(message.id,row.commentId),
			db.prepare(`UPDATE discord_comment_outbox SET status='delivered',delivered_at=unixepoch(),updated_at=unixepoch(),last_error_code=NULL WHERE id=? AND status='uncertain'
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=? AND s.message_id=? AND s.sync_state='synced')`).bind(row.id,row.commentId,message.id),
			db.prepare(`INSERT INTO discord_comment_lifecycle_outbox(comment_id,operation,revision,status,next_attempt_at,updated_at)
				SELECT c.id,CASE WHEN c.archived_at IS NOT NULL THEN 'delete' ELSE 'edit' END,COALESCE(cl.revision,1),'pending',unixepoch(),unixepoch()
				FROM architecture_comments c LEFT JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id
				WHERE c.id=? AND (c.archived_at IS NOT NULL OR COALESCE(cl.revision,1)>?)
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=c.id AND s.message_id=? AND s.sync_state='synced')
				ON CONFLICT(comment_id) DO NOTHING`).bind(row.commentId,Number(row.commentRevision ?? 1),message.id),
			db.prepare(`UPDATE discord_comment_lifecycle SET state='synced',updated_at=unixepoch()
				WHERE comment_id=? AND revision=? AND state='pending'
				AND EXISTS(SELECT 1 FROM discord_comment_sync s WHERE s.comment_id=? AND s.message_id=? AND s.sync_state='synced')`)
				.bind(row.commentId,Number(row.commentRevision ?? 1),row.commentId,message.id),
		]);
		if ((saved[0]?.meta.changes ?? 0) !== 1 || (saved[1]?.meta.changes ?? 0) !== 1) {
			await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+60,last_error_code='storage',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id).run();
			return { processed: true, reason: 'storage_uncertain', requests: authorizationBudget.used + 1 };
		}
		return { processed: true, reason: 'published', requests: authorizationBudget.used + 1 };
	} catch (error) {
		if (error instanceof DiscordApiError && error.status === 429 && error.retryAfterMs !== undefined) {
			await db.batch([
				db.prepare(`UPDATE discord_comment_outbox SET status='pending',next_attempt_at=unixepoch()+?,last_error_code='rate_limited',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(Math.ceil(error.retryAfterMs/1000),row.id),
				db.prepare(`UPDATE discord_comment_sync SET sync_state='pending',updated_at=unixepoch() WHERE comment_id=? AND message_id IS NULL`).bind(row.commentId),
			]);
			return { processed: true, reason: 'rate_limited', requests: authorizationBudget.used + 1 };
		}
		if (error instanceof DiscordApiError && error.status >= 400 && error.status < 500) {
			await db.batch([
				db.prepare(`UPDATE discord_comment_outbox SET status='blocked',last_error_code='upstream_rejected',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id),
				db.prepare(`UPDATE discord_comment_sync SET sync_state='blocked',updated_at=unixepoch() WHERE comment_id=? AND message_id IS NULL`).bind(row.commentId),
			]);
			return { processed: true, reason: 'rejected', requests: authorizationBudget.used + 1 };
		}
		await db.prepare(`UPDATE discord_comment_outbox SET next_attempt_at=unixepoch()+60,last_error_code='upstream_uncertain',updated_at=unixepoch() WHERE id=? AND status='uncertain'`).bind(row.id).run();
		return { processed: true, reason: error instanceof DiscordRequestUncertainError ? 'uncertain' : 'send_uncertain', requests: authorizationBudget.used + 1 };
	}
}

export async function processDiscordCommentBatch(
	db: D1Database,
	env: OutboxEnv,
	authorize: OutboundAuthorization,
	options: { maxRequests?: number; maxItems?: number; wallDeadline?: number } = {},
) {
	const maxRequests = Math.max(0, Math.min(36, options.maxRequests ?? 36));
	const maxItems = Math.max(0, Math.min(4, options.maxItems ?? 4));
	const outcomes: string[] = [];
	let requests = 0;
	let itemsChecked = 0;
	for (let item = 0; item < maxItems && requests < maxRequests; item++) {
		if (options.wallDeadline !== undefined && performance.now() >= options.wallDeadline) break;
		itemsChecked++;
		const result = await processDiscordCommentOne(db, env, authorize, maxRequests - requests);
		requests += result.requests;
		if (result.reason !== 'empty') outcomes.push(result.reason);
		if (!result.processed) break;
	}
	return { processed: outcomes.length > 0, reason: outcomes.at(-1) ?? 'empty', outcomes, requests, itemsChecked };
}
