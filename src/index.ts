Warning: truncated output (original token count: 59056)
Total output lines: 2465

type Role = "admin" | "collaborator" | "reviewer";
type CredentialScope = "collaborate" | "review" | "maintain" | "release" | "admin";
type Capability = CredentialScope;
type OrganizationPermissions = { capabilities: Capability[]; teams: string[]; expiresAt: number };
type Env = { rustkore_db: D1Database; ASSETS?: { fetch(request: Request): Promise<Response> }; API_RATE_LIMITER?: { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> }; PRIVACY_TREATMENT_ENABLED?: string; DISCORD_EVENT_DELIVERY_ENABLED?: string; DISCORD_BOT_TOKEN?: string; DISCORD_APPLICATION_ID?: string; DISCORD_TASKS_FORUM_CHANNEL_ID?: string; DISCORD_TASKS_TAG_IDS?: string; GITHUB_REPOSITORY?: string; GITHUB_REPOSITORY_ID?: string; GITHUB_API_TOKEN?: string; GITHUB_OAUTH_CLIENT_ID?: string; GITHUB_OAUTH_CLIENT_SECRET?: string; GITHUB_OAUTH_CALLBACK_URL?: string; DISCORD_OAUTH_CLIENT_ID?: string; DISCORD_OAUTH_CLIENT_SECRET?: string; DISCORD_OAUTH_CALLBACK_URL?: string; github_api?: { fetch(request: Request): Promise<Response> }; discord_api?: { fetch(request: Request): Promise<Response> }; HEARTBEAT_INTERVAL_SECONDS?: string; LEASE_DURATION_SECONDS?: string; MAX_RESERVATIONS_PER_COLLABORATOR?: string; CREDENTIAL_TTL_COLLABORATOR_SECONDS?: string; CREDENTIAL_TTL_REVIEWER_SECONDS?: string; CREDENTIAL_TTL_ADMIN_SECONDS?: string; LEASE_MAX_SMALL_SECONDS?: string; LEASE_MAX_MEDIUM_SECONDS?: string; LEASE_MAX_LARGE_SECONDS?: string; LEASE_MAX_EXTRA_LARGE_SECONDS?: string };
type Identity = { id: string; role: Role; credentialScope: CredentialScope; collaboratorId: string; agentId: string | null; name: string; githubUserId: number; githubLogin: string; expiresAt: number | null };
type WebIdentity = { collaboratorId: string; githubUserId: number; githubLogin: string; name: string; avatarUrl: string | null; sessionHash: string };
import { architectureApi } from "./architecture.js";
import { buildPrivacyInventory } from "./privacy.js";
import { applyPrivacyTreatment, buildPrivacyTreatmentPlan, verifyPrivacyTreatment } from "./privacy-treatment.js";
import { enqueueExpiredTaskEvents, inspectDiscordOutbox, processOneDiscordEvent, taskCreatedOutboxStatement, taskEventByActivityStatement, taskEventFromSubmissionStatement, taskEventOutboxStatement, taskEventsForDependencyIntegrationStatement, taskEventsForReleasedLeaseStatement } from "./discord-events.js";
import { taskCanBeClaimedSql, taskClaimEligibleSql, taskDashboardStateSql, taskDependenciesSatisfiedSql } from "./task-state.js";

const DEFAULT_HEARTBEAT_SECONDS = 120;
const DEFAULT_LEASE_SECONDS = 600;
const PUBLIC_TASK_ACTIVITY_ACTIONS = [
	"task.created", "task.claimed", "task.released", "task.submitted",
	"submission.accepted", "submission.rejected", "task.integrated", "task.updated",
] as const;
const PUBLIC_TIMELINE_ACTIVITY_ACTIONS = [
	"task.claimed", "task.submitted", "submission.accepted", "submission.rejected", "task.integrated",
] as const;
const LEGACY_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MODERN_PROTOCOL = "2026-07-28";
const legacyPlatformOrigin = "https://rustkore.boscv.workers.dev";
const rateWindows = new Map<string, { start: number; count: number }>();
const minimumLeaseCache = new Map<number, number>();
let cachedContext: { content: string; updatedAt: number; expires: number } | null = null;
let cachedDashboard: { content: any; expires: number } | null = null;
let cachedRoadmap: { content: any; expires: number } | null = null;
let contextBuild: Promise<any> | null = null, dashboardBuild: Promise<any> | null = null, roadmapBuild: Promise<any> | null = null;
let contextGeneration = 0, dashboardGeneration = 0, roadmapGeneration = 0;
const organizationPermissionCache = new Map<number, OrganizationPermissions>();
const lastUseWrites = new Map<string, number>();
const githubValidationInflight = new Map<string, Promise<any>>();

const mcpLifecycleInstructions = [
	"Reservation lifecycle:",
	"Claiming a task makes this agent responsible for maintaining and finalizing that reservation.",
	"Before permanently ending work, confirm submit_task succeeded or successfully call release_task while the lease is valid. If no pull request is authorized and you are abandoning the work, release the reservation instead of inventing or publishing a pull request.",
	"A transient submit_task error is not automatic abandonment. If work is still active or a genuine continuation is planned, honor Retry-After, keep the lease valid, and retry. If you are stopping, release the reservation.",
	"A model turn ending is not necessarily task finalization. Renew only while work is actively progressing or a real continuation is planned; do not renew an idle reservation just to hold a slot.",
	"After a definitive missing, expired, or foreign-reservation error, stop every operation that depends on that reservation. Do not reuse stale task or lease IDs.",
	"These instructions and an MCP credential do not grant GitHub write permission or authorize publication, privilege changes, or other external side effects. Follow explicit task and user authorization.",
].join("\n");

function projectContextWithMcpInstructions(context: { content: string; updatedAt: number | null }) {
	const content = [typeof context.content === "string" ? context.content.trim() : "", mcpLifecycleInstructions].filter(Boolean).join("\n\n");
	return { ...context, content };
}
const json = (body: unknown, status = 200, extraHeaders?: HeadersInit) => {
	const headers = new Headers(extraHeaders);
	headers.set("content-type", "application/json; charset=utf-8");
	return new Response(JSON.stringify(body), { status, headers });
};
const id = () => crypto.randomUUID();
const now = () => Math.floor(Date.now() / 1000);
const text = (v: unknown, name: string, max = 10_000): string => {
	if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error(`${name} must be a non-empty string (max ${max} characters)`);
	return v.trim();
};
const optText = (v: unknown, max = 2000): string | null => v == null || v === "" ? null : text(v, "value", max);
const authHeader = (r: Request) => r.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
const invalidateDashboard = () => { cachedDashboard = null; dashboardGeneration++; dashboardBuild = null; };
const invalidateRoadmap = () => { cachedRoadmap = null; roadmapGeneration++; roadmapBuild = null; };
const invalidateContext = () => { cachedContext = null; contextGeneration++; contextBuild = null; };

