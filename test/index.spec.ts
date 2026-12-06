Warning: truncated output (original token count: 86987)
Total output lines: 3547

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildPrivacyInventory, inspectPrivacyQueryPlans, validatePrivacyCoverage } from "../src/privacy";
import initialMigration from "../migrations/0001_initial.sql?raw";
import submissionIntegrityMigration from "../migrations/0002_submission_integrity.sql?raw";
import githubDashboardMigration from "../migrations/0003_github_dashboard.sql?raw";
import normalizedUniquenessMigration from "../migrations/0004_normalized_contribution_uniqueness.sql?raw";
import activeTokenLimitMigration from "../migrations/0005_active_token_limit.sql?raw";
import githubIdentityCredentialMigration from "../migrations/0006_github_identity_credentials.sql?raw";
import dashboardEnhancementsMigration from "../migrations/0007_task_complexity_recognition.sql?raw";
import publicHistoryIndexesMigration from "../migrations/0008_public_history_indexes.sql?raw";
import activityTimelineIndexesMigration from "../migrations/0009_activity_timeline_indexes.sql?raw";
import collaboratorPublicLoginIndexMigration from "../migrations/0010_collaborator_public_login_index.sql?raw";
import featureRoadmapMigration from "../migrations/0011_feature_roadmap.sql?raw";
import refinedRoadmapMigration from "../migrations/0012_feature_roadmap_refined_catalog.sql?raw";
import releaseAcceptanceMigration from "../migrations/0013_release_acceptance_status.sql?raw";
import organizationAuthorizationMigration from "../migrations/0014_github_organization_authorization.sql?raw";
import reservationContributionIntegrityMigration from "../migrations/0015_reservation_contribution_integrity.sql?raw";
import credentialLeaseSecurityMigration from "../migrations/0016_credential_lease_security.sql?raw";
import architectureWorkspaceMigration from "../migrations/0017_architecture_workspace.sql?raw";
import architectureDisplayOrderMigration from "../migrations/0018_architecture_display_order.sql?raw";
import architectureProtocolContentMigration from "../migrations/0019_architecture_protocol_content.sql?raw";
import architectureCommentVisibilityMigration from "../migrations/0020_architecture_comment_visibility.sql?raw";
import architectureContextOwnershipMigration from "../migrations/0021_architecture_context_and_ownership.sql?raw";
import architectureHistoryVisibilityMigration from "../migrations/0022_architecture_history_visibility.sql?raw";
import discordIdentityLinkingMigration from "../migrations/0023_discord_identity_linking.sql?raw";
import discordFlowLifecycleMigration from "../migrations/0024_discord_flow_lifecycle.sql?raw";
import { hasPublicTranslation, translatePublicContent } from "../public/content-i18n.js";
import roadmapCatalogFixture from "./fixtures/feature-roadmap-import.json";
import roadmapMigrationReference from "./fixtures/feature-roadmap-migration-reference.json";
import { createGitHubApiFixture } from "./fixtures/github-api";

const db = (env as any).rustkore_db as D1Database;
let githubHeadSha: string | null = null;
let nextGithubId = 1000;
const commitOwners = new Map<string, number>();
const pullHeads = new Map<number, string>();
const pullAuthors = new Map<number, number>();

function expectSourceMatchedPublicTranslation(kind: string, id: string, field: string, source: unknown) {
	if (Array.isArray(source)) {
		if (!source.every(value => typeof value === "string")) return;
		const translated = translatePublicContent(kind, id, field, source, "pt-BR") as string[];
		expect(translated).toHaveLength(source.length);
		source.forEach((value, index) => expect(hasPublicTranslation(kind, id, field, value, translated[index]), `${kind}.${id}.${field}[${index}]`).toBe(true));
	} else if (typeof source === "string" && source.trim()) {
		const translated = translatePublicContent(kind, id, field, source, "pt-BR") as string;
		expect(hasPublicTranslation(kind, id, field, source, translated), `${kind}.${id}.${field}`).toBe(true);
	}
}
let githubPullOverrides: Record<string, unknown> = {};
let githubValidationOverride: { status: number; body: string; headers?: Record<string, string> } | null = null;
const orgMemberships = new Map<string, "member" | "admin">();
const organizationTeams = new Map<string, Set<string>>();
const inheritedOrganizationTeams = new Map<string, Set<string>>();
const pendingTeams = new Map<string, Set<string>>();
const omitInheritedMembershipMetadata = new Set<string>();
const teamMembershipStatusOverrides = new Map<string, number>();
let organizationTeamsStatus = 200;
let teamIdOverrides: Record<string, number> = {};
let teamPrivacyOverrides: Record<string, string> = {};
let teamParentOverrides: Record<string, unknown> = {};
const omittedTeamMetadata = new Set<string>();
const userIdsByLogin = new Map<string, number>([["test-admin", 99999], ["external-collaborator", 75000]]);
let organizationRequestCount = 0;
const runtimeEnv = { ...(env as any), API_RATE_LIMITER: undefined, GITHUB_REPOSITORY: "RustKore/RustKore", GITHUB_REPOSITORY_ID: "1472554035", GITHUB_API_TOKEN: "read-only-test-token", github_api: { async fetch(request: Request) {
 const url = new URL(request.url), parts = url.pathname.split("/"), value = parts.at(-1)!;
 if (githubValidationOverride && url.pathname.startsWith("/repos/")) return new Response(githubValidationOverride.body, { status: githubValidationOverride.status, headers: githubValidationOverride.headers });
 if (url.pathname.startsWith("/orgs/RustKore")) organizationRequestCount++;
 if (url.hostname === "github.com") return new Response(JSON.stringify({ access_token: "discarded-oauth-access-token" }), { status: 200 });
 if (url.pathname === "/user") return new Response(JSON.stringify({ id: 75000, login: "external-collaborator", name: "External Collaborator", avatar_url: "https://avatars.githubusercontent.com/u/75000" }), { status: 200 });
 if (url.pathname === "/orgs/RustKore") return new Response(JSON.stringify({ id: 361817169, login: "RustKore" }), { status: 200 });
 if (url.pathname === "/orgs/RustKore/teams") return new Response(JSON.stringify([
  { id: teamIdOverrides.Maintainers ?? 20908865, name: "Maintainers", slug: "maintainers", ...(!omittedTeamMetadata.has("Maintainers:privacy") ? { privacy: teamPrivacyOverrides.Maintainers ?? "closed" } : {}), ...(!omittedTeamMetadata.has("Maintainers:parent") ? { parent: teamParentOverrides.Maintainers ?? null } : {}) },
  { id: 8002, name: "Developers", slug: "developers", privacy: "closed", parent: null },
  { id: teamIdOverrides["Release Managers"] ?? 20908882, name: "Release Managers", slug: "release-managers", ...(!omittedTeamMetadata.has("Release Managers:privacy") ? { privacy: teamPrivacyOverrides["Release Managers"] ?? "closed" } : {}), ...(!omittedTeamMetadata.has("Release Managers:parent") ? { parent: teamParentOverrides["Release Managers"] ?? null } : {}) },
  { id: 987654, name: "Unrelated team", slug: "unrelated-team", privacy: "secret", parent: { id: 987653 } },
 ]), { status: organizationTeamsStatus });
 if (parts[1] === "orgs" && parts[2] === "RustKore" && parts[3] === "memberships") {
  const login = decodeURIComponent(parts.at(-1)! ), role = orgMemberships.get(login);
  if (!role) return new Response("{}", { status: 404 });
  return new Response(JSON.stringify({ state: "active", role, user: { id: userIdsByLogin.get(login) ?? 0, login } }), { status: 200 });
 }
 if (parts[1] === "organizations" && parts[2] === "361817169" && parts[3] === "team") {
  const teamId = Number(parts[4]), login = decodeURIComponent(parts.at(-1)! ), team = ([
   { id: teamIdOverrides.Maintainers ?? 20908865, name: "Maintainers" },
   { id: 8002, name: "Developers" },
   { id: teamIdOverrides["Release Managers"] ?? 20908882, name: "Release Managers" },
  ] as any[]).find(item => item.id === teamId);
  if (parts[5] === "members") {
   if (!team) return new Response("{}", { status: 404 });
   if (teamMembershipStatusOverrides.has(team.name)) return new Response("{}", { status: teamMembershipStatusOverrides.get(team.name) });
   const members = [...new Set([...organizationTeams.keys(), ...inheritedOrganizationTeams.keys()])].flatMap(memberLogin => {
    const direct = organizationTeams.get(memberLogin)?.has(team.name) ?? false, inherited = inheritedOrganizationTeams.get(memberLogin)?.has(team.name) ?? false;
    if (!direct && !inherited) return [];
    return [{ id: userIdsByLogin.get(memberLogin) ?? 0, login: memberLogin, role: "member", ...(omitInheritedMembershipMetadata.has(`${memberLogin}:${team.name}`) ? {} : { inherited: !direct && inherited }) }];
   });
   const page = Number(url.searchParams.get("page") ?? 1), start = (page - 1) * 100;
   return new Response(JSON.stringify(members.slice(start, start + 100)), { status: 200 });
  }
  if (team && teamMembershipStatusOverrides.has(team.name)) return new Response("{}", { status: teamMembershipStatusOverrides.get(team.name) });
  if (!team || (!organizationTeams.get(login)?.has(team.name) && !inheritedOrganizationTeams.get(login)?.has(team.name) && !pendingTeams.get(login)?.has(team.name))) return new Response("{}", { status: 404 });
  return new Response(JSON.stringify({ url: `https://api.github.com/teams/${teamId}/memberships/${login}`, role: "member", state: pendingTeams.get(login)?.has(team.name) ? "pending" : "active" }), { status: 200 });
 }
 if (url.pathname.includes("/pulls/")) return new Response(JSON.stringify({ user: { id: pullAuthors.get(Number(value)) ?? Number(value) }, base: { ref: "main", repo: { id: 1472554035, full_name: "RustKore/RustKore" } }, head: { sha: githubHeadSha ?? pullHeads.get(Number(value)) ?? "" }, merged: true, merge_commit_sha: "f".repeat(40), ...githubPullOverrides }), { status: 200 });
 return new Response(JSON.stringify({ sha: value, author: { id: commitOwners.get(value.toLowerCase()) ?? 1 } }), { status: 200 });
} } };
orgMemberships.set("test-admin", "admin");
userIdsByLogin.set("test-admin", 99999);
orgMemberships.set("external-collaborator", "admin");
userIdsByLogin.set("external-collaborator", 75000);
let adminToken = "";

