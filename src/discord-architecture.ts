import { ArchitectureValidationError, architectureApi } from './architecture.js';
import { consumeDiscordReplayNonce, readDiscordInternalBody, verifyDiscordInternalRequest } from './discord-comment-sync.js';

type Env = {
	rustkore_db: D1Database;
	M4_ARCHITECTURE_COMMANDS_ENABLED?: string;
	DISCORD_SYNC_HMAC_SECRET?: string;
	DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID?: string;
	M4_ARCHITECTURE_GUILD_ID?: string;
	DISCORD_EVENT_DELIVERY_ENABLED?: string;
	M4_COMMENT_SYNC_ENABLED?: string;
	GITHUB_API_TOKEN?: string;
	GITHUB_REPOSITORY?: string;
	GITHUB_REPOSITORY_ID?: string;
	github_api?: { fetch(request: Request): Promise<Response> };
};
type Authority = (identity: any, capability: 'collaborate' | 'review' | 'maintain', refresh?: boolean) => Promise<unknown>;
type Input = {
	interactionId: string;
	discordUserId: string;
	guildId: string;
	channelId: string;
	operation: string;
	decisionId?: string;
	expectedRevision?: number;
	data?: Record<string, unknown>;
};
const snowflake = /^\d{17,20}$/;
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });

function parseInput(value: unknown): Input {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid interaction');
	const input = value as Record<string, any>;
	for (const field of ['interactionId', 'discordUserId', 'guildId', 'channelId'])
		if (typeof input[field] !== 'string' || !snowflake.test(input[field])) throw new Error('Invalid interaction identity');
	if (!['create', 'view', 'search', 'edit', 'alternative'].includes(input.operation)) throw new Error('Unsupported architecture operation');
	if (
		input.data !== undefined &&
		(!input.data || typeof input.data !== 'object' || Array.isArray(input.data) || JSON.stringify(input.data).length > 24_000)
	)
		throw new Error('Invalid operation data');
	if (input.decisionId !== undefined && (typeof input.decisionId !== 'string' || !/^decision-[0-9a-f-]{36}$/i.test(input.decisionId)))
		throw new Error('Invalid decision reference');
	if (input.expectedRevision !== undefined && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1))
		throw new Error('Invalid revision');
	return input as Input;
}

