Warning: truncated output (original token count: 168432)
Total output lines: 6416

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildEntityNavigationUrl, enqueueExpiredTaskEvents, processDiscordEventBatch, processOneDiscordEvent, taskEventOutboxStatement, taskEventsForReleasedLeaseStatement } from "../src/discord-events";
import { discoverPublicGitHubEvents } from "../src/github-events";
import { buildPrivacyInventory, inspectPrivacyQueryPlans, validatePrivacyCoverage } from "../src/privacy";
import { applyPrivacyTreatment, buildPrivacyTreatmentPlan, validatePrivacyTreatmentCoverage, verifyPrivacyTreatment } from "../src/privacy-treatment";
import { processDiscordCommentBatch, processDiscordCommentLifecycleOne } from "../src/discord-comment-sync";
import { PRIVACY_EXCLUDED_SOURCES } from "../src/privacy-coverage";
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
import discordTaskDeliveryProgressMigration from "../migrations/0028_discord_task_delivery_progress.sql?raw";
import repairOrphanedDiscordEventsMigration from "../migrations/0029_repair_orphaned_discord_events.sql?raw";
import discordArchitectureDecisionsMigration from "../migrations/0030_discord_architecture_decisions.sql?raw";
import discordOutboxTypedIntegrityMigration from "../migrations/0031_discord_outbox_typed_integrity.sql?raw";
import discordGitHubPublicEventsMigration from "../migrations/0032_discord_github_public_events.sql?raw";
import discordTopicReconciliationNameMigration from "../migrations/0033_discord_topic_reconciliation_name.sql?raw";
import discordOutboxLinkTooLongMigration from "../migrations/0034_discord_outbox_link_too_long.sql?raw";
import architectureCommentKindMigration from "../migrations/0035_architecture_comment_kind.sql?raw";
import discordCommentSyncMigration from "../migrations/0036_discord_comment_sync.sql?raw";
import discordCommentLifecycleMigration from "../migrations/0037_discord_comment_lifecycle.sql?raw";
import discordArchitectureInteractionsMigration from "../migrations/0038_discord_architecture_interactions.sql?raw";
import discordArchitectureReceiptDecisionMigration from "../migrations/0039_discord_architecture_receipt_decision.sql?raw";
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
	let commentWritePrepared = false;
	return new Proxy(database, { get(target, property) {
		if (property === "batch") return async (statements: D1PreparedStatement[]) => {
			if (commentWritePrepared) { commentWritePrepared = false; await database.prepare("UPDATE web_sessions SET expires_at=0 WHERE session_hash=?").bind(sessionHash).run(); }
			return target.batch(statements);
		};
		if (property === "prepare") return (sql: string) => {
			const statement = target.prepare(sql);
			if (!sql.includes("INSERT INTO architecture_comments")) return statement;
			commentWritePrepared = true;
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
	const migrationOwner=crypto.randomUUID(),migrationTask=crypto.randomUUID(),publishedEvent=crypto.randomUUID(),pendingNoticeEvent=crypto.randomUUID(),pendingSilentEvent=crypto.randomUUID();
	await db.batch([
		db.prepare("INSERT INTO collaborators(id,name,created_at) VALUES(?, 'synthetic migration owner', unixepoch())").bind(migrationOwner),
		db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES(?, 'synthetic migration task', '', '', ?, unixepoch(), unixepoch())").bind(migrationTask,migrationOwner),
		db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'task.created','{}',unixepoch()),(?,?,?,'task.submitted','{}',unixepoch()),(?,?,?,'task.updated','{}',unixepoch())").bind(publishedEvent,migrationTask,migrationOwner,pendingNoticeEvent,migrationTask,migrationOwner,pendingSilentEvent,migrationTask,migrationOwner),
		db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,published_at)
			VALUES(?,?,'task',?,'tasks',1,'published',1,unixepoch(),unixepoch(),unixepoch(),unixepoch()),
			(?,?,'task',?,'tasks',2,'pending',0,unixepoch(),unixepoch(),unixepoch(),NULL),
			(?,?,'task',?,'tasks',3,'pending',0,unixepoch(),unixepoch(),unixepoch(),NULL)`)
			.bind(publishedEvent,publishedEvent,migrationTask,pendingNoticeEvent,pendingNoticeEvent,migrationTask,pendingSilentEvent,pendingSilentEvent,migrationTask),
	]);
	await applyD1Migrations(db,[{name:"0028_discord_task_delivery_progress.sql",queries:migrationQueries(discordTaskDeliveryProgressMigration)}]);
	const migrationProgress=await db.prepare(`SELECT source_activity_id AS sourceActivityId,notification_required AS notificationRequired,snapshot_completed AS snapshotCompleted,
		notification_completed AS notificationCompleted,notification_reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision`).bind(migrationTask).all<any>();
	expect(migrationProgress.results).toEqual([
		{sourceActivityId:publishedEvent,notificationRequired:0,snapshotCompleted:1,notificationCompleted:1,reconcileRequired:0},
		{sourceActivityId:pendingNoticeEvent,notificationRequired:1,snapshotCompleted:0,notificationCompleted:0,reconcileRequired:0},
		{sourceActivityId:pendingSilentEvent,notificationRequired:0,snapshotCompleted:0,notificationCompleted:1,reconcileRequired:0},
	]);
	await applyD1Migrations(db,[{name:"0029_repair_orphaned_discord_events.sql",queries:migrationQueries(repairOrphanedDiscordEventsMigration)}]);
	await applyD1Migrations(db,[{name:"0030_discord_architecture_decisions.sql",queries:migrationQueries(discordArchitectureDecisionsMigration)}]);
	expect((await db.prepare("SELECT source_activity_id AS sourceActivityId,task_id AS taskId FROM discord_event_outbox WHERE id=?").bind(publishedEvent).first<any>())).toEqual({sourceActivityId:publishedEvent,taskId:migrationTask});
	const migrationDecision="migration-preserved-decision",migrationDecisionHistory="migration-preserved-decision-history";
	await db.batch([
		db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,task_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at) VALUES('task',?,?,'tasks','1','2','3','3',?,1,unixepoch(),unixepoch())").bind(migrationTask,migrationTask,publishedEvent),
		db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,created_at,updated_at,published_at) VALUES(?,'Migration decision','C','Exercise 0031 preservation','discussion','public',unixepoch(),unixepoch(),unixepoch())").bind(migrationDecision),
		db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'proposed','','{}',unixepoch(),'public')").bind(migrationDecisionHistory,migrationDecision),
		db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at) VALUES(?,?,'decision',?,?,'discussions',1,'pending',0,unixepoch(),unixepoch(),unixepoch())").bind(migrationDecisionHistory,migrationDecisionHistory,migrationDecision,migrationDecision),
		db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','4','5','6','6',?,1,unixepoch(),unixepoch())").bind(migrationDecision,migrationDecision,migrationDecisionHistory),
	]);
	await applyD1Migrations(db,[{name:"0031_discord_outbox_typed_integrity.sql",queries:migrationQueries(discordOutboxTypedIntegrityMigration)}]);
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='task' AND entity_id=?").bind(migrationTask).first<any>()).count)).toBe(3);
	expect(await db.prepare("SELECT task_id,source_activity_id,decision_id,source_history_id,destination_key FROM discord_entity_links WHERE entity_type='task' AND entity_id=?").bind(migrationTask).first<any>()).toEqual({task_id:migrationTask,source_activity_id:publishedEvent,decision_id:null,source_history_id:null,destination_key:"tasks"});
	expect(await db.prepare("SELECT decision_id,source_history_id,task_id,source_activity_id,destination_key FROM discord_entity_links WHERE entity_type='decision' AND entity_id=?").bind(migrationDecision).first<any>()).toEqual({decision_id:migrationDecision,source_history_id:migrationDecisionHistory,task_id:null,source_activity_id:null,destination_key:"discussions"});
	expect(await db.prepare("SELECT decision_id,source_history_id,status FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=?").bind(migrationDecision).first<any>()).toEqual({decision_id:migrationDecision,source_history_id:migrationDecisionHistory,status:"pending"});
	await applyD1Migrations(db,[{name:"0032_discord_github_public_events.sql",queries:migrationQueries(discordGitHubPublicEventsMigration)}]);
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='task' AND entity_id=?").bind(migrationTask).first<any>()).count)).toBe(3);
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_type='task' AND entity_id=?").bind(migrationTask).first<any>()).count)).toBe(1);
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=?").bind(migrationDecision).first<any>()).count)).toBe(1);
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_type='decision' AND entity_id=?").bind(migrationDecision).first<any>()).count)).toBe(1);
	await applyD1Migrations(db,[{name:"0033_discord_topic_reconciliation_name.sql",queries:migrationQueries(discordTopicReconciliationNameMigration)}]);
	expect(await db.prepare("SELECT attempted_topic_name AS attemptedTopicName,source_history_id AS sourceHistoryId,status FROM discord_event_outbox WHERE id=?").bind(migrationDecisionHistory).first<any>()).toEqual({attemptedTopicName:null,sourceHistoryId:migrationDecisionHistory,status:"pending"});
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='task' AND entity_id=?").bind(migrationTask).first<any>()).count)).toBe(3);
	await applyD1Migrations(db,[{name:"0034_discord_outbox_link_too_long.sql",queries:migrationQueries(discordOutboxLinkTooLongMigration)}]);
	await applyD1Migrations(db,[{name:"0035_architecture_comment_kind.sql",queries:migrationQueries(architectureCommentKindMigration)}]);
	await applyD1Migrations(db,[{name:"0036_discord_comment_sync.sql",queries:migrationQueries(discordCommentSyncMigration)}]);
	await applyD1Migrations(db,[{name:"0037_discord_comment_lifecycle.sql",queries:migrationQueries(discordCommentLifecycleMigration)}]);
	await applyD1Migrations(db,[{name:"0038_discord_architecture_interactions.sql",queries:migrationQueries(discordArchitectureInteractionsMigration)}]);
	await applyD1Migrations(db,[{name:"0039_discord_architecture_receipt_decision.sql",queries:migrationQueries(discordArchitectureReceiptDecisionMigration)}]);
	expect(await db.prepare("SELECT source_history_id AS sourceHistoryId,entity_type AS entityType,entity_id AS entityId,status,last_error_code AS lastErrorCode FROM discord_event_outbox WHERE id=?").bind(migrationDecisionHistory).first<any>()).toEqual({sourceHistoryId:migrationDecisionHistory,entityType:"decision",entityId:migrationDecision,status:"pending",lastErrorCode:null});
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id IN (?,?)").bind(migrationTask,migrationDecision).first<any>()).count)).toBe(2);
	await db.batch([
		db.prepare("DELETE FROM discord_entity_links WHERE entity_id IN (?,?)").bind(migrationTask,migrationDecision),
		db.prepare("DELETE FROM discord_event_outbox WHERE entity_id IN (?,?)").bind(migrationTask,migrationDecision),
		db.prepare("DELETE FROM architecture_history WHERE id=?").bind(migrationDecisionHistory),
		db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(migrationDecision),
		db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(migrationTask),
		db.prepare("DELETE FROM activity WHERE task_id=?").bind(migrationTask),
		db.prepare("DELETE FROM tasks WHERE id=?").bind(migrationTask),
		db.prepare("DELETE FROM collaborators WHERE id=?").bind(migrationOwner),
	]);
	const collaboratorId = crypto.randomUUID(), tokenId = crypto.randomUUID();
	adminToken = `local-admin-token-${crypto.randomUUID()}`;
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(adminToken));
	const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	await db.batch([
		db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,unixepoch(),?,?)").bind(collaboratorId, "Test Admin", 99999, "test-admin"),
		db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,created_at) VALUES (?,?,?,?,?,unixepoch())").bind(tokenId, tokenHash, "admin", "admin", collaboratorId),
	]);
});

describe("M3.4 GitHub event schema and discovery", () => {
	it("records public GitHub snapshots as non-attributable external data in the privacy contract", () => {
		const excluded = new Set(PRIVACY_EXCLUDED_SOURCES.map((source) => source.table));
		expect(excluded.has("discord_github_entities")).toBe(true);
		expect(excluded.has("discord_github_events")).toBe(true);
		expect(excluded.has("discord_github_poll_sources")).toBe(true);
	});

	it("enforces typed GitHub outbox and target references for both delivery tables", async () => {
		const issueId = "1472554035:900100", releaseId = "1472554035:900101";
		const issueEvent = crypto.randomUUID(), releaseEvent = crypto.randomUUID();
		const issueNumber = Number(issueId.split(":")[1]), now = Math.floor(Date.now() / 1000), publicJson = JSON.stringify({ repository: "RustKore/RustKore", repositoryId: "1472554035", remoteId: String(issueNumber), issueNumber, title: "public issue", body: "", state: "open", labels: [], url: `https://github.com/RustKore/RustKore/issues/${issueNumber}`, createdAt: new Date(now * 1000).toISOString(), updatedAt: new Date(now * 1000).toISOString(), publishedAt: null, prerelease: false, downloads: [] });
		await db.batch([
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,observed_at) VALUES('issue',?,'1472554035','RustKore/RustKore',?,?,?,'hash','open',?,?,1,1,?)")
				.bind(issueId, String(issueNumber), issueNumber, publicJson, new Date(now * 1000).toISOString(), new Date(now * 1000).toISOString(), now),
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,public_json,content_hash,state,published_at,created_at,updated_at,active,revision,observed_at) VALUES('release',?,'1472554035','RustKore/RustKore',?,'{}','hash','published',?,?,?,1,1,?)")
				.bind(releaseId, releaseId.split(":")[1], new Date(now * 1000).toISOString(), new Date(now * 1000).toISOString(), new Date(now * 1000).toISOString(), now),
			db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'issue',?,1,'opened',0,?),(?,'release',?,1,'published',0,?)").bind(issueEvent, issueId, now, releaseEvent, releaseId, now),
		]);
		const invalid = [
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at) VALUES('invalid-task',?,'task',?,'issue',?,'tasks',1,'pending',?,?,?)").bind(issueEvent, issueId, issueId, now, now, now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at) VALUES('invalid-cross',?,'issue',?,'issue',?,'issues',1,'pending',?,?,?)").bind(releaseEvent, issueId, issueId, now, now, now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at) VALUES('invalid-null-source',NULL,'release',?,'release',?,'releases',1,'pending',?,?,?)").bind(releaseId, releaseId, now, now, now),
			db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,processed_revision,created_at,updated_at) VALUES('issue',?,'issue',?,'issues','channel_message','g','c','t','m',1,?,?)").bind(issueId, issueId, now, now),
			db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,message_id,source_github_event_id,processed_revision,created_at,updated_at) VALUES('release',?,'release',?,'releases','forum_thread','g','c','m',?,1,?,?)").bind(releaseId, releaseId, releaseEvent, now, now),
		];
		for (const statement of invalid) await expect(statement.run()).rejects.toThrow();
		await db.batch([
			db.prepare("DELETE FROM discord_github_events WHERE id IN (?,?)").bind(issueEvent, releaseEvent),
			db.prepare("DELETE FROM discord_github_entities WHERE entity_id IN (?,?)").bind(issueId, releaseId),
		]);
	});

	it("baselines old public issues and releases without backfill, and includes closed issues in the incremental poll", async () => {
		await db.batch([
			db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"),
			db.prepare("DELETE FROM discord_github_events"),
			db.prepare("DELETE FROM discord_github_entities"),
			db.prepare("DELETE FROM discord_github_poll_sources"),
		]);
		let issueMode: "old" | "closed" | "reopened" = "old", releaseMode: "old" | "updated" = "old", issueQueryHadStateAll = false, issueBaselineHadNoSince = false, issueBaselineUsedStableSort = false, repositoryIdentity = 1472554035, issueFailure: "none" | "rate_limited" | "timeout" = "none", nextIssuePageOnce = true;
		const old = new Date("2020-01-01T00:00:00Z").toISOString(), current = new Date(Date.now() + 60_000).toISOString();
		const apiResponse = (body: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers });
		const issue = (number: number, state: "open" | "closed", createdAt: string, updatedAt: string, isPull = false) => ({ id: number + 900_000, number, title: `Issue ${number}`, body: "public body", state, html_url: `https://github.com/RustKore/RustKore/issues/${number}`, repository_url: "https://api.github.com/repos/RustKore/RustKore", created_at: createdAt, updated_at: updatedAt, labels: [{ name: "public" }], ...(isPull ? { pull_request: { url: "https://api.github.com/repos/RustKore/RustKore/pulls/10" } } : {}) });
		const longReleaseTag = `release-${"x".repeat(205)}`;
		let githubCalls = 0;
		const api = { async fetch(request: Request) {
			githubCalls++;
			const url = new URL(request.url);
			if (url.pathname === "/repos/RustKore/RustKore") return apiResponse({ id: repositoryIdentity, full_name: "RustKore/RustKore", private: false });
			if (url.pathname === "/repos/RustKore/RustKore-Dev") return apiResponse({ id: 1472413946, full_name: "RustKore/RustKore-Dev", private: false });
			if (url.pathname.endsWith("/issues")) {
				issueQueryHadStateAll ||= url.searchParams.get("state") === "all";
				issueBaselineHadNoSince ||= !url.searchParams.has("since");
				issueBaselineUsedStableSort ||= !url.searchParams.has("since") && url.searchParams.get("sort") === "created";
				if (url.pathname.includes("RustKore-Dev")) return apiResponse([]);
				if (issueFailure === "rate_limited") return apiResponse({}, 429, { "retry-after": "45" });
				if (issueFailure === "timeout") throw new Error("fixture timeout");
				const listed = issueMode === "old" ? [issue(10, "open", old, old), issue(11, "open", old, old, true)] : [issue(10, issueMode === "closed" ? "closed" : "open", old, current)];
				const since = url.searchParams.get("since"), values = since ? listed.filter((item) => Date.parse(item.updated_at) >= Date.parse(since)) : listed;
				if (nextIssuePageOnce && url.searchParams.get("page") === "1") {
					nextIssuePageOnce = false; const next = new URL(url); next.searchParams.set("page", "2");
					return apiResponse(values, 200, { link: `<${next.toString()}>; rel="next"` });
				}
				return apiResponse(values);
			}
			if (url.pathname.endsWith("/releases")) return apiResponse([
				{ id: 77, name: "Old release", tag_name: "v0.1", body: releaseMode === "updated" ? "edited notes" : "notes", html_url: "https://github.com/RustKore/RustKore/releases/tag/v0.1", draft: false, prerelease: false, created_at: old, published_at: old, assets: [] },
				{ id: 78, name: "Draft release", tag_name: "v0.2", body: "draft", html_url: "https://github.com/RustKore/RustKore/releases/tag/v0.2", draft: true, prerelease: false, created_at: old, published_at: null, assets: [] },
				{ id: 79, name: "Slash-tag release", tag_name: "releases/v1.0", body: "notes", html_url: "https://github.com/RustKore/RustKore/releases/tag/releases/v1.0", draft: false, prerelease: true, created_at: old, published_at: old, assets: [] },
				{ id: 80, name: "Long-tag release", tag_name: longReleaseTag, body: "notes", html_url: `https://github.com/RustKore/RustKore/releases/tag/${longReleaseTag}`, draft: false, prerelease: false, created_at: old, published_at: old, assets: [] },
			]);
			return apiResponse({}, 404);
		} };
		const usage = { restCalls: 0, d1Queries: 0 };
		const options = () => ({ restCallBudget: 48, d1QueryBudget: 50, wallDeadline: performance.now() + 10_000 });
		const exhausted = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, { restCalls: 0, d1Queries: 46 }, options());
		expect(exhausted.processed).toBe(false); expect(githubCalls).toBe(0);
		const baseline = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, usage, options());
		expect(baseline.reason).toBe("polled");
		expect(issueQueryHadStateAll).toBe(true);
		expect(issueBaselineHadNoSince).toBe(true);
		expect(issueBaselineUsedStableSort).toBe(true);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type IN ('issue','release')").first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT page FROM discord_github_poll_sources WHERE source_key='1472554035:issue'").first<any>()).page)).toBe(2);
		const beforeIdentityMismatch = await db.prepare("SELECT source_key,watermark,page FROM discord_github_poll_sources ORDER BY source_key").all<any>();
		repositoryIdentity = 7;
		const mismatch = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, { restCalls: 0, d1Queries: 0 }, options());
		expect(mismatch.reason).toBe("identity_mismatch");
		expect((await db.prepare("SELECT source_key,watermark,page FROM discord_github_poll_sources ORDER BY source_key").all<any>()).results).toEqual(beforeIdentityMismatch.results);
		repositoryIdentity = 1472554035;
		await db.prepare("UPDATE discord_github_poll_sources SET next_attempt_at=0,last_error_code=NULL").run();
		for (const failure of ["rate_limited", "timeout"] as const) {
			const cursorBefore = await db.prepare("SELECT page,watermark,scan_since FROM discord_github_poll_sources WHERE source_key='1472554035:issue'").first<any>();
			issueFailure = failure;
			const failedPage = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, usage, options());
			expect(failedPage.results?.some((row) => row.reason === (failure === "rate_limited" ? "rate_limited" : "upstream_uncertain"))).toBe(true);
			expect(await db.prepare("SELECT page,watermark,scan_since FROM discord_github_poll_sources WHERE source_key='1472554035:issue'").first<any>()).toEqual(cursorBefore);
			await db.prepare("UPDATE discord_github_poll_sources SET next_attempt_at=0,last_error_code=NULL").run();
		}
		issueFailure = "none"; usage.restCalls = 0; usage.d1Queries = 0;
		const resumed = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, usage, options());
		expect(resumed.results?.some((row) => row.source === "1472554035:issue" && row.complete)).toBe(true);
		expect(Number((await db.prepare("SELECT page FROM discord_github_poll_sources WHERE source_key='1472554035:issue'").first<any>()).page)).toBe(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type IN ('issue','release')").first<any>()).count)).toBe(0);
		usage.restCalls = 0; usage.d1Queries = 0;
		issueMode = "closed";
		releaseMode = "updated";
		const update = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, usage, options());
		expect(update.reason).toBe("polled");
		issueMode = "reopened";
		const reopen = await discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, usage, options());
		expect(reopen.reason).toBe("polled");
		const rows = await db.prepare("SELECT e.entity_type AS type,o.destination_key AS destination,e.notification_required AS notify,e.operation FROM discord_event_outbox o JOIN discord_github_events e ON e.id=o.source_github_event_id ORDER BY e.entity_type,e.aggregate_revision").all<any>();
		expect(rows.results.map((row) => [row.type,row.destination,row.notify,row.operation])).toEqual([["issue","issues",1,"closed"],["issue","issues",1,"reopened"],["release","releases",0,"edited"]]);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_github_entities WHERE entity_type='release'").first<any>()).count)).toBe(3);
		const publishedRelease = JSON.parse((await db.prepare("SELECT public_json FROM discord_github_entities WHERE entity_type='release' AND remote_id='77'").first<any>()).public_json);
		expect(publishedRelease.updatedAt).toBe(publishedRelease.publishedAt);
		expect((await db.prepare("SELECT public_json FROM discord_github_entities WHERE entity_type='release' AND remote_id='79'").first<any>()).public_json).toContain("releases%2Fv1.0");
		expect(JSON.parse((await db.prepare("SELECT public_json FROM discord_github_entities WHERE entity_type='release' AND remote_id='80'").first<any>()).public_json).tagName).toBe(longReleaseTag);
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"), db.prepare("DELETE FROM discord_github_events"), db.prepare("DELETE FROM discord_github_entities"), db.prepare("DELETE FROM discord_github_poll_sources")]);
	});

	it("keeps the scan-start watermark across mutable offset pagination and re-reads displaced issues", async () => {
		await db.batch([
			db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"),
			db.prepare("DELETE FROM discord_github_events"),
			db.prepare("DELETE FROM discord_github_entities"),
			db.prepare("DELETE FROM discord_github_poll_sources"),
		]);
		const scanStart = Math.floor(Date.now() / 1000), oldUpdatedAt = new Date((scanStart - 240) * 1000).toISOString();
		await db.prepare("INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,scan_since,page,initialized,next_attempt_at,updated_at) VALUES('1472554035:issue','1472554035','RustKore/RustKore','issue',?,?,NULL,1,1,0,?)")
			.bind(scanStart - 1000, oldUpdatedAt, scanStart).run();
		const issues = Array.from({ length: 41 }, (_, index) => ({
			id: 900_000 + index + 1, number: index + 1, title: `Issue ${index + 1}`, body: "public body", state: "open",
			html_url: `https://github.com/RustKore/RustKore/issues/${index + 1}`, repository_url: "https://api.github.com/repos/RustKore/RustKore",
			created_at: oldUpdatedAt, updated_at: oldUpdatedAt, labels: [],
		}));
		let shiftedIssue = false, clockAdvanced = false;
		const api = { async fetch(request: Request) {
			const url = new URL(request.url);
			if (url.pathname === "/repos/RustKore/RustKore") return new Response(JSON.stringify({ id: 1472554035, full_name: "RustKore/RustKore", private: false }));
			if (url.pathname === "/repos/RustKore/RustKore-Dev") return new Response(JSON.stringify({ id: 1472413946, full_name: "RustKore/RustKore-Dev", private: false }));
			if (url.pathname === "/repos/RustKore/RustKore/issues") {
				const since = Date.parse(url.searchParams.get("since") ?? "");
				const matching = issues.filter((issue) => Date.parse(issue.updated_at) >= since)
					.sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at) || a.number - b.number);
				const page = Number(url.searchParams.get("page")), values = matching.slice((page - 1) * 20, page * 20);
				if (page === 1 && !shiftedIssue) {
					shiftedIssue = true;
					issues[0].updated_at = new Date((scanStart + 360) * 1000).toISOString();
				}
				const headers: HeadersInit = page * 20 < matching.length ? { link: `<${new URL(`?per_page=20&page=${page + 1}&sort=updated&direction=asc&state=all&since=${encodeURIComponent(url.searchParams.get("since")!)}`, url).toString()}>; rel="next"` } : {};
				return new Response(JSON.stringify(values), { headers });
			}
			if (url.pathname.endsWith("/issues") || url.pathname.endsWith("/releases")) return new Response("[]");
			return new Response("{}", { status: 404 });
		} };
		const poll = () => discoverPublicGitHubEvents(db, { GITHUB_API_TOKEN: "fixture-token", github_api: api }, { restCalls: 0, d1Queries: 0 }, { restCallBudget: 48, d1QueryBudget: 50, wallDeadline: performance.now() + 10_000 });
		try {
			for (let page = 0; page < 3; page++) {
				const result = await poll();
				expect(result.results?.some((row) => row.source === "1472554035:issue" && row.complete === (page === 2))).toBe(true);
				if (page === 0) { vi.setSystemTime(new Date((scanStart + 360) * 1000)); clockAdvanced = true; }
			}
			const completed = await db.prepare("SELECT watermark,scan_since,page FROM discord_github_poll_sources WHERE source_key='1472554035:issue'").first<any>();
			expect(completed).toMatchObject({ watermark: new Date(scanStart * 1000).toISOString(), scan_since: null, page: 1 });
			await poll();
			expect(await db.prepare("SELECT 1 FROM discord_github_entities WHERE entity_type='issue' AND entity_id='1472554035:21'").first()).toBeTruthy();
		} finally {
			if (clockAdvanced) vi.useRealTimers();
			await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"), db.prepare("DELETE FROM discord_github_events"), db.prepare("DELETE FROM discord_github_entities"), db.prepare("DELETE FROM discord_github_poll_sources")]);
		}
	});

	it("routes Discord architecture interactions through canonical mutations with linked identity and durable idempotency", async () => {
		const githubLogin = `discord-architecture-${crypto.randomUUID()}`, member = await credential(githubLogin,"collaborator",`${githubLogin}-agent`), discordUserId = "700000000000000991", guildId = "700000000000000992", forumId = "700000000000000993", threadId = "700000000000000994", starterId = "700000000000000995";
		orgMemberships.set(githubLogin,"member"); organizationTeams.set(githubLogin,new Set(["Developers"]));
		await db.prepare("UPDATE collaborators SET github_login=? WHERE id=?").bind(githubLogin,member.collaboratorId).run();
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES(?,'discord',?,?,?,unixepoch(),unixepoch())").bind(member.collaboratorId,discordUserId,githubLogin,githubLogin).run();
		const secret = `local-architecture-secret-${crypto.randomUUID()}`.padEnd(48,"x"), localEnv = { ...runtimeEnv, M4_ARCHITECTURE_COMMANDS_ENABLED:"true", M4_ARCHITECTURE_GUILD_ID:guildId, DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID:forumId, DISCORD_SYNC_HMAC_SECRET:secret, DISCORD_EVENT_DELIVERY_ENABLED:"true" };
		const signed = async (body: unknown, nonce = crypto.randomUUID()) => {
			const path="/api/internal/discord/architecture/actions", bodyText=JSON.stringify(body), timestamp=String(Math.floor(Date.now()/1000)), canonical=`rk-m4-v1\nPOST\n${path}\n${timestamp}\n${nonce}\n${bodyText}`;
			const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]),signature=[...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(canonical)))].map((byte)=>byte.toString(16).padStart(2,"0")).join("");
			return worker.fetch(new Request(`https://rustkore.test${path}`,{method:"POST",headers:{"content-type":"application/json","x-rk-timestamp":timestamp,"x-rk-nonce":nonce,"x-rk-signature":signature},body:bodyText}),localEnv as any);
		};
		const base = { discordUserId,guildId,channelId:forumId };
		const unlinked = await signed({ ...base,discordUserId:"700000000000000996",interactionId:"700000000000000996",operation:"create",data:{title:"Rejected",problem:"Unlinked identity"} });
		expect(unlinked.status).toBe(403);
		const createInteractionId = "700000000000000997", createData = { title:"Discord authored proposal",class:"C",problem:"Exercise native command canonical write",motivation:"Test the M4.3 route",recommendation:"Use the same architecture API",evidence:["https://example.invalid/evidence"],visibility:"public" };
		const createdResponse = await signed({ ...base,interactionId:createInteractionId,operation:"create",data:createData });
		expect(createdResponse.status).toBe(201);
		const created = await createdResponse.json<any>();
		expect(created).toMatchObject({ status:"discussion",visibility:"public" });
		const replay = await signed({ ...base,interactionId:createInteractionId,operation:"create",data:createData });
		expect(replay.status).toBe(201); expect(await replay.json()).toEqual(created);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decisions WHERE id=?").bind(created.id).first<any>()).count)).toBe(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count)).toBe(1);
		const sourceHistory = await db.prepare("SELECT id FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND operation='proposed'").bind(created.id).first<any>();
		expect((await db.prepare("SELECT decision_id AS decisionId FROM discord_architecture_interaction_receipts WHERE interaction_id=?").bind(createInteractionId).first<any>())?.decisionId).toBe(created.id);
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','forum_thread',?,?,?,?,?,1,unixepoch(),unixepoch())`).bind(created.id,created.id,guildId,forumId,threadId,starterId,sourceHistory.id).run();
		const linked = { ...base,channelId:threadId };
		const alt = await signed({ ...linked,interactionId:"700000000000000998",operation:"alternative",expectedRevision:1,data:{title:"Gateway-native alternative",advantages:["Canonical history"],disadvantages:["Form interaction"],tradeoffs:["Simple first release"]} });
		expect(alt.status).toBe(201); expect(await alt.json()).toMatchObject({ revision:2 });
		const stale = await signed({ ...linked,interactionId:"700000000000000999",operation:"edit",expectedRevision:1,data:{title:"Must not overwrite newer revision"} });
		expect(stale.status).toBe(409);
		const edit = await signed({ ...linked,interactionId:"700000000000001000",operation:"edit",expectedRevision:2,data:{title:"Discord edited proposal"} });
		expect(edit.status).toBe(200); expect(await edit.json()).toMatchObject({ updated:true,revision:3 });
		expect(await db.prepare("SELECT title,revision FROM architecture_decisions WHERE id=?").bind(created.id).first<any>()).toEqual({ title:"Discord edited proposal",revision:3 });
		const receiptCount = Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_architecture_interaction_receipts WHERE collaborator_id=?").bind(member.collaboratorId).first<any>()).count);
		expect(receiptCount).toBe(4);
		await db.prepare("DELETE FROM discord_entity_links WHERE entity_id=?").bind(created.id).run();
		await db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(created.id).run();
		await db.prepare("DELETE FROM architecture_history WHERE entity_id=? AND entity_type='decision'").bind(created.id).run();
		await db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(created.id).run();
		await db.prepare("DELETE FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).run();
		await db.prepare("DELETE FROM discord_architecture_interaction_receipts WHERE collaborator_id=?").bind(member.collaboratorId).run();
	});
});

