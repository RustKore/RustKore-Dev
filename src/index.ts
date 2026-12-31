import { mcpLifecycleInstructions, mcpToolDefinitions, taskQualityInstructions } from "./mcp-tools.js";
import { mutateReleaseRequirement } from "./admin-release.js";
type Role = "admin" | "collaborator" | "reviewer";
type CredentialScope = "collaborate" | "review" | "maintain" | "release" | "admin";
type Capability = CredentialScope;
type OrganizationPermissions = { capabilities: Capability[]; teams: string[]; expiresAt: number };
type Env = { rustkore_db: D1Database; ASSETS?: { fetch(request: Request): Promise<Response> }; API_RATE_LIMITER?: { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> }; PRIVACY_TREATMENT_ENABLED?: string; DISCORD_EVENT_DELIVERY_ENABLED?: string; ARCHITECTURE_DELIBERATION_ENABLED?: string; DISCORD_BOT_TOKEN?: string; DISCORD_APPLICATION_ID?: string; DISCORD_APPLICATION_PUBLIC_KEY?: string; BOT_ENABLED?: string; BOT_AI_ENABLED?: string; BOT_GATEWAY_ENABLED?: string; BOT_LEDGER_HMAC_SECRET?: string; BOT_GATEWAY_HMAC_SECRET?: string; BOT_GATEWAY_SERVER_ID?: string; BOT_GATEWAY_CHANNEL_IDS?: string; BOT_DAILY_REQUEST_LIMIT?: string; BOT_DAILY_ACTOR_LIMIT?: string; DISCORD_TASKS_FORUM_CHANNEL_ID?: string; DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID?: string; DISCORD_DECISIONS_FORUM_CHANNEL_ID?: string; DISCORD_ISSUES_FORUM_CHANNEL_ID?: string; DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID?: string; DISCORD_RELEASES_CHANNEL_ID?: string; DISCORD_TASKS_TAGS?: string; DISCORD_ISSUES_TAGS?: string; DISCORD_PULL_REQUESTS_TAGS?: string; DISCORD_INITIAL_BACKFILL_ENABLED?: string; GITHUB_REPOSITORY?: string; GITHUB_REPOSITORY_ID?: string; GITHUB_API_TOKEN?: string; GITHUB_OAUTH_CLIENT_ID?: string; GITHUB_OAUTH_CLIENT_SECRET?: string; GITHUB_OAUTH_CALLBACK_URL?: string; DISCORD_OAUTH_CLIENT_ID?: string; DISCORD_OAUTH_CLIENT_SECRET?: string; DISCORD_OAUTH_CALLBACK_URL?: string; github_api?: { fetch(request: Request): Promise<Response> }; discord_api?: { fetch(request: Request): Promise<Response> }; HEARTBEAT_INTERVAL_SECONDS?: string; LEASE_DURATION_SECONDS?: string; MAX_RESERVATIONS_PER_COLLABORATOR?: string; CREDENTIAL_TTL_COLLABORATOR_SECONDS?: string; CREDENTIAL_TTL_REVIEWER_SECONDS?: string; CREDENTIAL_TTL_ADMIN_SECONDS?: string; LEASE_MAX_SMALL_SECONDS?: string; LEASE_MAX_MEDIUM_SECONDS?: string; LEASE_MAX_LARGE_SECONDS?: string; LEASE_MAX_EXTRA_LARGE_SECONDS?: string };
type Identity = { id: string; role: Role; credentialScope: CredentialScope; collaboratorId: string; agentId: string | null; name: string; githubUserId: number; githubLogin: string; expiresAt: number | null };
type WebIdentity = { collaboratorId: string; githubUserId: number; githubLogin: string; name: string; avatarUrl: string | null; sessionHash: string };
import { architectureApi } from "./architecture.js";
import { buildPrivacyInventory } from "./privacy.js";
import { applyPrivacyTreatment, buildPrivacyTreatmentPlan, verifyPrivacyTreatment } from "./privacy-treatment.js";
import { enqueueExpiredTaskEvents, enqueueInitialTaskBackfill, enqueuePublicArchitectureQuestionEvents, reconcileDecisionArchiveChecks, inspectDiscordOutbox, processDiscordEventBatch, taskCreatedOutboxStatement, taskEventByActivityStatement, taskEventFromSubmissionStatement, taskEventOutboxStatement, taskEventsForDependencyIntegrationStatement, taskEventsForReleasedLeaseStatement } from "./discord-events.js";
import { discoverPublicGitHubEvents } from "./github-events.js";
import { reconcileArchitectureTagBatch, reconcileDecisionApprovals } from "./discord-tag-reconciliation.js";
import { DiscordApiError } from "../integrations/discord/client.js";
import { patchAdminTask, updateAdminContext } from "./admin-mutations.js";
import { cancelTask, TaskCancellationError } from "./task-cancellation.js";
import { taskClaimEligibleSql, taskDashboardStateSql, taskReleaseRequirementsSatisfiedSql } from "./task-state.js";
import { readTaskReleaseReasons, publicTaskReleaseReasonsJsonSql } from "./task-release.js";
import { DISCORD_INTERACTION_PATH, handleDiscordInteraction } from "./bot/discord-http.js";
import { BOT_GATEWAY_MESSAGE_PATH, handleGatewayBotMessage } from "./bot/gateway.js";