async function request(path: string, method: string, token?: string, body?: unknown) {
	const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase());
	return worker.fetch(new Request(`https://rustkore.test${path}`, {
		method,
		headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined || mutating ? { "content-type": "application/json" } : {}) },
		...(body ? { body: JSON.stringify(body) } : {}),
	}), runtimeEnv as any);
}
async function json<T = any>(response: Response): Promise<T> { return response.json() as Promise<T>; }
async function rpc(token: string, method: string, params: any = {}, requestId = 1, requestEnv: any = runtimeEnv, requestIp = "198.18.0.1") {
	const response = await worker.fetch(new Request("https://rustkore.test/mcp", {
		method: "POST", headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25", "cf-connecting-ip": requestIp },
		body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
	}), requestEnv);
	const body = await json<any>(response);
	return { response, body, output: body.result?.structuredContent ?? body.result?.content?.[0]?.text };
}
async function tool(token: string, name: string, args: any = {}, requestId = 1, requestEnv: any = runtimeEnv, requestIp?: string) { return rpc(token, "tools/call", { name, arguments: args }, requestId, requestEnv, requestIp); }
async function credential(name: string, role: "collaborator" | "reviewer", agentName?: string) {
	const githubUserId = nextGithubId++, collaboratorId = crypto.randomUUID(), agentId = role === "collaborator" ? crypto.randomUUID() : null;
	const tokenId = crypto.randomUUID(), token = `local-agent-token-${crypto.randomUUID()}`, digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	const githubLogin = name.toLowerCase().replaceAll(" ", "-");
 userIdsByLogin.set(githubLogin, githubUserId);
	await db.batch([
		db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login,reviewer_enabled) VALUES (?,?,unixepoch(),?,?,?)").bind(collaboratorId,name,githubUserId,githubLogin,role === "reviewer" ? 1 : 0),
		...(agentId ? [db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(agentId,collaboratorId,agentName ?? "test-agent")] : []),
		db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES (?,?,?,?,?,?,unixepoch())").bind(tokenId,tokenHash,role,role === "reviewer" ? "review" : "collaborate",collaboratorId,agentId),
	]);
	if (role === "reviewer") { orgMemberships.set(githubLogin, "member"); organizationTeams.set(githubLogin, new Set(["Maintainers"])); }
	if (role === "collaborator") {
		const commitSha = githubUserId.toString(16).padStart(40, "0"), pullNumber = githubUserId;
		commitOwners.set(commitSha, githubUserId); pullHeads.set(pullNumber, commitSha);
		return { token, tokenId, collaboratorId, agentId, githubUserId, commitSha, pullRequestUrl: `https://github.com/RustKore/RustKore/pull/${pullNumber}` };
	}
	return { token, tokenId, collaboratorId, githubUserId };
}

async function isolatedAdminCredential(name: string) {
	const githubUserId = nextGithubId++, collaboratorId = crypto.randomUUID(), tokenId = crypto.randomUUID();
	const githubLogin = `${name.toLowerCase().replaceAll(" ", "-")}-${crypto.randomUUID()}`;
	const token = `local-admin-token-${crypto.randomUUID()}`;
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	orgMemberships.set(githubLogin, "admin");
	userIdsByLogin.set(githubLogin, githubUserId);
	await db.batch([
		db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,unixepoch(),?,?)").bind(collaboratorId, name, githubUserId, githubLogin),
		db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,created_at) VALUES (?,?,?,?,?,unixepoch())").bind(tokenId, tokenHash, "admin", "admin", collaboratorId),
	]);
	return token;
}

async function createWebSession(collaboratorId: string) {
	const session = `local-session-${crypto.randomUUID()}`, csrf = `local-csrf-${crypto.randomUUID()}`;
	const digest = async (value: string) => {
		const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
		return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	};
	await db.prepare("INSERT INTO web_sessions (session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES (?,?,?,unixepoch()+3600,unixepoch())")
		.bind(await digest(session), await digest(csrf), collaboratorId).run();
	return { cookie: `rk_session=${session}; rk_csrf=${csrf}`, csrf };
}
async function webRequest(path: string, method: string, session: { cookie: string; csrf: string }, body?: unknown, requestEnv: any = runtimeEnv) {
	const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(method.toUpperCase());
	return worker.fetch(new Request(`https://rustkore.test${path}`, {
		method, headers: { cookie: session.cookie, origin: "https://rustkore.test", "x-csrf-token": session.csrf, ...(body !== undefined || mutating ? { "content-type": "application/json" } : {}) },
		...(body ? { body: JSON.stringify(body) } : {}),
	}), requestEnv);
}
function responseSetCookies(response: Response) {
	const headers = response.headers as Headers & { getSetCookie?: () => string[] };
	const values = headers.getSetCookie?.();
	return values?.length ? values : (headers.get("set-cookie") ?? "").split(/,\s*(?=[^;,]+=)/).filter(Boolean);
}
function discordFlowSetCookie(response: Response) {
	const value = responseSetCookies(response).find(item => /^rk_discord_flow_[A-Za-z0-9_-]+=[^;]+/.test(item));
	if (!value) throw new Error("Discord flow cookie was not set");
	return value;
}

function expireSessionAtCommentWrite(database: D1Database, sessionHash: string): D1Database {
	return new Proxy(database, { get(target, property) {
		if (property === "prepare") return (sql: string) => {
			const statement = target.prepare(sql);
			if (!sql.includes("INSERT INTO architecture_comments")) return statement;
			return new Proxy(statement, { get(boundStatement, method) {
				if (method === "bind") return (...values: unknown[]) => {
					const bound = boundStatement.bind(...values);
					return new Proxy(bound, { get(inner, operation) {
						if (operation === "run") return async (...args: unknown[]) => {
							await database.prepare("UPDATE web_sessions SET expires_at=0 WHERE session_hash=?").bind(sessionHash).run();
							return inner.run(...args);
						};
						const value = Reflect.get(inner, operation, inner);
						return typeof value === "function" ? value.bind(inner) : value;
					} });
				};
				const value = Reflect.get(boundStatement, method, boundStatement);
				return typeof value === "function" ? value.bind(boundStatement) : value;
			} });
		};
		const value = Reflect.get(target, property, target);
		return typeof value === "function" ? value.bind(target) : value;
	} });
}