describe("Discord outbox typed integrity", () => {
	it("rejects missing, mismatched, and cross-entity typed/source references in outbox and links", async () => {
		const ownerId=String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id);
		const taskA=crypto.randomUUID(),taskB=crypto.randomUUID(),activityA=crypto.randomUUID(),activityB=crypto.randomUUID();
		const decisionA=`decision-${crypto.randomUUID()}`,decisionB=`decision-${crypto.randomUUID()}`,historyA=crypto.randomUUID(),historyB=crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES(?, 'typed integrity A', '', '', ?, unixepoch(), unixepoch()),(?, 'typed integrity B', '', '', ?, unixepoch(), unixepoch())").bind(taskA,ownerId,taskB,ownerId),
			db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'task.created','{}',unixepoch()),(?,?,?,'task.created','{}',unixepoch())").bind(activityA,taskA,ownerId,activityB,taskB,ownerId),
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,created_at,updated_at,published_at) VALUES(?, 'typed integrity A','C','A','discussion','public',unixepoch(),unixepoch(),unixepoch()),(?, 'typed integrity B','C','B','discussion','public',unixepoch(),unixepoch(),unixepoch())").bind(decisionA,decisionB),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'proposed','','{}',unixepoch(),'public'),(?,'decision',?,1,'proposed','','{}',unixepoch(),'public')").bind(historyA,decisionA,historyB,decisionB),
		]);
		let serial=0;
		const insertOutbox=(entityType:"task"|"decision",entityId:string,values:{taskId?:string|null;decisionId?:string|null;sourceActivityId?:string|null;sourceHistoryId?:string|null})=>db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,source_history_id,entity_type,entity_id,task_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at)
			VALUES(?,?,?,?,?,?,?,?,1,'pending',0,unixepoch(),unixepoch(),unixepoch())`).bind(`invalid-outbox-${++serial}`,values.sourceActivityId??null,values.sourceHistoryId??null,entityType,entityId,values.taskId??null,values.decisionId??null,entityType==="task"?"tasks":"discussions");
		const insertLink=(entityType:"task"|"decision",entityId:string,values:{taskId?:string|null;decisionId?:string|null;sourceActivityId?:string|null;sourceHistoryId?:string|null})=>db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,decision_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,source_history_id,processed_revision,created_at,updated_at)
			VALUES(?,?,?,?,?,'g',?,?,?, ?,?,1,unixepoch(),unixepoch())`).bind(entityType,entityId,values.taskId??null,values.decisionId??null,entityType==="task"?"tasks":"discussions",`channel-${++serial}`,`thread-${serial}`,`starter-${serial}`,values.sourceActivityId??null,values.sourceHistoryId??null);
		try {
			for(const statement of [
				insertOutbox("task",taskA,{taskId:null,sourceActivityId:activityA}),
				insertOutbox("task",taskA,{taskId:taskB,sourceActivityId:activityA}),
				insertOutbox("task",taskA,{taskId:taskA,sourceActivityId:activityB}),
				insertOutbox("task",taskA,{taskId:taskA,sourceHistoryId:historyA}),
				insertOutbox("decision",decisionA,{decisionId:null,sourceHistoryId:historyA}),
				insertOutbox("decision",decisionA,{decisionId:decisionB,sourceHistoryId:historyA}),
				insertOutbox("decision",decisionA,{decisionId:decisionA,sourceHistoryId:historyB}),
				insertOutbox("decision",decisionA,{decisionId:decisionA,sourceActivityId:activityA}),
				insertLink("task",taskA,{taskId:null,sourceActivityId:activityA}),
				insertLink("task",taskA,{taskId:taskB,sourceActivityId:activityA}),
				insertLink("task",taskA,{taskId:taskA,sourceActivityId:activityB}),
				insertLink("task",taskA,{taskId:taskA,sourceHistoryId:historyA}),
				insertLink("decision",decisionA,{decisionId:null,sourceHistoryId:historyA}),
				insertLink("decision",decisionA,{decisionId:decisionB,sourceHistoryId:historyA}),
				insertLink("decision",decisionA,{decisionId:decisionA,sourceHistoryId:historyB}),
				insertLink("decision",decisionA,{decisionId:decisionA,sourceActivityId:activityA}),
			]) await expect(statement.run()).rejects.toThrow();
		} finally {
			await db.batch([
				db.prepare("DELETE FROM discord_event_outbox WHERE id LIKE 'invalid-outbox-%'"),
				db.prepare("DELETE FROM discord_entity_links WHERE entity_id IN (?,?)").bind(taskA,decisionA),
				db.prepare("DELETE FROM activity WHERE id IN (?,?)").bind(activityA,activityB),
				db.prepare("DELETE FROM architecture_history WHERE id IN (?,?)").bind(historyA,historyB),
				db.prepare("DELETE FROM tasks WHERE id IN (?,?)").bind(taskA,taskB),
				db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?)").bind(decisionA,decisionB),
			]);
		}
	});
});