const DEFAULT_HEARTBEAT_SECONDS = 120;
// Each collaborator account may hold this many active reservations at a time, whatever its age.
// MAX_RESERVATIONS_PER_COLLABORATOR can raise it (up to 25) for a specific deployment.
const DEFAULT_RESERVATIONS_PER_COLLABORATOR = 1;
const DEFAULT_LEASE_SECONDS = 600;
const PUBLIC_TASK_ACTIVITY_ACTIONS = [
	"task.created", "task.claimed", "task.released", "task.submitted",
	"submission.accepted", "submission.revalidated", "submission.rejected", "task.integrated", "task.updated",
] as const;
const PUBLIC_TIMELINE_ACTIVITY_ACTIONS = [
	"task.claimed", "task.submitted", "submission.accepted", "submission.revalidated", "submission.rejected", "task.integrated",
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

function projectContextWithMcpInstructions(context: { content: string; updatedAt: number | null }) {
	const releaseGuidance = "Read the canonical client architecture specification and the current task releaseReasons. A closed question does not approve a contract unit. Investigations may proceed independently of the decision they investigate. Stop and release an active lease when stopRequested is returned. Request authorized review for unresolved contracts; never bypass a hard hold.";
  const content = [typeof context.content === "string" ? context.content.trim() : "", releaseGuidance, mcpLifecycleInstructions].filter(Boolean).join("\n\n");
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
// GitHub profile names are free-form and unbounded; fall back to the login when blank and
// truncate by code point so an oversized name cannot fail sign-in or split a surrogate pair.
const githubDisplayName = (name: unknown, login: string, max = 120): string => {
	const trimmed = typeof name === "string" ? name.trim() : "";
	if (!trimmed) return login;
	let out = "";
	for (const char of trimmed) { if (out.length + char.length > max) break; out += char; }
	return out.trim();
};
const authHeader = (r: Request) => r.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
const invalidateDashboard = () => { cachedDashboard = null; dashboardGeneration++; dashboardBuild = null; invalidateRoadmap(); };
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
// Account-wide actions (suspension, operational closure) refuse a collaborator who holds an active admin credential.
const privilegedCredentialAbsentSql = `NOT EXISTS(SELECT 1 FROM tokens privileged WHERE privileged.collaborator_id=collaborators.id AND privileged.role='admin' AND privileged.revoked_at IS NULL AND (privileged.expires_at IS NULL OR privileged.expires_at>unixepoch()))`;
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
	return Object.fromEntries((request.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).filter(Boolean).flatMap((part) => {
		const index = part.indexOf("=");
		if (index < 0) return [[part, ""]];
		// A value with invalid percent-encoding is ignored, so a malformed cookie reads as absent instead of failing the request.
		try { return [[part.slice(0, index), decodeURIComponent(part.slice(index + 1))]]; } catch { return []; }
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
	const expectedConflict = expectedConflictPattern.test(message);
	return !expectedConflict && /D1_ERROR|SQLITE|database is locked|no such table|too many SQL variables/i.test(message);
}

const expectedConflictPattern = /commit has already been submitted|pull request has already been submitted|pull request already belongs to another task|active token limit reached|task dependency cycle|submission requires a current unexpired lease|integration requires an accepted matching submission/i;
const internalErrorPattern = /D1_|SQLITE|constraint failed|no such (?:table|column)|syntax error|too many SQL variables/i;
// Messages written for callers pass through unchanged. Database messages are reduced to a known
// conflict phrase, or replaced by the fallback, so table, column and trigger details are not returned.
function publicErrorMessage(error: unknown, fallback: string) {
	const message = error instanceof Error ? error.message : "";
	if (!message) return fallback;
	const conflict = message.match(expectedConflictPattern);
	if (conflict) return conflict[0].charAt(0).toUpperCase() + conflict[0].slice(1);
	return internalErrorPattern.test(message) ? fallback : message;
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

type AuthorizationRequestBudget = { limit: number; used: number };

async function githubOrganizationRequest(path: string, env: Env, budget?: AuthorizationRequestBudget): Promise<{ status: number; value: any }> {
	if (!env.GITHUB_API_TOKEN) throw new AuthorizationUnavailable("GITHUB_API_TOKEN is not configured; privileged access is temporarily unavailable");
	if (budget && budget.used >= budget.limit) throw new AuthorizationUnavailable("Shared external request budget is exhausted; authorization was refused for this cycle");
	if (budget) budget.used++;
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

async function organizationTeams(env: Env, budget?: AuthorizationRequestBudget) {
	const result = await githubOrganizationRequest("/orgs/RustKore/teams?per_page=100", env, budget);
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

async function isDirectTeamMember(teamId: number, githubUserId: number, githubLogin: string, env: Env, budget?: AuthorizationRequestBudget) {
	for (let page = 1; page <= 100; page++) {
		const result = await githubOrganizationRequest(`/organizations/${organizationId}/team/${teamId}/members?per_page=100&page=${page}`, env, budget);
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

async function loadOrganizationPermissions(githubUserId: number, githubLogin: string, env: Env, budget?: AuthorizationRequestBudget): Promise<OrganizationPermissions> {
	const org = await githubOrganizationRequest("/orgs/RustKore", env, budget);
	if (org.status !== 200 || String(org.value?.id) !== organizationId) throw new AuthorizationUnavailable();
	const username = encodeURIComponent(githubLogin);
	const membership = await githubOrganizationRequest(`/orgs/RustKore/memberships/${username}`, env, budget);
	const empty = { capabilities: [] as Capability[], teams: [] as string[], expiresAt: Date.now() + 60_000 };
	if (membership.status === 404) return empty;
	if (membership.status !== 200 || Number(membership.value?.user?.id) !== githubUserId) throw new AuthorizationUnavailable();
	if (membership.value?.state !== "active") return empty;
	if (membership.value?.role === "admin") return { capabilities: ["collaborate", "review", "maintain", "release", "admin"], teams: ["Organization Owners"], expiresAt: Date.now() + 60_000 };
	const verifiedLogin = String(membership.value?.user?.login ?? "");
	if (!verifiedLogin) throw new AuthorizationUnavailable();
	const teams = await organizationTeams(env, budget);
	const activeTeams: string[] = [];
	const teamResults = await Promise.all([...teams.entries()].map(async ([name, team]) => {
		const result = await githubOrganizationRequest(`/organizations/${organizationId}/team/${team.id}/memberships/${encodeURIComponent(verifiedLogin)}`, env, budget);
		if (result.status === 404) return null;
		if (result.status !== 200) throw new AuthorizationUnavailable();
		if (!["member", "maintainer"].includes(result.value?.role)) throw new AuthorizationUnavailable();
		if (result.value?.state !== "active") return null;
		return await isDirectTeamMember(team.id, githubUserId, verifiedLogin, env, budget) ? name : null;
	}));
	for (const name of teamResults) if (name) activeTeams.push(name);
	const capabilities: Capability[] = ["collaborate", ...(activeTeams.includes("Maintainers") ? ["review", "maintain"] as Capability[] : []), ...(activeTeams.includes("Release Managers") ? ["release"] as Capability[] : [])];
	return { capabilities, teams: activeTeams, expiresAt: Date.now() + 60_000 };
}

async function organizationPermissions(identity: Identity | WebIdentity, env: Env, refresh = false, budget?: AuthorizationRequestBudget): Promise<OrganizationPermissions> {
	if (!refresh) {
		const cached = organizationPermissionCache.get(identity.githubUserId);
		if (cached && cached.expiresAt > Date.now()) return cached;
	}
	const permissions = await loadOrganizationPermissions(identity.githubUserId, identity.githubLogin, env, budget);
	organizationPermissionCache.set(identity.githubUserId, permissions);
	if (organizationPermissionCache.size > 10_000) {
		for (const [userId, entry] of organizationPermissionCache) if (entry.expiresAt <= Date.now()) organizationPermissionCache.delete(userId);
	}
	return permissions;
}

async function authorizeCapability(identity: Identity | WebIdentity, capability: Capability, env: Env, refresh = false, budget?: AuthorizationRequestBudget) {
	const permissions = await organizationPermissions(identity, env, refresh, budget);
	const granted = permissions.capabilities.includes(capability);
	const scoped = "credentialScope" in identity ? credentialCapabilities[identity.credentialScope]?.includes(capability) : true;
	if (!granted || !scoped) throw new Error("Forbidden: this operation is not allowed for the current GitHub team and credential scope");
	return permissions;
}

async function capabilitiesForWeb(identity: WebIdentity, env: Env) {
	try {
		const permissions = await organizationPermissions(identity, env);
		return { capabilities: permissions.capabilities, teams: permissions.teams, unavailable: false };
	} catch (error) {
		if (!(error instanceof AuthorizationUnavailable)) throw error;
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

// Browser navigations must not land on raw JSON: failures return to the home page with a short code the UI localizes.
function loginResultRedirect(request: Request, code: "cancelled" | "failed" | "suspended" | "closed") {
	const location = new URL("/", request.url);
	location.searchParams.set("login", code);
	return new Response(null, { status: 303, headers: { location: location.pathname + location.search, "cache-control": "no-store" } });
}

async function completeGitHubLogin(request: Request, env: Env) {
	if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET || !env.GITHUB_OAUTH_CALLBACK_URL) return json({ error: "GitHub OAuth is not configured" }, 503);
	const callbackUrl = oauthCallbackUrl(request, env);
	if (!callbackUrl) return json({ error: "GitHub sign-in is unavailable on this host" }, 421);
	if (await anonymousRateLimited(request, env, "oauth-callback")) return json({ error: "Rate limit exceeded" }, 429);
	const url = new URL(request.url), cookies = parseCookies(request), state = url.searchParams.get("state"), code = url.searchParams.get("code");
	if (url.searchParams.has("error")) return loginResultRedirect(request, "cancelled");
	if (!state || !code || !cookies.rk_oauth_state || state !== cookies.rk_oauth_state) return loginResultRedirect(request, "failed");
	const stateRow = await env.rustkore_db.prepare("SELECT code_verifier AS codeVerifier FROM oauth_states WHERE state_hash=? AND expires_at>unixepoch()")
		.bind(await sha256(state)).first<{ codeVerifier: string }>();
	if (!stateRow) return loginResultRedirect(request, "failed");
	const tokenRequest = new URLSearchParams({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code, redirect_uri: callbackUrl, code_verifier: stateRow.codeVerifier });
	const tokenResponse = await githubFetch(new Request("https://github.com/login/oauth/access_token", { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body: tokenRequest }), env);
	if (!tokenResponse.ok) return loginResultRedirect(request, "failed");
	const token = await tokenResponse.json<any>();
	if (typeof token.access_token !== "string") return loginResultRedirect(request, "failed");
	const userResponse = await githubFetch(new Request("https://api.github.com/user", { headers: { authorization: `Bearer ${token.access_token}`, accept: "application/vnd.github+json", "user-agent": "RustKore/0.1" } }), env);
	if (!userResponse.ok) return loginResultRedirect(request, "failed");
	const user = await userResponse.json<any>();
	if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== "string") return loginResultRedirect(request, "failed");
	const accountState = await env.rustkore_db.prepare("SELECT suspended_at AS suspendedAt,operationally_closed_at AS operationallyClosedAt FROM collaborators WHERE github_user_id=?").bind(user.id).first<any>();
	if (accountState?.suspendedAt || accountState?.operationallyClosedAt) {
		await env.rustkore_db.prepare("DELETE FROM oauth_states WHERE state_hash=?").bind(await sha256(state)).run();
		return loginResultRedirect(request, accountState.suspendedAt ? "suspended" : "closed");
	}
	const collaboratorId = id(), sessionToken = `rks_${randomSecret(32)}`, csrfToken = randomSecret(24), expiresIn = 60 * 60 * 24 * 7;
	const results = await env.rustkore_db.batch([
		env.rustkore_db.prepare("DELETE FROM oauth_states WHERE state_hash=? AND expires_at>unixepoch()").bind(await sha256(state)),
		env.rustkore_db.prepare(`INSERT INTO collaborators (id,name,created_at,github_user_id,github_login,avatar_url)
			SELECT ?,?,?,?, ?,? WHERE changes()=1
			ON CONFLICT(github_user_id) WHERE github_user_id IS NOT NULL DO UPDATE SET name=excluded.name,github_login=excluded.github_login,avatar_url=excluded.avatar_url WHERE collaborators.suspended_at IS NULL AND collaborators.operationally_closed_at IS NULL`)
			.bind(collaboratorId, githubDisplayName(user.name, text(user.login, "GitHub login", 80)), now(), user.id, text(user.login, "GitHub login", 80), typeof user.avatar_url === "string" && user.avatar_url.length <= 500 ? optText(user.avatar_url, 500) : null),
		env.rustkore_db.prepare(`INSERT INTO web_sessions (session_hash,csrf_hash,collaborator_id,expires_at,created_at)
			SELECT ?,?,id,unixepoch()+?,unixepoch() FROM collaborators WHERE github_user_id=? AND suspended_at IS NULL AND operationally_closed_at IS NULL AND changes()=1`)
			.bind(await sha256(sessionToken), await sha256(csrfToken), expiresIn, user.id),
	]);
	if ((results[2].meta.changes ?? 0) !== 1) return loginResultRedirect(request, "failed");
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
	const bucket = method === "heartbeat" ? "heartbeat" : ["get_progress", "get_activity"].includes(method) ? "expensive-read" : ["claim_task", "release_task", "submit_task", "review_task"].includes(method) ? "mutation" : "read";
	const delta = method === "get_progress" ? 8 : method === "get_activity" ? 4 : method === "get_task" ? 3 : 1;
	return takeRateLimit(identity.collaboratorId, bucket, delta, bucket === "heartbeat" ? 60 : bucket === "mutation" ? 30 : bucket === "expensive-read" ? 120 : 120, env);
}

async function takeRateLimit(ownerId: string, bucket: string, delta: number, max: number, env: Env): Promise<number | null> {
	if (env.API_RATE_LIMITER && !(await env.API_RATE_LIMITER.limit({ key: `${ownerId}:${bucket}`, delta })).success) return 60;
	const key = `${ownerId}:${bucket}`, ts = now();
	let state = rateWindows.get(key);
	if (!state || ts - state.start >= 60) { state = { start: ts, count: 0 }; rateWindows.delete(key); rateWindows.set(key, state); }
	if (state.count + delta > max) return Math.max(1, state.start + 60 - ts);
	state.count += delta;
	if (rateWindows.size > 10_000) { for (const [candidate, value] of rateWindows) if (ts - value.start >= 120) rateWindows.delete(candidate); while (rateWindows.size > 9_000) rateWindows.delete(rateWindows.keys().next().value!); }
	return null;
}

async function anonymousRateLimited(request: Request, env: Env, bucket: string) {
	const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
	return Boolean(env.API_RATE_LIMITER && !(await env.API_RATE_LIMITER.limit({ key: `${bucket}:${ip}` })).success);
}

async function requestAdmission(request: Request, env: Env, bucket: string) {
	const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
	try { return !env.API_RATE_LIMITER || (await env.API_RATE_LIMITER.limit({ key: `${bucket}:${ip}`, delta: 1 })).success; }
	catch { return false; }
}
async function webRateLimit(identity: WebIdentity, method: string, path: string, env: Env) {
	const mutation = ["POST", "PUT", "PATCH", "DELETE"].includes(method), expensive = path.includes("/roadmap/catalog") || path.includes("/roadmap/import") || path.includes("/collaborators") || path.includes("/reservations");
	return takeRateLimit(identity.collaboratorId, mutation ? "web-mutation" : expensive ? "web-expensive-read" : "web-read", mutation ? 1 : expensive ? 5 : 1, 120, env);
}

function configuredGitHubRepository(env: Env) {
	const repository = env.GITHUB_REPOSITORY, repositoryId = env.GITHUB_REPOSITORY_ID;
	if (!repository || !repositoryId) throw new Error("GitHub repository identity is not configured (GITHUB_REPOSITORY and GITHUB_REPOSITORY_ID are required)");
	if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("GitHub repository is misconfigured");
	if (!/^\d+$/.test(repositoryId)) throw new Error("GitHub repository ID is misconfigured; expected a numeric repository ID");
	if (repository.toLowerCase() !== "rustkore/rustkore" || repositoryId !== "1472554035") throw new Error("GitHub repository identity is misconfigured; expected RustKore/RustKore (1472554035)");
	return { repository, repositoryId };
}

function assertPullRequestRepository(pull: any, identity: { repository: string; repositoryId: string }) {
	if (String(pull.base?.repo?.id ?? "") !== identity.repositoryId || String(pull.base?.repo?.full_name ?? "").toLowerCase() !== identity.repository.toLowerCase()) throw new SubmissionValidationError("Pull request base repository identity does not match the configured software repository");
	if (pull.base?.ref !== "main") throw new SubmissionValidationError("Pull request must target the main branch of the configured software repository");
}

async function githubRepositoryPath(path: string, env: Env) {
	const key = `github:${path}`, current = githubValidationInflight.get(key);
	if (current) return current;
	if (githubValidationInflight.size >= 100) return requestGitHubRepository(path, env);
	const pending = requestGitHubRepository(path, env); githubValidationInflight.set(key, pending);
	try { return await pending; } finally { if (githubValidationInflight.get(key) === pending) githubValidationInflight.delete(key); }
}

async function requestGitHubRepository(path: string, env: Env) {
	const { repository } = configuredGitHubRepository(env);
	const headers = new Headers({ accept: "application/vnd.github+json", "user-agent": "RustKore/0.1", "x-github-api-version": "2022-11-28" });
	if (env.GITHUB_API_TOKEN) headers.set("authorization", `Bearer ${env.GITHUB_API_TOKEN}`);
	const request = new Request(`https://api.github.com/repos/${repository}${path}`, { headers, signal: AbortSignal.timeout(5000) });
	const response = await githubFetch(request, env);
	if (!response.ok) {
		if (response.status === 404 && !path.startsWith("/compare/")) throw new SubmissionValidationError("Commit or pull request does not exist in the configured repository");
		if (response.status === 404) throw new RetryableServiceError("GitHub could not verify commit ancestry; retry or check repository access", 30, 502);
		if (response.status === 403 || response.status === 429 || response.status >= 500) {
			const retryHeader = response.headers.get("retry-after"), reset = Number(response.headers.get("x-ratelimit-reset"));
			const retryAfter = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : Number.isFinite(reset) && reset > now() ? reset - now() : 60;
			throw new RetryableServiceError("GitHub validation is temporarily unavailable; retry later", Math.max(1, Math.min(3600, retryAfter)), 502);
		}
		throw new RetryableServiceError("GitHub could not validate the commit or pull request; retry or check repository access", 30, 502);
	}
	try { return await response.json<any>(); } catch { throw new RetryableServiceError("GitHub returned an invalid validation response; retry later", 30, 502); }
}

async function verifyGitHubSubmission(commitSha: string, pullRequestUrl: string | null, githubUserId: number | null, env: Env, rejectClosedPullRequest = false, anchorSha = commitSha, allowRewritten = false) {
	const identity = configuredGitHubRepository(env), repository = identity.repository;
	if (!githubUserId) throw new SubmissionValidationError("Link this MCP credential to a GitHub account before submitting work");
	if (!pullRequestUrl) throw new SubmissionValidationError("A pull request in the configured repository is required");
	const commit = await githubRepositoryPath(`/commits/${commitSha}`, env);
	if (String(commit.sha).toLowerCase() !== commitSha.toLowerCase()) throw new RetryableServiceError("GitHub returned an unexpected commit SHA; retry later", 30, 502);
	let parsed: URL;
	try { parsed = new URL(pullRequestUrl); } catch { throw new SubmissionValidationError("pullRequestUrl must be a GitHub pull request URL"); }
	const match = parsed.hostname === "github.com" && parsed.protocol === "https:" &&
		parsed.pathname.match(/^\/(?:RustKore\/RustKore|boscv\/RustKore)\/pull\/(\d+)\/?$/i);
	if (!match || parsed.search || parsed.hash || parsed.username || parsed.password) throw new SubmissionValidationError("pullRequestUrl must point to a pull request in the configured repository");
	const pullNumber = Number(match[1]);
	const pull = await githubRepositoryPath(`/pulls/${pullNumber}`, env);
	assertPullRequestRepository(pull, identity);
	const headSha = String(pull.head?.sha ?? "").toLowerCase();
	if (!/^[0-9a-f]{40}$/.test(headSha)) throw new RetryableServiceError("GitHub returned an invalid pull request head; retry later", 30, 502);
	let related = headSha === anchorSha.toLowerCase();
	if (!related) {
		const comparison = await githubRepositoryPath(`/compare/${anchorSha}...${headSha}`, env);
		if (!["ahead", "behind", "diverged", "identical"].includes(comparison.status) || !/^[0-9a-f]{40}$/i.test(comparison.merge_base_commit?.sha ?? "")) {
			throw new RetryableServiceError("GitHub returned an invalid commit comparison; retry later", 30, 502);
		}
		related = comparison.status === "ahead" && String(comparison.merge_base_commit.sha).toLowerCase() === anchorSha.toLowerCase();
	}
	if (!related && !allowRewritten) throw new SubmissionValidationError("Pull request history no longer contains the submitted or regularized commit; independent review with explicit history regularization is required");
	// A new submission needs a live pull request; one closed without merging cannot be integrated later.
	if (rejectClosedPullRequest && pull.state === "closed" && pull.merged !== true) throw new SubmissionValidationError("The pull request was closed without being merged; reopen it or submit another pull request");
	if (Number(pull.user?.id) !== githubUserId) throw new SubmissionValidationError("The pull request must be opened by the GitHub account linked to this MCP credential");
	if (Number(commit.author?.id) !== githubUserId) throw new SubmissionValidationError("The submitted commit must be authored by the GitHub account linked to this MCP credential");
	return { pullRequestUrl: `https://github.com/${repository}/pull/${pullNumber}`, commitAuthorId: Number(commit.author.id), headSha, related, pull };
}

async function verifyGitHubSubmissionCoalesced(commitSha: string, pullRequestUrl: string, githubUserId: number, env: Env) {
	const key = `${githubUserId}:${commitSha.toLowerCase()}:${pullRequestUrl.trim().toLowerCase()}`, current = githubValidationInflight.get(key);
	if (current) return current;
	if (githubValidationInflight.size >= 100) return verifyGitHubSubmission(commitSha, pullRequestUrl, githubUserId, env, true);
	const pending = verifyGitHubSubmission(commitSha, pullRequestUrl, githubUserId, env, true);
	githubValidationInflight.set(key, pending);
	try { return await pending; } finally { if (githubValidationInflight.get(key) === pending) githubValidationInflight.delete(key); }
}

async function createTask(db: D1Database, input: any, actor: Identity | WebIdentity | string, relatedStatements: (taskId: string) => D1PreparedStatement[] = () => [], commitGuard?: { sql: string; bindings: unknown[] }, discordDeliveryEnabled = false) {
	const taskId = id();
	const priority = Number.isInteger(input.priority) ? Math.max(0, Math.min(100, input.priority)) : 50;
	const module = input.module == null ? "General" : text(input.module, "module", 100);
	const complexity = input.complexity == null || input.complexity === "" ? null : text(input.complexity, "complexity", 20);
	if (complexity !== null && !["small", "medium", "large", "extra_large"].includes(complexity)) throw new Error("complexity must be small, medium, large, or extra_large");
	const dependencyInput: string[] = Array.isArray(input.dependencies) ? input.dependencies.map((x: unknown) => text(x, "dependency id", 80)) : [];
	if (dependencyInput.length > 100) throw new Error("A task can have at most 100 dependencies");
	const dependencies = [...new Set(dependencyInput)];
	if (dependencies.length) {
		const placeholders = dependencies.map(() => "?").join(",");
		const existing = await db.prepare(`SELECT id,cancelled_at AS cancelledAt FROM tasks WHERE id IN (${placeholders})`).bind(...dependencies).all<{ id: string; cancelledAt: number | null }>();
		const existingIds = new Set(existing.results.map((row) => row.id));
		if (dependencies.some((dependency) => !existingIds.has(dependency))) {
			throw new Error("One or more prerequisite tasks could not be found. Refresh the task list and choose existing tasks.");
		}
		if (existing.results.some((row) => row.cancelledAt !== null)) throw new Error("A prerequisite task is cancelled and cannot be used as a dependency");
	}
	const taskInsert = commitGuard
		? db.prepare(`INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module,complexity)
			SELECT ?,?,?,?,?, 'open',?,?,?, ?,? WHERE ${commitGuard.sql} AND NOT EXISTS (SELECT 1 FROM json_each(?) j JOIN tasks p ON p.id=j.value WHERE p.cancelled_at IS NOT NULL)`).bind(taskId,text(input.title,"title",200),text(input.description,"description",4000),text(input.acceptanceCriteria,"acceptanceCriteria",4000),priority,typeof actor==="string"?actor:actor.collaboratorId,now(),now(),module,complexity,...commitGuard.bindings,JSON.stringify(dependencies))
		: db.prepare(`INSERT INTO tasks (id, title, description, acceptance_criteria, priority, status, created_by, created_at, updated_at, module, complexity)
			SELECT ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM json_each(?) j JOIN tasks p ON p.id=j.value WHERE p.cancelled_at IS NOT NULL)`).bind(taskId, text(input.title, "title", 200), text(input.description, "description", 4000), text(input.acceptanceCriteria, "acceptanceCriteria", 4000), priority, typeof actor === "string" ? actor : actor.collaboratorId, now(), now(), module, complexity, JSON.stringify(dependencies));
	const stmts = [taskInsert];
	for (const dep of dependencies) stmts.push(commitGuard
		? db.prepare(`INSERT INTO task_dependencies (task_id,depends_on_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND created_by=? ) AND ${commitGuard.sql} AND NOT EXISTS(SELECT 1 FROM tasks p WHERE p.id=? AND p.cancelled_at IS NOT NULL)`).bind(taskId, dep, taskId, typeof actor === "string" ? actor : actor.collaboratorId, ...commitGuard.bindings, dep)
		: db.prepare("INSERT INTO task_dependencies (task_id, depends_on_id) VALUES (?, ?)").bind(taskId, dep));
	stmts.push(db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
		SELECT ?,id,?,'task.created',?,? FROM tasks WHERE id=?`).bind(id(), typeof actor === "string" ? actor : actor.collaboratorId, JSON.stringify({ title: text(input.title, "title", 200), priority, dependencies }), now(), taskId));
	if (discordDeliveryEnabled) stmts.push(taskCreatedOutboxStatement(db, taskId));
	stmts.push(...relatedStatements(taskId));
	try {
		const result = await db.batch(stmts);
		if ((result[0]?.meta.changes ?? 0) !== 1) {
			if (dependencies.length) {
				const placeholders = dependencies.map(() => "?").join(",");
				const cancelled = await db.prepare(`SELECT 1 AS hit FROM tasks WHERE id IN (${placeholders}) AND cancelled_at IS NOT NULL LIMIT 1`).bind(...dependencies).first();
				if (cancelled) throw new Error("A prerequisite task is cancelled and cannot be used as a dependency");
			}
			if (commitGuard) throw new Error("Credential or web session was revoked, or the account became inactive");
			throw new Error("The task could not be created. Refresh the task list and try again.");
		}
	}
	catch (error) {
		const message = error instanceof Error ? error.message : "";
		if (/FOREIGN KEY constraint failed|SQLITE_CONSTRAINT_FOREIGNKEY/i.test(message)) {
			throw new Error("One or more prerequisite tasks could not be found. Refresh the task list and choose existing tasks.");
		}
		throw error;
	}
	invalidateDashboard();
	return { id: taskId, title: text(input.title, "title", 200), module, description: text(input.description, "description", 4000), acceptance_criteria: text(input.acceptanceCriteria, "acceptanceCriteria", 4000), priority, complexity, status: "open", dependencies, submissions: [] };
}

async function getTask(db: D1Database, taskId: string) {
	const task = await db.prepare(`SELECT t.id,t.title,t.description,t.acceptance_criteria,t.priority,t.status,t.module,t.complexity,t.created_at,t.updated_at,t.lease_until,
		CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=? THEN 'open' ELSE t.status END AS effective_status,
		${taskDashboardStateSql("t")} AS state,
		c.name AS assignee_name FROM tasks t LEFT JOIN agents a ON a.id=t.assignee_agent_id LEFT JOIN collaborators c ON c.id=a.collaborator_id WHERE t.id=?`).bind(now(), taskId).first<any>();
	if (!task) throw new Error("Task not found");
	const dependencies = await db.prepare("SELECT depends_on_id FROM task_dependencies WHERE task_id=?").bind(taskId).all<{ depends_on_id: string }>();
	const submissionRows = await db.prepare(`SELECT s.id,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.summary,s.created_at AS createdAt,s.status,
		r.decision AS reviewDecision,r.comment AS reviewComment,r.created_at AS reviewedAt FROM submissions s
		LEFT JOIN reviews r ON r.submission_id=s.id WHERE s.task_id=? ORDER BY s.created_at DESC LIMIT 51`).bind(taskId).all();
	const reclaimed = task.status === "claimed" && task.effective_status === "open";
		return { ...task, status: task.effective_status, assignee_name: reclaimed ? null : task.assignee_name,
		lease_until: reclaimed ? null : task.lease_until,
		releaseReasons: await readTaskReleaseReasons(db, taskId), dependencies: dependencies.results.map((r) => r.depends_on_id), approvalHistory: await readApprovalHistory(db, taskId), submissions: submissionRows.results.slice(0, 50), submissionHistoryTruncated: submissionRows.results.length > 50 };
}

function requireAgent(identity: Identity) {
	if (!identity.agentId) throw new Error("This token is not bound to an agent");
}
function obj(value: unknown) { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {}; }
function visibleActivityDetails(action: string, rawDetails: unknown): Record<string, unknown> {
	let details: Record<string, any> = {};
	try { details = obj(typeof rawDetails === "string" ? JSON.parse(rawDetails) : rawDetails); } catch { return {}; }
	switch (action) {
		case "task.created": {
			const result: Record<string, unknown> = {};
			if (typeof details.title === "string") result.title = details.title.slice(0, 200);
			if (Number.isInteger(details.priority)) result.priority = details.priority;
			if (Array.isArray(details.dependencies)) result.dependencies = details.dependencies.filter((item: unknown) => typeof item === "string").slice(0, 100);
			return result;
		}
		case "task.submitted":
			return {
				...(typeof details.submissionId === "string" ? { submissionId: details.submissionId } : {}),
				...(typeof details.commitSha === "string" && /^[0-9a-f]{40}$/i.test(details.commitSha) ? { commitSha: details.commitSha } : {}),
				...(typeof details.pullRequestUrl === "string" && /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+\/?$/i.test(details.pullRequestUrl) ? { pullRequestUrl: details.pullRequestUrl } : {}),
			};
		case "submission.accepted":
		case "submission.revalidated":
		case "submission.rejected":
			return {
				...(typeof details.submissionId === "string" ? { submissionId: details.submissionId } : {}),
				...(typeof details.comment === "string" ? { comment: details.comment.slice(0, 4000) } : {}),
				...(typeof details.reviewedCommitSha === "string" && /^[0-9a-f]{40}$/i.test(details.reviewedCommitSha) ? { reviewedCommitSha: details.reviewedCommitSha } : {}),
			};
		case "task.integrated":
			return {
				...(typeof details.submissionId === "string" ? { submissionId: details.submissionId } : {}),
				...(typeof details.commitSha === "string" && /^[0-9a-f]{40}$/i.test(details.commitSha) ? { commitSha: details.commitSha } : {}),
				...(typeof details.mergeCommitSha === "string" && /^[0-9a-f]{40}$/i.test(details.mergeCommitSha) ? { mergeCommitSha: details.mergeCommitSha } : {}),
			};
		case "task.updated": {
			const allowedFields = new Set(["title", "description", "acceptanceCriteria", "priority", "module", "complexity", "dependencies"]);
			const fields = Array.isArray(details.fields)
				? details.fields.filter((field: unknown) => typeof field === "string" && allowedFields.has(field)).slice(0, allowedFields.size)
				: [];
			return fields.length ? { fields } : {};
		}
		case "task.claimed":
		case "task.released":
			return {};
		default:
			return {};
	}
}

async function readApprovalHistory(db: D1Database, taskId: string) {
	const rows = await db.prepare(`SELECT a.id,a.actor_id AS reviewerId,c.github_login AS reviewer,a.created_at AS createdAt,
		json_extract(a.details_json,'$.submissionId') AS submissionId,
		COALESCE(json_extract(a.details_json,'$.reviewedCommitSha'),s.commit_sha) AS reviewedCommitSha,
		json_extract(a.details_json,'$.comment') AS comment,a.action
		FROM activity a LEFT JOIN collaborators c ON c.id=a.actor_id LEFT JOIN submissions s ON s.id=json_extract(a.details_json,'$.submissionId')
		WHERE a.task_id=? AND a.action IN ('submission.accepted','submission.revalidated')
		ORDER BY a.rowid DESC LIMIT 100`).bind(taskId).all<any>();
	return rows.results;
}

// Review events are immutable. Older approvals verified the original submission SHA.
async function latestApproval(db: D1Database, taskId: string, submissionId: string, originalSha: string) {
	const event = await db.prepare(`SELECT id,details_json AS details FROM activity WHERE task_id=? AND action IN ('submission.accepted','submission.revalidated')
		AND json_extract(details_json,'$.submissionId')=? ORDER BY rowid DESC LIMIT 1`).bind(taskId, submissionId).first<any>();
	const details = event ? JSON.parse(event.details) : {};
	return { eventId: event?.id ?? null, reviewedSha: details.reviewedCommitSha ?? originalSha, anchorSha: details.anchorSha ?? originalSha };
}

const approvalEventGuard = `(SELECT id FROM activity WHERE task_id=? AND action IN ('submission.accepted','submission.revalidated')
	AND json_extract(details_json,'$.submissionId')=? ORDER BY rowid DESC LIMIT 1) IS ?`;

/** Shared review rule for MCP and the web Contributions and reviews section: same self-review, pending-state and reopen/integrity guards. */
async function reviewSubmission(
	db: D1Database, env: Env, reviewerCollaboratorId: string, guard: { sql: string; bindings: unknown[] },
	input: { submissionId: unknown; decision: unknown; comment?: unknown; expectedCommitSha?: string; reviewedCommitSha?: unknown; regularizeHistory?: unknown; requireComment?: boolean },
) {
	const decision = input.decision;
	if (decision !== "accepted" && decision !== "rejected") throw new Error("decision must be accepted or rejected");
	const submissionId = text(input.submissionId, "submissionId", 80), ts = now();
	const comment = optText(input.comment, 4000);
	if (input.requireComment && !comment?.trim()) throw new Error("A justification is required for this decision");
	const submission = await db.prepare("SELECT s.id,s.task_id AS taskId,s.agent_id AS agentId,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.submitted_github_user_id AS githubUserId,s.status,a.collaborator_id AS collaboratorId FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE s.id=? AND s.status IN ('pending','accepted') AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.submission_id=s.id)").bind(submissionId).first<any>();
	if (!submission) throw new Error("Pending submission not found");
	if (input.expectedCommitSha !== undefined && String(submission.commitSha).toLowerCase() !== String(input.expectedCommitSha).toLowerCase()) throw new Error("The submitted commit changed; reload the submission before deciding");
	if (submission.collaboratorId === reviewerCollaboratorId) throw new Error("Independent review required: submitters cannot review their own work");
	const previous = await latestApproval(db, submission.taskId, submissionId, submission.commitSha);
	if (submission.status === "accepted" && decision !== "accepted") throw new Error("Only an updated version can be revalidated");
	let reviewedSha = submission.commitSha, anchorSha = previous.anchorSha;
	if (decision === "accepted") {
		if (typeof input.reviewedCommitSha !== "string" || !/^[0-9a-f]{40}$/i.test(input.reviewedCommitSha)) throw new Error("reviewedCommitSha is required for approval");
		reviewedSha = input.reviewedCommitSha.toLowerCase();
		const proof = await verifyGitHubSubmission(submission.commitSha, submission.pullRequestUrl, submission.githubUserId, env, true, previous.anchorSha, input.regularizeHistory === true);
		if (proof.headSha !== reviewedSha) throw new Error("Pull request head changed; review the current commit before approving");
		if (!proof.related) {
			if (!comment?.trim()) throw new Error("History regularization requires a review justification");
			anchorSha = reviewedSha;
		}
		// Read again without coalescing to detect updates during verification.
		const number = Number(new URL(proof.pullRequestUrl).pathname.split("/").at(-1));
		const fresh = await requestGitHubRepository(`/pulls/${number}`, env);
		assertPullRequestRepository(fresh, configuredGitHubRepository(env));
		if (fresh.state === "closed" && fresh.merged !== true) throw new Error("Pull request changed to closed without merge; reopen it before review");
		if (String(fresh.head?.sha ?? "").toLowerCase() !== reviewedSha || Number(fresh.user?.id) !== submission.githubUserId) throw new Error("Pull request head or identity changed; review the current commit before approving");
	}
	if (submission.status === "accepted") {
		if (previous.reviewedSha === reviewedSha) throw new Error("This commit is already approved");
		const eventId = id();
		const result = await db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,s.task_id,?,'submission.revalidated',?,? FROM submissions s
			WHERE s.id=? AND s.status='accepted' AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.submission_id=s.id)
			AND ${approvalEventGuard} AND ${guard.sql} AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=s.task_id AND ${taskReleaseRequirementsSatisfiedSql('t')}) RETURNING id`)
			.bind(eventId, reviewerCollaboratorId, JSON.stringify({ submissionId, reviewedCommitSha: reviewedSha, anchorSha, comment }), ts,
				submissionId, submission.taskId, submissionId, previous.eventId, ...guard.bindings).first();
		if (!result) throw new Error("Approval or authorization changed; reload before reviewing");
		invalidateDashboard();
		return { reviewId: eventId, decision, reviewedCommitSha: reviewedSha };
	}
	const reviewId = id(), reviewEventId = id();
	const results = await db.batch([
		db.prepare(`INSERT INTO reviews (id,submission_id,reviewer_id,decision,comment,created_at) SELECT ?,s.id,?,?,?,? FROM submissions s WHERE s.id=? AND s.status='pending' AND (?='rejected' OR EXISTS(SELECT 1 FROM tasks t WHERE t.id=s.task_id AND ${taskReleaseRequirementsSatisfiedSql('t')})) AND ${guard.sql}`)
			.bind(reviewId, reviewerCollaboratorId, decision, comment ?? null, ts, submissionId, decision, ...guard.bindings),
		db.prepare("UPDATE submissions SET status=? WHERE id=? AND status='pending' AND changes()=1").bind(decision, submissionId),
		db.prepare("UPDATE tasks SET status=?,assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=? WHERE id=? AND status='submitted' AND changes()=1")
			.bind(decision === "accepted" ? "accepted" : "open", ts, submission.taskId),
		db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,s.task_id,?,?,?,? FROM reviews r JOIN submissions s ON s.id=r.submission_id WHERE r.id=?`).bind(reviewEventId, reviewerCollaboratorId, `submission.${decision}`, JSON.stringify({ submissionId, comment: comment ?? null, ...(decision === "accepted" ? { reviewedCommitSha: reviewedSha, anchorSha } : {}) }), ts, reviewId),
		...(env.DISCORD_EVENT_DELIVERY_ENABLED === "true" ? [taskEventByActivityStatement(db, reviewEventId)] : []),
	]);
	if ((results[0].meta.changes ?? 0) !== 1 || (results[1].meta.changes ?? 0) !== 1) throw new Error("Submission or reviewer authorization changed before review was committed");
	invalidateDashboard();
	return { reviewId, decision, ...(decision === "accepted" ? { reviewedCommitSha: reviewedSha } : {}) };
}

async function callTool(name: string, args: Record<string, any>, identity: Identity, db: D1Database, env: Env) {
	switch (name) {
		case "list_tasks": {

			const status = optText(args.status, 32);
			const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 50));
			let cursor: any = null;
			if (args.cursor) {
				try { cursor = JSON.parse(atob(String(args.cursor))); } catch { throw new Error("cursor is invalid"); }
				if (!Number.isInteger(cursor.priority) || !Number.isInteger(cursor.createdAt) || typeof cursor.id !== "string") throw new Error("cursor is invalid");
			}
			const rows = await db.prepare(`SELECT t.id,t.title,t.module,t.description,t.acceptance_criteria AS acceptanceCriteria,t.priority,
				CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=? THEN 'open' ELSE t.status END AS status,
				${taskDashboardStateSql("t")} AS state,
                ${publicTaskReleaseReasonsJsonSql("t")} AS releaseReasonsJson,
				CASE WHEN t.status='claimed' AND t.lease_until<=? THEN NULL ELSE t.assignee_agent_id END AS assigneeAgentId,
				CASE WHEN t.status='claimed' AND t.lease_until<=? THEN NULL ELSE t.lease_until END AS leaseUntil,t.created_at AS createdAt
				FROM tasks t WHERE (? IS NULL OR (CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=? THEN 'open' ELSE t.status END)=?)
				AND (? IS NULL OR t.priority<? OR (t.priority=? AND (t.created_at>? OR (t.created_at=? AND t.id>?))))
				ORDER BY t.priority DESC,t.created_at ASC,t.id ASC LIMIT ?`).bind(now(), now(), now(), status, now(), status,
				cursor ? 1 : null, cursor?.priority ?? 0, cursor?.priority ?? 0, cursor?.createdAt ?? 0, cursor?.createdAt ?? 0, cursor?.id ?? "", limit + 1).all<any>();
			const hasMore = rows.results.length > limit, page = rows.results.slice(0, limit), last = page.at(-1);
			return { tasks: page.map(({ releaseReasonsJson, ...task }) => ({ ...task, releaseReasons: JSON.parse(releaseReasonsJson) })), nextCursor: hasMore && last ? btoa(JSON.stringify({ priority: last.priority, createdAt: last.createdAt, id: last.id })) : null };
		}
		case "claim_task": {
			if (!credentialCapabilities[identity.credentialScope].includes("collaborate")) throw new Error("This credential scope cannot reserve tasks");
			requireAgent(identity);
			const leaseId = id(), claimEventId = id(), { heartbeatIntervalSeconds, duration: leaseDurationSeconds } = leaseTiming(env), auth = credentialCommitGuard(identity);
			const maxReservations = setting(env.MAX_RESERVATIONS_PER_COLLABORATOR, DEFAULT_RESERVATIONS_PER_COLLABORATOR, 1, 25);
			const claimStatements = [
				db.prepare(`UPDATE tasks SET status='claimed', assignee_agent_id=?, lease_id=?, lease_started_at=unixepoch(),
				lease_max_until=unixepoch()+CASE complexity WHEN 'small' THEN ? WHEN 'medium' THEN ? WHEN 'large' THEN ? WHEN 'extra_large' THEN ? ELSE ? END,
				lease_until=unixepoch()+MIN(?,CASE complexity WHEN 'small' THEN ? WHEN 'medium' THEN ? WHEN 'large' THEN ? WHEN 'extra_large' THEN ? ELSE ? END), updated_at=unixepoch()
				WHERE id=(SELECT t.id FROM tasks t WHERE ${taskClaimEligibleSql("t")}
				AND NOT EXISTS (SELECT 1 FROM tasks held WHERE held.assignee_agent_id=? AND held.status='claimed' AND held.lease_until>unixepoch())
				AND (SELECT COUNT(*) FROM tasks held JOIN agents owner ON owner.id=held.assignee_agent_id WHERE owner.collaborator_id=? AND held.status='claimed' AND held.lease_until>unixepoch())<?
				AND ${auth.sql}
				ORDER BY t.priority DESC,t.created_at ASC,t.id ASC LIMIT 1)
				AND cancelled_at IS NULL AND (status='open' OR (status='claimed' AND lease_until<=unixepoch())) RETURNING id,title,description,acceptance_criteria AS acceptanceCriteria,priority,lease_id AS leaseId,lease_until AS leaseUntil,lease_max_until AS leaseMaxUntil`)
					.bind(identity.agentId, leaseId, leaseLifetimeSeconds("small", env), leaseLifetimeSeconds("medium", env), leaseLifetimeSeconds("large", env), leaseLifetimeSeconds("extra_large", env), leaseLifetimeSeconds(null, env),
						leaseDurationSeconds, leaseLifetimeSeconds("small", env), leaseLifetimeSeconds("medium", env), leaseLifetimeSeconds("large", env), leaseLifetimeSeconds("extra_large", env), leaseLifetimeSeconds(null, env),
						identity.agentId, identity.collaboratorId, maxReservations, ...auth.bindings),
				db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
					SELECT ?,id,?,'task.claimed',?,unixepoch() FROM tasks WHERE lease_id=? AND status='claimed'`).bind(claimEventId, identity.collaboratorId, JSON.stringify({ agentId: identity.agentId }), leaseId),
			];
			if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") claimStatements.push(taskEventByActivityStatement(db, claimEventId));
			const existingReservationIndex = claimStatements.length;
			claimStatements.push(
				db.prepare(`SELECT id,title,description,acceptance_criteria AS acceptanceCriteria,priority,lease_id AS leaseId,lease_until AS leaseUntil,lease_max_until AS leaseMaxUntil
					FROM tasks WHERE assignee_agent_id=? AND status='claimed' AND lease_until>unixepoch() AND ${auth.sql}
					ORDER BY lease_until DESC,id ASC LIMIT 1`).bind(identity.agentId, ...auth.bindings),
			);
			const claimed = await db.batch(claimStatements);
			const row = (claimed[0].results?.[0] ?? claimed[existingReservationIndex].results?.[0]) as any;
			if (!row) {
				const state = await db.prepare(`SELECT (SELECT COUNT(*) FROM tasks held JOIN agents owner ON owner.id=held.assignee_agent_id WHERE owner.collaborator_id=? AND held.status='claimed' AND held.lease_until>unixepoch()) AS activeReservations,
					EXISTS(SELECT 1 FROM tasks t WHERE ${taskClaimEligibleSql("t")}) AS eligibleTasks,EXISTS(SELECT 1 FROM tasks t WHERE t.status='open' AND NOT ${taskReleaseRequirementsSatisfiedSql("t")}) AS releaseBlocked,EXISTS(SELECT 1 FROM tasks WHERE status='open') AS blockedOpenTasks`).bind(identity.collaboratorId).first<any>();
				if (Number(state?.activeReservations ?? 0) >= maxReservations) return { task: null, message: `This collaborator has reached the ${maxReservations}-reservation limit`, reason: "collaborator_reservation_limit", reservationLimit: maxReservations };
				const attempt = Math.max(0, Math.min(10, Number.isInteger(args.backoffAttempt) ? args.backoffAttempt : 0)), base = Math.min(60, 2 ** attempt);
				if (state?.eligibleTasks) return { task: null, message: "Eligible work changed while this claim was committed", reason: "claim_race", retryAfterSeconds: 1, nextBackoffAttempt: attempt };
				if (state?.releaseBlocked) return { task: null, message: "Open tasks have unresolved release requirements", reason: "architecture_or_operational_blocked", retryAfterSeconds: Math.min(60, base), nextBackoffAttempt: Math.min(10, attempt + 1) };
				if (state?.blockedOpenTasks) return { task: null, message: "Open tasks are waiting for dependencies to be integrated", reason: "dependencies_blocked", retryAfterSeconds: Math.min(60, base), nextBackoffAttempt: Math.min(10, attempt + 1) };
				const jitter = base >= 5 ? Math.floor((Math.random() * 0.4 - 0.2) * base) : 0;
				return { task: null, message: "The task queue is empty", reason: "queue_empty", retryAfterSeconds: Math.max(1, Math.min(60, base + jitter)), nextBackoffAttempt: Math.min(10, attempt + 1) };
			}
			const newlyClaimed = Boolean(claimed[0].results?.length);
			if (newlyClaimed) invalidateDashboard();
			const releaseReasons = await readTaskReleaseReasons(db, row.id);
      const mustStop = releaseReasons.some(reason => reason.severity === "hard");
      return { task: { ...row, releaseReasons, ...(mustStop ? { stopRequested: true, instruction: "Checkpoint and release this lease. A required contract is blocked." } : { qualityInstructions: taskQualityInstructions }), heartbeatIntervalSeconds: jitteredHeartbeatInterval(heartbeatIntervalSeconds) }, alreadyReserved: !newlyClaimed };
		}
		case "get_task":  return getTask(db, text(args.taskId, "taskId", 80));
		case "heartbeat": {
			if (!credentialCapabilities[identity.credentialScope].includes("collaborate")) throw new Error("This credential scope cannot maintain reservations");
			requireAgent(identity);
			const { duration, threshold } = leaseTiming(env), taskId = text(args.taskId, "taskId", 80), leaseId = text(args.leaseId, "leaseId", 80), auth = credentialCommitGuard(identity);
			const row = await db.prepare(`UPDATE tasks SET lease_until=MIN(lease_max_until,unixepoch()+?),updated_at=unixepoch()
				WHERE id=? AND status='claimed' AND assignee_agent_id=? AND lease_id=? AND lease_until>unixepoch() AND lease_max_until>unixepoch()
				AND ${taskReleaseRequirementsSatisfiedSql("tasks")} AND lease_until<=unixepoch()+? AND lease_until<MIN(lease_max_until,unixepoch()+?) AND ${auth.sql}
				RETURNING id,lease_until AS leaseUntil,lease_max_until AS leaseMaxUntil`)
				.bind(duration, taskId, identity.agentId, leaseId, threshold, duration, ...auth.bindings).first<any>();
			if (row) { invalidateDashboard(); return { ...row, renewed: true, maxLifetimeReached: row.leaseUntil >= row.leaseMaxUntil }; }
			const current = await db.prepare(`SELECT id,lease_until AS leaseUntil,lease_max_until AS leaseMaxUntil FROM tasks WHERE id=? AND status='claimed' AND assignee_agent_id=? AND lease_id=? AND lease_until>unixepoch() AND ${auth.sql}`)
				.bind(taskId, identity.agentId, leaseId, ...auth.bindings).first<any>();
			if (!current) throw new Error("Lease is missing, expired, or belongs to another agent");
			const reasons = await readTaskReleaseReasons(db, taskId);
      if (reasons.some(reason => reason.severity === "hard")) return { ...current, renewed: false, stopRequested: true, releaseReasons: reasons, instruction: "Checkpoint and release this lease." };
      return { ...current, renewed: false, maxLifetimeReached: current.leaseUntil >= current.leaseMaxUntil };
		}
		case "release_task": {
			if (!credentialCapabilities[identity.credentialScope].includes("collaborate")) throw new Error("This credential scope cannot release reservations");
			requireAgent(identity);
			const ts = now(), auth = credentialCommitGuard(identity), releaseEventId = id();
			const taskId = text(args.taskId, "taskId", 80), leaseId = text(args.leaseId, "leaseId", 80), releaseMarker = `released:${id()}`;
			const released = await db.batch([
				db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=unixepoch() WHERE id=? AND status='claimed' AND assignee_agent_id=? AND lease_id=? AND lease_until>unixepoch() AND ${auth.sql} RETURNING id`)
					.bind(releaseMarker, taskId, identity.agentId, leaseId, ...auth.bindings),
				db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
					SELECT ?,id,?,'task.released','{}',? FROM tasks WHERE id=? AND status='open' AND lease_id=?`)
					.bind(releaseEventId, identity.collaboratorId, ts, taskId, releaseMarker),
				...(env.DISCORD_EVENT_DELIVERY_ENABLED === "true" ? [taskEventOutboxStatement(db, taskId, releaseEventId)] : []),
				db.prepare("UPDATE tasks SET lease_id=NULL WHERE id=? AND status='open' AND lease_id=?").bind(taskId, releaseMarker),
			]);
			const row = released[0].results?.[0];
			if (!row) throw new Error("Lease is missing, expired, or belongs to another agent");
			invalidateDashboard();
			return { released: true };
		}
		case "submit_task": {
			if (!credentialCapabilities[identity.credentialScope].includes("collaborate")) throw new Error("This credential scope cannot submit work");
			requireAgent(identity);
			const taskId = text(args.taskId, "taskId", 80), leaseId = text(args.leaseId, "leaseId", 80);
			const commitSha = text(args.commitSha, "commitSha", 40);
			if (!/^[0-9a-f]{40}$/i.test(commitSha)) throw new Error("commitSha must be a full 40-character Git commit SHA");
			const pullRequestUrl = text(args.pullRequestUrl, "pullRequestUrl", 1000);
			const auth = credentialCommitGuard(identity);
			const lease = await db.prepare(`SELECT 1 FROM tasks WHERE id=? AND status='claimed' AND assignee_agent_id=? AND lease_id=? AND lease_until>unixepoch() AND lease_max_until>unixepoch() AND ${auth.sql}`)
				.bind(taskId, identity.agentId, leaseId, ...auth.bindings).first();
			if (!lease) throw new Error("A current, unexpired lease is required to submit");
			const githubProof = await verifyGitHubSubmissionCoalesced(commitSha, pullRequestUrl, identity.githubUserId, env);
			const submissionId = id();
			const submitStatements = [db.prepare(`INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login)
				SELECT ?,t.id,?,?,?,?,'pending',unixepoch(),?,? FROM tasks t WHERE t.id=? AND t.status='claimed' AND t.assignee_agent_id=? AND t.lease_id=? AND t.lease_until>unixepoch() AND t.lease_max_until>unixepoch() AND ${taskReleaseRequirementsSatisfiedSql("t")} AND ${auth.sql} RETURNING id`)
				.bind(submissionId, identity.agentId, commitSha.toLowerCase(), githubProof.pullRequestUrl, text(args.summary, "summary", 2000), identity.githubUserId, identity.githubLogin, taskId, identity.agentId, leaseId, ...auth.bindings)];
			if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") submitStatements.push(taskEventFromSubmissionStatement(db, taskId, submissionId, "task.submitted"));
			const submitted = await db.batch(submitStatements);
			if ((submitted[0].results?.length ?? 0) !== 1) {
        const reasons = await readTaskReleaseReasons(db, taskId);
        if (reasons.some(reason => reason.severity === "hard")) throw new Error("Task release requirements are blocked; checkpoint and release the lease");
        throw new Error("A current, unexpired lease is required to submit");
      }
			invalidateDashboard();
			return { submissionId, status: "pending" };
		}
		case "review_task": {
			await authorizeCapability(identity, "review", env, true);
			return reviewSubmission(db, env, identity.collaboratorId, credentialCommitGuard(identity), {
				submissionId: args.submissionId, decision: args.decision, comment: args.comment, reviewedCommitSha: args.reviewedCommitSha, regularizeHistory: args.regularizeHistory, requireComment: true,
			});
		}
		case "get_progress": {

			const state = taskDashboardStateSql("t");
			const rows = await db.prepare(`SELECT CASE state WHEN 'available' THEN 'open' WHEN 'blocked' THEN 'open'
				WHEN 'reserved' THEN 'claimed' WHEN 'in_review' THEN 'submitted' WHEN 'approved' THEN 'accepted' ELSE state END AS status,
				state,COUNT(*) AS count FROM (SELECT ${state} AS state FROM tasks t WHERE t.cancelled_at IS NULL) GROUP BY state`).all();
			const activity = await db.prepare(`SELECT action,COUNT(*) AS count FROM (
				SELECT action FROM activity WHERE action IN (${PUBLIC_TASK_ACTIVITY_ACTIONS.map(() => "?").join(",")})
				ORDER BY created_at DESC,id DESC LIMIT 500
			) GROUP BY action ORDER BY count DESC LIMIT 20`).bind(...PUBLIC_TASK_ACTIVITY_ACTIONS).all();
			return { tasks: rows.results, recentActivitySummary: activity.results };
		}
		case "get_activity": {

			const taskId = optText(args.taskId, 80), limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 50));
			let cursor: any = null;
			if (args.cursor) { try { cursor = JSON.parse(atob(String(args.cursor))); } catch { throw new Error("cursor is invalid"); } }
			if (cursor && (!Number.isInteger(cursor.createdAt) || typeof cursor.id !== "string")) throw new Error("cursor is invalid");
			const rows = await db.prepare(`SELECT a.id,a.task_id AS taskId,c.name AS actor,a.action,a.details_json AS details,a.created_at AS createdAt
				FROM activity a JOIN collaborators c ON c.id=a.actor_id WHERE a.action IN (${PUBLIC_TASK_ACTIVITY_ACTIONS.map(() => "?").join(",")})
				AND (? IS NULL OR a.task_id=?)
				AND (? IS NULL OR a.created_at<? OR (a.created_at=? AND a.id<?))
				ORDER BY a.created_at DESC,a.id DESC LIMIT ?`).bind(...PUBLIC_TASK_ACTIVITY_ACTIONS, taskId, taskId, cursor ? 1 : null, cursor?.createdAt ?? 0, cursor?.createdAt ?? 0, cursor?.id ?? "", limit + 1).all<any>();
			const hasMore = rows.results.length > limit, activities = rows.results.slice(0, limit).map((row) => ({
				id: row.id, taskId: row.taskId, actor: row.actor, action: row.action,
				details: visibleActivityDetails(row.action, row.details), createdAt: row.createdAt,
			})), last = activities.at(-1);
			return { activities, nextCursor: hasMore && last ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id })) : null };
		}
		case "get_project_context": {
			if (cachedContext && cachedContext.expires > Date.now()) return projectContextWithMcpInstructions({ content: cachedContext.content, updatedAt: cachedContext.updatedAt });
			if (contextBuild) return projectContextWithMcpInstructions(await contextBuild);
			const generation = contextGeneration, pending = (async () => {
				const row = await db.prepare("SELECT content,updated_at AS updatedAt FROM project_context WHERE id='default'").first<any>(), value = row ?? { content: "", updatedAt: null };
				if (contextGeneration === generation) cachedContext = { content: value.content, updatedAt: value.updatedAt, expires: Date.now() + 15_000 };
				return value;
			})();
			contextBuild = pending;
			try { return projectContextWithMcpInstructions(await pending); } finally { if (contextBuild === pending) contextBuild = null; }
		}
		default: throw new Error(`Unknown tool: ${name}`);
	}
}

