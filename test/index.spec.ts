Warning: truncated output (original token count: 100212)
Total output lines: 4046

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildPrivacyInventory, inspectPrivacyQueryPlans, validatePrivacyCoverage } from "../src/privacy";
import { applyPrivacyTreatment, buildPrivacyTreatmentPlan, validatePrivacyTreatmentCoverage, verifyPrivacyTreatment } from "../src/privacy-treatment";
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
import accountOperationalClosureMigration from "../migrations/0025_account_operational_closure.sql?raw";
import privacyTreatmentSubjectIndexesMigration from "../migrations/0026_privacy_treatment_subject_indexes.sql?raw";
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
	await applyD1Migrations(db, [{ name: "0025_account_operational_closure.sql", queries: migrationQueries(accountOperationalClosureMigration) }]);
	await applyD1Migrations(db, [{ name: "0026_privacy_treatment_subject_indexes.sql", queries: migrationQueries(privacyTreatmentSubjectIndexesMigration) }]);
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
		expect(await db.prepare("SELECT id FROM architecture_decisions WHERE id=?").bind(attempted.id).first<any>()).toBeNull();
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(attempted.id).first<any>()).count)).toBe(0);
		await db.prepare("DROP TABLE architecture_rejected_create_capture").run();
	});

	it("rechecks the active session at the comment write", async () => {
		const author = await webMember("architecture-comment-expiry-author");
		const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Synthetic comment expiry", problem: "Check the session at insert time", visibility: "public" }));
		const session = await db.prepare("SELECT session_hash AS sessionHash FROM web_sessions WHERE collaborator_id=? ORDER BY created_at DESC LIMIT 1").bind(author.collaboratorId).first<any>();
		const expiringEnv = { ...runtimeEnv, rustkore_db: expireSessionAtCommentWrite(db, session.sessionHash) };
		const rejected = await webRequest(`/api/architecture/decisions/${created.id}/comments`, "POST", author.session, { body: "This comment must not be written." }, expiringEnv);
		expect(rejected.status).toBe(409);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_comments WHERE decision_id=?").bind(created.id).first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT expires_at FROM web_sessions WHERE session_hash=?").bind(session.sessionHash).first<any>()).expires_at)).toBe(0);
	});

	it("returns conflicts when decision edits or review outcomes do not mutate or record history", async () => {
		const author = await webMember("architecture-noop-author"), reviewer = await webMember("architecture-noop-reviewer", "Maintainers");
		const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Synthetic ignored mutation", problem: "A no-op must not look successful", visibility: "public", alternatives: [{ title: "Synthetic option" }] }));
		const path = `/api/architecture/decisions/${created.id}`;
		const initial = await responseJson<any>(await webRequest(path, "GET", author.session));
		const historyCount = async () => Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count);
		const initialHistory = await historyCount();
		const escapedId = created.id.replaceAll("'", "''");
		await db.prepare(`CREATE TRIGGER ignore_synthetic_architecture_edit BEFORE UPDATE ON architecture_decisions WHEN OLD.id='${escapedId}' AND NEW.title='Synthetic ignored edit' BEGIN SELECT RAISE(IGNORE); END`).run();
		const edit = await webRequest(path, "PATCH", author.session, { expectedRevision: initial.decision.revision, title: "Synthetic ignored edit" });
		await db.prepare("DROP TRIGGER ignore_synthetic_architecture_edit").run();
		expect(edit.status).toBe(409);
		const afterEdit = await responseJson<any>(await webRequest(path, "GET", author.session));
		expect(afterEdit.decision.title).toBe(initial.decision.title);
		expect(afterEdit.decision.revision).toBe(initial.decision.revision);
		expect(await historyCount()).toBe(initialHistory);

		await db.prepare(`CREATE TRIGGER ignore_synthetic_architecture_resolution BEFORE UPDATE ON architecture_decisions WHEN OLD.id='${escapedId}' AND NEW.status='deferred' BEGIN SELECT RAISE(IGNORE); END`).run();
		const resolution = await webRequest(path + "/resolve", "POST", reviewer.session, { expectedRevision: initial.decision.revision, status: "deferred", conclusion: "Synthetic deferred outcome." });
		await db.prepare("DROP TRIGGER ignore_synthetic_architecture_resolution").run();
		expect(resolution.status).toBe(409);
		const afterResolution = await responseJson<any>(await webRequest(path, "GET", author.session));
		expect(afterResolution.decision.workflowStatus).toBe("discussion");
		expect(afterResolution.decision.revision).toBe(initial.decision.revision);
		expect(await historyCount()).toBe(initialHistory);
	});

	it("rolls back an alternative and its revision when authorization expires inside the atomic write", async () => {
		const author = await webMember("architecture-alternative-expiry");
		const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title: "Synthetic expiring proposal", problem: "Keep alternative writes atomic", visibility: "public", alternatives: [{ title: "Existing option" }] }));
		const path = "/api/architecture/decisions/" + created.id;
		const decision = await responseJson<any>(await webRequest(path, "GET", author.session));
		const session = await db.prepare("SELECT session_hash AS sessionHash FROM web_sessions WHERE collaborator_id=? ORDER BY created_at DESC LIMIT 1").bind(author.collaboratorId).first<any>();
		const countBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_alternatives WHERE decision_id=?").bind(created.id).first<any>()).count);
		const historyBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count);
		const triggerSql = "CREATE TRIGGER expire_architecture_alternative_session AFTER UPDATE OF revision ON architecture_decisions WHEN OLD.id='" + created.id + "' BEGIN UPDATE web_sessions SET expires_at=0 WHERE session_hash='" + session.sessionHash + "'; END";
		await db.prepare(triggerSql).run();
		const failed = await webRequest(path + "/alternatives", "POST", author.session, { expectedRevision: decision.decision.revision, title: "Must roll back" });
		await db.prepare("DROP TRIGGER expire_architecture_alternative_session").run();
		expect(failed.status).toBe(409);
		const after = await responseJson<any>(await webRequest(path, "GET", author.session));
		expect(after.decision.revision).toBe(decision.decision.revision);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_alternatives WHERE decision_id=?").bind(created.id).first<any>()).count)).toBe(countBefore);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count)).toBe(historyBefore);
	});

	it("discusses, approves a frozen change, applies it once, and creates an existing-catalog task atomically", async () => {
		const contributor=await webMember("architecture-proposer"),discussant=await webMember("architecture-discussant"),maintainer=await webMember("architecture-reviewer","Maintainers");
		const created=await responseJson<any>(await webRequest("/api/architecture/decisions","POST",contributor.session,{title:"Scheduler evaluation fixture",problem:"Choose an evaluation model",motivation:"Synthetic local validation",alternatives:[{title:"Hybrid",advantages:["Bounded work"],disadvantages:["More policy"],tradeoffs:["Timers plus events"]}],elementIds:["scheduler"]}));
		const detailBefore=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		await webRequest(`/api/architecture/decisions/${created.id}/comments`,"POST",contributor.session,{body:"We need burst and idle measurements."});
		const publication=await webRequest(`/api/architecture/decisions/${created.id}`,"PATCH",contributor.session,{expectedRevision:detailBefore.decision.revision,status:"discussion"});expect(publication.status).toBe(200);
		const beforeAlternative=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		const historyBeforeAlternative=await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>();
		const addAlternative=await webRequest(`/api/architecture/decisions/${created.id}/alternatives`,"POST",discussant.session,{expectedRevision:beforeAlternative.decision.revision,title:"Fixed tick",advantages:["Predictable cadence"]});
		expect(addAlternative.status).toBe(201);
		const addedAlternative=await responseJson<any>(addAlternative);
		expect(addedAlternative.revision).toBe(beforeAlternative.decision.revision+1);
		const afterAlternative=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		expect(afterAlternative.decision.revision).toBe(addedAlternative.revision);
		expect(afterAlternative.decision.alternatives.some((entry:any)=>entry.id===addedAlternative.id&&entry.name==="Fixed tick")).toBe(true);
		const historyAfterAlternative=await db.prepare("SELECT COUNT(*) AS count,MAX(actor_id) AS actorId FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND operation='alternative_added'").bind(created.id).first<any>();
		expect(Number(historyAfterAlternative.count)).toBe(1);expect(historyAfterAlternative.actorId).toBe(discussant.collaboratorId);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count)).toBe(Number(historyBeforeAlternative.count)+1);
		const detail=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",maintainer.session));
		const alternative=detail.decision.alternatives.find((entry:any)=>entry.name==="Hybrid");
		const denied=await webRequest(`/api/architecture/decisions/${created.id}/approve`,"POST",contributor.session,{expectedRevision:detail.decision.revision,alternativeId:alternative.id,conclusion:"Not authorized",changes:{elements:[],relationships:[]}});expect(denied.status).toBe(403);
		const approval=await webRequest(`/api/architecture/decisions/${created.id}/approve`,"POST",maintainer.session,{expectedRevision:detail.decision.revision,alternativeId:alternative.id,conclusion:"Select the hybrid approach for this synthetic test.",changes:{elements:[{op:"add",element:{id:"architecture-test-component",name:"Architecture test component",type:"component",parentId:"cli-container",description:"Synthetic local test component",responsibilities:["Exercise the architecture change flow."],boundaries:["Not production architecture."]}}],relationships:[{op:"add",relationship:{id:"architecture-test-relation",sourceId:"scheduler",targetId:"architecture-test-component",kind:"structural",purpose:"Coordinates test behavior",meaning:"The scheduler delegates bounded work."}}]}});expect(approval.status, await approval.clone().text()).toBe(200);
		const approved=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",maintainer.session));expect(approved.decision.workflowStatus).toBe("approved");expect(approved.decision.frozen_snapshot_json).toContain("Select the hybrid approach");
		const applied=await webRequest(`/api/architecture/decisions/${created.id}/apply`,"POST",maintainer.session,{expectedModelRevision:approved.decision.expectedModelRevision});expect(applied.status).toBe(200);
		expect((await webRequest(`/api/architecture/decisions/${created.id}/apply`,"POST",maintainer.session,{expectedModelRevision:approved.decision.expectedModelRevision})).status).toBe(409);
		const model=await responseJson<any>(await request("/api/architecture/model","GET"));expect(model.elements.some((entry:any)=>entry.id==="architecture-test-component")).toBe(true);expect(model.relationships.some((entry:any)=>entry.id==="architecture-test-relation")).toBe(true);
		const task=await webRequest(`/api/architecture/decisions/${created.id}/task`,"POST",maintainer.session,{title:"Implement the tested scheduler choice",description:"Synthetic local task",acceptanceCriteria:"Reviewed evidence is linked"});expect(task.status).toBe(201);
		expect((await webRequest(`/api/architecture/decisions/${created.id}/task`,"POST",maintainer.session,{title:"Duplicate",description:"Should not create",acceptanceCriteria:"No duplicate"})).status).toBe(409);
		const history=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}/history`,"GET",maintainer.session));expect(history.history.some((event:any)=>event.operation==="approved")).toBe(true);
	});

	it("validates approved change sets and rolls back when an operation affects zero rows", async () => {
		const contributor = await webMember("architecture-change-set-author"), maintainer = await webMember("architecture-change-set-reviewer", "Maintainers");
		const approveChanges = async (title: string, changes: any, expectedStatus = 200) => {
			const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", contributor.session, { title, problem: "Validate a synthetic approved change set", visibility: "public", alternatives: [{ title: "Validated option" }] }));
			const path = "/api/architecture/decisions/" + created.id, detail = await responseJson<any>(await webRequest(path, "GET", contributor.session));
			const approval = await webRequest(path + "/approve", "POST", maintainer.session, { expectedRevision: detail.decision.revision, alternativeId: detail.decision.alternatives[0].id, conclusion: "Approved for local validation only.", changes });
			expect(approval.status).toBe(expectedStatus);
			return { path, detail: await responseJson<any>(await webRequest(path, "GET", maintainer.session)) };
		};
		const scheduler = await db.prepare("SELECT revision FROM architecture_elements WHERE id='scheduler'").first<any>();
		const navigation = await db.prepare("SELECT revision FROM architecture_elements WHERE id='navigation'").first<any>();
		const navigationRelations = await db.prepare("SELECT id,revision FROM architecture_relationships WHERE archived_at IS NULL AND (source_id='navigation' OR target_id='navigation')").all<any>();
		const invalidSets = [
			{ name: "missing parent", changes: { elements: [{ op: "add", element: { id: "architecture-missing-parent", name: "Missing parent", type: "component" } }], relationships: [] } },
			{ name: "wrong hierarchy", changes: { elements: [{ op: "add", element: { id: "architecture-wrong-parent", name: "Wrong parent", type: "container", parentId: "scheduler" } }], relationships: [] } },
			{ name: "ignored field", changes: { elements: [{ op: "update", id: "scheduler", revision: scheduler.revision, patch: { parentId: "cli-container" } }], relationships: [] } },
			{ name: "repeated entity operation", changes: { elements: [{ op: "update", id: "scheduler", revision: scheduler.revision, patch: { name: "First change" } }, { op: "update", id: "scheduler", revision: scheduler.revision, patch: { description: "Second change" } }], relationships: [] } },
			{ name: "relationship to archived endpoint", changes: { elements: [{ op: "archive", id: "navigation", revision: navigation.revision }], relationships: [...navigationRelations.results.map((entry: any) => ({ op: "archive", id: entry.id, revision: entry.revision })), { op: "add", relationship: { id: "architecture-to-archived-endpoint", sourceId: "scheduler", targetId: "navigation", kind: "dependency", purpose: "Invalid resulting-model endpoint" } }] } },
		];
		for (const entry of invalidSets) {
			const rejected = await approveChanges("Synthetic validation: " + entry.name, entry.changes, 400);
			expect(rejected.detail.decision.workflowStatus).toBe("discussion");
			expect(await db.prepare("SELECT decision_id FROM architecture_changes WHERE decision_id=?").bind(rejected.detail.decision.id).first<any>()).toBeNull();
		}
		const corrupted = await approveChanges("Synthetic validation: corrupted persisted set", { elements: [], relationships: [] });
		await db.prepare("UPDATE architecture_changes SET changes_json=? WHERE decision_id=?").bind(JSON.stringify({ elements: [{ op: "add", element: { id: "architecture-corrupted-parent", name: "Corrupted parent", type: "component" } }], relationships: [] }), corrupted.detail.decision.id).run();
		const corruptedApply = await webRequest(corrupted.path + "/apply", "POST", maintainer.session, { expectedModelRevision: corrupted.detail.decision.expectedModelRevision });
		expect(corruptedApply.status).toBe(409);
		expect((await db.prepare("SELECT applied_at FROM architecture_changes WHERE decision_id=?").bind(corrupted.detail.decision.id).first<any>()).applied_at).toBeNull();

		const approved = await approveChanges("Synthetic validation: zero-row operation", { elements: [{ op: "update", id: "scheduler", revision: scheduler.revision, patch: { name: "Trigger ignored update" } }], relationships: [] });
		const schedulerBefore = await db.prepare("SELECT name,revision FROM architecture_elements WHERE id='scheduler'").first<any>();
		const historyBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='scheduler'").first<any>()).count);
		const modelRevisionBefore = Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1;
		await db.prepare("CREATE TRIGGER ignore_zero_row_architecture_update BEFORE UPDATE ON architecture_elements WHEN OLD.id='scheduler' AND NEW.name='Trigger ignored update' BEGIN SELECT RAISE(IGNORE); END").run();
		const result = await webRequest(approved.path + "/apply", "POST", maintainer.session, { expectedModelRevision: approved.detail.decision.expectedModelRevision });
		await db.prepare("DROP TRIGGER ignore_zero_row_architecture_update").run();
		expect(result.status).toBe(409);
		expect(await db.prepare("SELECT name,revision FROM architecture_elements WHERE id='scheduler'").first<any>()).toEqual(schedulerBefore);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='scheduler'").first<any>()).count)).toBe(historyBefore);
		expect(Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1).toBe(modelRevisionBefore);
		expect((await db.prepare("SELECT applied_at FROM architecture_changes WHERE decision_id=?").bind(approved.detail.decision.id).first<any>()).applied_at).toBeNull();
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_apply_assertions WHERE decision_id=?").bind(approved.detail.decision.id).first<any>())?.count ?? 0)).toBe(0);
	});

	it("rejects stale proposal revisions and prevents Release Managers from architectural review", async () => {
		const contributor=await webMember("architecture-concurrency-author"),release=await webMember("architecture-release-only","Developers");organizationTeams.set("architecture-release-only",new Set(["Release Managers"]));
		const created=await responseJson<any>(await webRequest("/api/architecture/decisions","POST",contributor.session,{title:"Concurrent proposal",problem:"Avoid silent edits",alternatives:[{title:"Option"}]}));
		const detail=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",contributor.session)),revision=detail.decision.revision;
		const historyBefore=Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count);
		const modelRevisionBefore=Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value)-1;
		const results=await Promise.all([webRequest(`/api/architecture/decisions/${created.id}`,"PATCH",contributor.session,{expectedRevision:revision,title:"First concurrent edit"}),webRequest(`/api/architecture/decisions/${created.id}`,"PATCH",contributor.session,{expectedRevision:revision,title:"Second concurrent edit"})]);
		expect(results.map(result=>result.status).sort()).toEqual([200,409]);
		const after=await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		const winningTitle=results[0].status===200?"First concurrent edit":"Second concurrent edit";
		expect(after.decision.title).toBe(winningTitle);
		const winningHistory=await db.prepare("SELECT actor_id AS actorId,revision FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND operation='edited'").bind(created.id).all<any>();
		expect(winningHistory.results).toHaveLength(1);expect(winningHistory.results[0].actorId).toBe(contributor.collaboratorId);expect(Number(winningHistory.results[0].revision)).toBe(revision+1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count)).toBe(historyBefore+1);
		expect(Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value)-1).toBe(modelRevisionBefore);
		const alternative=after.decision.alternatives[0],forbidden=await webRequest(`/api/architecture/decisions/${created.id}/approve`,"POST",release.session,{expectedRevision:after.decision.revision,alternativeId:alternative.id,conclusion:"Should be denied",changes:{elements:[],relationships:[]}});expect(forbidden.status).toBe(403);
	});

	it("records history and model revisions only for the mutation that wins a concurrent write", async () => {
		const first = await webMember("architecture-race-first", "Maintainers"), second = await webMember("architecture-race-second", "Maintainers");
		const modelRevision = async () => Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1;
		const elementResponse = await webRequest("/api/architecture/elements", "POST", first.session, { id: "architecture-race-component", name: "Race component", type: "component", parentId: "cli-container" });
		expect(elementResponse.status).toBe(201);
		const elementModelRevision = await modelRevision();
		const elementHistoryBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='architecture-race-component'").first<any>()).count);
		const elementEdits = [{ actor: first, description: "First writer wins." }, { actor: second, description: "Second writer wins." }];
		const elementResults = await Promise.all(elementEdits.map(({ actor, description }) => webRequest("/api/architecture/elements/architecture-race-component", "PATCH", actor.session, { expectedRevision: 1, description })));
		expect(elementResults.map((result) => result.status).sort()).toEqual([200, 409]);
		const elementWinner = elementEdits[elementResults.findIndex((result) => result.status === 200)];
		const element = await db.prepare("SELECT description,revision FROM architecture_elements WHERE id='architecture-race-component'").first<any>();
		expect(element).toMatchObject({ description: elementWinner.description, revision: 2 });
		const elementHistory = await db.prepare("SELECT actor_id AS actorId FROM architecture_history WHERE entity_type='element' AND entity_id='architecture-race-component' AND revision=2").all<any>();
		expect(elementHistory.results).toHaveLength(1); expect(elementHistory.results[0].actorId).toBe(elementWinner.actor.collaboratorId);
		expect(await modelRevision()).toBe(elementModelRevision + 1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='architecture-race-component'").first<any>()).count)).toBe(elementHistoryBefore + 1);

		const relationCreated = await webRequest("/api/architecture/relationships", "POST", first.session, { id: "architecture-race-relation", sourceId: "scheduler", targetId: "architecture-race-component", kind: "dependency", purpose: "Concurrent relation fixture" });
		expect(relationCreated.status).toBe(201);
		const relationModelRevision = await modelRevision();
		const relationEdits = [{ actor: first, purpose: "First relationship writer." }, { actor: second, purpose: "Second relationship writer." }];
		const relationResults = await Promise.all(relationEdits.map(({ actor, purpose }) => webRequest("/api/architecture/relationships/architecture-race-relation", "PATCH", actor.session, { expectedRevision: 1, purpose })));
		expect(relationResults.map((result) => result.status).sort()).toEqual([200, 409]);
		const relationWinner = relationEdits[relationResults.findIndex((result) => result.status === 200)];
		const relation = await db.prepare("SELECT purpose,revision FROM architecture_relationships WHERE id='architecture-race-relation'").first<any>();
		expect(relation).toMatchObject({ purpose: relationWinner.purpose, revision: 2 });
		const relationHistory = await db.prepare("SELECT actor_id AS actorId FROM architecture_history WHERE entity_type='relationship' AND entity_id='architecture-race-relation' AND revision=2").all<any>();
		expect(relationHistory.results).toHaveLength(1); expect(relationHistory.results[0].actorId).toBe(relationWinner.actor.collaboratorId);
		expect(await modelRevision()).toBe(relationModelRevision + 1);

		const elementRevision = Number(element.revision);
		await db.prepare("CREATE TRIGGER force_evidence_revision_conflict AFTER INSERT ON architecture_evidence WHEN NEW.element_id='architecture-race-component' BEGIN UPDATE architecture_elements SET revision=revision+1 WHERE id=NEW.element_id; END").run();
		const evidenceHistoryBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='architecture-race-component'").first<any>()).count);
		const evidenceCountBefore = Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_evidence WHERE element_id='architecture-race-component'").first<any>()).count);
		const evidenceModelRevision = await modelRevision();
		const failedEvidence = await webRequest("/api/architecture/elements/architecture-race-component/evidence", "POST", first.session, { label: "Synthetic raced evidence", url: "https://example.invalid/race", implementationState: "implemented" });
		await db.prepare("DROP TRIGGER force_evidence_revision_conflict").run();
		expect(failedEvidence.status).toBe(409);
		expect(Number((await db.prepare("SELECT revision FROM architecture_elements WHERE id='architecture-race-component'").first<any>()).revision)).toBe(elementRevision);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_evidence WHERE element_id='architecture-race-component'").first<any>()).count)).toBe(evidenceCountBefore);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='element' AND entity_id='architecture-race-component'").first<any>()).count)).toBe(evidenceHistoryBefore);
		expect(await modelRevision()).toBe(evidenceModelRevision);
	});

	it("supersedes an approved decision without changing its approved snapshot or applied work", async () => {
		const contributor = await webMember("architecture-supersession-author"), maintainer = await webMember("architecture-supersession-reviewer", "Maintainers");
		const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", contributor.session, { title: "Approved synthetic decision", problem: "Exercise successor history", visibility: "public", alternatives: [{ title: "Retained approved approach" }] }));
		const decisionPath = "/api/architecture/decisions/" + created.id;
		const discussion = await responseJson<any>(await webRequest(decisionPath, "GET", contributor.session));
		const alternative = discussion.decision.alternatives[0];
		const approval = await webRequest(decisionPath + "/approve", "POST", maintainer.session, { expectedRevision: discussion.decision.revision, alternativeId: alternative.id, conclusion: "Keep this approved conclusion immutable.", changes: { elements: [], relationships: [] } });
		expect(approval.status).toBe(200);
		const approved = await responseJson<any>(await webRequest(decisionPath, "GET", maintainer.session));
		const snapshot = approved.decision.frozen_snapshot_json, hash = approved.decision.content_hash, conclusion = approved.decision.conclusion;
		const applied = await webRequest(decisionPath + "/apply", "POST", maintainer.session, { expectedModelRevision: approved.decision.expectedModelRevision });
		expect(applied.status).toBe(200);
		const task = await webRequest(decisionPath + "/task", "POST", maintainer.session, { title: "Preserved synthetic work", description: "Keep linked after supersession", acceptanceCriteria: "The approved work remains associated." });
		expect(task.status).toBe(201);
		const before = await db.prepare("SELECT applied_at AS appliedAt,applied_by AS appliedBy FROM architecture_changes WHERE decision_id=?").bind(created.id).first<any>();
		const workBefore = await db.prepare("SELECT COUNT(*) AS count FROM architecture_work_links WHERE decision_id=?").bind(created.id).first<any>();
		const modelRevisionBefore = Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1;
		const result = await webRequest(decisionPath + "/resolve", "POST", maintainer.session, { expectedRevision: approved.decision.revision, status: "superseded", supersededBy: "D06", conclusion: "A later public decision now carries this question." });
		expect(result.status).toBe(200);
		const after = await responseJson<any>(await webRequest(decisionPath, "GET", maintainer.session));
		expect(after.decision.workflowStatus).toBe("superseded"); expect(after.decision.superseded_by).toBe("D06");
		expect(after.decision.frozen_snapshot_json).toBe(snapshot); expect(after.decision.content_hash).toBe(hash); expect(after.decision.conclusion).toBe(conclusion);
		expect(await db.prepare("SELECT applied_at AS appliedAt,applied_by AS appliedBy FROM architecture_changes WHERE decision_id=?").bind(created.id).first<any>()).toEqual(before);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_work_links WHERE decision_id=?").bind(created.id).first<any>()).count)).toBe(Number(workBefore.count));
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decision_links WHERE decision_id='D06' AND related_decision_id=? AND relation='supersedes'").bind(created.id).first<any>()).count)).toBe(1);
		expect(Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1).toBe(modelRevisionBefore);
		const history = await responseJson<any>(await webRequest(decisionPath + "/history", "GET", maintainer.session));
		expect(history.history.some((entry: any) => entry.operation === "approved" && entry.snapshot.conclusion === conclusion)).toBe(true);
		expect(history.history.some((entry: any) => entry.operation === "superseded" && entry.snapshot.supersededBy === "D06" && entry.snapshot.retainedApprovalHash === hash)).toBe(true);
	});
	it("validates element and relationship lifecycle, evidence, and links to existing work", async () => {
		const maintainer = await webMember("architecture-model-maintainer", "Maintainers");
		const created = await webRequest("/api/architecture/elements", "POST", maintainer.session, { id:"architecture-lifecycle-component", name:"Lifecycle fixture", type:"component", parentId:"cli-container", responsibilities:["Validate persistent edits."] });
		expect(created.status).toBe(201);
		const badParent = await webRequest("/api/architecture/elements", "POST", maintainer.session, { id:"architecture-invalid-child", name:"Invalid hierarchy", type:"component", parentId:"scheduler" });
		expect(badParent.status).toBe(409);
		const edit = await webRequest("/api/architecture/elements/architecture-lifecycle-component", "PATCH", maintainer.session, { expectedRevision:1, responsibilities:["Revised responsibility."] });
		expect(edit.status).toBe(200);
		const stale = await webRequest("/api/architecture/elements/architecture-lifecycle-component", "PATCH", maintainer.session, { expectedRevision:1, description:"Must not overwrite a newer revision." });
		expect(stale.status).toBe(409);
		const relationship = await webRequest("/api/architecture/relationships", "POST", maintainer.session, { id:"architecture-lifecycle-relation", sourceId:"scheduler", targetId:"architecture-lifecycle-component", kind:"dependency", stage:"decisions", purpose:"Validate relationship persistence", meaning:"Scheduler → lifecycle fixture" });
		expect(relationship.status).toBe(201);
		const blockedArchive = await webRequest("/api/architecture/elements/architecture-lifecycle-component", "PATCH", maintainer.session, { expectedRevision:2, archived:true });
		expect(blockedArchive.status).toBe(409);
		const relationshipArchive = await webRequest("/api/architecture/relationships/architecture-lifecycle-relation", "PATCH", maintainer.session, { expectedRevision:1, archived:true, reason:"Synthetic lifecycle cleanup" });
		expect(relationshipArchive.status).toBe(200);
		const elementArchive = await webRequest("/api/architecture/elements/architecture-lifecycle-component", "PATCH", maintainer.session, { expectedRevision:2, archived:true });
		expect(elementArchive.status).toBe(200);
		const history = await responseJson<any>(await webRequest("/api/architecture/elements/architecture-lifecycle-component/history", "GET", maintainer.session));
		expect(history.history.map((entry:any)=>entry.operation)).toContain("archived");

		const evidenceElement = await webRequest("/api/architecture/elements", "POST", maintainer.session, { id:"architecture-evidence-component", name:"Evidence fixture", type:"component", parentId:"cli-container" });
		expect(evidenceElement.status).toBe(201);
		const invalidEvidence = await webRequest("/api/architecture/elements/architecture-evidence-component/evidence", "POST", maintainer.session, { label:"Rejected insecure link", url:"http://example.invalid", implementationState:"implemented" });
		expect(invalidEvidence.status).toBe(400);
		const evidence = await webRequest("/api/architecture/elements/architecture-evidence-component/evidence", "POST", maintainer.session, { label:"Synthetic implementation evidence", url:"https://example.invalid/evidence", implementationState:"implemented" });
		expect(evidence.status).toBe(201);
		const model = await responseJson<any>(await request("/api/architecture/model", "GET"));
		expect(model.elements.find((element:any)=>element.id==="architecture-evidence-component")).toMatchObject({ implementationState:"implemented" });

		const task = await addTask("Architecture relationship task", 45);
		const linked = await webRequest("/api/architecture/links", "POST", maintainer.session, { taskId:task.id, elementId:"architecture-evidence-component", linkKind:"implements" });
		expect(linked.status).toBe(201);
	});
});

describe("RustKore coordinator and stateless MCP", () => {
	it("authenticates an ordinary GitHub fixture through OAuth, issues its own MCP credential, and keeps administration forbidden", async () => {
		const github = createGitHubApiFixture();
		const oauthEnv = { ...runtimeEnv, API_RATE_LIMITER: undefined, GITHUB_OAUTH_CLIENT_ID: crypto.randomUUID(), GITHUB_OAUTH_CLIENT_SECRET: crypto.randomUUID(), GITHUB_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/callback", github_api: github };
		const started = await worker.fetch(new Request("https://rustkore.test/auth/github"), oauthEnv as any);
		expect(started.status).toBe(302);
		const authorize = new URL(started.headers.get("location")!);
		const state = authorize.searchParams.get("state")!, cookie = started.headers.get("set-cookie")!.split(";")[0];
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		expect(authorize.searchParams.get("scope")).toBe("read:user");
		const hash = async (value: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		const stateRow = await db.prepare("SELECT code_verifier AS verifier FROM oauth_states WHERE state_hash=? AND expires_at>unixepoch()").bind(await hash(state)).first<{ verifier: string }>();
		expect(stateRow?.verifier).toBeTruthy();
		const challengeBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stateRow!.verifier)));
		const expectedChallenge = btoa(String.fromCharCode(...challengeBytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
		expect(authorize.searchParams.get("code_challenge")).toBe(expectedChallenge);

		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/callback?code=fixture-code&state=${encodeURIComponent(state)}`, { headers: { cookie } }), oauthEnv as any);
		expect(callback.status).toBe(303);
		const cookies = responseSetCookies(callback).filter(value => value.startsWith("rk_session=") || value.startsWith("rk_csrf="));
		const cookieHeader = cookies.map(value => value.split(";")[0]).join("; ");
		const csrf = decodeURIComponent(cookies.find(value => value.startsWith("rk_csrf="))!.split(";")[0].split("=")[1]);
		const profile = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/me", { headers: { cookie: cookieHeader } }), oauthEnv as any));
		expect(profile).toMatchObject({ authenticated: true, githubLogin: "acceptance-collaborator", isAdmin: false, capabilities: ["collaborate"], teams: [] });
		for (const forbidden of ["review", "maintain", "release", "admin"]) expect(profile.capabilities).not.toContain(forbidden);
		const collaborator = await db.prepare("SELECT id,github_user_id AS githubUserId,github_login AS githubLogin FROM collaborators WHERE github_user_id=990001").first<any>();
		expect(collaborator).toMatchObject({ githubUserId: 990001, githubLogin: "acceptance-collaborator" });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM web_sessions WHERE collaborator_id=? AND expires_at>unixepoch()").bind(collaborator.id).first<any>()).toEqual({ count: 1 });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM oauth_states WHERE state_hash=?").bind(await hash(state)).first<any>()).toEqual({ count: 0 });
		expect(github.requests.map(request => request.path)).toContain("/login/oauth/access_token");
		expect(github.requests.map(request => request.path)).toContain("/user");

		const adminScope = await worker.fetch(new Request("https://rustkore.test/api/tokens", { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ name: "forbidden-admin", scope: "admin" }) }), oauthEnv as any);
		expect(adminScope.status).toBe(403);
		const adminApi = await worker.fetch(new Request("https://rustkore.test/api/admin/tasks", { headers: { cookie: cookieHeader } }), oauthEnv as any);
		expect(adminApi.status).toBe(403);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM tokens WHERE collaborator_id=?").bind(collaborator.id).first<any>()).toEqual({ count: 0 });

		const created = await worker.fetch(new Request("https://rustkore.test/api/tokens", { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ name: "oauth-codex-agent", scope: "collaborate" }) }), oauthEnv as any);
		expect(created.status).toBe(201);
		const credential = await json<any>(created);
		expect(credential.token).toMatch(/^rk_/);
		const tokenRow = await db.prepare("SELECT role,credential_scope AS scope,collaborator_id AS collaboratorId FROM tokens WHERE id=?").bind(credential.tokenId).first<any>();
		expect(tokenRow).toEqual({ role: "collaborator", scope: "collaborate", collaboratorId: collaborator.id });
		const task = await addTask("OAuth-issued credential claim", 100);
		const tools = await rpc(credential.token, "tools/list", {}, 1, oauthEnv);
		expect(tools.response.status).toBe(200);
		const claim = await tool(credential.token, "claim_task", {}, 2, oauthEnv);
		expect(claim.body.result.isError).not.toBe(true);
		expect(claim.output.task.id).toBe(task.id);
		expect((await db.prepare("SELECT status,assignee_agent_id AS agentId FROM tasks WHERE id=?").bind(task.id).first<any>()).status).toBe("claimed");
	});

	it("bounds legacy Worker credential and lease writes on the post-0016 schema", async () => {
		const target = await credential("Legacy schema compatibility", "collaborator", "legacy-schema-agent");
		const adminTokenId = crypto.randomUUID(), revokedTokenId = crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,agent_id,created_at) VALUES (?,?,'admin',?,NULL,unixepoch())")
				.bind(adminTokenId, "a".repeat(64), target.collaboratorId),
			db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,agent_id,created_at,revoked_at) VALUES (?,?,'reviewer',?,NULL,unixepoch(),unixepoch())")
				.bind(revokedTokenId, "b".repeat(64), target.collaboratorId),
		]);
		const legacyAdmin = await db.prepare("SELECT credential_scope AS scope,expires_at-created_at AS lifetime,revoked_at AS revokedAt,(expires_at IS NULL OR expires_at>unixepoch()) AS accepted FROM tokens WHERE id=?")
			.bind(adminTokenId).first<any>();
		expect(legacyAdmin).toMatchObject({ scope: "admin", lifetime: 604800, revokedAt: null, accepted: 1 });
		const revoked = await db.prepare("SELECT expires_at AS expiresAt,revoked_at AS revokedAt FROM tokens WHERE id=?").bind(revokedTokenId).first<any>();
		expect(revoked.revokedAt).not.toBeNull();
		expect(revoked.expiresAt).toBeNull();

		const task = await addTask("Legacy schema lease compatibility", 100);
		await db.prepare("UPDATE tasks SET complexity='small' WHERE id=?").bind(task.id).run();
		const legacyLeaseId = `legacy-${crypto.randomUUID()}`;
		await db.prepare(`UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id=?,lease_until=unixepoch()+600,updated_at=unixepoch()
			WHERE id=? AND status='open'`).bind(target.agentId, legacyLeaseId, task.id).run();
		let lease = await db.prepare("SELECT lease_until AS leaseUntil,lease_started_at AS startedAt,lease_max_until AS maxUntil FROM tasks WHERE id=?")
			.bind(task.id).first<any>();
		expect(Number(lease.startedAt)).toBeGreaterThan(0);
		expect(Number(lease.maxUntil) - Number(lease.startedAt)).toBe(86400);

		// Model a legacy heartbeat near the maximum; the trigger must cap its write.
		await db.prepare("UPDATE tasks SET lease_max_until=unixepoch()+5 WHERE id=?").bind(task.id).run();
		await db.prepare("UPDATE tasks SET lease_until=unixepoch()+600,updated_at=unixepoch() WHERE id=? AND status='claimed' AND lease_id=? AND lease_until>unixepoch()")
			.bind(task.id, legacyLeaseId).run();
		lease = await db.prepare("SELECT lease_until AS leaseUntil,lease_started_at AS startedAt,lease_max_until AS maxUntil FROM tasks WHERE id=?")
			.bind(task.id).first<any>();
		expect(lease.leaseUntil).toBe(lease.maxUntil);

		const previousStart = Number(lease.startedAt), replacementLeaseId = `legacy-${crypto.randomUUID()}`;
		await db.prepare("UPDATE tasks SET lease_until=unixepoch()-1 WHERE id=? AND status='claimed' AND lease_id=?").bind(task.id, legacyLeaseId).run();
		await db.prepare(`UPDATE tasks SET lease_id=?,lease_until=unixepoch()+600,updated_at=unixepoch()
			WHERE id=? AND status='claimed' AND lease_until<=unixepoch()`).bind(replacementLeaseId, task.id).run();
		lease = await db.prepare("SELECT lease_until AS leaseUntil,lease_started_at AS startedAt,lease_max_until AS maxUntil FROM tasks WHERE id=?")
			.bind(task.id).first<any>();
		expect(Number(lease.startedAt)).toBeGreaterThanOrEqual(previousStart);
		expect(Number(lease.maxUntil) - Number(lease.startedAt)).toBe(86400);

		await db.prepare("UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,updated_at=unixepoch() WHERE id=? AND status='claimed' AND lease_id=?")
			.bind(task.id, replacementLeaseId).run();
		lease = await db.prepare("SELECT lease_started_at AS startedAt,lease_max_until AS maxUntil FROM tasks WHERE id=?").bind(task.id).first<any>();
		expect(lease).toEqual({ startedAt: null, maxUntil: null });
	});

	it("rechecks revocation, suspension and administrative release after asynchronous GitHub validation", async () => {
		const submitAfter = async (label: string, intervene: (target: any, taskId: string, leaseId: string, session: { cookie: string; csrf: string }) => Promise<void>, createTask?: (target: any, title: string) => Promise<any>) => {
			await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
			const target = await credential(`${label} target`, "collaborator", `${label}-agent`), session = await createWebSession(target.collaboratorId);
			const task = createTask ? await createTask(target, `${label} race`) : await addTask(`${label} race`, 100), claim = await tool(target.token, "claim_task");
			let started!: () => void, resume!: () => void;
			const upstreamStarted = new Promise<void>((resolve) => { started = resolve; }), upstreamGate = new Promise<void>((resolve) => { resume = resolve; });
			const delayedEnv = { ...runtimeEnv, github_api: { async fetch(request: Request) {
				if (new URL(request.url).pathname.includes("/commits/")) { started(); await upstreamGate; }
				return runtimeEnv.github_api.fetch(request);
			} } };
			const submit = tool(target.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: target.commitSha, pullRequestUrl: target.pullRequestUrl, summary: label }, 1, delayedEnv);
			await upstreamStarted;
			await intervene(target, task.id, claim.output.task.leaseId, session);
			resume();
			const response = await submit;
			expect(response.body.result?.isError).toBe(true);
			expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n)).toBe(0);
		};
		await submitAfter("revoke", async (target, _taskId, _leaseId, session) => {
			expect((await webRequest(`/api/tokens/${target.tokenId}`, "DELETE", session)).status).toBe(200);
		});
		await submitAfter("suspend", async (target, _taskId, _leaseId, _session) => {
			const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, ownerSession = await createWebSession(ownerId);
			expect((await webRequest(`/api/admin/collaborators/${target.collaboratorId}`, "PATCH", ownerSession, { suspended: true, reason: "Asynchronous validation race fixture" })).status).toBe(200);
		});
		await submitAfter("operational-close", async (target) => {
			const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, ownerSession = await createWebSession(ownerId);
			expect((await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-closure`, "POST", ownerSession, { reason: "Asynchronous validation closure fixture" })).status).toBe(200);
		}, async (target, title) => {
			const taskId = crypto.randomUUID();
			await db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,?,?,'Synthetic acceptance',100,?,unixepoch(),unixepoch())").bind(taskId, title, `Synthetic race fixture ${title}`, target.collaboratorId).run();
			return { id: taskId };
		});
		await submitAfter("admin-release", async (target, taskId) => {
			const maintainer = await credential("Async release maintainer", "reviewer"), maintainerSession = await createWebSession(maintainer.collaboratorId);
			userIdsByLogin.set("async-release-maintainer", maintainer.githubUserId); orgMemberships.set("async-release-maintainer", "member"); organizationTeams.set("async-release-maintainer", new Set(["Maintainers"]));
			await db.prepare("UPDATE collaborators SET github_login='async-release-maintainer' WHERE id=?").bind(maintainer.collaboratorId).run();
			expect((await webRequest(`/api/admin/reservations/${taskId}/release`, "POST", maintainerSession, { reason: "Release before delayed submit completes" })).status).toBe(200);
		});
	});

	it("keeps concurrent heartbeat and revocation consistent and rolls back failed revocation audits", async () => {
		const target = await credential("Heartbeat revoke race", "collaborator", "heartbeat-revoke-agent"), session = await createWebSession(target.collaboratorId);
		const task = await addTask("Heartbeat and revoke race", 100), claim = await tool(target.token, "claim_task");
		const [heartbeat, revocation] = await Promise.all([
			tool(target.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId }),
			webRequest(`/api/tokens/${target.tokenId}`, "DELETE", session),
		]);
		expect(revocation.status).toBe(200);
		const final = await db.prepare("SELECT status,lease_id FROM tasks WHERE id=?").bind(task.id).first<any>();
		expect(final.status).toBe("open"); expect(final.lease_id).toBeNull();
		expect((await rpc(target.token, "tools/list")).response.status).toBe(401);
		if (heartbeat.response.status === 200 && !heartbeat.body.result?.isError) expect(heartbeat.body.result?.structuredContent?.renewed).toBeDefined();
		const rollbackTarget = await credential("Revocation rollback", "collaborator", "revocation-rollback-agent"), rollbackSession = await createWebSession(rollbackTarget.collaboratorId);
		await addTask("Revocation audit rollback", 100); const rollbackClaim = await tool(rollbackTarget.token, "claim_task");
		await db.prepare("CREATE TRIGGER fail_credential_audit BEFORE INSERT ON activity WHEN NEW.action='credential.revoked' BEGIN SELECT RAISE(ABORT,'forced audit failure'); END").run();
		const failed = await webRequest(`/api/tokens/${rollbackTarget.tokenId}`, "DELETE", rollbackSession);
		await db.prepare("DROP TRIGGER fail_credential_audit").run();
		expect(failed.status).toBe(503);
		expect((await rpc(rollbackTarget.token, "tools/list")).response.status).toBe(200);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(rollbackClaim.output.task.id).first<any>()).status).toBe("claimed");
	});

	it("rejects expired and revoked credentials while rotating a live credential without losing its reservation", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const owner = await credential("Credential lifecycle", "collaborator", "credential-lifecycle-agent"), session = await createWebSession(owner.collaboratorId);
		const task = await addTask("Credential rotation lease preservation", 100);
		const claim = await tool(owner.token, "claim_task");
		expect(claim.output.task.id).toBe(task.id);
		const rotate = await webRequest(`/api/tokens/${owner.tokenId}/rotate`, "POST", session, {});
		expect(rotate.status).toBe(201);
		const replacement = await json<any>(rotate);
		expect(replacement.scope).toBe("collaborate");
		const repeated = await tool(replacement.token, "claim_task");
		expect(repeated.output.alreadyReserved).toBe(true);
		expect(repeated.output.task.leaseId).toBe(claim.output.task.leaseId);
		expect(repeated.output.task.leaseUntil).toBe(claim.output.task.leaseUntil);
		const replacementRow = await db.prepare("SELECT expires_at FROM tokens WHERE id=?").bind(replacement.tokenId).first<any>();
		expect(Number(replacementRow.expires_at)).toBeGreaterThan(Math.floor(Date.now() / 1000));
		const oldToken = await db.prepare("SELECT revoked_at FROM tokens WHERE id=?").bind(owner.tokenId).first<any>();
		expect(oldToken.revoked_at).not.toBeNull();
		const preservedLease = await db.prepare("SELECT lease_id FROM tasks WHERE id=?").bind(task.id).first<any>();
		expect(preservedLease.lease_id).toBe(claim.output.task.leaseId);
		await db.prepare("UPDATE tokens SET expires_at=unixepoch()-1 WHERE id=?").bind(replacement.tokenId).run();
		expect((await rpc(replacement.token, "tools/list")).response.status).toBe(401);
		const revokedCredential = await credential("Revoked credential", "collaborator", "revoked-agent");
		await db.prepare("UPDATE tokens SET revoked_at=unixepoch() WHERE id=?").bind(revokedCredential.tokenId).run();
		expect((await rpc(revokedCredential.token, "tools/list")).response.status).toBe(401);
	});

	it("keeps bodyless credential revocation JSON-protected, account-scoped, and lease-aware", async () => {
		const target = await credential("Bodyless revoke journey", "collaborator", "bodyless-revoke-agent"), session = await createWebSession(target.collaboratorId);
		const other = await credential("Other revoke account", "collaborator", "other-revoke-agent"), otherSession = await createWebSession(other.collaboratorId);
		const secondaryRaw = `local-agent-token-${crypto.randomUUID()}`, secondaryId = crypto.randomUUID();
		const secondaryHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secondaryRaw));
		const secondaryTokenHash = [...new Uint8Array(secondaryHash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
		await db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at,expires_at) VALUES (?,?,'collaborator','collaborate',?,?,unixepoch(),unixepoch()+7776000)")
			.bind(secondaryId, secondaryTokenHash, target.collaboratorId, target.agentId).run();
		const task = await addTask("Bodyless credential revoke lease", 100), claim = await tool(target.token, "claim_task");
		expect(claim.output.task.id).toBe(task.id);
		const missingContentType = await worker.fetch(new Request(`https://rustkore.test/api/tokens/${target.tokenId}`, {
			method: "DELETE", headers: { cookie: session.cookie, origin: "https://rustkore.test", "x-csrf-token": session.csrf },
		}), runtimeEnv as any);
		expect(missingContentType.status).toBe(415);
		expect((await rpc(target.token, "tools/list")).response.status).toBe(200);
		const foreignAttempt = await webRequest(`/api/tokens/${target.tokenId}`, "DELETE", otherSession);
		expect(foreignAttempt.status).toBe(200);
		expect((await json<any>(foreignAttempt)).revoked).toBe(false);
		expect((await rpc(target.token, "tools/list")).response.status).toBe(200);
		const revoked = await webRequest(`/api/tokens/${target.tokenId}`, "DELETE", session);
		expect(revoked.status).toBe(200);
		expect((await json<any>(revoked)).revoked).toBe(true);
		expect((await rpc(target.token, "tools/list")).response.status).toBe(401);
		expect((await rpc(secondaryRaw, "tools/list")).response.status).toBe(200);
		expect((await db.prepare("SELECT status,lease_id AS leaseId FROM tasks WHERE id=?").bind(task.id).first<any>()).leaseId).toBe(claim.output.task.leaseId);
		const repeated = await webRequest(`/api/tokens/${target.tokenId}`, "DELETE", session);
		expect((await json<any>(repeated)).revoked).toBe(false);
		const finalRevocation = await webRequest(`/api/tokens/${secondaryId}`, "DELETE", session);
		expect((await json<any>(finalRevocation)).revoked).toBe(true);
		const released = await db.prepare("SELECT status,lease_id AS leaseId FROM tasks WHERE id=?").bind(task.id).first<any>();
		expect(released).toEqual({ status: "open", leaseId: null });
	});

	it("excludes expired credentials from account active counts while retaining them in credential history", async () => {
		const target = await credential("Expired count journey", "collaborator", "expired-count-agent"), session = await createWebSession(target.collaboratorId);
		await db.prepare("UPDATE tokens SET expires_at=unixepoch()-1 WHERE id=?").bind(target.tokenId).run();
		const me = await json<any>(await webRequest("/api/me", "GET", session));
		expect(me.personal.activeCredentials).toBe(0);
		const tokens = await json<any>(await webRequest("/api/tokens", "GET", session));
		expect(tokens.tokens).toHaveLength(1);
		expect(Number(tokens.tokens[0].expiresAt)).toBeLessThan(Math.floor(Date.now() / 1000));
		expect((await rpc(target.token, "tools/list")).response.status).toBe(401);
	});

	it("keeps an existing collaborator-scope credential usable through its migration transition window", async () => {
		const existing = await credential("Existing migration credential", "collaborator", "existing-migration-agent");
		await db.prepare("UPDATE tokens SET name=NULL,expires_at=unixepoch()+7776000 WHERE id=? AND credential_scope='collaborate'").bind(existing.tokenId).run();
		const token = await db.prepare("SELECT credential_scope AS scope,expires_at AS expiresAt,revoked_at AS revokedAt FROM tokens WHERE id=?").bind(existing.tokenId).first<any>();
		expect(token.scope).toBe("collaborate"); expect(Number(token.expiresAt)).toBeGreaterThan(Math.floor(Date.now() / 1000)); expect(token.revokedAt).toBeNull();
		expect((await rpc(existing.token, "tools/list")).response.status).toBe(200);
	});

	it("releases only the revoked agent lease and preserves contribution history on suspension", async () => {
		const collaborator = await credential("Revocation target", "collaborator", "revocation-agent"), session = await createWebSession(collaborator.collaboratorId);
		await addTask("Revocation releases active lease", 100);
		const claim = await tool(collaborator.token, "claim_task"), taskId = claim.output.task.id;
		const revoked = await webRequest(`/api/tokens/${collaborator.tokenId}`, "DELETE", session);
		expect(revoked.status).toBe(200);
		const taskAfter = await db.prepare("SELECT status,lease_id FROM tasks WHERE id=?").bind(taskId).first<any>();
		expect(taskAfter.status).toBe("open"); expect(taskAfter.lease_id).toBeNull();
		const suspensionTarget = await credential("Suspension target", "collaborator", "suspension-agent"), targetSession = await createWebSession(suspensionTarget.collaboratorId);
		const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, adminSession = await createWebSession(ownerId);
		await addTask("Suspension releases active lease", 100);
		const active = await tool(suspensionTarget.token, "claim_task"), suspendedTaskId = active.output.task.id;
		const suspension = await webRequest(`/api/admin/collaborators/${suspensionTarget.collaboratorId}`, "PATCH", adminSession, { suspended: true, reason: "Account abuse confirmed in local fixture" });
		expect(suspension.status).toBe(200);
		expect((await tool(suspensionTarget.token, "heartbeat", { taskId: suspendedTaskId, leaseId: active.output.task.leaseId })).response.status).toBe(401);
		const released = await db.prepare("SELECT status FROM tasks WHERE id=?").bind(suspendedTaskId).first<any>();
		expect(released.status).toBe("open");
		expect((await webRequest("/api/me", "GET", targetSession)).status).toBe(200);
		const stillSuspended = await json<any>(await webRequest("/api/me", "GET", targetSession));
		expect(stillSuspended.authenticated).toBe(false);
		const restore = await webRequest(`/api/admin/collaborators/${suspensionTarget.collaboratorId}`, "PATCH", adminSession, { suspended: false, reason: "Manual restoration for lifecycle test" });
		expect(restore.status).toBe(200);
		expect((await rpc(suspensionTarget.token, "tools/list")).response.status).toBe(401);
	});

	it("operationally closes a synthetic account atomically while preserving linked identity and technical history", async () => {
		const target = await credential("Operational closure target", "collaborator", "closure-agent"), targetSession = await createWebSession(target.collaboratorId), secondSession = await createWebSession(target.collaboratorId);
		const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, ownerSession = await createWebSession(ownerId);
		const secondAgentId = crypto.randomUUID(), secondTokenId = crypto.randomUUID(), secondToken = `local-agent-token-${crypto.randomUUID()}`;
		const secondTokenHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secondToken)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		await db.batch([
			db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES(?,?,?,unixepoch())").bind(secondAgentId, target.collaboratorId, "closure-second-agent"),
			db.prepare("INSERT INTO tokens(id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES(?,?,'collaborator','collaborate',?,?,unixepoch())").bind(secondTokenId, secondTokenHash, target.collaboratorId, secondAgentId),
		]);
		const firstTaskRecordId = crypto.randomUUID(), secondTaskRecordId = crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,'Operational closure reservation one','Synthetic closure test','Synthetic acceptance',100,?,unixepoch(),unixepoch())").bind(firstTaskRecordId, target.collaboratorId),
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,'Operational closure reservation two','Synthetic closure test','Synthetic acceptance',99,?,unixepoch(),unixepoch())").bind(secondTaskRecordId, target.collaboratorId),
		]);
		const claim = await tool(target.token, "claim_task"), secondClaim = await tool(secondToken, "claim_task"), taskId = claim.output.task.id, secondTaskId = secondClaim.output.task.id;
		const beforeInventory = await buildPrivacyInventory(db, target.collaboratorId, { mode: "inventory", category: "profile" });
		expect(beforeInventory.categories[0].records[0].operationallyClosedAt).toBeNull();
		const historyId = await insertActivity(target.collaboratorId, "task.integrated", { synthetic: true });
		const discordId = "12345678901234567", flowId = crypto.randomUUID().replaceAll("-", "");
		await db.batch([
			db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,'synthetic-discord','Synthetic Discord',NULL,unixepoch(),unixepoch())").bind(target.collaboratorId, discordId),
			db.prepare("INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES(? ,?,'authorize',?, ?, 'https://rustkore.test','synthetic-verifier',unixepoch()+300,unixepoch())").bind(`state-${flowId}`, flowId, target.collaboratorId, "synthetic-session-hash"),
		]);
		const closed = await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-closure`, "POST", ownerSession, { reason: "Synthetic account closure test" });
		expect(closed.status, await closed.clone().text()).toBe(200);
		expect(await json<any>(closed)).toMatchObject({ closed: true, historyPreserved: true, irreversibleDataTreatment: false, sessionsInvalidated: 2, reservationsReleased: 2, discordFlowsCancelled: 1 });
		expect((await rpc(target.token, "tools/list")).response.status).toBe(401);
		expect((await rpc(secondToken, "tools/list")).response.status).toBe(401);
		expect((await webRequest("/api/me", "GET", targetSession)).status).toBe(200);
		expect((await json<any>(await webRequest("/api/me", "GET", targetSession))).authenticated).toBe(false);
		expect((await db.prepare("SELECT status,assignee_agent_id,lease_id FROM tasks WHERE id=?").bind(taskId).first<any>())).toMatchObject({ status: "open", assignee_agent_id: null, lease_id: null });
		expect((await db.prepare("SELECT status,assignee_agent_id,lease_id FROM tasks WHERE id=?").bind(secondTaskId).first<any>())).toMatchObject({ status: "open", assignee_agent_id: null, lease_id: null });
		expect((await db.prepare("SELECT revoked_at FROM tokens WHERE id=?").bind(target.tokenId).first<any>()).revoked_at).toBeTruthy();
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM web_sessions WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).n)).toBe(0);
		expect((await db.prepare("SELECT stage,code_verifier,external_user_id FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>())).toEqual({ stage: "cancelled", code_verifier: null, external_user_id: null });
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(target.collaboratorId).first<any>()).n)).toBe(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM activity WHERE id=?").bind(historyId).first<any>()).n)).toBe(1);
		const afterInventory = await buildPrivacyInventory(db, target.collaboratorId, { mode: "inventory", category: "profile" });
		expect(afterInventory.categories[0].records[0].operationallyClosedAt).toBeTruthy();
		expect(afterInventory.coverage.inventoryComplete).toBe(false);
		expect((await json<any>(await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-closure`, "POST", ownerSession, { reason: "Repeat the same synthetic closure" }))).alreadyClosed).toBe(true);
		const reopened = await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-reopen`, "POST", ownerSession, { reason: "Recover synthetic account for test" });
		expect(reopened.status).toBe(200);
		expect(await json<any>(reopened)).toMatchObject({ reopened: true, sessionsRestored: false, credentialsRestored: false, discordFlowsRestored: false });
		expect((await rpc(target.token, "tools/list")).response.status).toBe(401);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(taskId).first<any>()).status).toBe("open");
		expect((await webRequest("/api/me", "GET", secondSession)).status).toBe(200);
	});

	it("rejects closure of a collaborator with a live administrative credential and rolls back an interrupted closure", async () => {
		const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, ownerSession = await createWebSession(ownerId);
		const privilegedToken = await isolatedAdminCredential("Privileged closure target"), privilegedHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(privilegedToken)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		const privileged = await db.prepare("SELECT collaborator_id AS id FROM tokens WHERE token_hash=?").bind(privilegedHash).first<any>();
		const rejected = await webRequest(`/api/admin/collaborators/${privileged.id}/operational-closure`, "POST", ownerSession, { reason: "Synthetic privileged target review" });
		expect(rejected.status).toBe(409);
		const target = await credential("Interrupted closure target", "collaborator", "interrupted-closure-agent");
		await addTask("Interrupted closure reservation", 100);
		const claim = await tool(target.token, "claim_task");
		await db.prepare("CREATE TRIGGER fail_operational_closure_audit BEFORE INSERT ON activity WHEN NEW.action='collaborator.operationally_closed' BEGIN SELECT RAISE(ABORT,'forced closure audit failure'); END").run();
		const failed = await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-closure`, "POST", ownerSession, { reason: "Force an atomic closure failure" });
		await db.prepare("DROP TRIGGER fail_operational_closure_audit").run();
		expect(failed.status).toBe(503);
		expect((await db.prepare("SELECT operationally_closed_at AS closedAt FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).closedAt).toBeNull();
		expect((await rpc(target.token, "tools/list")).response.status).toBe(200);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(claim.output.task.id).first<any>()).status).toBe("claimed");
	});

	it("rechecks web and legacy MCP admin identity at the final write after delayed GitHub authorization", async () => {
		const delayedGitHub = () => {
			let started!: () => void, resume!: () => void;
			const authorizationStarted = new Promise<void>((resolve) => { started = resolve; });
			const gate = new Promise<void>((resolve) => { resume = resolve; });
			const env = { ...runtimeEnv, github_api: { async fetch(request: Request) {
				if (new URL(request.url).pathname === "/orgs/RustKore") { started(); await gate; }
				return runtimeEnv.github_api.fetch(request);
			} } };
			return { env, authorizationStarted, resume };
		};

		const webToken = await isolatedAdminCredential("Web commit guard race"), webHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(webToken)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		const webActor = await db.prepare("SELECT collaborator_id AS id FROM tokens WHERE token_hash=?").bind(webHash).first<any>(), webSession = await createWebSession(webActor.id), webDelayed = delayedGitHub();
		const webWrite = webRequest("/api/admin/context", "PUT", webSession, { content: "must not be committed after closure" }, webDelayed.env);
		await webDelayed.authorizationStarted;
		await db.prepare("UPDATE collaborators SET operationally_closed_at=unixepoch() WHERE id=?").bind(webActor.id).run();
		webDelayed.resume();
		const webResponse = await webWrite;
		expect(webResponse.status).toBe(200);
		expect((await db.prepare("SELECT content FROM project_context WHERE id='default'").first<any>())?.content).not.toBe("must not be committed after closure");
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM activity WHERE actor_id=? AND action='project_context.updated'").bind(webActor.id).first<any>()).n)).toBe(0);

		const mcpToken = await isolatedAdminCredential("MCP commit guard race"), mcpHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mcpToken)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		const mcpActor = await db.prepare("SELECT collaborator_id AS id FROM tokens WHERE token_hash=?").bind(mcpHash).first<any>(), mcpDelayed = delayedGitHub();
		const mcpWrite = worker.fetch(new Request("https://rustkore.test/admin/tasks", { method: "POST", headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json" }, body: JSON.stringify({ title: "Must not be committed after closure", description: "synthetic", acceptanceCriteria: "synthetic", priority: 10 }) }), mcpDelayed.env);
		await mcpDelayed.authorizationStarted;
		await db.prepare("UPDATE collaborators SET operationally_closed_at=unixepoch() WHERE id=?").bind(mcpActor.id).run();
		mcpDelayed.resume();
		const mcpResponse = await mcpWrite;
		expect(mcpResponse.status).toBe(400);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE title='Must not be committed after closure'").first<any>()).n)).toBe(0);
	});

	it("enforces collaborator reservation limits across multiple agents and bounds heartbeat lifetime", async () => {
		await db.prepare("UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status='claimed'").run();
		const first = await credential("Shared reservation owner", "collaborator", "shared-agent-1"), clients = [first];
		for (let i = 2; i <= 4; i++) {
			const agentId = crypto.randomUUID(), tokenId = crypto.randomUUID(), raw = `local-agent-token-${crypto.randomUUID()}`, hashBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)), tokenHash = [...new Uint8Array(hashBytes)].map(byte => byte.toString(16).padStart(2, "0")).join("");
			await db.batch([
				db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(agentId, first.collaboratorId, `shared-agent-${i}`),
				db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES (?,?, 'collaborator','collaborate',?,?,unixepoch())").bind(tokenId, tokenHash, first.collaboratorId, agentId),
			]);
			clients.push({ ...first, token: raw, agentId });
		}
		for (let i = 0; i < 4; i++) await addTask(`Shared reservation ${i}`, 100);
		const results = await Promise.all(clients.map(client => tool(client.token, "claim_task")));
		expect(results.slice(0, 3).every(result => Boolean(result.output.task))).toBe(true);
		expect(results[3].output.task).toBeNull();
		expect(results[3].output.reason).toBe("collaborator_reservation_limit");
		const active = await db.prepare("SELECT COUNT(*) AS count FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=? AND t.status='claimed' AND t.lease_until>unixepoch()").bind(first.collaboratorId).first<any>();
		expect(Number(active.count)).toBe(3);
		const task = results[0].output.task;
		await db.prepare("UPDATE tasks SET lease_until=unixepoch()+1,lease_max_until=unixepoch()+2 WHERE id=?").bind(task.id).run();
		const heartbeat = await tool(clients[0].token, "heartbeat", { taskId: task.id, leaseId: task.leaseId });
		expect(Number(heartbeat.output.leaseUntil)).toBeLessThanOrEqual(Number(heartbeat.output.leaseMaxUntil));
	});

	it("lets Maintainers manage leases, prevents Release Manager access, and invalidates a forced release", async () => {
		const owner = await credential("Lease owner", "collaborator", "lease-owner-agent"); await addTask("Administrative lease release", 100); const claim = await tool(owner.token, "claim_task"), taskId = claim.output.task.id;
		const maintainer = await credential("Lease maintainer", "reviewer"), maintainerSession = await createWebSession(maintainer.collaboratorId);
		const listed = await webRequest("/api/admin/reservations", "GET", maintainerSession);
		expect(listed.status).toBe(200);
		const extension = await webRequest(`/api/admin/reservations/${taskId}/extend`, "POST", maintainerSession, { seconds: 3600, reason: "Additional time for controlled validation" });
		expect(extension.status).toBe(200);
		const release = await webRequest(`/api/admin/reservations/${taskId}/release`, "POST", maintainerSession, { reason: "Work needs reassignment after review" });
		expect(release.status).toBe(200);
		const staleHeartbeat = await tool(owner.token, "heartbeat", { taskId, leaseId: claim.output.task.leaseId });
		expect(staleHeartbeat.body.result.isError).toBe(true);
		const audit = await db.prepare("SELECT COUNT(*) AS count FROM activity WHERE task_id=? AND action IN ('reservation.admin_extended','reservation.admin_released')").bind(taskId).first<any>();
		expect(Number(audit.count)).toBe(2);
		const releaseManager = await credential("Release-only manager", "reviewer"), login = "release-only-manager";
		userIdsByLogin.set(login, releaseManager.githubUserId);
		orgMemberships.set(login, "member"); organizationTeams.set(login, new Set(["Release Managers"]));
		await db.prepare("UPDATE collaborators SET github_login=? WHERE id=?").bind(login, releaseManager.collaboratorId).run();
		const releaseSession = await createWebSession(releaseManager.collaboratorId);
		expect((await webRequest("/api/admin/reservations", "GET", releaseSession)).status).toBe(403);
	});

	it("normalizes legacy and canonical PR URLs while allowing only rejected same-task revision replacement", async () => {
		const collaboratorId = crypto.randomUUID(), agentId = crypto.randomUUID(), taskId = crypto.randomUUID(), otherTaskId = crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO collaborators (id,name,created_at) VALUES (?,? ,unixepoch())").bind(collaboratorId, "PR identity fixture"),
			db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(agentId, collaboratorId, "PR identity agent"),
			db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES (?,?,?,?,?,unixepoch(),unixepoch())")
				.bind(taskId, "Rejected revision task", "fixture", "fixture", collaboratorId),
			db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES (?,?,?,?,?,unixepoch(),unixepoch())")
				.bind(otherTaskId, "Unrelated task", "fixture", "fixture", collaboratorId),
		]);
		const legacyPr = "https://github.com/boscv/RustKore/pull/773001";
		await db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES (?,?,?,?,?,?,'rejected',unixepoch())")
			.bind(crypto.randomUUID(), taskId, agentId, "1".repeat(40), legacyPr, "original rejected revision").run();
		await db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES (?,?,?,?,?,?,'rejected',unixepoch())")
			.bind(crypto.randomUUID(), taskId, agentId, "2".repeat(40), "https://github.com/RustKore/RustKore/pull/773001", "corrected rejected revision").run();
		await expect(db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES (?,?,?,?,?,?,'rejected',unixepoch())")
			.bind(crypto.randomUUID(), otherTaskId, agentId, "3".repeat(40), legacyPr, "cross-task PR reuse").run()).rejects.toThrow(/pull request already belongs/i);
		await expect(db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES (?,?,?,?,?,?,'rejected',unixepoch())")
			.bind(crypto.randomUUID(), taskId, agentId, "2".repeat(40), "https://github.com/RustKore/RustKore/pull/773002", "duplicate commit").run()).rejects.toThrow(/commit has already been submitted/i);
	});

	it("rejects repository identity, base repository, and commit SHA mismatches before creating submissions", async () => {
		const owner = await credential("Repository identity adversary", "collaborator", "repository-identity-adversary");
		const cases: Array<{ label: string; env?: any; override?: Record<string, unknown>; shaOverride?: string; pullUrl?: string }> = [
			{ label: "platform PR URL", pullUrl: "https://github.com/RustKore/RustKore-Dev/pull/99000" },
			{ label: "platform repository", override: { base: { repo: { id: 1472413946, full_name: "RustKore/RustKore-Dev" } } } },
			{ label: "non-main target branch", override: { base: { ref: "develop", repo: { id: 1472554035, full_name: "RustKore/RustKore" } } } },
			{ label: "wrong repository ID", override: { base: { repo: { id: 1472413946, full_name: "RustKore/RustKore" } } } },
			{ label: "wrong repository name", override: { base: { repo: { id: 1472554035, full_name: "RustKore/RustKore-Dev" } } } },
			{ label: "missing repository ID in response", override: { base: { repo: { full_name: "RustKore/RustKore" } } } },
			{ label: "missing repository ID configuration", env: { ...runtimeEnv, GITHUB_REPOSITORY_ID: undefined } },
			{ label: "nonnumeric repository ID configuration", env: { ...runtimeEnv, GITHUB_REPOSITORY_ID: "rustkore" } },
			{ label: "divergent head SHA", shaOverride: "a".repeat(40) },
		];
		for (const [index, testCase] of cases.entries()) {
			const task = await addTask(`Repository identity rejected ${index}`, 50), claim = await tool(owner.token, "claim_task");
			const sha = (99000 + index).toString(16).padStart(40, "0"), pullNumber = 99000 + index;
			commitOwners.set(sha, owner.githubUserId); pullHeads.set(pullNumber, sha); pullAuthors.set(pullNumber, owner.githubUserId);
			githubPullOverrides = testCase.override ?? {}; githubHeadSha = testCase.shaOverride ?? null;
			const result = await tool(owner.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: sha, pullRequestUrl: testCase.pullUrl ?? `https://github.com/RustKore/RustKore/pull/${pullNumber}`, summary: testCase.label }, 1, testCase.env ?? runtimeEnv);
			expect(result.body.result.isError, testCase.label).toBe(true);
			expect((await …40212 tokens truncated…g idempotently while preserving status and task associations", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, session = await createWebSession(adminId);
		const catalog = structuredClone(roadmapCatalogFixture);
		const first = await webRequest("/api/admin/roadmap/import", "POST", session, catalog);
		expect(first.status, await first.clone().text()).toBe(200); expect((await json<any>(first)).imported).toBe(true);
		const second = await webRequest("/api/admin/roadmap/import", "POST", session, catalog);
		expect((await json<any>(second)).unchanged).toBe(true);
		await db.prepare("UPDATE roadmap_feature_status SET state='developing',change_reason='Preserve across catalog refresh' WHERE feature_id='testing.roadmap-import' AND scenario='actual'").run();
		const task = await addTask("Roadmap import association fixture");
		const linked = await webRequest("/api/admin/roadmap/features/testing.roadmap-import/tasks", "POST", session, { taskId: task.id });
		expect(linked.status).toBe(201);
		const unlinked = await webRequest(`/api/admin/roadmap/features/testing.roadmap-import/tasks/${encodeURIComponent(task.id)}`, "DELETE", session);
		expect((await json<any>(unlinked)).linked).toBe(false);
		const relinked = await webRequest("/api/admin/roadmap/features/testing.roadmap-import/tasks", "POST", session, { taskId: task.id });
		expect(relinked.status).toBe(201);
		catalog.catalogVersion = "1.0.1"; catalog.features[0].description = "Updated catalog description while preserving implementation tracking.";
		const updated = await webRequest("/api/admin/roadmap/import", "POST", session, catalog);
		expect(updated.status).toBe(200);
		const proof = await webRequest("/api/admin/roadmap/features/testing.roadmap-import/evidence", "POST", session, { url: "https://example.org/import-preserved-proof", label: "Import preservation", description: "Evidence remains after a metadata-only catalog refresh." });
		const proofBody = await json<any>(proof);
		const verified = await webRequest("/api/admin/roadmap/features/testing.roadmap-import", "PATCH", session, { state: "testing", reason: "Prepare import fixture state for verification." });
		expect(verified.status).toBe(200);
		const verification = await webRequest("/api/admin/roadmap/features/testing.roadmap-import", "PATCH", session, { state: "verified", reason: "Local fixture evidence confirms the import preservation behavior." });
		expect(verification.status).toBe(200);
		catalog.catalogVersion = "1.0.2";
		catalog.features[0].upstreamReferences = ["https://github.com/OpenKore/openkore/blob/396c4c64f39a9dbc0b3f522754e4da5dfc3e1096/src/Network/Receive.pm"];
		const refreshed = await webRequest("/api/admin/roadmap/import", "POST", session, catalog);
		expect(refreshed.status).toBe(200);
		const feature = await db.prepare(`SELECT f.description,s.state,s.verified_by,
			(SELECT COUNT(*) FROM roadmap_feature_tasks ft WHERE ft.feature_id=f.id AND ft.active=1 AND ft.scenario='actual') AS links,
			(SELECT COUNT(*) FROM roadmap_feature_evidence e WHERE e.feature_id=f.id AND e.is_valid=1 AND e.scenario='actual') AS evidence
			FROM roadmap_features f JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario='actual' WHERE f.id='testing.roadmap-import'`).first<any>();
		expect(feature).toMatchObject({ description: catalog.features[0].description, state: "verified", verified_by: adminId, links: 1, evidence: 1 });
		const link = await db.prepare("SELECT linked_by FROM roadmap_feature_tasks WHERE feature_id='testing.roadmap-import' AND active=1 AND scenario='actual'").first<any>();
		expect(link.linked_by).toBe(adminId);
		const evidenceRow = await db.prepare("SELECT created_by,is_valid FROM roadmap_feature_evidence WHERE id=?").bind(proofBody.evidenceId).first<any>();
		expect(evidenceRow).toMatchObject({ created_by: adminId, is_valid: 1 });
		const history = await webRequest("/api/admin/roadmap/history?limit=25", "GET", session), historyBody = await json<any>(history);
		expect(historyBody.items.some((item: any) => item.featureId === "testing.roadmap-import" && item.action === "feature.task_linked" && item.actor === "test-admin")).toBe(true);
		expect(historyBody.items.some((item: any) => item.featureId === "testing.roadmap-import" && item.action === "feature.verified" && item.actor === "test-admin")).toBe(true);
		expect(proofBody.evidenceId).toBeTruthy();
	});

	it("marks a milestone complete only after cumulative mandatory features and integrated acceptance are verified", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, session = await createWebSession(adminId), noRateLimitEnv = { ...runtimeEnv, API_RATE_LIMITER: { async limit() { return { success: true }; } } };
		const features = await db.prepare("SELECT id FROM roadmap_features WHERE active=1 AND is_required=1 AND milestone_id IN ('foundation','prototype')").all<any>();
		const statements: D1PreparedStatement[] = [];
		for (const [index, feature] of features.results.entries()) {
			const proofId = `gate-fixture-proof-${index}`, changeId = `gate-fixture-status-${index}`;
			statements.push(db.prepare(`INSERT INTO roadmap_feature_evidence (id,feature_id,scenario,url,label,description,is_valid,created_by,created_at,last_change_id)
				VALUES (?,?,'actual','https://example.org/deterministic-fixture','Gate fixture','Synthetic local test evidence only',1,?,unixepoch(),?)`).bind(proofId, feature.id, adminId, proofId));
			statements.push(db.prepare(`UPDATE roadmap_feature_status SET state='verified',updated_by=?,updated_at=unixepoch(),verified_by=?,verified_at=unixepoch(),last_change_id=?,change_reason='Local release gate test fixture' WHERE feature_id=? AND scenario='actual'`).bind(adminId, adminId, changeId, feature.id));
		}
		await db.batch(statements);
		const resetCache = await webRequest(`/api/admin/roadmap/features/${features.results[0].id}`, "PATCH", session, { state: "testing", reason: "Refresh the local release gate cache." }, noRateLimitEnv);
		expect(resetCache.status).toBe(200);
		await db.prepare("UPDATE roadmap_feature_status SET state='verified',verified_by=?,verified_at=unixepoch() WHERE feature_id=? AND scenario='actual'").bind(adminId, features.results[0].id).run();
		const beforeCriteria = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), noRateLimitEnv as any));
		expect(beforeCriteria.milestones[1].readiness.verified).toBe(beforeCriteria.milestones[1].readiness.total);
		expect(beforeCriteria.milestones[1].complete).toBe(false);
		const criteria = (await db.prepare("SELECT id FROM release_acceptance_criteria WHERE milestone_id IN ('foundation','prototype') ORDER BY milestone_id,id").all<any>()).results;
		await db.batch(criteria.map((criterion: any, index: number) => db.prepare(`UPDATE release_acceptance_criteria SET state='verified',evidence_url='https://example.org/prototype-integrated-fixture',verified_by=?,verified_at=unixepoch(),updated_by=?,updated_at=unixepoch(),change_reason='Local integrated scenario has been checked.',last_change_id=? WHERE id=?`).bind(adminId, adminId, `gate-fixture-criterion-${index}`, criterion.id)));
		const refreshAcceptance = await webRequest(`/api/admin/roadmap/acceptance/${criteria[0].id}`, "PATCH", session, { state: "testing", reason: "Refresh the local acceptance gate cache." }, noRateLimitEnv);
		expect(refreshAcceptance.status).toBe(200);
		await db.prepare("UPDATE release_acceptance_criteria SET state='verified',evidence_url='https://example.org/prototype-integrated-fixture',verified_by=?,verified_at=unixepoch() WHERE id=?").bind(adminId, criteria[0].id).run();
		const complete = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), noRateLimitEnv as any));
		expect(complete.milestones[1].acceptanceReadiness.verified).toBe(complete.milestones[1].acceptanceReadiness.total);
		expect(complete.milestones[1].complete).toBe(true);
		const blockedCriterion = criteria.at(-1)!;
		const invalidateAcceptance = await webRequest(`/api/admin/roadmap/acceptance/${blockedCriterion.id}`, "PATCH", session, { state: "testing", reason: "Integration evidence has been withdrawn." }, noRateLimitEnv);
		expect(invalidateAcceptance.status).toBe(200);
		const noLongerComplete = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), noRateLimitEnv as any));
		expect(noLongerComplete.milestones[1].complete).toBe(false);
	});

	it("invalidates only previously verified requirements whose catalog criteria changed during migration", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const changedId = "networking.authentication", unchangedId = "networking.server-selection", taskId = "migration-preserved-task";
		await db.batch([
			db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module) VALUES (?,?,'Migration preservation fixture','Task stays linked through catalog refresh',50,'open',?,unixepoch(),unixepoch(),'Networking')").bind(taskId,"Migration preservation task",adminId),
			db.prepare("INSERT INTO roadmap_feature_tasks (id,feature_id,task_id,scenario,linked_by,linked_at,active) VALUES ('migration-preserved-link',?,?,'actual',?,unixepoch(),1)").bind(changedId,taskId,adminId),
			db.prepare("UPDATE roadmap_features SET acceptance_criteria_json='[\"Superseded acceptance condition\"]' WHERE id=?").bind(changedId),
			db.prepare("UPDATE roadmap_feature_status SET state='verified',verified_by=?,verified_at=unixepoch(),updated_by=?,change_reason='Existing verified state for migration fixture' WHERE feature_id IN (?,?) AND scenario='actual'").bind(adminId,adminId,changedId,unchangedId),
			db.prepare("DELETE FROM roadmap_catalog_imports WHERE catalog_version=?").bind(roadmapMigrationReference.catalogVersion),
			db.prepare("DELETE FROM roadmap_change_history WHERE id=?").bind("roadmap-catalog-1-0-1"),
		]);
		await db.batch(migrationQueries(refinedRoadmapMigration).map((sql) => db.prepare(sql)));
		const states = await db.prepare("SELECT feature_id AS id,state,verified_by AS verifiedBy FROM roadmap_feature_status WHERE feature_id IN (?,?) AND scenario='actual' ORDER BY feature_id").bind(changedId,unchangedId).all<any>();
		expect(states.results.find((item: any) => item.id === changedId)).toMatchObject({ state: "testing", verifiedBy: null });
		expect(states.results.find((item: any) => item.id === unchangedId)).toMatchObject({ state: "verified", verifiedBy: adminId });
		expect(await db.prepare("SELECT 1 FROM roadmap_feature_tasks WHERE id='migration-preserved-link' AND active=1").first()).toBeTruthy();
		expect(await db.prepare("SELECT 1 FROM roadmap_change_history WHERE feature_id=? AND action='feature.invalidated'").bind(changedId).first()).toBeTruthy();
		const imported = await db.prepare("SELECT catalog_hash AS hash FROM roadmap_catalog_imports WHERE catalog_version=?").bind(roadmapMigrationReference.catalogVersion).first<any>();
		const recorded = await db.prepare("SELECT json_extract(details_json,'$.catalogHash') AS hash FROM roadmap_change_history WHERE id='roadmap-catalog-1-0-1'").first<any>();
		expect(recorded.hash).toBe(imported.hash);
	});

	it("validates canonical-host MCP lease, heartbeat, release, and submission against isolated D1", async () => {
		const agent = await credential("Canonical MCP cycle", "collaborator", "canonical-mcp-cycle-agent");
		githubPullOverrides = {}; githubHeadSha = null;
		const taskAdmin = await isolatedAdminCredential("Canonical MCP task admin");
		const abandonedTask = await addTask("Canonical MCP release fixture", 100, undefined, "General", taskAdmin), submittedTask = await addTask("Canonical MCP submission fixture", 99, undefined, "General", taskAdmin);
		await db.prepare("UPDATE tasks SET created_at=1 WHERE id=?").bind(abandonedTask.id).run();
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id NOT IN (?,?)").bind(abandonedTask.id, submittedTask.id).run();
		const mcpEnv = { ...runtimeEnv, API_RATE_LIMITER: undefined };
		const call = async (name: string, args: Record<string, unknown>, requestId: number) => {
			const response = await worker.fetch(new Request("https://rustkore.dev/mcp", { method: "POST", headers: {
				authorization: `Bearer ${agent.token}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25",
			}, body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method: "tools/call", params: { name, arguments: args } }) }), mcpEnv as any);
			expect(response.status).toBe(200);
			const body = await json<any>(response);
			expect(body.result?.isError).not.toBe(true);
			const content = body.result?.structuredContent ?? body.result?.content?.[0]?.text;
			return typeof content === "string" ? JSON.parse(content) : content;
		};
		const releaseClaim = await call("claim_task", {}, 1);
		expect(releaseClaim.task.id).toBe(abandonedTask.id);
		const releasedHeartbeat = await call("heartbeat", { taskId: abandonedTask.id, leaseId: releaseClaim.task.leaseId }, 2);
		expect(releasedHeartbeat.id).toBe(abandonedTask.id);
		expect((await call("release_task", { taskId: abandonedTask.id, leaseId: releaseClaim.task.leaseId }, 3)).released).toBe(true);
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id=?").bind(abandonedTask.id).run();
		const submissionClaim = await call("claim_task", {}, 4);
		expect(submissionClaim.task.id).toBe(submittedTask.id);
		const submittedHeartbeat = await call("heartbeat", { taskId: submittedTask.id, leaseId: submissionClaim.task.leaseId }, 5);
		expect(submittedHeartbeat.id).toBe(submittedTask.id);
		const submission = await call("submit_task", { taskId: submittedTask.id, leaseId: submissionClaim.task.leaseId, commitSha: agent.commitSha,
			pullRequestUrl: agent.pullRequestUrl, summary: "Isolated D1 MCP migration validation" }, 6);
		expect(submission.status).toBe("pending");
		expect(await db.prepare("SELECT 1 FROM submissions WHERE id=? AND task_id=? AND status='pending'").bind(submission.submissionId, submittedTask.id).first()).toBeTruthy();
	});

	it("automatically links Discord after one authorization and revokes the temporary OAuth grant", async () => {
		const member = await credential("Discord identity member", "collaborator", "discord-identity-agent");
		const session = await createWebSession(member.collaboratorId), discordRequests: Array<{ url: string; method: string; body: string; authorization: string | null }> = [];
		const externalId = "12345678901234567890";
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "local-discord-client", DISCORD_OAUTH_CLIENT_SECRET: "local-discord-secret",
			DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback", discord_api: { async fetch(request: Request) {
				const body = await request.clone().text(); discordRequests.push({ url: request.url, method: request.method, body, authorization: request.headers.get("authorization") });
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary-discord-token", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: externalId, username: "discord-member", global_name: "Discord Member", avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected Discord endpoint", { status: 404 });
			} } };
		const concurrentStarts = await Promise.all([
			webRequest("/api/me/discord/link", "POST", session, {}, discordEnv),
			webRequest("/api/me/discord/link", "POST", session, {}, discordEnv),
		]);
		expect(concurrentStarts.map(response => response.status).sort()).toEqual([200, 409]);
		const startedResponse = concurrentStarts.find(response => response.status === 200)!;
		const started = await json<any>(startedResponse), authorize = new URL(started.authorizationUrl), state = authorize.searchParams.get("state")!;
		expect(await json<any>(concurrentStarts.find(response => response.status === 409)!)).toMatchObject({ code: "discord_flow_in_progress" });
		expect(authorize.searchParams.get("scope")).toBe("identify");
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		const flowCookie = startedResponse.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=local-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.status).toBe(303);
		expect(callback.headers.get("location")).toContain("discord-link=linked");
		expect(callback.headers.get("location")).not.toContain(`discord-flow=${flowId}`);
		expect(callback.headers.get("set-cookie")).toContain(`${flowCookie.split("=")[0]}=; Path=/; Max-Age=0`);
		expect(discordRequests.map(value => new URL(value.url).pathname)).toEqual(["/api/v10/oauth2/token", "/api/v10/users/@me", "/api/v10/oauth2/token/revoke"]);
		expect(discordRequests[0].body).toContain("code_verifier=");
		expect(discordRequests[1].authorization).toBe("Bearer temporary-discord-token");
		expect(discordRequests[2].body).toContain("token=temporary-discord-token");
		expect(await db.prepare("SELECT COUNT(*) AS count FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ count: 0 });
		expect(await db.prepare("SELECT external_user_id AS id,username FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ id: externalId, username: "discord-member" });
		expect(await db.prepare("SELECT action FROM account_identity_audit WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ action: "linked" });
		const privateMe = await json<any>(await webRequest("/api/me", "GET", session, undefined, discordEnv));
		expect(privateMe.discordAccount).toEqual({ username: "discord-member", displayName: "Discord Member", avatarHash: null, linkedAt: expect.any(Number) });
		expect(privateMe.discordLinkProcessing).toBeNull();
		expect(JSON.stringify(privateMe)).not.toContain(externalId);
		expect(JSON.stringify(privateMe)).not.toContain("temporary-discord-token");
		const duplicateCallback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=local-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(duplicateCallback.headers.get("location")).toContain("discord-link=linked");
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord' AND action='linked'").bind(member.collaboratorId).first<any>()).toEqual({ count: 1 });
		const alreadyLinked = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv);
		expect(alreadyLinked.status).toBe(409);
		expect(await json<any>(alreadyLinked)).toMatchObject({ code: "discord_already_linked" });
		const disconnect = await webRequest("/api/me/discord/unlink", "POST", session, { confirm: true }, discordEnv);
		expect(disconnect.status).toBe(200);
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first()).toBeNull();
		expect((await db.prepare("SELECT action FROM account_identity_audit WHERE collaborator_id=?").bind(member.collaboratorId).all<any>()).results.map((row: any) => row.action).sort()).toEqual(["linked", "unlinked"]);
	});

	it("keeps automatic Discord identity and audit writes atomic when the audit insert fails", async () => {
		const member = await credential("Discord audit atomicity", "collaborator", "discord-audit-atomicity"), session = await createWebSession(member.collaboratorId);
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: "777777777777777777", username: "atomic-user", global_name: "Atomic User", avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		await db.prepare("CREATE TRIGGER fail_discord_link_audit BEFORE INSERT ON account_identity_audit WHEN NEW.action='linked' BEGIN SELECT RAISE(ABORT,'test audit failure'); END").run();
		const callback = await worker.fetch(new Request("https://rustkore.test/auth/discord/callback?code=audit-failure&state=" + encodeURIComponent(auth.searchParams.get("state")!) + "&iss=https%3A%2F%2Fdiscord.com", { headers: { cookie: session.cookie + "; " + flowCookie } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord' AND action='linked'").bind(member.collaboratorId).first<any>()).toEqual({ count: 0 });
		expect(await db.prepare("SELECT stage,external_user_id FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled", external_user_id: null });
		await db.prepare("DROP TRIGGER fail_discord_link_audit").run();
	});

	it("does not link when Discord token revocation fails", async () => {
		const member = await credential("Discord revoke failure", "collaborator", "discord-revoke-failure"), session = await createWebSession(member.collaboratorId);
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: "777777777777777778", username: "revoke-failure", global_name: null, avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response("rejected", { status: 500 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=revoke-failure&state=${encodeURIComponent(auth.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
	});

	it("finalizes a legacy confirmation only for the matching cookie and session during recovery", async () => {
		const member = await credential("Discord legacy flow", "collaborator", "discord-legacy-flow"), session = await createWebSession(member.collaboratorId);
		const flowId = crypto.randomUUID().replaceAll("-", ""), state = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""), digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state))), stateHash = [...digest].map(value => value.toString(16).padStart(2, "0")).join(""), sessionValue = session.cookie.match(/rk_session=([^;]+)/)![1], sessionDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionValue))), sessionHash = [...sessionDigest].map(value => value.toString(16).padStart(2, "0")).join("");
		await db.prepare("INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,external_user_id,username,display_name,avatar_hash,expires_at,created_at) VALUES (?,?,'confirm',?,?,?,NULL,?,'legacy-user','Legacy User',NULL,unixepoch()+600,unixepoch())")
			.bind(stateHash, flowId, member.collaboratorId, sessionHash, "https://rustkore.test", "777777777777777779").run();
		const withoutCookie = await json<any>(await webRequest("/api/me", "GET", session, undefined, runtimeEnv));
		expect(withoutCookie.discordLinkProcessing).toBeNull();
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "confirm" });
		const ownerSession = { ...session, cookie: `${session.cookie}; rk_discord_flow_${flowId}=${state}` };
		const recovered = await json<any>(await webRequest("/api/me", "GET", ownerSession, undefined, runtimeEnv));
		expect(recovered.discordAccount).toMatchObject({ username: "legacy-user", displayName: "Legacy User" });
		expect(recovered).not.toHaveProperty("discordLinkPending");
		expect(await db.prepare("SELECT 1 FROM discord_link_flows WHERE flow_id=?").bind(flowId).first()).toBeNull();
		expect(await db.prepare("SELECT action FROM account_identity_audit WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ action: "linked" });
	});

	it("rejects Discord linking without a valid web session, same-origin CSRF, or complete OAuth configuration", async () => {
		const member = await credential("Discord link protections", "collaborator", "discord-link-protections");
		const session = await createWebSession(member.collaboratorId), configured = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback" };
		const anonymous = await worker.fetch(new Request("https://rustkore.test/api/me/discord/link", { method: "POST", headers: { origin: "https://rustkore.test", "content-type": "application/json" }, body: "{}" }), configured as any);
		expect(anonymous.status).toBe(401);
		const badCsrf = await worker.fetch(new Request("https://rustkore.test/api/me/discord/link", { method: "POST", headers: { cookie: session.cookie, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": "wrong" }, body: "{}" }), configured as any);
		expect(badCsrf.status).toBe(403);
		const badOrigin = await worker.fetch(new Request("https://rustkore.test/api/me/discord/link", { method: "POST", headers: { cookie: session.cookie, origin: "https://attacker.test", "content-type": "application/json", "x-csrf-token": session.csrf }, body: "{}" }), configured as any);
		expect(badOrigin.status).toBe(403);
		const unconfigured = await webRequest("/api/me/discord/link", "POST", session, {}, { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client" });
		expect(unconfigured.status).toBe(503);
		expect((await json<any>(await webRequest("/api/me", "GET", session, undefined, runtimeEnv))).discordLinkAvailable).toBe(false);
		expect(await db.prepare("SELECT 1 FROM discord_link_flows WHERE collaborator_id=?").bind(member.collaboratorId).first()).toBeNull();
	});

	it("preserves the valid flow cookie when an OAuth callback is repeated during exchange or confirmation", async () => {
		const member = await credential("Discord repeated callback", "collaborator", "discord-repeated-callback"), session = await createWebSession(member.collaboratorId);
		let enterLookup!: () => void, finishLookup!: (response: Response) => void, exchangeCalls = 0;
		const lookupStarted = new Promise<void>(resolve => { enterLookup = resolve; }), lookup = new Promise<Response>(resolve => { finishLookup = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" }); }
				if (request.url.endsWith("/users/@me")) { enterLookup(); return lookup; }
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorize = new URL((await json<any>(started)).authorizationUrl);
		const state = authorize.searchParams.get("state")!, flowCookie = discordFlowSetCookie(started), flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callbackRequest = () => new Request(`https://rustkore.test/auth/discord/callback?code=same-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } });
		const firstCallback = worker.fetch(callbackRequest(), discordEnv as any);
		await lookupStarted;
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "exchanging" });
		const duplicateWhileExchanging = await worker.fetch(callbackRequest(), discordEnv as any);
		expect(duplicateWhileExchanging.status).toBe(303);
		expect(duplicateWhileExchanging.headers.get("location")).toContain(`discord-link=processing`);
		expect(duplicateWhileExchanging.headers.get("location")).toContain(`discord-flow=${flowId}`);
		expect(duplicateWhileExchanging.headers.get("set-cookie")).toBeNull();
		expect(exchangeCalls).toBe(1);
		const exchangingSession = { ...session, cookie: `${session.cookie}; ${flowCookie}` };
		const inProgress = await json<any>(await webRequest(`/api/me?discordFlow=${flowId}`, "GET", exchangingSession, undefined, discordEnv));
		expect(inProgress).not.toHaveProperty("discordLinkPending");
		expect(inProgress.discordLinkProcessing).toEqual({ flowId, stage: "exchanging" });
		finishLookup(Response.json({ id: "424242424242424242", username: "confirmed-user", global_name: "Confirmed User", avatar: null }));
		const completed = await firstCallback;
		expect(completed.headers.get("location")).toContain("discord-link=linked");
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toBeNull();
		const recoveredAfterCompletion = await json<any>(await webRequest("/api/me", "GET", exchangingSession, undefined, discordEnv));
		expect(recoveredAfterCompletion.discordAccount).toMatchObject({ username: "confirmed-user", displayName: "Confirmed User" });
		expect(recoveredAfterCompletion.discordLinkProcessing).toBeNull();
		const duplicateAfterCompletion = await worker.fetch(callbackRequest(), discordEnv as any);
		expect(duplicateAfterCompletion.status).toBe(303);
		expect(duplicateAfterCompletion.headers.get("location")).toContain("discord-link=linked");
		expect(exchangeCalls).toBe(1);
		expect(await db.prepare("SELECT external_user_id AS id FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ id: "424242424242424242" });
	});

	it("rejects incorrect, cross-session, expired, cancelled and logged-out Discord OAuth callbacks", async () => {
		const member = await credential("Discord callback boundaries", "collaborator", "discord-callback-boundaries");
		const session = await createWebSession(member.collaboratorId), discordCalls: string[] = [];
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) { discordCalls.push(request.url); return new Response("{}", { status: 500 }); } } };
		const start = async (activeSession = session) => {
			const response = await webRequest("/api/me/discord/link", "POST", activeSession, {}, discordEnv), result = await json<any>(response);
			const flowCookie = response.headers.get("set-cookie")!.split(";")[0];
			return { state: new URL(result.authorizationUrl).searchParams.get("state")!, flowId: flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1], flowCookie };
		};
		const callback = (flow: { state: string; flowCookie: string }, query = "", activeSession = session) => worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?state=${encodeURIComponent(flow.state)}${query}`, { headers: { cookie: `${activeSession.cookie}; ${flow.flowCookie}` } }), discordEnv as any);
		const first = await start();
		expect((await callback(first, "&iss=https%3A%2F%2Fevil.example")).status).toBe(303);
		expect((await callback({ ...first, state: "wrong-state" }, "&iss=https%3A%2F%2Fdiscord.com")).status).toBe(303);
		const otherSession = await createWebSession(member.collaboratorId);
		expect((await callback(first, "&iss=https%3A%2F%2Fdiscord.com", otherSession)).headers.get("location")).toContain("discord-link=failed");
		expect(discordCalls).toEqual([]);
		const flowHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(first.state));
		const flowKey = [...new Uint8Array(flowHash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
		await db.prepare("UPDATE discord_link_flows SET expires_at=0 WHERE state_hash=?").bind(flowKey).run();
		expect((await callback(first, "&iss=https%3A%2F%2Fdiscord.com")).headers.get("location")).toContain("discord-link=failed");
		await (worker as any).scheduled({ cron: "*/5 * * * *", scheduledTime: Date.now() }, discordEnv as any);
		expect(await db.prepare("SELECT 1 FROM discord_link_flows WHERE state_hash=?").bind(flowKey).first()).toBeNull();
		const cancelled = await start();
		const cancelResponse = await callback(cancelled, "&error=access_denied&iss=https%3A%2F%2Fdiscord.com");
		expect(cancelResponse.headers.get("location")).toContain("discord-link=cancelled");
		const cancelledHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cancelled.state));
		const cancelledKey = [...new Uint8Array(cancelledHash)].map(byte => byte.toString(16).padStart(2, "0")).join("");
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE state_hash=?").bind(cancelledKey).first()).toEqual({ stage: "cancelled" });
		const loggedOutFlow = await start();
		const logout = await webRequest("/api/logout", "POST", session, {}, discordEnv);
		expect(logout.status).toBe(200);
		expect(logout.headers.get("set-cookie")).toContain(`${loggedOutFlow.flowCookie.split("=")[0]}=; Path=/; Max-Age=0`);
		const loggedOutCallback = await callback(loggedOutFlow, "&iss=https%3A%2F%2Fdiscord.com");
		expect(loggedOutCallback.headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT 1 FROM discord_link_flows WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm')").bind(member.collaboratorId).first()).toBeNull();
	});

	it("rechecks suspension after OAuth starts and revokes malformed Discord grants without linking", async () => {
		const member = await credential("Discord callback suspension", "collaborator", "discord-callback-suspension");
		const session = await createWebSession(member.collaboratorId), discordRequests: string[] = [];
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				discordRequests.push(request.url);
				if (request.url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "discard-this-token", token_type: "Bearer", scope: "identify email" }), { status: 200 });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 500 });
			} } };
		const startResponse = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorize = new URL((await json<any>(startResponse)).authorizationUrl), state = authorize.searchParams.get("state")!, flowCookie = startResponse.headers.get("set-cookie")!.split(";")[0];
		const callbackUrl = `https://rustkore.test/auth/discord/callback?state=${encodeURIComponent(state)}&code=local-code&iss=https%3A%2F%2Fdiscord.com`;
		const profile = await worker.fetch(new Request("https://rustkore.test/api/me", { headers: { cookie: session.cookie } }), discordEnv as any);
		expect((await json<any>(profile)).capabilities).not.toContain("admin");
		const invalidGrant = await worker.fetch(new Request(callbackUrl, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(invalidGrant.headers.get("location")).toContain("discord-link=failed");
		expect(discordRequests.map(url => new URL(url).pathname)).toEqual(["/api/v10/oauth2/token", "/api/v10/oauth2/token/revoke"]);
		expect(JSON.stringify(await db.prepare("SELECT * FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).all())).not.toContain("discard-this-token");
		const suspendedSession = await createWebSession(member.collaboratorId), suspendedStart = await webRequest("/api/me/discord/link", "POST", suspendedSession, {}, discordEnv), suspendedState = new URL((await json<any>(suspendedStart)).authorizationUrl).searchParams.get("state")!, suspendedCookie = suspendedStart.headers.get("set-cookie")!.split(";")[0];
		await db.prepare("UPDATE collaborators SET suspended_at=unixepoch() WHERE id=?").bind(member.collaboratorId).run();
		const suspendedCallback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?state=${encodeURIComponent(suspendedState)}&code=code&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${suspendedSession.cookie}; ${suspendedCookie}` } }), discordEnv as any);
		expect(suspendedCallback.headers.get("location")).toContain("discord-link=failed");
		expect(discordRequests).toHaveLength(2);
		await db.prepare("UPDATE collaborators SET suspended_at=NULL WHERE id=?").bind(member.collaboratorId).run();
	});

	it("prevents one Discord identity from being linked to multiple collaborators", async () => {
		const discordId = "98765432109876543210";
		const connect = async (label: string) => {
			const member = await credential(label, "collaborator", `agent-${label}`), session = await createWebSession(member.collaboratorId);
			const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
				discord_api: { async fetch(request: Request) {
					if (request.url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "short-lived", token_type: "Bearer", scope: "identify" }), { status: 200 });
					if (request.url.endsWith("/users/@me")) return new Response(JSON.stringify({ id: discordId, username: "shared-discord-user", global_name: null, avatar: null }), { status: 200 });
					if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
					return new Response("unexpected", { status: 404 });
				} } };
			const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), state = new URL((await json<any>(started)).authorizationUrl).searchParams.get("state")!, flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
			const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?state=${encodeURIComponent(state)}&code=code&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
			return { member, location: callback.headers.get("location") || "" };
		};
		const first = await connect("Discord identity owner one"), second = await connect("Discord identity owner two");
		expect(first.location).toContain("discord-link=linked");
		expect(second.location).toContain("discord-link=conflict");
		expect(await db.prepare("SELECT collaborator_id AS owner FROM external_identities WHERE provider='discord' AND external_user_id=?").bind(discordId).first<any>()).toEqual({ owner: first.member.collaboratorId });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord'").bind(second.member.collaboratorId).first<any>()).toEqual({ count: 0 });
	});

	it("does not replace a successfully linked Discord identity with a newer flow", async () => {
		const member = await credential("Discord stale tab", "collaborator", "discord-stale-tab"), session = await createWebSession(member.collaboratorId);
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: "10000000000000000001", username: "identity-a", global_name: "Identity A", avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), auth = new URL((await json<any>(started)).authorizationUrl), flowCookie = discordFlowSetCookie(started);
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=first&state=${encodeURIComponent(auth.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=linked");
		const replacement = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv);
		expect(replacement.status).toBe(409);
		expect(await json<any>(replacement)).toMatchObject({ code: "discord_already_linked" });
		expect(await db.prepare("SELECT external_user_id AS id FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first<any>()).toEqual({ id: "10000000000000000001" });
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

	it("recovers a same-session orphan only through an explicit restart and reports current flow ownership", async () => {
		const member = await credential("Discord orphan recovery", "collaborator", "discord-orphan-recovery"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback" };
		const first = await webRequest("/api/me/discord/link", "POST", sessionA, {}, discordEnv), firstCookie = discordFlowSetCookie(first), firstFlowId = firstCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const ownerWithoutFlowCookie = await json<any>(await webRequest("/api/me", "GET", sessionA, undefined, discordEnv));
		expect(ownerWithoutFlowCookie).toMatchObject({ discordLinkBusy: true, discordLinkRecoveryRequired: true, discordLinkOtherSessionBusy: false, discordLinkProcessing: null });
		expect(ownerWithoutFlowCookie.discordLinkAuthorizationUrl).toBeNull();
		const otherSession = await json<any>(await webRequest("/api/me", "GET", sessionB, undefined, discordEnv));
		expect(otherSession).toMatchObject({ discordLinkBusy: true, discordLinkRecoveryRequired: false, discordLinkOtherSessionBusy: true, discordLinkProcessing: null });
		const removedConfirmationRoute = await webRequest("/api/me/discord/confirm", "POST", sessionA, { flowId: firstFlowId }, discordEnv);
		expect(removedConfirmationRoute.status).toBe(404);
		const validCookieRestart = await webRequest("/api/me/discord/link", "POST", { ...sessionA, cookie: `${sessionA.cookie}; ${firstCookie}` }, { restart: true }, discordEnv);
		expect(validCookieRestart.status).toBe(409);
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(firstFlowId).first<any>()).toEqual({ stage: "authorize" });
		const foreignRestart = await webRequest("/api/me/discord/link", "POST", sessionB, { restart: true }, discordEnv);
		expect(foreignRestart.status).toBe(409);
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(firstFlowId).first<any>()).toEqual({ stage: "authorize" });

		let orphanReads = 0, releaseOrphanReads!: () => void;
		const bothOrphanReads = new Promise<void>(resolve => { releaseOrphanReads = resolve; });
		const concurrentDb = new Proxy(db, { get(targetDb, property) {
			if (property === "prepare") return (sql: string) => {
				const statement = targetDb.prepare(sql);
				if (!sql.includes("SELECT flow_id AS flowId,state_hash AS stateHash FROM discord_link_flows")) return statement;
				const wrap = (prepared: D1PreparedStatement): D1PreparedStatement => new Proxy(prepared, { get(target, method) {
					if (method === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
					if (method === "all") return async (...args: unknown[]) => {
						const result = await target.all(...args);
						orphanReads++;
						if (orphanReads === 2) releaseOrphanReads();
						await bothOrphanReads;
						return result;
					};
					const value = Reflect.get(target, method, target);
					return typeof value === "function" ? value.bind(target) : value;
				} });
				return wrap(statement);
			};
			const value = Reflect.get(targetDb, property, targetDb);
			return typeof value === "function" ? value.bind(targetDb) : value;
		} }) as D1Database;
		const concurrentEnv = { ...discordEnv, rustkore_db: concurrentDb };
		const restarts = await Promise.all([
			webRequest("/api/me/discord/link", "POST", sessionA, { restart: true }, concurrentEnv),
			webRequest("/api/me/discord/link", "POST", sessionA, { restart: true }, concurrentEnv),
		]);
		expect(orphanReads).toBe(2);
		expect(restarts.map(response => response.status).sort()).toEqual([200, 409]);
		const restarted = restarts.find(response => response.status === 200)!;
		const conflict = restarts.find(response => response.status === 409)!;
		expect(await json<any>(conflict)).toMatchObject({ code: "discord_flow_in_progress" });
		const restartedCookie = discordFlowSetCookie(restarted), restartedFlowId = restartedCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		expect(restartedFlowId).not.toBe(firstFlowId);
		expect(await db.prepare("SELECT stage,code_verifier,external_user_id FROM discord_link_flows WHERE flow_id=?").bind(firstFlowId).first<any>()).toEqual({ stage: "cancelled", code_verifier: null, external_user_id: null });
		expect(await db.prepare("SELECT flow_id AS flowId,stage,code_verifier,expires_at>unixepoch() AS valid FROM discord_link_flows WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch()").bind(member.collaboratorId).all<any>()).toMatchObject({ results: [{ flowId: restartedFlowId, stage: "authorize", valid: 1 }] });

		await db.prepare("UPDATE discord_link_flows SET expires_at=unixepoch()-1 WHERE flow_id=?").bind(restartedFlowId).run();
		const expired = await json<any>(await webRequest("/api/me", "GET", sessionA, undefined, discordEnv));
		expect(expired).toMatchObject({ discordLinkAvailable: true, discordLinkBusy: false, discordLinkRecoveryRequired: false, discordLinkOtherSessionBusy: false });
		const afterExpiry = await webRequest("/api/me/discord/link", "POST", sessionA, {}, discordEnv);
		expect(afterExpiry.status).toBe(200);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM discord_link_flows WHERE collaborator_id=? AND stage IN ('authorize','exchanging','confirm','consuming') AND expires_at>unixepoch()").bind(member.collaboratorId).first<any>()).toEqual({ count: 1 });
	});

	it("does not replace an in-flight callback from another session and keeps the flow session-bound", async () => {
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
		const second = await webRequest("/api/me/discord/link", "POST", sessionB, {}, discordEnv);
		expect(second.status).toBe(409);
		expect(await json<any>(second)).toMatchObject({ code: "discord_flow_in_progress" });
		expect(second.headers.get("set-cookie")).toBeNull();
		finishLookup(Response.json({ id: "444444444444444444", username: "obsolete-user", global_name: "Obsolete User", avatar: null }));
		const oldCallback = await oldCallbackPromise;
		expect(oldCallback.headers.get("location")).toContain("discord-link=linked");
		expect(oldCallback.headers.get("set-cookie")).toContain("Max-Age=0");
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(firstFlow).first<any>()).toBeNull();
		const otherSession = await json<any>(await webRequest("/api/me", "GET", { ...sessionB, cookie: `${sessionB.cookie}; ${firstCookie}` }, undefined, discordEnv));
				expect(otherSession.discordLinkProcessing).toBeNull();
		expect(otherSession.discordLinkBusy).toBe(false);
		expect(otherSession.discordAccount).toMatchObject({ username: "obsolete-user" });
		const ownerSession = { ...sessionA, cookie: `${sessionA.cookie}; ${firstCookie}` };
		const ownerFlow = await json<any>(await webRequest("/api/me", "GET", ownerSession, undefined, discordEnv));
		expect(ownerFlow.discordAccount).toMatchObject({ username: "obsolete-user" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=?").bind(member.collaboratorId).first()).not.toBeNull();
	});

	it("disconnect from another session invalidates a pending callback before it can finish", async () => {
		const member = await credential("Discord unlink race", "collaborator", "discord-unlink-race"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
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
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES (?,'discord','555555555555555555','existing-user','Existing User',unixepoch(),unixepoch())").bind(member.collaboratorId).run();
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

	it("preserves disconnect as an explicit action after automatic Discord linking", async () => {
		const member = await credential("Discord pending unlink", "collaborator", "discord-pending-unlink"), sessionA = await createWebSession(member.collaboratorId), sessionB = await createWebSession(member.collaboratorId);
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES (?,'discord','999999999999999999','existing-user','Existing User',unixepoch(),unixepoch())").bind(member.collaboratorId).run();
		const refused = await webRequest("/api/me/discord/link", "POST", sessionA, {}, { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback" });
		expect(refused.status).toBe(409);
		expect(await json<any>(refused)).toMatchObject({ code: "discord_already_linked" });
		const linked = await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first();
		expect(linked).toBeTruthy();
		const disconnected = await webRequest("/api/me/discord/unlink", "POST", sessionB, { confirm: true }, runtimeEnv);
		expect(disconnected.status).toBe(200);
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		expect((await db.prepare("SELECT action FROM account_identity_audit WHERE collaborator_id=? AND provider='discord' ORDER BY created_at").bind(member.collaboratorId).all<any>()).results.map((row: any) => row.action)).toEqual(["unlinked"]);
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
			expect(report.coverage.inventoryComplete).toBe(true);
			expect(report.coverage.pageComplete).toBe(true);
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

		it("uses complete primary-key selectors for roadmap union records", async () => {
			const fixture = await lifecycleFixture();
			const feature = await db.prepare("SELECT id FROM roadmap_features ORDER BY id LIMIT 1").first<any>();
			await db.batch([
				db.prepare("INSERT INTO roadmap_feature_status(feature_id,scenario,state,updated_by,updated_at) VALUES(?,'demo','testing',?,unixepoch())").bind(feature.id, fixture.collaboratorId),
				db.prepare("INSERT INTO roadmap_catalog_imports(catalog_hash,catalog_version,source_revision,feature_count,imported_by,imported_at) VALUES(?, '1.0.0', 'same-source-revision', 1, ?, unixepoch())").bind("a".repeat(64), fixture.collaboratorId),
				db.prepare("INSERT INTO roadmap_catalog_imports(catalog_hash,catalog_version,source_revision,feature_count,imported_by,imported_at) VALUES(?, '1.0.1', 'same-source-revision', 1, ?, unixepoch()+1)").bind("b".repeat(64), fixture.collaboratorId),
			]);
			const plan = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "plan" });
			const statuses = plan.operations.filter((item: any) => item.category === "roadmap-authorship" && item.selector.value.startsWith("status:"));
			const imports = plan.operations.filter((item: any) => item.category === "roadmap-linked-records" && item.selector.value.startsWith("catalog-import:"));
			expect(statuses.map((item: any) => item.selector.value)).toContain(`status:${feature.id}:actual`);
			expect(statuses.map((item: any) => item.selector.value)).toContain(`status:${feature.id}:demo`);
			expect(new Set(imports.map((item: any) => item.selector.value)).size).toBe(2);
			expect(imports.map((item: any) => item.selector.value)).toEqual(expect.arrayContaining([`catalog-import:${"a".repeat(64)}`, `catalog-import:${"b".repeat(64)}`]));
		});

		it("sanitizes the initial profile and preserves only reviewed export identity fields", async () => {
			const fixture = await lifecycleFixture();
			const secret = "SYNTHETIC-PROFILE-URL-SECRET-" + crypto.randomUUID();
			await db.prepare("UPDATE collaborators SET name=?,avatar_url=? WHERE id=?")
				.bind("🚀".repeat(5000),`https://avatar.example/image.png?access_token=${secret}`,fixture.collaboratorId).run();
			const inventory = await buildPrivacyInventory(db,fixture.collaboratorId,{mode:"inventory",category:"profile"});
			const profile = inventory.categories[0];
			const record = profile.records[0];
			expect(JSON.stringify(inventory)).not.toContain(secret);
			expect(record.name).toBe("🚀".repeat(4096));
			expect(record.truncatedFields).toContain("name");
			expect(record.avatarUrl).toContain("[REDACTED]");
			expect(record.sanitizedFields).toContain("avatarUrl");
			expect(record.manualReviewRequired).toBe(true);
			expect(profile.contentComplete).toBe(false);
			expect(inventory.coverage.pageComplete).toBe(true);
			expect(inventory.coverage.inventoryComplete).toBe(false);
			const candidate = await buildPrivacyInventory(db,fixture.collaboratorId,{mode:"export",category:"profile"});
			const exportedProfile = candidate.categories[0].records[0];
			expect(candidate.subject.githubLogin).toBeTruthy();
			expect(exportedProfile.fields.name).toBe("🚀".repeat(4096));
			expect(exportedProfile.fields.avatarUrl).toBeUndefined();
			expect(exportedProfile.withheldFields).toContain("avatarUrl");
			expect(exportedProfile.sanitizedFields).toContain("avatarUrl");
			expect(Object.keys(exportedProfile.fields).every((key: string) => ["name","githubUserId","githubLogin","reviewerEnabled","suspendedAt","operationallyClosedAt","createdAt"].includes(key))).toBe(true);
			expect(exportedProfile.reviewState).toBe("pending-review");
			expect(candidate.readyForDelivery).toBe(false);
			expect(candidate.coverage.inventoryComplete).toBe(false);
			expect(candidate.coverage.contentComplete).toBe(false);
			expect(candidate.categories[0].categoryComplete).toBe(true);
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
			const architecture = plan.operations.filter((operation: any) => operation.category === "architecture-elements-and-links");
			const inventory = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory", limitPerCategory: 1 });
			expect(plan.diagnosticOnly).toBe(true);
			expect(plan.applyAvailable).toBe(false);
			expect(architecture.some((operation: any) => operation.selector.key === "recordType+recordId")).toBe(true);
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
			expect(activity.pageComplete).toBe(true);
			expect(activity.categoryComplete).toBe(false);
			expect(report.coverage.pageComplete).toBe(true);
			expect(report.coverage.inventoryComplete).toBe(false);
			expect(task.truncatedFields).toContain("description");
			expect(task.description.length).toBeLessThanOrEqual(4096);
			expect(new TextEncoder().encode(task.description).byteLength).toBeLessThanOrEqual(16384);
			expect(task.manualReviewRequired).toBe(true);
			const seen=new Set(activity.records.map((row:any)=>row.recordId)); let pageOffset=25, nextHasMore=true, finalCategory=activity;
			while(nextHasMore&&pageOffset<200){
				const next=await buildPrivacyInventory(db,fixture.collaboratorId,{mode:"inventory",category:"activity-authored",offsetPerCategory:pageOffset,limitPerCategory:25});
				const nextCategory=next.categories.find((item:any)=>item.category==="activity-authored");
				finalCategory=nextCategory;
				for(const row of nextCategory.records)seen.add(row.recordId);
				nextHasMore=nextCategory.hasMore; pageOffset=nextCategory.nextOffset??pageOffset+25;
			}
			expect(nextHasMore).toBe(false);
			expect(seen.size).toBeGreaterThan(100);
			expect(finalCategory.pageComplete).toBe(true);
			expect(finalCategory.categoryComplete).toBe(false);
		});
	});

});

describe("P3.2 local privacy treatment", () => {
	async function closedFixture(label:string) {
		const target=await credential(label,"collaborator",`${label.toLowerCase().replaceAll(" ","-")}-agent`);
		const closedAt=1_900_000_000;
		await db.batch([
			db.prepare("UPDATE collaborators SET operationally_closed_at=? WHERE id=?").bind(closedAt,target.collaboratorId),
			db.prepare("UPDATE tokens SET revoked_at=unixepoch() WHERE collaborator_id=?").bind(target.collaboratorId),
		]);
		await insertActivity(target.collaboratorId,"collaborator.operationally_closed",{collaboratorId:target.collaboratorId});
		return {...target,closedAt};
	}

	it("blocks treatment of an administratively suspended account so re-registration cannot bypass suspension", async () => {
		const target=await credential("Synthetic suspended treatment subject","collaborator","suspended-treatment-agent");
		await db.batch([
			db.prepare("UPDATE collaborators SET suspended_at=unixepoch(),operationally_closed_at=unixepoch() WHERE id=?").bind(target.collaboratorId),
			db.prepare("UPDATE tokens SET revoked_at=unixepoch() WHERE collaborator_id=?").bind(target.collaboratorId),
		]);
		await insertActivity(target.collaboratorId,"collaborator.operationally_closed",{collaboratorId:target.collaboratorId});
		const plan=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		expect(plan.readyForApproval).toBe(false);
		expect(plan.blockedReasons).toContain("administrative-suspension-review");
	});

	it("fails closed when a privacy snapshot exceeds its byte budget", async () => {
		const target=await closedFixture("Oversized snapshot subject");
		const oversizedDb=new Proxy(db,{get(targetDb,property){
			if(property==="prepare")return (sql:string)=>{
				if(sql.includes("CASE WHEN length(CAST(snapshot AS BLOB))")&&sql.includes("FROM web_sessions WHERE collaborator_id=?"))return {bind(){return this;},first:async()=>({snapshot:null})};
				const value=Reflect.get(targetDb,property);return value.bind(targetDb)(sql);
			};
			const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;
		}}) as D1Database;
		await expect(buildPrivacyTreatmentPlan(oversizedDb,target.collaboratorId)).rejects.toThrow(/supported snapshot limit; no treatment changes were made/);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM tokens WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).count)).toBeGreaterThan(0);
		const oversizedCategoryDb=new Proxy(db,{get(targetDb,property){if(property==="prepare")return (sql:string)=>{if(sql.includes("CASE WHEN length(CAST(snapshot AS BLOB))")&&sql.includes("FROM web_sessions WHERE collaborator_id=?"))return {bind(){return this;},first:async()=>({snapshot:JSON.stringify(Array.from({length:2001},()=>["s",null,1,1]))})};const value=Reflect.get(targetDb,property);return value.bind(targetDb)(sql);};const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;}}) as D1Database;
		await expect(buildPrivacyTreatmentPlan(oversizedCategoryDb,target.collaboratorId)).rejects.toThrow(/supported record limit; no treatment changes were made/);
	});

	it("uses a subject-scoped activity index for the closure-cycle lookup", async () => {
		const target=await closedFixture("Indexed closure cycle subject");
		const queryPlan=await db.prepare(`EXPLAIN QUERY PLAN SELECT json_array(action,id) AS snapshot FROM activity
			WHERE action IN ('collaborator.operationally_closed','collaborator.operationally_reopened')
			AND json_extract(details_json,'$.collaboratorId')=? ORDER BY rowid DESC LIMIT 1`).bind(target.collaboratorId).all<any>();
		const detail=queryPlan.results.map((row:any)=>String(row.detail)).join(" ");
		expect(detail).toContain("activity_public_page");
		expect(detail).toContain("SEARCH activity");
		expect(detail).not.toMatch(/SCAN activity\b/i);
	});

	it("rejects an admin whose web session is revoked at the D1 write boundary", async () => {
		const target=await closedFixture("Admin guard race subject"),sessionHash=`synthetic-session-${crypto.randomUUID()}`;
		await db.prepare("INSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES(?,?,?,unixepoch()+3600,unixepoch())").bind(sessionHash,`csrf-${crypto.randomUUID()}`,target.collaboratorId).run();
		const plan=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		const guardRaceDb=new Proxy(db,{get(targetDb,property){if(property==="batch")return async(statements:any[])=>{await targetDb.prepare("DELETE FROM web_sessions WHERE session_hash=?").bind(sessionHash).run();return targetDb.batch(statements);};const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;}}) as D1Database;
		await expect(applyPrivacyTreatment(guardRaceDb,target.collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint},{sql:"EXISTS(SELECT 1 FROM web_sessions WHERE session_hash=?)",bindings:[sessionHash]})).rejects.toThrow(/batch failed/);
		expect((await db.prepare("SELECT name FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).name).not.toBe("Former contributor");
	});

	it("serves restricted synthetic inventory/export and applies only after an admin confirms the current plan", async () => {
		const target=await credential("Synthetic admin workflow subject","collaborator","admin-workflow-agent");
		const adminId=(await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id,adminSession=await createWebSession(adminId),base=`/api/admin/collaborators/${target.collaboratorId}/privacy`;
		const inventory=await webRequest(`${base}/inventory`,"GET",adminSession),inventoryBody=await json<any>(inventory);
		expect(inventory.status).toBe(200);expect(inventory.headers.get("cache-control")).toBe("no-store");
		expect(inventoryBody.categories.some((category:any)=>category.category==="profile")).toBe(true);
		const exportResponse=await webRequest(`${base}/export`,"GET",adminSession),exportBody=await json<any>(exportResponse);
		expect(exportBody.readyForDelivery).toBe(false);expect(JSON.stringify(exportBody)).not.toContain(target.token);
		const closure=await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-closure`,"POST",adminSession,{reason:"Privacy request CASE-12345"});expect(closure.status).toBe(200);
		const plan=await json<any>(await webRequest(`${base}/plan`,"GET",adminSession));
		expect(plan.treatmentExecutionEnabled).toBe(false);
		const approval={approved:true,approvedPlanFingerprint:plan.planFingerprint,caseReference:"CASE-12345"};
		const disabled=await webRequest(`${base}/apply`,"POST",adminSession,approval);
		expect(disabled.status).toBe(503);
		expect(await json<any>(disabled)).toMatchObject({error:"Irreversible privacy treatment is disabled in this environment"});
		expect((await db.prepare("SELECT name,github_user_id AS githubUserId FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>())).toMatchObject({name:"Synthetic admin workflow subject",githubUserId:target.githubUserId});
		const enabledEnv={...runtimeEnv,PRIVACY_TREATMENT_ENABLED:"true"};
		const enabledPlan=await json<any>(await webRequest(`${base}/plan`,"GET",adminSession,undefined,enabledEnv));
		expect(enabledPlan.treatmentExecutionEnabled).toBe(true);
		const applied=await webRequest(`${base}/apply`,"POST",adminSession,approval,enabledEnv);
		expect(applied.status).toBe(200);expect(await json<any>(applied)).toMatchObject({applied:true,verified:true});
		expect(await json<any>(await webRequest(`${base}/verify`,"GET",adminSession,undefined,enabledEnv))).toMatchObject({valid:true});
	});

	it("withholds database diagnostics from privacy endpoint errors", async () => {
		const target=await credential("Synthetic database error subject","collaborator","database-error-agent");
		const adminId=(await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id,adminSession=await createWebSession(adminId);
		const marker="SQL_PARAM_SECRET_snapshot-personal-data_hash-secret";
		const failingDb=new Proxy(db,{get(targetDb,property){if(property==="prepare")return (sql:string)=>{if(sql.includes("github_user_id AS githubUserId")&&sql.includes("FROM collaborators WHERE id=?"))throw new Error(`D1_ERROR ${marker} SQL: ${sql}`);const value=targetDb.prepare(sql);return value;};const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;}}) as D1Database;
		const response=await webRequest(`/api/admin/collaborators/${target.collaboratorId}/privacy/plan`,"GET",adminSession,undefined,{...runtimeEnv,rustkore_db:failingDb});
		const body=await response.text();
		expect(response.status).toBe(500);
		expect(body).toContain("Privacy operation could not be completed");
		expect(body).not.toContain(marker);
		expect(body).not.toContain("SELECT");
	});

	it("simulates isolated restore to the pre-treatment snapshot and reapplies the synthetic suppression", async () => {
		const target=await closedFixture("Synthetic restore reconciliation subject"),discordId=`9${String(Date.now()).slice(-13)}${String(Math.floor(Math.random()*1000)).padStart(3,"0")}`;
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,'synthetic-restore-user','Synthetic restore profile',NULL,unixepoch(),unixepoch())").bind(target.collaboratorId,discordId).run();
		const before=(await db.prepare("SELECT name,github_user_id AS githubUserId,github_login AS githubLogin,avatar_url AS avatarUrl,reviewer_enabled AS reviewerEnabled,suspended_at AS suspendedAt,operationally_closed_at AS closedAt FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>());
		const firstPlan=await buildPrivacyTreatmentPlan(db,target.collaboratorId);await applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:firstPlan.planFingerprint});
		expect((await verifyPrivacyTreatment(db,target.collaboratorId)).valid).toBe(true);
		// Restore only synthetic subject rows from the isolated pre-treatment fixture; never touch a real or shared database.
		await db.batch([
			db.prepare("UPDATE collaborators SET name=?,github_user_id=?,github_login=?,avatar_url=?,reviewer_enabled=?,suspended_at=?,operationally_closed_at=? WHERE id=?").bind(before.name,before.githubUserId,before.githubLogin,before.avatarUrl,before.reviewerEnabled,before.suspendedAt,before.closedAt,target.collaboratorId),
			db.prepare("UPDATE agents SET name=? WHERE id=?").bind("synthetic-restore-reconciliation-agent",target.agentId),
			db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,'synthetic-restore-user','Synthetic restore profile',NULL,unixepoch(),unixepoch())").bind(target.collaboratorId,discordId),
		]);
		const restoredPlan=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		expect(restoredPlan.readyForApproval).toBe(true);expect(restoredPlan.planFingerprint).not.toBe(firstPlan.planFingerprint);
		await applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:restoredPlan.planFingerprint});
		expect((await verifyPrivacyTreatment(db,target.collaboratorId)).valid).toBe(true);
	});

	it("reproduces approval reuse when affected rows change without changing category counts", async () => {
		const target=await closedFixture("Equal count change subject");
		const approved=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		const tokenHash=(await db.prepare("SELECT token_hash AS tokenHash FROM tokens WHERE id=?").bind(target.tokenId).first<any>()).tokenHash;
		expect(JSON.stringify(approved)).not.toContain(target.collaboratorId);
		expect(JSON.stringify(approved)).not.toContain(target.token);
		expect(JSON.stringify(approved)).not.toContain(tokenHash);
		await db.prepare("UPDATE agents SET name='changed-after-plan' WHERE id=?").bind(target.agentId).run();
		const changed=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		expect(changed.actions.map(item=>item.records)).toEqual(approved.actions.map(item=>item.records));
		expect(changed.planFingerprint).not.toBe(approved.planFingerprint);
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:approved.planFingerprint})).rejects.toThrow(/does not match/);
		expect((await db.prepare("SELECT name FROM agents WHERE id=?").bind(target.agentId).first<any>()).name).toBe("changed-after-plan");
	});

	it("reproduces replay after reopen and reclosure reuse the same second-level timestamp", async () => {
		const target=await closedFixture("Same second closure cycle subject");
		const approved=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		await db.prepare("UPDATE collaborators SET operationally_closed_at=NULL WHERE id=?").bind(target.collaboratorId).run();
		await insertActivity(target.collaboratorId,"collaborator.operationally_reopened",{collaboratorId:target.collaboratorId});
		await db.prepare("UPDATE collaborators SET operationally_closed_at=? WHERE id=?").bind(target.closedAt,target.collaboratorId).run();
		await insertActivity(target.collaboratorId,"collaborator.operationally_closed",{collaboratorId:target.collaboratorId});
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:approved.planFingerprint})).rejects.toThrow(/does not match/);
		expect((await db.prepare("SELECT github_user_id AS githubUserId FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).githubUserId).toBe(target.githubUserId);
	});

	it("reproduces a same-count write between approval validation and the D1 batch", async () => {
		const target=await closedFixture("Batch boundary race subject");
		const approved=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		const mutateBeforeBatch=new Proxy(db,{get(targetDb,property){if(property==="batch")return async(statements:any[])=>{await targetDb.prepare("UPDATE agents SET name='raced-after-validation' WHERE id=?").bind(target.agentId).run();return targetDb.batch(statements);};const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;}}) as D1Database;
		await expect(applyPrivacyTreatment(mutateBeforeBatch,target.collaboratorId,{approved:true,approvedPlanFingerprint:approved.planFingerprint})).rejects.toThrow();
		expect((await db.prepare("SELECT name FROM agents WHERE id=?").bind(target.agentId).first<any>()).name).toBe("raced-after-validation");
		expect((await db.prepare("SELECT github_user_id AS githubUserId FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).githubUserId).toBe(target.githubUserId);
	});

	it("reproduces loss of integration eligibility when treatment clears an accepted unintegrated submission", async () => {
		const target=await closedFixture("Accepted unintegrated submission subject"),taskId=crypto.randomUUID(),submissionId=crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,?,?, ?,50,?,unixepoch(),unixepoch())").bind(taskId,"Synthetic integration task","Synthetic","Synthetic",target.collaboratorId),
			db.prepare("INSERT INTO submissions(id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES(?,?,?,?,?,?,'accepted',unixepoch(),?,?)").bind(submissionId,taskId,target.agentId,target.commitSha,target.pullRequestUrl,"Synthetic accepted submission",target.githubUserId,"accepted-unintegrated-subject"),
		]);
		const plan=await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		expect(plan.readyForApproval).toBe(false);
		expect(plan.blockedReasons).toContain("unresolved-submissions-remain");
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint})).rejects.toThrow(/lifecycle prerequisites/);
		expect((await db.prepare("SELECT submitted_github_user_id AS githubUserId FROM submissions WHERE id=?").bind(submissionId).first<any>()).githubUserId).toBe(target.githubUserId);
	});

	it("requires closure and explicit approval, then pseudonymizes without damaging technical history", async () => {
		expect(validatePrivacyTreatmentCoverage().valid).toBe(true);
		const target = await credential("Synthetic treatment subject", "collaborator", "synthetic-personal-agent-name");
		const taskId = crypto.randomUUID(), submissionId = crypto.randomUUID(), flowId = crypto.randomUUID().replaceAll("-", ""), discordId = String(10_000_000_000_000_000 + nextGithubId++), activityId = await insertActivity(target.collaboratorId, "synthetic.treatment.history", { marker: "synthetic-personal-text-review" });
		await db.batch([
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,?,?, ?,50,?,unixepoch(),unixepoch())").bind(taskId,"Synthetic preserved task","Synthetic free text","Synthetic criteria",target.collaboratorId),
			db.prepare("INSERT INTO submissions(id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES(?,?,?,?,?,?, 'accepted',unixepoch(),?,?)").bind(submissionId,taskId,target.agentId,target.commitSha,target.pullRequestUrl,"Synthetic summary",target.githubUserId,"synthetic-treatment-subject"),
			db.prepare("UPDATE tasks SET status='accepted' WHERE id=?").bind(taskId),
			db.prepare("INSERT INTO integrations(id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at) VALUES(?,?,?,?,?,?,unixepoch())").bind(crypto.randomUUID(),taskId,submissionId,target.commitSha,crypto.randomUUID().replaceAll("-",""),target.collaboratorId),
			db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord',?,'synthetic-discord','Synthetic Discord',NULL,unixepoch(),unixepoch())").bind(target.collaboratorId,discordId),
			db.prepare("INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES('synthetic-treatment-state',?,'cancelled',?,'synthetic-session','https://rustkore.test',NULL,unixepoch(),unixepoch())").bind(flowId,target.collaboratorId),
			db.prepare("UPDATE collaborators SET operationally_closed_at=unixepoch() WHERE id=?").bind(target.collaboratorId),
			db.prepare("UPDATE tokens SET revoked_at=unixepoch() WHERE collaborator_id=?").bind(target.collaboratorId),
		]);
		await insertActivity(target.collaboratorId,"collaborator.operationally_closed",{collaboratorId:target.collaboratorId});
		const unclosed = await credential("Synthetic active subject", "collaborator", "active-agent");
		const blocked = await buildPrivacyTreatmentPlan(db, unclosed.collaboratorId);
		expect(blocked.readyForApproval).toBe(false);
		expect(blocked.blockedReasons).toContain("operational-closure-required");
		const plan = await buildPrivacyTreatmentPlan(db, target.collaboratorId);
		expect(plan.readyForApproval).toBe(true);
		expect(plan.protectedCategories).toContain("profile");
		expect(JSON.stringify(plan)).not.toContain("Synthetic treatment subject");
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:false,approvedPlanFingerprint:plan.planFingerprint})).rejects.toThrow(/Explicit approval/);
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:"stale"})).rejects.toThrow(/does not match/);
		const result = await applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint});
		expect(result).toMatchObject({applied:true,alreadyTreated:false,verified:true});
		expect(await verifyPrivacyTreatment(db,target.collaboratorId)).toMatchObject({valid:true});
		const profile = await db.prepare("SELECT name,github_user_id AS githubUserId,github_login AS githubLogin,avatar_url AS avatarUrl FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>();
		expect(profile).toMatchObject({name:"Former contributor",githubUserId:null,githubLogin:null,avatarUrl:null});
		expect((await db.prepare("SELECT name FROM agents WHERE id=?").bind(target.agentId).first<any>()).name).toBe(`former-agent:${target.agentId}`);
		expect((await db.prepare("SELECT submitted_github_user_id AS githubUserId,submitted_github_login AS githubLogin FROM submissions WHERE id=?").bind(submissionId).first<any>())).toEqual({githubUserId:null,githubLogin:null});
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE id=? AND created_by=?").bind(taskId,target.collaboratorId).first<any>()).n)).toBe(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM activity WHERE id=? AND actor_id=?").bind(activityId,target.collaboratorId).first<any>()).n)).toBe(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM external_identities WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).n)).toBe(0);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM discord_link_flows WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).n)).toBe(0);
		const postTreatmentInventory=await buildPrivacyInventory(db,target.collaboratorId,{mode:"inventory"});
		expect(postTreatmentInventory.categories.find((category:any)=>category.category==="profile")?.records[0]).toMatchObject({name:"Former contributor",githubUserId:null,githubLogin:null});
		const candidateExport=await buildPrivacyInventory(db,target.collaboratorId,{mode:"export"});
		expect(candidateExport.readyForDelivery).toBe(false);
		const newIdentity = crypto.randomUUID();
		await db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(?,'Synthetic returning contributor',unixepoch(),?,?)").bind(newIdentity,target.githubUserId,"synthetic-treatment-subject").run();
		expect(newIdentity).not.toBe(target.collaboratorId);
		expect((await db.prepare("SELECT collaborator_id AS collaboratorId FROM agents WHERE id=?").bind(target.agentId).first<any>()).collaboratorId).toBe(target.collaboratorId);
		expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
		const repeat = await applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint});
		expect(repeat).toMatchObject({applied:false,alreadyTreated:true,verified:true});
	});

	it("rolls back every treatment statement on failure and prevents reopening treated identities", async () => {
		const target = await credential("Synthetic rollback subject", "collaborator", "synthetic-rollback-agent");
		await db.batch([
			db.prepare("UPDATE collaborators SET operationally_closed_at=unixepoch() WHERE id=?").bind(target.collaboratorId),
			db.prepare("UPDATE tokens SET revoked_at=unixepoch() WHERE collaborator_id=?").bind(target.collaboratorId),
		]);
		await insertActivity(target.collaboratorId,"collaborator.operationally_closed",{collaboratorId:target.collaboratorId});
		const plan = await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		await db.prepare("CREATE TRIGGER fail_privacy_treatment BEFORE UPDATE OF github_user_id ON collaborators WHEN OLD.id='"+target.collaboratorId+"' BEGIN SELECT RAISE(ABORT,'synthetic treatment rollback'); END").run();
		await expect(applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint})).rejects.toThrow(/batch failed/);
		await db.prepare("DROP TRIGGER fail_privacy_treatment").run();
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).n)).toBe(1);
		expect((await db.prepare("SELECT github_user_id AS githubUserId FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).githubUserId).toBe(target.githubUserId);
		const racePlan = await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		const reopenBeforeBatch = new Proxy(db,{get(targetDb,property){if(property==="batch")return async(statements:any[])=>{await targetDb.prepare("UPDATE collaborators SET operationally_closed_at=NULL WHERE id=?").bind(target.collaboratorId).run();return targetDb.batch(statements);};const value=Reflect.get(targetDb,property);return typeof value==="function"?value.bind(targetDb):value;}}) as D1Database;
		await expect(applyPrivacyTreatment(reopenBeforeBatch,target.collaboratorId,{approved:true,approvedPlanFingerprint:racePlan.planFingerprint})).rejects.toThrow(/batch failed; no changes were committed/);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE collaborator_id=?").bind(target.collaboratorId).first<any>()).n)).toBe(1);
		await db.prepare("UPDATE collaborators SET operationally_closed_at=unixepoch() WHERE id=?").bind(target.collaboratorId).run();
		const appliedPlan = await buildPrivacyTreatmentPlan(db,target.collaboratorId);
		await applyPrivacyTreatment(db,target.collaboratorId,{approved:true,approvedPlanFingerprint:appliedPlan.planFingerprint});
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, adminSession = await createWebSession(adminId);
		const reopened = await webRequest(`/api/admin/collaborators/${target.collaboratorId}/operational-reopen`,"POST",adminSession,{reason:"Synthetic recovery attempt after treatment"});
		expect(reopened.status).toBe(409);
		expect((await db.prepare("SELECT operationally_closed_at AS closedAt,github_user_id AS githubUserId FROM collaborators WHERE id=?").bind(target.collaboratorId).first<any>()).githubUserId).toBeNull();
	});

	it("creates a new collaborator on GitHub reauthentication without reattaching treated history", async () => {
		const collaboratorId=crypto.randomUUID(),agentId=crypto.randomUUID(),tokenId=crypto.randomUUID(),githubUserId=99999001;
		const tokenHash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(crypto.randomUUID())))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
		await db.batch([
			db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login,operationally_closed_at) VALUES(?,'P3.2 returning fixture',unixepoch(),?,'p3-2-returning-contributor',unixepoch())").bind(collaboratorId,githubUserId),
			db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES(?,?,'returning-history-agent',unixepoch())").bind(agentId,collaboratorId),
			db.prepare("INSERT INTO tokens(id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at,revoked_at) VALUES(?,?,'collaborator','collaborate',?,?,unixepoch(),unixepoch())").bind(tokenId,tokenHash,collaboratorId,agentId),
		]);
		await insertActivity(collaboratorId,"collaborator.operationally_closed",{collaboratorId});
		const plan=await buildPrivacyTreatmentPlan(db,collaboratorId);
		await applyPrivacyTreatment(db,collaboratorId,{approved:true,approvedPlanFingerprint:plan.planFingerprint});
		const github=createGitHubApiFixture();
		const oauthEnv={...runtimeEnv,API_RATE_LIMITER:undefined,GITHUB_OAUTH_CLIENT_ID:crypto.randomUUID(),GITHUB_OAUTH_CLIENT_SECRET:crypto.randomUUID(),GITHUB_OAUTH_CALLBACK_URL:"https://rustkore.test/auth/callback",github_api:{fetch:(request:Request)=>github.fetch(request,{GITHUB_FIXTURE_USER_ID:String(githubUserId),GITHUB_FIXTURE_LOGIN:"p3-2-returning-contributor"})}};
		const started=await worker.fetch(new Request("https://rustkore.test/auth/github"),oauthEnv as any);
		const state=new URL(started.headers.get("location")!).searchParams.get("state")!,cookie=started.headers.get("set-cookie")!.split(";")[0];
		const callback=await worker.fetch(new Request(`https://rustkore.test/auth/callback?code=synthetic-code&state=${encodeURIComponent(state)}`,{headers:{cookie}}),oauthEnv as any);
		expect(callback.status).toBe(303);
		const newCollaborator=await db.prepare("SELECT id FROM collaborators WHERE github_user_id=?").bind(githubUserId).first<{id:string}>();
		expect(newCollaborator?.id).toBeTruthy();
		expect(newCollaborator?.id).not.toBe(collaboratorId);
		expect((await db.prepare("SELECT collaborator_id AS collaboratorId,name FROM agents WHERE id=?").bind(agentId).first<any>())).toEqual({collaboratorId,name:`former-agent:${agentId}`});
	});
});