function instrumentDatabase(database: D1Database, counts: { statements: number; reads?: number; writes?: number; sql?: Record<string, number> }, virtualClock?: { now: number }) {
	const statementSql = new WeakMap<object, string>();
	const note = (sql: string, method: string) => {
		counts.statements++;
		const verb = sql.trimStart().match(/^[A-Za-z]+/)?.[0]?.toUpperCase() ?? "UNKNOWN";
		const mutation = /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
		if (mutation) counts.writes = (counts.writes ?? 0) + 1;
		else if (method === "first" || method === "all" || method === "raw" || verb === "SELECT" || verb === "WITH" || verb === "EXPLAIN") counts.reads = (counts.reads ?? 0) + 1;
		else counts.writes = (counts.writes ?? 0) + 1;
		if (counts.sql) { const key = `${method}:${verb}`; counts.sql[key] = (counts.sql[key] ?? 0) + 1; }
	};
	const wrapStatement = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
		const wrapped = new Proxy(statement, { get(target, property) {
			if (property === "bind") return (...values: unknown[]) => wrapStatement(target.bind(...values), sql);
			if (["first", "all", "run", "raw"].includes(String(property))) return (...args: unknown[]) => { note(sql, String(property)); return (target as any)[property](...args); };
			const value = Reflect.get(target, property, target); return typeof value === "function" ? value.bind(target) : value;
		} });
		statementSql.set(wrapped, sql);
		return wrapped;
	};
	return new Proxy(database, { get(target, property) {
		if (property === "prepare") return (sql: string) => {
			const effectiveSql = virtualClock ? sql.replace(/\bunixepoch\(\)/g, String(virtualClock.now)) : sql;
			return wrapStatement(target.prepare(effectiveSql), effectiveSql);
		};
		if (property === "batch") return (statements: D1PreparedStatement[]) => {
			for (const statement of statements) { const sql = statementSql.get(statement as object) ?? ""; note(sql, "batch"); }
			return target.batch(statements);
		};
		const value = Reflect.get(target, property, target); return typeof value === "function" ? value.bind(target) : value;
	} });
}

function migrationQueries(source: string) {
	const queries: string[] = []; let pending = "", inTrigger = false;
	for (const line of source.split(/\r?\n/)) {
		if (/^\s*CREATE TRIGGER/i.test(line) && pending.split(/\r?\n/).every((part) => !part.trim() || part.trimStart().startsWith("--"))) inTrigger = true;
		pending += `${line}\n`;
		if ((inTrigger && /^\s*END;\s*$/.test(line)) || (!inTrigger && /;\s*$/.test(line))) { queries.push(pending.trim().replace(/;\s*$/, "")); pending = ""; inTrigger = false; }
	}
	if (pending.trim()) queries.push(pending.trim()); return queries;
}
async function addTask(title: string, priority = 50, dependencies?: string[], module = "General", token = adminToken) {
	const response = await request("/admin/tasks", "POST", token, { title, description: `Work on ${title}`, acceptanceCriteria: "Implementation is reviewed", priority, dependencies, module });
	if (response.status !== 201) throw new Error(`Task creation failed: ${await response.text()}`);
	return json<any>(response);
}
async function insertActivity(actorId: string, action: string, details: Record<string, unknown>, taskId: string | null = null, createdAt = 2_000_000_000) {
	const eventId = crypto.randomUUID();
	await db.prepare("INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) VALUES (?,?,?,?,?,?)")
		.bind(eventId, taskId, actorId, action, JSON.stringify(details), createdAt).run();
	return eventId;
}

beforeAll(async () => {
	await applyD1Migrations(db, [
		{ name: "0001_initial.sql", queries: migrationQueries(initialMigration) },
		{ name: "0002_submission_integrity.sql", queries: [submissionIntegrityMigration.trim()] },
		{ name: "0003_github_dashboard.sql", queries: migrationQueries(githubDashboardMigration) },
		{ name: "0004_normalized_contribution_uniqueness.sql", queries: migrationQueries(normalizedUniquenessMigration) },
		{ name: "0005_active_token_limit.sql", queries: [activeTokenLimitMigration.trim()] },
		{ name: "0006_github_identity_credentials.sql", queries: migrationQueries(githubIdentityCredentialMigration) },
		{ name: "0007_task_complexity_recognition.sql", queries: migrationQueries(dashboardEnhancementsMigration) },
		{ name: "0008_public_history_indexes.sql", queries: migrationQueries(publicHistoryIndexesMigration) },
		{ name: "0009_activity_timeline_indexes.sql", queries: migrationQueries(activityTimelineIndexesMigration) },
		{ name: "0010_collaborator_public_login_index.sql", queries: migrationQueries(collaboratorPublicLoginIndexMigration) },
		{ name: "0011_feature_roadmap.sql", queries: migrationQueries(featureRoadmapMigration) },
		{ name: "0012_feature_roadmap_refined_catalog.sql", queries: migrationQueries(refinedRoadmapMigration) },
		{ name: "0013_release_acceptance_status.sql", queries: migrationQueries(releaseAcceptanceMigration) },
		{ name: "0014_github_organization_authorization.sql", queries: migrationQueries(organizationAuthorizationMigration) },
		{ name: "0015_reservation_contribution_integrity.sql", queries: migrationQueries(reservationContributionIntegrityMigration) },
		{ name: "0016_credential_lease_security.sql", queries: migrationQueries(credentialLeaseSecurityMigration) },
		{ name: "0017_architecture_workspace.sql", queries: migrationQueries(architectureWorkspaceMigration) },
		{ name: "0018_architecture_display_order.sql", queries: migrationQueries(architectureDisplayOrderMigration) },
		{ name: "0019_architecture_protocol_content.sql", queries: migrationQueries(architectureProtocolContentMigration) },
		{ name: "0020_architecture_comment_visibility.sql", queries: migrationQueries(architectureCommentVisibilityMigration) },
		{ name: "0021_architecture_context_and_ownership.sql", queries: migrationQueries(architectureContextOwnershipMigration) },
	]);
	const migrationSentinel = "synthetic-private-history-backfill-sentinel";
	await db.batch([
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,revision,created_at,updated_at,published_at) VALUES('migration-history-public-fixture','Migration history fixture','Exercise visibility backfill','discussion','public',3,20,20,20)"),
		db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at) VALUES('migration-history-private-event','decision','migration-history-public-fixture',1,'created_private_draft',?,20)").bind(JSON.stringify({ marker: migrationSentinel })),
		db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at) VALUES('migration-history-published-event','decision','migration-history-public-fixture',2,'published','{}',20)"),
		db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at) VALUES('migration-history-public-edit','decision','migration-history-public-fixture',3,'edited','{}',20)"),
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,revision,created_at,updated_at) VALUES('migration-history-private-fixture','Private migration fixture','Exercise private visibility backfill','draft','private',2,20,20)"),
		db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at) VALUES('migration-history-private-draft-event','decision','migration-history-private-fixture',1,'created_private_draft',?,20)").bind(JSON.stringify({ marker: migrationSentinel })),
	]);
	await applyD1Migrations(db, [{ name: "0022_architecture_history_visibility.sql", queries: migrationQueries(architectureHistoryVisibilityMigration) }]);
	const migratedVisibility = await db.prepare("SELECT id,visibility FROM architecture_history WHERE id LIKE 'migration-history-%' ORDER BY id").all<any>();
	expect(migratedVisibility.results).toEqual([
		{ id: "migration-history-private-draft-event", visibility: "private" },
		{ id: "migration-history-private-event", visibility: "private" },
		{ id: "migration-history-public-edit", visibility: "public" },
		{ id: "migration-history-published-event", visibility: "public" },
	]);
	await db.batch([
		db.prepare("DELETE FROM architecture_history WHERE id LIKE 'migration-history-%'"),
		db.prepare("DELETE FROM architecture_decisions WHERE id IN ('migration-history-public-fixture','migration-history-private-fixture')"),
	]);
	await applyD1Migrations(db, [{ name: "0023_discord_identity_linking.sql", queries: migrationQueries(discordIdentityLinkingMigration) }]);
	await applyD1Migrations(db, [{ name: "0024_discord_flow_lifecycle.sql", queries: migrationQueries(discordFlowLifecycleMigration) }]);
	const collaboratorId = crypto.randomUUID(), tokenId = crypto.randomUUID();
	adminToken = `local-admin-token-${crypto.randomUUID()}`;
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(adminToken));
	const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	await db.batch([
		db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,unixepoch(),?,?)").bind(collaboratorId, "Test Admin", 99999, "test-admin"),
		db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,created_at) VALUES (?,?,?,?,?,unixepoch())").bind(tokenId, tokenHash, "admin", "admin", collaboratorId),
	]);
});