function validateToolInput(name: string, args: Record<string, any>) {
	const limits: Record<string, Record<string, number>> = {
		list_tasks: { status: 32, cursor: 2048 }, claim_task: {}, get_task: { taskId: 80 }, heartbeat: { taskId: 80, leaseId: 80 },
		release_task: { taskId: 80, leaseId: 80 }, submit_task: { taskId: 80, leaseId: 80, commitSha: 40, pullRequestUrl: 1000, summary: 2000 },
		review_task: { submissionId: 80, decision: 20, comment: 4000, reviewedCommitSha: 40 }, get_activity: { taskId: 80, cursor: 2048 }, get_progress: {}, get_project_context: {},
	};
	const fields = limits[name]; if (!fields) return `Unknown tool: ${name}`;
	const strictFields: Record<string, string[]> = {
		claim_task: ["backoffAttempt"], get_progress: [], get_project_context: [],
	};
	const allowedFields = strictFields[name];
	if (allowedFields && Object.keys(args).some(key => !allowedFields.includes(key))) return "Unexpected tool argument";
	for (const [key, max] of Object.entries(fields)) if (args[key] !== undefined && (typeof args[key] !== "string" || args[key].length > max)) return `${key} must be a string up to ${max} characters`;
	for (const key of ["taskId", "leaseId", "submissionId"]) if (args[key] !== undefined && !args[key].trim()) return `${key} must not be empty`;
	if (args.regularizeHistory !== undefined && typeof args.regularizeHistory !== "boolean") return "regularizeHistory must be a boolean";
	if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 100)) return "limit must be an integer from 1 to 100";
	if (args.backoffAttempt !== undefined && (!Number.isInteger(args.backoffAttempt) || args.backoffAttempt < 0 || args.backoffAttempt > 10)) return "backoffAttempt must be an integer from 0 to 10";
	return null;
}