async function sha256(value: string) {
	const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function authenticate(request: Request, env: Env): Promise<Identity | null> {
	const token = authHeader(request);
	if (!token) return null;
	const hash = await sha256(token);
	const identity = await env.rustkore_db.prepare(`SELECT t.id, t.role,t.credential_scope AS credentialScope,t.collaborator_id AS collaboratorId, t.agent_id AS agentId,t.expires_at AS expiresAt,
		COALESCE(a.name,t.name,c.name) AS name,c.github_user_id AS githubUserId,c.github_login AS githubLogin FROM tokens t JOIN collaborators c ON c.id=t.collaborator_id
		LEFT JOIN agents a ON a.id=t.agent_id WHERE t.token_hash=? AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at>unixepoch()) AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL`)
		.bind(hash).first<Identity>();
	if (!identity) return null;
	if (!Number.isSafeInteger(Number(identity.githubUserId)) || Number(identity.githubUserId) <= 0 || !identity.githubLogin) return null;
	identity.githubUserId = Number(identity.githubUserId);
	const current = now(), last = lastUseWrites.get(identity.id) ?? 0;
	if (current - last >= 900) {
		lastUseWrites.set(identity.id, current);
		if (lastUseWrites.size > 10_000) { for (const [key, timestamp] of lastUseWrites) if (current - timestamp > 86_400) lastUseWrites.delete(key); while (lastUseWrites.size > 9_000) lastUseWrites.delete(lastUseWrites.keys().next().value!); }
		void env.rustkore_db.prepare("UPDATE tokens SET last_used_at=? WHERE id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>unixepoch())").bind(current, identity.id).run().catch(() => {});
	}
	return identity;
}

function credentialTtl(scope: CredentialScope, env: Env) {
	const key = scope === "admin" ? env.CREDENTIAL_TTL_ADMIN_SECONDS : scope === "collaborate" ? env.CREDENTIAL_TTL_COLLABORATOR_SECONDS : env.CREDENTIAL_TTL_REVIEWER_SECONDS;
	return setting(key, scope === "admin" ? 604800 : scope === "collaborate" ? 7776000 : 2592000, 3600, 31536000);
}
function leaseLifetimeSeconds(complexity: unknown, env: Env) {
	const kind = typeof complexity === "string" ? complexity : "medium";
	const [key, fallback] = kind === "small" ? [env.LEASE_MAX_SMALL_SECONDS, 86400] : kind === "large" ? [env.LEASE_MAX_LARGE_SECONDS, 1209600] : kind === "extra_large" ? [env.LEASE_MAX_EXTRA_LARGE_SECONDS, 1814400] : [env.LEASE_MAX_MEDIUM_SECONDS, 259200];
	return setting(key, fallback, 3600, 7776000);
}

function credentialCommitGuard(identity: Identity) {
	return { sql: `EXISTS (SELECT 1 FROM tokens auth JOIN collaborators owner ON owner.id=auth.collaborator_id
		WHERE auth.id=? AND auth.credential_scope=? AND auth.collaborator_id=? AND auth.revoked_at IS NULL
		AND (auth.expires_at IS NULL OR auth.expires_at>unixepoch()) AND owner.suspended_at IS NULL AND owner.operationally_closed_at IS NULL)`,
		bindings: [identity.id, identity.credentialScope, identity.collaboratorId] };
}
function webCommitGuard(identity: WebIdentity) {
	return { sql: `EXISTS (SELECT 1 FROM web_sessions auth JOIN collaborators owner ON owner.id=auth.collaborator_id
		WHERE auth.session_hash=? AND auth.collaborator_id=? AND auth.expires_at>unixepoch() AND owner.suspended_at IS NULL AND owner.operationally_closed_at IS NULL)`,
		bindings: [identity.sessionHash, identity.collaboratorId] };
}

async function issueAgentCredential(db: D1Database, collaboratorId: string, name: string | null, scope: CredentialScope, env: Env, actor: WebIdentity) {
	const role: Role = scope === "collaborate" ? "collaborator" : scope === "admin" ? "admin" : "reviewer";
	const agentId = scope === "collaborate" ? id() : null, tokenId = id(), displayName = name ?? `${scope} ${tokenId.slice(0, 8)}`;
	const token = `rk_${randomSecret(48)}`;
	const guard = webCommitGuard(actor), statements: D1PreparedStatement[] = [];
	if (agentId) statements.push(db.prepare(`INSERT INTO agents (id,collaborator_id,name,created_at) SELECT ?,id,?,unixepoch() FROM collaborators WHERE id=? AND suspended_at IS NULL AND operationally_closed_at IS NULL AND ${guard.sql}`)
		.bind(agentId, displayName, collaboratorId, ...guard.bindings));
	statements.push(db.prepare(`INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,name,expires_at,created_at)
		SELECT ?,?,?,?,?,?,?,unixepoch()+?,unixepoch() FROM collaborators WHERE id=? AND suspended_at IS NULL AND operationally_closed_at IS NULL AND ${guard.sql}`)
		.bind(tokenId, await sha256(token), role, scope, collaboratorId, agentId, name, credentialTtl(scope, env), collaboratorId, ...guard.bindings));
	const result = await db.batch(statements);
	if ((result.at(-1)?.meta.changes ?? 0) !== 1) throw new Error("Credential issuance was not authorized at commit time");
	return { token, tokenId, role, scope, agentId, name: displayName, expiresAt: now() + credentialTtl(scope, env) };
}

async function revokeCredential(db: D1Database, tokenId: string, actorId: string, reason: string, ownerId: string | null, guard: { sql: string; bindings: unknown[] }, discordDeliveryEnabled = false) {
	const ts = now(), marker = `released:${id()}`, event = id(), ownerClause = ownerId === null ? "" : "AND collaborator_id=?", ownerBindings = ownerId === null ? [] : [ownerId];
	const result = await db.batch([
		db.prepare(`UPDATE tokens SET revoked_at=? WHERE id=? ${ownerClause} AND revoked_at IS NULL AND ${guard.sql}`).bind(ts, tokenId, ...ownerBindings, ...guard.bindings),
		db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,'credential.revoked',json_object('tokenId',?,'reason',?),? WHERE changes()=1`).bind(event, actorId, tokenId, reason, ts),
		db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=?
			WHERE status='claimed' AND assignee_agent_id=(SELECT agent_id FROM tokens WHERE id=? AND role='collaborator') AND EXISTS(SELECT 1 FROM activity WHERE id=?)
			AND NOT EXISTS(SELECT 1 FROM tokens active JOIN collaborators c ON c.id=active.collaborator_id WHERE active.agent_id=tasks.assignee_agent_id AND active.revoked_at IS NULL AND (active.expires_at IS NULL OR active.expires_at>unixepoch()) AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL) RETURNING id`).bind(marker, ts, tokenId, event),
		db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT 'reservation-release:'||?||':'||id,id,?,'reservation.released',json_object('credentialId',?,'reason',?,'releaseMarker',?),? FROM tasks WHERE lease_id=?`).bind(marker, actorId, tokenId, reason, marker, ts, marker),
		...(discordDeliveryEnabled ? [taskEventsForReleasedLeaseStatement(db, marker)] : []),
		db.prepare("UPDATE tasks SET lease_id=NULL WHERE status='open' AND lease_id=?").bind(marker),
	]);
	return (result[0].meta.changes ?? 0) === 1;
}

function base64url(bytes: Uint8Array) {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function randomSecret(bytes = 32) {
	const value = new Uint8Array(bytes);
	crypto.getRandomValues(value);
	return base64url(value);
}

function parseCookies(request: Request) {
	return Object.fromEntries((request.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
		const index = part.indexOf("=");
		return index < 0 ? [part, ""] : [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
	}));
}

function cookie(name: string, value: string, request: Request, maxAge: number, path = "/") {
	return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}

const DISCORD_FLOW_TTL_SECONDS = 600;
function discordFlowCookieName(flowId: string) {
	if (!/^[A-Za-z0-9_-]{32,64}$/.test(flowId)) throw new Error("Invalid Discord flow identifier");
	return `rk_discord_flow_${flowId}`;
}
function discordFlowCookie(request: Request, flowId: string, state: string, maxAge: number) {
	return cookie(discordFlowCookieName(flowId), state, request, maxAge);
}
function discordFlowCookieFromRequest(request: Request, flowId: string) {
	try { return parseCookies(request)[discordFlowCookieName(flowId)] ?? null; }
	catch { return null; }
}
function clearDiscordFlowCookie(request: Request, flowId: string) {
	return cookie(discordFlowCookieName(flowId), "", request, 0);
}

async function githubFetch(request: Request, env: Env) {
	try { return env.github_api ? await env.github_api.fetch(request) : await fetch(request); }
	catch { throw new RetryableServiceError("GitHub validation is temporarily unavailable", 30, 502); }
}

class RetryableServiceError extends Error {
	constructor(message: string, readonly retryAfterSeconds: number, readonly status = 503) { super(message); }
}
class SubmissionValidationError extends Error {}
function isStorageError(error: unknown) {
	const message = error instanceof Error ? error.message : "";
	const expectedConflict = /commit has already been submitted|pull request has already been submitted|pull request already belongs to another task|active token limit reached|task dependency cycle|submission requires a current unexpired lease|integration requires an accepted matching submission/i.test(message);
	return !expectedConflict && /D1_ERROR|SQLITE|database is locked|no such table|too many SQL variables/i.test(message);
}

class AuthorizationUnavailable extends Error {
	constructor(message = "GitHub organization permissions could not be confirmed; retry this privileged operation shortly") { super(message); }
}

const organizationId = "361817169";
const requiredTeams = ["Maintainers", "Release Managers"];
const privilegedTeamIds: Record<string, number> = { Maintainers: 20908865, "Release Managers": 20908882 };
const credentialCapabilities: Record<CredentialScope, Capability[]> = {
	collaborate: ["collaborate"], review: ["review"], maintain: ["collaborate", "review", "maintain"],
	release: ["collaborate", "release"], admin: ["collaborate", "review", "maintain", "release", "admin"],
};

async function githubOrganizationRequest(path: string, env: Env): Promise<{ status: number; value: any }> {
	if (!env.GITHUB_API_TOKEN) throw new AuthorizationUnavailable("GITHUB_API_TOKEN is not configured; privileged access is temporarily unavailable");
	let response: Response;
	try { response = await githubFetch(new Request(`https://api.github.com${path}`, { headers: {
		authorization: `Bearer ${env.GITHUB_API_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "RustKore/0.1",
		"x-github-api-version": "2022-11-28",
	}, signal: AbortSignal.timeout(5000) }), env); }
	catch { throw new AuthorizationUnavailable("GitHub is temporarily unavailable; privileged access was refused"); }
	if (response.status === 404) return { status: 404, value: null };
	if (response.status === 401) throw new AuthorizationUnavailable("GITHUB_API_TOKEN is expired or invalid; privileged access is temporarily unavailable");
	if (response.status === 429 || response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after"))) throw new AuthorizationUnavailable("GitHub API rate limit was reached; privileged access is temporarily unavailable");
	if (response.status === 403) throw new AuthorizationUnavailable("GITHUB_API_TOKEN lacks required read-only organization member access");
	if (response.status >= 500) throw new AuthorizationUnavailable("GitHub is temporarily unavailable; privileged access was refused");
	if (!response.ok) throw new AuthorizationUnavailable("GitHub returned an ambiguous authorization response; privileged access was refused");
	try { return { status: response.status, value: await response.json<any>() }; }
	catch { throw new AuthorizationUnavailable(); }
}

async function organizationTeams(env: Env) {
	const result = await githubOrganizationRequest("/orgs/RustKore/teams?per_page=100", env);
	if (result.status !== 200 || !Array.isArray(result.value)) throw new AuthorizationUnavailable();
	const wanted = new Map<string, { id: number }>(), ambiguous = new Set<string>();
	for (const team of result.value) {
		if (typeof team.name === "string" && requiredTeams.includes(team.name)) {
			if (!Number.isSafeInteger(team.id) || team.id !== privilegedTeamIds[team.name] || team.privacy !== "closed" || team.parent !== null || wanted.has(team.name)) {
				ambiguous.add(team.name);
				wanted.delete(team.name);
			} else if (!ambiguous.has(team.name)) wanted.set(team.name, { id: team.id });
		}
	}
	return wanted;
}

async function isDirectTeamMember(teamId: number, githubUserId: number, githubLogin: string, env: Env) {
	for (let page = 1; page <= 100; page++) {
		const result = await githubOrganizationRequest(`/organizations/${organizationId}/team/${teamId}/members?per_page=100&page=${page}`, env);
		if (result.status !== 200 || !Array.isArray(result.value)) throw new AuthorizationUnavailable();
		const matches = result.value.filter((member: any) => Number(member?.id) === githubUserId);
		if (matches.length) {
			if (matches.length !== 1) throw new AuthorizationUnavailable();
			const member = matches[0];
			if (typeof member?.inherited !== "boolean" || String(member?.login ?? "").toLowerCase() !== githubLogin.toLowerCase() || !["member", "maintainer"].includes(member?.role)) throw new AuthorizationUnavailable();
			return member.inherited === false;
		}
		if (result.value.length < 100) return false;
	}
	throw new AuthorizationUnavailable();
}

async function loadOrganizationPermissions(githubUserId: number, githubLogin: string, env: Env): Promise<OrganizationPermissions> {
	const org = await githubOrganizationRequest("/orgs/RustKore", env);
	if (org.status !== 200 || String(org.value?.id) !== organizationId) throw new AuthorizationUnavailable();
	const username = encodeURIComponent(githubLogin);
	const membership = await githubOrganizationRequest(`/orgs/RustKore/memberships/${username}`, env);
	const empty = { capabilities: [] as Capability[], teams: [] as string[], expiresAt: Date.now() + 60_000 };
	if (membership.status === 404) return empty;
	if (membership.status !== 200 || Number(membership.value?.user?.id) !== githubUserId) throw new AuthorizationUnavailable();
	if (membership.value?.state !== "active") return empty;
	if (membership.value?.role === "admin") return { capabilities: ["collaborate", "review", "maintain", "release", "admin"], teams: ["Organization Owners"], expiresAt: Date.now() + 60_000 };
	const verifiedLogin = String(membership.value?.user?.login ?? "");
	if (!verifiedLogin) throw new AuthorizationUnavailable();
	const teams = await organizationTeams(env);
	const activeTeams: string[] = [];
	const teamResults = await Promise.all([...teams.entries()].map(async ([name, team]) => {
		try {
			const result = await githubOrganizationRequest(`/organizations/${organizationId}/team/${team.id}/memberships/${encodeURIComponent(verifiedLogin)}`, env);
			if (result.status === 404) return null;
			if (result.status !== 200) throw new AuthorizationUnavailable();
			if (!["member", "maintainer"].includes(result.value?.role)) throw new AuthorizationUnavailable();
			if (result.value?.state !== "active") return null;
			return await isDirectTeamMember(team.id, githubUserId, verifiedLogin, env) ? name : null;
		} catch { return null; }
	}));
	for (const name of teamResults) if (name) activeTeams.push(name);
	const capabilities: Capability[] = ["collaborate", ...(activeTeams.includes("Maintainers") ? ["review", "maintain"] as Capability[] : []), ...(activeTeams.includes("Release Managers") ? ["release"] as Capability[] : [])];
	return { capabilities, teams: activeTeams, expiresAt: Date.now() + 60_000 };
}

async function organizationPermissions(identity: Identity | WebIdentity, env: Env, refresh = false): Promise<OrganizationPermissions> {
	if (!refresh) {
		const cached = organizationPermissionCache.get(identity.githubUserId);
		if (cached && cached.expiresAt > Date.now()) return cached;
	}
	const permissions = await loadOrganizationPermissions(identity.githubUserId, identity.githubLogin, env);
	organizationPermissionCache.set(identity.githubUserId, permissions);
	if (organizationPermissionCache.size > 10_000) {
		for (const [userId, entry] of organizationPermissionCache) if (entry.expiresAt <= Date.now()) organizationPermissionCache.delete(userId);
	}
	return permissions;
}

async function authorizeCapability(identity: Identity | WebIdentity, capability: Capability, env: Env, refresh = false) {
	const permissions = await organizationPermissions(identity, env, refresh);
	const granted = permissions.capabilities.includes(capability);
	const scoped = "credentialScope" in identity ? credentialCapabilities[identity.credentialScope]?.includes(capability) : true;
	if (!granted || !scoped) throw new Error("Forbidden: this operation is not allowed for the current GitHub team and credential scope");
	return permissions;
}

async function capabilitiesForWeb(identity: WebIdentity, env: Env) {
	try {
		const permissions = await organizationPermissions(identity, env);
		return { capabilities: permissions.capabilities, teams: permissions.teams, unavailable: false };
	} catch {
		return { capabilities: [] as Capability[], teams: [] as string[], unavailable: true };
	}
}

async function getWebIdentity(request: Request, db: D1Database, env: Env): Promise<WebIdentity | null> {
	const session = parseCookies(request).rk_session;
	if (!session) return null;
	const sessionHash = await sha256(session);
	const row = await db.prepare(`SELECT s.csrf_hash AS csrfHash,c.id AS collaboratorId,c.github_user_id AS githubUserId,
		c.github_login AS githubLogin,c.name,c.avatar_url AS avatarUrl
		FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id
		WHERE s.session_hash=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL`)
		.bind(sessionHash).first<any>();
	if (!row || !row.githubUserId) return null;
	const githubUserId = Number(row.githubUserId);
	return { ...row, csrfHash: row.csrfHash, githubUserId, sessionHash } as WebIdentity & { csrfHash: string };
}

async function requireWebWrite(request: Request, identity: WebIdentity, db: D1Database) {
	if (request.headers.get("origin") !== new URL(request.url).origin) throw new Error("Forbidden: same-origin requests are required");
	const cookies = parseCookies(request), csrf = request.headers.get("x-csrf-token");
	if (!csrf || csrf !== cookies.rk_csrf || (await sha256(csrf)) !== (identity as WebIdentity & { csrfHash: string }).csrfHash) throw new Error("Forbidden: CSRF validation failed");
}

function oauthCallbackUrl(request: Request, env: Env) {
	if (!env.GITHUB_OAUTH_CALLBACK_URL) return null;
	const configured = new URL(env.GITHUB_OAUTH_CALLBACK_URL), origin = new URL(request.url).origin;
	if ((configured.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(configured.hostname)) || configured.pathname !== "/auth/callback" || configured.search || configured.hash) return null;
	if (origin === configured.origin) return configured.toString();
	if (origin === legacyPlatformOrigin) return `${legacyPlatformOrigin}/auth/callback`;
	return null;
}

async function startGitHubLogin(request: Request, env: Env) {
	if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CALLBACK_URL) return json({ error: "GitHub OAuth is not configured" }, 503);
	const callbackUrl = oauthCallbackUrl(request, env);
	if (!callbackUrl) return json({ error: "GitHub sign-in is unavailable on this host" }, 421);
	if (await anonymousRateLimited(request, env, "oauth")) return json({ error: "Rate limit exceeded" }, 429);
	const state = randomSecret(), verifier = randomSecret(48), challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
	await env.rustkore_db.batch([
		env.rustkore_db.prepare("DELETE FROM oauth_states WHERE expires_at<=unixepoch()"),
		env.rustkore_db.prepare("INSERT INTO oauth_states (state_hash,code_verifier,expires_at,created_at) VALUES (?,?,unixepoch()+600,unixepoch())").bind(await sha256(state), verifier),
	]);
	const authorize = new URL("https://github.com/login/oauth/authorize");
	authorize.searchParams.set("client_id", env.GITHUB_OAUTH_CLIENT_ID);
	authorize.searchParams.set("redirect_uri", callbackUrl);
	authorize.searchParams.set("scope", "read:user");
	authorize.searchParams.set("state", state);
	authorize.searchParams.set("code_challenge", challenge);
	authorize.searchParams.set("code_challenge_method", "S256");
	return new Response(null, { status: 302, headers: { location: authorize.toString(), "cache-control": "no-store", "set-cookie": cookie("rk_oauth_state", state, request, 600, "/auth/callback") } });
}

async function completeGitHubLogin(request: Request, env: Env) {
	if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET || !env.GITHUB_OAUTH_CALLBACK_URL) return json({ error: "GitHub OAuth is not configured" }, 503);
	const callbackUrl = oauthCallbackUrl(request, env);
	if (!callbackUrl) return json({ error: "GitHub sign-in is unavailable on this host" }, 421);
	if (await anonymousRateLimited(request, env, "oauth-callback")) return json({ error: "Rate limit exceeded" }, 429);
	const url = new URL(request.url), cookies = parseCookies(request), state = url.searchParams.get("state"), code = url.searchParams.get("code");
	if (url.searchParams.has("error") || !state || !code || !cookies.rk_oauth_state || state !== cookies.rk_oauth_state) return json({ error: "GitHub authorization was denied or its state is invalid" }, 400);
	const stateRow = await env.rustkore_db.prepare("SELECT code_verifier AS codeVerifier FROM oauth_states WHERE state_hash=? AND expires_at>unixepoch()")
		.bind(await sha256(state)).first<{ codeVerifier: string }>();
	if (!stateRow) return json({ error: "GitHub authorization expired; start again" }, 400);
	const tokenRequest = new URLSearchParams({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code, redirect_uri: callbackUrl, code_verifier: stateRow.codeVerifier });
	const tokenResponse = await githubFetch(new Request("https://github.com/login/oauth/access_token", { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body: tokenRequest }), env);
	if (!tokenResponse.ok) return json({ error: "GitHub authorization could not be completed" }, 502);
	const token = await tokenResponse.json<any>();
	if (typeof token.access_token !== "string") return json({ error: "GitHub did not return an access token" }, 502);
	const userResponse = await githubFetch(new Request("https://api.github.com/user", { headers: { authorization: `Bearer ${token.access_token}`, accept: "application/vnd.github+json", "user-agent": "RustKore/0.1" } }), env);
	if (!userResponse.ok) return json({ error: "GitHub identity could not be verified" }, 502);
	const user = await userResponse.json<any>();
	if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string") return json({ error: "GitHub returned an invalid identity" }, 502);
	const accountState = await env.rustkore_db.prepare("SELECT suspended_at AS suspendedAt,operationally_closed_at AS operationallyClosedAt FROM collaborators WHERE github_user_id=?").bind(user.id).first<any>();
	if (accountState?.suspendedAt || accountState?.operationallyClosedAt) {
		await env.rustkore_db.prepare("DELETE FROM oauth_states WHERE state_hash=?").bind(await sha256(state)).run();
		if (accountState.suspendedAt) return json({ error: "This collaborator account is suspended" }, 403);
		return json({ error: "This collaborator account is operationally closed" }, 403);
	}
	const collaboratorId = id(), sessionToken = `rks_${randomSecret(32)}`, csrfToken = randomSecret(24), expiresIn = 60 * 60 * 24 * 7;
	const results = await env.rustkore_db.batch([
		env.rustkore_db.prepare("DELETE FROM oauth_states WHERE state_hash=? AND expires_at>unixepoch()").bind(await sha256(state)),
		env.rustkore_db.prepare(`INSERT INTO collaborators (id,name,created_at,github_user_id,github_login,avatar_url)
			SELECT ?,?,?,?, ?,? WHERE changes()=1
			ON CONFLICT(github_user_id) WHERE github_user_id IS NOT NULL DO UPDATE SET name=excluded.name,github_login=excluded.github_login,avatar_url=excluded.avatar_url WHERE collaborators.suspended_at IS NULL AND collaborators.operationally_closed_at IS NULL`)
			.bind(collaboratorId, text(user.name || user.login, "GitHub name", 120), now(), user.id, text(user.login, "GitHub login", 80), optText(user.avatar_url, 500)),
		env.rustkore_db.prepare(`INSERT INTO web_sessions (session_hash,csrf_hash,collaborator_id,expires_at,created_at)
			SELECT ?,?,id,unixepoch()+?,unixepoch() FROM collaborators WHERE github_user_id=? AND suspended_at IS NULL AND operationally_closed_at IS NULL AND changes()=1`)
			.bind(await sha256(sessionToken), await sha256(csrfToken), expiresIn, user.id),
	]);
	if ((results[2].meta.changes ?? 0) !== 1) return json({ error: "GitHub login state was already used; start again" }, 400);
	const headers = new Headers({ location: "/", "cache-control": "no-store" });
	headers.append("set-cookie", cookie("rk_session", sessionToken, request, expiresIn));
	headers.append("set-cookie", cookie("rk_csrf", csrfToken, request, expiresIn));
	headers.append("set-cookie", cookie("rk_oauth_state", "", request, 0, "/auth/callback"));
	return new Response(null, { status: 303, headers });
}

function discordCallbackUrl(request: Request, env: Env) {
	if (!env.DISCORD_OAUTH_CALLBACK_URL) return null;
	try {
		const configured = new URL(env.DISCORD_OAUTH_CALLBACK_URL), origin = new URL(request.url).origin;
		if ((configured.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(configured.hostname)) || configured.pathname !== "/auth/discord/callback" || configured.search || configured.hash || origin !== configured.origin) return null;
		return configured.toString();
	} catch { return null; }
}

async function discordFetch(request: Request, env: Env) {
	try { return env.discord_api ? await env.discord_api.fetch(request) : await fetch(request); }
	catch { throw new RetryableServiceError("Discord is temporarily unavailable", 30, 502); }
}

const DISCORD_CALLBACK_BUDGET_MS = 20_000;
const DISCORD_REVOCATION_BUDGET_MS = 5_000;
const DISCORD_UPSTREAM_TIMEOUT_MS = 5_000;
const DISCORD_SAFE_RETRY_LIMIT = 3;

function discordRetryAfterMs(response: Response, attempt: number) {
	const header = response.headers.get("retry-after");
	if (header === null) return 200 * attempt;
	if (/^\d+$/.test(header)) return Number(header) * 1000;
	const date = Date.parse(header);
	return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 200 * attempt;
}

async function discordRequest(factory: (signal: AbortSignal) => Request, env: Env, deadline: number, retrySafe: boolean) {
	const maxAttempts = retrySafe ? DISCORD_SAFE_RETRY_LIMIT : 1;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		const remaining = deadline - Date.now();
		if (remaining <= 0) throw new RetryableServiceError("Discord request budget expired", 1, 504);
		let response: Response;
		try {
			response = await discordFetch(factory(AbortSignal.timeout(Math.min(DISCORD_UPSTREAM_TIMEOUT_MS, remaining))), env);
		} catch (error) {
			if (!retrySafe || attempt === maxAttempts) throw error;
			const delay = Math.min(200 * attempt, 1000);
			if (delay >= deadline - Date.now()) throw error;
			await new Promise(resolve => setTimeout(resolve, delay));
			continue;
		}
		if (!retrySafe || !(response.status === 429 || response.status >= 500) || attempt === maxAttempts) return response;
		const delay = discordRetryAfterMs(response, attempt);
		if (delay >= deadline - Date.now()) return response;
		await response.body?.cancel().catch(() => {});
		if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
	}
	throw new RetryableServiceError("Discord request budget expired", 1, 504);
}

function exchangeDiscordCode(factory: (signal: AbortSignal) => Request, env: Env, deadline: number) {
	return discordRequest(factory, env, deadline, false);
}

function lookupDiscordIdentity(factory: (signal: AbortSignal) => Request, env: Env, deadline: number) {
	return discordRequest(factory, env, deadline, true);
}

function revokeDiscordToken(factory: (signal: AbortSignal) => Request, env: Env, deadline: number) {
	return discordRequest(factory, env, deadline, true);
}

function discordTokenScopeIsAllowed(scope: unknown): boolean {
	if (typeof scope !== "string" || scope !== scope.trim() || !/^[\x21-\x7e ]+$/.test(scope)) return false;
	return scope.split(" ").length === 1 && scope === "identify";
}

function discordClientReady(env: Env) {
	return Boolean(env.DISCORD_OAUTH_CLIENT_ID && env.DISCORD_OAUTH_CLIENT_SECRET && env.DISCORD_OAUTH_CALLBACK_URL);
}

function discordAuthorizationUrl(env: Env, callbackUrl: string, state: string, challenge: string) {
	const authorize = new URL("https://discord.com/oauth2/authorize");
	authorize.searchParams.set("response_type", "code");
	authorize.searchParams.set("client_id", env.DISCORD_OAUTH_CLIENT_ID!);
	authorize.searchParams.set("redirect_uri", callbackUrl);
	authorize.searchParams.set("scope", "identify");
	authorize.searchParams.set("state", state);
	authorize.searchParams.set("code_challenge", challenge);
	authorize.searchParams.set("code_challenge_method", "S256");
	return authorize.toString();
}

async function startDiscordLink(request: Request, env: Env, identity: WebIdentity) {
	const callbackUrl = discordCallbackUrl(request, env);
	if (!discordClientReady(env) || !callbackUrl) return json({ error: "Discord linking is not configured for this address" }, 503);
	if (await env.rustkore_db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(identity.collaboratorId).first())
		return json({ error: "A Discord account is already connected. Disconnect it before linking another account.", code: "discord_already_linked" }, 409, { "cache-control": "no-store" });
	const state = randomSecret(32), flowId = randomSecret(32), verifier = randomSecret(48), challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
	const stateHash = await sha256(state), expiresAt = now() + DISCORD_FLOW_TTL_SECONDS, guard = webCommitGuard(identity);
	const restart = (await request.json<any>().catch(() => null))?.restart === true;
	let orphanedFlows: { flowId: string; stateHash: string }[] = [];
	if (restart) {
		const current = await env.rustkore_db.prepare("SELECT flow_id AS flowId,state_hash AS stateHash,stage FROM discord_link_flows WHERE collaborator_id=? AND session_hash=? AND origin=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch()")
			.bind(identity.collaboratorId, identity.sessionHash, new URL(request.url).origin).all<{ flowId: string; stateHash: string; stage: string }>();
			for (const flow of current.results || []) {
				const cookieState = discordFlowCookieFromRequest(request, flow.flowId);
				if (flow.stage !== "confirm" && cookieState && await sha256(cookieState) === flow.stateHash) return json({ error: "A Discord authorization is already recoverable in this session.", code: "discord_flow_in_progress" }, 409, { "cache-control": "no-store" });
				orphanedFlows.push(flow);
			}
	}
	let result;
	try {
		const statements = [
			env.rustkore_db.prepare("DELETE FROM discord_link_flows WHERE expires_at<=unixepoch()"),
			...(restart ? orphanedFlows.map(flow => env.rustkore_db.prepare(`UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL
				WHERE flow_id=? AND state_hash=? AND collaborator_id=? AND session_hash=? AND origin=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch() AND ${guard.sql}`)
				.bind(flow.flowId, flow.stateHash, identity.collaboratorId, identity.sessionHash, new URL(request.url).origin, ...guard.bindings)) : []),
			env.rustkore_db.prepare(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at)
				SELECT ?,?,'authorize',?,?,?, ?,?,unixepoch() WHERE ${guard.sql}
				AND NOT EXISTS(SELECT 1 FROM discord_link_flows WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch())
				AND NOT EXISTS(SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord')`)
				.bind(stateHash, flowId, identity.collaboratorId, identity.sessionHash, new URL(request.url).origin, verifier, expiresAt, ...guard.bindings, identity.collaboratorId, identity.collaboratorId),
		];
		result = await env.rustkore_db.batch(statements);
	} catch (error) {
		if (/UNIQUE constraint failed: discord_link_flows\.(collaborator_id|flow_id|state_hash)/i.test(error instanceof Error ? error.message : "")) {
			return json({ error: "A Discord authorization is already in progress for this account.", code: "discord_flow_in_progress" }, 409, { "cache-control": "no-store" });
		}
		throw error;
	}
	if ((result[result.length - 1].meta.changes ?? 0) !== 1) {
		const active = await env.rustkore_db.prepare("SELECT 1 FROM discord_link_flows WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch() LIMIT 1").bind(identity.collaboratorId).first();
		const linked = await env.rustkore_db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(identity.collaboratorId).first();
		return linked
			? json({ error: "A Discord account is already connected. Disconnect it before linking another account.", code: "discord_already_linked" }, 409, { "cache-control": "no-store" })
			: active
			? json({ error: "A Discord authorization is already in progress for this account.", code: "discord_flow_in_progress" }, 409, { "cache-control": "no-store" })
			: json({ error: "Your session changed. Sign in again and retry." }, 401, { "cache-control": "no-store" });
	}
	const headers = new Headers({ "cache-control": "no-store" });
	for (const flow of orphanedFlows) headers.append("set-cookie", clearDiscordFlowCookie(request, flow.flowId));
	headers.append("set-cookie", discordFlowCookie(request, flowId, state, DISCORD_FLOW_TTL_SECONDS));
	return json({ authorizationUrl: discordAuthorizationUrl(env, callbackUrl, state, challenge) }, 200, headers);
}