export async function discordArchitectureApi(request: Request, env: Env, authorize: Authority) {
	const path = new URL(request.url).pathname;
	if (!path.startsWith('/api/internal/discord/architecture/')) return null;
	if (request.method !== 'POST' || env.M4_ARCHITECTURE_COMMANDS_ENABLED !== 'true')
		return json({ error: 'Discord architecture commands are disabled' }, 404);
	if (!env.DISCORD_SYNC_HMAC_SECRET || env.DISCORD_SYNC_HMAC_SECRET.length < 32)
		return json({ error: 'Internal Discord authentication is unavailable' }, 503);
	const raw = await readDiscordInternalBody(request, 32 * 1024);
	if (raw === null) return json({ error: 'Request body exceeds the size limit or is invalid UTF-8' }, 413);
	if (!(await verifyDiscordInternalRequest(request, raw, env.DISCORD_SYNC_HMAC_SECRET)))
		return json({ error: 'Invalid internal request authentication' }, 401);
	const nonce = request.headers.get('x-rk-nonce')!;
	let input: Input;
	try {
		input = parseInput(JSON.parse(raw));
	} catch (error) {
		return json({ error: error instanceof Error ? error.message : 'Invalid request' }, 400);
	}
	const db = env.rustkore_db;
	await db
		.prepare(
			`DELETE FROM discord_architecture_interaction_receipts WHERE interaction_id IN (
		SELECT interaction_id FROM discord_architecture_interaction_receipts WHERE created_at<unixepoch()-2592000 ORDER BY created_at,interaction_id LIMIT 100
	)`,
		)
		.run();
	if (!(await consumeDiscordReplayNonce(db, nonce))) return json({ error: 'Request replay rejected' }, 409);
	if (env.M4_ARCHITECTURE_GUILD_ID && input.guildId !== env.M4_ARCHITECTURE_GUILD_ID)
		return json({ error: 'This server is not authorized' }, 403);
	const forumId = env.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID;
	if (!forumId) return json({ error: 'Architecture forum is unavailable' }, 503);
	const link = await db
		.prepare(
			`SELECT l.decision_id AS decisionId,d.visibility,d.status,d.author_id AS authorId,d.revision
		FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id
		WHERE l.entity_type='decision' AND l.destination_key='discussions' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? LIMIT 1`,
		)
		.bind(input.guildId, forumId, input.channelId)
		.first<any>();
	if (input.channelId !== forumId && !link)
		return json({ error: 'Use the configured architecture forum or a linked discussion topic' }, 403);
	if (input.operation === 'alternative' && (!link || link.visibility !== 'public' || link.status !== 'discussion'))
		return json({ error: 'Use a currently linked public discussion topic' }, 404);
	if (input.operation === 'edit' && !link && !input.decisionId)
		return json({ error: 'Use a linked discussion topic or provide the decision ID returned by the Workspace' }, 404);
	if (input.decisionId && link && input.decisionId !== link.decisionId) return json({ error: 'Decision does not match this topic' }, 403);
	const external = await db
		.prepare(
			`SELECT c.id AS collaboratorId,c.github_user_id AS githubUserId,c.github_login AS githubLogin,c.name,c.avatar_url AS avatarUrl
		FROM external_identities x JOIN collaborators c ON c.id=x.collaborator_id
		WHERE x.provider='discord' AND x.external_user_id=? AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL LIMIT 1`,
		)
		.bind(input.discordUserId)
		.first<any>();
	if (!external?.githubUserId)
		return json({ error: 'Link your Discord account to a RustKore collaborator account to use architecture commands' }, 403);
	const identity = { ...external, githubUserId: Number(external.githubUserId), sessionHash: undefined };
	identity.discordTargetDecisionId = link?.decisionId ?? input.decisionId ?? null;
	try {
		await authorize(identity, 'collaborate', true);
	} catch {
		return json({ error: 'Your linked account does not currently have collaboration capability' }, 403);
	}
	if (input.operation === 'create' && typeof input.data?.relatedElements === 'string' && input.data.relatedElements.trim()) {
		const names = [
			...new Set(
				input.data.relatedElements
					.split(',')
					.map((name) => name.trim())
					.filter(Boolean),
			),
		];
		if (names.length > 50 || names.some((name) => name.length > 160))
			return json({ error: 'Provide up to 50 exact Workspace element names' }, 400);
		const elements = await db
			.prepare(`SELECT id,name FROM architecture_elements WHERE archived_at IS NULL AND name IN (${names.map(() => '?').join(',')})`)
			.bind(...names)
			.all<any>();
		const matches = new Map<string, string[]>();
		for (const element of elements.results) matches.set(element.name, [...(matches.get(element.name) ?? []), element.id]);
		if (names.some((name) => matches.get(name)?.length !== 1))
			return json({ error: 'Each related element name must match exactly one active Workspace element' }, 400);
		input.data = { ...input.data, elementIds: names.map((name) => matches.get(name)![0]) };
		delete input.data.relatedElements;
	}
	if (['create', 'edit', 'alternative'].includes(input.operation)) {
		const receipt = await db
			.prepare(
				`INSERT INTO discord_architecture_interaction_receipts(interaction_id,discord_user_id,collaborator_id,guild_id,channel_id,operation,status,created_at,decision_id)
			VALUES(?,?,?,?,?,?,'processing',unixepoch(),?) ON CONFLICT(interaction_id) DO NOTHING`,
			)
			.bind(
				input.interactionId,
				input.discordUserId,
				identity.collaboratorId,
				input.guildId,
				input.channelId,
				input.operation,
				identity.discordTargetDecisionId,
			)
			.run();
		if (receipt.meta.changes !== 1) {
			const prior = await db
				.prepare(
					'SELECT status,response_status AS responseStatus,response_json AS responseJson FROM discord_architecture_interaction_receipts WHERE interaction_id=? AND collaborator_id=?',
				)
				.bind(input.interactionId, identity.collaboratorId)
				.first<any>();
			if (prior?.status === 'completed') return json(JSON.parse(prior.responseJson), Number(prior.responseStatus));
			return json({ error: 'This interaction is already being processed; check the decision before retrying' }, 409);
		}
		identity.discordActionId = input.interactionId;
	}
	const writeRequest = (method: string, pathname: string, body?: unknown) =>
		new Request(`https://internal.invalid${pathname}`, {
			method,
			headers: body === undefined ? {} : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	let targetRequest: Request, response: Response;
	if (input.operation === 'search') {
		const query = typeof input.data?.query === 'string' ? input.data.query.trim().slice(0, 100) : '';
		const rows = await db
			.prepare(
				`SELECT id,title,decision_class AS class,status,revision FROM architecture_decisions WHERE visibility='public' AND status IN ('discussion','approved','rejected','superseded') AND (?='' OR title LIKE ? OR problem LIKE ?) ORDER BY updated_at DESC LIMIT 8`,
			)
			.bind(query, `%${query}%`, `%${query}%`)
			.all<any>();
		response = json({ results: rows.results });
	} else {
		const id =
			input.operation === 'view'
				? (input.decisionId ?? link?.decisionId)
				: input.operation === 'edit'
					? (input.decisionId ?? link?.decisionId)
					: link?.decisionId;
		if (input.operation !== 'create' && !id)
			return finishFailure(input, identity, db, 404, { error: 'Use a linked discussion topic or provide a public decision ID' });
		let method = 'GET',
			pathname = input.operation === 'create' ? '/api/architecture/decisions' : `/api/architecture/decisions/${encodeURIComponent(id!)}`,
			body: unknown;
		if (input.operation === 'create') {
			method = 'POST';
			body = input.data ?? {};
		}
		if (input.operation === 'edit') {
			method = 'PATCH';
			body = { ...(input.data ?? {}), expectedRevision: input.expectedRevision };
		}
		if (input.operation === 'alternative') {
			method = 'POST';
			pathname += '/alternatives';
			body = { ...(input.data ?? {}), expectedRevision: input.expectedRevision };
		}
		targetRequest = writeRequest(method, pathname, body);
		try {
			response = await architectureApi(targetRequest, env as any, {
			getIdentity: async () => identity,
			requireWrite: async () => undefined,
			authorize: async (_actor, capability) => authorize(identity, capability, true),
			writeAuthorization: (actor) =>
				actor.discordActionId
					? {
							sql: `EXISTS(SELECT 1 FROM discord_architecture_interaction_receipts r JOIN collaborators c ON c.id=r.collaborator_id JOIN external_identities x ON x.collaborator_id=c.id AND x.provider='discord' WHERE r.interaction_id=? AND r.collaborator_id=? AND r.discord_user_id=? AND r.status='processing' AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL AND x.external_user_id=? AND (r.operation='create' OR (r.operation='edit' AND r.decision_id=? AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=r.decision_id AND d.status IN ('draft','discussion') AND ((d.visibility='private' AND d.status='draft' AND d.author_id=r.collaborator_id AND r.channel_id=?) OR (d.visibility='public' AND d.status='discussion' AND (r.channel_id=? OR EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='decision' AND l.entity_id=d.id AND l.destination_key='discussions' AND l.guild_id=r.guild_id AND l.channel_id=? AND l.thread_id=r.channel_id)))))) OR (r.operation='alternative' AND EXISTS(SELECT 1 FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.decision_id WHERE l.entity_type='decision' AND l.entity_id=? AND l.destination_key='discussions' AND l.guild_id=r.guild_id AND l.channel_id=? AND l.thread_id=r.channel_id AND d.visibility='public' AND d.status='discussion'))))`,
							bindings: [
								actor.discordActionId,
								actor.collaboratorId,
								input.discordUserId,
								input.discordUserId,
								actor.discordTargetDecisionId,
								forumId,
								forumId,
								forumId,
								actor.discordTargetDecisionId,
								forumId,
							],
						}
					: { sql: '0', bindings: [] },
			completeDiscordAction: (actor, status, payload) =>
				actor.discordActionId
					? db
							.prepare(
								`UPDATE discord_architecture_interaction_receipts SET decision_id=CASE WHEN operation='create' THEN json_extract(?,'$.id') ELSE decision_id END,status='completed',response_status=?,response_json=?,completed_at=unixepoch() WHERE interaction_id=? AND collaborator_id=? AND status='processing'`,
							)
							.bind(JSON.stringify(payload), status, JSON.stringify(payload), actor.discordActionId, actor.collaboratorId)
					: null,
				createTask: async () => {
					throw new Error('Task creation is not available from Discord architecture commands');
				},
			});
		} catch (error) {
			const prior = await db.prepare('SELECT status,response_status AS responseStatus,response_json AS responseJson FROM discord_architecture_interaction_receipts WHERE interaction_id=? AND collaborator_id=?').bind(input.interactionId,identity.collaboratorId).first<any>();
			if (prior?.status === 'completed') return json(JSON.parse(prior.responseJson),Number(prior.responseStatus));
			const status = error instanceof ArchitectureValidationError ? 400 : 503;
			response = json({ error: error instanceof ArchitectureValidationError ? error.message : 'The architecture service could not confirm this action. Check the decision before retrying.' },status);
		}
	}
	const payload = await response
		.clone()
		.json()
		.catch(() => ({ error: 'Architecture operation failed' }));
	if (input.operation !== 'create' && input.operation !== 'edit' && input.operation !== 'alternative')
		return json(payload, response.status);
	if (!response.ok) {
		await db
			.prepare(
				`UPDATE discord_architecture_interaction_receipts SET status='completed',response_status=?,response_json=?,completed_at=unixepoch() WHERE interaction_id=? AND status='processing'`,
			)
			.bind(response.status, JSON.stringify(payload), input.interactionId)
			.run();
	}
	return json(payload, response.status);
}

async function finishFailure(input: Input, identity: any, db: D1Database, status: number, payload: unknown) {
	await db
		.prepare(
			`UPDATE discord_architecture_interaction_receipts SET status='completed',response_status=?,response_json=?,completed_at=unixepoch() WHERE interaction_id=? AND collaborator_id=? AND status='processing'`,
		)
		.bind(status, JSON.stringify(payload), input.interactionId, identity.collaboratorId)
		.run();
	return json(payload, status);
}