async function mcp(request: Request, env: Env) {
	const db = env.rustkore_db;
	if (request.method !== "POST") return new Response("Streamable HTTP MCP accepts POST requests", { status: 405, headers: { Allow: "POST" } });
	const origin = request.headers.get("origin");
	if (origin && origin !== new URL(request.url).origin) return json({ error: "Origin is not allowed" }, 403);
	const accept = request.headers.get("accept") ?? "";
	if (!accept.includes("application/json") || !accept.includes("text/event-stream")) return json({ error: "Accept must include application/json and text/event-stream" }, 406);
	if ((request.headers.get("content-type") ?? "").split(";",1)[0].trim().toLowerCase() !== "application/json") return json({ error: "Content-Type: application/json is required" }, 415);
	let body: any;
	try { body = await request.json<any>(); }
	catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
	const { id: requestId, method, params = {} } = body ?? {};
	if (!body || typeof body !== "object" || Array.isArray(body) || body.jsonrpc !== "2.0" || typeof method !== "string" || method.length > 80 ||
		(requestId !== undefined && requestId !== null && !((typeof requestId === "string" && requestId.length <= 128) || (typeof requestId === "number" && Number.isFinite(requestId)))) ||
		(params !== undefined && params !== null && (typeof params !== "object" || Array.isArray(params)))) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32600, message: "Invalid request" } }, 400);
	if (method === "tools/call") {
		const paramsObject = obj(params), name = paramsObject.name, args = paramsObject.arguments === undefined ? {} : paramsObject.arguments;
		if (typeof name !== "string" || name.length > 80 || !args || typeof args !== "object" || Array.isArray(args)) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32602, message: "Invalid tool name or arguments" } }, 400);
		const invalid = validateToolInput(name, args); if (invalid) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32602, message: invalid } }, 400);
	}
	if (method.startsWith("notifications/")) {
		return new Response(null, { status: 202 });
	}
	const protocolVersion = body?._meta?.["io.modelcontextprotocol/protocolVersion"];
	const modern = protocolVersion === MODERN_PROTOCOL;
	const headerVersion = request.headers.get("mcp-protocol-version");
	if (modern && headerVersion !== protocolVersion) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32600, message: "Protocol version metadata mismatch" } }, 400);
	if (protocolVersion && !modern && !LEGACY_PROTOCOLS.includes(protocolVersion)) {
		return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32022, message: "Unsupported protocol version", data: { supported: [MODERN_PROTOCOL, ...LEGACY_PROTOCOLS], requested: protocolVersion } } }, 400);
	}
	if (modern && !body?._meta?.["io.modelcontextprotocol/clientCapabilities"]) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32600, message: "Modern MCP requests require clientCapabilities metadata" } }, 400);
	let result: unknown;
	try {
		if (method === "server/discover" && modern) result = { supportedVersions: [MODERN_PROTOCOL], capabilities: { tools: {} }, instructions: mcpLifecycleInstructions, ttlMs: 300_000, cacheScope: "public" };
		else if (method === "initialize") {
			const requested = params.protocolVersion;
			if (requested && !LEGACY_PROTOCOLS.includes(requested)) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32022, message: "Unsupported protocol version", data: { supported: LEGACY_PROTOCOLS, requested } } }, 400);
			result = { protocolVersion: requested ?? "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "rustkore", version: "0.1.0" }, instructions: mcpLifecycleInstructions };
		}
		else if (method === "ping") result = {};
		else {
			if (modern && !protocolVersion) throw new Error("Modern MCP request is missing protocol version metadata");
			if (!modern && method !== "tools/list" && method !== "tools/call" && method !== "notifications/initialized") throw new Error(`Method not found: ${method}`);
			const identity = await authenticate(request, env);
			if (!identity) {
				return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32001, message: "Unauthorized" } }, 401, { "www-authenticate": 'Bearer realm="RustKore"' });
			}
			if (method === "tools/list") {
				const retryAfter = await rateLimited(identity, method, env); if (retryAfter) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32029, message: `Rate limit exceeded; retry after ${retryAfter} seconds`, data: { retryAfterSeconds: retryAfter } } }, 429, { "retry-after": String(retryAfter) });
				result = { ...(modern ? { resultType: "complete", ttlMs: 300_000, cacheScope: "private" } : {}), tools: mcpToolDefinitions };
			}
			else if (method === "tools/call") {
				const paramsObj = obj(params), name = text(paramsObj.name, "tool name", 80);
				const retryAfter = await rateLimited(identity, name, env);
				if (retryAfter) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32029, message: `Rate limit exceeded; retry after ${retryAfter} seconds`, data: { retryAfterSeconds: retryAfter } } }, 429, { "retry-after": String(retryAfter) });
				else try { const output = await callTool(name, obj(paramsObj.arguments), identity, db, env); result = { ...(modern ? { resultType: "complete" } : {}), content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output }; }
				catch (e) {
					if (isStorageError(e)) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32003, message: "Storage is temporarily unavailable; retry shortly" } }, 503, { "retry-after": "30" });
					if (e instanceof RetryableServiceError) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32002, message: e.message, data: { retryAfterSeconds: e.retryAfterSeconds } } }, e.status, { "retry-after": String(e.retryAfterSeconds) });
					if (e instanceof AuthorizationUnavailable) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32002, message: e.message, data: { retryAfterSeconds: 30 } } }, 503, { "retry-after": "30" });
					result = { ...(modern ? { resultType: "complete" } : {}), content: [{ type: "text", text: publicErrorMessage(e, "Operation failed") }], isError: true };
				}
			} else throw new Error(`Method not found: ${method}`);
		}
		if (requestId === undefined) return new Response(null, { status: 202 });
		return json({ jsonrpc: "2.0", id: requestId, result, ...(modern ? { _meta: { "io.modelcontextprotocol/serverInfo": { name: "rustkore", version: "0.1.0" } } } : {}) });
	} catch (e) {
		if (isStorageError(e)) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32003, message: "Storage is temporarily unavailable; retry shortly" } }, 503, { "retry-after": "30" });
		if (e instanceof RetryableServiceError) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32002, message: e.message, data: { retryAfterSeconds: e.retryAfterSeconds } } }, e.status, { "retry-after": String(e.retryAfterSeconds) });
		if (e instanceof AuthorizationUnavailable) return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32002, message: e.message, data: { retryAfterSeconds: 30 } } }, 503, { "retry-after": "30" });
		return json({ jsonrpc: "2.0", id: requestId ?? null, error: { code: -32601, message: publicErrorMessage(e, "Request failed") } }, 400);
	}
}

async function publicTaskPage(db: D1Database, url: URL) {
	const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 100) || 100));
	const sort = url.searchParams.get("sort") ?? "created";
	if (!["created", "availability", "priority"].includes(sort)) throw new Error("Invalid task sort");
	let cursor: { createdAt: number; id: string } | { sort: "availability" | "priority"; stateRank: number; priority: number; id: string } | null = null;
	if (url.searchParams.has("cursor")) {
		try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { throw new Error("Invalid task cursor"); }
		if (!cursor || typeof cursor.id !== "string") throw new Error("Invalid task cursor");
		if (sort === "created") {
			if (!("createdAt" in cursor) || !Number.isInteger(cursor.createdAt)) throw new Error("Invalid task cursor");
		} else if (!("sort" in cursor) || cursor.sort !== sort || !Number.isInteger(cursor.stateRank) || cursor.stateRank < 0 || cursor.stateRank > 5 || !Number.isInteger(cursor.priority) || cursor.priority < 0 || cursor.priority > 100) throw new Error("Invalid task cursor");
	}
	const validStates = new Set(["available", "blocked", "reserved", "in_review", "approved", "integrated"]);
	const stateFilter = url.searchParams.get("state");
	if (stateFilter && !validStates.has(stateFilter)) throw new Error("Invalid task state");
	const complexity = url.searchParams.get("complexity");
	if (complexity && complexity !== "unassessed" && !["small", "medium", "large", "extra_large"].includes(complexity)) throw new Error("Invalid task complexity");
	const priority = url.searchParams.get("priority");
	if (priority && !["low", "medium", "high"].includes(priority)) throw new Error("Invalid task priority");
	const dependencyFilter = url.searchParams.get("dependencies");
	if (dependencyFilter && !["any", "none", "waiting"].includes(dependencyFilter)) throw new Error("Invalid dependency filter");
	const availability = url.searchParams.get("availability");
	if (availability && !["all", "eligible", "blocked"].includes(availability)) throw new Error("Invalid availability filter");
	const module = optText(url.searchParams.get("module"), 100), assignee = optText(url.searchParams.get("assignee"), 80), q = optText(url.searchParams.get("q"), 100);
	const state = taskDashboardStateSql("t"), stateRank = `CASE ${state} WHEN 'available' THEN 0 WHEN 'blocked' THEN 1 WHEN 'reserved' THEN 2 WHEN 'in_review' THEN 3 WHEN 'approved' THEN 4 ELSE 5 END`;
	const cursorWhere = sort === "created" ? "(? IS NULL OR t.created_at>? OR (t.created_at=? AND t.id>?))"
		: sort === "availability" ? `(? IS NULL OR ${stateRank}>? OR (${stateRank}=? AND (t.priority<? OR (t.priority=? AND t.id>?))))`
			: `(? IS NULL OR t.priority<? OR (t.priority=? AND (${stateRank}>? OR (${stateRank}=? AND t.id>?))))`;
	const where = ["t.cancelled_at IS NULL", "(? IS NULL OR t.module=?)", "(? IS NULL OR state=?)", "(? IS NULL OR (?='unassessed' AND t.complexity IS NULL) OR t.complexity=?)",
		"(? IS NULL OR (?='low' AND t.priority<40) OR (?='medium' AND t.priority BETWEEN 40 AND 69) OR (?='high' AND t.priority>=70))",
		"(? IS NULL OR (?='all') OR (?='eligible' AND state='available') OR (?='blocked' AND state='blocked'))",
		"(? IS NULL OR (?='any' AND EXISTS(SELECT 1 FROM task_dependencies d WHERE d.task_id=t.id)) OR (?='none' AND NOT EXISTS(SELECT 1 FROM task_dependencies d WHERE d.task_id=t.id)) OR (?='waiting' AND state='blocked'))",
		"(? IS NULL OR (?='unassigned' AND c.github_login IS NULL) OR c.github_login=?)", "(? IS NULL OR t.id LIKE ? OR t.title LIKE ? OR t.module LIKE ? OR t.description LIKE ? OR t.acceptance_criteria LIKE ?)", cursorWhere];
	const values: unknown[] = [module, module, stateFilter, stateFilter, complexity, complexity, complexity, priority, priority, priority, priority,
		availability, availability, availability, availability, dependencyFilter, dependencyFilter, dependencyFilter, dependencyFilter,
		assignee, assignee, assignee, q, q ? `%${q}%` : null, q ? `%${q}%` : null, q ? `%${q}%` : null, q ? `%${q}%` : null, q ? `%${q}%` : null];
	if (sort === "created") values.push(cursor ? 1 : null, cursor && "createdAt" in cursor ? cursor.createdAt : 0, cursor && "createdAt" in cursor ? cursor.createdAt : 0, cursor?.id ?? "");
	else if (sort === "availability") values.push(cursor ? 1 : null, cursor && "stateRank" in cursor ? cursor.stateRank : 0, cursor && "stateRank" in cursor ? cursor.stateRank : 0, cursor && "priority" in cursor ? cursor.priority : 0, cursor && "priority" in cursor ? cursor.priority : 0, cursor?.id ?? "");
	else values.push(cursor ? 1 : null, cursor && "priority" in cursor ? cursor.priority : 0, cursor && "priority" in cursor ? cursor.priority : 0, cursor && "stateRank" in cursor ? cursor.stateRank : 0, cursor && "stateRank" in cursor ? cursor.stateRank : 0, cursor?.id ?? "");
	const orderBy = sort === "created" ? "t.created_at ASC,t.id ASC" : sort === "availability" ? `${stateRank} ASC,t.priority DESC,t.id ASC` : `t.priority DESC,${stateRank} ASC,t.id ASC`;
	const rows = await db.prepare(`SELECT t.id,t.title,t.module,t.description,t.acceptance_criteria AS acceptanceCriteria,t.priority,t.complexity,t.created_at AS createdAt,
		CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=unixepoch() THEN 'open' ELSE t.status END AS status,
		${state} AS state,CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN a.name END AS agentName,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN c.github_login END AS assignee,
		EXISTS(SELECT 1 FROM task_dependencies d WHERE d.task_id=t.id) AS hasDependencies,
		(SELECT COUNT(*) FROM task_dependencies d WHERE d.task_id=t.id) AS dependencyCount
		FROM tasks t LEFT JOIN agents a ON a.id=t.assignee_agent_id LEFT JOIN collaborators c ON c.id=a.collaborator_id
		WHERE ${where.join(" AND ")} ORDER BY ${orderBy} LIMIT ?`).bind(...values, limit + 1).all<any>();
	const hasMore = rows.results.length > limit, tasks = rows.results.slice(0, limit), last = tasks.at(-1);
	const stateRankByName: Record<string, number> = { available: 0, blocked: 1, reserved: 2, in_review: 3, approved: 4, integrated: 5 };
	const nextCursor = !hasMore || !last ? null : sort === "created" ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id })) : btoa(JSON.stringify({ sort, stateRank: stateRankByName[last.state] ?? 5, priority: last.priority, id: last.id }));
	return { tasks, nextCursor };
}

async function publicTaskDetail(db: D1Database, taskId: string) {
	const state = taskDashboardStateSql("t");
	const task = await db.prepare(`SELECT t.id,t.title,t.module,t.description,t.acceptance_criteria AS acceptanceCriteria,t.priority,t.complexity,t.created_at AS createdAt,
        ${publicTaskReleaseReasonsJsonSql("t")} AS releaseReasonsJson,
		CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=unixepoch() THEN 'open' ELSE t.status END AS status,
		${state} AS state,CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN a.name END AS agentName,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN c.github_login END AS assignee,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN t.lease_until END AS leaseUntil
		FROM tasks t LEFT JOIN agents a ON a.id=t.assignee_agent_id LEFT JOIN collaborators c ON c.id=a.collaborator_id WHERE t.id=?`).bind(taskId).first<any>();
	if (!task) return null;
	const [dependencies, dependents, submissions, activity] = await Promise.all([
		db.prepare(`SELECT parent.id,parent.title,${taskDashboardStateSql("parent")} AS state FROM task_dependencies d JOIN tasks parent ON parent.id=d.depends_on_id WHERE d.task_id=? ORDER BY parent.created_at,parent.id LIMIT 100`).bind(taskId).all<any>(),
		db.prepare(`SELECT child.id,child.title,${taskDashboardStateSql("child")} AS state FROM task_dependencies d JOIN tasks child ON child.id=d.task_id WHERE d.depends_on_id=? ORDER BY child.created_at,child.id LIMIT 100`).bind(taskId).all<any>(),
		db.prepare(`SELECT s.id,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.summary,s.created_at AS createdAt,
			CASE WHEN i.id IS NOT NULL THEN 'integrated' ELSE s.status END AS status,r.decision AS reviewDecision,r.created_at AS reviewedAt,
			rc.github_login AS reviewer,i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt
			FROM submissions s LEFT JOIN reviews r ON r.submission_id=s.id LEFT JOIN collaborators rc ON rc.id=r.reviewer_id LEFT JOIN integrations i ON i.submission_id=s.id
			WHERE s.task_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 25`).bind(taskId).all<any>(),
		db.prepare(`SELECT a.id,a.action,a.created_at AS createdAt,c.github_login AS actor,
			s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl
			FROM activity a JOIN collaborators c ON c.id=a.actor_id
			LEFT JOIN submissions s ON s.id=json_extract(a.details_json,'$.submissionId')
			WHERE a.task_id=? AND a.action IN (${PUBLIC_TASK_ACTIVITY_ACTIONS.map(() => "?").join(",")})
			ORDER BY a.created_at DESC,a.id DESC LIMIT 50`).bind(taskId, ...PUBLIC_TASK_ACTIVITY_ACTIONS).all<any>(),
	]);
	const { releaseReasonsJson, ...publicTask } = task;
	return { ...publicTask, releaseReasons: JSON.parse(releaseReasonsJson), dependencies: dependencies.results, dependents: dependents.results, submissions: submissions.results, activity: activity.results };
}

async function publicContributorProfile(db: D1Database, login: string) {
	const person = await db.prepare(`SELECT c.id,c.name,c.github_login AS login,c.avatar_url AS avatarUrl,c.created_at AS joinedAt,
		(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id) AS integratedCount,
		(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id) AS reviewCount,
		(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id AND r.created_at>=unixepoch()-604800) AS review7d,
		(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id AND r.created_at>=unixepoch()-2592000) AS review30d,
		(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id AND r.created_at>=unixepoch()-7776000) AS review90d,
		(SELECT json_group_array(json_object('id',r.id,'code',r.code,'rationale',r.rationale,'awardedAt',r.awarded_at)) FROM (SELECT id,code,rationale,awarded_at FROM collaborator_recognitions WHERE collaborator_id=c.id ORDER BY awarded_at DESC,id DESC LIMIT 20) r) AS recognitionsJson
		FROM collaborators c WHERE c.github_login=? COLLATE NOCASE AND c.github_user_id IS NOT NULL AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL`).bind(login).first<any>();
	if (!person) return null;
	const collaboratorId = person.id, { id: _internalId, recognitionsJson, ...publicPerson } = person;
	const [modules, contributions, reviews] = await Promise.all([
		db.prepare(`SELECT t.module,COUNT(*) AS integratedCount FROM integrations i JOIN tasks t ON t.id=i.task_id JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? GROUP BY t.module ORDER BY integratedCount DESC,t.module ASC`).bind(collaboratorId).all<any>(),
		db.prepare(`SELECT t.id AS taskId,t.title,t.module,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt FROM integrations i JOIN tasks t ON t.id=i.task_id JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? ORDER BY i.integrated_at DESC,i.id DESC LIMIT 50`).bind(collaboratorId).all<any>(),
		db.prepare(`SELECT r.decision,r.created_at AS reviewedAt,t.id AS taskId,t.title,t.module,s.pull_request_url AS pullRequestUrl FROM reviews r JOIN submissions s ON s.id=r.submission_id JOIN tasks t ON t.id=s.task_id WHERE r.reviewer_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 50`).bind(collaboratorId).all<any>(),
	]);
	let recognitions: unknown[] = []; try { recognitions = JSON.parse(recognitionsJson ?? "[]"); } catch { /* malformed legacy data stays hidden */ }
	return { ...publicPerson, recognitions, modules: modules.results, contributions: contributions.results, reviews: reviews.results };
}