type DiscordProfile = { id: string; username: string; displayName: string | null; avatar: string | null };

async function discordLinkedEventId(flow: { flowId: string; stateHash: string }, externalUserId: string) {
	return `discord-linked:${await sha256(`${flow.flowId}\n${flow.stateHash}\n${externalUserId}`)}`;
}

async function discordFlowWasLinked(db: D1Database, identity: WebIdentity, flow: { flowId: string; stateHash: string }) {
	const linked = await db.prepare(`SELECT e.external_user_id AS externalUserId,e.linked_at AS linkedAt FROM external_identities e
		WHERE e.collaborator_id=? AND e.provider='discord' AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id
			WHERE s.session_hash=? AND s.collaborator_id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)`)
		.bind(identity.collaboratorId, identity.sessionHash, identity.collaboratorId).first<{ externalUserId: string; linkedAt: number }>();
	if (!linked) return false;
	const eventId = await discordLinkedEventId(flow, linked.externalUserId);
	return !!await db.prepare(`SELECT 1 FROM account_identity_audit a WHERE a.id=? AND a.collaborator_id=? AND a.provider='discord' AND a.action='linked' AND a.created_at=?
		AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id
			WHERE s.session_hash=? AND s.collaborator_id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)`)
		.bind(eventId, identity.collaboratorId, linked.linkedAt, identity.sessionHash, identity.collaboratorId).first();
}

async function finalizeDiscordFlow(db: D1Database, identity: WebIdentity, flow: { flowId: string; stateHash: string; origin: string }, profile: DiscordProfile) {
	const ts = now(), eventId = await discordLinkedEventId(flow, profile.id);
	try {
		const result = await db.batch([
			db.prepare(`UPDATE discord_link_flows SET stage='consuming',external_user_id=?,username=?,display_name=?,avatar_hash=?,code_verifier=NULL WHERE flow_id=? AND state_hash=? AND stage='exchanging' AND collaborator_id=? AND session_hash=? AND origin=? AND expires_at>unixepoch()
				AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND s.collaborator_id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)
				AND NOT EXISTS(SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord')`)
				.bind(profile.id, profile.username, profile.displayName, profile.avatar, flow.flowId, flow.stateHash, identity.collaboratorId, identity.sessionHash, flow.origin, identity.sessionHash, identity.collaboratorId, identity.collaboratorId),
			db.prepare(`INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at)
				SELECT ?, 'discord',external_user_id,username,display_name,avatar_hash,?,? FROM discord_link_flows WHERE flow_id=? AND state_hash=? AND stage='consuming' AND changes()=1
				AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND s.collaborator_id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)`)
				.bind(identity.collaboratorId, ts, ts, flow.flowId, flow.stateHash, identity.sessionHash, identity.collaboratorId),
			db.prepare("INSERT INTO account_identity_audit(id,collaborator_id,provider,action,created_at) SELECT ?,?,'discord','linked',? WHERE changes()=1")
				.bind(eventId, identity.collaboratorId, ts),
			db.prepare("DELETE FROM discord_link_flows WHERE flow_id=? AND stage='consuming' AND changes()=1").bind(flow.flowId),
		]);
		return result[0].meta.changes === 1 && result[1].meta.changes === 1 ? "linked" as const : "stale" as const;
	} catch (error) {
		if (/UNIQUE constraint failed: external_identities\./i.test(error instanceof Error ? error.message : "")) return "conflict" as const;
		throw error;
	}
}