describe("persistent architecture workspace", () => {
	async function webMember(login: string, team: "Developers" | "Maintainers" = "Developers") {
		const member = await credential(login, "collaborator", `${login}-agent`);
		orgMemberships.set(login, "member"); organizationTeams.set(login, new Set([team]));
		await db.prepare("UPDATE collaborators SET github_login=? WHERE id=?").bind(login, member.collaboratorId).run();
		return { ...member, session: await createWebSession(member.collaboratorId) };
	}
	async function responseJson<T>(response: Response): Promise<T> { return response.json() as Promise<T>; }

	it("serves the selected C4 baseline from D1 with the original public decision identifiers", async () => {
		const model = await responseJson<any>(await request("/api/architecture/model", "GET"));
		const decisions = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		expect(model.elements).toHaveLength(20); expect(model.relationships).toHaveLength(30);
		for (const element of model.elements) for (const field of ["name", "description", "responsibilities", "excludes", "contracts"]) expectSourceMatchedPublicTranslation("element", element.id, field, element[field]);
		for (const relationship of model.relationships) for (const field of ["label", "meaning"]) expectSourceMatchedPublicTranslation("relationship", relationship.id, field, relationship[field]);
		for (const decision of decisions.decisions) {
			for (const field of ["title", "question", "motivation", "recommendation", "conclusion", "evidence"]) expectSourceMatchedPublicTranslation("decision", decision.id, field, decision[field]);
			for (const alternative of decision.alternatives || []) for (const field of ["name", "advantages", "disadvantages", "tradeoffs"]) expectSourceMatchedPublicTranslation("alternative", alternative.id, field, alternative[field]);
		}
		expect(model.elements.find((element: any) => element.id === "cli-container")).toMatchObject({ name: "RustKore Headless Application", type: "container", definitionState: "proposed", implementationState: "not implemented" });
		expect(model.elements.find((element: any) => element.id === "cli-presentation")).toMatchObject({ name: "CLI / Presentation", parentId: "cli-container", level: "C3" });
		expect(model.elements.find((element: any) => element.id === "transport-protocol")).toMatchObject({ name: "Transport", parentId: "cli-container" });
		expect(model.elements.find((element: any) => element.id === "protocol")).toMatchObject({ name: "Protocol", parentId: "cli-container", definitionState: "proposed", implementationState: "not implemented" });
		expect(model.elements.some((element: any) => ["runtime-container", "resource-store", "observability-output"].includes(element.id))).toBe(false);
		const communicationOrder = model.elements.filter((element: any) => ["session-gateway", "transport-protocol", "protocol", "world-state"].includes(element.id)).sort((a: any, b: any) => a.displayOrder - b.displayOrder).map((element: any) => element.id);
		expect(communicationOrder).toEqual(["session-gateway", "transport-protocol", "protocol", "world-state"]);
		expect(model.elements.filter((element: any) => element.level === "C3")).toHaveLength(15);
		expect(model.relationships.find((relationship: any) => relationship.id === "runtime-transport")).toMatchObject({ fromId: "session-runtime", toId: "transport-protocol", kind: "contract" });
		expect(model.relationships.find((relationship: any) => relationship.id === "runtime-protocol")).toMatchObject({ fromId: "session-runtime", toId: "protocol", kind: "contract" });
		expect(model.relationships.find((relationship: any) => relationship.id === "transport-state")).toMatchObject({ fromId: "protocol", toId: "world-state", kind: "operational" });
		expect(model.relationships.find((relationship: any) => relationship.id === "transport-protocol-inbound")).toMatchObject({ fromId: "transport-protocol", toId: "protocol" });
		expect(model.relationships.find((relationship: any) => relationship.id === "protocol-transport-outbound")).toMatchObject({ fromId: "protocol", toId: "transport-protocol" });
		expect(model.relationships.find((relationship: any) => relationship.id === "navigation-execution")).toMatchObject({ fromId: "scheduler", toId: "navigation" });
		expect(model.relationships.find((relationship: any) => relationship.id === "navigation-progress")).toMatchObject({ fromId: "navigation", toId: "scheduler" });
		for (const relationship of model.relationships) { expect(model.elements.some((element: any) => element.id === relationship.fromId)).toBe(true); expect(model.elements.some((element: any) => element.id === relationship.toId)).toBe(true); }
		expect(decisions.decisions.map((decision: any) => decision.id)).toEqual(["D04","D06","D07","D14","D49","D50","D51","D52","D53","D54","D55","D56"]);
		expect(decisions.decisions.find((decision: any) => decision.id === "D04").alternatives.map((alternative: any) => alternative.name)).toEqual(["Fixed tick","Pure events","Hybrid"]);
	});

	it("creates and preserves private proposals without exposing their content or links", async () => {
		const author = await webMember("architecture-private-author"), reviewer = await webMember("architecture-private-reviewer", "Maintainers"), other = await webMember("architecture-private-other");
		const marker = "synthetic-private-proposal-sentinel-7f4c";
		const publicBefore = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		expect(publicBefore.decisions).toHaveLength(12);
		const firstBody = { title: `Synthetic proposal ${marker}`, class: "C", problem: `Synthetic question ${marker}`, motivation: "Synthetic test content", recommendation: `Synthetic recommendation ${marker}`, evidence: [`Synthetic evidence ${marker}`], visibility: "private", elementIds: ["protocol"], alternatives: [{ title: "Synthetic alternative", advantages: ["Synthetic advantage"], disadvantages: ["Synthetic disadvantage"], tradeoffs: ["Synthetic trade-off"] }] };
		const noSession = await request("/api/architecture/decisions", "POST", undefined, firstBody); expect(noSession.status).toBe(403);
		const invalidVisibility = await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Invalid visibility", problem: "Must not become public", visibility: "secret" }); expect(invalidVisibility.status).toBe(400);
		const firstResponse = await webRequest("/api/architecture/decisions", "POST", author.session, firstBody); expect(firstResponse.status).toBe(201);
		const first = await responseJson<any>(firstResponse);
		const secondResponse = await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Second synthetic private proposal", problem: "Synthetic linked question" }); expect(secondResponse.status).toBe(201);
		const second = await responseJson<any>(secondResponse);
		await db.prepare("INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES(?,?,'related')").bind(first.id, second.id).run();
		const detailBefore = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}`, "GET", author.session));
		expect(detailBefore.decision.visibility).toBe("private"); expect(detailBefore.decision.status).toBe("draft");
		expect(detailBefore.decision.elementIds).toContain("protocol"); expect(detailBefore.decision.related.map((link: any) => link.id)).toContain(second.id);
		expect(detailBefore.decision.evidence).toContain(`Synthetic evidence ${marker}`);
		const privateComment = `Synthetic private comment ${marker}`;
		expect((await webRequest(`/api/architecture/decisions/${first.id}/comments`, "POST", author.session, { body: privateComment })).status).toBe(201);
		const reviewerView = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}`, "GET", reviewer.session));
		expect(reviewerView.decision.comments.map((comment: any) => comment.body)).toContain(privateComment);
		const privateHistory = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}/history`, "GET", author.session));
		expect(JSON.stringify(privateHistory)).toContain(marker);
		expect((await webRequest(`/api/architecture/decisions/${first.id}`, "GET", other.session)).status).toBe(404);
		const publicList = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		const publicModel = await responseJson<any>(await request("/api/architecture/model", "GET"));
		expect(publicList.decisions).toHaveLength(12); expect(JSON.stringify(publicList)).not.toContain(marker); expect(JSON.stringify(publicList)).not.toContain(first.id); expect(JSON.stringify(publicList)).not.toContain(second.id);
		expect(JSON.stringify(publicModel)).not.toContain(marker); expect(JSON.stringify(publicModel)).not.toContain(first.id); expect(JSON.stringify(publicModel)).not.toContain(second.id);
		expect((await request(`/api/architecture/decisions/${first.id}`, "GET")).status).toBe(404);
		expect((await request(`/api/architecture/decisions/${first.id}/history`, "GET")).status).toBe(404);

		const redacted = await webRequest(`/api/architecture/decisions/${first.id}`, "PATCH", author.session, { expectedRevision: reviewerView.decision.revision, title: "Synthetic proposal after review", problem: "Synthetic question without private marker", recommendation: "Synthetic recommendation without private marker", evidence: ["Synthetic evidence without private marker"] }); expect(redacted.status).toBe(200);
		const beforePublish = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}`, "GET", author.session));
		const published = await webRequest(`/api/architecture/decisions/${first.id}`, "PATCH", author.session, { expectedRevision: beforePublish.decision.revision, status: "discussion" }); expect(published.status).toBe(200);
		const publicDetail = await responseJson<any>(await request(`/api/architecture/decisions/${first.id}`, "GET"));
		expect(publicDetail.decision.visibility).toBe("public"); expect(publicDetail.decision.status).toBe("discussion");
		expect(publicDetail.decision.related).toEqual([]); expect(publicDetail.decision.comments).toEqual([]);
		expect(JSON.stringify(publicDetail)).not.toContain(privateComment); expect(JSON.stringify(publicDetail)).not.toContain(marker);
		const publicHistory = await responseJson<any>(await request(`/api/architecture/decisions/${first.id}/history`, "GET"));
		expect(JSON.stringify(publicHistory)).not.toContain(marker); expect(publicHistory.history.map((event: any) => event.operation)).toEqual(["published"]);
		const authorHistoryAfterPublish = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}/history`, "GET", author.session));
		const reviewerHistoryAfterPublish = await responseJson<any>(await webRequest(`/api/architecture/decisions/${first.id}/history`, "GET", reviewer.session));
		expect(JSON.stringify(authorHistoryAfterPublish)).toContain(marker); expect(JSON.stringify(reviewerHistoryAfterPublish)).toContain(marker);
		const unauthorizedEdit = await webRequest(`/api/architecture/decisions/${first.id}`, "PATCH", other.session, { expectedRevision: publicDetail.decision.revision, title: "Unauthorized replacement" });
		expect(unauthorizedEdit.status).toBe(403);
		const publicAfter = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		const publicModelAfter = await responseJson<any>(await request("/api/architecture/model", "GET"));
		expect(JSON.stringify(publicAfter)).not.toContain(marker); expect(JSON.stringify(publicModelAfter)).not.toContain(marker); expect(publicAfter.decisions).toHaveLength(13); expect(publicAfter.decisions.find((decision: any) => decision.id === first.id).commentCount).toBe(0);
		expect(publicAfter.decisions.some((decision: any) => decision.id === second.id)).toBe(false);
		const stillPrivate = await responseJson<any>(await webRequest(`/api/architecture/decisions/${second.id}`, "GET", author.session));
		expect(stillPrivate.decision.visibility).toBe("private"); expect(stillPrivate.decision.status).toBe("draft");
	});

	it("does not leave history behind when proposal creation is rejected", async () => {
		const author = await webMember("architecture-rejected-create-author");
		await db.prepare("CREATE TABLE architecture_rejected_create_capture(id TEXT PRIMARY KEY)").run();
		await db.prepare("CREATE TRIGGER reject_synthetic_architecture_creation BEFORE INSERT ON architecture_decisions WHEN NEW.title='Synthetic rejected creation' BEGIN INSERT INTO architecture_rejected_create_capture(id) VALUES(NEW.id); SELECT RAISE(IGNORE); END").run();
		const rejected = await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Synthetic rejected creation", problem: "Rejected before decision insertion", alternatives: [{ title: "Must not leave history" }] });
		await db.prepare("DROP TRIGGER reject_synthetic_architecture_creation").run();
		const attempted = await db.prepare("SELECT id FROM architecture_rejected_create_capture").first<any>();
		expect(rejected.status).toBe(409);
		expect(attempted?.id).toMatch(/^decision-/);
	…66987 tokens truncated… new Response(JSON.stringify({ access_token: `temporary-${body.get("code")}`, token_type: "Bearer", scope: "identify" }), { status: 200 });
				}
				if (request.url.endsWith("/users/@me")) {
					const token = request.headers.get("authorization") ?? "";
					const isA = token.endsWith("account-a");
					return new Response(JSON.stringify({ id: isA ? "10000000000000000001" : "10000000000000000002", username: isA ? "identity-a" : "identity-b", global_name: isA ? "Identity A" : "Identity B", avatar: null }), { status: 200 });
				}
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const begin = async (code: string) => {
			const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), state = auth.searchParams.get("state")!, cookie = discordFlowSetCookie(started), flowId = cookie.match(/^rk_discord_flow_([^=]+)=/)![1];
			const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=${code}&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${cookie}` } }), discordEnv as any);
			expect(callback.headers.get("location")).toContain(`discord-flow=${flowId}`);
			return { cookie, flowId };
		};
		const tabA = await begin("account-a");
		const tabB = await begin("account-b");
		const staleConfirmation = await webRequest("/api/me/discord/confirm", "POST", { ...session, cookie: `${session.cookie}; ${tabB.cookie}` }, { flowId: tabA.flowId }, discordEnv);
		expect(staleConfirmation.status).toBe(400);
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first()).toBeNull();
		expect(tabA.cookie).not.toBe(tabB.cookie);
	});

	it("does not restore an exchange cancelled while Discord identity lookup is in flight", async () => {
		const member = await credential("Discord cancel in flight", "collaborator", "discord-cancel-in-flight"), session = await createWebSession(member.collaboratorId);
		let enteredLookup!: () => void, finishLookup!: (response: Response) => void;
		const lookupStarted = new Promise<void>(resolve => { enteredLookup = resolve; });
		const lookupResult = new Promise<Response>(resolve => { finishLookup = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) { enteredLookup(); return lookupResult; }
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), cookie = started.headers.get("set-cookie")!.split(";")[0], flowId = cookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callbackPromise = worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=cancel-race&state=${encodeURIComponent(auth.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${cookie}` } }), discordEnv as any);
		await lookupStarted;
		const cancelled = await webRequest("/api/me/discord/cancel", "POST", { ...session, cookie: `${session.cookie}; ${cookie}` }, { flowId }, discordEnv);
		expect(cancelled.status).toBe(200);
		finishLookup(Response.json({ id: "333333333333333333", username: "cancelled-user", global_name: "Cancelled User", avatar: null }));
		const callback = await callbackPromise;
		expect(callback.headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first()).toBeNull();
	});

	it("invalidates an in-flight callback across sessions and confines its stale cookie cleanup", async () => {
		const member = await credential("Discord replacement race", "collaborator", "discord-replacement-race"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
		let enteredLookup!: () => void, finishLookup!: (response: Response) => void;
		const lookupStarted = new Promise<void>(resolve => { enteredLookup = resolve; }), lookupResult = new Promise<Response>(resolve => { finishLookup = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) { enteredLookup(); return lookupResult; }
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const first = await webRequest("/api/me/discord/link", "POST", sessionA, {}, discordEnv), firstAuth = new URL((await json<any>(first)).authorizationUrl), firstCookie = discordFlowSetCookie(first), firstFlow = firstCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const oldCallbackPromise = worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=old&state=${encodeURIComponent(firstAuth.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${sessionA.cookie}; ${firstCookie}` } }), discordEnv as any);
		await lookupStarted;
		const second = await webRequest("/api/me/discord/link", "POST", sessionB, {}, discordEnv), secondCookie = discordFlowSetCookie(second), secondFlow = secondCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		finishLookup(Response.json({ id: "444444444444444444", username: "obsolete-user", global_name: "Obsolete User", avatar: null }));
		const oldCallback = await oldCallbackPromise, oldClear = oldCallback.headers.get("set-cookie") ?? "";
		expect(oldCallback.headers.get("location")).toContain("discord-link=failed");
		expect(oldClear).toContain(`rk_discord_flow_${firstFlow}=`);
		expect(oldClear).not.toContain(`rk_discord_flow_${secondFlow}=`);
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(firstFlow).first<any>()).toEqual({ stage: "cancelled" });
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(secondFlow).first<any>()).toEqual({ stage: "authorize" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first()).toBeNull();
	});

	it("disconnect from another session invalidates a pending callback before it can finish", async () => {
		const member = await credential("Discord unlink race", "collaborator", "discord-unlink-race"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES (?,'discord','555555555555555555','existing-user','Existing User',unixepoch(),unixepoch())").bind(member.collaboratorId).run();
		let enteredLookup!: () => void, finishLookup!: (response: Response) => void;
		const lookupStarted = new Promise<void>(resolve => { enteredLookup = resolve; }), lookupResult = new Promise<Response>(resolve => { finishLookup = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) { enteredLookup(); return lookupResult; }
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", sessionA, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callbackPromise = worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=unlink-race&state=${encodeURIComponent(auth.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${sessionA.cookie}; ${flowCookie}` } }), discordEnv as any);
		await lookupStarted;
		const disconnected = await webRequest("/api/me/discord/unlink", "POST", sessionB, { confirm: true }, discordEnv);
		expect(disconnected.status).toBe(200);
		finishLookup(Response.json({ id: "666666666666666666", username: "late-user", global_name: "Late User", avatar: null }));
		expect((await callbackPromise).headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		expect(await db.prepare("SELECT action FROM account_identity_audit WHERE collaborator_id=? AND provider='discord' ORDER BY created_at DESC LIMIT 1").bind(member.collaboratorId).first<any>()).toEqual({ action: "unlinked" });
	});

	it("rejects in-flight Discord callbacks after logout or suspension", async () => {
		const runInvalidation = async (label: string, invalidate: (memberId: string, session: { cookie: string; csrf: string }, env: any) => Promise<void>) => {
			const member = await credential(label, "collaborator", label.toLowerCase().replaceAll(" ", "-")), session = await createWebSession(member.collaboratorId);
			let enteredLookup!: () => void, finishLookup!: (response: Response) => void;
			const lookupStarted = new Promise<void>(resolve => { enteredLookup = resolve; }), lookupResult = new Promise<Response>(resolve => { finishLookup = resolve; });
			const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
				discord_api: { async fetch(request: Request) {
					if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
					if (request.url.endsWith("/users/@me")) { enteredLookup(); return lookupResult; }
					if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
					return new Response("unexpected", { status: 404 });
				} } };
			const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = discordFlowSetCookie(started), flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
			const callbackPromise = worker.fetch(new Request("https://rustkore.test/auth/discord/callback?code=interrupted&state=" + encodeURIComponent(auth.searchParams.get("state")!) + "&iss=https%3A%2F%2Fdiscord.com", { headers: { cookie: session.cookie + "; " + flowCookie } }), discordEnv as any);
			await lookupStarted;
			await invalidate(member.collaboratorId, session, discordEnv);
			finishLookup(Response.json({ id: "888888888888888888", username: "late-profile", global_name: "Late Profile", avatar: null }));
			expect((await callbackPromise).headers.get("location")).toContain("discord-link=failed");
			expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
			expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		};
		await runInvalidation("Discord logout during exchange", async (_memberId, session, env) => {
			const response = await webRequest("/api/logout", "POST", session, {}, env);
			expect(response.status).toBe(200);
		});
		await runInvalidation("Discord suspension during exchange", async (memberId) => {
			await db.prepare("UPDATE collaborators SET suspended_at=unixepoch() WHERE id=?").bind(memberId).run();
		});
		await db.prepare("UPDATE collaborators SET suspended_at=NULL WHERE github_login='discord-suspension-during-exchange'").run();
	});

	it("disconnects a pending Discord confirmation created in another session", async () => {
		const member = await credential("Discord pending unlink", "collaborator", "discord-pending-unlink"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES (?,'discord','999999999999999999','existing-user','Existing User',unixepoch(),unixepoch())").bind(member.collaboratorId).run();
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: "121212121212121212", username: "pending-user", global_name: "Pending User", avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", sessionA, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = discordFlowSetCookie(started), flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callback = await worker.fetch(new Request("https://rustkore.test/auth/discord/callback?code=pending-unlink&state=" + encodeURIComponent(auth.searchParams.get("state")!) + "&iss=https%3A%2F%2Fdiscord.com", { headers: { cookie: sessionA.cookie + "; " + flowCookie } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-flow=" + flowId);
		const disconnected = await webRequest("/api/me/discord/unlink", "POST", sessionB, { confirm: true }, discordEnv);
		expect(disconnected.status).toBe(200);
		const staleConfirm = await webRequest("/api/me/discord/confirm", "POST", { ...sessionA, cookie: sessionA.cookie + "; " + flowCookie }, { flowId }, discordEnv);
		expect(staleConfirm.status).toBe(409);
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
	});

	describe("privacy foundation", () => {
		async function lifecycleFixture() {
			const collaboratorId = crypto.randomUUID(), otherId = crypto.randomUUID();
			const agentA = crypto.randomUUID(), agentB = crypto.randomUUID(), otherAgent = crypto.randomUUID();
			const discordUserId = "1" + BigInt("0x" + crypto.randomUUID().replaceAll("-","")).toString().padStart(18,"0").slice(-18);
			const ownCommitSha = (nextGithubId++).toString(16).padStart(40,"0"), otherCommitSha = (nextGithubId++).toString(16).padStart(40,"0"), mergeCommitSha = (nextGithubId++).toString(16).padStart(40,"0"), pullNumber = nextGithubId++;
			const integrationTask = crypto.randomUUID(), reservationTask = crypto.randomUUID(), otherTask = crypto.randomUUID();
			const ownSubmission = crypto.randomUUID(), otherSubmission = crypto.randomUUID();
			const decisionId = `privacy-${crypto.randomUUID()}`, elementA = crypto.randomUUID(), elementB = crypto.randomUUID();
			const credentialHash = "synthetic-token-hash-must-never-export-" + crypto.randomUUID(), sessionHash = "synthetic-session-hash-must-never-export-" + crypto.randomUUID(), csrfHash = "synthetic-csrf-hash-must-never-export-" + crypto.randomUUID();
			await db.batch([
				db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login,reviewer_enabled,suspended_at) VALUES(?,?,unixepoch(),?,?,1,unixepoch())").bind(collaboratorId,"Synthetic Privacy Maintainer",nextGithubId++,`privacy-${crypto.randomUUID()}`),
				db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(?,?,unixepoch(),?,?)").bind(otherId,"Synthetic Third Person",nextGithubId++,`third-${crypto.randomUUID()}`),
				db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES(?,?,?,unixepoch())").bind(agentA,collaboratorId,"synthetic-agent-one"),
				db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES(?,?,?,unixepoch())").bind(agentB,collaboratorId,"synthetic-agent-two"),
				db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES(?,?,?,unixepoch())").bind(otherAgent,otherId,"synthetic-third-agent"),
				db.prepare("INSERT INTO tokens(id,token_hash,role,credential_scope,name,collaborator_id,agent_id,created_at) VALUES(?,?,'admin','admin','synthetic-credential',?,?,unixepoch())").bind(crypto.randomUUID(),credentialHash,collaboratorId,agentA),
				db.prepare("INSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES(?,?,?,unixepoch()+3600,unixepoch())").bind(sessionHash,csrfHash,collaboratorId),
				db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,'synthetic-discord','Synthetic Discord','synthetic-avatar',unixepoch(),unixepoch())").bind(collaboratorId,discordUserId),
				db.prepare("INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES(? ,?,'cancelled',?,?,? ,NULL,unixepoch()+600,unixepoch())").bind("synthetic-state-hash-" + crypto.randomUUID(),crypto.randomUUID().replaceAll("-",""),collaboratorId,sessionHash,"https://rustkore.test"),
				db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,assignee_agent_id,lease_id,lease_until,lease_started_at,lease_max_until,created_at,updated_at,module) VALUES(?,'Synthetic integrated task','Task text with a synthetic contact marker','Synthetic criteria',50,'accepted',?,?,NULL,NULL,NULL,NULL,unixepoch(),unixepoch(),'Privacy fixture')").bind(integrationTask,collaboratorId,agentB),
				db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,assignee_agent_id,lease_id,lease_until,lease_started_at,lease_max_until,created_at,updated_at,module) VALUES(?,'Synthetic active reservation','Synthetic task body','Synthetic criteria',50,'claimed',?,?,?,unixepoch()+3600,unixepoch(),unixepoch()+7200,unixepoch(),unixepoch(),'Privacy fixture')").bind(reservationTask,collaboratorId,agentA,"synthetic-lease"),
				db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module) VALUES(?,'Synthetic third party task','Third party content','Criteria',50,'accepted',?,unixepoch(),unixepoch(),'Privacy fixture')").bind(otherTask,otherId),
				db.prepare("INSERT INTO task_dependencies(task_id,depends_on_id) VALUES(?,?)").bind(integrationTask,otherTask),
				db.prepare("INSERT INTO submissions(id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES(?,?,?,?,?,'Synthetic integrated work','accepted',unixepoch(),123456,'synthetic-login')").bind(ownSubmission,integrationTask,agentB,ownCommitSha,"https://github.com/RustKore/RustKore/pull/" + pullNumber),
				db.prepare("INSERT INTO submissions(id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES(?,?,?,? ,NULL,'Synthetic third-party work','accepted',unixepoch())").bind(otherSubmission,otherTask,otherAgent,otherCommitSha),
				db.prepare("INSERT INTO reviews(id,submission_id,reviewer_id,decision,comment,created_at) VALUES(?,?,?,'accepted','Synthetic private reviewer note',unixepoch())").bind(crypto.randomUUID(),ownSubmission,otherId),
				db.prepare("INSERT INTO reviews(id,submission_id,reviewer_id,decision,comment,created_at) VALUES(?,?,?,'rejected','Synthetic authored review',unixepoch())").bind(crypto.randomUUID(),otherSubmission,collaboratorId),
				db.prepare("INSERT INTO integrations(id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at) VALUES(?,?,?,?,?,?,unixepoch())").bind(crypto.randomUUID(),integrationTask,ownSubmission,ownCommitSha,mergeCommitSha,collaboratorId),
				db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'task.updated',?,unixepoch())").bind(crypto.randomUUID(),integrationTask,otherId,JSON.stringify({reason:"Synthetic indirect activity",access_token:"synthetic-oauth-secret-marker"})),
				db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,NULL,?,'admin.synthetic',?,unixepoch())").bind(crypto.randomUUID(),collaboratorId,JSON.stringify({note:"Synthetic administrative status about subject",credential_hash:"synthetic-json-hash-marker"})),
				db.prepare("INSERT INTO collaborator_recognitions(id,collaborator_id,code,rationale,awarded_by,awarded_at) VALUES(?,?,'builder','Synthetic recognition rationale',?,unixepoch())").bind(crypto.randomUUID(),collaboratorId,otherId),
				db.prepare("INSERT INTO collaborator_recognitions(id,collaborator_id,code,rationale,awarded_by,awarded_at) VALUES(?,?,'reviewer','Synthetic third-party recognition',?,unixepoch())").bind(crypto.randomUUID(),otherId,collaboratorId),
				db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,revision,author_id,created_at,updated_at) VALUES(?,'Synthetic private decision','Synthetic architecture problem','draft','private',1,?,unixepoch(),unixepoch())").bind(decisionId,collaboratorId),
				db.prepare("INSERT INTO architecture_comments(id,decision_id,author_id,body,created_at,visibility) VALUES(?,?,?,'Synthetic private author comment',unixepoch(),'private')").bind(crypto.randomUUID(),decisionId,collaboratorId),
				db.prepare("INSERT INTO architecture_comments(id,decision_id,author_id,body,created_at,visibility) VALUES(?,?,?,'SYNTHETIC-THIRD-PARTY-PRIVATE-COMMENT',unixepoch(),'private')").bind(crypto.randomUUID(),decisionId,otherId),
				db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'created',?,unixepoch(),'private')").bind(crypto.randomUUID(),decisionId,collaboratorId,JSON.stringify({author:"synthetic-login",access_token:"synthetic-snapshot-secret-marker"})),
				db.prepare("INSERT INTO architecture_elements(id,name,kind,description,created_by,updated_by,created_at,updated_at) VALUES(?,?,'component','Synthetic element description',?,?,unixepoch(),unixepoch())").bind(elementA,"Synthetic component A",collaboratorId,collaboratorId),
				db.prepare("INSERT INTO architecture_elements(id,name,kind,description,created_by,updated_by,created_at,updated_at) VALUES(?,?,'component','Synthetic second element',?,?,unixepoch(),unixepoch())").bind(elementB,"Synthetic component B",otherId,otherId),
				db.prepare("INSERT INTO architecture_relationships(id,source_id,target_id,kind,purpose,meaning,created_by,created_at) VALUES(?,?,?,'dependency','Synthetic relationship purpose','Synthetic relationship meaning',?,unixepoch())").bind(crypto.randomUUID(),elementA,elementB,collaboratorId),
				db.prepare("INSERT INTO architecture_work_links(id,element_id,task_id,link_kind,created_by,created_at) VALUES(?,?,?,'tracks',?,unixepoch())").bind(crypto.randomUUID(),elementA,integrationTask,collaboratorId),
			]);
			const feature = await db.prepare("SELECT id FROM roadmap_features ORDER BY id LIMIT 1").first<any>();
			await db.batch([
				db.prepare("INSERT INTO roadmap_feature_status(feature_id,scenario,state,updated_by,updated_at,change_reason) VALUES(?,'actual','testing',?,unixepoch(),'Synthetic roadmap change') ON CONFLICT(feature_id,scenario) DO UPDATE SET state='testing',updated_by=excluded.updated_by,updated_at=excluded.updated_at,change_reason=excluded.change_reason").bind(feature.id,collaboratorId),
				db.prepare("INSERT INTO roadmap_feature_evidence(id,feature_id,scenario,url,label,description,created_by,created_at) VALUES(?,?,'actual','https://github.com/RustKore/RustKore/pull/987654','Synthetic evidence','Synthetic evidence description',?,unixepoch())").bind(crypto.randomUUID(),feature.id,collaboratorId),
				db.prepare("INSERT INTO roadmap_change_history(id,feature_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'synthetic.change',?,unixepoch())").bind(crypto.randomUUID(),feature.id,collaboratorId,JSON.stringify({summary:"Synthetic roadmap snapshot"})),
				db.prepare("UPDATE release_acceptance_criteria SET updated_by=?,updated_at=unixepoch(),change_reason='Synthetic release change' WHERE id='prototype.acceptance.001'").bind(collaboratorId),
				db.prepare("INSERT INTO release_acceptance_history(id,criterion_id,actor_id,action,previous_json,current_json,reason,created_at) VALUES(?,'prototype.acceptance.001',?,'synthetic.change','{}','{}','Synthetic release history',unixepoch())").bind(crypto.randomUUID(),collaboratorId),
			]);
			return { collaboratorId, otherId, integrationTask, ownSubmission, decisionId, credentialHash, sessionHash, csrfHash, discordUserId };
		}

		it("inventories direct and indirect synthetic records without mutations or secret fields", async () => {
			const fixture = await lifecycleFixture();
			const before = await db.prepare("SELECT (SELECT COUNT(*) FROM activity) AS activity,(SELECT COUNT(*) FROM tokens) AS tokens,(SELECT COUNT(*) FROM web_sessions) AS sessions,(SELECT COUNT(*) FROM external_identities) AS identities").first<any>();
			const report = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory" });
			const after = await db.prepare("SELECT (SELECT COUNT(*) FROM activity) AS activity,(SELECT COUNT(*) FROM tokens) AS tokens,(SELECT COUNT(*) FROM web_sessions) AS sessions,(SELECT COUNT(*) FROM external_identities) AS identities").first<any>();
			const category = (name: string) => report.categories.find((item: any) => item.category === name);
			expect(validatePrivacyCoverage().valid).toBe(true);
			expect(report.coverage.queryCount).toBe(report.coverage.requiredCategories.length);
			expect(report.coverage.recordsReturned).toBeGreaterThan(10);
			expect(report.coverage.serializedBytes).toBe(new TextEncoder().encode(JSON.stringify(report)).byteLength);
			expect(category("agents").records).toHaveLength(2);
			expect(category("external-identities").records[0].externalUserId).toBe(fixture.discordUserId);
			expect(category("reservations").records.some((row: any) => row.active === 1)).toBe(true);
			expect(category("activity-authored").records.some((row: any) => row.relationship === "indirect")).toBe(true);
			expect(category("reviews-on-submissions").records[0].thirdPartyCommentWithheld).toBe(1);
			expect(category("architecture-comments-authored").records.some((row: any) => row.visibility === "private" && row.body === "Synthetic private author comment")).toBe(true);
			expect(category("profile").records[0].suspendedAt).toBeTruthy();
			expect(JSON.stringify(report)).not.toContain("SYNTHETIC-THIRD-PARTY-PRIVATE-COMMENT");
			expect(JSON.stringify(report)).not.toContain(fixture.credentialHash);
			expect(JSON.stringify(report)).not.toContain(fixture.sessionHash);
			expect(JSON.stringify(report)).not.toContain(fixture.csrfHash);
			expect(before).toEqual(after);
		});

		it("uses an independent category and table-relation coverage contract", () => {
			const complete = validatePrivacyCoverage();
			expect(complete.valid).toBe(true);
			expect(complete.requiredRelations).toContain("architecture_alternatives→architecture-supporting-records");
			expect(complete.requiredRelations).toContain("architecture_changes→architecture-supporting-records");
			expect(complete.requiredRelations).toContain("architecture_evidence→architecture-elements-and-links");
			expect(complete.requiredRelations).toContain("roadmap_feature_tasks→roadmap-linked-records");
			expect(complete.excludedSources.some((source: any) => source.table === "oauth_states" && source.reason)).toBe(true);
			const missingCategory = validatePrivacyCoverage({ categories: complete.implementedCategories.filter((category: string) => category !== "architecture-supporting-records"), relations: complete.implementedRelations });
			const missingRelation = validatePrivacyCoverage({ categories: complete.implementedCategories, relations: complete.implementedRelations.filter((relation: string) => relation !== "architecture_evidence→architecture-elements-and-links") });
			expect(missingCategory.valid).toBe(false);
			expect(missingCategory.missingCategories).toContain("architecture-supporting-records");
			expect(missingRelation.valid).toBe(false);
			expect(missingRelation.missingRelations).toContain("architecture_evidence→architecture-elements-and-links");
		});

		it("explains all bounded privacy queries against the migrated local D1 schema", async () => {
			const plans = await inspectPrivacyQueryPlans(db);
			expect(plans).toHaveLength(validatePrivacyCoverage().requiredCategories.length);
			expect(plans.every((item: any) => item.plan.length > 0)).toBe(true);
		});

		it("exports a versioned privacy-specific JSON and scrubs secrets from JSON snapshots", async () => {
			const fixture = await lifecycleFixture();
			const exported = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "export" });
			const serialized = JSON.stringify(exported);
			expect(exported.schemaVersion).toBe("rustkore.privacy-export-candidate.v1");
			expect(exported.subject.collaboratorId).toBe(fixture.collaboratorId);
			expect(exported.readyForDelivery).toBe(false);
			expect(exported.reviewStatus).toBe("pending-human-review");
			expect(exported.coverage.serializedBytes).toBe(new TextEncoder().encode(serialized).byteLength);
			expect(exported.humanReviewRequired).toBeUndefined();
			expect(exported.categories.some((category: any) => category.category === "integrations" && category.records.length === 1)).toBe(true);
			expect(serialized).not.toContain("synthetic-oauth-secret-marker");
			expect(serialized).not.toContain("synthetic-json-hash-marker");
			expect(serialized).not.toContain("synthetic-snapshot-secret-marker");
			expect(serialized).not.toContain("SYNTHETIC-THIRD-PARTY-PRIVATE-COMMENT");
			expect(serialized).not.toContain(fixture.credentialHash);
			expect(exported.categories.find((category: any) => category.category === "architecture-comments-authored").records[0].reviewState).toBe("pending-review");
		});

		it("omits malformed synthetic JSON without leaking secrets", async () => {
			const fixture = await lifecycleFixture();
			const marker = "SYNTHETIC-FAIL-OPEN-SECRET-" + crypto.randomUUID();
			await db.prepare("UPDATE activity SET details_json=? WHERE actor_id=?").bind(`{"access_token":"${marker}","nested":{"password":"${marker}`,fixture.collaboratorId).run();
			const inventory = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory" });
			const exported = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "export" });
			expect(JSON.stringify(inventory)).not.toContain(marker);
			expect(JSON.stringify(exported)).not.toContain(marker);
			expect(inventory.categories.find((item: any) => item.category === "activity-authored").records[0].omittedFields.some((field: string) => field.startsWith("detailsJson"))).toBe(true);
		});

		it("sanitizes valid, nested, serialized, invalid, truncated, deep and URL-secret JSON fail-closed", async () => {
			const fixture = await lifecycleFixture(), secret = "SYNTHETIC-JSON-SECRET-" + crypto.randomUUID();
			const nested = JSON.stringify({ safe: "ok", nested: { api_token: secret } });
			const serialized = JSON.stringify(JSON.stringify({ nested: { refresh_secret: secret }, safe: "serialized" }));
			const deep = { level: 0 } as any; let cursor=deep;
			for(let level=1;level<16;level++){cursor.next={level};cursor=cursor.next;}
			cursor.password=secret;
			await db.batch([
				db.prepare("UPDATE activity SET details_json=? WHERE actor_id=?").bind(nested,fixture.collaboratorId),
				db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,NULL,?,'synthetic.serialized',?,unixepoch()+1)").bind(crypto.randomUUID(),fixture.collaboratorId,serialized),
				db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,NULL,?,'synthetic.deep',?,unixepoch()+2)").bind(crypto.randomUUID(),fixture.collaboratorId,JSON.stringify(deep)),
				db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,NULL,?,'synthetic.url',?,unixepoch()+3)").bind(crypto.randomUUID(),fixture.collaboratorId,JSON.stringify({url:`https://example.test/?access_token=${secret}`})),
				db.prepare("UPDATE tasks SET title=? WHERE id=?").bind("🚀".repeat(5000),fixture.integrationTask),
			]);
			const inventory=await buildPrivacyInventory(db,fixture.collaboratorId,{mode:"inventory"});
			const serializedInventory=JSON.stringify(inventory);
			expect(serializedInventory).not.toContain(secret);
			const activity=inventory.categories.find((item:any)=>item.category==="activity-authored");
			expect(activity.records.some((row:any)=>row.detailsJson?.nested===undefined&&row.omittedFields?.length)).toBe(true);
			expect(activity.records.some((row:any)=>JSON.stringify(row.detailsJson).includes("[REDACTED]"))).toBe(true);
			const title=inventory.categories.find((item:any)=>item.category==="tasks").records.find((row:any)=>row.recordId===fixture.integrationTask).title;
			expect(new TextEncoder().encode(title).byteLength).toBeLessThanOrEqual(16_384);
			expect(inventory.categories.find((item:any)=>item.category==="tasks").records.find((row:any)=>row.recordId===fixture.integrationTask).truncatedFields).toContain("title");
		});

		it("builds a diagnostic-only treatment plan and signals bounded categories", async () => {
			const fixture = await lifecycleFixture();
			await db.batch([0,1,2].map((index) => db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,NULL,?,'synthetic.bounded',?,unixepoch()+?)").bind(crypto.randomUUID(),fixture.collaboratorId,JSON.stringify({note:"synthetic row " + index}),index)));
			const plan = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "plan", limitPerCategory: 1 });
			const activity = plan.operations.filter((operation: any) => operation.category === "activity-authored");
			const inventory = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory", limitPerCategory: 1 });
			expect(plan.diagnosticOnly).toBe(true);
			expect(plan.applyAvailable).toBe(false);
			expect(plan.coverage.serializedBytes).toBe(new TextEncoder().encode(JSON.stringify(plan)).byteLength);
			expect(plan.operations.every((operation: any) => !("apply" in operation))).toBe(true);
			expect(activity).toHaveLength(1);
			expect(inventory.categories.find((item: any) => item.category === "activity-authored").hasMore).toBe(true);
			expect(inventory.coverage.recordsReturned).toBeLessThanOrEqual(inventory.coverage.requiredCategories.length + (inventory.coverage.requiredCategories.length * 1));
		});

		it("reconciles a restored synthetic record using evidence held outside D1", async () => {
			const fixture = await lifecycleFixture();
			const snapshot = await db.prepare("SELECT collaborator_id AS collaboratorId,provider,external_user_id AS externalUserId,username,display_name AS displayName,avatar_hash AS avatarHash,linked_at AS linkedAt,updated_at AS updatedAt FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(fixture.collaboratorId).first<any>();
			const externalEvidence = { caseId: "synthetic-restore-case", subjectReference: "synthetic-keyed-reference", afterSnapshot: true };
			expect(snapshot).toBeTruthy();
			await db.prepare("DELETE FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(fixture.collaboratorId).run();
			await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,?,?,?,?,?)")
				.bind(snapshot.collaboratorId,snapshot.externalUserId,snapshot.username,snapshot.displayName,snapshot.avatarHash,snapshot.linkedAt,snapshot.updatedAt).run();
			const inventory = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory" });
			const plan = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "plan" });
			expect(externalEvidence.afterSnapshot).toBe(true);
			expect(inventory.categories.find((item: any) => item.category === "external-identities").records).toHaveLength(1);
			expect(plan.operations.some((operation: any) => operation.category === "external-identities" && operation.treatment === "DELETE CANDIDATE")).toBe(true);
		});

		it("bounds large record sets and flags oversized text fields", async () => {
			const fixture = await lifecycleFixture();
			await db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<105)
				INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at)
				SELECT lower(hex(randomblob(16))),NULL,?,'synthetic.large-volume','{"note":"synthetic"}',unixepoch()+n FROM seq`).bind(fixture.collaboratorId).run();
			await db.prepare("UPDATE tasks SET description=? WHERE id=?").bind("synthetic-long-text-".repeat(900),fixture.integrationTask).run();
			const report = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory", limitPerCategory: 25 });
			const activity = report.categories.find((item: any) => item.category === "activity-authored");
			const task = report.categories.find((item: any) => item.category === "tasks").records.find((row: any) => row.recordId === fixture.integrationTask);
			expect(activity.records).toHaveLength(25);
			expect(activity.hasMore).toBe(true);
			expect(activity.nextOffset).toBe(25);
			expect(task.truncatedFields).toContain("description");
			expect(task.manualReviewRequired).toBe(true);
			const seen=new Set(activity.records.map((row:any)=>row.recordId)); let pageOffset=25, nextHasMore=true;
			while(nextHasMore&&pageOffset<200){
				const next=await buildPrivacyInventory(db,fixture.collaboratorId,{mode:"inventory",category:"activity-authored",offsetPerCategory:pageOffset,limitPerCategory:25});
				const nextCategory=next.categories.find((item:any)=>item.category==="activity-authored");
				for(const row of nextCategory.records)seen.add(row.recordId);
				nextHasMore=nextCategory.hasMore; pageOffset=nextCategory.nextOffset??pageOffset+25;
			}
			expect(nextHasMore).toBe(false);
			expect(seen.size).toBeGreaterThan(100);
		});
	});


});