function pageCursor<T extends Record<string, unknown>>(url: URL): T | null {
	if (!url.searchParams.has("cursor")) return null;
	try {
		const cursor = JSON.parse(atob(url.searchParams.get("cursor")!));
		if (!cursor || typeof cursor !== "object" || !Number.isInteger(cursor.createdAt) || typeof cursor.id !== "string") throw new Error();
		return cursor as T;
	} catch { throw new Error("Invalid history cursor"); }
}
function encodeCursor(value: unknown) { return btoa(JSON.stringify(value)); }
function periodStart(value: string | null) {
	if (!value || value === "all") return null;
	if (!["7", "30", "90"].includes(value)) throw new Error("Invalid period filter");
	return Math.floor(Date.now() / 1000) - Number(value) * 86400;
}
async function publicActivityPage(db: D1Database, url: URL) {
	const limit = Math.max(1, Math.min(25, Number(url.searchParams.get("limit") ?? 25) || 25));
	const cursor = pageCursor<{ createdAt: number; id: string }>(url);
	const allowed: readonly string[] = PUBLIC_TIMELINE_ACTIVITY_ACTIONS;
	const eventType = optText(url.searchParams.get("type"), 40);
	if (eventType && !allowed.includes(eventType)) throw new Error("Invalid activity type");
	const contributor = optText(url.searchParams.get("contributor"), 80), module = optText(url.searchParams.get("module"), 100), start = periodStart(url.searchParams.get("period"));
	const predicates = [`a.action IN (${allowed.map(() => "?").join(",")})`], bindings: unknown[] = [...allowed];
	if (eventType) { predicates.push("a.action=?"); bindings.push(eventType); }
	if (contributor) { predicates.push("a.actor_id=(SELECT id FROM collaborators WHERE github_login=? COLLATE NOCASE)"); bindings.push(contributor); }
	if (module) { predicates.push("t.module=?"); bindings.push(module); }
	if (start !== null) { predicates.push("a.created_at>=?"); bindings.push(start); }
	if (cursor) { predicates.push("(a.created_at<? OR (a.created_at=? AND a.id<?))"); bindings.push(cursor.createdAt,cursor.createdAt,cursor.id); }
	const activityIndex = eventType ? "activity_public_page" : contributor ? "activity_public_actor_page" : "activity_public_timeline";
	const rows = await db.prepare(`SELECT a.id,a.action,a.created_at AS createdAt,t.id AS taskId,t.title,t.module,c.github_login AS actor,
		COALESCE(json_extract(a.details_json,'$.agentName'),agent.name) AS agentName,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl
		FROM activity a INDEXED BY ${activityIndex} JOIN tasks t ON t.id=a.task_id JOIN collaborators c ON c.id=a.actor_id
		LEFT JOIN submissions s ON s.id=json_extract(a.details_json,'$.submissionId') LEFT JOIN agents agent ON agent.id=json_extract(a.details_json,'$.agentId')
		WHERE ${predicates.join(" AND ")}
		ORDER BY a.created_at DESC,a.id DESC LIMIT ?`).bind(...bindings,limit+1).all<any>();
	const hasMore = rows.results.length > limit, items = rows.results.slice(0, limit), last = items.at(-1);
	return { items, nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null, limit };
}
async function publicContributionPage(db: D1Database, url: URL) {
	const limit = Math.max(1, Math.min(25, Number(url.searchParams.get("limit") ?? 25) || 25));
	const cursor = pageCursor<{ createdAt: number; id: string }>(url), module = optText(url.searchParams.get("module"), 100);
	const contributor = optText(url.searchParams.get("contributor"), 80), status = optText(url.searchParams.get("status"), 20), start = periodStart(url.searchParams.get("period"));
	if (status && !["pending", "accepted", "rejected", "integrated"].includes(status)) throw new Error("Invalid contribution status");
	const rows = await db.prepare(`SELECT s.id,s.task_id AS taskId,t.title,t.module,c.github_login AS login,s.status,
		CASE WHEN i.id IS NOT NULL THEN 'integrated' ELSE s.status END AS effectiveStatus,
		s.created_at AS submittedAt,i.integrated_at AS integratedAt,s.pull_request_url AS pullRequestUrl,s.commit_sha AS commitSha
		FROM submissions s JOIN tasks t ON t.id=s.task_id JOIN agents a ON a.id=s.agent_id JOIN collaborators c ON c.id=a.collaborator_id
		LEFT JOIN integrations i ON i.submission_id=s.id
		WHERE (? IS NULL OR t.module=?) AND (? IS NULL OR c.github_login=? COLLATE NOCASE)
		AND (? IS NULL OR (CASE WHEN i.id IS NOT NULL THEN 'integrated' ELSE s.status END)=?)
		AND (? IS NULL OR s.created_at>=?) AND (? IS NULL OR s.created_at<? OR (s.created_at=? AND s.id<?))
		ORDER BY s.created_at DESC,s.id DESC LIMIT ?`).bind(module,module,contributor,contributor,status,status,start,start,cursor?1:null,cursor?.createdAt??0,cursor?.createdAt??0,cursor?.id??"",limit+1).all<any>();
	const hasMore = rows.results.length > limit, items = rows.results.slice(0, limit), last = items.at(-1);
	return { items, nextCursor: hasMore && last ? encodeCursor({ createdAt: last.submittedAt, id: last.id }) : null, limit };
}
async function publicReservationPage(db: D1Database, url: URL) {
	const limit = Math.max(1, Math.min(10, Number(url.searchParams.get("limit") ?? 10) || 10));
	let cursor: { leaseUntil: number; taskId: string } | null = null;
	if (url.searchParams.has("cursor")) {
		try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { throw new Error("Invalid reservation cursor"); }
		if (!cursor || !Number.isInteger(cursor.leaseUntil) || typeof cursor.taskId !== "string") throw new Error("Invalid reservation cursor");
	}
	const rows = await db.prepare(`SELECT a.name AS agentName,c.name AS contributorName,c.github_login AS login,c.avatar_url AS avatarUrl,
		t.id AS taskId,t.title,t.module,t.lease_until AS leaseUntil,t.updated_at AS reservedAt
		FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id JOIN collaborators c ON c.id=a.collaborator_id
		WHERE t.status='claimed' AND t.lease_until>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL
		AND (? IS NULL OR t.lease_until>? OR (t.lease_until=? AND t.id>?))
		ORDER BY t.lease_until ASC,t.id ASC LIMIT ?`).bind(cursor?1:null,cursor?.leaseUntil??0,cursor?.leaseUntil??0,cursor?.taskId??"",limit+1).all<any>();
	const hasMore = rows.results.length > limit, items = rows.results.slice(0, limit), last = items.at(-1);
	return { items, nextCursor: hasMore && last ? encodeCursor({ leaseUntil: last.leaseUntil, taskId: last.taskId }) : null, limit };
}
async function publicRankingPage(db: D1Database, url: URL) {
	const limit = Math.max(1, Math.min(10, Number(url.searchParams.get("limit") ?? 10) || 10));
	const measure = url.searchParams.get("measure") ?? "integrated";
	if (!["integrated", "reviews"].includes(measure)) throw new Error("Invalid ranking measure");
	const module = optText(url.searchParams.get("module"), 100), start = periodStart(url.searchParams.get("period"));
	let cursor: { metric: number; login: string; id: string } | null = null;
	if (url.searchParams.has("cursor")) {
		try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { throw new Error("Invalid ranking cursor"); }
		if (!cursor || !Number.isSafeInteger(cursor.metric) || cursor.metric < 0 || typeof cursor.login !== "string" || typeof cursor.id !== "string") throw new Error("Invalid ranking cursor");
	}
	const score = measure === "integrated"
		? `(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id JOIN tasks t ON t.id=i.task_id WHERE a.collaborator_id=c.id AND (? IS NULL OR t.module=?) AND (? IS NULL OR i.integrated_at>=?))`
		: `(SELECT COUNT(*) FROM reviews r JOIN submissions s ON s.id=r.submission_id JOIN tasks t ON t.id=s.task_id WHERE r.reviewer_id=c.id AND (? IS NULL OR t.module=?) AND (? IS NULL OR r.created_at>=?))`;
	const values = [module,module,start,start];
	const rows = await db.prepare(`WITH ranked AS (
		SELECT c.id,c.name,c.github_login AS login,c.avatar_url AS avatarUrl,c.created_at AS joinedAt,${score} AS metric,
		(SELECT json_group_array(json_object('id',r.id,'code',r.code,'rationale',r.rationale,'awardedAt',r.awarded_at)) FROM (SELECT id,code,rationale,awarded_at FROM collaborator_recognitions WHERE collaborator_id=c.id ORDER BY awarded_at DESC,id DESC LIMIT 20) r) AS recognitionsJson
		FROM collaborators c WHERE c.github_user_id IS NOT NULL AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)
		SELECT * FROM ranked WHERE metric>0 AND (? IS NULL OR metric<? OR (metric=? AND (login>? COLLATE NOCASE OR (login=? COLLATE NOCASE AND id>?))))
		ORDER BY metric DESC,login COLLATE NOCASE ASC,id ASC LIMIT ?`).bind(...values,cursor?1:null,cursor?.metric??0,cursor?.metric??0,cursor?.login??"",cursor?.login??"",cursor?.id??"",limit+1).all<any>();
	const hasMore = rows.results.length > limit, items = rows.results.slice(0, limit), last = items.at(-1);
	return { items: items.map((item: any) => { let recognitions = []; try { recognitions = JSON.parse(item.recognitionsJson ?? "[]"); } catch {} const { recognitionsJson: _hidden, ...person } = item; return { ...person, recognitions }; }),
		nextCursor: hasMore && last ? encodeCursor({ metric: last.metric, login: last.login, id: last.id }) : null, limit, measure, module, period: url.searchParams.get("period") ?? "all" };
}

async function publicDashboard(db: D1Database) {
	if (cachedDashboard && cachedDashboard.expires > Date.now()) return cachedDashboard.content;
	if (dashboardBuild) return dashboardBuild;
	const generation = dashboardGeneration, pending = buildPublicDashboard(db, generation);
	dashboardBuild = pending;
	try { return await pending; } finally { if (dashboardBuild === pending) dashboardBuild = null; }
}

async function buildPublicDashboard(db: D1Database, generation: number) {
	const state = taskDashboardStateSql("t"), page = await publicTaskPage(db, new URL("https://rustkore.local/api/tasks?limit=100&sort=availability"));
	const [summary, modules, moduleDependencies, contributors, agents, history, integrationRows, activity] = await Promise.all([
		db.prepare(`SELECT COUNT(*) AS total,
			SUM(state='integrated') AS integrated,SUM(state='available') AS available,SUM(state='blocked') AS blocked,
			SUM(state='reserved') AS reserved,SUM(state='in_review') AS inReview,SUM(state='approved') AS approved,
			(SELECT COUNT(*) FROM collaborators c WHERE c.github_user_id IS NOT NULL AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL) AS contributors,
			(SELECT COUNT(*) FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id JOIN collaborators c ON c.id=a.collaborator_id WHERE t.status='claimed' AND t.lease_until>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL) AS activeAgents
			FROM (SELECT ${state} AS state FROM tasks t WHERE t.cancelled_at IS NULL)`).first<any>(),
		db.prepare(`SELECT module,COUNT(*) AS total,SUM(state='integrated') AS integrated,SUM(state='available') AS available,
			SUM(state='blocked') AS blocked,SUM(state='reserved') AS reserved,SUM(state='in_review') AS inReview,SUM(state='approved') AS approved
			FROM (SELECT t.module,${state} AS state FROM tasks t WHERE t.cancelled_at IS NULL) GROUP BY module ORDER BY integrated DESC,total DESC,module ASC LIMIT 50`).all<any>(),
		db.prepare(`SELECT child.module AS module,parent.module AS dependsOnModule,COUNT(*) AS taskDependencies
			FROM task_dependencies d JOIN tasks child ON child.id=d.task_id JOIN tasks parent ON parent.id=d.depends_on_id
			WHERE child.module<>parent.module GROUP BY child.module,parent.module ORDER BY child.module,parent.module LIMIT 2500`).all<any>(),
		db.prepare(`SELECT c.id,c.name,c.github_login AS login,c.avatar_url AS avatarUrl,c.created_at AS joinedAt,
			(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id) AS integratedCount,
			(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id) AS reviewCount,
			(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id AND i.integrated_at>=unixepoch()-604800) AS integrated7d,
			(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id AND i.integrated_at>=unixepoch()-2592000) AS integrated30d,
			(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id AND i.integrated_at>=unixepoch()-7776000) AS integrated90d,
			(SELECT MAX(i.integrated_at) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id) AS lastIntegratedAt,
			(SELECT json_group_array(json_object('module',module,'count',count)) FROM (SELECT t.module,COUNT(*) AS count FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id JOIN tasks t ON t.id=i.task_id WHERE a.collaborator_id=c.id GROUP BY t.module ORDER BY count DESC,t.module LIMIT 20)) AS moduleCountsJson,
			(SELECT json_group_array(json_object('module',module,'count',count)) FROM (SELECT t.module,COUNT(*) AS count FROM reviews r JOIN submissions s ON s.id=r.submission_id JOIN tasks t ON t.id=s.task_id WHERE r.reviewer_id=c.id GROUP BY t.module ORDER BY count DESC,t.module LIMIT 20)) AS moduleReviewCountsJson,
			(SELECT json_group_array(json_object('id',r.id,'code',r.code,'rationale',r.rationale,'awardedAt',r.awarded_at)) FROM (SELECT id,code,rationale,awarded_at FROM collaborator_recognitions WHERE collaborator_id=c.id ORDER BY awarded_at DESC,id DESC LIMIT 20) r) AS recognitionsJson
			FROM collaborators c WHERE c.github_user_id IS NOT NULL AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL
			AND (EXISTS (SELECT 1 FROM agents a JOIN submissions s ON s.agent_id=a.id JOIN integrations i ON i.submission_id=s.id WHERE a.collaborator_id=c.id)
				OR EXISTS (SELECT 1 FROM reviews r WHERE r.reviewer_id=c.id))
		ORDER BY integratedCount DESC,reviewCount DESC,lastIntegratedAt DESC,c.github_login ASC LIMIT 10`).all<any>(),
		db.prepare(`SELECT a.name AS agentName,c.name AS contributorName,c.github_login AS login,c.avatar_url AS avatarUrl,
			t.id AS taskId,t.title,t.module,t.lease_until AS leaseUntil,t.updated_at AS reservedAt FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id
			JOIN collaborators c ON c.id=a.collaborator_id WHERE t.status='claimed' AND t.lease_until>unixepoch()
			AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL ORDER BY t.lease_until ASC,t.id ASC LIMIT 11`).all<any>(),
		db.prepare(`SELECT t.id AS taskId,t.title,t.module,a.name AS agentName,c.github_login AS login,
			s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.summary,s.created_at AS createdAt,
			CASE WHEN i.id IS NOT NULL THEN 'integrated' ELSE s.status END AS status,
			i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt FROM submissions s JOIN tasks t ON t.id=s.task_id
			JOIN agents a ON a.id=s.agent_id JOIN collaborators c ON c.id=a.collaborator_id LEFT JOIN integrations i ON i.submission_id=s.id
			ORDER BY s.created_at DESC,s.id DESC LIMIT 10`).all<any>(),
		db.prepare(`SELECT CAST((integrated_at/86400)*86400 AS INTEGER) AS day,COUNT(*) AS count
			FROM integrations GROUP BY integrated_at/86400 ORDER BY day DESC LIMIT 1500`).all<any>(),
		db.prepare(`SELECT x.id,x.taskId,x.title,x.module,x.action,x.actor,x.createdAt,x.agentName,x.pullRequestUrl,x.commitSha FROM (
			SELECT a.id,a.task_id AS taskId,t.title,t.module,a.action,c.github_login AS actor,a.created_at AS createdAt,
				s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,
				COALESCE(json_extract(a.details_json,'$.agentName'),agent.name) AS agentName
			FROM activity a JOIN tasks t ON t.id=a.task_id JOIN collaborators c ON c.id=a.actor_id
			LEFT JOIN submissions s ON s.id=json_extract(a.details_json,'$.submissionId') LEFT JOIN agents agent ON agent.id=json_extract(a.details_json,'$.agentId')
			WHERE a.action IN (${PUBLIC_TIMELINE_ACTIVITY_ACTIONS.map(() => "?").join(",")})) x
			ORDER BY createdAt DESC,id DESC LIMIT 10`).bind(...PUBLIC_TIMELINE_ACTIVITY_ACTIONS).all<any>(),
	]);
	const parseJson = (value: unknown) => { try { return JSON.parse(String(value ?? "[]")); } catch { return []; } };
	const value = { summary: summary ?? { total: 0, integrated: 0, available: 0, blocked: 0, reserved: 0, inReview: 0, approved: 0, contributors: 0, activeAgents: 0 },
		modules: modules.results, moduleDependencies: moduleDependencies.results, tasks: page.tasks, nextCursor: page.nextCursor,
		contributors: contributors.results.map((person: any) => { const { id: _internalId, moduleCountsJson, moduleReviewCountsJson, recognitionsJson, ...publicPerson } = person; return { ...publicPerson, moduleCounts: parseJson(moduleCountsJson), moduleReviewCounts: parseJson(moduleReviewCountsJson), recognitions: parseJson(recognitionsJson) }; }),
		activeAgents: agents.results.slice(0, 10), activeReservationsNextCursor: agents.results.length > 10 ? encodeCursor({ leaseUntil: agents.results[9].leaseUntil, taskId: agents.results[9].taskId }) : null,
		recentIntegrations: history.results.filter((row: any) => row.status === "integrated"), recentContributions: history.results.slice(0, 10), integrationHistory: { daily: integrationRows.results.reverse(), monthly: Object.entries(integrationRows.results.reduce((groups: Record<string, number>, row: any) => { const month = new Date(Number(row.day) * 1000).toISOString().slice(0,7); groups[month] = (groups[month] || 0) + Number(row.count); return groups; }, {})).map(([month, count]) => ({ month: `${month}-01`, count })) },
		recentActivity: activity.results.map(({ id: _internalId, ...event }: any) => event), lastUpdatedAt: now() };
	if (dashboardGeneration === generation) cachedDashboard = { content: value, expires: Date.now() + 5_000 };
	return value;
}

async function publicRoadmap(db: D1Database, scenario: "actual" | "demo" = "actual") {
	if (scenario === "actual" && cachedRoadmap && cachedRoadmap.expires > Date.now()) return cachedRoadmap.content;
	if (scenario === "actual" && roadmapBuild) return roadmapBuild;
	if (scenario === "actual") {
		const generation = roadmapGeneration, pending = buildPublicRoadmap(db, scenario, generation);
		roadmapBuild = pending;
		try { return await pending; } finally { if (roadmapBuild === pending) roadmapBuild = null; }
	}
	return buildPublicRoadmap(db, scenario, roadmapGeneration);
}