async function completeDiscordLink(request: Request, env: Env) {
	const deadline = Date.now() + DISCORD_CALLBACK_BUDGET_MS;
	const upstreamWorkDeadline = deadline - DISCORD_REVOCATION_BUDGET_MS;
	const callbackUrl = discordCallbackUrl(request, env), identity = await getWebIdentity(request, env.rustkore_db, env);
	const url = new URL(request.url), state = url.searchParams.get("state");
	const redirectResult = (result: "processing" | "linked" | "conflict" | "cancelled" | "failed", flowId?: string, clear = true) => {
		const location = new URL("/", request.url); location.searchParams.set("discord-link", result); if (flowId && result !== "linked") location.searchParams.set("discord-flow", flowId); location.hash = "account";
		const headers = new Headers({ location: location.toString(), "cache-control": "no-store" }); if (flowId && clear) headers.append("set-cookie", clearDiscordFlowCookie(request, flowId));
		return new Response(null, { status: 303, headers });
	};
	if (!discordClientReady(env) || !callbackUrl) return json({ error: "Discord linking is not configured for this address" }, 503);
	if (await anonymousRateLimited(request, env, "discord-oauth-callback")) return redirectResult("failed");
	if (!identity || !state || url.searchParams.get("iss") !== "https://discord.com") return redirectResult("failed");
	const stateHash = await sha256(state), origin = new URL(request.url).origin;
	const candidate = await env.rustkore_db.prepare("SELECT flow_id AS flowId,stage,expires_at AS expiresAt FROM discord_link_flows WHERE state_hash=? AND collaborator_id=? AND session_hash=? AND origin=?")
		.bind(stateHash, identity.collaboratorId, identity.sessionHash, origin).first<{ flowId: string; stage: string; expiresAt: number }>();
	if (!candidate) {
		let completedFlow: { flowId: string; stateHash: string } | null = null;
		try {
			const match = Object.entries(parseCookies(request)).find(([name, value]) => name.startsWith("rk_discord_flow_") && value === state);
			const flowId = match?.[0].slice("rk_discord_flow_".length);
			if (flowId && /^[A-Za-z0-9_-]{32,64}$/.test(flowId)) completedFlow = { flowId, stateHash };
		} catch { /* Malformed cookies cannot prove a completed flow. */ }
		return redirectResult(completedFlow && await discordFlowWasLinked(env.rustkore_db, identity, completedFlow) ? "linked" : "failed");
	}
	if (discordFlowCookieFromRequest(request, candidate.flowId) !== state) return redirectResult("failed", candidate.flowId);
	const staleCallbackResult = (stage: string, expiresAt: number) => {
		if (expiresAt > now() && stage === "confirm") return redirectResult("processing", candidate.flowId, false);
		if (expiresAt > now() && stage === "exchanging") return redirectResult("processing", candidate.flowId, false);
		return redirectResult("failed", candidate.flowId);
	};
	if (candidate.stage !== "authorize" || candidate.expiresAt <= now()) return staleCallbackResult(candidate.stage, candidate.expiresAt);
	if (url.searchParams.has("error") || !url.searchParams.get("code")) {
		await env.rustkore_db.prepare("UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL WHERE flow_id=? AND stage='authorize'").bind(candidate.flowId).run();
		return redirectResult("cancelled", candidate.flowId);
	}
	const claimed = await env.rustkore_db.prepare(`UPDATE discord_link_flows SET stage='exchanging' WHERE flow_id=? AND state_hash=? AND stage='authorize' AND expires_at>unixepoch() AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND s.collaborator_id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL) RETURNING code_verifier AS codeVerifier`)
		.bind(candidate.flowId, stateHash, identity.sessionHash, identity.collaboratorId).first<{ codeVerifier: string }>();
	if (!claimed) {
		const current = await env.rustkore_db.prepare("SELECT stage,expires_at AS expiresAt FROM discord_link_flows WHERE flow_id=? AND state_hash=? AND collaborator_id=? AND session_hash=? AND origin=?")
			.bind(candidate.flowId, stateHash, identity.collaboratorId, identity.sessionHash, origin).first<{ stage: string; expiresAt: number }>();
		if (current) return staleCallbackResult(current.stage, current.expiresAt);
		return redirectResult(await discordFlowWasLinked(env.rustkore_db, identity, { flowId: candidate.flowId, stateHash }) ? "linked" : "failed", candidate.flowId);
	}
	const failExchange = async (reason: string) => {
		console.warn("Discord OAuth link stopped", { reason });
		await env.rustkore_db.prepare("UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL WHERE flow_id=? AND stage='exchanging'").bind(candidate.flowId).run();
		return redirectResult("failed", candidate.flowId);
	};
	let accessToken: string | null = null, profile: { id: string; username: string; displayName: string | null; avatar: string | null } | null = null, revoked = false, failure: string | null = null;
	let tokenResponse: Response | null = null;
	const basic = btoa(`${env.DISCORD_OAUTH_CLIENT_ID}:${env.DISCORD_OAUTH_CLIENT_SECRET}`);
	const form = new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code")!, redirect_uri: callbackUrl, code_verifier: claimed.codeVerifier });
	try {
		tokenResponse = await exchangeDiscordCode(signal => new Request("https://discord.com/api/v10/oauth2/token", { method: "POST", headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form, signal }), env, upstreamWorkDeadline);
	} catch { failure = "discord_request_failed"; }
	if (!failure && tokenResponse) {
		if (!tokenResponse.ok) failure = "token_exchange_rejected";
		else {
			let token: any;
			try { token = await tokenResponse.json<any>(); }
			catch { failure = "token_response_invalid"; }
			if (!failure) {
				if (!token || typeof token !== "object" || Array.isArray(token) || typeof token.access_token !== "string" || !/^[\x21-\x7e]+$/.test(token.access_token)) failure = "token_response_invalid";
				else {
					accessToken = token.access_token;
					const grantedScope = token.scope === undefined ? "identify" : token.scope;
					const optionalFieldsValid = (!Object.hasOwn(token, "expires_in") || (Number.isSafeInteger(token.expires_in) && token.expires_in >= 0))
						&& (!Object.hasOwn(token, "refresh_token") || (typeof token.refresh_token === "string" && /^[\x21-\x7e]+$/.test(token.refresh_token)));
					if (typeof token.token_type !== "string" || token.token_type.toLowerCase() !== "bearer" || !discordTokenScopeIsAllowed(grantedScope)) failure = "token_scope_invalid";
					else if (!optionalFieldsValid) failure = "token_response_invalid";
				}
			}
		}
	}
	if (!failure && accessToken) {
		let userResponse: Response | null = null;
		try { userResponse = await lookupDiscordIdentity(signal => new Request("https://discord.com/api/v10/users/@me", { headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }, signal }), env, upstreamWorkDeadline); }
		catch { failure = "discord_request_failed"; }
		if (!failure && userResponse) {
			if (!userResponse.ok) failure = "identity_lookup_rejected";
			else {
				let user: any;
				try { user = await userResponse.json<any>(); }
				catch { failure = "identity_response_invalid"; }
				if (!failure) {
					if (!user || typeof user !== "object" || Array.isArray(user) || typeof user.id !== "string" || !/^[0-9]{17,20}$/.test(user.id) || typeof user.username !== "string" || !user.username.trim() || (user.global_name != null && typeof user.global_name !== "string") || (user.avatar != null && typeof user.avatar !== "string")) failure = "identity_response_invalid";
					else profile = { id: user.id, username: user.username.slice(0, 100), displayName: typeof user.global_name === "string" ? user.global_name.slice(0, 100) : null, avatar: typeof user.avatar === "string" ? user.avatar.slice(0, 128) : null };
				}
			}
		}
	}
	if (accessToken) {
		let revoke: Response | null = null;
		try { revoke = await revokeDiscordToken(signal => new Request("https://discord.com/api/v10/oauth2/token/revoke", { method: "POST", headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams({ token: accessToken!, token_type_hint: "access_token" }), signal }), env, deadline); }
		catch { failure = "token_revocation_failed"; }
		if (!failure && revoke) {
			if (revoke.ok) revoked = true;
			else failure = "token_revocation_failed";
		}
	}
	if (failure || !profile || !revoked) return await failExchange(failure || (!profile ? "identity_processing_failed" : "token_revocation_failed"));
	let finalized: "linked" | "stale" | "conflict";
	try {
		finalized = await finalizeDiscordFlow(env.rustkore_db, identity, { flowId: candidate.flowId, stateHash, origin }, profile);
	} catch (error) {
		console.warn("Discord OAuth link stopped", { reason: "identity_persistence_failed" });
		await env.rustkore_db.prepare("UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE flow_id=? AND stage='exchanging'").bind(candidate.flowId).run().catch(() => {});
		return redirectResult("failed", candidate.flowId);
	}
	if (finalized === "conflict") {
		console.warn("Discord OAuth link stopped", { reason: "identity_conflict" });
		await env.rustkore_db.prepare("UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE flow_id=? AND stage='exchanging'").bind(candidate.flowId).run().catch(() => {});
		return redirectResult("conflict", candidate.flowId);
	}
	if (finalized !== "linked") return await failExchange("session_or_flow_invalidated");
	return redirectResult("linked", candidate.flowId);
}

async function unlinkDiscord(request: Request, env: Env, identity: WebIdentity) {
	const body = await request.json<any>();
	if (body?.confirm !== true) return json({ error: "Explicit confirmation is required to disconnect Discord." }, 400);
	const ts = now(), eventId = id(), guard = webCommitGuard(identity);
	const activeFlows = await env.rustkore_db.prepare("SELECT flow_id AS flowId FROM discord_link_flows WHERE collaborator_id=? AND session_hash=? AND stage IN ('authorize','exchanging','confirm')").bind(identity.collaboratorId, identity.sessionHash).all<{ flowId: string }>();
	const result = await env.rustkore_db.batch([
		env.rustkore_db.prepare(`DELETE FROM external_identities WHERE collaborator_id=? AND provider='discord' AND ${guard.sql}`).bind(identity.collaboratorId, ...guard.bindings),
		env.rustkore_db.prepare(`INSERT INTO account_identity_audit(id,collaborator_id,provider,action,created_at) SELECT ?,?,'discord','unlinked',? WHERE changes()=1`).bind(eventId, identity.collaboratorId, ts),
		env.rustkore_db.prepare(`UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm') AND EXISTS(SELECT 1 FROM account_identity_audit WHERE id=? AND action='unlinked')`).bind(identity.collaboratorId, eventId),
	]);
	if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "No Discord account was connected, or your session changed." }, 409);
	const headers = new Headers({ "cache-control": "no-store" });
	for (const flow of activeFlows.results) headers.append("set-cookie", clearDiscordFlowCookie(request, flow.flowId));
	return json({ disconnected: true }, 200, headers);
}

async function cancelDiscordLink(request: Request, env: Env, identity: WebIdentity) {
	const body = await request.json<any>(), flowId = typeof body?.flowId === "string" ? body.flowId : "";
	if (!/^[A-Za-z0-9_-]{32,64}$/.test(flowId)) return json({ error: "The Discord flow could not be found. Start again from Connected accounts." }, 404);
	const state = discordFlowCookieFromRequest(request, flowId), guard = webCommitGuard(identity);
	if (state) await env.rustkore_db.prepare(`UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE flow_id=? AND state_hash=? AND collaborator_id=? AND session_hash=? AND stage IN ('authorize','exchanging','confirm') AND ${guard.sql}`)
		.bind(flowId, await sha256(state), identity.collaboratorId, identity.sessionHash, ...guard.bindings).run();
	return json({ cancelled: true }, 200, { "cache-control": "no-store", "set-cookie": clearDiscordFlowCookie(request, flowId) });
}

function setting(value: string | undefined, fallback: number, minimum: number, maximum: number) {
	const parsed = Number(value);
	return Number.isInteger(parsed) ? Math.max(minimum, Math.min(maximum, parsed)) : fallback;
}
function minimumLeaseDurationForRetry(heartbeatSeconds: number) {
	const cached = minimumLeaseCache.get(heartbeatSeconds);
	if (cached) return cached;
	const spread = Math.max(1, Math.floor(heartbeatSeconds * 0.1)), minimumRecoverySlack = 90;
	let floor = 3600;
	for (let duration = 3600; duration >= heartbeatSeconds + 30; duration--) {
		const threshold = Math.max(heartbeatSeconds * 2, Math.floor(duration / 2));
		let safe = true;
		for (let interval = heartbeatSeconds - spread; interval <= heartbeatSeconds + spread; interval++) {
			const beatsUntilRenewal = duration <= threshold ? 1 : Math.ceil((duration - threshold) / interval);
			if (duration - beatsUntilRenewal * interval < minimumRecoverySlack) { safe = false; break; }
		}
		if (!safe) break;
		floor = duration;
	}
	minimumLeaseCache.set(heartbeatSeconds, floor);
	return floor;
}
function leaseTiming(env: Env) {
	const heartbeatIntervalSeconds = setting(env.HEARTBEAT_INTERVAL_SECONDS, DEFAULT_HEARTBEAT_SECONDS, 30, 600);
	const minimumDuration = minimumLeaseDurationForRetry(heartbeatIntervalSeconds);
	const duration = setting(env.LEASE_DURATION_SECONDS, Math.max(DEFAULT_LEASE_SECONDS, heartbeatIntervalSeconds + 30, minimumDuration), minimumDuration, 3600);
	return { heartbeatIntervalSeconds, duration, threshold: Math.max(heartbeatIntervalSeconds * 2, Math.floor(duration / 2)) };
}
function jitteredHeartbeatInterval(base: number) {
	const spread = Math.max(1, Math.floor(base * 0.1));
	return Math.max(30, base - spread + Math.floor(Math.random() * (spread * 2 + 1)));
}