describe("persistent architecture workspace", () => {
	async function webMember(login: string, team: "Developers" | "Maintainers" = "Developers") {
		const member = await credential(login, "collaborator", `${login}-agent`);
		orgMemberships.set(login, "member"); organizationTeams.set(login, new Set([team]));
		await db.prepare("UPDATE collaborators SET github_login=? WHERE id=?").bind(login, member.collaboratorId).run();
		return { ...member, session: await createWebSession(member.collaboratorId) };
	}
	async function responseJson<T>(response: Response): Promise<T> { return response.json() as Promise<T>; }
	async function signedCommentRequest(path: string, body: unknown, secret: string, nonce = crypto.randomUUID(), requestEnv: any = runtimeEnv) {
		const bodyText = JSON.stringify(body), timestamp = String(Math.floor(Date.now() / 1000));
		const text = `rk-m4-v1\nPOST\n${path}\n${timestamp}\n${nonce}\n${bodyText}`;
		const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
		const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
		return worker.fetch(new Request(`https://rustkore.test${path}`, { method: "POST", headers: { "content-type": "application/json", "x-rk-timestamp": timestamp, "x-rk-nonce": nonce, "x-rk-signature": signature }, body: bodyText }), { ...requestEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: "1578496956666666666", DISCORD_SYNC_HMAC_SECRET: secret } as any);
	}
	async function linkedPublicDiscussion(author: { collaboratorId: string; session: { cookie: string; csrf: string } }, title: string, ids: { guild: string; forum: string; thread: string }) {
		const created = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title, problem: "A synthetic bidirectional comment test", visibility: "public", alternatives: [{ title: "Test option" }] }));
		const detail = await responseJson<any>(await webRequest(`/api/architecture/decisions/${created.id}`, "GET", author.session));
		if (detail.decision.status === "draft") {
			const published = await webRequest(`/api/architecture/decisions/${created.id}`, "PATCH", author.session, { expectedRevision: detail.decision.revision, status: "discussion" });
			expect(published.status).toBe(200);
		}
		const history = await db.prepare("SELECT id FROM architecture_history WHERE entity_type='decision' AND entity_id=? ORDER BY revision DESC LIMIT 1").bind(created.id).first<any>();
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at)
			VALUES('decision',?,?,'discussions','forum_thread',?,?,?,?,?,1,unixepoch(),unixepoch())`).bind(created.id, created.id, ids.guild, ids.forum, ids.thread, ids.thread, history.id).run();
		await db.prepare("INSERT INTO discord_comment_topic_sync(guild_id,forum_channel_id,thread_id,sync_after_message_id,active,created_at) VALUES(?,?,?,'700000000000000000',1,unixepoch())").bind(ids.guild,ids.forum,ids.thread).run();
		return created.id as string;
	}
	const testSnowflake = () => String(800_000_000_000_000_000n + BigInt(Math.floor(Math.random() * 100_000_000_000_000_000)));

	it("imports linked Discord text once, rejects unauthorized sources, and keeps site comments canonical", async () => {
		const login = `m4-comment-${crypto.randomUUID().slice(0, 8)}`, author = await webMember(login), secret = "synthetic-m4-hmac-secret-0123456789abcdef";
		const ids = { guild: testSnowflake(), forum: "1578496956666666666", thread: testSnowflake() }, discordAuthor = testSnowflake();
		const notLinkedDecision = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title: `No topic yet ${crypto.randomUUID()}`, problem: "A public decision with no validated Discord topic", visibility: "public", alternatives: [{ title: "Test option" }] }));
		const noTopicDetail = await responseJson<any>(await webRequest(`/api/architecture/decisions/${notLinkedDecision.id}`, "GET", author.session));
		await webRequest(`/api/architecture/decisions/${notLinkedDecision.id}`, "PATCH", author.session, { expectedRevision: noTopicDetail.decision.revision, status: "discussion" });
		const beforeTopic = await webRequest(`/api/architecture/decisions/${notLinkedDecision.id}/comments`, "POST", author.session, { body: "Stored while the M3 topic is pending" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(beforeTopic.status).toBe(201);
		expect(await db.prepare("SELECT sync_state AS state FROM discord_comment_sync WHERE decision_id=?").bind(notLinkedDecision.id).first<any>()).toMatchObject({ state: "awaiting_topic" });
		const decisionId = await linkedPublicDiscussion(author, `M4 ingress ${crypto.randomUUID()}`, ids);
		await db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,linked_at,updated_at) VALUES(?,'discord',?,'ignored-name','Ignored display name',unixepoch(),unixepoch())").bind(author.collaboratorId, discordAuthor).run();
		const event = { messageId: testSnowflake(), guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread, authorDiscordId: discordAuthor, content: "A plain test comment", createdAt: new Date().toISOString(), kind: "message_create", textOnly: true, bot: false, webhook: false };
		const path = "/api/internal/discord/comments/events";
		const accepted = await signedCommentRequest(path, event, secret); expect(accepted.status).toBe(200); expect(await accepted.json()).toMatchObject({ status: "accepted" });
		await db.prepare("UPDATE discord_comment_topic_sync SET sync_after_message_id=? WHERE thread_id=?").bind(event.messageId,ids.thread).run();
		const preActivationReplay = { ...event, messageId: (BigInt(event.messageId)-1n).toString() };
		expect(await (await signedCommentRequest(path,preActivationReplay,secret)).json()).toMatchObject({ status:"ignored",outcome:"ignored_topic" });
		await db.prepare("UPDATE discord_comment_topic_sync SET sync_after_message_id='700000000000000000' WHERE thread_id=?").bind(ids.thread).run();
		const repeated = await signedCommentRequest(path, event, secret); expect(await repeated.json()).toMatchObject({ status: "duplicate" });
		const replayNonce = crypto.randomUUID();
		expect((await signedCommentRequest(path, event, secret, replayNonce)).status).toBe(200);
		expect((await signedCommentRequest(path, event, secret, replayNonce)).status).toBe(409);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_comments WHERE decision_id=?").bind(decisionId).first<any>()).count)).toBe(1);
		expect(await db.prepare("SELECT kind,resolved_at AS resolvedAt FROM architecture_comments WHERE decision_id=?").bind(decisionId).first<any>()).toMatchObject({ kind: "note", resolvedAt: null });
		const mapping = await db.prepare("SELECT comment_id AS commentId,origin,author_collaborator_id AS authorId,message_id AS messageId,ordinal FROM discord_comment_sync WHERE decision_id=?").bind(decisionId).first<any>();
		expect(mapping).toMatchObject({ origin: "discord", authorId: author.collaboratorId, messageId: event.messageId, ordinal: 1 });
		const lifecyclePath = "/api/internal/discord/comments/lifecycle", editedAt = new Date(Date.now() + 1000).toISOString();
		const discordEdit = { eventId: `message_update:${event.messageId}:80`, kind: "message_update", messageId: event.messageId, guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread, authorDiscordId: discordAuthor, bot: false, webhook: false, gatewaySequence: 80, editedAt, content: "A plain test comment, edited in Discord" };
		expect(await (await signedCommentRequest(lifecyclePath,discordEdit,secret)).json()).toMatchObject({ status: "updated", outcome: "updated" });
		expect(await (await signedCommentRequest(lifecyclePath,discordEdit,secret)).json()).toMatchObject({ status: "duplicate" });
		const siteSavedAtMs = Date.parse(editedAt) + 900, restoreNow = vi.spyOn(Date, "now").mockReturnValue(siteSavedAtMs);
		const sameSecondSiteEdit = await webRequest(`/api/architecture/decisions/${decisionId}/comments/${mapping.commentId}`, "PATCH", author.session, { body: "Workspace save at 900 milliseconds", expectedRevision: 2 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		restoreNow.mockRestore();
		expect(sameSecondSiteEdit.status, await sameSecondSiteEdit.clone().text()).toBe(200);
		const delayedDiscordAt = new Date(siteSavedAtMs - 800).toISOString(), delayedDiscordEdit = { ...discordEdit, eventId: `message_update:${event.messageId}:${Date.parse(delayedDiscordAt)}`, editedAt: delayedDiscordAt, content: "Delayed older Discord edit in same second" };
		expect(await (await signedCommentRequest(lifecyclePath,delayedDiscordEdit,secret)).json()).toMatchObject({ status: "conflict", outcome: "conflict" });
		expect(await db.prepare("SELECT body FROM architecture_comments WHERE id=(SELECT comment_id FROM discord_comment_sync WHERE message_id=?)").bind(event.messageId).first<any>()).toMatchObject({ body: "Workspace save at 900 milliseconds" });
		let injectedSiteEdit = false;
		const racingDb = new Proxy(db, { get(target, property) {
			if (property === "batch") return async (statements: D1PreparedStatement[]) => {
				if (!injectedSiteEdit) {
					injectedSiteEdit = true;
					const canonical = await db.prepare("SELECT comment_id AS id FROM discord_comment_sync WHERE message_id=?").bind(event.messageId).first<any>();
					const siteEdit = await webRequest(`/api/architecture/decisions/${decisionId}/comments/${canonical.id}`, "PATCH", author.session, { body: "Concurrent canonical Workspace edit", expectedRevision: 3 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
					expect(siteEdit.status, await siteEdit.clone().text()).toBe(200);
				}
				return target.batch(statements);
			};
			const value = Reflect.get(target, property);
			return typeof value === "function" ? value.bind(target) : value;
		} });
		const racingEditedAt = new Date(Date.parse(editedAt) + 5000).toISOString();
		const racingEdit = { ...discordEdit, eventId: `message_update:${event.messageId}:${Date.parse(racingEditedAt)}`, editedAt: racingEditedAt, content: "Discord edit raced with Workspace revision" };
		expect(await (await signedCommentRequest(lifecyclePath,racingEdit,secret,crypto.randomUUID(),{...runtimeEnv,rustkore_db:racingDb})).json()).toMatchObject({ status: "conflict", outcome: "conflict" });
		expect(await db.prepare("SELECT body FROM architecture_comments WHERE id=(SELECT comment_id FROM discord_comment_sync WHERE message_id=?)").bind(event.messageId).first<any>()).toMatchObject({ body: "Concurrent canonical Workspace edit" });
		const outOfOrderEdit = { ...discordEdit, eventId: `message_update:${event.messageId}:81`, gatewaySequence: 81, editedAt: new Date(Date.parse(editedAt) - 1000).toISOString(), content: "A stale Discord edit" };
		expect(await (await signedCommentRequest(lifecyclePath,outOfOrderEdit,secret)).json()).toMatchObject({ status: "conflict", outcome: "conflict" });
		expect(await db.prepare("SELECT body FROM architecture_comments WHERE id=?").bind((await db.prepare("SELECT comment_id AS id FROM discord_comment_sync WHERE message_id=?").bind(event.messageId).first<any>()).id).first<any>()).toMatchObject({ body: "Concurrent canonical Workspace edit" });
		const lifecyclePage = await signedCommentRequest(`${lifecyclePath}/links`, { guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread, cursor: null }, secret);
		expect(lifecyclePage.status).toBe(200); expect(await lifecyclePage.json()).toMatchObject({ status: "ok", messages: [{ messageId: event.messageId }], nextCursor: null });
		const discordDelete = { eventId: `message_delete:${event.messageId}:82`, kind: "message_delete", messageId: event.messageId, guildId: ids.guild, forumChannelId: ids.forum, threadId: ids.thread, gatewaySequence: 82 };
		expect(await (await signedCommentRequest(lifecyclePath,discordDelete,secret)).json()).toMatchObject({ status: "deleted", outcome: "deleted" });
		expect(await (await signedCommentRequest(lifecyclePath,discordDelete,secret)).json()).toMatchObject({ status: "duplicate" });
		expect(await db.prepare("SELECT body,archived_at IS NOT NULL AS deleted FROM architecture_comments WHERE id=(SELECT comment_id FROM discord_comment_sync WHERE message_id=?)").bind(event.messageId).first<any>()).toMatchObject({ body: "[deleted]", deleted: 1 });
		const unlinked = { ...event, messageId: testSnowflake(), authorDiscordId: testSnowflake() };
		expect(await (await signedCommentRequest(path, unlinked, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_unlinked" });
		orgMemberships.delete(login);
		const unauthorized = { ...event, messageId: testSnowflake() };
		expect(await (await signedCommentRequest(path, unauthorized, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_unauthorized" });
		orgMemberships.set(login, "member");
		await db.prepare("UPDATE collaborators SET suspended_at=unixepoch() WHERE id=?").bind(author.collaboratorId).run();
		const suspended = { ...event, messageId: testSnowflake() };
		expect(await (await signedCommentRequest(path, suspended, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_inactive" });
		await db.prepare("UPDATE collaborators SET suspended_at=NULL WHERE id=?").bind(author.collaboratorId).run();
		await db.prepare("DELETE FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(author.collaboratorId).run();
		const revoked = { ...event, messageId: testSnowflake() };
		expect(await (await signedCommentRequest(path, revoked, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_unlinked" });
		const wrongTopic = { ...event, messageId: testSnowflake(), threadId: testSnowflake() };
		expect(await (await signedCommentRequest(path, wrongTopic, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_topic" });
		const privateDecision = await responseJson<any>(await webRequest("/api/architecture/decisions", "POST", author.session, { title: `Private isolation ${crypto.randomUUID()}`, problem: "Must never accept a Discord public comment", visibility: "private", alternatives: [{ title: "Test option" }] }));
		const privateHistory = await db.prepare("SELECT id FROM architecture_history WHERE entity_type='decision' AND entity_id=? ORDER BY revision DESC LIMIT 1").bind(privateDecision.id).first<any>(), privateTopic = { guild: testSnowflake(), forum: ids.forum, thread: testSnowflake() };
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at)
			VALUES('decision',?,?,'discussions','forum_thread',?,?,?,?,?,1,unixepoch(),unixepoch())`).bind(privateDecision.id, privateDecision.id, privateTopic.guild, privateTopic.forum, privateTopic.thread, privateTopic.thread, privateHistory.id).run();
		await db.prepare("INSERT INTO discord_comment_topic_sync(guild_id,forum_channel_id,thread_id,sync_after_message_id,active,created_at) VALUES(?,?,?,'700000000000000000',1,unixepoch())").bind(privateTopic.guild,privateTopic.forum,privateTopic.thread).run();
		const privateEvent = { ...event, messageId: testSnowflake(), guildId: privateTopic.guild, threadId: privateTopic.thread };
		expect(await (await signedCommentRequest(path, privateEvent, secret)).json()).toMatchObject({ status: "ignored", outcome: "ignored_private" });
		const extraTopicIds = Array.from({length:501},(_,index)=>(1_500_000_000_000_000_000n+BigInt(index)).toString());
		for(let offset=0;offset<extraTopicIds.length;offset+=50) await db.batch(extraTopicIds.slice(offset,offset+50).map(threadId=>db.prepare("INSERT INTO discord_comment_topic_sync(guild_id,forum_channel_id,thread_id,sync_after_message_id,active,created_at) VALUES(?,?,?,'700000000000000000',0,unixepoch())").bind(ids.guild,ids.forum,threadId)));
		const topicPath = "/api/internal/discord/comments/topics", topicNonce = crypto.randomUUID(), firstTopicPageResponse=await signedCommentRequest(topicPath,{cursor:null},secret,topicNonce), firstTopicPage=await firstTopicPageResponse.json<any>();
		expect(firstTopicPageResponse.status).toBe(200); expect(firstTopicPage.revokedThreadIds).toHaveLength(500); expect(firstTopicPage.nextCursor).toBeTruthy();
		expect((await signedCommentRequest(topicPath, {cursor:null}, secret, topicNonce)).status).toBe(409);
		const finalTopicPage=await (await signedCommentRequest(topicPath,{cursor:firstTopicPage.nextCursor},secret)).json<any>();
		expect(finalTopicPage.nextCursor).toBeNull(); expect(new Set([...firstTopicPage.revokedThreadIds,...finalTopicPage.revokedThreadIds]).size).toBeGreaterThanOrEqual(501);
		for(let offset=0;offset<extraTopicIds.length;offset+=50) await db.prepare(`DELETE FROM discord_comment_topic_sync WHERE thread_id IN (${extraTopicIds.slice(offset,offset+50).map(()=>"?").join(",")})`).bind(...extraTopicIds.slice(offset,offset+50)).run();
		const badSignature = new Request(`https://rustkore.test${path}`, { method: "POST", headers: { "content-type": "application/json", "x-rk-timestamp": String(Math.floor(Date.now() / 1000)), "x-rk-nonce": crypto.randomUUID(), "x-rk-signature": "0".repeat(64) }, body: JSON.stringify(event) });
		expect((await worker.fetch(badSignature, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, DISCORD_SYNC_HMAC_SECRET: secret } as any)).status).toBe(401);
		const form = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A site-origin test comment" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(form.status, await form.clone().text()).toBe(201);
		const siteMapping = await db.prepare("SELECT origin,sync_state,message_id AS messageId,ordinal FROM discord_comment_sync WHERE decision_id=? AND origin='site'").bind(decisionId).first<any>();
		expect(siteMapping).toMatchObject({ origin: "site", sync_state: "pending", messageId: null, ordinal: 2 });
		let posts = 0, sentBody: any = null, siteMessageId = "", remoteComment: any = null, remoteDeleted = false, edits = 0, deletes = 0, deleteRequests = 0, losePatchResponse = true, loseDeleteResponse = true, unknownChannelOnDelete = false;
		const discord_api = { async fetch(request: Request) {
			const url = new URL(request.url);
			if (request.method === "POST" && url.pathname === `/api/v10/channels/${ids.thread}/messages`) {
				posts++; sentBody = await request.json();
				siteMessageId = testSnowflake(); remoteComment = { id: siteMessageId, channel_id: ids.thread, author: { id: "1578814293993066649", bot: true }, embeds: sentBody.embeds };
				return Response.json(remoteComment);
			}
			if (url.pathname === `/api/v10/channels/${ids.thread}/messages/${siteMessageId}` && request.method === "PATCH") { edits++; remoteComment = { ...remoteComment, ...(await request.json()) }; if (losePatchResponse) { losePatchResponse = false; throw new Error("synthetic lost edit response after Discord accepted it"); } return Response.json(remoteComment); }
			if (url.pathname === `/api/v10/channels/${ids.thread}/messages/${siteMessageId}` && request.method === "DELETE") { deleteRequests++; if (unknownChannelOnDelete) { unknownChannelOnDelete = false; return Response.json({ message: "Unknown Channel", code: 10003 }, {status:404}); } if (remoteDeleted) return Response.json({ message: "Unknown Message", code: 10008 }, {status:404}); deletes++; remoteDeleted = true; if (loseDeleteResponse) { loseDeleteResponse = false; throw new Error("synthetic lost delete response after Discord accepted it"); } return new Response(null, { status: 204 }); }
			return Response.json([]);
		} };
		const allowOutbound = async () => undefined;
		const delivered = await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound);
		expect(delivered.reason).toBe("published"); expect(posts).toBe(1);
		expect(sentBody.allowed_mentions.parse).toEqual([]);
		expect(sentBody.embeds[0].author.name).toContain("m4-comment-");
		const publishedMapping = await db.prepare("SELECT sync_state,message_id AS messageId FROM discord_comment_sync WHERE comment_id IN (SELECT comment_id FROM discord_comment_outbox WHERE status='delivered') AND decision_id=?").bind(decisionId).first<any>();
		expect(publishedMapping.sync_state).toBe("synced"); expect(publishedMapping.messageId).toBeTruthy();
		const formData = await form.json<any>();
		const editResponse = await webRequest(`/api/architecture/decisions/${decisionId}/comments/${formData.id}`, "PATCH", author.session, { body: "A site-origin test comment, edited in Workspace", expectedRevision: 1 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(editResponse.status, await editResponse.clone().text()).toBe(200);
		expect(await (await editResponse.json()).syncState).toBe("pending");
		expect((await webRequest(`/api/architecture/decisions/${decisionId}/comments/${formData.id}`, "PATCH", author.session, { body: "Stale revision", expectedRevision: 1 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum })).status).toBe(409);
		const editDelivery = await processDiscordCommentLifecycleOne(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound, 8);
		expect(editDelivery.reason).toBe("uncertain"); expect(edits).toBe(1); expect(remoteComment.embeds[0].description).toBe("A site-origin test comment, edited in Workspace");
		await db.prepare("UPDATE discord_comment_lifecycle_outbox SET next_attempt_at=0 WHERE comment_id=?").bind(formData.id).run();
		const reconciledEdit = await processDiscordCommentLifecycleOne(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound, 8);
		expect(reconciledEdit.reason).toBe("edited"); expect(edits).toBe(2); expect(posts).toBe(1);
		const deleteResponse = await webRequest(`/api/architecture/decisions/${decisionId}/comments/${formData.id}`, "DELETE", author.session, { expectedRevision: 2 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(deleteResponse.status, await deleteResponse.clone().text()).toBe(200);
		const deleteDelivery = await processDiscordCommentLifecycleOne(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound, 8);
		expect(deleteDelivery.reason).toBe("uncertain"); expect(remoteDeleted).toBe(true); expect(deletes).toBe(1);
		await db.prepare("UPDATE discord_comment_lifecycle_outbox SET next_attempt_at=0 WHERE comment_id=?").bind(formData.id).run();
		const reconciledDelete = await processDiscordCommentLifecycleOne(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound, 8);
		expect(reconciledDelete.reason).toBe("already_deleted"); expect(deletes).toBe(1); expect(deleteRequests).toBe(2);
		expect(await db.prepare("SELECT body,archived_at IS NOT NULL AS deleted FROM architecture_comments WHERE id=?").bind(formData.id).first<any>()).toMatchObject({ body: "[deleted]", deleted: 1 });
		const emptyBatch = await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound);
		expect(emptyBatch.reason).toBe("empty"); expect(emptyBatch.itemsChecked).toBe(1);
		const channelErrorComment = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A channel 404 must not complete message deletion" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		const channelErrorData = await channelErrorComment.json<any>();
		expect((await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound)).reason).toBe("published");
		const channelErrorDelete = await webRequest(`/api/architecture/decisions/${decisionId}/comments/${channelErrorData.id}`, "DELETE", author.session, { expectedRevision: 1 }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(channelErrorDelete.status).toBe(200); unknownChannelOnDelete = true;
		expect((await processDiscordCommentLifecycleOne(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound, 8)).reason).toBe("upstream_rejected");
		expect(await db.prepare("SELECT status FROM discord_comment_lifecycle_outbox WHERE comment_id=?").bind(channelErrorData.id).first<any>()).toMatchObject({ status: "blocked" });
		const blockedComment = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A revoked comment must not block later discussion" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(blockedComment.status).toBe(201);
		await db.prepare("UPDATE discord_comment_outbox SET status='blocked',last_error_code='authorization_revoked' WHERE comment_id=(SELECT id FROM architecture_comments WHERE body='A revoked comment must not block later discussion')").run();
		const laterComment = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A later authorized comment can proceed" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(laterComment.status).toBe(201);
		const afterBlocked = await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api } as any, allowOutbound);
		expect(afterBlocked.outcomes).toContain("published");
		const lostResponseComment = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A site comment whose HTTP response is lost" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(lostResponseComment.status).toBe(201);
		await db.prepare("INSERT INTO discord_comment_lifecycle(comment_id,revision,site_edited_at,state,updated_at) SELECT id,1,0,'pending',unixepoch() FROM architecture_comments WHERE body=?").bind("A site comment whose HTTP response is lost").run();
		expect(Number((await db.prepare("SELECT ordinal FROM discord_comment_sync WHERE decision_id=? AND origin='site' ORDER BY ordinal DESC LIMIT 1").bind(decisionId).first<any>()).ordinal)).toBe(6);
		let uncertainPosts = 0, uncertainBody: any = null;
		const uncertainApi = { async fetch(request: Request) {
			const url = new URL(request.url);
			if (request.method === "POST") { uncertainPosts++; uncertainBody = await request.json(); throw new Error("synthetic lost response after remote delivery"); }
			if (url.pathname === `/api/v10/channels/${ids.thread}`) return Response.json({ id: ids.thread, guild_id: ids.guild, parent_id: ids.forum, type: 11 });
			return Response.json([{ id: testSnowflake(), channel_id: ids.thread, author: { id: "1578814293993066649", bot: true }, embeds: uncertainBody.embeds }]);
		} };
		expect((await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api: uncertainApi } as any, allowOutbound)).outcomes).toContain("uncertain");
		await db.prepare("UPDATE discord_comment_outbox SET next_attempt_at=0 WHERE status='uncertain'").run();
		expect((await processDiscordCommentBatch(db, { M4_COMMENT_SYNC_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-token", DISCORD_APPLICATION_ID: "1578814293993066649", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum, discord_api: uncertainApi } as any, allowOutbound)).outcomes).toContain("reconciled");
		expect(uncertainPosts).toBe(1);
		const uncertainCommentId = (await db.prepare("SELECT id FROM architecture_comments WHERE body=?").bind("A site comment whose HTTP response is lost").first<any>()).id;
		expect(await db.prepare("SELECT state FROM discord_comment_lifecycle WHERE comment_id=?").bind(uncertainCommentId).first<any>()).toMatchObject({state:"synced"});
		const paginatedComment = await webRequest(`/api/architecture/decisions/${decisionId}/comments`, "POST", author.session, { body: "A site comment recovered across REST history pages" }, { ...runtimeEnv, M4_COMMENT_SYNC_ENABLED: "true", DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: ids.forum });
		expect(paginatedComment.status).toBe(201);
		let paginatedBody: any = null, paginatedPosts = 0, historyPages = 0;
		const candidateMessageId = "800000000000000001";
		const recentHistory = Array.from({ length: 100 }, (_, index) => ({ id: String(800000000000000200n - BigInt(index)), channel_id: ids.thread, author: { id: "1578814293993066649", bot: true }, embeds: [] }));
		const paginatedApi = { async fetch(request: Request) {
			const url = new URL(request.url);
			if (request.method === "POST") { paginatedPosts++; paginatedBody = await request.json(); throw new Error("synthetic lost response after accepted create"); }
			if (url.pathname === `/api/v10/channels/${ids.thread}`) return Response.json({ id: ids.thread, guild_id: ids.guild, parent_id: ids.forum, type: 11 });
			if (url.pathname.endsWith("/messages")) {
				historyPages++;
				if (!url.searchParams.has("before")) return Response.json(recentHistory);
				return Response.json([{ id: candidateMessageId, channel_id: ids.thread, author: { id: "1578814293993066649", bot: true }, embeds: paginatedBody.embeds }]);
			}
			return Response.json({});
		} };
		const paginat…118432 tokens truncated…='upstream_uncertain' WHERE status IN ('pending','uncertain')").run();
		const taskIds: string[] = [];
		for (let index = 0; index < 4; index++) taskIds.push((await createTask(true, `Batch delivery ${index} ${crypto.randomUUID()}`)).body.id);
		let creates = 0, rateLimitCreates = false;
		const api = baseDiscordApi({ extra: async (request, url) => {
			if (url.pathname !== `/api/v10/channels/${forumId}/threads` || request.method !== "POST") return null;
			if (rateLimitCreates) return response({ message: "rate limited", retry_after: 5, global: false }, 429, { "retry-after": "5" });
			creates++;
			const body = await request.json<any>(), threadId = nextId();
			return response({ id: threadId, guild_id: guildId, parent_id: forumId, type: 11, name: body.name, owner_id: botId, thread_metadata: { archived: false, locked: false }, message: { id: threadId, channel_id: threadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components } });
		} });
		const env = { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: botId, DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, discord_api: api } as any;
		const statuses = async () => (await Promise.all(taskIds.map((id) => db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(id).first<any>()))).map((row) => row.status);

		const capped = await processDiscordEventBatch(db, env, { maxEvents: 1 });
		expect(capped.results.map((result) => result.reason)).toEqual(["published"]);
		const first = await processDiscordEventBatch(db, env);
		// The D1 reservation (30 of 50 queries) admits two ordinary deliveries per Workers Free run.
		expect(first.results.map((result) => result.reason)).toEqual(["published", "published"]);
		expect(creates).toBe(3);
		expect(first.restCalls).toBeLessThanOrEqual(48);
		expect(first.d1Queries).toBeGreaterThan(0);
		expect(first.d1Queries).toBeLessThanOrEqual(50);
		expect((await statuses()).filter((status) => status === "published")).toHaveLength(3);

		const tight = await processDiscordEventBatch(db, env, { restCallBudget: 11 });
		expect(tight.results).toEqual([]);
		expect(tight.restCalls).toBe(0);
		const d1Tight = await processDiscordEventBatch(db, env, { d1QueryBudget: 50, d1QueriesAlreadyUsed: 21 });
		expect(d1Tight.results).toEqual([]);
		expect(d1Tight.d1Queries).toBe(21);

		const second = await processDiscordEventBatch(db, env, { d1QueryBudget: 1000 });
		expect(second.results.map((result) => result.reason)).toEqual(["published", "empty"]);
		expect(await statuses()).toEqual(["published", "published", "published", "published"]);

		for (let index = 0; index < 2; index++) await createTask(true, `Batch rate limit ${index} ${crypto.randomUUID()}`);
		rateLimitCreates = true;
		const limited = await processDiscordEventBatch(db, env);
		expect(limited.results.map((result) => result.reason)).toEqual(["rate_limited"]);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE status='pending'").first<any>()).count)).toBe(2);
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
			await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
				SELECT 'task',entity_id,entity_id,NULL,NULL,'tasks','forum_thread',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1`)
				.bind(guildId,forumId,threadId,threadId,taskId).run();
			await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1 WHERE entity_id=?").bind(taskId).run();
			await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,created_by,'task.submitted',?,unixepoch() FROM tasks WHERE id=?")
				.bind(eventId,JSON.stringify({pullRequestUrl:"https://github.com/RustKore/RustKore/pull/123"}),taskId).run();
			await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,notification_reconcile_required,status,next_attempt_at,created_at,updated_at) SELECT ?,?, 'task',?, ?, 'tasks',2,1,1,0,1,'pending',unixepoch(),unixepoch(),unixepoch()")
				.bind(eventId,eventId,taskId,taskId).run();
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
		await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at) VALUES(?,?, 'task',?, ?, 'tasks',1,1,0,0,'pending',unixepoch(),unixepoch(),unixepoch())")
			.bind(eventId,eventId,taskId,taskId).run();
		let creates=0, notices=0, threadId="", starter:any, currentThread:any;
		const api=baseDiscordApi({
			onCreate:async(request,row)=>{creates++; const body=await request.json<any>(); threadId=nextId(); currentThread=forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name}); starter={id:threadId,channel_id:threadId,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components}; return response({...currentThread,message:starter});},
			extra:async(request,url)=>{if(url.pathname===`/api/v10/channels/${threadId}`)return response(currentThread);if(url.pathname.endsWith("/messages")&&request.method==="POST"&&url.pathname!==`/api/v10/channels/${forumId}/threads`){notices++;const body=await request.json<any>();return response({id:nextId(),channel_id:threadId,author:{id:botId},content:body.content,embeds:body.embeds,components:body.components});}return null;},
			onMessageRead:async()=>response(starter),
		}, {entityId:taskId,sourceActivityId:eventId});
		expect(await run({discord_api:api},taskId)).toMatchObject({reason:"published"});
		expect(creates).toBe(1);expect(notices).toBe(1);
		expect((await db.prepare("SELECT status,notification_completed AS completed FROM discord_event_outbox WHERE source_activity_id=?").bind(eventId).first<any>())).toMatchObject({status:"published",completed:1});
	});

	it("upgrades a stored M3.1 topic and plain-text starter in place", async () => {
		const created=await createTask(true,`Legacy linked topic ${crypto.randomUUID()}`),taskId=created.body.id,initial=await eventFor(taskId),threadId=nextId();
		const legacyMarker=`rk:t:${taskId}:${initial.sourceActivityId}`;
		let thread:any={id:threadId,guild_id:guildId,parent_id:forumId,type:11,name:`Task ${taskId.slice(0,8)} ${legacyMarker}`,owner_id:botId,thread_metadata:{archived:false,locked:false}},
			starter:any={id:threadId,channel_id:threadId,author:{id:botId},content:`A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(taskId)}\n${legacyMarker}`},creates=0;
		await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1,notification_completed=1 WHERE entity_id=?").bind(taskId).run();
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
			SELECT 'task',entity_id,entity_id,NULL,NULL,'tasks','forum_thread',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? AND source_activity_id=?`)
			.bind(guildId,forumId,threadId,threadId,taskId,initial.sourceActivityId).run();
		const updateActivity=await insertActivity((await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(taskId).first<any>()).id,"task.updated",{},taskId);
		await taskEventOutboxStatement(db,taskId,updateActivity).run();
		const api=baseDiscordApi({
			onCreate:async()=>{creates++;return response({});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				return null;
			},onMessageRead:async()=>response(starter),
		},await eventFor(taskId));
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(creates).toBe(0);
		expect(thread.name).toContain("Legacy linked topic");expect(thread.name).not.toContain(legacyMarker);
		expect(starter.content).toBe("-# 🧩 Development task");expect(starter.embeds[0].footer.text).toBe("RustKore · Development Tasks");expect(correlationField(starter.embeds[0].footer.icon_url,"entity")).toBe(taskId);
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE source_activity_id=?").bind(updateActivity).first<any>()).status).toBe("published");
	});

	it("recovers an uncertain M3.1 topic by its legacy marker and upgrades it without creating a duplicate", async () => {
		const created=await createTask(true,`Legacy uncertain topic ${crypto.randomUUID()}`),taskId=created.body.id,event=await eventFor(taskId),threadId=nextId();
		const legacyMarker=`rk:t:${taskId}:${event.sourceActivityId}`;
		let thread:any={id:threadId,guild_id:guildId,parent_id:forumId,type:11,name:`Task ${taskId.slice(0,8)} ${legacyMarker}`,owner_id:botId,thread_metadata:{archived:false,locked:false}},
			starter:any={id:threadId,channel_id:threadId,author:{id:botId},content:`A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(taskId)}\n${legacyMarker}`},creates=0;
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,attempts=1 WHERE id=?").bind(event.id).run();
		const api=baseDiscordApi({
			activeThreads:[thread],
			onCreate:async()=>{creates++;return response({});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				return null;
			},onMessageRead:async()=>response(starter),
		},event);
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(creates).toBe(0);expect(thread.name).toContain("Legacy uncertain topic");expect(starter.content).toBe("-# 🧩 New task");expect(starter.embeds[0].footer.text).toBe("RustKore · Development Tasks");
		expect((await db.prepare("SELECT thread_id AS threadId,source_activity_id AS sourceActivityId FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>())).toEqual({threadId,sourceActivityId:event.sourceActivityId});
	});

	it("reopens an archived uncertain M3.1 topic before upgrading its legacy name and starter", async () => {
		const created=await createTask(true,`Archived legacy topic ${crypto.randomUUID()}`),taskId=created.body.id,event=await eventFor(taskId),threadId=nextId();
		const legacyMarker=`rk:t:${taskId}:${event.sourceActivityId}`;
		let thread:any={id:threadId,guild_id:guildId,parent_id:forumId,type:11,name:`Task ${taskId.slice(0,8)} ${legacyMarker}`,owner_id:botId,thread_metadata:{archived:true,locked:false,archive_timestamp:new Date().toISOString()}},
			starter:any={id:threadId,channel_id:threadId,author:{id:botId},content:`A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(taskId)}\n${legacyMarker}`};
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,attempts=1 WHERE id=?").bind(event.id).run();
		const writes:string[]=[];
		const api=baseDiscordApi({
			archivedPages:[{threads:[thread],has_more:false}],
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){
					const body=await request.json<any>();
					if(thread.thread_metadata.archived&&body.archived!==false)return response({error:"archived thread is read only"},400);
					writes.push(body.archived===false?"reopen":"rename");
					thread={...thread,...body,thread_metadata:{...thread.thread_metadata,archived:body.archived===false?false:thread.thread_metadata.archived}};
					return response(thread);
				}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){
					if(thread.thread_metadata.archived)return response({error:"archived thread is read only"},400);
					writes.push("starter");starter={...starter,...await request.json<any>()};return response(starter);
				}
				return null;
			},onMessageRead:async()=>response(starter),
		},event);
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(writes).toEqual(["reopen","rename","starter"]);
		expect(thread.thread_metadata.archived).toBe(false);
		expect(thread.name).toContain("Archived legacy topic");
		expect(starter.content).toBe("-# 🧩 New task");
		expect((await db.prepare("SELECT thread_id AS threadId FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).threadId).toBe(threadId);
	});

	it("does not recover an uncertain legacy topic whose starter was not authored by the configured bot", async () => {
		const created=await createTask(true,`Foreign legacy starter ${crypto.randomUUID()}`),taskId=created.body.id,event=await eventFor(taskId),threadId=nextId();
		const legacyMarker=`rk:t:${taskId}:${event.sourceActivityId}`,thread={id:threadId,guild_id:guildId,parent_id:forumId,type:11,name:`Task ${taskId.slice(0,8)} ${legacyMarker}`,owner_id:botId,thread_metadata:{archived:false,locked:false}};
		const starter={id:threadId,channel_id:threadId,author:{id:"1599999999999999999"},content:`A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(taskId)}\n${legacyMarker}`};
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,attempts=1 WHERE id=?").bind(event.id).run();
		let creates=0;
		const api=baseDiscordApi({activeThreads:[thread],onCreate:async()=>{creates++;return response({});},onMessageRead:async()=>response(starter)},event);
		expect((await run({discord_api:api},taskId)).reason).toBe("forum_reconciliation_inconclusive");
		expect(creates).toBe(0);
		expect(await db.prepare("SELECT 1 FROM discord_entity_links WHERE entity_id=?").bind(taskId).first()).toBeNull();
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
			if(path===`/api/v10/channels/${forumId}/threads`&&request.method==="POST"){const body=await request.json<any>();threadId=nextId();thread=forumThread(taskId,"create",threadId,{name:body.name});starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});}
			if(path===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
			if(path===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
			if(path===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
			if(path===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
			if(path===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response(notices);
			if(path===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){const body=await request.json<any>(),message={id:nextId(),channel_id:threadId,author:{id:botId},embeds:body.embeds,components:body.components};notices.push(message);return response(message);}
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

	it("lets the first silent task event establish its topic before coalescing later pre-link events", async () => {
		const created=await createTask(true,`Pre-link silent events ${crypto.randomUUID()}`),taskId=created.body.id;
		const owner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(taskId).first<any>();
		const editEvent=await insertActivity(owner.id,"task.updated",{title:"Synthetic edit before first delivery"},taskId);
		await taskEventOutboxStatement(db,taskId,editEvent).run();
		let threadId="",thread:any,starter:any,creates=0;
		const api=baseDiscordApi({
			onCreate:async(request,row)=>{creates++;const body=await request.json<any>();threadId=nextId();thread=forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name});starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				return null;
			},onMessageRead:async()=>response(starter),
		},await eventFor(taskId));
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).count)).toBe(0);
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(creates).toBe(1);
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(creates).toBe(1);
		const rows=await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision").bind(taskId).all<any>();
		expect(rows.results).toEqual([{status:"published"},{status:"published"}]);
		expect(Number((await db.prepare("SELECT processed_revision AS revision FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).revision)).toBe(2);
	});

	it("recovers a notification accepted by Discord before a D1 completion failure without reposting", async () => {
		const created=await createTask(true,`Notification storage failure ${crypto.randomUUID()}`),taskId=created.body.id,topicEvent=await eventFor(created.body.id);
		let threadId="",starter:any,notices:any[]=[];
		const api=baseDiscordApi({
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`)return response(forumThread(taskId,"topic",threadId));
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response(notices);
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){const body=await request.json<any>(),message={id:nextId(),channel_id:threadId,author:{id:botId},embeds:body.embeds,components:body.components};notices.push(message);return response(message);}
				return null;
			},
			onCreate:async(request,row)=>{const body=await request.json<any>();threadId=nextId();starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name}),message:starter});},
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

	it("clears only an unsent or rate-limited notification intent and continues later task events", async () => {
		const created=await createTask(true,`Notification rate limit ${crypto.randomUUID()}`),taskId=created.body.id;
		let threadId="",thread:any,starter:any,noticePosts=0,rateLimitNext=true,readReconcileCalls=0;
		const api=baseDiscordApi({
			onCreate:async(request,row)=>{const body=await request.json<any>();threadId=nextId();thread=forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name});starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET"){readReconcileCalls++;return response([]);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){
					noticePosts++;
					if(rateLimitNext){rateLimitNext=false;return response({message:"synthetic rate limit"},429,{"retry-after":"60"});}
					const body=await request.json<any>();return response({id:nextId(),channel_id:threadId,author:{id:botId},embeds:body.embeds,components:body.components});
				}
				return null;
			},
			onMessageRead:async()=>response(starter),
		},await eventFor(taskId));
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		const owner=await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(taskId).first<any>();
		const firstEvent=await insertActivity(owner.id,"task.submitted",{pullRequestUrl:"https://github.com/RustKore/RustKore/pull/130"},taskId);
		await taskEventOutboxStatement(db,taskId,firstEvent).run();
		const laterEvent=await insertActivity(owner.id,"submission.accepted",{submissionId:"synthetic-later-submission"},taskId);
		await taskEventOutboxStatement(db,taskId,laterEvent).run();

		// Exhaust the local execution budget after the checkpoint but before fetch() starts the POST.
		let fakeNow=performance.now();const spy=vi.spyOn(performance,"now").mockImplementation(()=>fakeNow);
		try {
			const noSendApi=baseDiscordApi({onCall:async(request,url)=>{if(request.method==="PATCH"&&url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`)fakeNow+=9_000;},extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="GET")return response(starter);
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){noticePosts++;return response({});}
				return null;
			},onMessageRead:async()=>response(starter)},await eventFor(taskId));
			expect((await run({discord_api:noSendApi},taskId)).reason).toBe("upstream_uncertain");
		} finally { spy.mockRestore(); }
		let state=await db.prepare("SELECT status,notification_reconcile_required AS reconcile,last_error_code AS code FROM discord_event_outbox WHERE source_activity_id=?").bind(firstEvent).first<any>();
		expect(state).toMatchObject({status:"pending",reconcile:0,code:"upstream_uncertain"});
		expect(noticePosts).toBe(0);

		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE source_activity_id=?").bind(firstEvent).run();
		expect((await run({discord_api:api},taskId)).reason).toBe("rate_limited");
		state=await db.prepare("SELECT status,notification_reconcile_required AS reconcile,last_error_code AS code,next_attempt_at AS nextAttempt FROM discord_event_outbox WHERE source_activity_id=?").bind(firstEvent).first<any>();
		expect(state).toMatchObject({status:"pending",reconcile:0,code:"rate_limited"});
		expect(state.nextAttempt).toBeGreaterThanOrEqual(Math.floor(Date.now()/1000)+59);
		expect(noticePosts).toBe(1);
		expect(Number((await db.prepare("SELECT status FROM discord_event_outbox WHERE source_activity_id=?").bind(laterEvent).first<any>()).status === "pending")).toBe(1);

		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE source_activity_id=?").bind(firstEvent).run();
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect((await run({discord_api:api},taskId)).reason).toBe("published");
		expect(noticePosts).toBe(3); // One rejected request, then one successful notification for each ordered event.
		expect(readReconcileCalls).toBe(0);
		expect((await db.prepare("SELECT status,notification_completed AS completed,notification_reconcile_required AS reconcile FROM discord_event_outbox WHERE source_activity_id=?").bind(firstEvent).first<any>()).status).toBe("published");
		expect((await db.prepare("SELECT status,notification_completed AS completed FROM discord_event_outbox WHERE source_activity_id=?").bind(laterEvent).first<any>())).toMatchObject({status:"published",completed:1});
	});

	it("preserves an earlier uncertain notification intent when reconciliation itself receives HTTP 429", async () => {
		const created=await createTask(true,`Notification reconciliation rate limit ${crypto.randomUUID()}`),taskId=created.body.id,threadId=nextId(),eventId=crypto.randomUUID();
		const topicEvent=await eventFor(taskId),starter=starterMessage(taskId,topicEvent.sourceActivityId,threadId);
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
			SELECT 'task',entity_id,entity_id,NULL,NULL,'tasks','forum_thread',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1`)
			.bind(guildId,forumId,threadId,threadId,taskId).run();
		await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1 WHERE entity_id=?").bind(taskId).run();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,created_by,'task.submitted','{}',unixepoch() FROM tasks WHERE id=?").bind(eventId,taskId).run();
		await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,notification_reconcile_required,status,next_attempt_at,created_at,updated_at) VALUES(?,?, 'task',?, ?, 'tasks',2,1,1,0,1,'pending',unixepoch(),unixepoch(),unixepoch())").bind(eventId,eventId,taskId,taskId).run();
		let postCalls=0,readCalls=0;
		const api=baseDiscordApi({extra:async(request,url)=>{
			if(url.pathname===`/api/v10/channels/${threadId}`)return response(forumThread(taskId,eventId,threadId));
			if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET"){readCalls++;return response({},429,{"retry-after":"45"});}
			if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){postCalls++;return response({});}
			return null;
		},onMessageRead:async()=>response(starter)},await eventFor(taskId));
		expect((await run({discord_api:api},taskId)).reason).toBe("rate_limited");
		const state=await db.prepare("SELECT status,notification_reconcile_required AS reconcile,last_error_code AS code,next_attempt_at AS nextAttempt FROM discord_event_outbox WHERE source_activity_id=?").bind(eventId).first<any>();
		expect(state).toMatchObject({status:"pending",reconcile:1,code:"rate_limited"});
		expect(state.nextAttempt).toBeGreaterThanOrEqual(Math.floor(Date.now()/1000)+44);
		expect(readCalls).toBe(1);expect(postCalls).toBe(0);
	});

	it("does not repost an uncertain notification when a legacy marker conflicts with an invalid new icon", async () => {
		const created=await createTask(true,`Conflicting notification recovery ${crypto.randomUUID()}`),taskId=created.body.id,threadId=nextId(),eventId=crypto.randomUUID();
		const topicEvent=await eventFor(taskId),starter=starterMessage(taskId,topicEvent.sourceActivityId,threadId);
		await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
			SELECT 'task',entity_id,entity_id,NULL,NULL,'tasks','forum_thread',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1`)
			.bind(guildId,forumId,threadId,threadId,taskId).run();
		await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1 WHERE entity_id=?").bind(taskId).run();
		await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) SELECT ?,id,created_by,'task.submitted','{}',unixepoch() FROM tasks WHERE id=?").bind(eventId,taskId).run();
		await db.prepare("INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,notification_reconcile_required,status,next_attempt_at,created_at,updated_at) VALUES(?,?, 'task',?, ?, 'tasks',2,1,1,0,1,'pending',unixepoch(),unixepoch(),unixepoch())").bind(eventId,eventId,taskId,taskId).run();
		const corruptNotification={id:nextId(),channel_id:threadId,author:{id:botId},content:"-# 📥 Ready for review",embeds:[{title:"Task",footer:{text:`RustKore · Development Tasks · rk-event:${taskId}:${eventId}`,icon_url:"https://evil.example/icon.png#rk1.event.task.invalid"}}],components:[]};
		let postCalls=0;
		const api=baseDiscordApi({extra:async(request,url)=>{
			if(url.pathname===`/api/v10/channels/${threadId}`)return response(forumThread(taskId,eventId,threadId));
			if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response([corruptNotification]);
			if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){postCalls++;return response({});}
			return null;
		},onMessageRead:async()=>response(starter)},await eventFor(taskId));
		expect((await run({discord_api:api},taskId)).reason).toBe("notification_reconciliation_inconclusive");
		expect(postCalls).toBe(0);
		expect(await db.prepare("SELECT status,notification_reconcile_required AS reconcile FROM discord_event_outbox WHERE source_activity_id=?").bind(eventId).first<any>()).toMatchObject({status:"blocked",reconcile:1});
	});

	it("reopens only automatically archived unlocked topics and respects moderation locks", async () => {
		for(const locked of [false,true]){
			const created=await createTask(true,`Archived topic ${locked} ${crypto.randomUUID()}`),taskId=created.body.id,initial=await eventFor(created.body.id),threadId=nextId();
			const starter=starterMessage(taskId,initial.sourceActivityId,threadId);
			await db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,processed_revision,created_at,updated_at)
				SELECT 'task',entity_id,entity_id,NULL,NULL,'tasks','forum_thread',?,?,?, ?,source_activity_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox WHERE entity_id=? LIMIT 1`).bind(guildId,forumId,threadId,threadId,taskId).run();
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
			onCreate:async(request,row)=>{dependentCreates++;const body=await request.json<any>();dependentThreadId=nextId();dependentThread=forumThread(row.entityId,row.sourceActivityId,dependentThreadId,{name:body.name});dependentStarter={id:dependentThreadId,channel_id:dependentThreadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...dependentThread,message:dependentStarter});},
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
				starter = { id: threadId, channel_id: threadId, author: { id: botId }, content: body.message.content, embeds: body.message.embeds, components:body.message.components };
				return response({ ...thread, message: starter });
			}
			if (path === `/api/v10/channels/${threadId}` && request.method === "GET") return response(thread);
			if (path === `/api/v10/channels/${threadId}` && request.method === "PATCH") { topicPatches++; thread = { ...thread, ...await request.json<any>() }; return response(thread); }
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "GET") return response(starter);
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "PATCH") { patches++; const body = await request.json<any>(); starter = { ...starter, content:body.content, embeds: body.embeds, components:body.components }; return response(starter); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "POST") { const body = await request.json<any>(), message = { id: nextId(), channel_id: threadId, author: { id: botId }, content:body.content, embeds: body.embeds, components:body.components }; notifications.push(message); if (loseNextNotificationResponse) { loseNextNotificationResponse = false; throw new Error("synthetic response loss after Discord accepted notification"); } return response(message); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "GET") return response(notifications);
			return response({ error: "unexpected simulated Discord request" }, 500);
		} };
		const deliveryEnv = { discord_api: simulatedDiscord };
		expect((await run(deliveryEnv, taskId)).reason).toBe("published"); expect(creates).toBe(1);
		expect(starter.content).toBe("-# 🧩 New task");
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch()-1 WHERE entity_id=? AND status='blocked'").bind(dependentId).run();
		expect((await run({discord_api:dependentApi},dependentId)).reason).toBe("published");expect(dependentCreates).toBe(1);
		expect(dependentStarter.embeds[0].description).toContain("⚪ Blocked");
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
		expect(notifications).toHaveLength(1); expect(notifications[0].content).toBe("-# 📥 Ready for review"); expect(notifications[0].embeds[0].title).toBe("Lifecycle summary after edit"); expect(JSON.stringify(notifications[0])).toContain(agent.pullRequestUrl);
		const reviewer = await credential("Discord delivery reviewer", "reviewer");
		const review = await tool(reviewer.token, "review_task", { submissionId: submitted.output.submissionId, decision: "accepted", comment: "must not be sent to Discord" }, 3, mcpEnv);
		expect(review.output.decision).toBe("accepted");
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(2); expect(notifications[1].content).toBe("-# ✅ Submission approved"); expect(JSON.stringify(notifications)).not.toContain("must not be sent to Discord");
		const adminGithubId = nextGithubId++, adminCollaboratorId = crypto.randomUUID(), adminLogin = `discord-lifecycle-admin-${crypto.randomUUID()}`;
		orgMemberships.set(adminLogin, "admin"); userIdsByLogin.set(adminLogin, adminGithubId);
		await db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(?,?,unixepoch(),?,?)").bind(adminCollaboratorId,"Discord lifecycle integration admin",adminGithubId,adminLogin).run();
		const session = await createWebSession(adminCollaboratorId);
		githubPullOverrides = { merge_commit_sha: "e".repeat(40) };
		const integrationResponse = await webRequest(`/api/admin/submissions/${submitted.output.submissionId}/integrate`, "POST", session, {}, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		expect(integrationResponse.status).toBe(200);
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(3); expect(notifications[2].content).toBe("-# 🎉 Work integrated");
		expect((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).count).toBe(1);
		const dependencyEvent=await db.prepare("SELECT o.source_activity_id AS activityId,o.status,a.action FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? AND json_extract(a.details_json,'$.reason')='dependency_available'").bind(dependentId).first<any>();
		expect(dependencyEvent).toMatchObject({action:"task.dependency_available"});
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch()-1 WHERE source_activity_id=? AND status='blocked'").bind(dependencyEvent.activityId).run();
		const noticesBeforeDependencyRefresh=notifications.length;
		expect((await run({discord_api:dependentApi},dependentId)).reason).toBe("published");
		expect(dependentStarter.embeds[0].description).toContain("🟢 Available");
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
		let creates = 0, acceptedBody:any;
		const lostResponse = baseDiscordApi({ onCreate: async (request) => { creates++; acceptedBody=await request.json<any>(); throw new Error("synthetic connection lost after Discord accepted forum creation"); } }, event);
		await run({ discord_api: lostResponse }, created.body.id);
		expect((await db.prepare("SELECT status,reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>()).reconcileRequired).toBe(1);
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(created.body.id).run();
		const existing = forumThread(created.body.id, event.sourceActivityId, threadId,{name:acceptedBody.name});
		await db.prepare("UPDATE tasks SET title='Edited while Discord create response was lost' WHERE id=?").bind(created.body.id).run();
		expect((await db.prepare("SELECT title FROM tasks WHERE id=?").bind(created.body.id).first<any>()).title).toBe("Edited while Discord create response was lost");
		const editEvent=crypto.randomUUID(),taskAuthor=(await db.prepare("SELECT created_by AS id FROM tasks WHERE id=?").bind(created.body.id).first<any>()).id;await db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?, 'task.updated','{\"fields\":[\"title\"]}',unixepoch())").bind(editEvent,created.body.id,taskAuthor).run();
		await taskEventOutboxStatement(db,created.body.id,editEvent).run();
		let recoveredThread=existing,recoveredStarter:any={id:threadId,channel_id:threadId,author:{id:botId},content:acceptedBody.message.content,embeds:acceptedBody.message.embeds,components:acceptedBody.message.components},topicPatch:any;
		const recoveredApi = baseDiscordApi({ activeThreads: [existing], extra: async(request,url)=>{
			if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(recoveredThread);
			if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){topicPatch=await request.json<any>();recoveredThread={...recoveredThread,...topicPatch};return response(recoveredThread);}
			if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){recoveredStarter={...recoveredStarter,...await request.json<any>()};return response(recoveredStarter);}
			return null;
		}, onMessageRead: async () => response(recoveredStarter) }, event);
		const result = await run({ discord_api: recoveredApi }, created.body.id);
		expect(result).toMatchObject({ reason: "published" }); expect(creates).toBe(1);
		expect(topicPatch.name).toBe("Edited while Discord create response was lost");
		expect((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(created.body.id).first<any>()).count).toBe(1);
		expect((await run({ discord_api: recoveredApi }, created.body.id)).reason).toBe("published");
		expect(recoveredStarter.embeds[0].title).toBe("Edited while Discord create response was lost");
		const correlation=new URL(acceptedBody.message.embeds[0].footer.icon_url);
		expect(correlationField(correlation.toString(),"entity")).toBe(created.body.id);expect(correlationField(correlation.toString(),"revision")).toBe("1");expect(correlationField(correlation.toString(),"source")).toBe(event.sourceActivityId);
		expect((await db.prepare("SELECT thread_id AS threadId FROM discord_entity_links WHERE entity_id=?").bind(created.body.id).first<any>()).threadId).toBe(threadId);
	});

	it("recovers the exact attempted title when a task changes A to B before first delivery and C before retry", async () => {
		const suffix=crypto.randomUUID(),created=await createTask(true,`Title A ${suffix}`),taskId=created.body.id;
		const patchTitle=async(title:string)=>worker.fetch(new Request(`https://rustkore.test/admin/tasks/${taskId}`,{method:"PATCH",headers:{authorization:`Bearer ${created.token}`,"content-type":"application/json"},body:JSON.stringify({title})}),{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"} as any);
		const titleB=`Title B ${suffix}`,titleC=`Title C ${suffix}`;
		expect((await patchTitle(titleB)).status).toBe(200);
		const event=await eventFor(taskId);let attempted:any,creates=0;
		const lostResponse=baseDiscordApi({onCreate:async(request)=>{creates++;attempted=await request.json<any>();throw new Error("synthetic lost response after accepted forum create");}},event);
		await run({discord_api:lostResponse},taskId);
		expect(attempted.name).toBe(titleB);
		expect((await db.prepare("SELECT attempted_topic_name AS attemptedTopicName,reconcile_required AS reconcileRequired FROM discord_event_outbox WHERE id=?").bind(event.id).first<any>())).toEqual({attemptedTopicName:titleB,reconcileRequired:1});
		expect((await patchTitle(titleC)).status).toBe(200);
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE id=?").bind(event.id).run();
		const threadId=nextId(),existing=forumThread(taskId,event.sourceActivityId,threadId,{name:titleB});let thread=existing,starter:any={...starterMessage(taskId,event.sourceActivityId,threadId)};
		const retry=baseDiscordApi({activeThreads:[existing],onMessageRead:async()=>response(starter),extra:async(request,url)=>{
			if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
			if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){thread={...thread,...await request.json<any>()};return response(thread);}
			if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`&&request.method==="PATCH"){starter={...starter,...await request.json<any>()};return response(starter);}
			return null;
		}},event);
		expect(await run({discord_api:retry},taskId)).toMatchObject({reason:"published"});
		expect(creates).toBe(1);expect(thread.name).toBe(titleC);
		expect(await db.prepare("SELECT thread_id AS threadId FROM discord_entity_links WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(taskId).first<any>()).toEqual({threadId});
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(taskId).first<any>()).count)).toBe(1);
		expect((await db.prepare("SELECT attempted_topic_name AS attemptedTopicName,status FROM discord_event_outbox WHERE id=?").bind(event.id).first<any>())).toEqual({attemptedTopicName:null,status:"published"});
	});

	it("rejects malformed or ambiguous URL correlations while reconciling an uncertain topic create", async () => {
		const created=await createTask(true,`Malformed correlation ${crypto.randomUUID()}`),event=await eventFor(created.body.id),threadId=nextId();
		let acceptedBody:any,createAttempts=0;
		const uncertainApi=baseDiscordApi({onCreate:async(request)=>{createAttempts++;acceptedBody=await request.json<any>();throw new Error("synthetic lost response after accepted create");}},event);
		await run({discord_api:uncertainApi},created.body.id);
		await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(created.body.id).run();
		const button=acceptedBody.message.components[0].components[0];
		const malformed={id:threadId,channel_id:threadId,author:{id:botId},content:"-# 🧩 New task",embeds:[{title:acceptedBody.message.embeds[0].title,footer:{text:"RustKore · Development Tasks",icon_url:"https://evil.example/icon.png#rk1.snapshot.task.fake.1.fake.snapshot"}}],components:[{type:1,components:[button]}]};
		const candidate=forumThread(created.body.id,event.sourceActivityId,threadId,{name:acceptedBody.name});
		const reconcileApi=baseDiscordApi({activeThreads:[candidate],onMessageRead:async()=>response(malformed),onCreate:async()=>{createAttempts++;return response({});}},event);
		const result=await run({discord_api:reconcileApi},created.body.id);
		expect(result.reason).toBe("forum_reconciliation_inconclusive");expect(createAttempts).toBe(1);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(created.body.id).first<any>()).toEqual({count:0});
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
		expect(ambiguousResult.reason).toBe("upstream_uncertain"); expect(createAttempts).toBe(0);
		expect(await db.prepare("SELECT status,reconcile_required AS reconcile FROM discord_event_outbox WHERE entity_id=?").bind(ambiguous.body.id).first<any>()).toEqual({status:"uncertain",reconcile:1});

		const incomplete = await createTask(true, `Incomplete scan ${crypto.randomUUID()}`);
		await db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1,next_attempt_at=unixepoch()-1 WHERE entity_id=?").bind(incomplete.body.id).run();
		const pages = [0, 1, 2].map(i => ({ threads: [{ id: String(BigInt(nextId()) + BigInt(i)), thread_metadata: { archive_timestamp: new Date(Date.now() - (i + 1) * 60_000).toISOString() } }], has_more: true }));
		const incompleteApi = baseDiscordApi({ archivedPages: pages }, await eventFor(incomplete.body.id));
		const incompleteResult=await run({ discord_api: incompleteApi }, incomplete.body.id);expect(incompleteResult.reason).toBe("forum_reconciliation_inconclusive");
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
			return response({ ...forumThread(row.entityId, row.sourceActivityId, threadId, { name: createBody.name }), message: { id: threadId, channel_id: threadId, author: { id: botId }, content:createBody.message.content, embeds: createBody.message.embeds, components:createBody.message.components } });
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
		expect(body.destinationConfigured).toEqual({ tasks: true, discussions: false, issues: false, releases: false });
		expect(body.inspectable.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(body.wouldProcess.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(discordRequests).toBe(0);
	});

	it("processes tasks, decisions, issues and releases through the shared, budgeted dispatcher", async () => {
		await db.prepare("UPDATE discord_event_outbox SET status='disabled',last_error_code=NULL WHERE status IN ('pending','uncertain','blocked')").run();
		const task = await createTask(true, `M34 shared scheduler ${crypto.randomUUID()}`);
		const adminCollaboratorId = String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id), authorSession = await createWebSession(adminCollaboratorId);
		const decisionResponse = await webRequest("/api/architecture/decisions", "POST", authorSession, { title: "M3.4 shared scheduler fixture", problem: "Confirm four entity types use the existing event scheduler.", visibility: "public", alternatives: [{ title: "One shared outbox" }] }, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		const decision = await json<any>(decisionResponse); expect(decisionResponse.status).toBe(201);
		const discussionsForum = "1578496955555555558", issuesForum = "1578496955555555556", releaseChannel = "1578496955555555557", issueId = "1472554035:55", releaseId = "1472554035:77";
		const issueEvent = crypto.randomUUID(), closeEvent = crypto.randomUUID(), releaseEvent = crypto.randomUUID(), ts = Math.floor(Date.now() / 1000), publishedAt = new Date(ts * 1000).toISOString();
		const issueSnapshot = { repository: "RustKore/RustKore", repositoryId: "1472554035", remoteId: "900055", issueNumber: 55, title: "Safe @everyone issue", body: "A **public** summary", state: "closed", labels: ["bug"], url: "https://github.com/RustKore/RustKore/issues/55", createdAt: publishedAt, updatedAt: publishedAt, publishedAt: null, prerelease: false, downloads: [] };
		const longReleaseTag=`release-${"x".repeat(205)}`,releaseSnapshot = { repository: "RustKore/RustKore", repositoryId: "1472554035", remoteId: "77", tagName:longReleaseTag,title: "v1.0", body: "Official release notes", state: "published", labels: [], url: `https://github.com/RustKore/RustKore/releases/tag/${longReleaseTag}`, createdAt: publishedAt, updatedAt: publishedAt, publishedAt, prerelease: true, downloads: [{ name: "Source archive", url: `https://github.com/RustKore/RustKore/releases/download/${longReleaseTag}/source.zip` }] };
		await db.batch([
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,observed_at) VALUES('issue',?,'1472554035','RustKore/RustKore','900055',55,?,'issue-hash','closed',?,?,1,2,?)")
				.bind(issueId, JSON.stringify(issueSnapshot), publishedAt, publishedAt, ts),
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,public_json,content_hash,state,published_at,created_at,updated_at,prerelease,active,revision,observed_at) VALUES('release',?,'1472554035','RustKore/RustKore','77',?,'release-hash','published',?,?,?,1,1,1,?)")
				.bind(releaseId, JSON.stringify(releaseSnapshot), publishedAt, publishedAt, publishedAt, ts),
			db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'issue',?,1,'opened',0,?),(?,'issue',?,2,'closed',1,?),(?,'release',?,1,'published',0,?)")
				.bind(issueEvent, issueId, ts, closeEvent, issueId, ts, releaseEvent, releaseId, ts),
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at) VALUES(?,?,'issue',?,'issue',?,'issues',1,0,0,1,'pending',?,?,?),(?,?,'release',?,'release',?,'releases',1,0,0,1,'pending',?,?,?)")
				.bind(issueEvent, issueEvent, issueId, issueId, ts, ts, ts, releaseEvent, releaseEvent, releaseId, releaseId, ts, ts, ts),
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,notification_required,notification_reconcile_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at) VALUES(?,?,'issue',?,'issue',?,'issues',2,1,1,0,0,'uncertain',?,?,?)")
				.bind(closeEvent, closeEvent, issueId, issueId, ts, ts, ts),
			db.prepare("UPDATE discord_event_outbox SET status='uncertain',reconcile_required=1 WHERE id=?").bind(releaseEvent),
		]);
		const timestamp = publishedAt;
		const githubApi = { async fetch(request: Request) {
			const url = new URL(request.url);
			if (url.pathname === "/repos/RustKore/RustKore") return response({ id: 1472554035, full_name: "RustKore/RustKore", private: false });
			if (url.pathname === "/repos/RustKore/RustKore/issues/55") return response({ id: 900055, number: 55, title: issueSnapshot.title, body: issueSnapshot.body, state: issueSnapshot.state, html_url: issueSnapshot.url, repository_url: "https://api.github.com/repos/RustKore/RustKore", created_at: timestamp, updated_at: timestamp, labels: [{ name: "bug" }] });
			if (url.pathname === "/repos/RustKore/RustKore/releases/77") return response({ id: 77, draft: false, prerelease: true, published_at: timestamp });
			return response({}, 404);
		} };
		let forumCreates = 0, releaseCreates = 0, issueThreadId = "", issueStarter: any, issueNotificationReads = 0, releaseReconcileReads = 0; const posted: any[] = [];
		const releaseMessageId = nextId(), decoyReleaseMessageId = nextId();
		const releaseTargetMessage = { id: releaseMessageId, channel_id: releaseChannel, author: { id: botId }, embeds: [{ footer: { text: "rk-release:1472554035:77 · rk-snapshot:release:1472554035:77:1" } }] };
		const decoyReleaseMessage = { id: decoyReleaseMessageId, channel_id: releaseChannel, author: { id: botId }, embeds: [{ footer: { text: "rk-release:1472554035:770 · rk-snapshot:release:1472554035:770:1" } }] };
		const forumIds = new Set([forumId, discussionsForum, issuesForum]);
		const api = { async fetch(request: Request) {
			const url = new URL(request.url), path = url.pathname;
			if (path === "/api/v10/users/@me") return response({ id: botId, bot: true });
			if (path === `/api/v10/guilds/${guildId}`) return response({ id: guildId });
			if (path === `/api/v10/channels/${releaseChannel}`) return response({ id: releaseChannel, guild_id: guildId, type: 5 });
			const forumChannelMatch = path.match(/^\/api\/v10\/channels\/(\d+)$/);
			if (forumChannelMatch && forumIds.has(forumChannelMatch[1])) return response({ id: forumChannelMatch[1], guild_id: guildId, type: 15, flags: 0, available_tags: [] });
			if ([...forumIds].some((id) => path === `/api/v10/channels/${id}/permissions/member/${botId}`) || path === `/api/v10/channels/${releaseChannel}/permissions/member/${botId}`) return response({ permissions });
			const forumWrite = path.match(/^\/api\/v10\/channels\/(\d+)\/threads$/);
			if (forumWrite && forumIds.has(forumWrite[1]) && request.method === "POST") {
				forumCreates++; const body = await request.json<any>(), threadId = nextId(), parentId = forumWrite[1]; posted.push(body);
				if (parentId === issuesForum) { issueThreadId = threadId; issueStarter = { id: threadId, channel_id: threadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components }; }
				return response({ id: threadId, parent_id: parentId, guild_id: guildId, type: 11, owner_id: botId, name: body.name, thread_metadata: { archived: false, locked: false }, message: { id: threadId, channel_id: threadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components } });
			}
			if (path === `/api/v10/channels/${releaseChannel}/messages` && request.method === "GET") {
				releaseReconcileReads++;
				if (url.searchParams.has("before")) return response([releaseTargetMessage]);
				const filler = Array.from({ length: 99 }, () => ({ id: nextId(), channel_id: releaseChannel, author: { id: botId }, embeds: [] }));
				return response([decoyReleaseMessage, ...filler]);
			}
			if (path === `/api/v10/channels/${releaseChannel}/messages` && request.method === "POST") {
				releaseCreates++; const body = await request.json<any>(); posted.push(body); return response({ id: nextId(), channel_id: releaseChannel, author: { id: botId }, content:body.content, embeds: body.embeds, components:body.components });
			}
			if (issueThreadId && path === `/api/v10/channels/${issueThreadId}`) return response({ id: issueThreadId, guild_id: guildId, parent_id: issuesForum, type: 11, owner_id: botId, name: `Synthetic issue [rk-issue:${issueId}]`, thread_metadata: { archived: false, locked: false } });
			if (issueThreadId && path === `/api/v10/channels/${issueThreadId}/messages/${issueThreadId}`) {
				if (request.method === "PATCH") issueStarter = { ...issueStarter, ...await request.json<any>() };
				return response(issueStarter);
			}
			if (issueThreadId && path === `/api/v10/channels/${issueThreadId}/messages` && request.method === "GET") {
				issueNotificationReads++;
				return response([{ id: nextId(), channel_id: issueThreadId, author: { id: botId }, embeds: [{ footer: { text: `rk-event:issue:${issueId}:${closeEvent}` } }] }]);
			}
			return response({}, 404);
		} };
		const envOverride = { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: botId, DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: discussionsForum, DISCORD_ISSUES_FORUM_CHANNEL_ID: issuesForum, DISCORD_RELEASES_CHANNEL_ID: releaseChannel, GITHUB_API_TOKEN: "synthetic-read-token", github_api: githubApi, discord_api: api } as any;
		const outboxInspection = await webRequest("/api/admin/discord/outbox", "GET", authorSession, undefined, envOverride);
		const outboxInspectionBody = await outboxInspection.json<any>();
		expect(outboxInspection.status).toBe(200);
		expect(outboxInspectionBody.destinationConfigured).toEqual({ tasks: true, discussions: true, issues: true, releases: true });
		expect(outboxInspectionBody.wouldProcess.some((event: any) => event.destinationKey === "issues" && event.entityId === issueId)).toBe(true);
		expect(outboxInspectionBody.wouldProcess.some((event: any) => event.destinationKey === "releases" && event.entityId === releaseId)).toBe(true);
		const deliveries: any[] = [];
		const delivery = await processDiscordEventBatch(db, envOverride, { maxEvents: 8, restCallBudget: 48, d1QueryBudget: 100, wallBudgetMs: 55_000 });
		deliveries.push(...delivery.results.filter((result) => result.reason !== "empty"));
		expect(deliveries).toHaveLength(5);
		expect(delivery.restCalls).toBeGreaterThan(11);
		expect(deliveries.every((result) => result.reason === "published")).toBe(true);
		expect(forumCreates).toBe(3); expect(releaseCreates).toBe(0); expect(releaseReconcileReads).toBe(2); expect(issueNotificationReads).toBe(1);
		expect(posted.some((payload) => JSON.stringify(payload).includes("@everyone"))).toBe(false);
		const buttonLabels = posted.flatMap((payload) => (payload.message?.components ?? payload.components ?? []).flatMap((row: any) => row.components ?? []).filter((button: any) => button.style === 5).map((button: any) => button.label));
		expect(buttonLabels.length).toBeGreaterThanOrEqual(3);
		expect(buttonLabels.every((label: string) => !label.includes("↗"))).toBe(true);
		expect(posted.find((payload) => payload.message?.content === "-# 🐛 GitHub issue")?.message.embeds[0].description).toContain("⚪ Closed");
		const issueEmbed=posted.find((payload)=>payload.message?.content==="-# 🐛 GitHub issue")?.message.embeds[0];expect(correlationField(issueEmbed.footer.icon_url,"entity")).toBe(issueId);
		expect(posted.every((payload) => payload.allowed_mentions?.parse?.length === 0 || payload.message?.allowed_mentions?.parse?.length === 0)).toBe(true);
		expect(await db.prepare("SELECT target_kind AS kind,thread_id AS threadId,starter_message_id AS starterId,message_id AS messageId FROM discord_entity_links WHERE entity_id=?").bind(issueId).first<any>()).toMatchObject({ kind: "forum_thread", messageId: null });
		expect(await db.prepare("SELECT target_kind AS kind,thread_id AS threadId,starter_message_id AS starterId,message_id AS messageId FROM discord_entity_links WHERE entity_id=?").bind(releaseId).first<any>()).toMatchObject({ kind: "channel_message", threadId: null, starterId: null, messageId: releaseMessageId });
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id IN (?,?,?,?)").bind(issueId, releaseId, task.body.id, decision.id).first<any>()).count)).toBe(4);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id IN (?,?,?,?) AND status='published'").bind(issueId, releaseId, task.body.id, decision.id).first<any>()).count)).toBe(5);
		expect((await db.prepare("SELECT status,notification_completed AS completed FROM discord_event_outbox WHERE id=?").bind(closeEvent).first<any>())).toMatchObject({ status: "published", completed: 1 });
		await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_id IN (?,?)").bind(issueId, releaseId), db.prepare("DELETE FROM discord_event_outbox WHERE entity_id IN (?,?)").bind(issueId, releaseId), db.prepare("DELETE FROM discord_github_events WHERE id IN (?,?,?)").bind(issueEvent, closeEvent, releaseEvent), db.prepare("DELETE FROM discord_github_entities WHERE entity_id IN (?,?)").bind(issueId, releaseId)]);
	});
});