async function buildPublicRoadmap(db: D1Database, scenario: "actual" | "demo", generation: number) {
	const [milestones, categories, coverage, acceptance, blockedFeatures] = await Promise.all([
		db.prepare("SELECT id,name,target_version AS targetVersion,objective,release_acceptance_json AS acceptanceJson,status,position FROM roadmap_milestones ORDER BY position").all<any>(),
		db.prepare("SELECT id,name,position FROM roadmap_categories ORDER BY position").all<any>(),
		db.prepare(`SELECT f.category_id AS categoryId,f.milestone_id AS milestoneId,COUNT(*) AS total,
			SUM(CASE WHEN s.state='verified' THEN 1 ELSE 0 END) AS verified,
			SUM(CASE WHEN s.state='planned' OR s.state IS NULL THEN 1 ELSE 0 END) AS planned,
			SUM(CASE WHEN s.state='developing' THEN 1 ELSE 0 END) AS developing,
			SUM(CASE WHEN s.state='testing' THEN 1 ELSE 0 END) AS testing,
			SUM(CASE WHEN f.is_required=1 THEN 1 ELSE 0 END) AS requiredTotal,
			SUM(CASE WHEN f.is_required=1 AND s.state='verified' THEN 1 ELSE 0 END) AS requiredVerified
			FROM roadmap_features f LEFT JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario=?
			WHERE f.active=1 GROUP BY f.category_id,f.milestone_id`).bind(scenario).all<any>(),
		db.prepare(`SELECT c.id,c.milestone_id AS milestoneId,c.description,c.state,c.evidence_url AS evidenceUrl,
			c.verified_at AS verifiedAt,c.updated_at AS updatedAt,verified.github_login AS verifiedBy
			FROM release_acceptance_criteria c LEFT JOIN collaborators verified ON verified.id=c.verified_by
			ORDER BY c.milestone_id,c.id`).all<any>(),
    db.prepare(`SELECT f.milestone_id AS milestoneId,COUNT(DISTINCT f.id) AS count
      FROM roadmap_features f JOIN roadmap_feature_tasks ft ON ft.feature_id=f.id
      JOIN tasks t ON t.id=ft.task_id WHERE f.active=1 AND f.is_required=1
      AND ft.scenario=? AND ft.active=1 AND ${taskDashboardStateSql("t")}='blocked'
      GROUP BY f.milestone_id`).bind(scenario).all<any>(),
	]);
	const sums = coverage.results.reduce((acc: any, cell: any) => {
		acc.total += Number(cell.total); acc.verified += Number(cell.verified); acc.requiredTotal += Number(cell.requiredTotal); acc.requiredVerified += Number(cell.requiredVerified); return acc;
	}, { total: 0, verified: 0, requiredTotal: 0, requiredVerified: 0 });
	const orderedMilestones = milestones.results.map((m: any) => { const { acceptanceJson: _acceptanceJson, ...milestone } = m; return { ...milestone, blockedFeatureCount: Number(blockedFeatures.results.find((row: any) => row.milestoneId === m.id)?.count ?? 0), acceptanceCriteria: acceptance.results.filter((item: any) => item.milestoneId === m.id), readiness: { verified: 0, total: 0 }, acceptanceReadiness: { verified: 0, total: 0 } }; });
	for (let i = 0; i < orderedMilestones.length; i++) {
		const accepted = new Set(orderedMilestones.slice(0, i + 1).map((m: any) => m.id));
		for (const cell of coverage.results) if (accepted.has(cell.milestoneId)) {
			orderedMilestones[i].readiness.verified += Number(cell.requiredVerified);
			orderedMilestones[i].readiness.total += Number(cell.requiredTotal);
		}
		for (const criterion of acceptance.results) if (accepted.has(criterion.milestoneId)) {
			orderedMilestones[i].acceptanceReadiness.total++;
			if (criterion.state === "verified") orderedMilestones[i].acceptanceReadiness.verified++;
		}
		orderedMilestones[i].complete = orderedMilestones[i].readiness.total > 0 && orderedMilestones[i].readiness.verified >= orderedMilestones[i].readiness.total && orderedMilestones[i].acceptanceReadiness.verified >= orderedMilestones[i].acceptanceReadiness.total;
	}
	const plannedMilestones = orderedMilestones.filter((m: any) => m.status === "planned");
	const next = plannedMilestones.find((m: any) => m.readiness.verified < m.readiness.total) || plannedMilestones[0] || orderedMilestones.at(-1);
	const value = { milestones: orderedMilestones, categories: categories.results, coverage: coverage.results, summary: { ...sums, nextRelease: next ? { milestoneId: next.id, ...next.readiness } : { milestoneId: null, verified: 0, total: 0 } }, scenario };
	if (scenario === "actual" && roadmapGeneration === generation) cachedRoadmap = { content: value, expires: Date.now() + 15_000 };
	return value;
}

function parseRoadmapCursor(value: string | null): string | null {
	if (!value) return null;
	try { const cursor = JSON.parse(atob(value)); return cursor && typeof cursor.id === "string" && cursor.id.length <= 120 ? cursor.id : null; } catch { return null; }
}

async function publicRoadmapFeatures(db: D1Database, url: URL, scenario: "actual" | "demo") {
	const limit = Math.max(1, Math.min(25, Number(url.searchParams.get("limit") ?? 25) || 25));
	const category = url.searchParams.get("category"), milestone = url.searchParams.get("milestone"), state = url.searchParams.get("state");
	const query = optText(url.searchParams.get("q"), 100)?.trim() ?? "";
	const allowedStates = new Set(["planned", "developing", "testing", "verified"]);
	if (category && !/^[a-z][a-z0-9-]{0,60}$/.test(category)) return { error: "Invalid category filter" };
	if (milestone && !/^[a-z][a-z0-9-]{0,60}$/.test(milestone)) return { error: "Invalid milestone filter" };
	if (state && !allowedStates.has(state)) return { error: "Invalid feature state filter" };
	const cursor = parseRoadmapCursor(url.searchParams.get("cursor"));
	if (url.searchParams.has("cursor") && !cursor) return { error: "Invalid feature cursor" };
	const clauses = ["f.active=1", "(? IS NULL OR f.category_id=?)", "(? IS NULL OR f.milestone_id=?)", "(? IS NULL OR COALESCE(s.state,'planned')=?)", "(? = '' OR instr(lower(f.id || ' ' || f.title || ' ' || f.description || ' ' || c.name || ' ' || m.name || ' ' || f.acceptance_criteria_json), lower(?)) > 0)", "(? IS NULL OR f.id>?)"];
	const values: unknown[] = [scenario, category, category, milestone, milestone, state, state, query, query, cursor, cursor, limit + 1];
	const rows = await db.prepare(`SELECT f.id,f.category_id AS categoryId,c.name AS category,f.title,f.description,f.milestone_id AS milestoneId,m.name AS milestone,
		f.is_required AS required,f.acceptance_criteria_json AS acceptanceCriteriaJson,f.upstream_references_json AS upstreamReferencesJson,
		COALESCE(s.state,'planned') AS state,s.updated_at AS updatedAt,s.verified_at AS verifiedAt,verified.github_login AS verifiedBy,
		(SELECT json_group_array(json_object('id',linked.id,'title',linked.title,'module',linked.module,'state',linked.state)) FROM (SELECT t.id,t.title,t.module,${taskDashboardStateSql("t")} AS state FROM roadmap_feature_tasks ft JOIN tasks t ON t.id=ft.task_id WHERE ft.feature_id=f.id AND ft.scenario=? AND ft.active=1 ORDER BY t.created_at DESC,t.id DESC LIMIT 25) linked) AS tasksJson,
		(SELECT json_group_array(json_object('id',recent.id,'url',recent.url,'label',recent.label,'description',recent.description,'createdAt',recent.created_at,'createdBy',recent.github_login)) FROM (SELECT e.id,e.url,e.label,e.description,e.created_at,creator.github_login FROM roadmap_feature_evidence e JOIN collaborators creator ON creator.id=e.created_by WHERE e.feature_id=f.id AND e.scenario=? AND e.is_valid=1 ORDER BY e.created_at DESC,e.id DESC LIMIT 10) recent) AS evidenceJson
		FROM roadmap_features f JOIN roadmap_categories c ON c.id=f.category_id JOIN roadmap_milestones m ON m.id=f.milestone_id
		LEFT JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario=? LEFT JOIN collaborators verified ON verified.id=s.verified_by
		WHERE ${clauses.join(" AND ")} ORDER BY f.id ASC LIMIT ?`).bind(scenario, scenario, scenario, ...values.slice(1)).all<any>();
	const hasMore = rows.results.length > limit, page = rows.results.slice(0, limit), last = page.at(-1);
	const parse = (value: unknown) => { try { return JSON.parse(String(value ?? "[]")); } catch { return []; } };
	return { features: page.map((f: any) => { const { acceptanceCriteriaJson, upstreamReferencesJson, tasksJson, evidenceJson, ...feature } = f; return { ...feature, required: Boolean(f.required), acceptanceCriteria: parse(acceptanceCriteriaJson), upstreamReferences: parse(upstreamReferencesJson), tasks: parse(tasksJson), evidence: parse(evidenceJson) }; }), nextCursor: hasMore && last ? btoa(JSON.stringify({ id: last.id })) : null };
}

function canonicalRoadmapJSON(value: any): string {
	if (Array.isArray(value)) return `[${value.map(canonicalRoadmapJSON).join(",")}]`;
	if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalRoadmapJSON(value[key])}`).join(",")}}`;
	return JSON.stringify(value);
}