async function rateLimited(identity: Identity, method: string, env: Env): Promise<number | null> {
	const bucket = method === "heartbeat" ? "heartbeat" : ["get_progress", "get_activity"].includes(method) ? "expensive-read" : ["claim_task", "release_task", "submit_task", "review_task"].in…29056 tokens truncated…_at=?,verified_by=?,verified_at=?,last_change_id=?,change_reason=?
				WHERE feature_id=? AND scenario='actual' AND state=? AND EXISTS (SELECT 1 FROM roadmap_features WHERE id=? AND active=1) AND ${requestCommitGuard.sql} RETURNING feature_id`)
				.bind(state, identity.collaboratorId, ts, state === "verified" ? identity.collaboratorId : null, state === "verified" ? ts : null, changeId, body.reason.trim(), featureId, oldState, featureId, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,?,?,?,json_object('from',?,'to',?,'reason',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_status WHERE feature_id=? AND scenario='actual' AND last_change_id=?)`)
				.bind(changeId, featureId, identity.collaboratorId, state === "verified" ? "feature.verified" : oldState === "verified" ? "feature.invalidated" : "feature.state_changed", oldState, state, body.reason.trim(), ts, featureId, changeId),
		]);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Feature state changed concurrently; reload and retry" }, 409);
		invalidateRoadmap();
		return json({ updated: true, featureId, state });
	}
	const roadmapTaskMatch = path.match(/^\/api\/admin\/roadmap\/features\/([^/]+)\/tasks(?:\/([^/]+))?$/);
	if (roadmapTaskMatch && (request.method === "POST" || request.method === "DELETE")) {
		const featureId = decodeURIComponent(roadmapTaskMatch[1]), taskId = decodeURIComponent(roadmapTaskMatch[2] ?? String((await request.json<any>()).taskId ?? ""));
		if (!taskId || taskId.length > 100) return json({ error: "Provide a valid task ID" }, 400);
		const changeId = id(), ts = now();
		if (request.method === "POST") {
			const linkId = id(), result = await db.batch([
				db.prepare(`INSERT INTO roadmap_feature_tasks (id,feature_id,task_id,scenario,linked_by,linked_at,active,updated_by,updated_at,last_change_id)
					SELECT ?,f.id,t.id,'actual',?,?,1,?,?,? FROM roadmap_features f JOIN tasks t ON t.id=? WHERE f.id=? AND f.active=1 AND ${requestCommitGuard.sql}
					ON CONFLICT(feature_id,task_id,scenario) DO UPDATE SET active=1,linked_by=excluded.linked_by,linked_at=excluded.linked_at,updated_by=excluded.updated_by,updated_at=excluded.updated_at,last_change_id=excluded.last_change_id WHERE roadmap_feature_tasks.active=0`)
					.bind(linkId, identity.collaboratorId, ts, identity.collaboratorId, ts, changeId, taskId, featureId, ...requestCommitGuard.bindings),
				db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
					SELECT ?,?,?, 'feature.task_linked',json_object('taskId',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_tasks WHERE feature_id=? AND task_id=? AND scenario='actual' AND active=1 AND last_change_id=?)`).bind(changeId, featureId, identity.collaboratorId, taskId, ts, featureId, taskId, changeId),
			]);
			if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Task or feature was not found, or this task is already linked" }, 409);
			return json({ linked: true, featureId, taskId }, 201);
		}
		const existing = await db.prepare("SELECT id FROM roadmap_feature_tasks WHERE feature_id=? AND task_id=? AND scenario='actual' AND active=1").bind(featureId, taskId).first<any>();
		if (!existing) return json({ linked: false, unchanged: true });
		const result = await db.batch([
			db.prepare(`UPDATE roadmap_feature_tasks SET active=0,updated_by=?,updated_at=?,last_change_id=? WHERE id=? AND active=1 AND ${requestCommitGuard.sql}`).bind(identity.collaboratorId, ts, changeId, existing.id, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,?,?, 'feature.task_unlinked',json_object('taskId',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_tasks WHERE id=? AND active=0 AND last_change_id=?)`).bind(changeId, featureId, identity.collaboratorId, taskId, ts, existing.id, changeId),
		]);
		return json({ linked: false, featureId, taskId, changed: (result[0].meta.changes ?? 0) === 1 });
	}
	const roadmapEvidenceMatch = path.match(/^\/api\/admin\/roadmap\/evidence\/([^/]+)$/);
	const roadmapEvidenceCreateMatch = path.match(/^\/api\/admin\/roadmap\/features\/([^/]+)\/evidence$/);
	if (roadmapEvidenceCreateMatch && request.method === "POST") {
		const featureId = decodeURIComponent(roadmapEvidenceCreateMatch[1]), body = await request.json<any>();
		if (Object.keys(body).some((key) => !["url", "label", "description"].includes(key))) return json({ error: "Unsupported evidence field" }, 400);
		let evidenceUrl: URL; try { evidenceUrl = new URL(text(body.url, "url", 2048)); } catch { return json({ error: "Evidence URL must be a valid public HTTPS URL" }, 400); }
		if (evidenceUrl.protocol !== "https:" || evidenceUrl.username || evidenceUrl.password || !evidenceUrl.hostname.includes(".") || evidenceUrl.hostname === "localhost" || evidenceUrl.hostname.endsWith(".localhost") || evidenceUrl.hostname.endsWith(".local") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(evidenceUrl.hostname) || evidenceUrl.hostname.startsWith("[")) return json({ error: "Evidence URL must use a public HTTPS hostname without embedded credentials" }, 400);
		const label = text(body.label, "label", 160), description = text(body.description, "description", 800), evidenceId = id(), changeId = id(), ts = now();
		const result = await db.batch([
			db.prepare(`INSERT INTO roadmap_feature_evidence (id,feature_id,scenario,url,label,description,is_valid,created_by,created_at,last_change_id)
				SELECT ?,id,'actual',?,?,?,1,?,?,? FROM roadmap_features WHERE id=? AND active=1 AND ${requestCommitGuard.sql}`).bind(evidenceId, evidenceUrl.toString(), label, description, identity.collaboratorId, ts, changeId, featureId, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,?,?, 'feature.evidence_added',json_object('evidenceId',?,'label',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_evidence WHERE id=?)`).bind(changeId, featureId, identity.collaboratorId, evidenceId, label, ts, evidenceId),
		]);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Active feature not found" }, 404);
		return json({ evidenceId, featureId }, 201);
	}
	if (roadmapEvidenceMatch && request.method === "PATCH") {
		const evidenceId = decodeURIComponent(roadmapEvidenceMatch[1]), body = await request.json<any>();
		if (typeof body.valid !== "boolean" || typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 800 || Object.keys(body).some((key) => !["valid", "reason"].includes(key))) return json({ error: "Set valid and provide a reason (8–800 characters)" }, 400);
		const evidence = await db.prepare("SELECT feature_id AS featureId,is_valid AS valid FROM roadmap_feature_evidence WHERE id=? AND scenario='actual'").bind(evidenceId).first<any>();
		if (!evidence) return json({ error: "Roadmap evidence not found" }, 404);
		if (Boolean(evidence.valid) === body.valid) return json({ updated: false, unchanged: true });
		const changeId = id(), ts = now(), statusChangeId = id();
		const batch = [
			db.prepare(`UPDATE roadmap_feature_evidence SET is_valid=?,invalidated_by=?,invalidated_at=?,last_change_id=? WHERE id=? AND is_valid=? AND ${requestCommitGuard.sql}`).bind(body.valid ? 1 : 0, body.valid ? null : identity.collaboratorId, body.valid ? null : ts, changeId, evidenceId, evidence.valid ? 1 : 0, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,?,?,?,json_object('evidenceId',?,'valid',?,'reason',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_evidence WHERE id=? AND last_change_id=?)`)
				.bind(changeId, evidence.featureId, identity.collaboratorId, body.valid ? "feature.evidence_revalidated" : "feature.evidence_invalidated", evidenceId, body.valid, body.reason.trim(), ts, evidenceId, changeId),
		];
		if (!body.valid) {
			batch.push(db.prepare(`UPDATE roadmap_feature_status SET state='testing',updated_by=?,updated_at=?,verified_by=NULL,verified_at=NULL,last_change_id=?,change_reason=?
				WHERE feature_id=? AND scenario='actual' AND state='verified' AND NOT EXISTS(SELECT 1 FROM roadmap_feature_evidence WHERE feature_id=? AND scenario='actual' AND is_valid=1)`)
				.bind(identity.collaboratorId, ts, statusChangeId, `Validation evidence invalidated: ${body.reason.trim()}`, evidence.featureId, evidence.featureId));
			batch.push(db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,?,?, 'feature.invalidated',json_object('from','verified','to','testing','reason',?),?,'actual' WHERE EXISTS(SELECT 1 FROM roadmap_feature_status WHERE feature_id=? AND scenario='actual' AND last_change_id=?)`)
				.bind(statusChangeId, evidence.featureId, identity.collaboratorId, body.reason.trim(), ts, evidence.featureId, statusChangeId));
		}
		const result = await db.batch(batch);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Evidence changed concurrently; reload and retry" }, 409);
		invalidateRoadmap();
		return json({ updated: true, featureId: evidence.featureId, valid: body.valid });
	}
	if (path === "/api/tokens" && request.method === "GET") {
		const rows = await db.prepare(`SELECT t.id AS tokenId,t.role,t.credential_scope AS scope,t.name,t.created_at AS createdAt,t.revoked_at AS revokedAt,t.expires_at AS expiresAt,t.last_used_at AS lastUsedAt,a.name AS agentName
			FROM tokens t LEFT JOIN agents a ON a.id=t.agent_id WHERE t.collaborator_id=? ORDER BY t.created_at DESC LIMIT 100`).bind(identity.collaboratorId).all();
		return json({ tokens: rows.results }, 200, { "cache-control": "no-store" });
	}
	if (path === "/api/tokens" && request.method === "POST") {
		const body = await request.json<any>(), scope: CredentialScope = body.scope ?? (body.role === "admin" ? "admin" : body.role === "reviewer" ? "review" : "collaborate");
		if (!("collaborate review maintain release admin".split(" ") as string[]).includes(scope)) return json({ error: "Unknown token scope" }, 400);
		if (scope !== "collaborate") {
			try { await authorizeCapability(identity, scope, env, true); }
			catch (error) {
				if (error instanceof AuthorizationUnavailable) return json({ error: error.message }, 503, { "retry-after": "30" });
				return json({ error: error instanceof Error ? error.message : "Credential scope is not allowed" }, 403);
			}
		}
		const count = await db.prepare("SELECT COUNT(*) AS count FROM tokens WHERE collaborator_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>unixepoch())").bind(identity.collaboratorId).first<any>();
		if (Number(count?.count ?? 0) >= 20) return json({ error: "Revoke an unused token before creating another (limit: 20 active tokens)" }, 409);
		try {
			const created = await issueAgentCredential(db, identity.collaboratorId, optText(body.name, 120), scope, env, identity);
			return json(created, 201, { "cache-control": "no-store" });
		} catch (error) {
			const message = error instanceof Error ? error.message : "";
			return /UNIQUE|unique constraint|active token limit/i.test(message) ? json({ error: "The agent name is in use or the 20 active-token limit was reached" }, 409) : json({ error: "Credential storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
		}
	}
	const rotateMatch = path.match(/^\/api\/tokens\/([^/]+)\/rotate$/);
	if (rotateMatch && request.method === "POST") {
		const tokenId = decodeURIComponent(rotateMatch[1]), guard = webCommitGuard(identity), nextId = id(), raw = `rk_${randomSecret(48)}`, nextHash = await sha256(raw), ts = now();
		const existing = await db.prepare(`SELECT role,credential_scope AS scope,agent_id AS agentId,name FROM tokens WHERE id=? AND collaborator_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>unixepoch())`).bind(tokenId, identity.collaboratorId).first<any>();
		if (!existing) return json({ error: "Credential is missing, expired, revoked, or belongs to another account" }, 404);
		if (existing.scope !== "collaborate") {
			try { await authorizeCapability(identity, existing.scope, env, true); }
			catch (error) { if (error instanceof AuthorizationUnavailable) return json({ error: error.message }, 503, { "retry-after": "30" }); return json({ error: "Current GitHub capability does not allow rotating this credential" }, 403); }
		}
		const rotated = await db.batch([
			db.prepare(`UPDATE tokens SET revoked_at=? WHERE id=? AND collaborator_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>unixepoch()) AND ${guard.sql}`).bind(ts, tokenId, identity.collaboratorId, ...guard.bindings),
			db.prepare(`INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,name,expires_at,created_at)
				SELECT ?,?,role,credential_scope,collaborator_id,agent_id,name,unixepoch()+?,? FROM tokens WHERE id=? AND collaborator_id=? AND revoked_at=? AND changes()=1 AND EXISTS(SELECT 1 FROM web_sessions WHERE session_hash=? AND collaborator_id=? AND expires_at>unixepoch())`)
				.bind(nextId, nextHash, credentialTtl(existing.scope, env), ts, tokenId, identity.collaboratorId, ts, identity.sessionHash, identity.collaboratorId),
			db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,'credential.rotated',json_object('previousTokenId',?,'tokenId',?),? WHERE changes()=1`)
				.bind(id(), identity.collaboratorId, tokenId, nextId, ts),
		]);
		if ((rotated[1].meta.changes ?? 0) !== 1) return json({ error: "Credential changed concurrently; reload and retry" }, 409);
		return json({ token: raw, tokenId: nextId, role: existing.role, scope: existing.scope, agentId: existing.agentId, name: existing.name, expiresAt: ts + credentialTtl(existing.scope, env) }, 201, { "cache-control": "no-store" });
	}
	const tokenMatch = path.match(/^\/api\/tokens\/([^/]+)$/);
	if (tokenMatch && request.method === "DELETE") {
		const revoked = await revokeCredential(db, decodeURIComponent(tokenMatch[1]), identity.collaboratorId, "Credential revoked by its owner", identity.collaboratorId, webCommitGuard(identity), env.DISCORD_EVENT_DELIVERY_ENABLED === "true");
		return json({ revoked });
	}
	if (path === "/api/admin/context" && request.method === "GET") {
		const row = await db.prepare("SELECT content,updated_at AS updatedAt FROM project_context WHERE id='default'").first<any>();
		return json(row ?? { content: "", updatedAt: null }, 200, { "cache-control": "no-store" });
	}
	if (path === "/api/admin/context" && request.method === "PUT") {
		const body = await request.json<any>();
		if (typeof body.content !== "string" || body.content.length > 20_000) return json({ error: "content must be text up to 20000 characters" }, 400);
		const ts=now(),changeId=id();
		const result=await db.batch([
			db.prepare(`INSERT INTO project_context (id,content,updated_at,updated_by) SELECT 'default',?,?,? WHERE ${requestCommitGuard.sql}
				ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at,updated_by=excluded.updated_by
				WHERE project_context.content<>excluded.content AND ${requestCommitGuard.sql} RETURNING id`).bind(body.content,ts,identity.collaboratorId, ...requestCommitGuard.bindings, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
				SELECT ?,NULL,?,'project_context.updated',?,? WHERE changes()=1`)
				.bind(changeId,identity.collaboratorId,JSON.stringify({language:"en"}),ts),
		]);
		invalidateContext();
		return json({ updated: (result[0].meta.changes??0)===1, auditRecorded:(result[1].meta.changes??0)===1 });
	}
	if (path === "/api/admin/collaborators" && request.method === "GET") {
		const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 50) || 50));
		let cursor: { login: string; id: string } | null = null;
		if (url.searchParams.has("cursor")) {
			try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { return json({ error: "Invalid cursor" }, 400); }
			if (!cursor || typeof cursor.login !== "string" || typeof cursor.id !== "string") return json({ error: "Invalid cursor" }, 400);
		}
		const rows = await db.prepare(`SELECT c.id,c.name,c.github_login AS login,c.avatar_url AS avatarUrl,
			c.suspended_at AS suspendedAt,c.operationally_closed_at AS operationallyClosedAt,c.created_at AS createdAt,COUNT(DISTINCT i.id) AS integratedCount,
			(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id) AS reviewCount,
			(SELECT json_group_array(json_object('id',r.id,'code',r.code,'rationale',r.rationale,'awardedAt',r.awarded_at)) FROM (SELECT id,code,rationale,awarded_at FROM collaborator_recognitions WHERE collaborator_id=c.id ORDER BY awarded_at DESC,id DESC LIMIT 20) r) AS recognitionsJson
			FROM collaborators c LEFT JOIN agents a ON a.collaborator_id=c.id LEFT JOIN submissions s ON s.agent_id=a.id
			LEFT JOIN integrations i ON i.submission_id=s.id WHERE (? IS NULL OR c.github_login>? OR (c.github_login=? AND c.id>?))
			AND c.github_user_id IS NOT NULL GROUP BY c.id ORDER BY c.github_login ASC,c.id ASC LIMIT ?`)
			.bind(cursor ? 1 : null, cursor?.login ?? "", cursor?.login ?? "", cursor?.id ?? "", limit + 1).all<any>();
		const hasMore = rows.results.length > limit, page = rows.results.slice(0, limit), last = page.at(-1);
		return json({ collaborators: page.map((person: any) => { try { return { ...person, recognitions: JSON.parse(person.recognitionsJson ?? "[]") }; } catch { return { ...person, recognitions: [] }; } }), nextCursor: hasMore && last ? btoa(JSON.stringify({ login: last.login, id: last.id })) : null });
	}
	const privacyMatch=path.match(/^\/api\/admin\/collaborators\/([^/]+)\/privacy\/(inventory|export|plan|apply|verify)$/);
	if(privacyMatch) {
		const collaboratorId=decodeURIComponent(privacyMatch[1]), operation=privacyMatch[2];
		try {
			const category=url.searchParams.get("category")??undefined,offsetText=url.searchParams.get("offset")??"0",offset=Number(offsetText);
			if(!/^\d+$/.test(offsetText)||!Number.isSafeInteger(offset)||offset>1_000_000)return json({error:"Provide a valid bounded page offset"},400,{"cache-control":"no-store"});
			if(operation==="inventory"&&request.method==="GET")return json(await buildPrivacyInventory(db,collaboratorId,{mode:"inventory",limitPerCategory:25,...(category?{category}:{}),offsetPerCategory:offset}),200,{"cache-control":"no-store"});
			if(operation==="export"&&request.method==="GET")return json(await buildPrivacyInventory(db,collaboratorId,{mode:"export",limitPerCategory:25,...(category?{category}:{}),offsetPerCategory:offset}),200,{"cache-control":"no-store","content-disposition":"attachment; filename=rustkore-privacy-export-candidate.json"});
			if(operation==="plan"&&request.method==="GET")return json({...await buildPrivacyTreatmentPlan(db,collaboratorId),treatmentExecutionEnabled:env.PRIVACY_TREATMENT_ENABLED==="true"},200,{"cache-control":"no-store"});
			if(operation==="verify"&&request.method==="GET")return json(await verifyPrivacyTreatment(db,collaboratorId),200,{"cache-control":"no-store"});
			if(operation==="apply"&&request.method==="POST") {
				if(env.PRIVACY_TREATMENT_ENABLED!=="true")return json({error:"Irreversible privacy treatment is disabled in this environment"},503,{"cache-control":"no-store"});
				const body=await request.json<any>();
				if(Object.keys(body??{}).some(key=>!["approved","approvedPlanFingerprint","caseReference"].includes(key))||body?.approved!==true||typeof body?.approvedPlanFingerprint!=="string"||!/^[A-Z0-9][A-Z0-9._/-]{5,63}$/.test(String(body?.caseReference??"")))return json({error:"Explicit approval, current plan fingerprint, and a non-identifying case reference are required"},400,{"cache-control":"no-store"});
				const result=await applyPrivacyTreatment(db,collaboratorId,{approved:true,approvedPlanFingerprint:body.approvedPlanFingerprint},webCommitGuard(identity));
				return json(result,200,{"cache-control":"no-store"});
			}
		} catch { return json({error:"Privacy operation could not be completed; database details were withheld"},500,{"cache-control":"no-store"}); }
		return json({error:"Method not allowed"},405,{allow:"GET, POST","cache-control":"no-store"});
	}
	const operationalClosureMatch = path.match(/^\/api\/admin\/collaborators\/([^/]+)\/operational-closure$/);
	if (operationalClosureMatch && request.method === "POST") {
		const collaboratorId = decodeURIComponent(operationalClosureMatch[1]), body = await request.json<any>();
		if (Object.keys(body ?? {}).some((key) => key !== "reason") || typeof body?.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 800) return json({ error: "Provide a reason between 8 and 800 characters" }, 400);
		if (collaboratorId === identity.collaboratorId) return json({ error: "An administrator cannot operationally close their own account" }, 409);
		const alreadyClosed = await db.prepare("SELECT operationally_closed_at AS closedAt FROM collaborators WHERE id=?").bind(collaboratorId).first<any>();
		if (alreadyClosed?.closedAt) return json({ closed: true, alreadyClosed: true, irreversibleDataTreatment: false }, 200, { "cache-control": "no-store" });
		const ts = now(), eventId = id(), marker = `released:${id()}`, reason = body.reason.trim(), guard = webCommitGuard(identity);
		const result = await db.batch([
			db.prepare(`UPDATE collaborators SET operationally_closed_at=? WHERE id=? AND github_user_id IS NOT NULL AND operationally_closed_at IS NULL AND NOT EXISTS(SELECT 1 FROM tokens privileged WHERE privileged.collaborator_id=collaborators.id AND privileged.role='admin' AND privileged.revoked_at IS NULL AND (privileged.expires_at IS NULL OR privileged.expires_at>unixepoch())) AND ${guard.sql} RETURNING id`).bind(ts, collaboratorId, ...guard.bindings),
			db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,'collaborator.operationally_closed',json_object('collaboratorId',?,'reason',?),? WHERE changes()=1`).bind(eventId, identity.collaboratorId, collaboratorId, reason, ts),
			db.prepare("UPDATE tokens SET revoked_at=? WHERE collaborator_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM activity WHERE id=?)").bind(ts, collaboratorId, eventId),
			db.prepare("DELETE FROM web_sessions WHERE collaborator_id=? AND EXISTS(SELECT 1 FROM activity WHERE id=?)").bind(collaboratorId, eventId),
			db.prepare(`UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(collaboratorId, eventId),
			db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=? WHERE status='claimed' AND assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) AND EXISTS(SELECT 1 FROM activity WHERE id=?) RETURNING id`).bind(marker, ts, collaboratorId, eventId),
			db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT 'reservation-release:'||?||':'||id,id,?,'reservation.released',json_object('reason',?,'releaseMarker',?),? FROM tasks WHERE lease_id=?`).bind(marker, identity.collaboratorId, reason, marker, ts, marker),
			...(env.DISCORD_EVENT_DELIVERY_ENABLED === "true" ? [taskEventsForReleasedLeaseStatement(db, marker)] : []),
			db.prepare("UPDATE tasks SET lease_id=NULL WHERE status='open' AND lease_id=?").bind(marker),
		]);
		if ((result[0].meta.changes ?? 0) !== 1) {
			const current = await db.prepare("SELECT operationally_closed_at AS closedAt FROM collaborators WHERE id=?").bind(collaboratorId).first<any>();
			if (current?.closedAt) return json({ closed: true, alreadyClosed: true, irreversibleDataTreatment: false }, 200, { "cache-control": "no-store" });
			return json({ error: "Collaborator is unavailable, privileged, or changed concurrently; verify project administration before retrying" }, 409);
		}
		invalidateDashboard();
		return json({ closed: true, alreadyClosed: false, credentialsRevoked: result[2].meta.changes ?? 0, sessionsInvalidated: result[3].meta.changes ?? 0, discordFlowsCancelled: result[4].meta.changes ?? 0, reservationsReleased: result[5].meta.changes ?? 0, historyPreserved: true, irreversibleDataTreatment: false }, 200, { "cache-control": "no-store" });
	}
	const operationalReopenMatch = path.match(/^\/api\/admin\/collaborators\/([^/]+)\/operational-reopen$/);
	if (operationalReopenMatch && request.method === "POST") {
		const collaboratorId = decodeURIComponent(operationalReopenMatch[1]), body = await request.json<any>();
		if (Object.keys(body ?? {}).some((key) => key !== "reason") || typeof body?.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 800) return json({ error: "Provide a reason between 8 and 800 characters" }, 400);
		if (collaboratorId === identity.collaboratorId) return json({ error: "A different administrator must authorize operational recovery" }, 409);
		const ts = now(), eventId = id(), guard = webCommitGuard(identity), reason = body.reason.trim();
		const result = await db.batch([
			db.prepare(`UPDATE collaborators SET operationally_closed_at=NULL WHERE id=? AND operationally_closed_at IS NOT NULL AND github_user_id IS NOT NULL AND ${guard.sql} RETURNING id`).bind(collaboratorId, ...guard.bindings),
			db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,'collaborator.operationally_reopened',json_object('collaboratorId',?,'reason',?),? WHERE changes()=1`).bind(eventId, identity.collaboratorId, collaboratorId, reason, ts),
		]);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Collaborator is not operationally closed or changed concurrently" }, 409);
		return json({ reopened: true, sessionsRestored: false, credentialsRestored: false, discordFlowsRestored: false }, 200, { "cache-control": "no-store" });
	}
	const collaboratorMatch = path.match(/^\/api\/admin\/collaborators\/([^/]+)$/);
	if (collaboratorMatch && request.method === "PATCH") {
		const body = await request.json<any>(), collaboratorId = decodeURIComponent(collaboratorMatch[1]);
		if (typeof body.suspended !== "boolean" || Object.keys(body).some((key) => !["suspended", "reason"].includes(key))) return json({ error: "Set suspended to a boolean and optional reason" }, 400);
		if (body.suspended === true && collaboratorId === identity.collaboratorId) return json({ error: "An administrator cannot suspend their own account" }, 409);
		const ts = now(), reason = optText(body.reason, 800) ?? (body.suspended ? "Suspended by administrator" : "Restored by administrator"), guard = webCommitGuard(identity), eventId = id(), marker = `released:${id()}`;
		const statements: D1PreparedStatement[] = [
			db.prepare(`UPDATE collaborators SET suspended_at=? WHERE id=? AND github_user_id IS NOT NULL AND ${body.suspended ? "suspended_at IS NULL" : "suspended_at IS NOT NULL"} AND ${guard.sql} RETURNING id`).bind(body.suspended ? ts : null, collaboratorId, ...guard.bindings),
			db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,?,json_object('collaboratorId',?,'reason',?),? WHERE changes()=1`).bind(eventId, identity.collaboratorId, body.suspended ? "collaborator.suspended" : "collaborator.restored", collaboratorId, reason, ts),
		];
		if (body.suspended) {
			statements.push(db.prepare(`UPDATE tokens SET revoked_at=? WHERE collaborator_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(ts, collaboratorId, eventId));
			statements.push(db.prepare(`DELETE FROM web_sessions WHERE collaborator_id=? AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(collaboratorId, eventId));
			statements.push(db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=? WHERE status='claimed' AND assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) AND EXISTS(SELECT 1 FROM activity WHERE id=?) RETURNING id`).bind(marker, ts, collaboratorId, eventId));
			statements.push(db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT 'reservation-release:'||?||':'||id,id,?,'reservation.released',json_object('reason',?,'releaseMarker',?),? FROM tasks WHERE lease_id=?`).bind(marker, identity.collaboratorId, reason, marker, ts, marker));
			if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") statements.push(taskEventsForReleasedLeaseStatement(db, marker));
			statements.push(db.prepare("UPDATE tasks SET lease_id=NULL WHERE status='open' AND lease_id=?").bind(marker));
		}
		const result = await db.batch(statements);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Collaborator changed concurrently or was not found" }, 409);
		invalidateDashboard();
		return json({ updated: true, suspended: body.suspended });
	}
	if (path === "/api/admin/reservations" && request.method === "GET") {
		const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 50) || 50));
		let cursor: { leaseUntil: number; taskId: string } | null = null;
		if (url.searchParams.has("cursor")) { try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { return json({ error: "Invalid cursor" }, 400); } }
		if (cursor && (!Number.isInteger(cursor.leaseUntil) || typeof cursor.taskId !== "string")) return json({ error: "Invalid cursor" }, 400);
		const rows = await db.prepare(`SELECT t.id AS taskId,t.title,t.module,t.complexity,t.lease_started_at AS leaseStartedAt,t.lease_until AS leaseUntil,t.lease_max_until AS leaseMaxUntil,
			a.id AS agentId,a.name AS agentName,c.id AS collaboratorId,c.github_login AS collaboratorLogin,c.name AS collaboratorName FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id JOIN collaborators c ON c.id=a.collaborator_id
			WHERE t.status='claimed' AND t.lease_until>unixepoch() AND (? IS NULL OR t.lease_until>? OR (t.lease_until=? AND t.id>?)) ORDER BY t.lease_until ASC,t.id ASC LIMIT ?`)
			.bind(cursor ? 1 : null, cursor?.leaseUntil ?? 0, cursor?.leaseUntil ?? 0, cursor?.taskId ?? "", limit + 1).all<any>();
		const hasMore = rows.results.length > limit, reservations = rows.results.slice(0, limit), last = reservations.at(-1);
		return json({ reservations, nextCursor: hasMore && last ? btoa(JSON.stringify({ leaseUntil: last.leaseUntil, taskId: last.taskId })) : null }, 200, { "cache-control": "no-store" });
	}
	const reservationAction = path.match(/^\/api\/admin\/reservations\/([^/]+)\/(release|extend)$/);
	if (reservationAction && request.method === "POST") {
		const taskId = decodeURIComponent(reservationAction[1]), action = reservationAction[2], body = await request.json<any>(), reason = typeof body.reason === "string" ? body.reason.trim() : "";
		if (reason.length < 8 || reason.length > 800) return json({ error: "Provide a reason between 8 and 800 characters" }, 400);
		const guard = webCommitGuard(identity), ts = now(), eventId = id();
		if (action === "release") {
			const marker = `released:${id()}`;
			const result = await db.batch([
				db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=? WHERE id=? AND status='claimed' AND lease_until>unixepoch() AND ${guard.sql} RETURNING id`).bind(marker, ts, taskId, ...guard.bindings),
				db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,?,'reservation.admin_released',json_object('reason',?),? FROM tasks WHERE id=? AND lease_id=? AND changes()=1`).bind(eventId, identity.collaboratorId, reason, ts, taskId, marker),
				...(env.DISCORD_EVENT_DELIVERY_ENABLED === "true" ? [taskEventOutboxStatement(db, taskId, eventId)] : []),
				db.prepare("UPDATE tasks SET lease_id=NULL WHERE id=? AND status='open' AND lease_id=?").bind(taskId, marker),
			]);
			if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Reservation is no longer active" }, 409);
		} else {
			const seconds = body.seconds;
			if (!Number.isInteger(seconds) || seconds < 3600 || seconds > 2592000) return json({ error: "seconds must be an integer from 3600 to 2592000" }, 400);
			const result = await db.batch([
				db.prepare(`UPDATE tasks SET lease_max_until=lease_max_until+?,lease_until=MIN(lease_max_until+?,MAX(lease_until,unixepoch()+?)),updated_at=? WHERE id=? AND status='claimed' AND lease_until>unixepoch() AND lease_max_until>=lease_until AND ${guard.sql} RETURNING lease_until AS leaseUntil,lease_max_until AS leaseMaxUntil`).bind(seconds, seconds, seconds, ts, taskId, ...guard.bindings),
				db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,?,'reservation.admin_extended',json_object('reason',?,'seconds',?),? FROM tasks WHERE id=? AND updated_at=? AND changes()=1`).bind(eventId, identity.collaboratorId, reason, seconds, ts, taskId, ts),
			]);
			if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Reservation is no longer active" }, 409);
		}
		invalidateDashboard();
		return json({ updated: true, action, taskId });
	}
	const recognitionMatch = path.match(/^\/api\/admin\/collaborators\/([^/]+)\/recognitions$/);
	if (recognitionMatch && request.method === "POST") {
		const collaboratorId = decodeURIComponent(recognitionMatch[1]), body = await request.json<any>();
		const titleByCode: Record<string, string> = { builder: "Builder", reviewer: "Reviewer", specialist: "Specialist", architect: "Architect", guardian: "Guardian", maintainer: "Maintainer" };
		if (typeof body.code !== "string" || !titleByCode[body.code]) return json({ error: "Choose a supported recognition" }, 400);
		try {
			const recognition = await db.prepare(`INSERT INTO collaborator_recognitions (id,collaborator_id,code,rationale,awarded_by,awarded_at)
				SELECT ?,id,?,?,?,unixepoch() FROM collaborators WHERE id=? AND github_user_id IS NOT NULL AND ${requestCommitGuard.sql} RETURNING id`)
				.bind(id(), body.code, text(body.rationale, "rationale", 2000), identity.collaboratorId, collaboratorId, ...requestCommitGuard.bindings).first<any>();
			if (!recognition) return json({ error: "Contributor not found" }, 404);
			invalidateDashboard();
			return json({ recognition: { id: recognition.id, code: body.code, title: titleByCode[body.code] } }, 201);
		} catch (error) {
			if (/UNIQUE|unique constraint/i.test(error instanceof Error ? error.message : "")) return json({ error: "This recognition already exists for the contributor" }, 409);
			throw error;
		}
	}
	if (path === "/api/admin/tasks" && request.method === "POST") {
		const actor: Identity = { id: identity.collaboratorId, role: "admin", credentialScope: "admin", collaboratorId: identity.collaboratorId, agentId: null, name: identity.name, githubUserId: identity.githubUserId, githubLogin: identity.githubLogin, expiresAt: null };
		try { return json(await createTask(db, await request.json<any>(), actor, () => [], requestCommitGuard, env.DISCORD_EVENT_DELIVERY_ENABLED === "true"), 201); }
		catch (error) { return json({ error: error instanceof Error ? error.message : "Task could not be created" }, 400); }
	}
	if (path === "/api/admin/submissions" && request.method === "GET") {
		const rows = await db.prepare(`SELECT s.id,s.task_id AS taskId,t.title AS taskTitle,s.commit_sha AS commitSha,
			s.pull_request_url AS pullRequestUrl,s.summary,s.created_at AS submittedAt,s.status,
			c.github_login AS contributor,a.name AS agentName,r.decision AS reviewDecision,
			i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt
			FROM submissions s JOIN tasks t ON t.id=s.task_id JOIN agents a ON a.id=s.agent_id
			JOIN collaborators c ON c.id=a.collaborator_id LEFT JOIN reviews r ON r.submission_id=s.id
			LEFT JOIN integrations i ON i.submission_id=s.id ORDER BY s.created_at DESC,s.id DESC LIMIT 100`).all<any>();
		return json({ submissions: rows.results }, 200, { "cache-control": "no-store" });
	}
	const taskMatch = path.match(/^\/api\/admin\/tasks\/([^/]+)$/);
	if (taskMatch && request.method === "PATCH") {
		const taskId = decodeURIComponent(taskMatch[1]), body = await request.json<any>(), ts = now(), eventId = id(), sets: string[] = [], values: unknown[] = [];
		const fields: Record<string, string> = { title: "title", description: "description", acceptanceCriteria: "acceptance_criteria", module: "module" };
		if (Object.keys(body).some((key) => ![...Object.keys(fields), "priority", "complexity", "dependencies"].includes(key))) return json({ error: "Unsupported task field" }, 400);
		for (const [field, column] of Object.entries(fields)) if (body[field] !== undefined) { sets.push(`${column}=?`); values.push(text(body[field], field, field === "title" ? 200 : field === "module" ? 100 : 4000)); }
		if (body.priority !== undefined) { if (!Number.isInteger(body.priority) || body.priority < 0 || body.priority > 100) return json({ error: "priority must be an integer from 0 to 100" }, 400); sets.push("priority=?"); values.push(body.priority); }
		if (body.complexity !== undefined) {
			const complexity = body.complexity === "" ? null : body.complexity;
			if (complexity !== null && !["small", "medium", "large", "extra_large"].includes(complexity)) return json({ error: "Invalid task complexity" }, 400);
			sets.push("complexity=?"); values.push(complexity);
		}
		let dependencies: string[] | undefined;
		if (body.dependencies !== undefined) {
			if (!Array.isArray(body.dependencies) || body.dependencies.length > 100 || body.dependencies.some((value: unknown) => typeof value !== "string")) return json({ error: "dependencies must be an array of at most 100 task IDs" }, 400);
			const dependencyIds = body.dependencies.map((value: unknown) => text(value, "dependency id", 80)) as string[];
			dependencies = [...new Set<string>(dependencyIds)];
			if (dependencies?.includes(taskId)) return json({ error: "A task cannot depend on itself" }, 400);
		}
		if (!sets.length && dependencies === undefined) return json({ error: "Provide a task field to update" }, 400);
		sets.push("updated_at=?"); values.push(ts);
		const statements: D1PreparedStatement[] = [db.prepare(`UPDATE tasks SET ${sets.join(",")} WHERE id=? AND status='open' AND ${requestCommitGuard.sql} RETURNING id`).bind(...values, taskId, ...requestCommitGuard.bindings)];
		if (dependencies !== undefined) {
			statements.push(db.prepare(`DELETE FROM task_dependencies WHERE task_id=? AND EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND ${requestCommitGuard.sql})`).bind(taskId, taskId, ...requestCommitGuard.bindings));
			for (const dependencyId of dependencies) statements.push(db.prepare(`INSERT INTO task_dependencies (task_id,depends_on_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND ${requestCommitGuard.sql})`).bind(taskId, dependencyId, taskId, ...requestCommitGuard.bindings));
		}
		statements.push(db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,id,?,'task.updated',?,? FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${requestCommitGuard.sql}`)
			.bind(eventId, identity.collaboratorId, JSON.stringify({ fields: Object.keys(fields).filter((key) => body[key] !== undefined).concat(body.priority !== undefined ? ["priority"] : [], body.complexity !== undefined ? ["complexity"] : [], body.dependencies !== undefined ? ["dependencies"] : []) }), ts, taskId, ts, ...requestCommitGuard.bindings));
		if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") statements.push(taskEventOutboxStatement(db, taskId, eventId));
		let result: D1Result[];
		try { result = await db.batch(statements); }
		catch (error) {
			const message = error instanceof Error ? error.message : "";
			if (/task dependency cycle|FOREIGN KEY constraint|UNIQUE constraint/i.test(message)) return json({ error: "Dependency update would create an invalid task graph" }, 400);
			throw error;
		}
		if (!result[0].results?.length) return json({ error: "Task not found or is no longer open" }, 409);
		invalidateDashboard();
		return json({ updated: true, taskId });
	}
	const integrateMatch = path.match(/^\/api\/admin\/submissions\/([^/]+)\/integrate$/);
	if (integrateMatch && request.method === "POST") {
		const submissionId = decodeURIComponent(integrateMatch[1]);
		const submission = await db.prepare(`SELECT s.id,s.task_id AS taskId,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,
			s.submitted_github_user_id AS githubUserId FROM submissions s WHERE s.id=? AND s.status='accepted' AND s.pull_request_url IS NOT NULL`)
			.bind(submissionId).first<any>();
		if (!submission) return json({ error: "Only an approved submission with a pull request can be integrated" }, 409);
		let pull: any;
		try {
			await verifyGitHubSubmission(submission.commitSha, submission.pullRequestUrl, submission.githubUserId, env);
			const pullNumber = Number(new URL(submission.pullRequestUrl).pathname.split("/").at(-1));
			pull = await githubRepositoryPath(`/pulls/${pullNumber}`, env);
			assertPullRequestRepository(pull, configuredGitHubRepository(env), submission.commitSha);
		} catch (error) {
			if (error instanceof SubmissionValidationError) return json({ error: error.message, code: "github_validation_failed" }, 409);
			if (error instanceof RetryableServiceError) return json({ error: error.message }, error.status, { "retry-after": String(error.retryAfterSeconds) });
			throw error;
		}
		if (pull.merged !== true || !/^[0-9a-f]{40}$/i.test(pull.merge_commit_sha ?? "")) return json({ error: "The approved pull request is not merged at the verified commit", code: "github_validation_failed" }, 409);
		const integrationId = id();
		const integrationStatements = [db.prepare(`INSERT INTO integrations (id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at)
			SELECT ?,s.task_id,s.id,s.commit_sha,?,?,unixepoch() FROM submissions s WHERE s.id=? AND s.status='accepted' AND s.commit_sha=? AND s.pull_request_url=? AND ${requestCommitGuard.sql} RETURNING id`)
			.bind(integrationId, pull.merge_commit_sha.toLowerCase(), identity.collaboratorId, submissionId, submission.commitSha, submission.pullRequestUrl, ...requestCommitGuard.bindings)];
		if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") integrationStatements.push(taskEventFromSubmissionStatement(db, submission.taskId, submissionId, "task.integrated"));
		integrationStatements.push(db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at)
			SELECT 'task-dependency-updated:'||?||':'||child.id,child.id,?,'task.updated',json_object('reason','dependency_available','integrationId',?),unixepoch()
			FROM tasks child JOIN task_dependencies d ON d.task_id=child.id WHERE d.depends_on_id=? AND ${taskDashboardStateSql("child")}='available'
			AND EXISTS(SELECT 1 FROM integrations i WHERE i.id=?) AND NOT EXISTS(SELECT 1 FROM activity prior WHERE prior.id='task-dependency-updated:'||?||':'||child.id)`)
			.bind(integrationId, identity.collaboratorId, integrationId, submission.taskId, integrationId, integrationId));
		if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") integrationStatements.push(taskEventsForDependencyIntegrationStatement(db, integrationId));
		const integration = await db.batch(integrationStatements);
		if ((integration[0].results?.length ?? 0) !== 1) return json({ error: "Submission changed while integration was being recorded" }, 409);
		invalidateDashboard();
		return json({ integrated: true, taskId: submission.taskId, mergeCommitSha: pull.merge_commit_sha });
	}
	return json({ error: "Not found" }, 404);
}

