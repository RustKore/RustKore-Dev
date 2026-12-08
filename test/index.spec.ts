Warning: truncated output (original token count: 122790)
Total output lines: 4910

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { enqueueExpiredTaskEvents, processOneDiscordEvent, taskEventOutboxStatement, taskEventsForReleasedLeaseStatement } from "../src/discord-events";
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
import discordEventOutboxMigration from "../migrations/0027_discord_event_outbox.sql?raw";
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
	await applyD1Migrations(db, [{ name: "0027_discord_event_outbox.sql", queries: migrationQueries(discordEventOutboxMigration) }]);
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
		const detail=await …92790 tokens truncated… `/api/v10/guilds/${guildId}/threads/active`) return response({ threads: options.activeThreads ?? [] });
			if (path === `/api/v10/channels/${forumId}`) return response({ id: forumId, guild_id: guildId, type: 15, flags: 0, available_tags: [], ...options.channel });
			if (path === `/api/v10/channels/${forumId}/permissions/member/${botId}`) return response({ permissions: options.permissionBits ?? permissions });
			if (path === `/api/v10/channels/${forumId}/threads/archived/public`) return response(options.archivedPages?.[archivedPage++] ?? { threads: [], has_more: false });
			const threadMatch = path.match(new RegExp(`^/api/v10/channels/(\\d+)$`));
			if (threadMatch && threadMatch[1] !== forumId) return response({ id: threadMatch[1], guild_id: guildId, parent_id: forumId, type: 11, thread_metadata: { archived: false, locked: false } });
			const starterMatch = path.match(new RegExp(`^/api/v10/channels/(\\d+)/messages/\\1$`));
			if (starterMatch && request.method === "GET" && entity && options.onMessageRead) return options.onMessageRead(request, starterMatch[1], entity);
			if (path === `/api/v10/channels/${forumId}/threads` && request.method === "POST" && entity && options.onCreate) return options.onCreate(request, entity);
			if (path === `/api/v10/channels/${forumId}/threads` && request.method === "POST" && entity) {
				const body = await request.json<any>();
				return response({ ...forumThread(entity.entityId, entity.sourceActivityId, createdThreadId, { name: body.name }), message: { id: createdThreadId, channel_id: createdThreadId, author: { id: botId }, embeds: body.message.embeds } });
			}
			return response({ error: "unexpected" }, 500);
		} };
	}
	async function run(envOverride: Record<string, unknown> = {}, entityId?: string) {
		if (entityId) await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(entityId).run();
		const entity = entityId ? await eventFor(entityId) : undefined;
		return processOneDiscordEvent(db, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: botId, DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, ...envOverride, discord_api: envOverride.discord_api ?? baseDiscordApi({}, entity) } as any);
	}

	it("atomically enqueues only committed task-created events and stays disabled by default", async () => {
		const disabled = await createTask(false, `Outbox disabled ${crypto.randomUUID()}`);
		expect(disabled.response.status).toBe(201);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(disabled.body.id).first<any>()).count)).toBe(0);
		let disabledApiCalls = 0;
		await (worker as any).scheduled({ cron: "*/5 * * * *", scheduledTime: Date.now() }, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "false", discord_api: { async fetch() { disabledApiCalls++; return response({}); } } });
		expect(disabledApiCalls).toBe(0);

		const enabled = await createTask(true, `Outbox enabled ${crypto.randomUUID()}`);
		expect(enabled.response.status).toBe(201);
		const event = await db.prepare(`SELECT o.id,o.source_activity_id AS sourceActivityId,o.destination_key AS destinationKey,o.status,a.action,a.task_id AS taskId
			FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=?`).bind(enabled.body.id).first<any>();
		expect(event).toMatchObject({ id: event.sourceActivityId, destinationKey: "tasks", status: "pending", action: "task.created", taskId: enabled.body.id });

		await db.prepare("CREATE TRIGGER fail_outbox_insert BEFORE INSERT ON discord_event_outbox BEGIN SELECT RAISE(ABORT,'synthetic outbox rejection'); END").run();
		const rollbackTitle = `Outbox rollback ${crypto.randomUUID()}`;
		try { await createTask(true, rollbackTitle); } finally { await db.prepare("DROP TRIGGER fail_outbox_insert").run(); }
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE title=?").bind(rollbackTitle).first<any>()).count)).toBe(0);
	});

	it("creates one useful forum topic and its initial task summary in one request, stores the link, and is idempotent", async () => {
		const title = `Private marker must not leave platform ${crypto.randomUUID()}`, created = await createTask(true, title);
		const event = await eventFor(created.body.id), threadId = nextId();
		let creates = 0, threadPosts = 0, publishedBody: any;
		const api = baseDiscordApi({ onCreate: async (request, row) => {
			creates++;
			const url = new URL(request.url); expect(url.pathname).toBe(`/api/v10/channels/${forumId}/threads`);
			publishedBody = await request.json<any>();
			expect(publishedBody.applied_tags).toBeUndefined();
			return response({ ...forumThread(row.entityId, row.sourceActivityId, threadId), message: { ...starterMessage(row.entityId, row.sourceActivityId, threadId), content: publishedBody.message.content } });
		} }, event);
		const outcome = await run({ discord_api: api }, created.body.id);
		expect(outcome).toMatchObject({ reason: "published" });
		expect(creates).toBe(1); expect(threadPosts).toBe(0);
		expect(publishedBody.message.allowed_mentions).toEqual({ parse: [] });
		expect(publishedBody.name).toContain(marker(created.body.id));
		expect(publishedBody.message.embeds[0].footer.text).toContain(marker(created.body.id));
		expect(publishedBody.message.embeds[0].description).toContain(`https://rustkore.dev/#task/${created.body.id}`);
		expect(publishedBody.message.embeds[0].title.replaceAll("\\", "")).toContain(title);
		expect(JSON.stringify(publishedBody)).not.toContain("Synthetic criteria");
		expect(publishedBody.nonce).toBeUndefined();
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>()).status).toBe("published");
		const link = await db.prepare("SELECT entity_type AS entityType,entity_id AS entityId,destination_key AS destinationKey,guild_id AS guildId,channel_id AS channelId,thread_id AS threadId,starter_message_id AS starterMessageId FROM discord_entity_links WHERE entity_id=?").bind(created.body.id).first<any>();
		expect(link).toEqual({ entityType: "task", entityId: created.body.id, destinationKey: "tasks", guildId, channelId: forumId, threadId, starterMessageId: threadId });
		const owner = (await db.prepare("SELECT created_by AS collaboratorId FROM tasks WHERE id=?").bind(created.body.id).first<any>()).collaboratorId;
		const inventory = await buildPrivacyInventory(db, owner, { mode: "inventory", category: "discord-publications" });
		expect(inventory.categories[0].records.some((item: any) => item.recordType === "delivery" && item.entityId === created.body.id)).toBe(true);
		expect(inventory.categories[0].records.some((item: any) => item.recordType === "entity-link" && item.entityId === created.body.id && item.discordThreadId === threadId)).toBe(true);
		expect(validatePrivacyCoverage().valid).toBe(true);
		expect((await buildPrivacyTreatmentPlan(db, owner)).protectedCategories).toContain("discord-publications");
		await run({ discord_api: { async fetch() { throw new Error("published event must not call Discord again"); } } }, created.body.id);
		expect(creates).toBe(1);
	});

	it("queues task edits, reservation transitions, submission, and review from their real application flows while excluding heartbeats", async () => {
		githubPullOverrides = {}; githubHeadSha = null;
		const created = await createTask(true, `Lifecycle event flow ${crypto.randomUUID()}`), taskId = created.body.id;
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id<>? AND status IN ('open','claimed','submitted')").bind(taskId).run();
		const update = await worker.fetch(new Request(`https://rustkore.test/admin/tasks/${taskId}`, { method: "PATCH", headers: { authorization: `Bearer ${created.token}`, "content-type": "application/json" }, body: JSON.stringify({ title: "Edited lifecycle task" }) }), { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" } as any);
		expect(update.status).toBe(200);
		const agent = await credential("Discord lifecycle submitter", "collaborator", "lifecycle-agent"), mcpEnv = { ...runtimeEnv, API_RATE_LIMITER: undefined, DISCORD_EVENT_DELIVERY_ENABLED: "true" };
		const claim = await tool(agent.token, "claim_task", {}, 1, mcpEnv);
		expect(claim.output.task.id).toBe(taskId);
		const afterClaim = Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(taskId).first<any>()).count);
		const heartbeat = await tool(agent.token, "heartbeat", { taskId, leaseId: claim.output.task.leaseId }, 2, mcpEnv);
		expect(heartbeat.body.result?.isError).not.toBe(true);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(taskId).first<any>()).count)).toBe(afterClaim);
		const released = await tool(agent.token, "release_task", { taskId, leaseId: claim.output.task.leaseId }, 3, mcpEnv);
		expect(released.output.released).toBe(true);
		const secondClaim = await tool(agent.token, "claim_task", {}, 4, mcpEnv);
		expect(secondClaim.output.task.id).toBe(taskId);
		const submitted = await tool(agent.token, "submit_task", { taskId, leaseId: secondClaim.output.task.leaseId, commitSha: agent.commitSha, pullRequestUrl: agent.pullRequestUrl, summary: "Synthetic submission summary" }, 5, mcpEnv);
		expect(submitted.output.status).toBe("pending");
		const reviewer = await credential("Discord lifecycle reviewer", "reviewer");
		const reviewed = await tool(reviewer.token, "review_task", { submissionId: submitted.output.submissionId, decision: "accepted", comment: "Synthetic private review comment" }, 6, mcpEnv);
		expect(reviewed.output.decision).toBe("accepted");
		const queued = await db.prepare(`SELECT a.action,o.notification_required AS notificationRequired FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? ORDER BY o.aggregate_revision`).bind(taskId).all<any>();
		expect(queued.results.map((event: any) => event.action)).toEqual(["task.created", "task.updated", "task.claimed", "task.released", "task.claimed", "task.submitted", "submission.accepted"]);
		expect(queued.results.map((event: any) => event.notificationRequired)).toEqual([0, 0, 0, 0, 0, 1, 1]);
	});

	it("queues reservation release after credential revocation and records expired leases once", async () => {
		const revokedTask = await createTask(true, `Credential release outbox ${crypto.randomUUID()}`);
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id<>?").bind(revokedTask.body.id).run();
		const agent = await credential("Discord revoke reservation", "collaborator", "revoke-outbox-agent"), mcpEnv = { ...runtimeEnv, API_RATE_LIMITER: undefined, DISCORD_EVENT_DELIVERY_ENABLED: "true" };
		const claim = await tool(agent.token, "claim_task", {}, 1, mcpEnv); expect(claim.output.task.id).toBe(revokedTask.body.id);
		const session = await createWebSession(agent.collaboratorId);
		const revoke = await webRequest(`/api/tokens/${agent.tokenId}`, "DELETE", session, {}, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		expect(revoke.status).toBe(200);
		expect(await db.prepare(`SELECT a.action FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? AND a.action='reservation.released'`).bind(revokedTask.body.id).first()).toBeTruthy();

		const expiredTask = await createTask(false, `Expired reservation event ${crypto.randomUUID()}`), expiredAgent = await credential("Discord expired reservation", "collaborator", "expired-outbox-agent");
		const leaseId = `synthetic-expired-${crypto.randomUUID()}`;
		await db.prepare(`UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id=?,lease_started_at=unixepoch()-60,lease_max_until=unixepoch()+3600,lease_until=unixepoch()-1 WHERE id=?`).bind(expiredAgent.agentId, leaseId, expiredTask.body.id).run();
		const scheduleEnv = { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" };
		await (worker as any).scheduled({ cron: "*/5 * * * *", scheduledTime: Date.now() }, scheduleEnv);
		const expiredEvents = await db.prepare(`SELECT a.action,o.notification_required AS notificationRequired,o.status FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=?`).bind(expiredTask.body.id).all<any>();
		expect(expiredEvents.results).toHaveLength(1);
		expect(expiredEvents.results[0]).toMatchObject({ action: "reservation.expired", notificationRequired: 0 });
		await (worker as any).scheduled({ cron: "*/5 * * * *", scheduledTime: Date.now() }, scheduleEnv);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM activity WHERE id=?").bind(`lease-expired:${leaseId}`).first<any>()).count)).toBe(1);
	});

	it("keeps an uncertain notification blocked after absent, blocked, ambiguous, or lost-lease reconciliation", async () => {
		for (const mode of ["absent", "wrong-author", "multiple", "full-page", "lease-lost"] as const) {
			const created = await createTask(true, `Notification reconciliation ${mode} ${crypto.randomUUID()}`), taskId = created.body.id;
			const threadId = nextId(), eventId = crypto.randomUUID();
			const taskCreated = await eventFor(taskId);
			const starter = starterMessage(taskId, taskCreated.sourceActivityId, threadId);
			await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
				SELECT 'task',entity_id,'tasks',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1`)
				.bind(guildId,forumId,threadId,threadId,taskId).run();
			await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1 WHERE entity_id=?").bind(taskId).run();
			await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,created_by,'task.submitted',?,unixepoch() FROM tasks WHERE id=?")
				.bind(eventId,JSON.stringify({pullRequestUrl:"https://github.com/RustKore/RustKore/pull/123"}),taskId).run();
			await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,notification_reconcile_required,status,next_attempt_at,created_at,updated_at) SELECT ?,?, 'task',?, 'tasks',2,1,1,0,1,'pending',unixepoch(),unixepoch(),unixepoch()")
				.bind(eventId,eventId,taskId).run();
			let noticeWrites = 0;
			const matched = { id: nextId(), channel_id: threadId, author: { id: botId }, embeds: [{ footer: { text: `rk-event:${taskId}:${eventId}` } }] };
			const thread=forumThread(taskId,eventId,threadId);
			const api = baseDiscordApi({
				extra: async (request,url) => {
					if(url.pathname===`/api/v10/channels/${threadId}`) return response(thread);
					if (url.pathname === `/api/v10/channels/${threadId}/messages` && request.method === "GET") {
						if (mode === "lease-lost") await db.prepare("UPDATE discord_event_outbox SET lease_token='stolen-token' WHERE entity_id=? AND source_activity_id=?").bind(taskId,eventId).run();
						if (mode === "wrong-author") return response([{...matched,author:{id:"1599999999999999999"}}]);
						if (mode === "multiple") return response([matched,{...matched,id:nextId()}]);
						if (mode === "full-page") return response(Array.from({length:100},(_,index)=>({...matched,id:String(BigInt(matched.id)+BigInt(index)+100n),embeds:[]})));
						return response([]);
					}
					if (url.pathname === `/api/v10/channels/${threadId}/messages` && request.method === "POST") { noticeWrites++; return response(matched); }
					return null;
				}, onMessageRead: async () => response(starter),
			}, {entityId:taskId,sourceActivityId:eventId});
			const result = await run({discord_api:api},taskId);
			expect(result.reason).toBe("notification_reconciliation_inconclusive");
			expect(noticeWrites).toBe(0);
			const state = await db.prepare("SELECT status,notification_reconcile_required AS reconcile FROM discord_event_outbox WHERE source_activity_id=?").bind(eventId).first<any>();
			expect(state).toMatchObject({status:mode==="lease-lost"?"processing":"blocked",reconcile:1});
		}
	});

	it("creates a topic on demand for the first post-activation event and still publishes its notification", async () => {
		const created = await createTask(false, `Pre-activation task ${crypto.randomUUID()}`), taskId=created.body.id, eventId=crypto.randomUUID();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,created_by,'task.submitted',?,unixepoch() FROM tasks WHERE id=?")
			.bind(eventId,JSON.stringify({pullRequestUrl:"https://github.com/RustKore/RustKore/pull/124"}),taskId).run();
		await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at) VALUES(?,?, 'task',?, 'tasks',1,1,0,0,'pending',unixepoch(),unixepoch(),unixepoch())")
			.bind(eventId,eventId,taskId).run();
		let creates=0, notices=0, threadId="", starter:any, currentThread:any;
		const api=baseDiscordApi({
			onCreate:async(request,row)=>{creates++; const body=await request.json<any>(); threadId=nextId(); currentThread=forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name}); starter=starterMessage(row.entityId,row.sourceActivityId,threadId); return response({...currentThread,message:starter});},
			extra:async(request,url)=>{if(url.pathname===`/api/v10/channels/${threadId}`)return response(currentThread);if(url.pathname.endsWith("/messages")&&request.method==="POST"&&url.pathname!==`/api/v10/channels/${forumId}/threads`){notices++;return response({id:nextId(),channel_id:threadId,author:{id:botId},embeds:(await request.json<any>()).embeds});}return null;},
			onMessageRead:async()=>response(starter),
		}, {entityId:taskId,sourceActivityId:eventId});
		expect(await run({discord_api:api},taskId)).toMatchObject({reason:"published"});
		expect(creates).toBe(1);expect(notices).toBe(1);
		expect((await db.prepare("SELECT status,notification_completed AS completed FROM discord_event_outbox WHERE source_activity_id=?").bind(eventId).first<any>())).toMatchObject({status:"published",completed:1});
	});

	it("returns an existing MCP reservation with the same response when Discord delivery is on or off", async () => {
		for (const enabled of [false,true]) {
			const task=await createTask(enabled,`Existing reservation claim ${enabled} ${crypto.randomUUID()}`), agent=await credential(`Existing reservation ${enabled}`,"collaborator",`existing-reservation-${enabled}`);
			await db.prepare("UPDATE tasks SET status='accepted' WHERE id<>? AND status IN ('open','claimed','submitted')").bind(task.body.id).run();
			const requestEnv={...runtimeEnv,API_RATE_LIMITER:undefined,DISCORD_EVENT_DELIVERY_ENABLED:enabled?"true":"false"};
			const first=await tool(agent.token,"claim_task",{},1,requestEnv); expect(first.output.task).toBeTruthy();
			const repeated=await tool(agent.token,"claim_task",{},2,requestEnv);
			expect(repeated.output.alreadyReserved).toBe(true);
			expect(repeated.output.task.id).toBe(first.output.task.id);
			expect(repeated.output.task.leaseId).toBe(first.output.task.leaseId);
			expect(Object.keys(repeated.output).sort()).toEqual(["alreadyReserved","task"]);
		}
	});

	it("correlates release and expired-lease events by deterministic operation IDs, never historical time windows", async () => {
		const released = await createTask(false, `Release correlation ${crypto.randomUUID()}`), owner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(released.body.id).first<any>(), marker=`released:${crypto.randomUUID()}`;
		await db.prepare("UPDATE tasks SET status='open',lease_id=? WHERE id=?").bind(marker,released.body.id).run();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'reservation.released','{}',unixepoch()-100)").bind(`reservation-release:old:${released.body.id}`,released.body.id,owner.id).run();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'reservation.released',?,unixepoch())").bind(`reservation-release:${marker}:${released.body.id}`,released.body.id,owner.id,JSON.stringify({releaseMarker:marker})).run();
		await taskEventsForReleasedLeaseStatement(db,marker).run();
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(released.body.id).first<any>()).count)).toBe(1);
		expect(await db.prepare("SELECT 1 FROM discord_event_outbox WHERE source_activity_id=?").bind(`reservation-release:old:${released.body.id}`).first()).toBeNull();

		const expired=await createTask(false,`Old expired activity ${crypto.randomUUID()}`), agent=await credential("Expired correlation","collaborator","expired-correlation-agent"), leaseId=`synthetic-expired-${crypto.randomUUID()}`, expiredOwner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(expired.body.id).first<any>();
		await db.prepare("UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id=?,lease_started_at=unixepoch()-90,lease_max_until=unixepoch()+3600,lease_until=unixepoch()-10 WHERE id=?").bind(agent.agentId,leaseId,expired.body.id).run();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'reservation.expired',?,unixepoch()-20)").bind(`lease-expired:${leaseId}`,expired.body.id,expiredOwner.id,JSON.stringify({leaseId})).run();
		await enqueueExpiredTaskEvents(db,true);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(expired.body.id).first<any>()).count)).toBe(1);
	});

	it("coalesces consecutive silent edits into the next notification snapshot without dropping the notice", async () => {
		const created=await createTask(true,`Silent coalescing ${crypto.randomUUID()}`),taskId=created.body.id;
		let threadId="",thread:any,starter:any,notices:any[]=[];
		const api={async fetch(request:Request){const url=new URL(request.url),path=url.pathname;
			if(path==="/api/v10/users/@me")return response({id:botId,bot:true});
			if(path===`/api/v10/guilds/${guildId}`)return response({id:guildId});
			if(path===`/api/v10/channels/${forumId}`)return response({id:forumId,guild_id:guildId,type:15,flags:0,available_tags:[]});
			if(path===`/api/v10/channels/${forumId}/permissions/member/${botId}`)return response({permissions});
			if(path===`/api/v10/guilds/${guildId}/threads/active`)return response({threads:[]});
			if(path===`/api/v10/channels/${forumId}/threads/archived/public`)return response({threads:[],has_more:false});
			if(path===`/api/v10/channels/${forumId}/threads`&&request.method==="POST"){const body=await request.json<any>();threadId=nextId();thread=forumThread(taskId,"create",threadId,{name:body.name});starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds};return response({...thread,message:starter});}
			if(path===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
			if(path===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
			if(path===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
			if(path===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
			if(path===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response(notices);
			if(path===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){const body=await request.json<any>(),message={id:nextId(),channel_id:threadId,author:{id:botId},embeds:body.embeds};notices.push(message);return response(message);}
			return response({},500);
		}};
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		for(const title of ["silent edit one","silent edit two"]){const updated=await worker.fetch(new Request(`https://rustkore.test/admin/tasks/${taskId}`,{method:"PATCH",headers:{authorization:`Bearer ${created.token}`,"content-type":"application/json"},body:JSON.stringify({title})}),{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"} as any);expect(updated.status).toBe(200);}
		const owner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(taskId).first<any>();
		const activityId=await insertActivity(owner.id,"task.submitted",{pullRequestUrl:"https://github.com/RustKore/RustKore/pull/125"},taskId);
		await taskEventOutboxStatement(db,taskId,activityId).run();
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(notices).toHaveLength(1);
		const rows=await db.prepare(`SELECT a.action,o.status,o.notification_required AS notificationRequired FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? ORDER BY o.aggregate_revision`).bind(taskId).all<any>();
		expect(rows.results.map((row:any)=>row.status)).toEqual(["published","published","published","published"]);
		expect(rows.results.map((row:any)=>row.notificationRequired)).toEqual([0,0,0,1]);
		expect(starter.embeds[0].title.replaceAll("\\","")).toBe("silent edit two");
	});

	it("recovers a notification accepted by Discord before a D1 completion failure without reposting", async () => {
		const created=await createTask(true,`Notification storage failure ${crypto.randomUUID()}`),taskId=created.body.id,topicEvent=await eventFor(created.body.id);
		let threadId="",starter:any,notices:any[]=[];
		const api=baseDiscordApi({
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`)return response(forumThread(taskId,"topic",threadId));
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response(notices);
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){const body=await request.json<any>(),message={id:nextId(),channel_id:threadId,author:{id:botId},embeds:body.embeds};notices.push(message);return response(message);}
				return null;
			},
			onCreate:async(request,row)=>{const body=await request.json<any>();threadId=nextId();starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds};return response({...forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name}),message:starter});},
			onMessageRead:async()=>response(starter),
		},topicEvent);
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		const owner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(taskId).first<any>(),activityId=await insertActivity(owner.id,"task.submitted",{pullRequestUrl:"https://github.com/RustKore/RustKore/pull/126"},taskId);
		await taskEventOutboxStatement(db,taskId,activityId).run();
		await db.prepare("CREATE TRIGGER fail_notification_completion BEFORE UPDATE OF notification_completed ON discord_event_outbox WHEN NEW.notification_completed=1 AND OLD.notification_completed=0 BEGIN SELECT RAISE(ABORT,'synthetic notification completion failure'); END").run();
		try { expect((await run({discord_api:api},taskId)).reason).toBe("storage"); } finally { await db.prepare("DROP TRIGGER fail_notification_completion").run(); }
		expect(notices).toHaveLength(1);
		expect((await db.prepare("SELECT status,last_error_code AS code,notification_reconcile_required AS reconcile FROM discord_event_outbox WHERE source_activity_id=?").bind(activityId).first<any>())).toMatchObject({status:"pending",code:"storage",reconcile:1});
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE source_activity_id=?").bind(activityId).run();
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(notices).toHaveLength(1);
	});

	it("reopens only automatically archived unlocked topics and respects moderation locks", async () => {
		for(const locked of [false,true]){
			const created=await createTask(true,`Archived topic ${locked} ${crypto.randomUUID()}`),taskId=created.body.id,initial=await eventFor(created.body.id),threadId=nextId();
			const starter=starterMessage(taskId,initial.sourceActivityId,threadId);
			await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
				SELECT 'task',entity_id,'tasks',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? LIMIT 1`).bind(guildId,forumId,threadId,threadId,taskId).run();
			await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1 WHERE entity_id=?").bind(taskId).run();
			const edit=await worker.fetch(new Request(`https://rustkore.test/admin/tasks/${taskId}`,{method:"PATCH",headers:{authorization:`Bearer ${created.token}`,"content-type":"application/json"},body:JSON.stringify({title:`Updated ${locked}`})}),{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"} as any);expect(edit.status).toBe(200);
			const event=await db.prepare("SELECT id,aggregate_revision AS revision FROM discord_event_outbox WHERE entity_id=? AND status='pending' ORDER BY aggregate_revision DESC LIMIT 1").bind(taskId).first<any>();
			await db.prepare("UPDATE discord_entity_links SET processed_revision=? WHERE entity_id=?").bind(event.revision,taskId).run();
			await db.prepare("UPDATE discord_event_outbox SET snapshot_completed=1 WHERE id=?").bind(event.id).run();
			let patchCount=0;const patchBodies:any[]=[];let thread:any=forumThread(taskId,event.id,threadId,{thread_metadata:{archived:true,locked}});
			const api=baseDiscordApi({extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`){if(request.method==="PATCH"){patchCount++;const body=await request.json<any>();patchBodies.push(body);thread={...thread,...body,thread_metadata:{archived:false,locked}};}return response(thread);}
				return null;
			},onMessageRead:async()=>response(starter)},event);
			const result=await run({discord_api:api},taskId);
			if(locked){expect(result.reason).toBe("topic_unavailable_or_moderated");expect(patchCount).toBe(0);}
			else{expect(result.reason).toBe("published");expect(patchBodies).toContainEqual({archived:false});expect(patchCount).toBeGreaterThanOrEqual(1);expect(thread.thread_metadata).toMatchObject({archived:false,locked:false});}
		}
	});

	it("updates the task summary and emits one event notification for submission, review, and integration", async () => {
		githubPullOverrides = {}; githubHeadSha = null;
		const created = await createTask(true, `Discord task lifecycle delivery ${crypto.randomUUID()}`), taskId = created.body.id;
		const dependent = await createTask(true, `Discord dependency child ${crypto.randomUUID()}`, [taskId]), dependentId=dependent.body.id;
		let dependentThreadId="", dependentStarter:any, dependentThread:any, dependentCreates=0;
		const dependentApi=baseDiscordApi({
			onCreate:async(request,row)=>{dependentCreates++;const body=await request.json<any>();dependentThreadId=nextId();dependentThread=forumThread(row.entityId,row.sourceActivityId,dependentThreadId,{name:body.name});dependentStarter={id:dependentThreadId,channel_id:dependentThreadId,author:{id:botId},embeds:body.message.embeds};return response({...dependentThread,message:dependentStarter});},
			extra:async(request,url)=>{if(url.pathname===`/api/v10/channels/${dependentThreadId}`){if(request.method==="PATCH")dependentThread={...dependentThread,...await request.json<any>()};return response(dependentThread);}if(url.pathname===`/api/v10/channels/${dependentThreadId}/messages/${dependentThreadId}`&&request.method==="PATCH"){dependentStarter={...dependentStarter,...await request.json<any>()};return response(dependentStarter);}return null;},
			onMessageRead:async()=>response(dependentStarter),
		},await eventFor(dependentId));
		let threadId = "", starter: any, thread: any, creates = 0, patches = 0, topicPatches = 0, loseNextNotificationResponse = false;
		const notifications: any[] = [];
		const simulatedDiscord = { async fetch(request: Request) {
			const url = new URL(request.url), path = url.pathname;
			if (path === "/api/v10/users/@me") return response({ id: botId, bot: true });
			if (path === `/api/v10/guilds/${guildId}`) return response({ id: guildId });
			if (path === `/api/v10/channels/${forumId}`) return response({ id: forumId, guild_id: guildId, type: 15, flags: 0, available_tags: [] });
			if (path === `/api/v10/channels/${forumId}/permissions/member/${botId}`) return response({ permissions });
			if (path === `/api/v10/guilds/${guildId}/threads/active`) return response({ threads: [] });
			if (path === `/api/v10/channels/${forumId}/threads/archived/public`) return response({ threads: [], has_more: false });
			if (path === `/api/v10/channels/${forumId}/threads` && request.method === "POST") {
				creates++; const body = await request.json<any>(); threadId = nextId();
				thread = forumThread(taskId, "create", threadId, { name: body.name });
				starter = { id: threadId, channel_id: threadId, author: { id: botId }, embeds: body.message.embeds };
				return response({ ...thread, message: starter });
			}
			if (path === `/api/v10/channels/${threadId}` && request.method === "GET") return response(thread);
			if (path === `/api/v10/channels/${threadId}` && request.method === "PATCH") { topicPatches++; thread = { ...thread, ...await request.json<any>() }; return response(thread); }
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "GET") return response(starter);
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "PATCH") { patches++; const body = await request.json<any>(); starter = { ...starter, embeds: body.embeds }; return response(starter); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "POST") { const body = await request.json<any>(), message = { id: nextId(), channel_id: threadId, author: { id: botId }, embeds: body.embeds }; notifications.push(message); if (loseNextNotificationResponse) { loseNextNotificationResponse = false; throw new Error("synthetic response loss after Discord accepted notification"); } return response(message); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "GET") return response(notifications);
			return response({ error: "unexpected simulated Discord request" }, 500);
		} };
		const deliveryEnv = { discord_api: simulatedDiscord };
		expect((await run(deliveryEnv, taskId)).reason).toBe("published"); expect(creates).toBe(1);
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch()-1 WHERE entity_id=? AND status='blocked'").bind(dependentId).run();
		expect((await run({discord_api:dependentApi},dependentId)).reason).toBe("published");expect(dependentCreates).toBe(1);
		expect(dependentStarter.embeds[0].fields.find((field:any)=>field.name==="Status").value).toContain("blocked");
		const update = await worker.fetch(new Request(`https://rustkore.test/admin/tasks/${taskId}`, { method: "PATCH", headers: { authorization: `Bearer ${created.token}`, "content-type": "application/json" }, body: JSON.stringify({ title: "Lifecycle summary after edit" }) }), { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" } as any);
		expect(update.status).toBe(200);
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(patches).toBe(1); expect(topicPatches).toBe(1); expect(starter.embeds[0].title).toBe("Lifecycle summary after edit"); expect(thread.name).toContain("Lifecycle summary after edit");
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id NOT IN (?,?)").bind(taskId,dependentId).run();
		const agent = await credential("Discord delivery submitter", "collaborator", "discord-delivery-agent"), mcpEnv = { ...runtimeEnv, API_RATE_LIMITER: undefined, DISCORD_EVENT_DELIVERY_ENABLED: "true" };
		const claim = await tool(agent.token, "claim_task", {}, 1, mcpEnv); expect(claim.output.task.id).toBe(taskId);
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(0);
		const submitted = await tool(agent.token, "submit_task", { taskId, leaseId: claim.output.task.leaseId, commitSha: agent.commitSha, pullRequestUrl: agent.pullRequestUrl, summary: "Synthetic work summary" }, 2, mcpEnv);
		expect(submitted.output.status).toBe("pending");
		loseNextNotificationResponse = true;
		expect((await run(deliveryEnv, taskId)).reason).toBe("upstream_uncertain");
		expect(patches).toBe(3); // The task snapshot was updated before the notification attempt.
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE entity_id=? AND source_activity_id IN (SELECT id FROM activity WHERE task_id=? AND action='task.submitted')").bind(taskId,taskId).run();
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(1); expect(JSON.stringify(notifications[0])).toContain(agent.pullRequestUrl);
		const reviewer = await credential("Discord delivery reviewer", "reviewer");
		const review = await tool(reviewer.token, "review_task", { submissionId: submitted.output.submissionId, decision: "accepted", comment: "must not be sent to Discord" }, 3, mcpEnv);
		expect(review.output.decision).toBe("accepted");
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(2); expect(JSON.stringify(notifications)).not.toContain("must not be sent to Discord");
		const adminGithubId = nextGithubId++, adminCollaboratorId = crypto.randomUUID(), adminLogin = `discord-lifecycle-admin-${crypto.randomUUID()}`;
		orgMemberships.set(adminLogin, "admin"); userIdsByLogin.set(adminLogin, adminGithubId);
		await db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(?,?,unixepoch(),?,?)").bind(adminCollaboratorId,"Discord lifecycle integration admin",adminGithubId,adminLogin).run();
		const session = await createWebSession(adminCollaboratorId);
		githubPullOverrides = { merge_commit_sha: "e".repeat(40) };
		const integrationResponse = await webRequest(`/api/admin/submissions/${submitted.output.submissionId}/integrate`, "POST", session, {}, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		expect(integrationResponse.status).toBe(200);
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(3); expect(JSON.stringify(notifications[2])).toContain("Task integrated");
		expect((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).count).toBe(1);
		const dependencyEvent=await db.prepare("SELECT o.source_activity_id AS activityId,o.status,a.action FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? AND json_extract(a.details_json,'$.reason')='dependency_available'").bind(dependentId).first<any>();
		expect(dependencyEvent).toMatchObject({action:"task.updated"});
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch()-1 WHERE source_activity_id=? AND status='blocked'").bind(dependencyEvent.activityId).run();
		const noticesBeforeDependencyRefresh=notifications.length;
		expect((await run({discord_api:dependentApi},dependentId)).reason).toBe("published");
		expect(dependentStarter.embeds[0].fields.find((field:any)=>field.name==="Status").value).toContain("available");
		expect(notifications).toHaveLength(noticesBeforeDependencyRefresh);
	});

	it("allows only one concurrent scheduled invocation to claim and create a forum topic", async () => {
		const created = await createTask(true, `Concurrent outbox ${crypto.randomUUID()}`), event = await eventFor(created.body.id);
		const threadId = nextId(); let creates = 0, started!: () => void, release!: () => void;
		const startedPromise = new Promise<void>(resolve => { started = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
		const api = baseDiscordApi({ onCreate: async (_request, row) => { creates++; started(); await gate; return response({ ...forumThread(row.entityId, row.sourceActivityId, threadId), message: starterMessage(row.entityId, row.sourceActivityId, threadId) }); } }, event);
		const first = run({ discord_api: api }, created.body.id);
		await startedPromise; await run({ discord_api: api }, created.body.id);
		release(); expect(await first).toMatchObject({ reason: "published" }); expect(creates).toBe(1);
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>()).status).toBe("published");
	});

	it("persists Retry-After and never uses an old text-channel destination", async () => {
		const created = await createTask(true, `Forum rate limit ${crypto.randomUUID()}`);
		const api = baseDiscordApi({ extra: async (_request, url) => url.pathname === `/api/v10/guilds/${guildId}` ? response({}, 429, { "retry-after": "120" }) : null });
		const before = Date.now(); await run({ discord_api: api }, created.body.id);
		expect(Date.now() - before).toBeLessThan(1000);
		const queued = await db.prepare("SELECT status,next_attempt_at AS nextAttemptAt,last_error_code AS code,reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>();
		expect(queued).toMatchObject({ status: "pending", code: "rate_limited", reconcileRequired: 0 });
		expect(queued.nextAttemptAt).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 119);

		const writeLimited = await createTask(true, `Forum write rate limit ${crypto.randomUUID()}`);
		const writeLimitedApi = baseDiscordApi({ onCreate: async () => response({ message: "rate limited" }, 429, { "retry-after": "90" }) }, await eventFor(writeLimited.body.id));
		await run({ discord_api: writeLimitedApi }, writeLimited.body.id);
		const writeQueued = await db.prepare("SELECT status,next_attempt_at AS nextAttemptAt,reconcile_required AS reconcileRequired,last_error_code AS code FROM discord_event_outbox WHERE entity_id=?").bind(writeLimited.body.id).first<any>();
		expect(writeQueued).toMatchObject({ status: "pending", reconcileRequired: 0, code: "rate_limited" });
		expect(writeQueued.nextAttemptAt).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 89);
	});

	it("recovers a topic accepted before a timeout from active forum threads, validating its starter author and marker", async () => {
		const created = await createTask(true, `Uncertain create ${crypto.randomUUID()}`), event = await eventFor(created.body.id), threadId = nextId();
		let creates = 0;
		const lostResponse = baseDiscordApi({ onCreate: async () => { creates++; throw new Error("synthetic connection lost after Discord accepted forum creation"); } }, event);
		await run({ discord_api: lostResponse }, created.body.id);
		expect((await db.prepare("SELECT status,reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>()).reconcileRequired).toBe(1);
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(created.body.id).run();
		const existing = forumThread(created.body.id, event.sourceActivityId, threadId);
		const recoveredApi = baseDiscordApi({ activeThreads: [existing], onMessageRead: async (_request, id, row) => response(starterMessage(row.entityId, row.sourceActivityId, id)) }, event);
		const result = await run({ discord_api: recoveredApi }, created.body.id);
		expect(result).toMatchObject({ reason: "published" }); expect(creates).toBe(1);
		expect((await db.prepare("SELECT thread_id AS threadId FROM discord_entity_links WHERE entity_id=?").bind(created.body.id).first<any>()).threadId).toBe(threadId);
	});

	it("recovers archived forum topics and blocks incomplete or ambiguous reconciliation", async () => {
		const archived = await createTask(true, `Archived recovery ${crypto.randomUUID()}`), archivedEvent = await eventFor(archived.body.id), archivedThreadId = nextId();
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(archived.body.id).run();
		const archivedThread = forumThread(archived.body.id, archivedEvent.sourceActivityId, archivedThreadId);
		const archivedApi = baseDiscordApi({ archivedPages: [{ threads: [{ ...archivedThread, thread_metadata: { archived: true, locked: false, archive_timestamp: new Date().toISOString() } }], has_more: false }], extra: async (request,url) => url.pathname===`/api/v10/channels/${archivedThreadId}`&&request.method==="PATCH" ? response({...archivedThread,thread_metadata:{archived:false,locked:false}}) : null, onMessageRead: async (_request, id, row) => response(starterMessage(row.entityId, row.sourceActivityId, id)) }, archivedEvent);
		expect(await run({ discord_api: archivedApi }, archived.body.id)).toMatchObject({ reason: "published" });

		const ambiguous = await createTask(true, `Ambiguous recovery ${crypto.randomUUID()}`), ambiguousEvent = await eventFor(ambiguous.body.id);
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(ambiguous.body.id).run();
		const one = forumThread(ambiguous.body.id, ambiguousEvent.sourceActivityId, nextId()), two = forumThread(ambiguous.body.id, ambiguousEvent.sourceActivityId, nextId());
		let createAttempts = 0;
		const ambiguousApi = baseDiscordApi({ activeThreads: [one, two], onCreate: async () => { createAttempts++; return response({}); } }, ambiguousEvent);
		const ambiguousResult = await run({ discord_api: ambiguousApi }, ambiguous.body.id);
		expect(ambiguousResult.reason).toBe("forum_reconciliation_inconclusive"); expect(createAttempts).toBe(0);
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(ambiguous.body.id).first<any>()).status).toBe("blocked");

		const incomplete = await createTask(true, `Incomplete scan ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(incomplete.body.id).run();
		const pages = [0, 1, 2].map(i => ({ threads: [{ id: String(BigInt(nextId()) + BigInt(i)), thread_metadata: { archive_timestamp: new Date(Date.now() - (i + 1) * 60_000).toISOString() } }], has_more: true }));
		const incompleteApi = baseDiscordApi({ archivedPages: pages }, await eventFor(incomplete.body.id));
		expect((await run({ discord_api: incompleteApi }, incomplete.body.id)).reason).toBe("forum_reconciliation_inconclusive");
	});

	it("keeps an uncertain publication in reconciliation after a rate limit", async () => {
		const created = await createTask(true, `Rate limited reconciliation ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(created.body.id).run();
		const api = baseDiscordApi({ extra: async (_request, url) => url.pathname === `/api/v10/guilds/${guildId}` ? response({}, 429, { "retry-after": "60" }) : null });
		await run({ discord_api: api }, created.body.id);
		const row = await db.prepare("SELECT status,reconcile_required AS reconcileRequired,last_error_code AS code FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>();
		expect(row).toMatchObject({ status: "uncertain", reconcileRequired: 1, code: "rate_limited" });
	});

	it("reconciles after D1 checkpoint failure and after a simulated Worker interruption with lease expiry", async () => {
		const created = await createTask(true, `D1 checkpoint failure ${crypto.randomUUID()}`), event = await eventFor(created.body.id), threadId = nextId();
		await db.prepare("CREATE TRIGGER fail_forum_link BEFORE INSERT ON discord_entity_links BEGIN SELECT RAISE(ABORT,'synthetic D1 link failure'); END").run();
		try {
			const api = baseDiscordApi({ onCreate: async (_request, row) => response({ ...forumThread(row.entityId, row.sourceActivityId, threadId), message: starterMessage(row.entityId, row.sourceActivityId, threadId) }) }, event);
			expect((await run({ discord_api: api }, created.body.id)).reason).toBe("storage");
		} finally { await db.prepare("DROP TRIGGER fail_forum_link").run(); }
		expect((await db.prepare("SELECT status,reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>())).toMatchObject({ status: "uncertain", reconcileRequired: 1 });
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(created.body.id).run();
		const existing = forumThread(created.body.id, event.sourceActivityId, threadId);
		const recovered = baseDiscordApi({ activeThreads: [existing], onMessageRead: async (_request, id, row) => response(starterMessage(row.entityId, row.sourceActivityId, id)) }, event);
		expect(await run({ discord_api: recovered }, created.body.id)).toMatchObject({ reason: "published" });

		const interrupted = await createTask(true, `Interrupted Worker ${crypto.randomUUID()}`), interruptedEvent = await eventFor(interrupted.body.id), interruptedThreadId = nextId();
		await db.prepare("UPDATE discord_event_outbox SET status='processing',lease_token='synthetic-expired-lease',lease_until=unixepoch()-1,reconcile_required=1 WHERE entity_id=?").bind(interrupted.body.id).run();
		const topic = forumThread(interrupted.body.id, interruptedEvent.sourceActivityId, interruptedThreadId);
		const afterRestart = baseDiscordApi({ activeThreads: [topic], onMessageRead: async (_request, id, row) => response(starterMessage(row.entityId, row.sourceActivityId, id)) }, interruptedEvent);
		expect(await run({ discord_api: afterRestart }, interrupted.body.id)).toMatchObject({ reason: "published" });
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(interrupted.body.id).first<any>()).status).toBe("published");
	});

	it("recovers expired delivery leases from the write-intent marker and blocks exhausted attempts", async () => {
		const beforeWrite = await createTask(true, `Interrupted before forum write ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='processing',lease_token='expired-before-write',lease_until=unixepoch()-1,attempts=1,reconcile_required=0 WHERE entity_id=?").bind(beforeWrite.body.id).run();
		let createdTopics = 0, reconciliationReads = 0;
		const beforeWriteApi = baseDiscordApi({
			onCall: (_request, url) => { if (url.pathname.includes("/threads/active") || url.pathname.includes("/archived/")) reconciliationReads++; },
			onCreate: async (_request, row) => { createdTopics++; const id = nextId(); return response({ ...forumThread(row.entityId, row.sourceActivityId, id), message: starterMessage(row.entityId, row.sourceActivityId, id) }); },
		}, await eventFor(beforeWrite.body.id));
		expect(await run({ discord_api: beforeWriteApi }, beforeWrite.body.id)).toMatchObject({ reason: "published" });
		expect(createdTopics).toBe(1); expect(reconciliationReads).toBe(0);

		const afterWrite = await createTask(true, `Interrupted after forum write intent ${crypto.randomUUID()}`), afterWriteEvent = await eventFor(afterWrite.body.id), threadId = nextId();
		await db.prepare("UPDATE discord_event_outbox SET status='processing',lease_token='expired-after-write-intent',lease_until=unixepoch()-1,attempts=1,reconcile_required=1 WHERE entity_id=?").bind(afterWrite.body.id).run();
		const existingTopic = forumThread(afterWrite.body.id, afterWriteEvent.sourceActivityId, threadId);
		let duplicateCreates = 0, starterReads = 0;
		const afterWriteApi = baseDiscordApi({
			activeThreads: [existingTopic],
			onMessageRead: async (_request, id, row) => { starterReads++; return response(starterMessage(row.entityId, row.sourceActivityId, id)); },
			onCreate: async () => { duplicateCreates++; return response({}); },
		}, afterWriteEvent);
		expect(await run({ discord_api: afterWriteApi }, afterWrite.body.id)).toMatchObject({ reason: "published" });
		expect(starterReads).toBe(1); expect(duplicateCreates).toBe(0);

		const exhausted = await createTask(true, `Expired lease exhausted ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='processing',lease_token='expired-at-limit',lease_until=unixepoch()-1,attempts=12,reconcile_required=0 WHERE entity_id=?").bind(exhausted.body.id).run();
		let exhaustedApiCalls = 0;
		expect(await run({ discord_api: { async fetch() { exhaustedApiCalls++; return response({}); } } }, exhausted.body.id)).toMatchObject({ reason: "empty" });
		expect(exhaustedApiCalls).toBe(0);
		expect(await db.prepare("SELECT status,attempts,last_error_code AS code FROM discord_event_outbox WHERE entity_id=?").bind(exhausted.body.id).first<any>()).toEqual({ status: "blocked", attempts: 12, code: "upstream_uncertain" });
	});

	it("fails closed when forum ID is missing, the channel is not an eligible forum, tags are required, or permissions are insufficient", async () => {
		const missing = await createTask(true, `Missing forum ID ${crypto.randomUUID()}`); let calls = 0;
		const noConfig = await processOneDiscordEvent(db, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", discord_api: { async fetch() { calls++; return response({}); } } } as any);
		expect(noConfig.reason).toBe("configuration"); expect(calls).toBe(0);
		const missingRow = await eventFor(missing.body.id); expect(missingRow).toBeTruthy();

		for (const [name, channel, permissionBits, expected] of [
			["wrong type", { type: 0 }, permissions, "destination_mismatch"],
			["wrong guild", { guild_id: "1578496950393639111" }, permissions, "destination_mismatch"],
			["required tag", { flags: 1 << 4, available_tags: [{ id: "1578496955555555556" }] }, permissions, "configuration"],
			["missing read permission", {}, String((1n << 10n) | (1n << 11n)), "permissions"],
		] as const) {
			const created = await createTask(true, `${name} ${crypto.randomUUID()}`); let writes = 0;
			const api = baseDiscordApi({ channel, permissionBits, onCreate: async () => { writes++; return response({}); } }, await eventFor(created.body.id));
			const result = await run({ discord_api: api }, created.body.id);
			expect(result.reason).toBe(expected); expect(writes).toBe(0);
		}
	});

	it("validates configured task status tags against the forum and applies only the configured tag", async () => {
		const validTag = "1578496955555555557", created = await createTask(true, `Validated tag ${crypto.randomUUID()}`);
		let createBody: any;
		const api = baseDiscordApi({ channel: { available_tags: [{ id: validTag, moderated: false }] }, onCreate: async (request, row) => {
			createBody = await request.json<any>(); const threadId = nextId();
			return response({ ...forumThread(row.entityId, row.sourceActivityId, threadId, { name: createBody.name }), message: { id: threadId, channel_id: threadId, author: { id: botId }, embeds: createBody.message.embeds } });
		} }, await eventFor(created.body.id));
		expect((await run({ discord_api: api, DISCORD_TASKS_TAG_IDS: JSON.stringify({ available: validTag }) }, created.body.id)).reason).toBe("published");
		expect(createBody.applied_tags).toEqual([validTag]);

		const invalid = await createTask(true, `Rejected status tag ${crypto.randomUUID()}`); let writes = 0;
		const invalidApi = baseDiscordApi({ channel: { available_tags: [{ id: validTag, moderated: false }] }, onCreate: async () => { writes++; return response({}); } }, await eventFor(invalid.body.id));
		expect((await run({ discord_api: invalidApi, DISCORD_TASKS_TAG_IDS: JSON.stringify({ available: "1578496955555555558" }) }, invalid.body.id)).reason).toBe("configuration");
		expect(writes).toBe(0);
	});

	it("revalidates public task eligibility, lease ownership, and remaining execution budget before forum writes", async () => {
		const ineligible = await createTask(true, `Ineligible event ${crypto.randomUUID()}`);
		await db.prepare("UPDATE activity SET action='task.hidden' WHERE task_id=? AND action='task.created'").bind(ineligible.body.id).run();
		let ineligibleWrites = 0;
		const ineligibleResult = await run({ discord_api: baseDiscordApi({ onCreate: async () => { ineligibleWrites++; return response({}); } }, await eventFor(ineligible.body.id)) }, ineligible.body.id);
		expect(ineligibleResult.reason).toBe("ineligible_event"); expect(ineligibleWrites).toBe(0);

		const lostLease = await createTask(true, `Lost lease ${crypto.randomUUID()}`), lostLeaseEvent = await eventFor(lostLease.body.id); let lostLeaseWrites = 0;
		const leaseApi = baseDiscordApi({ onCall: async (request, url) => {
			if (request.method === "GET" && url.pathname === `/api/v10/channels/${forumId}/permissions/member/${botId}`) await db.prepare("UPDATE discord_event_outbox SET lease_token='stolen-lease' WHERE id=?").bind(lostLeaseEvent.id).run();
		}, onCreate: async () => { lostLeaseWrites++; return response({}); } }, lostLeaseEvent);
		expect((await run({ discord_api: leaseApi }, lostLease.body.id)).reason).toBe("lease_lost"); expect(lostLeaseWrites).toBe(0);

		const lowBudget = await createTask(true, `Budget exhausted ${crypto.randomUUID()}`); let writes = 0, fakeNow = performance.now();
		const spy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);
		try {
			const budgetApi = baseDiscordApi({ onCall: async (request, url) => {
				if (request.method === "GET" && url.pathname === `/api/v10/channels/${forumId}/permissions/member/${botId}`) fakeNow += 8_000;
			}, onCreate: async () => { writes++; return response({}); } }, await eventFor(lowBudget.body.id));
			const result = await run({ discord_api: budgetApi }, lowBudget.body.id);
			expect(result.reason).toBe("budget_exhausted_before_write"); expect(writes).toBe(0);
		} finally { spy.mockRestore(); }
	});

	it("exposes a bounded read-only dry-run and reports whether a forum ID is configured", async () => {
		const adminCollaboratorId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const session = await createWebSession(adminCollaboratorId);
		const created = await createTask(true, `Dry run ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='disabled',last_error_code=NULL WHERE entity_id<>? AND status IN ('pending','uncertain','blocked')").bind(created.body.id).run();
		let discordRequests = 0;
		const configured = await webRequest("/api/admin/discord/outbox", "GET", session, undefined, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, discord_api: { async fetch() { discordRequests++; throw new Error("dry-run must not call Discord"); } } });
		const body = await configured.json<any>();
		expect(configured.status).toBe(200); expect(body.deliveryEnabled).toBe(true); expect(body.forumConfigured).toBe(true); expect(body.outboundRequests).toBe(0); expect(body.dryRun).toBe(true);
		expect(body.inspectable.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(body.wouldProcess.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(discordRequests).toBe(0);
	});
});