async function importRoadmapCatalog(db: D1Database, catalog: any, identity: WebIdentity) {
	const guard = webCommitGuard(identity);
	if (!catalog || catalog.schemaVersion !== 1 || typeof catalog.catalogVersion !== "string" || !/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-z0-9.-]+)?$/i.test(catalog.catalogVersion)) throw new Error("Roadmap catalog has an unsupported schema or version");
	if (!catalog.source || catalog.source.repository !== "https://github.com/OpenKore/openkore" || catalog.source.branch !== "master" || !/^[0-9a-f]{40}$/i.test(catalog.source.initialResearchRevision ?? "")) throw new Error("Roadmap catalog source metadata is invalid");
	if (!Array.isArray(catalog.milestones) || catalog.milestones.length !== 6 || !Array.isArray(catalog.categories) || catalog.categories.length !== 18 || !Array.isArray(catalog.features) || catalog.features.length < 1 || catalog.features.length > 1000) throw new Error("Roadmap catalog must contain the six milestones, eighteen categories, and at most 1000 features");
	if (!catalog.releaseAcceptanceCriteria || Object.keys(catalog.releaseAcceptanceCriteria).some((key) => !catalog.milestones.some((milestone: any) => milestone.id === key)) || catalog.milestones.some((milestone: any) => !Array.isArray(catalog.releaseAcceptanceCriteria[milestone.id]) || catalog.releaseAcceptanceCriteria[milestone.id].length > 20 || catalog.releaseAcceptanceCriteria[milestone.id].some((criterion: any) => typeof criterion !== "string" || !criterion.trim() || criterion.length > 1000))) throw new Error("Release acceptance criteria must be valid arrays for known milestones");
	const [storedMilestones, storedCategories] = await Promise.all([
		db.prepare("SELECT id,name,position FROM roadmap_milestones ORDER BY position").all<any>(),
		db.prepare("SELECT id,name,position FROM roadmap_categories ORDER BY position").all<any>(),
	]);
	const sameSequence = (input: any[], stored: any[]) => input.length === stored.length && input.every((item, index) => item?.id === stored[index]?.id && item?.order === stored[index]?.position && item?.name === stored[index]?.name);
	if (!sameSequence(catalog.milestones, storedMilestones.results) || !sameSequence(catalog.categories, storedCategories.results)) throw new Error("Roadmap categories and milestone IDs and order cannot be changed by import");
	const milestoneIds = new Set(catalog.milestones.map((item: any) => item.id)), categoryIds = new Set(catalog.categories.map((item: any) => item.id)), featureIds = new Set<string>();
	for (const feature of catalog.features) {
		if (!feature || typeof feature.id !== "string" || !/^[a-z][a-z0-9-]{0,60}\.[a-z0-9][a-z0-9-]{0,100}$/.test(feature.id) || featureIds.has(feature.id)) throw new Error("Roadmap feature IDs must be unique and permanently namespaced");
		featureIds.add(feature.id);
		if (!categoryIds.has(feature.categoryId) || !milestoneIds.has(feature.milestoneId)) throw new Error(`Roadmap feature ${feature.id} references an unknown category or milestone`);
		if (typeof feature.title !== "string" || !feature.title.trim() || feature.title.length > 180 || typeof feature.description !== "string" || !feature.description.trim() || feature.description.length > 2000) throw new Error(`Roadmap feature ${feature.id} has invalid text fields`);
		if (typeof feature.required !== "boolean" || !Array.isArray(feature.acceptanceCriteria) || feature.acceptanceCriteria.length < 1 || feature.acceptanceCriteria.length > 12 || feature.acceptanceCriteria.some((item: any) => typeof item !== "string" || !item.trim() || item.length > 1000)) throw new Error(`Roadmap feature ${feature.id} has invalid acceptance criteria or required flag`);
		if (!Array.isArray(feature.upstreamReferences) || feature.upstreamReferences.length > 12 || feature.upstreamReferences.some((item: any) => typeof item !== "string" || item.length > 300 || !/^https:\/\//.test(item))) throw new Error(`Roadmap feature ${feature.id} has invalid upstream references`);
	}
	// Existing acceptance evidence stays attached to its original criterion.
  // The normal importer may append criteria, but changes or removals require a reviewed migration.
  const storedAcceptance = await db.prepare("SELECT id,milestone_id AS milestoneId,description FROM release_acceptance_criteria ORDER BY milestone_id,id").all<{id:string; milestoneId:string; description:string}>();
  for (const criterion of storedAcceptance.results) {
    const match = criterion.id.match(/^(.+)\.acceptance\.(\d{3})$/);
    const position = match ? Number(match[2]) - 1 : -1;
    if (!match || match[1] !== criterion.milestoneId || catalog.releaseAcceptanceCriteria[criterion.milestoneId]?.[position] !== criterion.description)
      throw new Error("Release acceptance changes require a reviewed migration: " + criterion.id);
  }
	const canonical = canonicalRoadmapJSON(catalog), catalogHash = await sha256(canonical);
	if (await db.prepare("SELECT 1 AS present FROM roadmap_catalog_imports WHERE catalog_hash=?").bind(catalogHash).first()) return { imported: false, unchanged: true, catalogHash };
	const current = await db.prepare(`SELECT f.id,f.title,f.category_id AS categoryId,f.milestone_id AS milestoneId,f.is_required AS required,
		f.description,f.acceptance_criteria_json AS acceptanceCriteriaJson,COALESCE(s.state,'planned') AS state
		FROM roadmap_features f LEFT JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario='actual' WHERE f.active=1`).all<any>();
	const currentById = new Map(current.results.map((feature: any) => [feature.id, feature]));
	const scopeChanged: string[] = [], changed: string[] = [], added: string[] = [];
	for (const feature of catalog.features) {
		const old: any = currentById.get(feature.id);
		if (!old) { added.push(feature.id); continue; }
		const acceptance = JSON.stringify(feature.acceptanceCriteria);
		const incompatible = old.title !== feature.title || old.description !== feature.description || old.categoryId !== feature.categoryId || old.milestoneId !== feature.milestoneId || Boolean(old.required) !== feature.required || old.acceptanceCriteriaJson !== acceptance;
		if (old.state === "verified" && incompatible) scopeChanged.push(feature.id);
		if (old.description !== feature.description || incompatible) changed.push(feature.id);
	}
	if (scopeChanged.length) throw new Error(`Invalidate verified requirements before changing their scope: ${scopeChanged.slice(0,5).join(", ")}`);
	const removed = current.results.filter((feature: any) => !featureIds.has(feature.id)).map((feature: any) => feature.id);
	const milestonesJson = JSON.stringify(catalog.milestones.map((m: any) => ({ ...m, acceptanceCriteria: catalog.releaseAcceptanceCriteria?.[m.id] ?? [] }))), categoriesJson = JSON.stringify(catalog.categories), featureIdsJson = JSON.stringify([...featureIds]), featureChunks = Array.from({ length: Math.ceil(catalog.features.length / 35) }, (_, index) => JSON.stringify(catalog.features.slice(index * 35, index * 35 + 35)));
	const statements: D1PreparedStatement[] = [
		db.prepare(`INSERT INTO roadmap_milestones (id,name,target_version,objective,release_acceptance_json,status,position)
			SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.version'),json_extract(value,'$.objective'),json_extract(value,'$.acceptanceCriteria'),json_extract(value,'$.status'),json_extract(value,'$.order') FROM json_each(?) WHERE ${guard.sql}
			ON CONFLICT(id) DO UPDATE SET name=excluded.name,target_version=excluded.target_version,objective=excluded.objective,release_acceptance_json=excluded.release_acceptance_json,status=excluded.status,position=excluded.position`).bind(milestonesJson, ...guard.bindings),
		db.prepare(`INSERT INTO roadmap_categories (id,name,position) SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.order') FROM json_each(?) WHERE ${guard.sql}
			ON CONFLICT(id) DO UPDATE SET name=excluded.name,position=excluded.position`).bind(categoriesJson, ...guard.bindings),
		db.prepare(`UPDATE roadmap_features SET active=0,updated_at=unixepoch() WHERE active=1 AND id NOT IN (SELECT value FROM json_each(?)) AND ${guard.sql}`).bind(featureIdsJson, ...guard.bindings),
		...featureChunks.map((chunk) => db.prepare(`INSERT INTO roadmap_features (id,category_id,title,description,milestone_id,is_required,acceptance_criteria_json,upstream_references_json,created_at,updated_at)
			SELECT json_extract(value,'$.id'),json_extract(value,'$.categoryId'),json_extract(value,'$.title'),json_extract(value,'$.description'),json_extract(value,'$.milestoneId'),json_extract(value,'$.required'),json_extract(value,'$.acceptanceCriteria'),json_extract(value,'$.upstreamReferences'),unixepoch(),unixepoch() FROM json_each(?) WHERE ${guard.sql}
			ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,title=excluded.title,description=excluded.description,milestone_id=excluded.milestone_id,is_required=excluded.is_required,acceptance_criteria_json=excluded.acceptance_criteria_json,upstream_references_json=excluded.upstream_references_json,active=1,updated_at=unixepoch()`).bind(chunk, ...guard.bindings)),
    db.prepare(`INSERT OR IGNORE INTO release_acceptance_criteria(id,milestone_id,description,state,created_at,updated_at)
      SELECT json_extract(m.value,'$.id')||'.acceptance.'||printf('%03d',CAST(c.key AS INTEGER)+1),
        json_extract(m.value,'$.id'),c.value,'planned',unixepoch(),unixepoch()
      FROM json_each(?) m JOIN json_each(json_extract(m.value,'$.acceptanceCriteria')) c
      WHERE ${guard.sql}`).bind(milestonesJson, ...guard.bindings),
		db.prepare(`INSERT OR IGNORE INTO roadmap_feature_status (feature_id,scenario,state,updated_at) SELECT id,'actual','planned',unixepoch() FROM roadmap_features WHERE active=1 AND ${guard.sql}`).bind(...guard.bindings),
		db.prepare(`INSERT INTO roadmap_catalog_imports (catalog_hash,catalog_version,source_revision,feature_count,imported_by,imported_at) SELECT ?,?,?,?,?,unixepoch() WHERE ${guard.sql}`).bind(catalogHash, catalog.catalogVersion, catalog.source.reviewedMasterRevision ?? catalog.source.initialResearchRevision, catalog.features.length, identity.collaboratorId, ...guard.bindings),
	];
	statements.push(db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,'catalog.imported',?,unixepoch() WHERE ${guard.sql}`)
		.bind(id(), identity.collaboratorId, JSON.stringify({ catalogVersion: catalog.catalogVersion, catalogHash, added, changed, removed }), ...guard.bindings));
	const result = await db.batch(statements);
	if ((result[0].meta.changes ?? 0) === 0) throw new Error("Web session was revoked or account became inactive");
	invalidateRoadmap();
	return { imported: true, catalogHash, featureCount: catalog.features.length, changes: { added: added.length, changed: changed.length, retired: removed.length } };
}

async function dashboardApi(request: Request, env: Env) {
	const db = env.rustkore_db, url = new URL(request.url), path = url.pathname;
	if (path.startsWith("/api/architecture")) return architectureApi(request, env, {
		getIdentity: (incoming) => getWebIdentity(incoming, db, env),
		requireWrite: (incoming, identity) => requireWebWrite(incoming, identity as WebIdentity, db),
		authorize: (identity, capability) => authorizeCapability(identity as WebIdentity, capability, env, request.method !== "GET"),
		createTask: (input, identity, decisionId) => createTask(db, input, identity as WebIdentity, (taskId) => [db.prepare(`INSERT INTO architecture_work_links(id,decision_id,task_id,derived_from_decision,link_kind,created_by) VALUES(?,?,?,?,'implements',?)`).bind(id(), decisionId, taskId, decisionId, identity.collaboratorId)], webCommitGuard(identity as WebIdentity), env.DISCORD_EVENT_DELIVERY_ENABLED === "true"),
	}).catch((error) => {
		const message = error instanceof Error ? error.message : "Request failed";
		if (message.startsWith("Forbidden:")) return json({ error: message }, 403);
		if (error instanceof SyntaxError) return json({ error: "Malformed JSON body" }, 400);
		if (/must be|Unsupported|Provide|Invalid|not found/i.test(message)) return json({ error: message }, 400);
		if (isStorageError(error) || /D1_ERROR|SQLITE/i.test(message)) return json({ error: "Storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
		throw error;
	});
	const scenario: "actual" | "demo" = url.searchParams.get("scenario") === "demo" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname) ? "demo" : "actual";
	if (path === "/api/roadmap" && request.method === "GET") {
		if (url.searchParams.get("scenario") === "demo" && scenario !== "demo") return json({ error: "The demonstration scenario is available only in local development" }, 403);
		const data = await publicRoadmap(db, scenario);
		return json(data, 200, { "cache-control": scenario === "demo" ? "no-store" : "public, max-age=15, stale-while-revalidate=15" });
	}
	if (path === "/api/roadmap/features" && request.method === "GET") {
		if (url.searchParams.get("scenario") === "demo" && scenario !== "demo") return json({ error: "The demonstration scenario is available only in local development" }, 403);
		const page = await publicRoadmapFeatures(db, url, scenario);
		return "error" in page ? json(page, 400) : json(page, 200, { "cache-control": scenario === "demo" ? "no-store" : "public, max-age=15, stale-while-revalidate=15" });
	}
	if (path === "/api/dashboard" && request.method === "GET") return json(await publicDashboard(db), 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" });
	if (path === "/api/activity" && request.method === "GET") return json(await publicActivityPage(db, url), 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" });
	if (path === "/api/contributions" && request.method === "GET") return json(await publicContributionPage(db, url), 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" });
	if (path === "/api/reservations" && request.method === "GET") return json(await publicReservationPage(db, url), 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" });
	if (path === "/api/ranking" && request.method === "GET") return json(await publicRankingPage(db, url), 200, { "cache-control": "public, max-age=30, stale-while-revalidate=30" });
	if (path === "/api/tasks" && request.method === "GET") return json(await publicTaskPage(db, url), 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" });
	const publicTaskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
	if (publicTaskMatch && request.method === "GET") {
		const task = await publicTaskDetail(db, decodeURIComponent(publicTaskMatch[1]));
		return task ? json(task, 200, { "cache-control": "public, max-age=5, stale-while-revalidate=5" }) : json({ error: "Task not found" }, 404);
	}
	const publicContributorMatch = path.match(/^\/api\/contributors\/([^/]+)$/);
	if (publicContributorMatch && request.method === "GET") {
		const profile = await publicContributorProfile(db, decodeURIComponent(publicContributorMatch[1]));
		return profile ? json(profile, 200, { "cache-control": "public, max-age=30, stale-while-revalidate=60" }) : json({ error: "Contributor not found" }, 404);
	}
	if (path === "/api/me" && request.method === "GET") {
		const identity = await getWebIdentity(request, db, env);
		if (!identity) return json({ authenticated: false });
		const retryAfter = await webRateLimit(identity, request.method, path, env);
		if (retryAfter) return json({ error: `Rate limit exceeded; retry after ${retryAfter} seconds` }, 429, { "retry-after": String(retryAfter) });
		const personal = await db.prepare(`SELECT
			(SELECT COUNT(*) FROM agents WHERE collaborator_id=?) AS agents,
			(SELECT COUNT(*) FROM tokens WHERE collaborator_id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>unixepoch())) AS activeCredentials,
			(SELECT COUNT(*) FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=? AND t.status='claimed' AND t.lease_until>unixepoch()) AS reservations,
			(SELECT COUNT(*) FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=?) AS submissions,
			(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=?) AS integrated,
			(SELECT COUNT(*) FROM reviews WHERE reviewer_id=?) AS reviews,
			(SELECT json_group_array(json_object('id',t.id,'title',t.title,'module',t.module,'leaseUntil',t.lease_until)) FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=? AND t.status='claimed' AND t.lease_until>unixepoch()) AS reservationJson,
			(SELECT json_group_array(json_object('id',recent.id,'taskId',recent.taskId,'title',recent.title,'module',recent.module,'status',recent.status,'createdAt',recent.createdAt,'pullRequestUrl',recent.pullRequestUrl)) FROM (SELECT s.id,s.task_id AS taskId,t.title,t.module,s.status,s.created_at AS createdAt,s.pull_request_url AS pullRequestUrl FROM submissions s JOIN tasks t ON t.id=s.task_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 25) recent) AS submissionJson,
			(SELECT json_group_array(json_object('id',r.id,'code',r.code,'rationale',r.rationale,'awardedAt',r.awarded_at)) FROM (SELECT id,code,rationale,awarded_at FROM collaborator_recognitions WHERE collaborator_id=? ORDER BY awarded_at DESC,id DESC LIMIT 20) r) AS recognitionJson`)
			.bind(identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId, identity.collaboratorId).first<any>();
		const parseJson = (value: unknown) => { try { return JSON.parse(String(value ?? "[]")); } catch { return []; } };
		const discordFlowId = new URL(request.url).searchParams.get("discordFlow") ?? "", origin = new URL(request.url).origin;
		const [discordAccount, activeDiscordFlows] = await Promise.all([
			db.prepare("SELECT username,display_name AS displayName,avatar_hash AS avatarHash,linked_at AS linkedAt FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(identity.collaboratorId).first<any>(),
			db.prepare(`SELECT flow_id AS flowId,state_hash AS stateHash,stage,code_verifier AS codeVerifier,
				(session_hash=? AND origin=?) AS currentSession FROM discord_link_flows
				WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch()
				ORDER BY created_at DESC,flow_id LIMIT 2`).bind(identity.sessionHash, origin, identity.collaboratorId).all<any>(),
		]);
		let recoveredDiscordFlow: any = null;
		const flowCandidates = activeDiscordFlows.results || [];
		for (const candidate of flowCandidates) {
			if (candidate.stage === "confirm") continue;
			if (!candidate.currentSession) continue;
			if (discordFlowId && candidate.flowId !== discordFlowId) continue;
			const flowCookie = discordFlowCookieFromRequest(request, candidate.flowId);
			if (!flowCookie || await sha256(flowCookie) !== candidate.stateHash) continue;
			recoveredDiscordFlow = candidate;
			break;
		}
		if (!recoveredDiscordFlow && discordFlowId) {
			for (const candidate of flowCandidates) {
				if (candidate.stage === "confirm") continue;
				if (!candidate.currentSession) continue;
				const flowCookie = discordFlowCookieFromRequest(request, candidate.flowId);
				if (!flowCookie || await sha256(flowCookie) !== candidate.stateHash) continue;
				recoveredDiscordFlow = candidate;
				break;
			}
		}
		const processingDiscord = recoveredDiscordFlow && ["authorize", "exchanging", "confirm", "consuming"].includes(recoveredDiscordFlow.stage)
			? { flowId: recoveredDiscordFlow.flowId, stage: recoveredDiscordFlow.stage } : null;
		let discordLinkAuthorizationUrl: string | null = null;
		if (recoveredDiscordFlow?.stage === "authorize" && recoveredDiscordFlow.codeVerifier) {
			const flowState = discordFlowCookieFromRequest(request, recoveredDiscordFlow.flowId), callbackUrl = discordCallbackUrl(request, env);
			if (flowState && callbackUrl) {
				const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(recoveredDiscordFlow.codeVerifier))));
				discordLinkAuthorizationUrl = discordAuthorizationUrl(env, callbackUrl, flowState, challenge);
			}
		}
		const discordLinkBusy = flowCandidates.length > 0 && !discordAccount;
		const discordLinkRecoveryRequired = !recoveredDiscordFlow && flowCandidates.some(candidate => Boolean(candidate.currentSession));
		const discordLinkOtherSessionBusy = !recoveredDiscordFlow && flowCandidates.some(candidate => !candidate.currentSession);
		const authorization = await capabilitiesForWeb(identity, env);
		return json({ authenticated: true, collaboratorId: identity.collaboratorId, githubLogin: identity.githubLogin, name: identity.name,
			avatarUrl: identity.avatarUrl, ...authorization, isAdmin: authorization.capabilities.includes("admin"), reviewerEnabled: authorization.capabilities.includes("review"), csrfToken: parseCookies(request).rk_csrf ?? "",
			discordLinkAvailable: discordClientReady(env) && Boolean(discordCallbackUrl(request, env)), discordAccount: discordAccount ?? null,
			discordLinkProcessing: processingDiscord, discordLinkAuthorizationUrl, discordLinkBusy, discordLinkRecoveryRequired, discordLinkOtherSessionBusy,
			personal: { agents: personal?.agents ?? 0, activeCredentials: personal?.activeCredentials ?? 0, reservations: personal?.reservations ?? 0, submissions: personal?.submissions ?? 0, integrated: personal?.integrated ?? 0, reviews: personal?.reviews ?? 0,
				reservationsList: parseJson(personal?.reservationJson), submissionsList: parseJson(personal?.submissionJson), recognitions: parseJson(personal?.recognitionJson) } }, 200, { "cache-control": "no-store" });
	}
	if (path === "/api/logout" && request.method === "POST") {
		const identity = await getWebIdentity(request, db, env);
		if (!identity) return json({ loggedOut: true });
		await requireWebWrite(request, identity, db);
		const session = parseCookies(request).rk_session!;
		const sessionHash = await sha256(session);
		const activeFlows = await db.prepare("SELECT flow_id AS flowId FROM discord_link_flows WHERE session_hash=? AND stage IN ('authorize','exchanging','confirm')").bind(sessionHash).all<{ flowId: string }>();
		await db.batch([
			db.prepare("UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE session_hash=? AND stage IN ('authorize','exchanging','confirm')").bind(sessionHash),
			db.prepare("DELETE FROM web_sessions WHERE session_hash=?").bind(sessionHash),
		]);
		const headers = new Headers({ "cache-control": "no-store" });
		headers.append("set-cookie", cookie("rk_session", "", request, 0));
		headers.append("set-cookie", cookie("rk_csrf", "", request, 0));
		for (const flow of activeFlows.results) headers.append("set-cookie", clearDiscordFlowCookie(request, flow.flowId));
		return json({ loggedOut: true }, 200, headers);
	}
	const identity = await getWebIdentity(request, db, env);
	if (!identity) return json({ error: "Authentication required" }, 401, { "cache-control": "no-store" });
	const requestCommitGuard = webCommitGuard(identity);
	const retryAfter = await webRateLimit(identity, request.method, path, env);
	if (retryAfter) return json({ error: `Rate limit exceeded; retry after ${retryAfter} seconds` }, 429, { "retry-after": String(retryAfter) });
	if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) await requireWebWrite(request, identity, db);
	if (path === "/api/me/discord/link" && request.method === "POST") return startDiscordLink(request, env, identity);
	if (path === "/api/me/discord/unlink" && request.method === "POST") return unlinkDiscord(request, env, identity);
	if (path === "/api/me/discord/cancel" && request.method === "POST") return cancelDiscordLink(request, env, identity);
	if (path.startsWith("/api/admin/")) {
		const capability: Capability = path.startsWith("/api/admin/roadmap/acceptance/") ? "release"
			: /^\/api\/admin\/tasks\/[^/]+\/cancel$/.test(path) ? "admin"
			: path.startsWith("/api/admin/roadmap/") || path.startsWith("/api/admin/tasks") || path.startsWith("/api/admin/submissions") || path.startsWith("/api/admin/reservations") ? "maintain" : "admin";
		try { await authorizeCapability(identity, capability, env, ["POST", "PATCH", "PUT", "DELETE"].includes(request.method)); }
		catch (error) {
			if (error instanceof AuthorizationUnavailable) return json({ error: error.message }, 503, { "retry-after": "30" });
			return json({ error: error instanceof Error ? error.message : "Forbidden" }, 403);
		}
	}
  const releaseTaskMatch = path.match(/^\/api\/admin\/tasks\/([^/]+)\/release-requirements$/);
  if (releaseTaskMatch && request.method === "GET") {
    const taskId = decodeURIComponent(releaseTaskMatch[1]);
    const task = await db.prepare("SELECT id,status FROM tasks WHERE id=?").bind(taskId).first();
    if (!task) return json({ error: "Task not found" }, 404);
    const [requirements, holds] = await Promise.all([
      db.prepare(`SELECT r.requirement_id AS id,r.decision_id AS decisionId,r.closure_key AS closureKey,
        r.contract_version AS contractVersion,c.state,c.revision FROM task_contract_requirements r
        JOIN architecture_decisions d ON d.id=r.decision_id
        LEFT JOIN decision_contract_revisions c ON c.decision_id=r.decision_id AND c.closure_key=r.closure_key AND c.contract_version=r.contract_version
        WHERE r.task_id=? AND d.visibility='public' LIMIT 100`).bind(taskId).all(),
      db.prepare(`SELECT id,kind,severity,visibility,title,resolution_action AS actionToResolve,
        owner_role AS ownerRole,state,revision FROM task_release_holds WHERE task_id=? LIMIT 100`).bind(taskId).all()
    ]);
    return json({ task, requirements: requirements.results, holds: holds.results }, 200, { "cache-control": "no-store" });
  }
	if ((path === "/api/admin/release-contracts" || path === "/api/admin/tasks/release-requirements") && request.method === "POST") {
    try {
      const body = await request.json<Record<string, unknown>>();
      const result = await mutateReleaseRequirement(db, body, identity.collaboratorId, requestCommitGuard, path === "/api/admin/release-contracts");
      if (result.changed) invalidateDashboard();
      return json(result, result.changed ? 200 : 409);
    } catch (error) {
      return json({ error: error instanceof Error && !/constraint|SQLITE|D1_ERROR/i.test(error.message) ? error.message : "Release requirement change could not be applied" }, 400);
    }
  }
	if (path === "/api/admin/discord/outbox" && request.method === "GET") {
		try { return json(await inspectDiscordOutbox(db, env.DISCORD_EVENT_DELIVERY_ENABLED === "true", {
			tasks: env.DISCORD_TASKS_FORUM_CHANNEL_ID,
			discussions: env.DISCORD_DECISIONS_FORUM_CHANNEL_ID,
			issues: env.DISCORD_ISSUES_FORUM_CHANNEL_ID,
			pull_requests: env.DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID,
			releases: env.DISCORD_RELEASES_CHANNEL_ID,
		}), 200, { "cache-control": "no-store" }); }
		catch { return json({ error: "Outbox inspection is temporarily unavailable" }, 503, { "cache-control": "no-store", "retry-after": "30" }); }
	}
	if (path === "/api/admin/discord/architecture/approvals/reconcile" && request.method === "POST") {
		try { return json(await reconcileDecisionApprovals(db,env,await request.json<any>(),requestCommitGuard),200,{"cache-control":"no-store"}); }
		catch(error) { return json({error:error instanceof DiscordApiError?"Discord verification is temporarily unavailable":error instanceof Error?error.message:"Approval reconciliation failed"},
			error instanceof DiscordApiError?503:409,{"cache-control":"no-store"}); }
	}
	if (path === "/api/admin/discord/architecture-tags/reconcile" && request.method === "POST") {
		try {
			const result = await reconcileArchitectureTagBatch(db, env, await request.json<any>(), requestCommitGuard);
			return json(result, 200, { "cache-control": "no-store" });
		} catch (error) {
			const message = error instanceof Error ? error.message : "Architecture tag reconciliation failed";
			const status = error instanceof DiscordApiError ? error.status === 429 ? 429 : error.status >= 500 ? 503 : 502
				: /changed since dry-run|active, blocked|association mismatch|moderator_|partial/.test(message) ? 409 : /configuration|disabled|budget|Discord publisher/.test(message) ? 503 : 400;
			const retryAfter = error instanceof DiscordApiError && error.retryAfterMs !== undefined ? Math.max(1, Math.ceil(error.retryAfterMs / 1000)) : 30;
			return json({ error: error instanceof DiscordApiError ? "Discord verification is temporarily unavailable" : message }, status, status >= 500 || status === 429 ? { "retry-after": String(retryAfter), "cache-control": "no-store" } : { "cache-control": "no-store" });
		}
	}
	if (path === "/api/admin/roadmap/catalog" && request.method === "GET") {
		const row = await db.prepare(`SELECT catalog_version AS catalogVersion,source_revision AS sourceRevision,imported_at AS importedAt,feature_count AS totalRequirements
			FROM roadmap_catalog_imports ORDER BY imported_at DESC,rowid DESC LIMIT 1`).first<any>();
		return json(row ?? { catalogVersion: null, sourceRevision: null, importedAt: null, totalRequirements: 0 }, 200, { "cache-control": "no-store" });
	}
	if (path === "/api/admin/roadmap/import" && request.method === "POST") {
		try { return json(await importRoadmapCatalog(db, await request.json<any>(), identity)); }
		catch (error) { return json({ error: publicErrorMessage(error, "Roadmap catalog import failed") }, 400); }
	}
	if (path === "/api/admin/roadmap/history" && request.method === "GET") {
		const limit = Math.max(1, Math.min(25, Number(url.searchParams.get("limit") ?? 25) || 25));
		let cursor: { createdAt: number; id: string } | null = null;
		if (url.searchParams.has("cursor")) { try { cursor = JSON.parse(atob(url.searchParams.get("cursor")!)); } catch { return json({ error: "Invalid roadmap history cursor" }, 400); } }
		if (cursor && (!Number.isInteger(cursor.createdAt) || typeof cursor.id !== "string")) return json({ error: "Invalid roadmap history cursor" }, 400);
		const featureId = url.searchParams.get("featureId"), rows = await db.prepare(`SELECT h.id,h.feature_id AS featureId,h.action,h.details_json AS detailsJson,h.created_at AS createdAt,
			c.github_login AS actor,f.title AS featureTitle FROM roadmap_change_history h LEFT JOIN collaborators c ON c.id=h.actor_id LEFT JOIN roadmap_features f ON f.id=h.feature_id
			WHERE h.scenario='actual' AND (? IS NULL OR h.feature_id=?) AND (? IS NULL OR h.created_at<? OR (h.created_at=? AND h.id<?))
			ORDER BY h.created_at DESC,h.id DESC LIMIT ?`).bind(featureId, featureId, cursor ? 1 : null, cursor?.createdAt ?? 0, cursor?.createdAt ?? 0, cursor?.id ?? "", limit + 1).all<any>();
		const hasMore = rows.results.length > limit, items = rows.results.slice(0, limit), last = items.at(-1);
		return json({ items: items.map((item: any) => { try { return { ...item, details: JSON.parse(item.detailsJson) }; } catch { return { ...item, details: {} }; } }), nextCursor: hasMore && last ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id })) : null }, 200, { "cache-control": "no-store" });
	}
	const acceptanceMatch = path.match(/^\/api\/admin\/roadmap\/acceptance\/([^/]+)$/);
	if (acceptanceMatch && request.method === "PATCH") {
		const criterionId = decodeURIComponent(acceptanceMatch[1]), body = await request.json<any>();
		if (!(["planned", "testing", "verified"] as string[]).includes(body.state) || Object.keys(body).some((key) => !["state", "evidenceUrl", "reason"].includes(key))) return json({ error: "Set a supported release acceptance state, evidenceUrl, and reason" }, 400);
		if (typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 800) return json({ error: "Provide a verification or invalidation reason (8–800 characters)" }, 400);
		const current = await db.prepare("SELECT id,milestone_id AS milestoneId,description,state,evidence_url AS evidenceUrl FROM release_acceptance_criteria WHERE id=?").bind(criterionId).first<any>();
		if (!current) return json({ error: "Release acceptance criterion not found" }, 404);
		if (current.state === "verified" && body.state === "planned") return json({ error: "Invalidate a verified criterion to testing before returning it to planned" }, 409);
		let evidenceUrl: string | null = body.evidenceUrl == null || body.evidenceUrl === "" ? null : text(body.evidenceUrl, "evidenceUrl", 2048);
		if (body.state === "verified") {
			if (!evidenceUrl) return json({ error: "A public validation evidence URL is required before verification" }, 409);
			try { const parsed = new URL(evidenceUrl); if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname.includes(".") || parsed.hostname === "localhost" || parsed.hostname.endsWith(".localhost") || parsed.hostname.endsWith(".local") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(parsed.hostname) || parsed.hostname.startsWith("[")) throw new Error(); evidenceUrl = parsed.toString(); }
			catch { return json({ error: "Evidence URL must use a public HTTPS hostname without embedded credentials" }, 400); }
			if (!identity.githubLogin) return json({ error: "A linked maintainer GitHub identity is required" }, 403);
		}
		if (current.state === body.state && current.evidenceUrl === evidenceUrl) return json({ updated: false, unchanged: true, criterionId });
		const changeId = id(), ts = now(), verified = body.state === "verified";
		const oldValue = { state: current.state, evidenceUrl: current.evidenceUrl };
		const newValue = { state: body.state, evidenceUrl };
		const result = await db.batch([
			db.prepare(`UPDATE release_acceptance_criteria SET state=?,evidence_url=?,verified_by=?,verified_at=?,updated_by=?,updated_at=?,change_reason=?,last_change_id=?
				WHERE id=? AND state=? AND (evidence_url IS ? OR evidence_url=?) AND ${requestCommitGuard.sql} RETURNING id`)
				.bind(body.state, evidenceUrl, verified ? identity.collaboratorId : null, verified ? ts : null, identity.collaboratorId, ts, body.reason.trim(), changeId, criterionId, current.state, current.evidenceUrl, current.evidenceUrl, ...requestCommitGuard.bindings),
			db.prepare(`INSERT INTO release_acceptance_history (id,criterion_id,actor_id,action,previous_json,current_json,reason,created_at)
				SELECT ?,id,?,?,?,?,?,? FROM release_acceptance_criteria WHERE id=? AND last_change_id=?`)
				.bind(changeId, identity.collaboratorId, verified ? "acceptance.verified" : body.state === "testing" && current.state === "verified" ? "acceptance.invalidated" : "acceptance.updated", JSON.stringify(oldValue), JSON.stringify(newValue), body.reason.trim(), ts, criterionId, changeId),
			db.prepare(`INSERT INTO roadmap_change_history (id,feature_id,actor_id,action,details_json,created_at,scenario)
				SELECT ?,NULL,?,?,json_object('criterionId',?,'milestoneId',?,'from',?,'to',?,'reason',?),?,'actual' WHERE EXISTS(SELECT 1 FROM release_acceptance_criteria WHERE id=? AND last_change_id=?)`)
				.bind(id(), identity.collaboratorId, verified ? "acceptance.verified" : body.state === "testing" && current.state === "verified" ? "acceptance.invalidated" : "acceptance.updated", criterionId, current.milestoneId, current.state, body.state, body.reason.trim(), ts, criterionId, changeId),
		]);
		if (!result[0].results?.length) return json({ error: "Release acceptance criterion changed concurrently; reload and retry" }, 409);
		invalidateRoadmap();
		return json({ updated: true, criterionId, state: body.state, verifiedBy: verified ? identity.githubLogin : null, verifiedAt: verified ? ts : null });
	}
	const roadmapFeatureMatch = path.match(/^\/api\/admin\/roadmap\/features\/([^/]+)$/);
	if (roadmapFeatureMatch && request.method === "PATCH") {
		const featureId = decodeURIComponent(roadmapFeatureMatch[1]), body = await request.json<any>(), state = body.state;
		if (!(["planned", "developing", "testing", "verified"] as string[]).includes(state)) return json({ error: "Unknown feature state" }, 400);
		if (Object.keys(body).some((key) => !["state", "reason"].includes(key))) return json({ error: "Unsupported roadmap state field" }, 400);
		if (typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 800) return json({ error: "Provide a verification or invalidation reason (8–800 characters)" }, 400);
		const current = await db.prepare(`SELECT f.id,s.state FROM roadmap_features f LEFT JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario='actual'
			WHERE f.id=? AND f.active=1`).bind(featureId).first<any>();
		if (!current) return json({ error: "Active feature not found" }, 404);
		if ((current.state ?? "planned") === state) return json({ updated: false, unchanged: true, featureId, state });
		if (state === "verified") {
			const evidence = await db.prepare("SELECT 1 AS present FROM roadmap_feature_evidence WHERE feature_id=? AND scenario='actual' AND is_valid=1 LIMIT 1").bind(featureId).first();
			if (!evidence) return json({ error: "A feature needs valid public validation evidence before verification" }, 409);
		}
		const changeId = id(), ts = now(), oldState = current.state ?? "planned";
		const result = await db.batch([
			db.prepare(`UPDATE roadmap_feature_status SET state=?,updated_by=?,updated_at=?,verified_by=?,verified_at=?,last_change_id=?,change_reason=?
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
		const result = await updateAdminContext(db, {
			content: body.content, actorId: identity.collaboratorId, guard: requestCommitGuard, updatedAt: now(), eventId: id(),
		});
		invalidateContext();
		return json(result);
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
			db.prepare(`UPDATE collaborators SET operationally_closed_at=? WHERE id=? AND github_user_id IS NOT NULL AND operationally_closed_at IS NULL AND ${privilegedCredentialAbsentSql} AND ${guard.sql} RETURNING id`).bind(ts, collaboratorId, ...guard.bindings),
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
			// Like operational closure, suspension refuses an account that holds an active admin credential.
			db.prepare(`UPDATE collaborators SET suspended_at=? WHERE id=? AND github_user_id IS NOT NULL AND ${body.suspended ? `suspended_at IS NULL AND ${privilegedCredentialAbsentSql}` : "suspended_at IS NOT NULL"} AND ${guard.sql} RETURNING id`).bind(body.suspended ? ts : null, collaboratorId, ...guard.bindings),
			db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT ?,NULL,?,?,json_object('collaboratorId',?,'reason',?),? WHERE changes()=1`).bind(eventId, identity.collaboratorId, body.suspended ? "collaborator.suspended" : "collaborator.restored", collaboratorId, reason, ts),
		];
		if (body.suspended) {
			statements.push(db.prepare(`UPDATE tokens SET revoked_at=? WHERE collaborator_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(ts, collaboratorId, eventId));
			statements.push(db.prepare(`DELETE FROM web_sessions WHERE collaborator_id=? AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(collaboratorId, eventId));
			statements.push(db.prepare(`UPDATE discord_link_flows SET stage='cancelled',code_verifier=NULL,external_user_id=NULL,username=NULL,display_name=NULL,avatar_hash=NULL WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND EXISTS(SELECT 1 FROM activity WHERE id=?)`).bind(collaboratorId, eventId));
			statements.push(db.prepare(`UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=?,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL,updated_at=? WHERE status='claimed' AND assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) AND EXISTS(SELECT 1 FROM activity WHERE id=?) RETURNING id`).bind(marker, ts, collaboratorId, eventId));
			statements.push(db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) SELECT 'reservation-release:'||?||':'||id,id,?,'reservation.released',json_object('reason',?,'releaseMarker',?),? FROM tasks WHERE lease_id=?`).bind(marker, identity.collaboratorId, reason, marker, ts, marker));
			if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") statements.push(taskEventsForReleasedLeaseStatement(db, marker));
			statements.push(db.prepare("UPDATE tasks SET lease_id=NULL WHERE status='open' AND lease_id=?").bind(marker));
		}
		const result = await db.batch(statements);
		if ((result[0].meta.changes ?? 0) !== 1) return json({ error: body.suspended ? "Collaborator is unavailable, privileged, or changed concurrently; verify project administration before retrying" : "Collaborator changed concurrently or was not found" }, 409);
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
	const reviewFailure = (error: unknown) => {
		if (error instanceof AuthorizationUnavailable) return json({ error: error.message }, 503, { "retry-after": "30", "cache-control": "no-store" });
		if (error instanceof RetryableServiceError) return json({ error: error.message }, error.status, { "retry-after": String(error.retryAfterSeconds), "cache-control": "no-store" });
		const message = error instanceof Error ? error.message : "Review failed";
		const status = message.startsWith("Forbidden") || message.startsWith("Independent review") ? 403 : message.startsWith("Pending submission not found") ? 404 : message.includes("changed") ? 409 : 400;
		return json({ error: message }, status, { "cache-control": "no-store" });
	};
	const reviewTaskMatch = path.match(/^\/api\/reviews\/tasks\/([^/]+)$/);
	if (reviewTaskMatch && request.method === "GET") {
		try { await authorizeCapability(identity, "review", env, true); } catch (error) { return reviewFailure(error); }
		const taskId = decodeURIComponent(reviewTaskMatch[1]);
		const task = await db.prepare("SELECT id,title,status FROM tasks WHERE id=?").bind(taskId).first<any>();
		if (!task) return json({ error: "Task not found" }, 404, { "cache-control": "no-store" });
		const rows = await db.prepare(`SELECT s.id,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.summary,s.status,s.created_at AS createdAt,
			c.github_login AS contributor,a.name AS agentName,i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt,
			(SELECT json_group_array(json_object('id',x.id,'decision',x.decision,'comment',x.comment,'reviewer',x.reviewer,'createdAt',x.created_at)) FROM
				(SELECT r.id,r.decision,r.comment,r.created_at,rc.github_login AS reviewer FROM reviews r JOIN collaborators rc ON rc.id=r.reviewer_id WHERE r.submission_id=s.id ORDER BY r.created_at,r.id LIMIT 20) x) AS reviewsJson
			FROM submissions s JOIN agents a ON a.id=s.agent_id JOIN collaborators c ON c.id=a.collaborator_id LEFT JOIN integrations i ON i.submission_id=s.id
			WHERE s.task_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 25`).bind(taskId).all<any>();
		const submissions = rows.results.map(({ reviewsJson, ...row }) => {
			let reviews: unknown[] = [];
			try { reviews = JSON.parse(String(reviewsJson ?? "[]")); } catch { reviews = []; }
			return { ...row, status: row.integratedAt ? "integrated" : row.status, reviews };
		});
		return json({ task, submissions, approvalHistory: await readApprovalHistory(db, taskId) }, 200, { "cache-control": "no-store" });
	}
	const reviewHeadMatch = path.match(/^\/api\/reviews\/submissions\/([^/]+)\/head$/);
	if (reviewHeadMatch && request.method === "GET") {
		try {
			await authorizeCapability(identity, "review", env, true);
			const submissionId = decodeURIComponent(reviewHeadMatch[1]);
			const submission = await db.prepare(`SELECT s.task_id AS taskId,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl, s.status,
				s.submitted_github_user_id AS githubUserId FROM submissions s WHERE s.id=? AND s.status IN ('pending','accepted')`).bind(submissionId).first<any>();
			if (!submission) return json({ error: "Pending submission not found" }, 404);
			const previous = await latestApproval(db, submission.taskId, submissionId, submission.commitSha);
			const proof = await verifyGitHubSubmission(submission.commitSha, submission.pullRequestUrl, submission.githubUserId, env, true, previous.anchorSha, true);
			return json({ headSha: proof.headSha, related: proof.related, approvedCommitSha: submission.status === "accepted" ? previous.reviewedSha : null }, 200, { "cache-control": "no-store" });
		} catch (error) { return reviewFailure(error); }
	}
	const reviewSubmissionMatch = path.match(/^\/api\/reviews\/submissions\/([^/]+)$/);
	if (reviewSubmissionMatch && request.method === "POST") {
		try {
			await authorizeCapability(identity, "review", env, true);
			const body = await request.json<Record<string, unknown>>();
			if (typeof body.expectedCommitSha !== "string" || !/^[0-9a-f]{40}$/i.test(body.expectedCommitSha)) return json({ error: "expectedCommitSha is required" }, 400, { "cache-control": "no-store" });
			const result = await reviewSubmission(db, env, identity.collaboratorId, requestCommitGuard, {
				submissionId: decodeURIComponent(reviewSubmissionMatch[1]), decision: body.decision, comment: body.comment,
				expectedCommitSha: body.expectedCommitSha, reviewedCommitSha: body.reviewedCommitSha, regularizeHistory: body.regularizeHistory, requireComment: true,
			});
			return json(result, 200, { "cache-control": "no-store" });
		} catch (error) { return reviewFailure(error); }
	}
	const cancelTaskMatch = path.match(/^\/api\/admin\/tasks\/([^/]+)\/cancel$/);
	if (cancelTaskMatch && request.method === "POST") {
		try {
			const body = await request.json<Record<string, unknown>>();
			const result = await cancelTask(db, { taskId: decodeURIComponent(cancelTaskMatch[1]), reason: body.reason, actorId: identity.collaboratorId, guard: requestCommitGuard, ts: now(), eventId: id() });
			invalidateDashboard();
			return json(result, 200, { "cache-control": "no-store" });
		} catch (error) {
			if (error instanceof TaskCancellationError) return json({ error: error.message }, error.status, { "cache-control": "no-store" });
			return json({ error: error instanceof Error ? error.message : "Task could not be cancelled" }, 400, { "cache-control": "no-store" });
		}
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
		const taskId = decodeURIComponent(taskMatch[1]), body = await request.json<any>();
		const updated = await patchAdminTask(db, {
			taskId, body, actorId: identity.collaboratorId, guard: requestCommitGuard,
			discordDeliveryEnabled: env.DISCORD_EVENT_DELIVERY_ENABLED === "true", updatedAt: now(), eventId: id(),
		});
		if (!updated) return json({ error: "Task not found or is no longer open" }, 409);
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
		let pull: any, approval: Awaited<ReturnType<typeof latestApproval>>;
		try {
			approval = await latestApproval(db, submission.taskId, submissionId, submission.commitSha);
			const proof = await verifyGitHubSubmission(submission.commitSha, submission.pullRequestUrl, submission.githubUserId, env, false, approval.anchorSha);
			if (proof.headSha !== approval.reviewedSha) return json({ error: "Pull request head changed after approval; independent revalidation is required", code: "review_stale" }, 409);
			pull = proof.pull;
		} catch (error) {
			if (error instanceof SubmissionValidationError) return json({ error: error.message, code: "github_validation_failed" }, 409);
			if (error instanceof RetryableServiceError) return json({ error: error.message }, error.status, { "retry-after": String(error.retryAfterSeconds) });
			throw error;
		}
		if (pull.merged !== true || !/^[0-9a-f]{40}$/i.test(pull.merge_commit_sha ?? "")) return json({ error: "The approved pull request is not merged at the verified commit", code: "github_validation_failed" }, 409);
		const integrationId = id();
		const integrationStatements = [db.prepare(`INSERT INTO integrations (id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at)
			SELECT ?,s.task_id,s.id,s.commit_sha,?,?,unixepoch() FROM submissions s WHERE s.id=? AND s.status='accepted' AND s.commit_sha=? AND s.pull_request_url=? AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=s.task_id AND ${taskReleaseRequirementsSatisfiedSql('t')}) AND ${approvalEventGuard} AND ${requestCommitGuard.sql} RETURNING id`)
			.bind(integrationId, pull.merge_commit_sha.toLowerCase(), identity.collaboratorId, submissionId, submission.commitSha, submission.pullRequestUrl, submission.taskId, submissionId, approval.eventId, ...requestCommitGuard.bindings)];
		integrationStatements.push(db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,i.task_id,?,'task.integration_verified',json_object('submissionId',i.submission_id,'reviewedCommitSha',?,'mergeCommitSha',i.merge_commit_sha),unixepoch()
			FROM integrations i WHERE i.id=?`).bind(id(), identity.collaboratorId, approval.reviewedSha, integrationId));
		if (env.DISCORD_EVENT_DELIVERY_ENABLED === "true") integrationStatements.push(taskEventFromSubmissionStatement(db, submission.taskId, submissionId, "task.integrated"));
		integrationStatements.push(db.prepare(`INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at)
			SELECT 'task-dependency-updated:'||?||':'||child.id,child.id,child.created_by,'task.dependency_available',json_object('reason','dependency_available','integrationId',?),unixepoch()
			FROM tasks child JOIN task_dependencies d ON d.task_id=child.id WHERE d.depends_on_id=? AND ${taskDashboardStateSql("child")}='available'
			AND EXISTS(SELECT 1 FROM integrations i WHERE i.id=?) AND NOT EXISTS(SELECT 1 FROM activity prior WHERE prior.id='task-dependency-updated:'||?||':'||child.id)`)
			.bind(integrationId, integrationId, submission.taskId, integrationId, integrationId));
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
		if (url.pathname === DISCORD_INTERACTION_PATH) {
			if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
			// The handler must receive the original body bytes for Discord's Ed25519 signature verification.
			return handleDiscordInteraction(request, env, ctx);
		}
		if (url.pathname.startsWith("/admin/") && !await requestAdmission(request, env, "credential-probe")) return json({ error: "Rate limit exceeded; retry after 60 seconds" }, 429, { "retry-after": "60" });
		if (url.pathname.startsWith("/api/")) {
			if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return json({ error: "Method not allowed" }, 405, { allow: "GET, POST, PUT, PATCH, DELETE" });
			const internalBotGateway = url.pathname === BOT_GATEWAY_MESSAGE_PATH;
			const publicApi = new Set(["/api/dashboard", "/api/roadmap", "/api/activity", "/api/contributions", "/api/reservations", "/api/ranking", "/api/tasks"]), isPublic = publicApi.has(url.pathname) || /^\/api\/(tasks|contributors)\/[^/]+$/.test(url.pathname) || url.pathname === "/api/roadmap/features" || (request.method === "GET" && url.pathname.startsWith("/api/architecture/") && url.pathname !== "/api/architecture/questions");
			const admissionBucket = internalBotGateway ? "bot-gateway" : isPublic ? "public-api" : "web-session-probe";
			if (!await requestAdmission(request, env, admissionBucket)) return json({ error: "Rate limit exceeded; retry after 60 seconds" }, 429, { "retry-after": "60" });
			if (internalBotGateway) {
				const botResponse = await handleGatewayBotMessage(request, env);
				if (botResponse) return botResponse;
			}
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
				// Task routes need the same capability as their web counterparts under /api/admin/tasks.
				await authorizeCapability(identity, url.pathname === "/admin/tasks" || url.pathname.startsWith("/admin/tasks/") ? "maintain" : "admin", env, request.method !== "GET");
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
					const taskId = decodeURIComponent(taskMatch[1]), body = await request.json<any>();
					const updated = await patchAdminTask(db, {
						taskId, body, actorId: identity.collaboratorId, guard: credentialCommitGuard(identity),
						discordDeliveryEnabled: env.DISCORD_EVENT_DELIVERY_ENABLED === "true", updatedAt: now(), eventId: id(),
					});
					if (!updated) return json({ error: "Task not found or is no longer open" }, 409);
					invalidateDashboard();
					return json({ updated: true, taskId });
				}
				if (url.pathname === "/admin/context" && request.method === "PUT") {
					const body = await request.json<any>();
					const result = await updateAdminContext(db, {
						content: body.content, actorId: identity.collaboratorId, guard: credentialCommitGuard(identity), updatedAt: now(), eventId: id(),
					});
					invalidateContext();
					return json(result);
				}
				return json({ error: "Not found" }, 404);
			} catch (e) {
				const message = e instanceof Error ? e.message : "Request failed";
				if (e instanceof AuthorizationUnavailable) return json({ error: message }, 503, { "retry-after": "30" });
				if (isStorageError(e)) return json({ error: "Storage is temporarily unavailable; retry the request" }, 503, { "retry-after": "30" });
				if (e instanceof RetryableServiceError) return json({ error: e.message }, e.status, { "retry-after": String(e.retryAfterSeconds) });
				if (e instanceof SyntaxError) return json({ error: "Malformed JSON body" }, 400);
				return json({ error: publicErrorMessage(e, "Request failed") }, e instanceof AuthorizationUnavailable ? 503 : message.startsWith("Forbidden:") ? 403 : message.includes("cycle") ? 409 : 400, e instanceof AuthorizationUnavailable ? { "retry-after": "30" } : undefined);
			}
		}
		if (env.ASSETS) return env.ASSETS.fetch(request);
		if (url.pathname === "/") return json({ name: "RustKore", status: "ok", mcp: "/mcp" });
		return json({ error: "Not found" }, 404);
}

export default {
	async scheduled(_event: ScheduledController, env: Env): Promise<void> {
		const cronStarted = performance.now(), usage = { restCalls: 0, d1Queries: 2, restCallBudget: 48 };
		await env.rustkore_db.prepare("DELETE FROM discord_link_flows WHERE expires_at<=unixepoch()").run();
		const discordEnabled = env.DISCORD_EVENT_DELIVERY_ENABLED === "true";
		await enqueueExpiredTaskEvents(env.rustkore_db, discordEnabled);
		if (discordEnabled) {
			const architectureQuestions = await enqueuePublicArchitectureQuestionEvents(env.rustkore_db, true, 10);
			usage.d1Queries += architectureQuestions.d1Queries;
			if (env.DISCORD_INITIAL_BACKFILL_ENABLED === "true") {
				const taskBackfill = await enqueueInitialTaskBackfill(env.rustkore_db,true);
				usage.d1Queries += taskBackfill.d1Queries;
			}
			const { results, restCalls, d1Queries } = await processDiscordEventBatch(env.rustkore_db, env, { d1QueriesAlreadyUsed: usage.d1Queries, restCallBudget: 40, d1QueryBudget: 50, wallBudgetMs: 40_000 });
			usage.restCalls = restCalls; usage.d1Queries = d1Queries;
			for (const result of results) if (result.processed && result.reason !== "published") console.log(JSON.stringify({ event: "discord.outbox", outcome: result.reason }));
      if(usage.restCalls<=40&&usage.d1Queries<=42) {
        const checks=await reconcileDecisionArchiveChecks(env.rustkore_db,env);
        usage.restCalls+=checks.restCalls;usage.d1Queries+=checks.d1Queries;
      }
			const github = await discoverPublicGitHubEvents(env.rustkore_db, env, usage, { restCallBudget: 44, d1QueryBudget: 50, wallDeadline: cronStarted + 55_000 });
			if (github.processed && github.reason !== "polled") console.log(JSON.stringify({ event: "github.discovery", outcome: github.reason }));
		}
	},
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const started = performance.now();
		let response: Response;
		try { response = await handleFetch(request, env, ctx); }
		catch (error) { console.error(JSON.stringify({ event: "http.failure", category: error instanceof RetryableServiceError ? "upstream" : isStorageError(error) ? "storage" : "internal", name: error instanceof Error ? error.name : "Error" })); response = json({ error: "Internal server error" }, 500); }
		const path = new URL(request.url).pathname;
		if (path.startsWith("/api/admin/") || path === "/api/me" || path.startsWith("/api/me/") || path === "/api/tokens" || path.startsWith("/api/tokens/")) {
			const headers = new Headers(response.headers);
			headers.set("cache-control", "no-store");
			response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
		}
		if (response.status >= 500) console.error(JSON.stringify({ event: "http.failure_response", method: request.method, path: new URL(request.url).pathname, status: response.status }));
		if (response.status >= 500 || Math.random() < 0.01) console.log(JSON.stringify({ event: "http.request", method: request.method, path: new URL(request.url).pathname, status: response.status, durationMs: Math.round((performance.now() - started) * 100) / 100 }));
		return response;
	},
} satisfies ExportedHandler<Env>;