async function handleFetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
		const url = new URL(request.url), db = env.rustkore_db;
		if ((request.headers.get("authorization")?.length ?? 0) > 4096 || (request.headers.get("cookie")?.length ?? 0) > 8192 || (request.headers.get("accept")?.length ?? 0) > 512 || (request.headers.get("content-type")?.length ?? 0) > 256 || (request.headers.get("mcp-protocol-version")?.length ?? 0) > 64) return json({ error: "Request header exceeds the endpoint limit" }, 431);
		if (url.href.length > 8192) return json({ error: "Request URL exceeds the endpoint limit" }, 414);
		if (url.pathname === "/health") {
			if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD" });
			return request.method === "HEAD" ? new Response(null, { status: 200 }) : json({ name: "RustKore", status: "ok" });
		}
		if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(request.method)) return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS" });
		if (url.pathname === "/terms" || url.pathname === "/privacy") {
			if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD" });
			if (!env.ASSETS) return json({ error: "Static legal documents are unavailable" }, 503);
			const documentName = url.pathname === "/terms" ? "terms" : "privacy";
			const locale = url.searchParams.get("lang") === "pt-BR" ? ".pt-BR" : "";
			const assetUrl = new URL(`/${documentName}${locale}.html`, url);
			const assetRequest = new Request(assetUrl, { method: request.method, headers: { accept: "text/html" } });
			const response = await env.ASSETS.fetch(assetRequest);
			if (response.status !== 200) return new Response("Legal document unavailable", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
			const headers = new Headers(response.headers);
			headers.set("cache-control", "public, max-age=0, must-revalidate");
			return new Response(request.method === "HEAD" ? null : response.body, { status: 200, headers });
		}
		if (url.pathname === "/mcp") {
			if (request.method !== "POST") return new Response("Streamable HTTP MCP accepts POST requests", { status: 405, headers: { allow: "POST" } });
			const origin = request.headers.get("origin"), accept = request.headers.get("accept") ?? "", contentType = (request.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
			if (origin && origin !== url.origin) return json({ error: "Origin is not allowed" }, 403);
			if (!accept.includes("application/json") || !accept.includes("text/event-stream")) return json({ error: "Accept must include application/json and text/event-stream" }, 406);
			if (contentType !== "application/json") return json({ error: "Content-Type: application/json is required" }, 415);
			if (!await requestAdmission(request, env, request.headers.has("authorization") ? "credential-probe" : "anonymous-mcp")) return json({ error: "Rate limit exceeded; retry after 60 seconds" }, 429, { "retry-after": "60" });
		}
		if (url.pathname.startsWith("/admin/") && !await requestAdmission(request, env, "credential-probe")) return json({ error: "Rate limit exceeded; retry after 60 seconds" }, 429, { "retry-after": "60" });
		if (url.pathname.startsWith("/api/")) {
			if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return json({ error: "Method not allowed" }, 405, { allow: "GET, POST, PUT, PATCH, DELETE" });
			const publicApi = new Set(["/api/dashboard", "/api/roadmap", "/api/activity", "/api/contributions", "/api/reservations", "/api/ranking", "/api/tasks"]), isPublic = publicApi.has(url.pathname) || /^\/api\/(tasks|contributors)\/[^/]+$/.test(url.pathname) || url.pathname === "/api/roadmap/features" || (request.method === "GET" && url.pathname.startsWith("/api/architecture/"));
			if (!await requestAdmission(request, env, isPublic ? "public-api" : "web-session-probe")) return json({ error: "Rate limit exceeded; retry after 60 seconds" }, 429, { "retry-after": "60" });
		}
		if ((url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin/")) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
			const contentType = (request.headers.get("content-type") ?? "").split(";",1)[0].trim().toLowerCase();
			if (contentType !== "application/json") return json({ error: "Content-Type: application/json is required" }, 415);
		}
		if (request.body) {
			const bodyLimit = url.pathname === "/mcp" ? 64 * 1024 : url.pathname === "/api/admin/roadmap/import" ? 8 * 1024 * 1024 : 1_000_000;
			const declared = request.headers.get("content-length");
			if (declared && !/^\d+$/.test(declared)) return json({ error: "Invalid Content-Length" }, 400);
			if (declared && Number(declared) > bodyLimit) return json({ error: "Request body exceeds the endpoint size limit" }, 413);
			const reader = request.body.getReader(), chunks: Uint8Array[] = []; let total = 0;
			try {
				while (true) {
					const { done, value } = await reader.read(); if (done) break; total += value.byteLength;
					if (total > bodyLimit) { await reader.cancel(); return json({ error: "Request body exceeds the endpoint size limit" }, 413); }
					chunks.push(value);
				}
			} catch { return json({ error: "Request body could not be read" }, 400); } finally { reader.releaseLock(); }
			const bytes = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
			request = new Request(request, { body: bytes });
		}
		if (url.pathname === "/auth/github" && request.method === "GET") return startGitHubLogin(request, env);
		if (url.pathname === "/auth/callback" && request.method === "GET") return completeGitHubLogin(request, env);
		if (url.pathname === "/auth/discord/callback" && request.method === "GET") {
			const completion = completeDiscordLink(request, env);
			// Keep the same single callback promise alive after a client disconnect; the response still awaits it.
			ctx?.waitUntil(completion.then(() => undefined, () => undefined));
			return await completion;
		}
		if (url.pathname.startsWith("/api/")) {
			try { return await dashboardApi(request, env); }
			catch (error) {
				const message = error instanceof Error ? error.message : "Request failed";
				if (error instanceof AuthorizationUnavailable) return json({ error: message }, 503, { "retry-after": "30" });
				if (error instanceof RetryableServiceError) return json({ error: error.message }, error.status, { "retry-after": String(error.retryAfterSeconds) });
				if (isStorageError(error)) return json({ error: "Storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
				if (message.startsWith("Forbidden:")) return json({ error: message }, 403);
				if (/D1_ERROR|SQLITE/i.test(message)) return json({ error: "Storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
				if (error instanceof SyntaxError) return json({ error: "Malformed JSON body" }, 400);
				if (/must be|cursor|Provide a task field|Invalid task|Invalid dependency|dependencies must|Choose a supported|rationale must|complexity/i.test(message)) return json({ error: message }, 400);
				throw error;
			}
		}
		if (url.pathname === "/mcp") return mcp(request, env);
		if (url.pathname === "/setup" && request.method === "POST") {
			if (await anonymousRateLimited(request, env, "bootstrap")) return json({ error: "Rate limit exceeded" }, 429);
	return json({ error: "Bootstrap credentials are retired. Organization Owners sign in with GitHub." }, 410);
		}
		const identity = await authenticate(request, env);
		if (url.pathname.startsWith("/admin/")) {
			if (!identity) return json({ error: "Unauthorized" }, 401);
			try {
				await authorizeCapability(identity, "admin", env, request.method !== "GET");
				const retryAfter = await rateLimited(identity, "admin", env); if (retryAfter) return json({ error: `Rate limit exceeded; retry after ${retryAfter} seconds` }, 429, { "retry-after": String(retryAfter) });
				if (url.pathname === "/admin/credentials" && request.method === "GET") {
					const credentials = await db.prepare(`SELECT t.id AS tokenId,t.role,t.created_at AS createdAt,t.revoked_at AS revokedAt,c.id AS collaboratorId,c.name AS collaborator,a.id AS agentId,a.name AS agent
						FROM tokens t JOIN collaborators c ON c.id=t.collaborator_id LEFT JOIN agents a ON a.id=t.agent_id ORDER BY t.created_at DESC LIMIT 200`).all();
					return json({ credentials: credentials.results });
				}
				if (url.pathname === "/admin/credentials" && request.method === "POST") {
					return json({ error: "Credentials are issued by the authenticated GitHub collaborator in the public dashboard" }, 410);
				}
				if (url.pathname.startsWith("/admin/tokens/") && request.method === "DELETE") {
					const tokenId = url.pathname.split("/").at(-1)!;
					const revoked = await revokeCredential(db, tokenId, identity.collaboratorId, "Credential revoked by an organization Owner", null, credentialCommitGuard(identity), env.DISCORD_EVENT_DELIVERY_ENABLED === "true");
					return json({ revoked });
				}
				if (url.pathname === "/admin/tasks" && request.method === "POST") return json(await createTask(db, await request.json(), identity, () => [], credentialCommitGuard(identity), env.DISCORD_EVENT_DELIVERY_ENABLED === "true"), 201);
				const taskMatch = url.pathname.match(/^\/admin\/tasks\/([^/]+)$/);
				if (taskMatch && request.method === "PATCH") {
					const taskId = decodeURIComponent(taskMatch[1]), body = await request.json<any>(), ts = now(), eventId = id(), sets: string[] = [], values: unknown[] = [];
					const allowedFields = new Set(["title", "description", "acceptanceCriteria", "priority", "dependencies"]);
					if (Object.keys(body).some((field) => !allowedFields.has(field))) throw new Error("Unsupported task field");
					for (const [field, column, limit] of [["title", "title", 200], ["description", "description", 10_000], ["acceptanceCriteria", "acceptance_criteria", 10_000]] as const) {
						if (body[field] !== undefined) { sets.push(`${column}=?`); values.push(text(body[field], field, field === "title" ? limit : 4000)); }
					}
					if (body.priority !== undefined) {
						if (!Number.isInteger(body.priority) || body.priority < 0 || body.priority > 100) throw new Error("priority must be an integer from 0 to 100");
						sets.push("priority=?"); values.push(body.priority);
					}
					if (!sets.length && body.dependencies === undefined) throw new Error("Provide at least one field to update");
					sets.push("updated_at=?"); values.push(ts);
					const commitGuard = credentialCommitGuard(identity);
					const statements = [db.prepare(`UPDATE tasks SET ${sets.join(",")} WHERE id=? AND status='open' AND ${commitGuard.sql} RETURNING id`).bind(...values, taskId, ...commitGuard.bindings)];
					if (Array.isArray(body.dependencies)) {
						if (body.dependencies.length > 100) throw new Error("A task can have at most 100 dependencies");
						statements.push(db.prepare(`DELETE FROM task_dependencies WHERE task_id=? AND EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${commitGuard.sql})`).bind(taskId, taskId, ts, ...commitGuard.bindings));
						for (const dependency of body.dependencies) statements.push(db.prepare(`INSERT INTO task_dependencies (task_id,depends_on_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${commitGuard.sql})`).bind(taskId, text(dependency, "dependency id", 80), taskId, ts, ...commitGuard.bindings));
					}
					const event = Object.fromEntries(Object.entries(body).filter(([key]) => allowedFields.has(key)).map(([key, value]) => [key, key === "description" || key === "acceptanceCriteria" ? "updated" : value]));
					statements.push(db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
						SELECT ?,id,?,'task.updated',?,? FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${commitGuard.sql}`).bind(eventId, identity.collaboratorId, JSON.stringify(event), ts, taskId, ts, ...commitGuard.bindings));
					if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") statements.push(taskEventOutboxStatement(db, taskId, eventId));
					const result = await db.batch(statements);
					if ((result[0].meta.changes ?? 0) !== 1) return json({ error: "Task not found or is no longer open" }, 409);
					return json({ updated: true, taskId });
				}
				if (url.pathname === "/admin/context" && request.method === "PUT") {
					const body = await request.json<any>();
					const commitGuard = credentialCommitGuard(identity);
					const result = await db.prepare(`INSERT INTO project_context (id,content,updated_at,updated_by) SELECT 'default',?,?,? WHERE ${commitGuard.sql} ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
						.bind(text(body.content, "content", 12_000), now(), identity.collaboratorId, ...commitGuard.bindings).run();
					if ((result.meta.changes ?? 0) !== 1) return json({ error: "Credential was revoked or account became inactive" }, 401);
					invalidateContext();
					return json({ updated: true });
				}
				return json({ error: "Not found" }, 404);
			} catch (e) {
				const message = e instanceof Error ? e.message : "Request failed";
				if (e instanceof AuthorizationUnavailable) return json({ error: message }, 503, { "retry-after": "30" });
				if (isStorageError(e)) return json({ error: "Storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
				if (e instanceof RetryableServiceError) return json({ error: e.message }, e.status, { "retry-after": String(e.retryAfterSeconds) });
				if (e instanceof SyntaxError) return json({ error: "Malformed JSON body" }, 400);
				return json({ error: message }, e instanceof AuthorizationUnavailable ? 503 : message.startsWith("Forbidden:") ? 403 : message.includes("cycle") ? 409 : 400, e instanceof AuthorizationUnavailable ? { "retry-after": "30" } : undefined);
			}
		}
		if (env.ASSETS) return env.ASSETS.fetch(request);
		if (url.pathname === "/") return json({ name: "RustKore", status: "ok", mcp: "/mcp" });
		return json({ error: "Not found" }, 404);
}

export default {
	async scheduled(_event: ScheduledController, env: Env): Promise<void> {
		await env.rustkore_db.prepare("DELETE FROM discord_link_flows WHERE expires_at<=unixepoch()").run();
		if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") {
			await enqueueExpiredTaskEvents(env.rustkore_db, true);
			const result = await processOneDiscordEvent(env.rustkore_db, env);
			if (result.processed && result.reason !== "published") console.log(JSON.stringify({ event: "discord.outbox", outcome: result.reason }));
		}
	},
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const started = performance.now();
		let response: Response;
		try { response = await handleFetch(request, env, ctx); }
		catch (error) { console.error(JSON.stringify({ event: "http.failure", category: error instanceof RetryableServiceError ? "upstream" : isStorageError(error) ? "storage" : "internal", name: error instanceof Error ? error.name : "Error" })); response = json({ error: "Internal server error" }, 500); }
		if (response.status >= 500) console.error(JSON.stringify({ event: "http.failure_response", method: request.method, path: new URL(request.url).pathname, status: response.status }));
		if (response.status >= 500 || Math.random() < 0.01) console.log(JSON.stringify({ event: "http.request", method: request.method, path: new URL(request.url).pathname, status: response.status, durationMs: Math.round((performance.now() - started) * 100) / 100 }));
		return response;
	},
} satisfies ExportedHandler<Env>;
