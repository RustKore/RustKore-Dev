import { taskClaimEligibleSql } from "../src/task-state";
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildEntityNavigationUrl, enqueueExpiredTaskEvents, processDiscordEventBatch, processOneDiscordEvent, enqueueInitialTaskBackfill, enqueuePublicArchitectureQuestionEvents, taskEventOutboxStatement, taskEventsForReleasedLeaseStatement, PUBLIC_DECISION_HISTORY_OPERATIONS } from "../src/discord-events";
import { ARCHITECTURE_PORTUGUESE_BUTTON_ID } from "../integrations/discord/architecture-components.js";
import { discoverPublicGitHubEvents } from "../src/github-events";
import { enqueueArchitectureTagRefreshes } from "../src/discord-tag-reconciliation";
import { buildPrivacyInventory, inspectPrivacyQueryPlans, validatePrivacyCoverage } from "../src/privacy";
import { applyPrivacyTreatment, buildPrivacyTreatmentPlan, validatePrivacyTreatmentCoverage, verifyPrivacyTreatment } from "../src/privacy-treatment";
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
import identityAssociationMigration from "../migrations/0049_decision_identity_associations.sql?raw";
import discordTopicArchiveStateMigration from "../migrations/0050_discord_topic_archive_state.sql?raw";
import discordPullRequestsMigration from "../migrations/0051_discord_pull_requests.sql?raw";
import discordInitialBackfillMigration from "../migrations/0052_discord_initial_backfill.sql?raw";
import discordGitHubReconciliationMigration from "../migrations/0053_discord_github_reconciliation_scan.sql?raw";
import discordDecisionLifecycleMigration from "../migrations/0054_discord_decision_topic_lifecycle.sql?raw";
import discordArchitecturePublicationReviewMigration from "../migrations/0055_discord_architecture_publication_review.sql?raw";
import architecturePublicationAuthorizationReferenceMigration from "../migrations/0056_architecture_publication_authorization_reference.sql?raw";
import architectureEditorialReviewBatchesMigration from "../migrations/0057_architecture_editorial_review_batches.sql?raw";
import architectureEditorialProvenanceMigration from "../migrations/0058_architecture_editorial_provenance.sql?raw";
import architectureEditorialAutomatedValidationMigration from "../migrations/0059_editorial_automated_validation.sql?raw";
import architectureEditorialSemanticApprovalMigration from "../migrations/0060_editorial_semantic_assessment_and_delegated_approval.sql?raw";
import discordArchitecturePortuguesePublicationMigration from "../migrations/0061_discord_architecture_portuguese_publications.sql?raw";
import lote01PortuguesePublicationMigration from "../migrations/0062_lote01_portuguese_publications.sql?raw";
import discordDecisionApprovalMessagesMigration from "../migrations/0064_discord_decision_approval_messages.sql?raw";
import discordDecisionArchiveVerificationMigration from "../migrations/0065_discord_decision_archive_verification.sql?raw";
import architectureDiscordClassificationMigration from "../migrations/0063_architecture_discord_classification.sql?raw";
import desktopC4Migration from "../migrations/0048_candidate_desktop_c4.sql?raw";
import candidateC4Migration from "../migrations/0047_candidate_c4_baseline.sql?raw";
import releaseRequirementsMigration from "../migrations/0046_task_release_requirements.sql?raw";
import taskCancellationMigration from "../migrations/0066_task_cancellation.sql?raw";
import architectureQuestionIndexMigration from "../migrations/0040_architecture_question_index.sql?raw";
import { hasPublicTranslation, translatePublicContent } from "../public/content-i18n.js";
import { architecturePublicationDigest, sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import { architectureEditorialReviewApi, canResumeEditorialPackageImport, EDITORIAL_SEMANTIC_POLICY_VERSION, normalizeEditorialProposal, sourceAlternativesMatch } from "../src/architecture-editorial-review.js";
import { validateSourceExactEditorialProposal } from "../src/architecture-editorial-auto-review.js";
import { correlationIconUrl } from "../integrations/discord/correlation.js";
import roadmapCatalogFixture from "./fixtures/feature-roadmap-import.json";
import roadmapMigrationReference from "./fixtures/feature-roadmap-migration-reference.json";
import { createGitHubApiFixture } from "./fixtures/github-api";

const db = (env as any).rustkore_db as D1Database;
async function reviewedTestApprovals(ids: string[]) {
	const decisions: Record<string, any> = {};
	for (const id of ids) {
		const decision = await db.prepare("SELECT id,title,problem,decision_class AS decisionClass,conclusion FROM architecture_decisions WHERE id=?").bind(id).first<any>();
		if (!decision) continue;
		const alternatives = await db.prepare("SELECT id,title FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id").bind(id).all<any>();
		const source = {
			id: decision.id,
			title: translatePublicContent("decision", id, "title", decision.title, "en"),
			problem: translatePublicContent("decision", id, "question", decision.problem, "en"),
			decisionClass: decision.decisionClass,
			conclusion: decision.conclusion ? translatePublicContent("decision", id, "conclusion", decision.conclusion, "en") : null,
			alternatives: alternatives.results.map((alternative: any) => ({ id: alternative.id, title: translatePublicContent("alternative", alternative.id, "name", alternative.title, "en") })),
		};
		decisions[id] = { source_sha256: await architecturePublicationDigest(source), reviewed_by: "test-fixture", reviewed_at: "2026-12-17" };
	}
	return { version: 1, decisions };
}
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
const githubAncestors = new Map<string, Set<string>>();
let githubCompareFailure: number | null = null;
let githubHeadSequence: string[] = [];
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
const runtimeEnv = { ...(env as any), ARCHITECTURE_DELIBERATION_ENABLED: "true", API_RATE_LIMITER: undefined, GITHUB_REPOSITORY: "RustKore/RustKore", GITHUB_REPOSITORY_ID: "1472554035", GITHUB_API_TOKEN: "read-only-test-token", github_api: { async fetch(request: Request) {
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
 if (url.pathname.includes("/compare/")) {
  if (githubCompareFailure) return new Response("{}", { status: githubCompareFailure });
  const [base, head] = value.split("...");
  const ahead = githubAncestors.get(head)?.has(base) ?? false;
  return new Response(JSON.stringify({ status: base === head ? "identical" : ahead ? "ahead" : "diverged", merge_base_commit: { sha: ahead || base === head ? base : "0".repeat(40) } }), { status: 200 });
 }
 if (url.pathname.includes("/pulls/")) return new Response(JSON.stringify({ user: { id: pullAuthors.get(Number(value)) ?? Number(value) }, base: { ref: "main", repo: { id: 1472554035, full_name: "RustKore/RustKore" } }, head: { sha: githubHeadSequence.shift() ?? githubHeadSha ?? pullHeads.get(Number(value)) ?? "" }, merged: true, merge_commit_sha: "f".repeat(40), ...githubPullOverrides }), { status: 200 });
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
async function tool(token: string, name: string, args: any = {}, requestId = 1, requestEnv: any = runtimeEnv, requestIp?: string) {
 // Existing test reviewers examine the original commit unless a test supplies a specific reviewed SHA.
 if (name === "review_task" && args.decision === "accepted" && !("reviewedCommitSha" in args)) {
  const submission = await db.prepare("SELECT commit_sha FROM submissions WHERE id=?").bind(args.submissionId).first<any>();
  args = { ...args, reviewedCommitSha: submission?.commit_sha ?? "0".repeat(40) };
 }
 return rpc(token, "tools/call", { name, arguments: args }, requestId, requestEnv, requestIp);
}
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
function approvedQuestionPayload(fields:any) { return { ...fields, primaryTheme:fields.primaryTheme??"product_ux", secondaryTheme:fields.secondaryTheme??null, publicationCopy:{ title:fields.title, question:fields.description, discussion:"Discuss evidence and trade-offs relevant to this official question.", conclusion:fields.conclusion??"", alternatives:[] }, publicationTranslation:{ title:fields.title, question:fields.description, discussion:"Discuta as evidências e os trade-offs relevantes para esta questão oficial.", conclusion:fields.conclusion??"", alternatives:[] }, authorizationReference:"Approved synthetic test fixture" }; }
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
	const questionOpenId="migration-question-open",questionClosedId="migration-question-closed",questionPrivateId="migration-question-private",questionUnlinkedId="migration-question-unlinked";
	const questionIds=[questionOpenId,questionClosedId,questionPrivateId,questionUnlinkedId],questionHistories=questionIds.map(id=>`history-${id}`);
	await db.batch([
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,published_at) VALUES(?,?,'Migration summary','discussion','public',20,20,20)").bind(questionOpenId,"Migration open question"),
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,published_at) VALUES(?,?,'Migration summary','deferred','public',20,20,20)").bind(questionClosedId,"Migration closed question"),
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at) VALUES(?,?,'Private migration summary','draft','private',20,20)").bind(questionPrivateId,"Migration private draft"),
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,published_at) VALUES(?,?,'Unlinked migration summary','discussion','public',20,20,20)").bind(questionUnlinkedId,"Migration unlinked question"),
		...questionIds.map((id,index)=>db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'published','{}',20,?)").bind(questionHistories[index],id,id===questionPrivateId?"private":"public")),
		...[[questionOpenId,"1578496950393639105","1578604747609481287","1578604747609481288"],[questionClosedId,"1578496950393639105","1578604747609481287","1578604747609481289"],[questionPrivateId,"1578496950393639105","1578604747609481287","1578604747609490001"]].map(([id,guild,channel,thread]:string[])=>db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','forum_thread',?,?,?,?,?,1,20,20)").bind(id,id,guild,channel,thread,thread,`history-${id}`)),
	]);
	await applyD1Migrations(db,[{name:"0040_architecture_question_index.sql",queries:migrationQueries(architectureQuestionIndexMigration)}]);
	await applyD1Migrations(db,[{name:"0046_task_release_requirements.sql",queries:migrationQueries(releaseRequirementsMigration)}]);
	await applyD1Migrations(db,[{name:"0047_candidate_c4_baseline.sql",queries:migrationQueries(candidateC4Migration)}]);
	await applyD1Migrations(db,[{name:"0048_candidate_desktop_c4.sql",queries:migrationQueries(desktopC4Migration)}]);
	await applyD1Migrations(db,[{name:"0049_decision_identity_associations.sql",queries:migrationQueries(identityAssociationMigration)}]);
	await applyD1Migrations(db,[{name:"0050_discord_topic_archive_state.sql",queries:migrationQueries(discordTopicArchiveStateMigration)}]);
	await applyD1Migrations(db,[{name:"0051_discord_pull_requests.sql",queries:migrationQueries(discordPullRequestsMigration)}]);
	await applyD1Migrations(db,[{name:"0052_discord_initial_backfill.sql",queries:migrationQueries(discordInitialBackfillMigration)}]);
	await applyD1Migrations(db,[{name:"0053_discord_github_reconciliation_scan.sql",queries:migrationQueries(discordGitHubReconciliationMigration)}]);
	await applyD1Migrations(db,[{name:"0054_discord_decision_topic_lifecycle.sql",queries:migrationQueries(discordDecisionLifecycleMigration)}]);
	await applyD1Migrations(db,[{name:"0055_discord_architecture_publication_review.sql",queries:migrationQueries(discordArchitecturePublicationReviewMigration)}]);
	await applyD1Migrations(db,[{name:"0056_architecture_publication_authorization_reference.sql",queries:migrationQueries(architecturePublicationAuthorizationReferenceMigration)}]);
	await applyD1Migrations(db,[{name:"0057_architecture_editorial_review_batches.sql",queries:migrationQueries(architectureEditorialReviewBatchesMigration)}]);
	const legacyProvenanceActor = crypto.randomUUID(), legacyProvenanceDecision = crypto.randomUUID(), legacyProvenanceBatch = crypto.randomUUID(), legacyProvenanceHistory = crypto.randomUUID(), legacyProvenanceOperation = crypto.randomUUID(), legacyProvenanceTimestamp = Math.floor(Date.now() / 1000);
	await db.batch([
		db.prepare("INSERT INTO collaborators(id,name,created_at) VALUES(?,?,?)").bind(legacyProvenanceActor, "Legacy provenance fixture", legacyProvenanceTimestamp),
		db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,question_state) VALUES(?,? ,?,'discussion','public',?,?,'open')").bind(legacyProvenanceDecision, "Legacy provenance fixture", "Historical audit must be preserved.", legacyProvenanceTimestamp, legacyProvenanceTimestamp),
		db.prepare("INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'Legacy origin unknown',?,?,?)").bind(legacyProvenanceBatch, `legacy-${legacyProvenanceBatch}`, "a".repeat(64), legacyProvenanceActor, legacyProvenanceTimestamp, "Migration compatibility fixture"),
		db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'Legacy origin unknown',?,'pending',?)").bind(legacyProvenanceBatch, legacyProvenanceDecision, "b".repeat(64), "{}", "c".repeat(64), legacyProvenanceTimestamp, legacyProvenanceTimestamp),
		db.prepare("INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_label,created_at) VALUES(?,?,?,'edited',1,?,?,'historical operator label',?)").bind(legacyProvenanceHistory, legacyProvenanceBatch, legacyProvenanceDecision, "b".repeat(64), "c".repeat(64), legacyProvenanceTimestamp),
		db.prepare("INSERT INTO architecture_editorial_review_operations(id,action,reviewer_id,authorization_reference,payload_sha256,created_at) VALUES(?,'approve',?,?,?,?)").bind(legacyProvenanceOperation, legacyProvenanceActor, "Historical authorization", "d".repeat(64), legacyProvenanceTimestamp),
	]);
	await applyD1Migrations(db,[{name:"0058_architecture_editorial_provenance.sql",queries:migrationQueries(architectureEditorialProvenanceMigration)}]);
	await db.prepare("INSERT INTO discord_architecture_publication_copies(decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,created_at,updated_at) VALUES(?,1,?, '{}',?,'approved',?,?,?, ?,?)").bind(legacyProvenanceDecision,"e".repeat(64),"f".repeat(64),legacyProvenanceActor,legacyProvenanceActor,legacyProvenanceTimestamp,legacyProvenanceTimestamp,legacyProvenanceTimestamp).run();
	await applyD1Migrations(db,[{name:"0059_editorial_automated_validation.sql",queries:migrationQueries(architectureEditorialAutomatedValidationMigration)}]);
	await applyD1Migrations(db,[{name:"0060_editorial_semantic_assessment_and_delegated_approval.sql",queries:migrationQueries(architectureEditorialSemanticApprovalMigration)}]);
	await applyD1Migrations(db,[{name:"0061_discord_architecture_portuguese_publications.sql",queries:migrationQueries(discordArchitecturePortuguesePublicationMigration)}]);
	await applyD1Migrations(db,[{name:"0062_lote01_portuguese_publications.sql",queries:migrationQueries(lote01PortuguesePublicationMigration)}]);
	await applyD1Migrations(db,[{name:"0063_architecture_discord_classification.sql",queries:migrationQueries(architectureDiscordClassificationMigration)}]);
	await applyD1Migrations(db,[{name:"0064_discord_decision_approval_messages.sql",queries:migrationQueries(discordDecisionApprovalMessagesMigration)}]);
	await applyD1Migrations(db,[{name:"0065_discord_decision_archive_verification.sql",queries:migrationQueries(discordDecisionArchiveVerificationMigration)}]);
	await applyD1Migrations(db,[{name:"0066_task_cancellation.sql",queries:migrationQueries(taskCancellationMigration)}]);
	expect(await db.prepare("SELECT review_method AS reviewMethod FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(legacyProvenanceBatch,legacyProvenanceDecision).first<any>()).toEqual({reviewMethod:"legacy_unknown"});
	expect(await db.prepare("SELECT approval_mode AS approvalMode FROM architecture_editorial_review_operations WHERE id=?").bind(legacyProvenanceOperation).first<any>()).toEqual({approvalMode:"legacy_unknown"});
	expect(await db.prepare("SELECT approval_state AS state,reviewed_by AS reviewer FROM discord_architecture_publication_copies WHERE decision_id=?").bind(legacyProvenanceDecision).first<any>()).toEqual({state:"approved",reviewer:legacyProvenanceActor});
	expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_editorial_proposal_provenance WHERE history_id=?").bind(legacyProvenanceHistory).first<any>()).count)).toBe(0);
	expect(await db.prepare("SELECT actor_id AS actorId,actor_role AS actorRole,actor_origin AS actorOrigin FROM architecture_editorial_review_operations WHERE id=?").bind(legacyProvenanceOperation).first<any>()).toEqual({ actorId: null, actorRole: "legacy_unknown", actorOrigin: "legacy_unknown" });
	await db.batch([
		db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(legacyProvenanceDecision),
		db.prepare("DELETE FROM architecture_editorial_proposal_history WHERE id=?").bind(legacyProvenanceHistory),
		db.prepare("DELETE FROM architecture_editorial_review_operations WHERE id=?").bind(legacyProvenanceOperation),
		db.prepare("DELETE FROM architecture_editorial_review_proposals WHERE batch_id=?").bind(legacyProvenanceBatch),
		db.prepare("DELETE FROM architecture_editorial_review_batches WHERE id=?").bind(legacyProvenanceBatch),
		db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(legacyProvenanceDecision),
		db.prepare("DELETE FROM collaborators WHERE id=?").bind(legacyProvenanceActor),
	]);
	const migratedQuestions=await db.prepare("SELECT id,question_state AS state,discord_topic_url AS topic FROM architecture_decisions WHERE id IN (?,?,?,?) ORDER BY id").bind(...questionIds).all<any>();
	expect(migratedQuestions.results).toEqual([{id:questionClosedId,state:"closed",topic:"https://discord.com/channels/1578496950393639105/1578604747609481289"},{id:questionOpenId,state:"open",topic:"https://discord.com/channels/1578496950393639105/1578604747609481288"},{id:questionPrivateId,state:null,topic:null},{id:questionUnlinkedId,state:null,topic:null}]);
	await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_id IN (?,?,?,?)").bind(...questionIds),db.prepare("DELETE FROM architecture_history WHERE entity_id IN (?,?,?,?)").bind(...questionIds),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?,?,?)").bind(...questionIds)]);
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

const decisionForumTagFixtures = ["AI & Runtime","Navigation","Configuration","Network & Protocol","Gameplay","Data & Resources","Security & Safety","Quality & Testing","Platform & Delivery","Product & UX","Pending","Investigating","Blocking","Resolved","Cancelled"].map((name,index)=>({id:String(1578604700000000000n+BigInt(index+1)),name,moderated:false}));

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
			db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources"),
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
			if (url.pathname.endsWith("/pulls")) {
				const sha="c".repeat(40);
				return apiResponse([
					{ id: 990901, number: 901, title: "Open PR", body: "open", state: "open", draft: true, merged_at: null, head: { sha }, html_url: "https://github.com/RustKore/RustKore/pull/901", created_at: old, updated_at: old, labels: [], requested_reviewers: [] },
					{ id: 990902, number: 902, title: "Closed PR", body: "closed", state: "closed", draft: false, merged_at: null, head: { sha: "d".repeat(40) }, html_url: "https://github.com/RustKore/RustKore/pull/902", created_at: old, updated_at: old, labels: [], requested_reviewers: [] },
				]);
			}
			if (url.pathname.endsWith("/pulls/901/reviews") || url.pathname.endsWith("/pulls/902/reviews")) return apiResponse([]);
			if (url.pathname.includes("/check-runs")) return apiResponse({total_count:0,check_runs:[]});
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
		repositoryIdentity=7;const errorBudget={restCalls:0,d1Queries:45},boundedFailure=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",DISCORD_INITIAL_BACKFILL_ENABLED:"true",github_api:api},errorBudget,{...options(),d1QueryBudget:50});
		expect(boundedFailure.reason).toBe("identity_mismatch");expect(errorBudget.d1Queries).toBe(49);repositoryIdentity=1472554035;await db.prepare("UPDATE discord_github_poll_sources SET next_attempt_at=0,last_error_code=NULL").run();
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
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request','release')"), db.prepare("DELETE FROM discord_github_events"), db.prepare("DELETE FROM discord_github_entities"), db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		issueMode="old";usage.restCalls=0;usage.d1Queries=0;
		const backfill=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",DISCORD_INITIAL_BACKFILL_ENABLED:"true",github_api:api},{restCalls:0,d1Queries:0},options());
		expect(backfill.reason).toBe("polled");
		const initialRecords=await db.prepare("SELECT entity_type AS type,destination_key AS destination FROM discord_event_outbox ORDER BY entity_type,entity_id").all<any>();
		expect(initialRecords.results.map((row)=>[row.type,row.destination])).toEqual([["issue","issues"],["pull_request","pull_requests"]]);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_github_entities WHERE entity_type='issue' AND state='closed'").first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_github_entities WHERE entity_type='pull_request' AND state='closed'").first<any>()).count)).toBe(0);
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("UPDATE discord_github_entities SET last_operation='baseline' WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_github_reconciliation_scans")]);
		let existingSourceBackfill:any;for(let attempt=0;attempt<8;attempt++)existingSourceBackfill=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",DISCORD_INITIAL_BACKFILL_ENABLED:"true",github_api:api},{restCalls:0,d1Queries:0},options());
		expect(existingSourceBackfill.reason).toBe("polled");
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request')").first<any>()).count)).toBeGreaterThan(0);
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request','release')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("DELETE FROM discord_github_entities"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
	});

	it("polls public pull requests into the shared outbox with bounded review and CI summaries", async () => {
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request','release')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("DELETE FROM discord_github_entities"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		const ts=Math.floor(Date.now()/1000),createdAt=new Date((ts-30)*1000).toISOString(),updatedAt=new Date((ts-10)*1000).toISOString(),headSha="b".repeat(40);
		const sources=[["1472554035:issue","1472554035","RustKore/RustKore","issue"],["1472554035:pull_request","1472554035","RustKore/RustKore","pull_request"],["1472554035:release","1472554035","RustKore/RustKore","release"]] as const;
		await db.batch(sources.map(([key,repositoryId,repositoryName,type])=>db.prepare("INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,page,initialized,next_attempt_at,updated_at) VALUES(?,?,?,?,?,NULL,1,0,?,?)").bind(key,repositoryId,repositoryName,type,ts-60,key==="1472554035:pull_request"?0:ts+3600,ts)));
		const api={async fetch(request:Request){const url=new URL(request.url);
			if(url.pathname==="/repos/RustKore/RustKore")return new Response(JSON.stringify({id:1472554035,full_name:"RustKore/RustKore",private:false}));
			if(url.pathname==="/repos/RustKore/RustKore-Dev")return new Response(JSON.stringify({id:1472413946,full_name:"RustKore/RustKore-Dev",private:false}));
			if(url.pathname==="/repos/RustKore/RustKore/pulls")return new Response(JSON.stringify([{id:990901,number:901,title:"Bounded recovery",body:"Public change summary",state:"open",draft:true,merged_at:null,head:{sha:headSha},html_url:"https://github.com/RustKore/RustKore/pull/901",created_at:createdAt,updated_at:updatedAt,requested_reviewers:[{id:7}],labels:[{name:"client"}]}]));
			if(url.pathname==="/repos/RustKore/RustKore/pulls/901/reviews"){if(url.searchParams.get("page")==="2")return new Response(JSON.stringify([{id:3,user:{id:41},state:"COMMENTED",submitted_at:new Date(Date.parse(updatedAt)+1000).toISOString()},{id:4,user:{id:42},state:"DISMISSED",submitted_at:new Date(Date.parse(updatedAt)+2000).toISOString()}]));const next="https://api.github.com/repositories/1472554035/pulls/901/reviews?per_page=100&page=2";return new Response(JSON.stringify([{id:1,user:{id:41},state:"APPROVED",submitted_at:updatedAt},{id:2,user:{id:42},state:"CHANGES_REQUESTED",submitted_at:updatedAt}]),{headers:{link:`<${next}>; rel="next"`}});}
			if(url.pathname===`/repos/RustKore/RustKore/commits/${headSha}/check-runs`){if(url.searchParams.get("page")==="2")return new Response(JSON.stringify({total_count:4,check_runs:[{status:"completed",conclusion:"success"}]}));const next=`https://api.github.com/repositories/1472554035/commits/${headSha}/check-runs?per_page=100&page=2`;return new Response(JSON.stringify({total_count:4,check_runs:[{status:"completed",conclusion:"success"},{status:"completed",conclusion:"failure"},{status:"in_progress",conclusion:null}]}),{headers:{link:`<${next}>; rel="next"`}});}
			return new Response("[]");
		}};
		const result=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",github_api:api},{restCalls:0,d1Queries:0},{restCallBudget:48,d1QueryBudget:50,wallDeadline:performance.now()+10_000});
		expect(result.results?.map(row=>row.source)).toEqual(["1472554035:pull_request"]);
		const entity=await db.prepare("SELECT public_json AS publicJson,state FROM discord_github_entities WHERE entity_type='pull_request' AND entity_id='1472554035:901'").first<any>();
		expect(entity?.state).toBe("open");
		expect(JSON.parse(entity!.publicJson)).toMatchObject({draft:true,reviewState:"Approved (reviewer decision)",checkState:"Failing",checksPassed:2,checksFailed:1,checksPending:1,requestedReviewers:1});
		expect(await db.prepare("SELECT destination_key AS destination,status FROM discord_event_outbox WHERE entity_type='pull_request' AND entity_id='1472554035:901'").first<any>()).toMatchObject({destination:"pull_requests",status:"pending"});
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_events WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_entities WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		await db.batch(sources.map(([key,repositoryId,repositoryName,type])=>db.prepare("INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,page,initialized,next_attempt_at,updated_at) VALUES(?,?,?,?,?,NULL,1,0,?,?)").bind(key,repositoryId,repositoryName,type,ts-60,key==="1472554035:pull_request"?0:ts+3600,ts)));
		const constrained=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",github_api:api},{restCalls:40,d1Queries:0},{restCallBudget:44,d1QueryBudget:50,wallDeadline:performance.now()+10_000});
		expect(constrained.results?.map(row=>row.source)).toEqual(["1472554035:pull_request"]);
		const budgeted=JSON.parse((await db.prepare("SELECT public_json FROM discord_github_entities WHERE entity_type='pull_request' AND entity_id='1472554035:901'").first<any>()).public_json);
		expect(budgeted).toMatchObject({reviewState:"Approved (reviewer decision)",checkState:"Unavailable"});
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_events WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_entities WHERE entity_type='pull_request'"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
	});

	it("ignores legacy poll and backfill sources for RustKore-DEV without resetting their checkpoints", async () => {
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request','release')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("DELETE FROM discord_github_entities"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		const now=Math.floor(Date.now()/1000),watermark=new Date((now-300)*1000).toISOString(),calls:string[]=[];
		await db.batch(["issue","pull_request"].map((type)=>db.prepare("INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,scan_since,page,initialized,next_attempt_at,updated_at) VALUES(?,?,?,?,?,?,NULL,1,1,0,?)").bind(`1472413946:${type}`,"1472413946","RustKore/RustKore-Dev",type,now-3600,watermark,now)));
		const api={async fetch(request:Request){const url=new URL(request.url);calls.push(url.pathname);if(url.pathname==="/repos/RustKore/RustKore")return new Response(JSON.stringify({id:1472554035,full_name:"RustKore/RustKore",private:false}));if(url.pathname.endsWith("/issues")||url.pathname.endsWith("/pulls")||url.pathname.endsWith("/releases"))return new Response("[]");return new Response("{}",{status:404});}};
		const result=await discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",DISCORD_INITIAL_BACKFILL_ENABLED:"true",github_api:api},{restCalls:0,d1Queries:0},{restCallBudget:48,d1QueryBudget:50,wallDeadline:performance.now()+10_000});
		expect(result.reason).toBe("polled");expect(result.results?.every(row=>!row.source.startsWith("1472413946:"))).toBe(true);expect(calls.some(path=>path.includes("RustKore-Dev"))).toBe(false);
		expect((await db.prepare("SELECT repository_id,watermark FROM discord_github_poll_sources WHERE repository_id='1472413946' ORDER BY source_key").all<any>()).results).toEqual([{repository_id:"1472413946",watermark},{repository_id:"1472413946",watermark}]);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_github_entities WHERE repository_id='1472413946'").first<any>()).count)).toBe(0);
		await db.batch([db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources WHERE repository_id IN ('1472413946','1472554035')")]);
	});

	it("reconciles initialized poll sources through a separate open-only cursor without losing close or merge events", async () => {
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_entity_links WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("DELETE FROM discord_github_entities"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		const now=Math.floor(Date.now()/1000),old=new Date((now-600)*1000).toISOString(),current=new Date(now*1000).toISOString(),sha="e".repeat(40);
		const sourceRows=[["1472554035:issue","1472554035","RustKore/RustKore","issue"],["1472554035:pull_request","1472554035","RustKore/RustKore","pull_request"],["1472554035:release","1472554035","RustKore/RustKore","release"]] as const;
		await db.batch(sourceRows.map(([key,repoId,repoName,type])=>db.prepare("INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,scan_since,page,initialized,next_attempt_at,updated_at) VALUES(?,?,?,?,?,?,NULL,1,?,?,?)").bind(key,repoId,repoName,type,now-86400,old,repoId==="1472554035"?1:0,repoId==="1472554035"&&(type==="issue"||type==="pull_request")?0:now+3600,now)));
		const issueId="1472554035:701",prId="1472554035:801",issueEvent=crypto.randomUUID(),prEvent=crypto.randomUUID();
		const oldIssue={repository:"RustKore/RustKore",repositoryId:"1472554035",remoteId:"8701",issueNumber:701,title:"Observed issue",body:"",state:"open",labels:[],url:"https://github.com/RustKore/RustKore/issues/701",createdAt:old,updatedAt:old,publishedAt:null,prerelease:false,downloads:[]};
		const oldPr={repository:"RustKore/RustKore",repositoryId:"1472554035",remoteId:"8801",issueNumber:801,pullRequest:true,draft:false,mergedAt:null,headSha:sha,reviewState:"No review recorded",checkState:"No checks reported",title:"Observed PR",body:"",state:"open",labels:[],url:"https://github.com/RustKore/RustKore/pull/801",createdAt:old,updatedAt:old,publishedAt:null,prerelease:false,downloads:[]};
		await db.batch([
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,observed_at) VALUES('issue',?,'1472554035','RustKore/RustKore','8701',701,?,'old-issue','open',?,?,1,1,?)").bind(issueId,JSON.stringify(oldIssue),old,old,now),
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,observed_at) VALUES('pull_request',?,'1472554035','RustKore/RustKore','8801',801,?,'old-pr','open',?,?,1,1,?)").bind(prId,JSON.stringify(oldPr),old,old,now),
			db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'issue',?,1,'opened',0,?),(?,'pull_request',?,1,'opened',0,?)").bind(issueEvent,issueId,now,prEvent,prId,now),
			db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_github_event_id,processed_revision,created_at,updated_at) VALUES('issue',?,'issue',?,'issues','forum_thread','g','c','issue-thread','issue-message',?,1,?,?),( 'pull_request',?,'pull_request',?,'pull_requests','forum_thread','g','c','pr-thread','pr-message',?,1,?,?)").bind(issueId,issueId,issueEvent,now,now,prId,prId,prEvent,now,now),
		]);
		let backfillPageOneRead=false;const issueRow=(number:number,state:"open"|"closed",id:number)=>({id,number,title:"Issue "+number,body:"",state,html_url:"https://github.com/RustKore/RustKore/issues/"+number,repository_url:"https://api.github.com/repos/RustKore/RustKore",created_at:new Date(Date.parse(old)+number*1000).toISOString(),updated_at:current,labels:[]});
		const callPaths:string[]=[];const api={async fetch(request:Request){const url=new URL(request.url),path=url.pathname;callPaths.push(path+"?"+url.searchParams.toString());if(path==="/repos/RustKore/RustKore")return new Response(JSON.stringify({id:1472554035,full_name:"RustKore/RustKore",private:false}));if(path==="/repos/RustKore/RustKore-Dev")return new Response(JSON.stringify({id:1472413946,full_name:"RustKore/RustKore-Dev",private:false}));
			if(path.endsWith("/issues")){if(url.searchParams.get("sort")==="created"&&!url.searchParams.has("since")){if(url.searchParams.get("page")==="2")return new Response(JSON.stringify([issueRow(702,"closed",8702),issueRow(722,"open",8722)]));backfillPageOneRead=true;const next=`https://api.github.com/repositories/1472554035/issues?per_page=20&page=2&state=all&sort=created&direction=asc`;const rows=Array.from({length:20},(_,index)=>issueRow(702+index,"open",8702+index));return new Response(JSON.stringify(rows),{headers:{link:`<${next}>; rel="next"`}});}if(path.includes("RustKore-Dev"))return new Response("[]");return new Response(JSON.stringify([issueRow(701,"closed",8701)]));}
			if(path.endsWith("/pulls")){if(path.includes("RustKore-Dev"))return new Response("[]");const backfill=url.searchParams.get("sort")==="created",number=backfill?802:url.searchParams.get("state")==="open"?802:801,state=backfill||url.searchParams.get("state")==="open"?"open":"closed",merged_at=state==="closed"?current:null;return new Response(JSON.stringify([{id:number===801?8801:8802,number,title:"PR "+number,body:"",state,draft:false,merged_at,head:{sha},html_url:"https://github.com/RustKore/RustKore/pull/"+number,created_at:old,updated_at:current,requested_reviewers:[],labels:[]} ]));}
			if(path.endsWith("/reviews"))return new Response("[]");if(path.endsWith("/check-runs"))return new Response(JSON.stringify({total_count:0,check_runs:[]}));return new Response("[]");}};
		const options=()=>({restCallBudget:48,d1QueryBudget:50,wallDeadline:performance.now()+10000}),poll=()=>discoverPublicGitHubEvents(db,{GITHUB_API_TOKEN:"fixture-token",DISCORD_INITIAL_BACKFILL_ENABLED:"true",github_api:api},{restCalls:0,d1Queries:0},options());
		const first=await poll();expect(first.results?.some(row=>row.source==="1472554035:issue"&&row.complete)).toBe(true);expect(first.results?.some(row=>row.source==="1472554035:pull_request"&&row.complete)).toBe(true);
		const lifecycle=await db.prepare("SELECT entity_type AS type,entity_id AS id,operation FROM discord_github_events WHERE entity_id IN (?,?) ORDER BY entity_type,aggregate_revision").bind(issueId,prId).all<any>();expect(lifecycle.results.map(row=>[row.type,row.operation])).toEqual([["issue","opened"],["issue","closed"],["pull_request","opened"],["pull_request","closed"]]);
		const queued=await db.prepare("SELECT entity_type AS type,entity_id AS id,destination_key AS destination FROM discord_event_outbox WHERE entity_id IN ('1472554035:702','1472554035:802') ORDER BY entity_type").all<any>();expect(queued.results).toEqual([{type:"issue",id:"1472554035:702",destination:"issues"}]);
		const cursors=await db.prepare("SELECT source_key,watermark,page FROM discord_github_poll_sources WHERE source_key IN ('1472554035:issue','1472554035:pull_request') ORDER BY source_key").all<any>();expect(cursors.results).toHaveLength(2);expect(cursors.results.every((row:any)=>row.watermark!==null&&row.page===1)).toBe(true);
		const reconciled:any[]=[];for(let attempt=0;attempt<6;attempt++){const page=await poll();reconciled.push(...(page.results??[]));}
		expect(reconciled.some(row=>row.source==="1472554035:pull_request:backfill"&&row.complete)).toBe(true);expect(reconciled.some(row=>row.source==="1472554035:issue:backfill"&&row.complete)).toBe(true);expect(backfillPageOneRead).toBe(true);expect(await db.prepare("SELECT entity_id FROM discord_event_outbox WHERE entity_id='1472554035:802'").first<any>()).toBeTruthy();expect(await db.prepare("SELECT entity_id FROM discord_event_outbox WHERE entity_id='1472554035:722'").first<any>()).toBeTruthy();
		const unlinkedClosed=await db.prepare("SELECT entity_id FROM discord_github_entities WHERE state IN ('closed','merged') AND entity_id NOT IN (?,?)").bind(issueId,prId).all<any>();expect(unlinkedClosed.results).toHaveLength(0);
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_entity_links WHERE entity_type IN ('issue','pull_request')"),db.prepare("DELETE FROM discord_github_events"),db.prepare("DELETE FROM discord_github_entities"),db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
	});

	it("keeps the scan-start watermark across mutable offset pagination and re-reads displaced issues", async () => {
		await db.batch([
			db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"),
			db.prepare("DELETE FROM discord_github_events"),
			db.prepare("DELETE FROM discord_github_entities"),
			db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources"),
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
			await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_type IN ('issue','release')"), db.prepare("DELETE FROM discord_github_events"), db.prepare("DELETE FROM discord_github_entities"), db.prepare("DELETE FROM discord_github_reconciliation_scans"),db.prepare("DELETE FROM discord_github_poll_sources")]);
		}
	});
	it("queues ten published architecture tag refreshes without architecture history and refuses partial batches", async () => {
		const now = Math.floor(Date.now() / 1000), suffix = crypto.randomUUID();
		const rows = Array.from({ length: 11 }, (_, index) => ({ id: `tag-refresh-${suffix}-${index}`, historyId: crypto.randomUUID(), status: index === 10 ? "blocked" : "published" }));
		const expected = (row: typeof rows[number], index: number) => ({ decisionId: row.id, sourceRevision: 1, state: "open", primaryTheme: "quality_testing", secondaryTheme: null, link: { guildId: "1578496950393639105", channelId: "1578604680479641600", threadId: `1581${String(index).padStart(13, "0")}`, starterMessageId: `1581${String(index).padStart(13, "0")}`, processedRevision: 4, latestRevision: 4, latestOutboxState: row.status, archiveState: null, archiveTimestamp: null } });
		await db.batch(rows.flatMap((row, index) => [
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,'open',?,?)").bind(row.id, `Tag refresh ${index}`, "Classification refresh test.", now, now),
			db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(?,'quality_testing')").bind(row.id),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'question_updated','{}',?,'public')").bind(row.historyId, row.id, now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,snapshot_completed,notification_required,notification_completed) VALUES(?,?, 'decision',?,?,'discussions',4,?,0,?,?,?,1,0,1)").bind(`event-${row.historyId}`, row.historyId, row.id, row.id, row.status, now, now, now),
			db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','forum_thread','1578496950393639105','1578604680479641600',?,?,?,4,?,?)").bind(row.id, row.id, `1581${String(index).padStart(13, "0")}`, `1581${String(index).padStart(13, "0")}`, row.historyId, now, now),
		]));
		try {
			await expect(enqueueArchitectureTagRefreshes(db, rows.map(expected), { sql: "1=1", bindings: [] })).rejects.toThrow(/active, blocked/);
			expect(await db.prepare("SELECT status,aggregate_revision AS revision FROM discord_event_outbox WHERE entity_id=?").bind(rows[0].id).first<any>()).toEqual({ status: "published", revision: 4 });
			await expect(enqueueArchitectureTagRefreshes(db, [expected(rows[0], 0)], { sql: "0=1", bindings: [] })).rejects.toThrow(/active, blocked/);
			await expect(enqueueArchitectureTagRefreshes(db, [{ ...expected(rows[0], 0), sourceRevision: 2 }], { sql: "1=1", bindings: [] })).rejects.toThrow(/active, blocked/);
			const firstTen = rows.slice(0, 10).map(expected);
			const first = await enqueueArchitectureTagRefreshes(db, firstTen, { sql: "1=1", bindings: [] });
			expect(first).toEqual({ queued: 10, alreadyQueued: 0 });
			expect(await db.prepare("SELECT status,aggregate_revision AS revision,snapshot_completed AS snapshotCompleted,notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=?").bind(rows[0].id).first<any>()).toEqual({ status: "pending", revision: 5, snapshotCompleted: 0, notificationRequired: 0 });
			expect(await enqueueArchitectureTagRefreshes(db, firstTen, { sql: "1=1", bindings: [] })).toEqual({ queued: 0, alreadyQueued: 10 });
			expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_id=?").bind(rows[0].id).first<any>()).count)).toBe(1);
		} finally {
			const placeholders = rows.map(() => "?").join(","), ids = rows.map(({ id }) => id);
			await db.batch([db.prepare(`DELETE FROM discord_entity_links WHERE entity_id IN (${placeholders})`).bind(...ids), db.prepare(`DELETE FROM discord_event_outbox WHERE entity_id IN (${placeholders})`).bind(...ids), db.prepare(`DELETE FROM architecture_history WHERE entity_id IN (${placeholders})`).bind(...ids), db.prepare(`DELETE FROM architecture_question_discord_classification WHERE decision_id IN (${placeholders})`).bind(...ids), db.prepare(`DELETE FROM architecture_decisions WHERE id IN (${placeholders})`).bind(...ids)]);
		}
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
	const translationOf = (copy:any) => ({ title:`PT: ${copy.title}`, question:`PT: ${copy.question}`, discussion:copy.discussion ? `PT: ${copy.discussion}` : "", conclusion:copy.conclusion ? `PT: ${copy.conclusion}` : "", alternatives:(copy.alternatives??[]).map((item:any)=>({id:item.id,title:`PT: ${item.title}`})) });
	it("rejects an unrenderable Portuguese publication before creating a public question", async () => {
		const maintainer=await webMember(`question-translation-render-limit-${crypto.randomUUID()}`,"Maintainers"),title=`Translation render limit ${crypto.randomUUID()}`,payload=approvedQuestionPayload({title,description:"A public question whose Portuguese discussion exceeds the Discord embed limit.",state:"open",componentIds:[],taskIds:[]} as any);
		payload.publicationTranslation.discussion="x".repeat(2001);
		const result=await webRequest("/api/architecture/questions","POST",maintainer.session,payload);
		expect(result.status).toBe(400);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM architecture_decisions WHERE title=?").bind(title).first<any>()).toEqual({count:0});
	});
	it("rejects closed copies that cannot render in the approval message in either language",async()=>{
		const maintainer=await webMember(`approval-limit-${crypto.randomUUID()}`,"Maintainers");
		for(const language of ["publicationCopy","publicationTranslation"] as const) {
			const title=`Approval limit ${crypto.randomUUID()}`,payload=approvedQuestionPayload({title,description:"Question",state:"closed",conclusion:"Official direction",componentIds:[],taskIds:[]});
			payload[language].discussion="x".repeat(2500);
			expect((await webRequest("/api/architecture/questions","POST",maintainer.session,payload)).status).toBe(400);
			expect(await db.prepare("SELECT 1 FROM architecture_decisions WHERE title=?").bind(title).first()).toBeNull();
		}
		const missing=approvedQuestionPayload({title:`Missing translation ${crypto.randomUUID()}`,description:"Question",state:"closed",conclusion:"Official direction",componentIds:[],taskIds:[]});
		missing.publicationTranslation.conclusion="";
		expect((await webRequest("/api/architecture/questions","POST",maintainer.session,missing)).status).toBe(400);
	});
	it("reviews canonical Discord copy in RustKore-DEV, invalidates stale approval, and resumes blocked delivery", async () => {
		const maintainer=await webMember(`copy-author-${crypto.randomUUID()}`,"Maintainers"),reviewer=await webMember(`copy-reviewer-${crypto.randomUUID()}`,"Maintainers"),id=`copy-${crypto.randomUUID()}`,historyId=crypto.randomUUID(),alternativeId=crypto.randomUUID(),now=Math.floor(Date.now()/1000);
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,?,?)").bind(id,"Pregunta sintética","¿Cómo publicamos la arquitectura?",now,now),
			db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind(alternativeId,id,"Un único post"),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'proposed','','{}',?,'public')").bind(historyId,id,maintainer.collaboratorId,now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,last_error_code,publication_block_reason) VALUES(?,?,'decision',?,?,'discussions',1,'blocked',12,?,?,?,'destination_mismatch','architecture_copy_not_reviewed')").bind(historyId,historyId,id,id,now,now,now),
		]);
		const path=`/api/architecture/publication-copies/${encodeURIComponent(id)}`,loaded=await responseJson<any>(await webRequest(path,"GET",maintainer.session));expect(loaded.review).toBeNull();
		const copy={title:"Synthetic architecture publication",question:"How should the architecture be published?",discussion:"Which approach is easiest for contributors to understand?",conclusion:"",alternatives:[{id:alternativeId,title:"Use one canonical post"}]};
		const tooLongTranslation={...translationOf(copy),discussion:"x".repeat(2001)};
		expect((await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:tooLongTranslation})).status).toBe(400);
		expect(await db.prepare("SELECT 1 AS found FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id).first<any>()).toBeNull();
		const saved=await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)});expect(saved.status, await saved.clone().text()).toBe(200);
		const approved=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)}));expect(approved).toMatchObject({approved:true,resumedEvents:1});
		expect(await db.prepare("SELECT status,attempts FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({status:"pending",attempts:0});
		expect(await db.prepare("SELECT approval_state AS state,reviewed_by AS reviewer FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id).first<any>()).toMatchObject({state:"approved",reviewer:reviewer.collaboratorId});
		await db.batch([
			db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1,notification_completed=1,published_at=unixepoch() WHERE id=?").bind(historyId),
			db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','forum_thread','synthetic-guild','synthetic-forum','synthetic-thread','synthetic-starter',?,1,unixepoch(),unixepoch())").bind(id,id,historyId),
		]);
		const tiedApprovalTime=1_700_000_000,olderApprovalId="ffffffff-ffff-4fff-8fff-ffffffffffff",newerApprovalId="00000000-0000-4000-8000-000000000000";
		await db.prepare("UPDATE discord_architecture_publication_review_history SET id=?,created_at=? WHERE decision_id=? AND action='approved'").bind(olderApprovalId,tiedApprovalTime,id).run();
		const correctedCopy={...copy,discussion:"A corrected discussion prompt for the published topic."};
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy:correctedCopy,translation:translationOf(correctedCopy)})).status).toBe(200);
		const correctedApproval=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy:correctedCopy,translation:translationOf(correctedCopy)}));expect(correctedApproval).toMatchObject({approved:true,resumedEvents:1});
		expect(await db.prepare("SELECT aggregate_revision AS revision,status FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({revision:2,status:"pending"});
		await db.batch([
			db.prepare("UPDATE discord_architecture_publication_review_history SET id=?,created_at=? WHERE rowid=(SELECT MAX(rowid) FROM discord_architecture_publication_review_history WHERE decision_id=? AND action='approved')").bind(newerApprovalId,tiedApprovalTime,id),
			db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1,notification_completed=1,published_at=unixepoch() WHERE id=?").bind(historyId),
			db.prepare("UPDATE discord_entity_links SET processed_revision=2 WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(id),
		]);
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
		const restoredApproval=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)}));expect(restoredApproval).toMatchObject({approved:true,resumedEvents:1});
		expect(await db.prepare("SELECT aggregate_revision AS revision,status FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({revision:3,status:"pending"});
		await db.batch([
			db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1,notification_completed=1,published_at=unixepoch() WHERE id=?").bind(historyId),
			db.prepare("UPDATE discord_entity_links SET processed_revision=3 WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(id),
		]);
		await db.prepare("UPDATE architecture_decisions SET title='A changed official question title',revision=revision+1,updated_at=unixepoch() WHERE id=?").bind(id).run();
		const stale=await responseJson<any>(await webRequest(path,"GET",maintainer.session));expect(stale.review.stale).toBe(true);
		expect((await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(409);
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:stale.source.revision,copy:correctedCopy,translation:translationOf(correctedCopy)})).status).toBe(200);
		const reapproved=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:stale.source.revision,copy:correctedCopy,translation:translationOf(correctedCopy)}));expect(reapproved.approved).toBe(true);
		expect(reapproved.resumedEvents).toBe(1);
		expect(await db.prepare("SELECT aggregate_revision AS revision,status,attempts,notification_required AS notificationRequired,snapshot_completed AS snapshotCompleted,notification_completed AS notificationCompleted FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({revision:4,status:"pending",attempts:0,notificationRequired:0,snapshotCompleted:0,notificationCompleted:1});
		// Simulate a retry after the starter PATCH succeeded but Discord's archive response was lost.
		await db.prepare("UPDATE discord_event_outbox SET status='pending',attempts=2,snapshot_completed=1,notification_required=1,notification_completed=0,notification_reconcile_required=1,last_error_code='upstream_uncertain' WHERE id=?").bind(historyId).run();
		const retryCorrection={...correctedCopy,discussion:"A new correction must invalidate the checkpointed retry."};
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:stale.source.revision,copy:retryCorrection,translation:translationOf(retryCorrection)})).status).toBe(200);
		const retryReapproval=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:stale.source.revision,copy:retryCorrection,translation:translationOf(retryCorrection)}));expect(retryReapproval).toMatchObject({approved:true,resumedEvents:1});
		expect(await db.prepare("SELECT aggregate_revision AS revision,status,attempts,notification_required AS notificationRequired,snapshot_completed AS snapshotCompleted,notification_completed AS notificationCompleted,notification_reconcile_required AS notificationReconcileRequired,last_error_code AS lastError FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({revision:4,status:"pending",attempts:0,notificationRequired:1,snapshotCompleted:0,notificationCompleted:0,notificationReconcileRequired:1,lastError:null});
		expect(await db.prepare("SELECT thread_id AS threadId,starter_message_id AS starterId,processed_revision AS revision FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(id).first<any>()).toEqual({threadId:"synthetic-thread",starterId:"synthetic-starter",revision:3});
		const audit=await db.prepare("SELECT action,actor_id AS actor FROM discord_architecture_publication_review_history WHERE decision_id=? ORDER BY rowid").bind(id).all<any>();expect(audit.results.map((entry:any)=>entry.action)).toEqual(["draft_saved","approved","draft_saved","approved","draft_saved","approved","draft_saved","approved","draft_saved","approved"]);expect(audit.results[1].actor).toBe(reviewer.collaboratorId);expect(audit.results[3].actor).toBe(reviewer.collaboratorId);expect(audit.results[5].actor).toBe(reviewer.collaboratorId);expect(audit.results[7].actor).toBe(reviewer.collaboratorId);expect(audit.results[9].actor).toBe(reviewer.collaboratorId);
		await db.prepare("UPDATE discord_event_outbox SET status='published',snapshot_completed=1,published_at=unixepoch() WHERE id=?").bind(historyId).run();
		const translation={...translationOf(retryCorrection),discussion:"Discussão revisada sem alterar a cópia inglesa."};
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:stale.source.revision,copy:retryCorrection,translation})).status).toBe(200);
		const translated=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved translation fixture",sourceRevision:stale.source.revision,copy:retryCorrection,translation}));
		expect(translated).toMatchObject({approved:true,resumedEvents:1});
		expect(await db.prepare("SELECT status FROM discord_event_outbox WHERE id=?").bind(historyId).first()).toEqual({status:"pending"});
		await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_id=?").bind(id),db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)]);
	});
	it("keeps approved English copy valid across question lifecycle-only revisions", async () => {
		const maintainer=await webMember(`lifecycle-copy-author-${crypto.randomUUID()}`,"Maintainers"),reviewer=await webMember(`lifecycle-copy-reviewer-${crypto.randomUUID()}`,"Maintainers"),id=`lifecycle-copy-${crypto.randomUUID()}`,now=Math.floor(Date.now()/1000);
		await db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,conclusion,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',?,1,'open',?,?)").bind(id,"Lifecycle question","What is the official question?","Recorded conclusion",now,now).run();
		const path=`/api/architecture/publication-copies/${encodeURIComponent(id)}`,loaded=await responseJson<any>(await webRequest(path,"GET",maintainer.session)),copy={title:"Lifecycle question",question:"What is the official question?",discussion:"Discuss the source question.",conclusion:"Recorded conclusion",alternatives:[]};
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
		expect((await webRequest(path,"PUT",reviewer.session,{action:"approve",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(400);
		expect((await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
		expect(await db.prepare("SELECT authorization_reference AS reference FROM discord_architecture_publication_review_history WHERE decision_id=? AND action='approved'").bind(id).first<any>()).toEqual({reference:"Approved by test authorization"});
		await db.prepare("UPDATE architecture_decisions SET question_state='closed',revision=revision+1,updated_at=? WHERE id=?").bind(now+1,id).run();
		const afterClose=await responseJson<any>(await webRequest(path,"GET",maintainer.session));expect(afterClose.review).toMatchObject({approvalState:"approved",stale:false});
		await db.batch([db.prepare("DELETE FROM discord_architecture_publication_review_history WHERE decision_id=?").bind(id),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)]);
	});
	it("retries a blocked legacy-topic event only when the public source retains its official topic URL", async () => {
		const reviewer=await webMember(`legacy-topic-reviewer-${crypto.randomUUID()}`,"Maintainers"),now=Math.floor(Date.now()/1000),officialId=`legacy-official-${crypto.randomUUID()}`,unlinkedId=`legacy-unlinked-${crypto.randomUUID()}`,guild="1578496950393639105";
		const officialHistory=crypto.randomUUID(),unlinkedHistory=crypto.randomUUID(),officialAlternative=crypto.randomUUID(),unlinkedAlternative=crypto.randomUUID();
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,discord_topic_url,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,?,?,?)").bind(officialId,"Legacy official topic","How should this question be published?",`https://discord.com/channels/${guild}/1581095499999999999`,now,now),
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,?,?)").bind(unlinkedId,"No official topic","How should this question be published?",now,now),
			db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind(officialAlternative,officialId,"Keep the existing topic"),
			db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind(unlinkedAlternative,unlinkedId,"Create a new topic"),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'question_updated','','{}',?,'public')").bind(officialHistory,officialId,reviewer.collaboratorId,now),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'question_updated','','{}',?,'public')").bind(unlinkedHistory,unlinkedId,reviewer.collaboratorId,now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,last_error_code) VALUES(?,?,'decision',?,?,'discussions',1,'blocked',1,?,?,?,'destination_mismatch')").bind(officialHistory,officialHistory,officialId,officialId,now,now,now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,last_error_code) VALUES(?,?,'decision',?,?,'discussions',1,'blocked',1,?,?,?,'destination_mismatch')").bind(unlinkedHistory,unlinkedHistory,unlinkedId,unlinkedId,now,now,now),
		]);
		for(const [id,alternativeId] of [[officialId,officialAlternative],[unlinkedId,unlinkedAlternative]]){
			const path=`/api/architecture/publication-copies/${encodeURIComponent(id)}`,loaded=await responseJson<any>(await webRequest(path,"GET",reviewer.session)),copy={title:`${id} canonical title`,question:"How should this public question be handled?",discussion:"Discuss the trade-offs relevant to the existing source record.",conclusion:"",alternatives:[{id:alternativeId,title:"Preserve the official option"}]};
			expect((await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
		}
		expect(await db.prepare("SELECT status,last_error_code AS code FROM discord_event_outbox WHERE id=?").bind(officialHistory).first<any>()).toEqual({status:"pending",code:null});
		expect(await db.prepare("SELECT status,last_error_code AS code FROM discord_event_outbox WHERE id=?").bind(unlinkedHistory).first<any>()).toEqual({status:"blocked",code:"destination_mismatch"});
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_id IN (?,?)").bind(officialId,unlinkedId),db.prepare("DELETE FROM architecture_history WHERE entity_id IN (?,?)").bind(officialId,unlinkedId),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?)").bind(officialId,unlinkedId)]);
	});
	it("recognizes the existing automated Portuguese assessment for the exact approved English copy", async () => {
		const maintainer=await webMember(`migrated-portuguese-assessment-${crypto.randomUUID()}`,"Maintainers"),created=await responseJson<any>(await webRequest("/api/architecture/questions","POST",maintainer.session,approvedQuestionPayload({title:"Automated assessment fixture",description:"The current English copy remains the assessment source.",state:"open",componentIds:[],taskIds:[]})));
		const copy=await db.prepare("SELECT source_revision AS sourceRevision,content_sha256 AS contentSha256 FROM discord_architecture_publication_copies WHERE decision_id=?").bind(created.id).first<any>(),existingTranslation=await db.prepare("SELECT source_revision AS sourceRevision,source_content_sha256 AS sourceContentSha256,content_json AS contentJson,content_sha256 AS contentSha256 FROM discord_architecture_publication_translations WHERE decision_id=? AND locale='pt-BR'").bind(created.id).first<any>(),translation=JSON.parse(existingTranslation.contentJson),translationContentSha256=existingTranslation.contentSha256,assessment={kind:"automated_semantic",agent:"test fixture",policyVersion:"discord-embed-translation-equivalence-v1",result:"equivalent",evidence:"Exact synthetic source and translation hashes used by this regression test.",englishContentSha256:copy.contentSha256,translationContentSha256};
		expect(existingTranslation.sourceContentSha256).toBe(copy.contentSha256);
		await db.prepare("UPDATE discord_architecture_publication_translations SET assessment_json=?,assessment_sha256=? WHERE decision_id=? AND locale='pt-BR'").bind(JSON.stringify(assessment),await sha256Json(assessment),created.id).run();
		const response=await webRequest(`/api/architecture/publication-copies/${encodeURIComponent(created.id)}`,"GET",maintainer.session);
		expect(response.status).toBe(200);
		const detail=await responseJson<any>(response);
		expect(detail.review.approvalState).toBe("approved");
		expect(detail.translationReview).toMatchObject({current:true,assessment:{kind:"automated_semantic",result:"equivalent"}});
		await db.batch([db.prepare("DELETE FROM discord_architecture_publication_translations WHERE decision_id=?").bind(created.id),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(created.id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(created.id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(created.id)]);
	});
	it("claims an approved migrated public question while formal deliberation stays disabled", async () => {
		const maintainer=await webMember(`migrated-question-author-${crypto.randomUUID()}`,"Maintainers"),reviewer=await webMember(`migrated-question-reviewer-${crypto.randomUUID()}`,"Maintainers"),id=`question-${crypto.randomUUID()}`,historyId=crypto.randomUUID(),alternativeId=crypto.randomUUID(),now=Math.floor(Date.now()/1000),forum="1578496956666666666";
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,'open',?,?)").bind(id,"Migrated question","How should this public question be handled?",now,now),
			db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(?,'quality_testing')").bind(id),
			db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind(alternativeId,id,"Keep a single topic"),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'proposed','','{}',?,'public')").bind(historyId,id,maintainer.collaboratorId,now),
			db.prepare("INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,last_error_code,publication_block_reason) VALUES(?,?,'decision',?,?,'discussions',1,'blocked',12,?,?,?,'destination_mismatch','architecture_copy_not_reviewed')").bind(historyId,historyId,id,id,now,now,now),
		]);
		const path=`/api/architecture/publication-copies/${encodeURIComponent(id)}`,loaded=await responseJson<any>(await webRequest(path,"GET",maintainer.session)),copy={title:"Migrated public question",question:"How should this public question be handled?",discussion:"Share the trade-offs that matter to contributors.",conclusion:"",alternatives:[{id:alternativeId,title:"Keep a single topic"}]};
		expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
		expect((await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)}))).approved).toBe(true);
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(id).run();
		const event=await db.prepare("SELECT id,COALESCE(source_activity_id,source_history_id) AS sourceActivityId,entity_type AS entityType,entity_id AS entityId FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1").bind(id).first<any>(),threadId="1581705193479741597",guild="1578496950393639105",bot="1578496955555555588";let creates=0,thread:any,starter:any;
		const api={async fetch(request:Request){const url=new URL(request.url),json=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});if(url.pathname==="/api/v10/users/@me")return json({id:bot,bot:true});if(url.pathname===`/api/v10/guilds/${guild}`)return json({id:guild});if(url.pathname===`/api/v10/guilds/${guild}/roles`)return json([{id:"1578496955555555566",permissions:"0",managed:false}]);if(url.pathname===`/api/v10/channels/${forum}`)return json({id:forum,guild_id:guild,type:15,flags:0,available_tags:decisionForumTagFixtures,permission_overwrites:[]});if(url.pathname===`/api/v10/channels/${forum}/permissions/member/${bot}`)return json({permissions:String((1n<<10n)|(1n<<11n)|(1n<<14n)|(1n<<16n)|(1n<<34n)|(1n<<35n)|(1n<<38n))});if(url.pathname===`/api/v10/channels/${forum}/permissions/role/${guild}`)return json({permissions:String(1n<<38n)});if(url.pathname===`/api/v10/channels/${forum}/threads`&&request.method==="POST"){creates++;const body=await request.json<any>();const revisedCopy={...copy,discussion:"This corrected copy was approved while delivery was active."};expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy:revisedCopy,translation:translationOf(revisedCopy)})).status).toBe(200);const approval=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy:revisedCopy,translation:translationOf(revisedCopy)}));expect(approval).toMatchObject({approved:true,resumedEvents:1});thread={id:threadId,guild_id:guild,parent_id:forum,type:11,name:body.name,owner_id:bot,applied_tags:body.applied_tags??[],thread_metadata:{archived:false,locked:false}};starter={id:threadId,channel_id:threadId,author:{id:bot},content:body.message.content,embeds:body.message.embeds,components:body.message.components};return json({...thread,message:starter});}if(url.pathname===`/api/v10/channels/${threadId}`)return json(thread);if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH")Object.assign(starter,await request.json<any>());return json(starter);}return json({error:"unexpected Discord request",path:url.pathname},500);}};
		const deliveryEnv={...runtimeEnv,ARCHITECTURE_DELIBERATION_ENABLED:"false",DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:bot,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api} as any;
		const batch=await processDiscordEventBatch(db,deliveryEnv,{maxEvents:1,restCallBudget:48,d1QueryBudget:300,wallBudgetMs:55_000});
		expect(batch.results,JSON.stringify({row:await db.prepare("SELECT status,last_error_code AS code,publication_block_reason AS block FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>(),batch})).toEqual([{processed:true,reason:"published"}]);expect(creates).toBe(1);
		expect(await db.prepare("SELECT aggregate_revision AS revision,status,snapshot_completed AS snapshotCompleted FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({revision:2,status:"pending",snapshotCompleted:0});
		expect(await db.prepare("SELECT publication_refresh_requested AS requested FROM discord_decision_topic_lifecycle WHERE decision_id=?").bind(id).first<any>()).toEqual({requested:0});
		const refresh=await processDiscordEventBatch(db,deliveryEnv,{maxEvents:1,restCallBudget:48,d1QueryBudget:300,wallBudgetMs:55_000});expect(refresh.results).toEqual([{processed:true,reason:"published"}]);expect(creates).toBe(1);expect(starter.embeds[0].description.replaceAll("\\","")).toContain("This corrected copy was approved while delivery was active.");
		expect(await db.prepare("SELECT status FROM discord_event_outbox WHERE id=?").bind(historyId).first<any>()).toEqual({status:"published"});
		expect(await db.prepare("SELECT thread_id AS threadId,starter_message_id AS starterId FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(id).first<any>()).toMatchObject({threadId,starterId:threadId});
		await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_id=?").bind(id),db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(id),db.prepare("DELETE FROM discord_architecture_publication_review_history WHERE decision_id=?").bind(id),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(id),db.prepare("DELETE FROM architecture_alternatives WHERE decision_id=?").bind(id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)]);
	});
	it("edits editorial copies for public open and closed questions that carry a question state", async () => {
		const maintainer=await webMember(`question-copy-author-${crypto.randomUUID()}`,"Maintainers"),reviewer=await webMember(`question-copy-reviewer-${crypto.randomUUID()}`,"Maintainers"),now=Math.floor(Date.now()/1000);
		const fixtures=[{state:"open",id:`question-copy-open-${crypto.randomUUID()}`},{state:"closed",id:`question-copy-closed-${crypto.randomUUID()}`}] as const;
		const privateId=`question-copy-private-${crypto.randomUUID()}`;
		const alternativeIds=fixtures.map(()=>crypto.randomUUID());
		await db.batch([
			...fixtures.map((fixture,index)=>db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,?,?,?)").bind(fixture.id,`Pregunta ${fixture.state}`,"¿Qué publicamos?",fixture.state,now,now)),
			...fixtures.map((fixture,index)=>db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind(alternativeIds[index],fixture.id,"Opción pública")),
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','private',1,'open',?,?)").bind(privateId,"Privada","No publicar",now,now),
		]);
		for(const [index,fixture] of fixtures.entries()){
			const path=`/api/architecture/publication-copies/${encodeURIComponent(fixture.id)}`,loaded=await responseJson<any>(await webRequest(path,"GET",maintainer.session));
			expect(loaded.source.id).toBe(fixture.id);
			const copy={title:`Copia ${fixture.state}`,question:"¿Qué publicamos?",discussion:"Revisión editorial de una pregunta pública.",conclusion:fixture.state==="closed"?"Official conclusion":"",alternatives:[{id:alternativeIds[index],title:"Opción traducida"}]};
			const saved=await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)});
			expect(saved.status,await saved.clone().text()).toBe(200);
			const approved=await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)}));expect(approved.approved).toBe(true);
		}
		expect((await webRequest(`/api/architecture/publication-copies/${encodeURIComponent(privateId)}`,"GET",maintainer.session)).status).toBe(404);
		expect((await worker.fetch(new Request(`https://rustkore.test/api/architecture/publication-copies/${encodeURIComponent(fixtures[0].id)}`),runtimeEnv as any)).status).toBe(403);
		await db.batch([db.prepare("DELETE FROM discord_architecture_publication_review_history WHERE decision_id IN (?,?,?)").bind(fixtures[0].id,fixtures[1].id,privateId),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id IN (?,?,?)").bind(fixtures[0].id,fixtures[1].id,privateId),db.prepare("DELETE FROM architecture_alternatives WHERE decision_id IN (?,?,?)").bind(fixtures[0].id,fixtures[1].id,privateId),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?,?)").bind(fixtures[0].id,fixtures[1].id,privateId)]);
	});
  it("reviews the seeded D04 and D14 editorial copies once they carry a question state", async () => {
		const maintainer=await webMember(`seed-copy-author-${crypto.randomUUID()}`,"Maintainers"),reviewer=await webMember(`seed-copy-reviewer-${crypto.randomUUID()}`,"Maintainers");
		for(const id of ["D04","D14"]){
			const before=await db.prepare("SELECT question_state AS state,visibility FROM architecture_decisions WHERE id=?").bind(id).first<any>();
			expect(before,id).toBeTruthy();
			await db.prepare("UPDATE architecture_decisions SET question_state='open',visibility='public' WHERE id=?").bind(id).run();
			try{
				const path=`/api/architecture/publication-copies/${id}`,loaded=await responseJson<any>(await webRequest(path,"GET",maintainer.session));expect(loaded.source.id).toBe(id);
				const copy={title:`Synthetic ${id}`,question:"Synthetic question for seeded record.",discussion:"Synthetic discussion prompt.",conclusion:"",alternatives:loaded.source.alternatives.map((item:any)=>({id:item.id,title:`Translated ${item.id}`}))};
				expect((await webRequest(path,"PUT",maintainer.session,{action:"save",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)})).status).toBe(200);
				expect((await responseJson<any>(await webRequest(path,"PUT",reviewer.session,{action:"approve",authorizationReference:"Approved by test authorization",sourceRevision:loaded.source.revision,copy,translation:translationOf(copy)}))).approved).toBe(true);
			}finally{
				await db.batch([db.prepare("DELETE FROM discord_architecture_publication_review_history WHERE decision_id=?").bind(id),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id),db.prepare("UPDATE architecture_decisions SET question_state=?,visibility=? WHERE id=?").bind(before.state,before.visibility,id)]);
			}
		}
	});
  it("authorizes hold administration for active tasks without granting collaborators access", async () => {
    const collaborator = await webMember("hold-collab-" + crypto.randomUUID());
    const maintainer = await webMember("hold-maint-" + crypto.randomUUID(), "Maintainers");
    const agent = await db.prepare("SELECT id FROM agents WHERE collaborator_id=?").bind(collaborator.collaboratorId).first<{ id: string }>();
    const endpoint = "/api/admin/tasks/release-requirements";
    for (const status of ["claimed", "submitted", "accepted"]) {
      const task = await addTask("Active hold fixture " + crypto.randomUUID());
      await db.prepare("UPDATE tasks SET status=?,assignee_agent_id=?,lease_id='fixture',lease_until=unixepoch()+300 WHERE id=?")
        .bind(status, agent!.id, task.id).run();
      const payload = { action: "create_hold", taskId: task.id, kind: "operational", severity: "hard",
        title: "Fixture", actionToResolve: "Review", ownerRole: "maintainer", reason: "Fixture review" };
      expect((await webRequest(endpoint, "POST", collaborator.session, payload)).status).toBe(403);
      const response = await webRequest(endpoint, "POST", maintainer.session, payload);
      expect(response.status).toBe(200);
      const { key } = await response.json<{ key: string }>();
      const resolve = { action: "resolve_hold", holdId: key, expectedRevision: 1, evidenceRef: "fixture:review", reason: "Fixture review" };
      expect((await webRequest(endpoint, "POST", collaborator.session, resolve)).status).toBe(403);
      expect((await webRequest(endpoint, "POST", maintainer.session, resolve)).status).toBe(200);
    }
  });
  it("protects release changes with existing maintainer and CSRF checks", async () => {
    const stranger = await webMember("release-stranger-" + crypto.randomUUID());
    const maintainer = await webMember("release-maintainer-" + crypto.randomUUID(), "Maintainers");
    const task = await addTask("Release hold fixture " + crypto.randomUUID());
    const payload = { action: "create_hold", taskId: task.id, kind: "environment", severity: "hard",
      visibility: "private", title: "Synthetic restricted fixture", actionToResolve: "Verify fixture",
      ownerRole: "maintainer", reason: "Test release guard" };
    const endpoint = "/api/admin/tasks/release-requirements";
    expect((await webRequest(endpoint, "POST", stranger.session, payload)).status).toBe(403);
    const missingCsrf = await worker.fetch(new Request("https://rustkore.test" + endpoint, {
      method: "POST", headers: { cookie: maintainer.session.cookie, origin: "https://rustkore.test", "content-type": "application/json" },
      body: JSON.stringify(payload)
    }), runtimeEnv);
    expect(missingCsrf.status).toBe(403);
    expect((await webRequest(endpoint, "POST", maintainer.session, payload)).status).toBe(200);
    const detail = await webRequest("/api/admin/tasks/" + task.id + "/release-requirements", "GET", maintainer.session);
    expect((await detail.json<any>()).holds).toHaveLength(1);
    const publicDetail = await worker.fetch(new Request("https://rustkore.test/api/tasks/" + task.id), runtimeEnv);
    const publicText = await publicDetail.text();
    expect(publicText).not.toContain("Synthetic restricted fixture");
    expect(publicText).toContain('"state":"blocked"');
    expect(JSON.parse(publicText).releaseReasons).toContainEqual(expect.objectContaining({ type: "restricted", severity: "hard" }));
    await db.batch([
      db.prepare("INSERT INTO roadmap_feature_tasks(id,feature_id,task_id,scenario,linked_by,linked_at) VALUES(?,'networking.authentication',?,'actual',?,unixepoch())")
        .bind(crypto.randomUUID(), task.id, maintainer.collaboratorId),
      db.prepare("INSERT INTO architecture_work_links(id,element_id,task_id,created_by) VALUES(?,'protocol',?,?)")
        .bind(crypto.randomUUID(), task.id, maintainer.collaboratorId)
    ]);
    const roadmap = await (await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv)).json<any>();
    expect(roadmap.milestones.find((m: any) => m.id === "prototype").blockedFeatureCount).toBeGreaterThan(0);
    const features = await (await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?q=networking.authentication"), runtimeEnv)).json<any>();
    expect(features.features.find((f: any) => f.id === "networking.authentication").tasks).toContainEqual(expect.objectContaining({ id: task.id, state: "blocked" }));
    const model = await (await worker.fetch(new Request("https://rustkore.test/api/architecture/model"), runtimeEnv)).json<any>();
    expect(model.elements.find((e: any) => e.id === "protocol").blockedTaskCount).toBeGreaterThan(0);
    await db.batch([
      db.prepare("DELETE FROM roadmap_feature_tasks WHERE task_id=?").bind(task.id),
      db.prepare("DELETE FROM architecture_work_links WHERE task_id=?").bind(task.id)
    ]);

    expect((await webRequest("/api/admin/release-contracts", "POST", maintainer.session, {
      action: "create_contract", decisionId: "D01", closureKey: "test", contractVersion: "v1",
      contractRef: "test", reason: "Unauthorized contract change"
    })).status).toBe(403);
  });
  it("rejects a submission when a contract is revoked during GitHub verification", async () => {
    const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
    const session = await createWebSession(ownerId);
    const workerIdentity = await credential("Contract verification race", "collaborator", "contract-verification-race");
    await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
    const task = await addTask("Contract verification race " + crypto.randomUUID(), 100);
    const contract = { decisionId: "D04", closureKey: "audit-" + crypto.randomUUID(), contractVersion: "v1", reason: "Synthetic regression" };
    const contractEndpoint = "/api/admin/release-contracts";
    expect((await webRequest(contractEndpoint, "POST", session, { ...contract, action: "create_contract", contractRef: "fixture:contract" })).status).toBe(200);
    expect((await webRequest(contractEndpoint, "POST", session, { ...contract, action: "review_contract", state: "approved", expectedRevision: 1, evidenceRef: "fixture:review" })).status).toBe(200);
    expect((await webRequest("/api/admin/tasks/release-requirements", "POST", session, { ...contract, action: "add_requirement", taskId: task.id })).status).toBe(200);
    const claim = await tool(workerIdentity.token, "claim_task");
    expect(claim.output.task.id).toBe(task.id);
    let started!: () => void, resume!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; }), gate = new Promise<void>(resolve => { resume = resolve; });
    const delayedEnv = { ...runtimeEnv, github_api: { async fetch(request: Request) {
      if (new URL(request.url).pathname.includes("/commits/")) { started(); await gate; }
      return runtimeEnv.github_api.fetch(request);
    } } };
    const lease = { taskId: task.id, leaseId: claim.output.task.leaseId };
    const submission = tool(workerIdentity.token, "submit_task", { ...lease, commitSha: workerIdentity.commitSha, pullRequestUrl: workerIdentity.pullRequestUrl, summary: "Synthetic race" }, 1, delayedEnv);
    await entered;
    try {
      expect((await webRequest(contractEndpoint, "POST", session, { ...contract, action: "review_contract", state: "revoked", expectedRevision: 2 })).status).toBe(200);
    } finally { resume(); }
    expect((await submission).body.result.isError).toBe(true);
    expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n)).toBe(0);
    expect((await tool(workerIdentity.token, "heartbeat", lease)).output.stopRequested).toBe(true);
    await tool(workerIdentity.token, "release_task", lease);
    await db.prepare("UPDATE tasks SET priority=0 WHERE id=?").bind(task.id).run();
  });
  it("serializes a claim racing a new hard hold", async () => {
    const maintainer = await webMember("release-claim-race-" + crypto.randomUUID(), "Maintainers");
    const workerIdentity = await credential("Claim race fixture", "collaborator", "claim-race-fixture");
    await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
    const task = await addTask("Claim race " + crypto.randomUUID(), 100);
    const [claim, hold] = await Promise.all([
      tool(workerIdentity.token, "claim_task"),
      webRequest("/api/admin/tasks/release-requirements", "POST", maintainer.session, {
        action: "create_hold", taskId: task.id, kind: "operational", severity: "hard",
        visibility: "private", title: "Synthetic race hold", actionToResolve: "Verify", ownerRole: "maintainer", reason: "Regression"
      })
    ]);
    expect(hold.status).toBe(200);
    const reserved = claim.output.task;
    if (reserved?.id === task.id) {
      const heartbeat = await tool(workerIdentity.token, "heartbeat", { taskId: task.id, leaseId: reserved.leaseId });
      expect(heartbeat.output.stopRequested).toBe(true);
    }
    const eligible = await db.prepare("SELECT 1 FROM tasks t WHERE t.id=? AND " + taskClaimEligibleSql("t")).bind(task.id).first();
    expect(eligible).toBeNull();
    if (reserved) await tool(workerIdentity.token, "release_task", { taskId: reserved.id, leaseId: reserved.leaseId });
    await db.prepare("UPDATE tasks SET priority=0 WHERE id=?").bind(task.id).run();
  });
  it("stops a live lease and rejects submission until every hard hold is resolved", async () => {
    const maintainer = await webMember("release-race-" + crypto.randomUUID(), "Maintainers");
    const workerIdentity = await credential("Release lease fixture", "collaborator", "release-lease-fixture");
    await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
    const task = await addTask("Release lease regression " + crypto.randomUUID(), 100);
    const claim = await tool(workerIdentity.token, "claim_task");
    expect(claim.output.task.id).toBe(task.id);
    const endpoint = "/api/admin/tasks/release-requirements";
    const hold = async () => {
      const response = await webRequest(endpoint, "POST", maintainer.session, {
        action: "create_hold", taskId: task.id, kind: "verification", severity: "hard",
        visibility: "private", title: "Synthetic hold", actionToResolve: "Verify", ownerRole: "maintainer", reason: "Regression"
      });
      expect(response.status).toBe(200);
      return (await response.json<any>()).key as string;
    };
    const [first, second] = await Promise.all([hold(), hold()]);
    const lease = { taskId: task.id, leaseId: claim.output.task.leaseId };
    expect((await tool(workerIdentity.token, "heartbeat", lease)).output.stopRequested).toBe(true);
    const submission = { ...lease, commitSha: workerIdentity.commitSha, pullRequestUrl: workerIdentity.pullRequestUrl, summary: "Synthetic" };
    expect((await tool(workerIdentity.token, "submit_task", submission)).body.result.isError).toBe(true);
    const resolve = async (holdId: string) => {
      const response = await webRequest(endpoint, "POST", maintainer.session, { action: "resolve_hold", holdId, expectedRevision: 1, evidenceRef: "fixture:verified", reason: "Regression" });
      expect(response.status).toBe(200);
    };
    await resolve(first);
    expect((await tool(workerIdentity.token, "heartbeat", lease)).output.stopRequested).toBe(true);
    await resolve(second);
    expect((await tool(workerIdentity.token, "heartbeat", lease)).output.stopRequested).toBeUndefined();
    expect((await tool(workerIdentity.token, "release_task", lease)).output.released).toBe(true);
    await db.prepare("UPDATE tasks SET priority=0 WHERE id=?").bind(task.id).run();
  });
	it("keeps formal deliberation dormant and serves an admin-maintained public question index", async () => {
		const staleQuestions = await db.prepare("SELECT id FROM architecture_decisions WHERE title='Question index test'").all<any>();
		for (const row of staleQuestions.results) await db.batch([db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(row.id),db.prepare("DELETE FROM architecture_work_links WHERE decision_id=?").bind(row.id),db.prepare("DELETE FROM architecture_decision_elements WHERE decision_id=?").bind(row.id),db.prepare("DELETE FROM decision_identity_associations WHERE decision_id=?").bind(row.id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(row.id)]);
		const disabled = { ...runtimeEnv, ARCHITECTURE_DELIBERATION_ENABLED: "false" };
		expect((await worker.fetch(new Request("https://rustkore.test/api/architecture/decisions"), disabled as any)).status).toBe(410);
		expect((await worker.fetch(new Request("https://rustkore.test/api/architecture/decisions/D04/comments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "disabled" }) }), disabled as any)).status).toBe(410);
		const stranger = await webMember("architecture-question-stranger");
		expect((await webRequest("/api/architecture/questions", "POST", stranger.session, { title: "No", description: "No", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385" })).status).toBe(403);
		const maintainer = await webMember("architecture-question-maintainer", "Maintainers");
		expect((await webRequest("/api/architecture/questions", "POST", maintainer.session, { title: "Wrong Discord server", description: "Reject this unrelated server topic", discordTopicUrl: "https://discord.com/channels/1578496950393639106/1580297512810717385" })).status).toBe(400);
		expect((await webRequest("/api/architecture/questions", "POST", maintainer.session, { title: "No English copy", description: "Must not become public without editorial approval." })).status).toBe(400);
		const created = await webRequest("/api/architecture/questions", "POST", maintainer.session, approvedQuestionPayload({ title: "Question index test", description: "A short public question summary.", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "open" }));
		expect(created.status).toBe(201);
		const record = await responseJson<any>(created);
		await db.prepare("INSERT INTO decision_identity_associations(canonical_id,decision_id,source_digest,created_by) VALUES('D98',?,?,?)").bind(record.id,"x".repeat(64),maintainer.collaboratorId).run();
		expect(await db.prepare("SELECT approval_state AS state,authorization_reference AS reference FROM discord_architecture_publication_copies c JOIN discord_architecture_publication_review_history h ON h.decision_id=c.decision_id AND h.action='approved' WHERE c.decision_id=?").bind(record.id).first<any>()).toMatchObject({state:"approved",reference:"Approved synthetic test fixture"});
		// Anonymous readers can reach the official question without seeing private editorial records.
		const anonymousQuestions = await responseJson<any>(await worker.fetch(new Request("https://rustkore.test/api/architecture/questions"), runtimeEnv as any));
		expect(anonymousQuestions.questions).toContainEqual(expect.objectContaining({ id: record.id, canonicalId: "D98", state: "open" }));
		const anonymousModel = await responseJson<any>(await worker.fetch(new Request("https://rustkore.test/api/architecture/model"), runtimeEnv as any));
		expect(JSON.stringify(anonymousModel)).not.toContain(record.id);
		const publicList = await responseJson<any>(await webRequest("/api/architecture/questions", "GET", stranger.session));
		expect(publicList.questions).toContainEqual(expect.objectContaining({ id: record.id, state: "open", components: [{ id: "scheduler", name: "Scheduler" }] }));
		expect(JSON.stringify(publicList)).not.toContain("alternatives");
		const privateId = `private-question-${crypto.randomUUID()}`;
		await db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,visibility,question_state) VALUES(?,?,'C',?,'private','open')").bind(privateId,"Private editorial review fixture","Review-only context; not published.").run();
		await db.prepare("INSERT INTO decision_identity_associations(canonical_id,decision_id,source_digest,created_by) VALUES('D99',?,?,?)").bind(privateId,"y".repeat(64),maintainer.collaboratorId).run();
		expect((await worker.fetch(new Request(`https://rustkore.test/api/architecture/questions/${privateId}`), runtimeEnv as any)).status).toBe(404);
		expect((await responseJson<any>(await webRequest("/api/architecture/questions", "GET", stranger.session))).questions.some((question: any) => question.id === privateId)).toBe(false);
		const anonymousAfterPrivateInsert = await responseJson<any>(await worker.fetch(new Request("https://rustkore.test/api/architecture/questions"), runtimeEnv as any));
		expect(anonymousAfterPrivateInsert.questions.some((question: any) => question.canonicalId === "D99")).toBe(false);
		const reviewer = await webMember("architecture-question-reviewer", "Maintainers");
		expect((await responseJson<any>(await webRequest("/api/architecture/questions", "GET", reviewer.session))).questions).toContainEqual(expect.objectContaining({ id: privateId, canonicalId: "D99", state: "open" }));
		expect((await webRequest(`/api/architecture/questions/${record.id}`, "PATCH", maintainer.session, { expectedRevision: record.revision, title: "Question index test", description: "A short public question summary.", state: "open", visibility: "private" })).status).toBe(409);
		expect((await db.prepare("SELECT visibility FROM architecture_decisions WHERE id=?").bind(record.id).first<any>()).visibility).toBe("public");
		const closed = await webRequest(`/api/architecture/questions/${record.id}`, "PATCH", maintainer.session, { expectedRevision: record.revision, title: "Question index test", description: "A short public question summary.", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "closed", conclusion: "Recorded manually after Discord discussion." });
		expect(closed.status).toBe(200);
		expect((await responseJson<any>(await webRequest("/api/architecture/questions", "GET", stranger.session))).questions).toContainEqual(expect.objectContaining({ id: record.id, state: "closed", conclusion: "Recorded manually after Discord discussion." }));
		await db.batch([db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_work_links WHERE decision_id=?").bind(record.id),db.prepare("DELETE FROM architecture_decision_elements WHERE decision_id=?").bind(record.id),db.prepare("DELETE FROM decision_identity_associations WHERE decision_id IN (?,?)").bind(record.id,privateId),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?)").bind(record.id,privateId)]);
	});

	it("applies question edits and associations atomically across stale revisions and session expiry", async () => {
		const maintainer = await webMember(`architecture-question-atomic-${crypto.randomUUID().slice(0,8)}`, "Maintainers"), suffix = crypto.randomUUID(), title = `Atomic question ${suffix}`;
		const maintainerSessionHash = String((await db.prepare("SELECT session_hash FROM web_sessions WHERE collaborator_id=? ORDER BY created_at DESC LIMIT 1").bind(maintainer.collaboratorId).first<any>()).session_hash);
		const taskA = `question-task-a-${suffix}`, taskB = `question-task-b-${suffix}`;
		await db.batch([
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES(?,?,?,'tested',?,unixepoch(),unixepoch())").bind(taskA, `${title} task A`, "synthetic question association", maintainer.collaboratorId),
			db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES(?,?,?,'tested',?,unixepoch(),unixepoch())").bind(taskB, `${title} task B`, "synthetic question association", maintainer.collaboratorId),
		]);
		const modelRevision = async () => Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value);
		const associations = async (id: string) => ({
			components: (await db.prepare("SELECT element_id FROM architecture_decision_elements WHERE decision_id=? ORDER BY element_id").bind(id).all<any>()).results.map((row: any) => row.element_id),
			tasks: (await db.prepare("SELECT task_id FROM architecture_work_links WHERE decision_id=? AND link_kind='tracks' ORDER BY task_id").bind(id).all<any>()).results.map((row: any) => row.task_id),
		});
		const historyCount = async (id: string) => Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND operation IN ('question_recorded','question_updated')").bind(id).first<any>()).count);
		let id = "", expiryTrigger = "", posted: Response | undefined;
		try {
			const created = await webRequest("/api/architecture/questions", "POST", maintainer.session, approvedQuestionPayload({ title, description: "Atomic update regression fixture", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [taskA], state: "open" }));
			expect(created.status, await created.clone().text()).toBe(201);
			const record = await responseJson<any>(created); id = record.id;
			const firstModelRevision = await modelRevision(), firstHistoryCount = await historyCount(id);
			const accepted = await webRequest(`/api/architecture/questions/${id}`, "PATCH", maintainer.session, { expectedRevision: record.revision, title: `${title} updated`, description: "First update wins", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["protocol"], taskIds: [taskA, taskB], state: "open", conclusion: "" });
			expect(accepted.status, await accepted.clone().text()).toBe(200);
			expect(await associations(id)).toEqual({ components: ["protocol"], tasks: [taskA, taskB] });
			const acceptedHistoryCount = await historyCount(id), acceptedModelRevision = await modelRevision();
			expect(acceptedHistoryCount).toBe(firstHistoryCount + 1);
			expect(acceptedModelRevision).toBe(firstModelRevision + 1);

			const stale = await webRequest(`/api/architecture/questions/${id}`, "PATCH", maintainer.session, { expectedRevision: record.revision, title: `${title} stale`, description: "Must not apply", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "open", conclusion: "" });
			expect(stale.status).toBe(409);
			expect(await db.prepare("SELECT title,revision FROM architecture_decisions WHERE id=?").bind(id).first<any>()).toMatchObject({ title: `${title} updated`, revision: 2 });
			expect(await associations(id)).toEqual({ components: ["protocol"], tasks: [taskA, taskB] });
			expect(await historyCount(id)).toBe(acceptedHistoryCount);
			expect(await modelRevision()).toBe(acceptedModelRevision);

			const duplicateLinks = await webRequest(`/api/architecture/questions/${id}`, "PATCH", maintainer.session, { expectedRevision: 2, title: `${title} deduplicated`, description: "Duplicate inputs collapse to unique associations", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["protocol", "protocol"], taskIds: [taskA, taskA, taskB], state: "open", conclusion: "" });
			expect(duplicateLinks.status, await duplicateLinks.clone().text()).toBe(200);
			expect(await associations(id)).toEqual({ components: ["protocol"], tasks: [taskA, taskB] });
			const beforeExpiryHistoryCount = await historyCount(id), beforeExpiryModelRevision = await modelRevision();
			expect(beforeExpiryHistoryCount).toBe(acceptedHistoryCount + 1);

			expiryTrigger = `expire_question_session_${suffix.replaceAll("-", "")}`;
			await db.prepare(`CREATE TRIGGER ${expiryTrigger} AFTER UPDATE OF revision ON architecture_decisions WHEN OLD.id='${id}' AND NEW.revision=4 BEGIN UPDATE web_sessions SET expires_at=0 WHERE session_hash='${maintainerSessionHash}'; END`).run();
			const expired = await webRequest(`/api/architecture/questions/${id}`, "PATCH", maintainer.session, { expectedRevision: 3, title: `${title} expired`, description: "Must roll back after in-batch session expiry", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "open", conclusion: "" });
			expect(expired.status).toBe(409);
			expect(await db.prepare("SELECT title,revision FROM architecture_decisions WHERE id=?").bind(id).first<any>()).toMatchObject({ title: `${title} deduplicated`, revision: 3 });
			expect(await associations(id)).toEqual({ components: ["protocol"], tasks: [taskA, taskB] });
			expect(await historyCount(id)).toBe(beforeExpiryHistoryCount);
			expect(await modelRevision()).toBe(beforeExpiryModelRevision);

			const suspensionTrigger = `suspend_question_writer_${suffix.replaceAll("-", "")}`;
			await db.prepare(`CREATE TRIGGER ${suspensionTrigger} AFTER UPDATE OF revision ON architecture_decisions WHEN OLD.id='${id}' AND NEW.revision=4 BEGIN UPDATE collaborators SET suspended_at=unixepoch() WHERE id='${maintainer.collaboratorId}'; END`).run();
			let suspended: Response;
			try { suspended = await webRequest(`/api/architecture/questions/${id}`, "PATCH", maintainer.session, { expectedRevision: 3, title: `${title} suspended`, description: "Must roll back after in-batch suspension", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "open", conclusion: "" }); }
			finally { await db.prepare(`DROP TRIGGER IF EXISTS ${suspensionTrigger}`).run(); }
			expect(suspended.status).toBe(409);
			expect(await db.prepare("SELECT title,revision FROM architecture_decisions WHERE id=?").bind(id).first<any>()).toMatchObject({ title: `${title} deduplicated`, revision: 3 });
			expect(await associations(id)).toEqual({ components: ["protocol"], tasks: [taskA, taskB] });
			expect(await historyCount(id)).toBe(beforeExpiryHistoryCount);
			expect(await modelRevision()).toBe(beforeExpiryModelRevision);
		} finally {
			if (expiryTrigger) await db.prepare(`DROP TRIGGER IF EXISTS ${expiryTrigger}`).run();
			if (id) await db.batch([db.prepare("DELETE FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(id),db.prepare("DELETE FROM architecture_decision_elements WHERE decision_id=?").bind(id),db.prepare("DELETE FROM architecture_work_links WHERE decision_id=?").bind(id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)]);
			await db.batch([db.prepare("DELETE FROM tasks WHERE id IN (?,?)").bind(taskA,taskB)]);
		}

		const postAuthor = await webMember(`architecture-question-post-expiry-${crypto.randomUUID().slice(0,8)}`, "Maintainers"), postTitle = `Expired POST question ${crypto.randomUUID()}`, postTrigger = `expire_question_post_${crypto.randomUUID().replaceAll("-", "")}`;
		const postSessionHash = String((await db.prepare("SELECT session_hash FROM web_sessions WHERE collaborator_id=? ORDER BY created_at DESC LIMIT 1").bind(postAuthor.collaboratorId).first<any>()).session_hash);
		const beforePostModelRevision = await modelRevision();
		await db.prepare(`CREATE TRIGGER ${postTrigger} AFTER INSERT ON architecture_decisions WHEN NEW.title='${postTitle.replaceAll("'", "''")}' BEGIN UPDATE web_sessions SET expires_at=0 WHERE session_hash='${postSessionHash}'; END`).run();
		try {
			posted = await webRequest("/api/architecture/questions", "POST", postAuthor.session, approvedQuestionPayload({ title: postTitle, description: "POST rollback regression fixture", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1580297512810717385", componentIds: ["scheduler"], taskIds: [], state: "open" }));
		} finally { await db.prepare(`DROP TRIGGER IF EXISTS ${postTrigger}`).run(); }
		expect(posted!.status).toBe(409);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decisions WHERE title=?").bind(postTitle).first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE json_extract(snapshot_json,'$.title')=?").bind(postTitle).first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decision_elements de JOIN architecture_decisions d ON d.id=de.decision_id WHERE d.title=?").bind(postTitle).first<any>()).count)).toBe(0);
		expect(await modelRevision()).toBe(beforePostModelRevision);
	});
	it("keeps official architecture discussions local and never synchronizes Discord comments", async () => {
		const author = await webMember(`architecture-local-comments-${crypto.randomUUID().slice(0, 8)}`);
		const staleDiscussions = await db.prepare("SELECT id FROM architecture_decisions WHERE title LIKE 'Local discussion %'").all<any>();
		for (const stale of staleDiscussions.results) await db.batch([db.prepare("DELETE FROM architecture_comment_history WHERE comment_id IN (SELECT id FROM architecture_comments WHERE decision_id=?)").bind(stale.id), db.prepare("DELETE FROM architecture_comments WHERE decision_id=?").bind(stale.id), db.prepare("DELETE FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(stale.id), db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(stale.id)]);
		const envWithLegacyFlags = { ...runtimeEnv, ARCHITECTURE_DELIBERATION_ENABLED: "true", M4_COMMENT_SYNC_ENABLED: "true", DISCORD_EVENT_DELIVERY_ENABLED: "false" };
		const created = await webRequest("/api/architecture/decisions", "POST", author.session, { title: `Local discussion ${crypto.randomUUID()}`, problem: "The RustKore-DEV discussion remains canonical on the platform", visibility: "public" }, envWithLegacyFlags);
		expect(created.status, await created.clone().text()).toBe(201);
		const decision = await created.json<any>();
		const posted = await webRequest(`/api/architecture/decisions/${decision.id}/comments`, "POST", author.session, { body: "This comment belongs only to RustKore-DEV", kind: "note" }, envWithLegacyFlags);
		expect(posted.status, await posted.clone().text()).toBe(201);
		const comment = await posted.json<any>();
		const detail = await responseJson<any>(await webRequest(`/api/architecture/decisions/${decision.id}`, "GET", author.session, undefined, envWithLegacyFlags));
		expect(detail.commentSyncEnabled).toBeUndefined();
		expect(detail.decision.comments).toContainEqual(expect.objectContaining({ id: comment.id, body: "This comment belongs only to RustKore-DEV", revision: 1 }));
		expect(detail.decision.comments[0].syncState).toBeUndefined();
		const edited = await webRequest(`/api/architecture/decisions/${decision.id}/comments/${comment.id}`, "PATCH", author.session, { body: "Edited locally on RustKore-DEV", expectedRevision: 1 }, envWithLegacyFlags);
		expect(edited.status, await edited.clone().text()).toBe(200);
		expect(await edited.json<any>()).toMatchObject({ ok: true, revision: 2 });
		expect((await webRequest(`/api/architecture/decisions/${decision.id}/comments/${comment.id}`, "PATCH", author.session, { body: "Stale edit", expectedRevision: 1 }, envWithLegacyFlags)).status).toBe(409);
		const deleted = await webRequest(`/api/architecture/decisions/${decision.id}/comments/${comment.id}`, "DELETE", author.session, { expectedRevision: 2 }, envWithLegacyFlags);
		expect(deleted.status, await deleted.clone().text()).toBe(200);
		expect(await deleted.json<any>()).toMatchObject({ ok: true, revision: 3 });
		expect((await webRequest(`/api/architecture/decisions/${decision.id}`, "GET", author.session, undefined, envWithLegacyFlags)).status).toBe(200);
		for (const table of ["discord_comment_sync", "discord_comment_outbox", "discord_comment_lifecycle_outbox"]) {
			expect(Number((await db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE comment_id=?`).bind(comment.id).first<any>()).count), table).toBe(0);
		}
		const path = "/api/internal/discord/comments/events", secret = "synthetic-retired-m4-secret-with-more-than-32-bytes", timestamp = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomUUID();
		const legacyEvent = { messageId: String(800_000_000_000_000_101n), guildId: "1578496950393639105", forumChannelId: "1578604747609481287", threadId: String(800_000_000_000_000_102n), authorDiscordId: String(800_000_000_000_000_103n), content: "must not be imported", createdAt: new Date().toISOString(), kind: "message_create", textOnly: true, bot: false, webhook: false };
		const bodyText = JSON.stringify(legacyEvent), signedText = `rk-m4-v1\nPOST\n${path}\n${timestamp}\n${nonce}\n${bodyText}`;
		const hmacKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
		const signature = [...new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(signedText)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
		const internalDiscordComment = await worker.fetch(new Request(`https://rustkore.test${path}`, { method: "POST", headers: { "content-type": "application/json", "x-rk-timestamp": timestamp, "x-rk-nonce": nonce, "x-rk-signature": signature }, body: bodyText }), { ...envWithLegacyFlags, DISCORD_SYNC_HMAC_SECRET: secret, DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: "1578604747609481287" } as any);
		expect(internalDiscordComment.status).toBe(401);
		const legacyRequests: string[] = [];
		await worker.scheduled({} as any, { ...envWithLegacyFlags, M4_COMMENT_SYNC_ENABLED: "true", discord_api: { async fetch(request: Request) { legacyRequests.push(request.url); return Response.json({}); } } } as any);
		expect(legacyRequests).toEqual([]);
		await db.batch([db.prepare("DELETE FROM architecture_comment_history WHERE comment_id=?").bind(comment.id), db.prepare("DELETE FROM architecture_comments WHERE id=?").bind(comment.id), db.prepare("DELETE FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(decision.id), db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(decision.id)]);
	});

	it("rolls back decision creation and history if the session expires inside the batch", async () => {
		const author=await webMember("architecture-create-session-expiry");
		for(const visibility of ["private","public"] as const){
			const session=await createWebSession(author.collaboratorId),title=`Session expires during ${visibility} decision ${crypto.randomUUID()}`;
			const triggerName=`expire_${visibility}_decision_session`;
			await db.prepare(`CREATE TRIGGER ${triggerName} AFTER INSERT ON architecture_decisions WHEN NEW.title='${title.replaceAll("'","''")}' BEGIN UPDATE web_sessions SET expires_at=0 WHERE collaborator_id='${author.collaboratorId}'; END`).run();
			let failed:Response;
			try { failed=await webRequest("/api/architecture/decisions","POST",session,{title,problem:"The session expires before history insertion",visibility,alternatives:[{title:"Option"}]},{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"}); }
			finally { await db.prepare(`DROP TRIGGER ${triggerName}`).run(); }
			expect(failed!.status).toBe(409);
			expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decisions WHERE title=?").bind(title).first<any>()).count)).toBe(0);
			expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE json_extract(snapshot_json,'$.title')=?").bind(title).first<any>()).count)).toBe(0);
		}
	});

	it("serves the selected C4 baseline from D1 with the original public decision identifiers", async () => {
		const model = await responseJson<any>(await request("/api/architecture/model", "GET"));
		const decisions = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		expect(model.elements).toHaveLength(26); expect(model.relationships).toHaveLength(35);
		expect(model.elements.find((element: any) => element.id === "desktop-application")).toMatchObject({ definitionState: "proposed", implementationState: "not implemented" });
		expect(model.elements.find((element: any) => element.id === "desktop-visual-world")).toMatchObject({ definitionState: "future", implementationState: "not implemented" });
		for (const element of model.elements) for (const field of ["name", "description", "responsibilities", "excludes", "contracts"]) expectSourceMatchedPublicTranslation("element", element.id, field, element[field]);
		for (const relationship of model.relationships) for (const field of ["label", "meaning"]) expectSourceMatchedPublicTranslation("relationship", relationship.id, field, relationship[field]);
		const baselineDecisions = decisions.decisions.filter((decision: any) => /^D\d+$/.test(decision.id));
		expect(baselineDecisions.map((decision: any) => decision.id).sort()).toEqual(["D04", "D06", "D07", "D14", "D49", "D50", "D51", "D52", "D53", "D54", "D55", "D56"].sort());
		for (const decision of baselineDecisions) {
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
		expect(model.elements.filter((element: any) => element.level === "C3")).toHaveLength(20);
		expect(model.relationships.find((relationship: any) => relationship.id === "runtime-transport")).toMatchObject({ fromId: "session-runtime", toId: "transport-protocol", kind: "contract" });
		expect(model.relationships.find((relationship: any) => relationship.id === "runtime-protocol")).toMatchObject({ fromId: "session-runtime", toId: "protocol", kind: "contract" });
		expect(model.relationships.find((relationship: any) => relationship.id === "transport-state")).toMatchObject({ fromId: "protocol", toId: "world-state", kind: "operational" });
		expect(model.relationships.find((relationship: any) => relationship.id === "transport-protocol-inbound")).toMatchObject({ fromId: "transport-protocol", toId: "protocol" });
		expect(model.relationships.find((relationship: any) => relationship.id === "protocol-transport-outbound")).toMatchObject({ fromId: "protocol", toId: "transport-protocol" });
		expect(model.relationships.find((relationship: any) => relationship.id === "navigation-execution")).toMatchObject({ fromId: "scheduler", toId: "navigation" });
		expect(model.relationships.find((relationship: any) => relationship.id === "navigation-progress")).toMatchObject({ fromId: "navigation", toId: "scheduler" });
		for (const relationship of model.relationships) { expect(model.elements.some((element: any) => element.id === relationship.fromId)).toBe(true); expect(model.elements.some((element: any) => element.id === relationship.toId)).toBe(true); }
		expect(decisions.decisions.filter((decision: any) => /^D\d+$/.test(decision.id)).map((decision: any) => decision.id)).toEqual(["D04","D06","D07","D14","D49","D50","D51","D52","D53","D54","D55","D56"]);
		expect(decisions.decisions.find((decision: any) => decision.id === "D04").alternatives.map((alternative: any) => alternative.name)).toEqual(["Fixed tick","Pure events","Hybrid"]);
	});

	it("creates and preserves private proposals without exposing their content or links", async () => {
		const requestWithDiscord=(path:string,method:string,session:any,body?:unknown)=>webRequest(path,method,session,body,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
		const author = await webMember("architecture-private-author"), reviewer = await webMember("architecture-private-reviewer", "Maintainers"), other = await webMember("architecture-private-other");
		const marker = "synthetic-private-proposal-sentinel-7f4c";
		const publicBefore = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		const publicBaseline = publicBefore.decisions.filter((decision: any) => /^D\d+$/.test(decision.id)); expect(publicBaseline).toHaveLength(12);
		const firstBody = { title: `Synthetic proposal ${marker}`, class: "C", problem: `Synthetic question ${marker}`, motivation: "Synthetic test content", recommendation: `Synthetic recommendation ${marker}`, evidence: [`Synthetic evidence ${marker}`], visibility: "private", elementIds: ["protocol"], alternatives: [{ title: "Synthetic alternative", advantages: ["Synthetic advantage"], disadvantages: ["Synthetic disadvantage"], tradeoffs: ["Synthetic trade-off"] }] };
		const noSession = await request("/api/architecture/decisions", "POST", undefined, firstBody); expect(noSession.status).toBe(403);
		const invalidVisibility = await requestWithDiscord("/api/architecture/decisions", "POST", author.session, { title: "Invalid visibility", problem: "Must not become public", visibility: "secret" }); expect(invalidVisibility.status).toBe(400);
		const firstResponse = await requestWithDiscord("/api/architecture/decisions", "POST", author.session, firstBody); expect(firstResponse.status).toBe(201);
		const first = await responseJson<any>(firstResponse);
		expect(await db.prepare("SELECT id FROM discord_event_outbox WHERE entity_id=?").bind(first.id).first<any>()).toBeNull();
		const secondResponse = await requestWithDiscord("/api/architecture/decisions", "POST", author.session, { title: "Second synthetic private proposal", problem: "Synthetic linked question" }); expect(secondResponse.status).toBe(201);
		const second = await responseJson<any>(secondResponse);
		await db.prepare("INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES(?,?,'related')").bind(first.id, second.id).run();
		const detailBefore = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "GET", author.session));
		expect(detailBefore.decision.visibility).toBe("private"); expect(detailBefore.decision.status).toBe("draft");
		expect(detailBefore.decision.elementIds).toContain("protocol"); expect(detailBefore.decision.related.map((link: any) => link.id)).toContain(second.id);
		expect(detailBefore.decision.evidence).toContain(`Synthetic evidence ${marker}`);
		const privateComment = `Synthetic private comment ${marker}`;
		expect((await requestWithDiscord(`/api/architecture/decisions/${first.id}/comments`, "POST", author.session, { body: privateComment })).status).toBe(201);
		const reviewerView = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "GET", reviewer.session));
		expect(reviewerView.decision.comments.map((comment: any) => comment.body)).toContain(privateComment);
		const privateHistory = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}/history`, "GET", author.session));
		expect(JSON.stringify(privateHistory)).toContain(marker);
		expect((await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "GET", other.session)).status).toBe(404);
		const publicList = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		const publicModel = await responseJson<any>(await request("/api/architecture/model", "GET"));
		expect(publicList.decisions.filter((decision: any) => /^D\d+$/.test(decision.id))).toHaveLength(12); expect(JSON.stringify(publicList)).not.toContain(marker); expect(JSON.stringify(publicList)).not.toContain(first.id); expect(JSON.stringify(publicList)).not.toContain(second.id);
		expect(JSON.stringify(publicModel)).not.toContain(marker); expect(JSON.stringify(publicModel)).not.toContain(first.id); expect(JSON.stringify(publicModel)).not.toContain(second.id);
		expect((await request(`/api/architecture/decisions/${first.id}`, "GET")).status).toBe(404);
		expect((await request(`/api/architecture/decisions/${first.id}/history`, "GET")).status).toBe(404);

		const redacted = await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "PATCH", author.session, { expectedRevision: reviewerView.decision.revision, title: "Synthetic proposal after review", problem: "Synthetic question without private marker", recommendation: "Synthetic recommendation without private marker", evidence: ["Synthetic evidence without private marker"] }); expect(redacted.status).toBe(200);
		const beforePublish = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "GET", author.session));
		const published = await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "PATCH", author.session, { expectedRevision: beforePublish.decision.revision, status: "discussion" }); expect(published.status).toBe(200);
		const publishEvent=await db.prepare("SELECT source_history_id AS sourceHistoryId,notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=?").bind(first.id).first<any>();expect(publishEvent).toMatchObject({notificationRequired:0});expect(publishEvent.sourceHistoryId).toBeTruthy();
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id=?").bind(first.id).first<any>()).count)).toBe(1);
		const publicDetail = await responseJson<any>(await request(`/api/architecture/decisions/${first.id}`, "GET"));
		expect(publicDetail.decision.visibility).toBe("public"); expect(publicDetail.decision.status).toBe("discussion");
		expect(publicDetail.decision.related).toEqual([]); expect(publicDetail.decision.comments).toEqual([]);
		expect(JSON.stringify(publicDetail)).not.toContain(privateComment); expect(JSON.stringify(publicDetail)).not.toContain(marker);
		const publicHistory = await responseJson<any>(await request(`/api/architecture/decisions/${first.id}/history`, "GET"));
		expect(JSON.stringify(publicHistory)).not.toContain(marker); expect(publicHistory.history.map((event: any) => event.operation)).toEqual(["published"]);
		const authorHistoryAfterPublish = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}/history`, "GET", author.session));
		const reviewerHistoryAfterPublish = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${first.id}/history`, "GET", reviewer.session));
		expect(JSON.stringify(authorHistoryAfterPublish)).toContain(marker); expect(JSON.stringify(reviewerHistoryAfterPublish)).toContain(marker);
		const unauthorizedEdit = await requestWithDiscord(`/api/architecture/decisions/${first.id}`, "PATCH", other.session, { expectedRevision: publicDetail.decision.revision, title: "Unauthorized replacement" });
		expect(unauthorizedEdit.status).toBe(403);
		const publicAfter = await responseJson<any>(await request("/api/architecture/decisions", "GET"));
		const publicModelAfter = await responseJson<any>(await request("/api/architecture/model", "GET"));
		expect(JSON.stringify(publicAfter)).not.toContain(marker); expect(JSON.stringify(publicModelAfter)).not.toContain(marker); expect(publicAfter.decisions).toHaveLength(publicBefore.decisions.length + 1); expect(publicAfter.decisions.find((decision: any) => decision.id === first.id).commentCount).toBe(0);
		expect(publicAfter.decisions.some((decision: any) => decision.id === second.id)).toBe(false);
		const stillPrivate = await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${second.id}`, "GET", author.session));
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
		const requestWithDiscord=(path:string,method:string,session:any,body?:unknown)=>webRequest(path,method,session,body,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
		const contributor=await webMember("architecture-proposer"),discussant=await webMember("architecture-discussant"),maintainer=await webMember("architecture-reviewer","Maintainers");
		const created=await responseJson<any>(await requestWithDiscord("/api/architecture/decisions","POST",contributor.session,{title:"Scheduler evaluation fixture",problem:"Choose an evaluation model",motivation:"Synthetic local validation",alternatives:[{title:"Hybrid",advantages:["Bounded work"],disadvantages:["More policy"],tradeoffs:["Timers plus events"]}],elementIds:["scheduler"]}));
		expect(await db.prepare("SELECT id FROM discord_event_outbox WHERE entity_id=?").bind(created.id).first<any>()).toBeNull();
		const detailBefore=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		await requestWithDiscord(`/api/architecture/decisions/${created.id}/comments`,"POST",contributor.session,{body:"We need burst and idle measurements."});
		const publication=await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"PATCH",contributor.session,{expectedRevision:detailBefore.decision.revision,status:"discussion"});expect(publication.status).toBe(200);
		const initialEvent=await db.prepare("SELECT source_history_id AS sourceHistoryId,notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=?").bind(created.id).first<any>();expect(initialEvent).toMatchObject({notificationRequired:0});expect(initialEvent.sourceHistoryId).toBeTruthy();
		const beforeAlternative=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		const historyBeforeAlternative=await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>();
		const addAlternative=await requestWithDiscord(`/api/architecture/decisions/${created.id}/alternatives`,"POST",discussant.session,{expectedRevision:beforeAlternative.decision.revision,title:"Fixed tick",advantages:["Predictable cadence"]});
		expect(addAlternative.status).toBe(201);
		const addedAlternative=await responseJson<any>(addAlternative);
		expect(addedAlternative.revision).toBe(beforeAlternative.decision.revision+1);
		const afterAlternative=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",contributor.session));
		expect(afterAlternative.decision.revision).toBe(addedAlternative.revision);
		expect(afterAlternative.decision.alternatives.some((entry:any)=>entry.id===addedAlternative.id&&entry.name==="Fixed tick")).toBe(true);
		const historyAfterAlternative=await db.prepare("SELECT COUNT(*) AS count,MAX(actor_id) AS actorId FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND operation='alternative_added'").bind(created.id).first<any>();
		expect(Number(historyAfterAlternative.count)).toBe(1);expect(historyAfterAlternative.actorId).toBe(discussant.collaboratorId);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(created.id).first<any>()).count)).toBe(Number(historyBeforeAlternative.count)+1);
		const silentEvent=await db.prepare("SELECT notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision DESC LIMIT 1").bind(created.id).first<any>();expect(silentEvent.notificationRequired).toBe(0);
		const detail=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",maintainer.session));
		const alternative=detail.decision.alternatives.find((entry:any)=>entry.name==="Hybrid");
		const denied=await requestWithDiscord(`/api/architecture/decisions/${created.id}/approve`,"POST",contributor.session,{expectedRevision:detail.decision.revision,alternativeId:alternative.id,conclusion:"Not authorized",changes:{elements:[],relationships:[]}});expect(denied.status).toBe(403);
		const approval=await requestWithDiscord(`/api/architecture/decisions/${created.id}/approve`,"POST",maintainer.session,{expectedRevision:detail.decision.revision,alternativeId:alternative.id,conclusion:"Select the hybrid approach for this synthetic test.",changes:{elements:[{op:"add",element:{id:"architecture-test-component",name:"Architecture test component",type:"component",parentId:"cli-container",description:"Synthetic local test component",responsibilities:["Exercise the architecture change flow."],boundaries:["Not production architecture."]}}],relationships:[{op:"add",relationship:{id:"architecture-test-relation",sourceId:"scheduler",targetId:"architecture-test-component",kind:"structural",purpose:"Coordinates test behavior",meaning:"The scheduler delegates bounded work."}}]}});expect(approval.status, await approval.clone().text()).toBe(200);
		const approvalEvent=await db.prepare("SELECT notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision DESC LIMIT 1").bind(created.id).first<any>();expect(approvalEvent.notificationRequired).toBe(1);
		const approved=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",maintainer.session));expect(approved.decision.workflowStatus).toBe("approved");expect(approved.decision.frozen_snapshot_json).toContain("Select the hybrid approach");
		const applied=await requestWithDiscord(`/api/architecture/decisions/${created.id}/apply`,"POST",maintainer.session,{expectedModelRevision:approved.decision.expectedModelRevision});expect(applied.status).toBe(200);
		const appliedEvent=await db.prepare("SELECT source_history_id AS sourceHistoryId,notification_required AS notificationRequired FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision DESC LIMIT 1").bind(created.id).first<any>();expect(appliedEvent.notificationRequired).toBe(1);expect((await db.prepare("SELECT entity_type,operation FROM architecture_history WHERE id=?").bind(appliedEvent.sourceHistoryId).first<any>())).toEqual({entity_type:"model",operation:"applied_decision"});
		expect((await requestWithDiscord(`/api/architecture/decisions/${created.id}/apply`,"POST",maintainer.session,{expectedModelRevision:approved.decision.expectedModelRevision})).status).toBe(409);
		const model=await responseJson<any>(await request("/api/architecture/model","GET"));expect(model.elements.some((entry:any)=>entry.id==="architecture-test-component")).toBe(true);expect(model.relationships.some((entry:any)=>entry.id==="architecture-test-relation")).toBe(true);
		const task=await requestWithDiscord(`/api/architecture/decisions/${created.id}/task`,"POST",maintainer.session,{title:"Implement the tested scheduler choice",description:"Synthetic local task",acceptanceCriteria:"Reviewed evidence is linked"});expect(task.status).toBe(201);
		expect((await requestWithDiscord(`/api/architecture/decisions/${created.id}/task`,"POST",maintainer.session,{title:"Duplicate",description:"Should not create",acceptanceCriteria:"No duplicate"})).status).toBe(409);
		const history=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}/history`,"GET",maintainer.session));expect(history.history.some((event:any)=>event.operation==="approved")).toBe(true);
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
		const requestWithDiscord=(path:string,method:string,session:any,body?:unknown)=>webRequest(path,method,session,body,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
		const contributor = await webMember("architecture-supersession-author"), maintainer = await webMember("architecture-supersession-reviewer", "Maintainers");
		const created = await responseJson<any>(await requestWithDiscord("/api/architecture/decisions", "POST", contributor.session, { title: "Approved synthetic decision", problem: "Exercise successor history", visibility: "public", alternatives: [{ title: "Retained approved approach" }] }));
		const decisionPath = "/api/architecture/decisions/" + created.id;
		const discussion = await responseJson<any>(await requestWithDiscord(decisionPath, "GET", contributor.session));
		const alternative = discussion.decision.alternatives[0];
		const approval = await requestWithDiscord(decisionPath + "/approve", "POST", maintainer.session, { expectedRevision: discussion.decision.revision, alternativeId: alternative.id, conclusion: "Keep this approved conclusion immutable.", changes: { elements: [], relationships: [] } });
		expect(approval.status).toBe(200);
		const approved = await responseJson<any>(await requestWithDiscord(decisionPath, "GET", maintainer.session));
		const snapshot = approved.decision.frozen_snapshot_json, hash = approved.decision.content_hash, conclusion = approved.decision.conclusion;
		const applied = await requestWithDiscord(decisionPath + "/apply", "POST", maintainer.session, { expectedModelRevision: approved.decision.expectedModelRevision });
		expect(applied.status).toBe(200);
		const task = await requestWithDiscord(decisionPath + "/task", "POST", maintainer.session, { title: "Preserved synthetic work", description: "Keep linked after supersession", acceptanceCriteria: "The approved work remains associated." });
		expect(task.status).toBe(201);
		const before = await db.prepare("SELECT applied_at AS appliedAt,applied_by AS appliedBy FROM architecture_changes WHERE decision_id=?").bind(created.id).first<any>();
		const workBefore = await db.prepare("SELECT COUNT(*) AS count FROM architecture_work_links WHERE decision_id=?").bind(created.id).first<any>();
		const modelRevisionBefore = Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1;
		const result = await requestWithDiscord(decisionPath + "/resolve", "POST", maintainer.session, { expectedRevision: approved.decision.revision, status: "superseded", supersededBy: "D06", conclusion: "A later public decision now carries this question." });
		expect(result.status).toBe(200);
		const outcomeEvent=await db.prepare("SELECT q.notification_required AS notificationRequired,h.operation FROM discord_event_outbox q JOIN architecture_history h ON h.id=q.source_history_id WHERE q.entity_id=? ORDER BY q.aggregate_revision DESC LIMIT 1").bind(created.id).first<any>();expect(outcomeEvent).toEqual({notificationRequired:1,operation:"superseded"});
		const after = await responseJson<any>(await requestWithDiscord(decisionPath, "GET", maintainer.session));
		expect(after.decision.workflowStatus).toBe("superseded"); expect(after.decision.superseded_by).toBe("D06");
		expect(after.decision.frozen_snapshot_json).toBe(snapshot); expect(after.decision.content_hash).toBe(hash); expect(after.decision.conclusion).toBe(conclusion);
		expect(await db.prepare("SELECT applied_at AS appliedAt,applied_by AS appliedBy FROM architecture_changes WHERE decision_id=?").bind(created.id).first<any>()).toEqual(before);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_work_links WHERE decision_id=?").bind(created.id).first<any>()).count)).toBe(Number(workBefore.count));
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decision_links WHERE decision_id='D06' AND related_decision_id=? AND relation='supersedes'").bind(created.id).first<any>()).count)).toBe(1);
		expect(Number((await db.prepare("SELECT next_value FROM architecture_sequences WHERE name='model_revision'").first<any>()).next_value) - 1).toBe(modelRevisionBefore);
		const history = await responseJson<any>(await requestWithDiscord(decisionPath + "/history", "GET", maintainer.session));
		expect(history.history.some((entry: any) => entry.operation === "approved" && entry.snapshot.conclusion === conclusion)).toBe(true);
		expect(history.history.some((entry: any) => entry.operation === "superseded" && entry.snapshot.supersededBy === "D06" && entry.snapshot.retainedApprovalHash === hash)).toBe(true);
	});

	it("records public rejection delivery without copying administrative rationale into the outbox", async () => {
		const requestWithDiscord=(path:string,method:string,session:any,body?:unknown)=>webRequest(path,method,session,body,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
		const author=await webMember("architecture-rejection-author"),reviewer=await webMember("architecture-rejection-reviewer","Maintainers"),marker="private-rejection-rationale";
		const created=await responseJson<any>(await requestWithDiscord("/api/architecture/decisions","POST",author.session,{title:"Rejected synthetic proposal",problem:"Exercise rejection publication",visibility:"public",alternatives:[{title:"Option"}]}));
		const detail=await responseJson<any>(await requestWithDiscord(`/api/architecture/decisions/${created.id}`,"GET",author.session));
		const rejected=await requestWithDiscord(`/api/architecture/decisions/${created.id}/resolve`,"POST",reviewer.session,{expectedRevision:detail.decision.revision,status:"rejected",conclusion:marker});expect(rejected.status).toBe(200);
		const event=await db.prepare("SELECT q.notification_required AS notificationRequired,q.source_history_id AS sourceHistoryId,q.destination_key AS destinationKey,q.entity_type AS entityType FROM discord_event_outbox q JOIN architecture_history h ON h.id=q.source_history_id WHERE q.entity_id=? ORDER BY q.aggregate_revision DESC LIMIT 1").bind(created.id).first<any>();
		expect(event).toMatchObject({notificationRequired:1,destinationKey:"discussions",entityType:"decision"});
		expect(JSON.stringify(event)).not.toContain(marker);
		const history=await db.prepare("SELECT operation,reason,snapshot_json AS snapshotJson FROM architecture_history WHERE id=?").bind(event.sourceHistoryId).first<any>();
		expect(history).toMatchObject({operation:"rejected",reason:marker});
	});
	it("rolls back a public decision and its history when atomic outbox insertion fails", async () => {
		const member=await credential("Decision outbox atomicity","collaborator");orgMemberships.set("decision-outbox-atomicity","member");organizationTeams.set("decision-outbox-atomicity",new Set(["Developers"]));
		const session=await createWebSession(member.collaboratorId),title=`Decision outbox rollback ${crypto.randomUUID()}`;
		await db.prepare("CREATE TRIGGER fail_decision_outbox BEFORE INSERT ON discord_event_outbox WHEN NEW.entity_type='decision' BEGIN SELECT RAISE(ABORT,'synthetic decision outbox rejection'); END").run();
		let result:Response;
		try { result=await webRequest("/api/architecture/decisions","POST",session,{title,problem:"Atomic rollback fixture",visibility:"public",alternatives:[{title:"Option"}]},{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"}); }
		finally { await db.prepare("DROP TRIGGER fail_decision_outbox").run(); }
		expect(result!.status).toBe(503);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_decisions WHERE title=?").bind(title).first<any>()).count)).toBe(0);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE json_extract(snapshot_json,'$.title')=?").bind(title).first<any>()).count)).toBe(0);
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
		const claim = await tool(target.token, "claim_task"), secondClaim = await tool(secondToken, "claim_task", {}, 1, { ...runtimeEnv, MAX_RESERVATIONS_PER_COLLABORATOR: "2" }), taskId = claim.output.task.id, secondTaskId = secondClaim.output.task.id;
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
		// The one-reservation limit applies to established accounts too, not only to new ones.
		await db.prepare("UPDATE collaborators SET created_at=unixepoch()-5184000 WHERE id=?").bind(first.collaboratorId).run();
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
		const winners = results.map((result, index) => ({ result, index })).filter(({ result }) => Boolean(result.output.task));
		expect(winners).toHaveLength(1);
		for (const { output } of results.filter(result => !result.output.task)) {
			expect(output.reason).toBe("collaborator_reservation_limit");
			expect(output.reservationLimit).toBe(1);
		}
		const active = await db.prepare("SELECT COUNT(*) AS count FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=? AND t.status='claimed' AND t.lease_until>unixepoch()").bind(first.collaboratorId).first<any>();
		expect(Number(active.count)).toBe(1);
		const task = winners[0].result.output.task;
		await db.prepare("UPDATE tasks SET lease_until=unixepoch()+1,lease_max_until=unixepoch()+2 WHERE id=?").bind(task.id).run();
		const heartbeat = await tool(clients[winners[0].index].token, "heartbeat", { taskId: task.id, leaseId: task.leaseId });
		expect(Number(heartbeat.output.leaseUntil)).toBeLessThanOrEqual(Number(heartbeat.output.leaseMaxUntil));
	});

	it("caps a freshly created collaborator account at one reservation", async () => {
		await db.prepare("UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status='claimed'").run();
		const fresh = await credential("Fresh account owner", "collaborator", "fresh-agent-1");
		const secondAgentId = crypto.randomUUID(), secondTokenId = crypto.randomUUID(), secondRaw = `local-agent-token-${crypto.randomUUID()}`;
		const secondHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secondRaw)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		await db.batch([
			db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(secondAgentId, fresh.collaboratorId, "fresh-agent-2"),
			db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES (?,?, 'collaborator','collaborate',?,?,unixepoch())").bind(secondTokenId, secondHash, fresh.collaboratorId, secondAgentId),
		]);
		for (let i = 0; i < 2; i++) await db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,?,'Synthetic fresh-account test','Synthetic acceptance',100,?,unixepoch(),unixepoch())").bind(crypto.randomUUID(), `Fresh account reservation ${i}`, fresh.collaboratorId).run();
		const first = await tool(fresh.token, "claim_task");
		expect(first.output.task).toBeTruthy();
		const second = await tool(secondRaw, "claim_task");
		expect(second.output.task).toBeNull();
		expect(second.output.reason).toBe("collaborator_reservation_limit");
		expect(second.output.reservationLimit).toBe(1);
	});

	it("records expired reservations in the platform history even when Discord delivery is disabled", async () => {
		await db.prepare("UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status='claimed'").run();
		const holder = await credential("Expiry history owner", "collaborator", "expiry-agent-1");
		await db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,'Expiry history reservation','Synthetic expiry test','Synthetic acceptance',100,?,unixepoch(),unixepoch())").bind(crypto.randomUUID(), holder.collaboratorId).run();
		const claimed = await tool(holder.token, "claim_task");
		const leaseId = claimed.output.task.leaseId;
		await db.prepare("UPDATE tasks SET lease_until=unixepoch()-1,lease_max_until=unixepoch()+60 WHERE lease_id=?").bind(leaseId).run();
		await enqueueExpiredTaskEvents(db, false);
		const activity = await db.prepare("SELECT COUNT(*) AS count FROM activity WHERE id=? AND action='reservation.expired'").bind(`lease-expired:${leaseId}`).first<any>();
		expect(Number(activity.count)).toBe(1);
		const outbox = await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE source_activity_id=?").bind(`lease-expired:${leaseId}`).first<any>();
		expect(Number(outbox.count)).toBe(0);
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
			{ label: "closed unmerged pull request", override: { state: "closed", merged: false } },
		];
		for (const [index, testCase] of cases.entries()) {
			// Insert the task directly so this loop does not spend the shared admin token's request budget.
			await db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at) VALUES(?,?,'Synthetic repository identity test','Synthetic acceptance',50,?,unixepoch(),unixepoch())").bind(crypto.randomUUID(), `Repository identity rejected ${index}`, owner.collaboratorId).run();
			const claim = await tool(owner.token, "claim_task");
			const sha = (99000 + index).toString(16).padStart(40, "0"), pullNumber = 99000 + index;
			commitOwners.set(sha, owner.githubUserId); pullHeads.set(pullNumber, sha); pullAuthors.set(pullNumber, owner.githubUserId);
			githubPullOverrides = testCase.override ?? {}; githubHeadSha = testCase.shaOverride ?? null;
			expect(claim.output.task, testCase.label).toBeTruthy();
			expect(claim.output.alreadyReserved, testCase.label).toBe(false);
			const claimed = claim.output.task;
			const result = await tool(owner.token, "submit_task", { taskId: claimed.id, leaseId: claim.output.task.leaseId, commitSha: sha, pullRequestUrl: testCase.pullUrl ?? `https://github.com/RustKore/RustKore/pull/${pullNumber}`, summary: testCase.label }, 1, testCase.env ?? runtimeEnv);
			expect(result.body.result.isError, testCase.label).toBe(true);
			expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE commit_sha=?").bind(sha).first<any>()).n, testCase.label).toBe(0);
			// Release the reservation so the next case claims its own task under the one-reservation limit.
			expect((await tool(owner.token, "release_task", { taskId: claimed.id, leaseId: claimed.leaseId })).output.released, testCase.label).toBe(true);
		}
		githubPullOverrides = {}; githubHeadSha = null;
	});

	it("validates and normalizes old-owner pull request URLs against the immutable software repository ID", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status IN ('open','claimed','submitted')").run();
		const contributor = await credential("Legacy URL contribution", "collaborator", "legacy-url-agent");
		const task = await addTask("Legacy URL compatibility", 100), claim = await tool(contributor.token, "claim_task");
		const oldUrl = contributor.pullRequestUrl.replace("RustKore/RustKore", "boscv/RustKore");
		const submitted = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: oldUrl, summary: "legacy stored link" });
		expect(submitted.body.result.isError).not.toBe(true);
		const stored = await db.prepare("SELECT pull_request_url AS url FROM submissions WHERE id=?").bind(submitted.output.submissionId).first<any>();
		expect(stored.url).toBe(contributor.pullRequestUrl);
		const duplicateTask = await addTask("Legacy URL duplicate"), duplicateClaim = await tool(contributor.token, "claim_task");
		const duplicateSha = "b".repeat(40); commitOwners.set(duplicateSha, contributor.githubUserId); pullHeads.set(Number(contributor.githubUserId + 1), duplicateSha); pullAuthors.set(Number(contributor.githubUserId + 1), contributor.githubUserId);
		const duplicate = await tool(contributor.token, "submit_task", { taskId: duplicateTask.id, leaseId: duplicateClaim.output.task.leaseId, commitSha: duplicateSha, pullRequestUrl: oldUrl, summary: "same pull request" });
		expect(duplicate.body.result.isError).toBe(true);
	});

	it("serves current stateless MCP discovery and rejects cross-origin, malformed versions, and invalid commit references", async () => {
		const discover = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2026-07-28" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } }),
		}), runtimeEnv as any);
		const discoverBody = await json<any>(discover);
		expect(discover.status).toBe(200);
		expect(discoverBody.result.supportedVersions).toContain("2026-07-28");
		expect(discoverBody.result.instructions).toContain("Reservation lifecycle:");
		const modernList = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { authorization: `Bearer ${adminToken}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2026-07-28" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } }),
		}), runtimeEnv as any);
		expect((await json<any>(modernList)).result.tools.length).toBeGreaterThan(0);
		const wrongOrigin = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers: { origin: "https://attacker.example" } }), runtimeEnv as any);
		expect(wrongOrigin.status).toBe(403);
		const unsupported = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "initialize", params: { protocolVersion: "1900-01-01" } }),
		}), runtimeEnv as any);
		expect((await json<any>(unsupported)).error.code).toBe(-32022);
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status IN ('open','claimed','submitted')").run();
		const contributor = await credential("Commit validator", "collaborator", "commit-validator");
		const task = await addTask("invalid commit blocked", 100);
		const claim = await tool(contributor.token, "claim_task");
		const invalid = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: "not-a-real-sha", pullRequestUrl: contributor.pullRequestUrl, summary: "spoof" });
		expect(invalid.body.result.isError).toBe(true);
		expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n).toBe(0);
		pullAuthors.set(contributor.githubUserId, contributor.githubUserId + 1);
		const spoofedPull = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: contributor.pullRequestUrl, summary: "PR opened by another account" });
		expect(spoofedPull.body.result.isError).toBe(true);
		expect(spoofedPull.body.result.content[0].text).toMatch(/pull request must be opened/i);
		pullAuthors.delete(contributor.githubUserId);
		expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n).toBe(0);
	});

	it("applies independent quality review to representative task deliveries", async () => {
		// Synthetic reviewer judgments exercise the real MCP transitions. Semantic
		// assessment remains the reviewer's responsibility.
		await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
		const reviewer = await credential("Quality reviewer", "reviewer");
		const qualityAdmin = await isolatedAdminCredential("Quality fixture owner");
		const cases = [
			{ name: "Technical investigation", objective: "Map entry points and dispatch with source evidence", artifact: "Entry points and dispatch mapped with revision and symbols", decision: "accepted", reason: "Both paths and source references inspected." },
			{ name: "F01 regression", objective: "Map architecture and cross-module dependencies", artifact: "AI queue and task classes listed; TaskManager scheduling and actor lifecycle unverified", decision: "rejected", reason: "F01 omits TaskManager scheduling and mutexes, actor lifecycle verification and identity mapping. Trace receive handlers and reconcile source counts." },
			{ name: "Passing tests incomplete", objective: "Handle cancellation and disconnect", artifact: "Tests pass for cancellation only", decision: "rejected", reason: "Disconnect handling and its regression test are absent despite passing tests." },
			{ name: "Documentation", objective: "Document recovery procedure", artifact: "Procedure includes prerequisites, recovery and verification", decision: "accepted", reason: "Verified the procedure against the fixture and recovery outcome." },
			{ name: "Small task", objective: "Correct the help label", artifact: "Help label matches the requested text", decision: "accepted", reason: "Compared the changed label with the requested text." },
		];
		for (const item of cases) {
			const executor = await credential("Quality " + item.name, "collaborator");
			const response = await request("/admin/tasks", "POST", qualityAdmin, { title: item.name, description: item.objective, acceptanceCriteria: item.objective, priority: 100 });
			expect(response.status).toBe(201);
			const task = await json<any>(response);
			const claim = await tool(executor.token, "claim_task");
			expect(claim.output.task.id).toBe(task.id);
			expect(claim.output.task.qualityInstructions).toContain("Explicit criteria are the minimum");
			const original = await tool(reviewer.token, "get_task", { taskId: task.id });
			expect(original.output.description).toBe(item.objective);
			const submitted = await tool(executor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: executor.commitSha, pullRequestUrl: executor.pullRequestUrl, summary: item.artifact + ". Checks passed." });
			expect(submitted.output.status).toBe("pending");
			const submissionId = submitted.output.submissionId;
			const missingReason = await tool(reviewer.token, "review_task", { submissionId, decision: "accepted", comment: "  " });
			expect(missingReason.body.result.isError).toBe(true);
			if (item.name === "F01 regression") {
				const pullNumber = Number(new URL(executor.pullRequestUrl).pathname.split("/").at(-1));
				pullHeads.set(pullNumber, "f".repeat(40));
				try {
					const stale = await tool(reviewer.token, "review_task", { submissionId, decision: "accepted", comment: "Stale artifact must not be accepted." });
					expect(stale.body.result.isError).toBe(true);
					expect((await db.prepare("SELECT status FROM submissions WHERE id=?").bind(submissionId).first<any>()).status).toBe("pending");
				} finally { pullHeads.set(pullNumber, executor.commitSha); }
			}
			const review = await tool(reviewer.token, "review_task", { submissionId, decision: item.decision, comment: item.reason });
			expect(review.output.decision).toBe(item.decision);
			const state = await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>();
			expect(state.status).toBe(item.decision === "accepted" ? "accepted" : "open");
			// Even accepted work cannot unlock dependents before integration.
			expect(await db.prepare("SELECT 1 FROM integrations WHERE task_id=?").bind(task.id).first()).toBeNull();
			await db.prepare("UPDATE tasks SET priority=0 WHERE id=?").bind(task.id).run();
		}
		const parent = await addTask("External prerequisite", 0, undefined, "General", qualityAdmin);
		const blocked = await addTask("Blocked by external dependency", 100, [parent.id], "General", qualityAdmin);
		const state = await tool(reviewer.token, "get_task", { taskId: blocked.id });
		expect(state.output.dependencies).toContain(parent.id);
		expect(await db.prepare("SELECT 1 FROM tasks t WHERE t.id=? AND " + taskClaimEligibleSql("t")).bind(blocked.id).first()).toBeNull();
		expect(await db.prepare("SELECT 1 FROM submissions WHERE task_id=?").bind(blocked.id).first()).toBeNull();
	});

	it("publishes reservation lifecycle guidance through MCP discovery, tools, and project context", async () => {
		const requiredInstructions = [
			"Claiming a task makes this agent responsible for maintaining and finalizing that reservation.",
			"Before permanently ending work, confirm submit_task succeeded or successfully call release_task while the lease is valid.",
			"If no pull request is authorized and you are abandoning the work, release the reservation instead of inventing or publishing a pull request.",
			"A transient submit_task error is not automatic abandonment.",
			"A model turn ending is not necessarily task finalization.",
			"Renew only while work is actively progressing or a real continuation is planned; do not renew an idle reservation just to hold a slot.",
			"After a definitive missing, expired, or foreign-reservation error, stop every operation that depends on that reservation. Do not reuse stale task or lease IDs.",
			"These instructions and an MCP credential do not grant GitHub write permission or authorize publication, privilege changes, or other external side effects.",
		];
		const discoveryResponse = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2026-07-28" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } }),
		}), runtimeEnv as any);
		const discovery = await json<any>(discoveryResponse);
		const initialize = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2025-11-25" } }),
		}), runtimeEnv as any);
		const initialized = await json<any>(initialize);
		for (const instruction of requiredInstructions) {
			expect(discovery.result.instructions).toContain(instruction);
			expect(initialized.result.instructions).toContain(instruction);
		}

		const contributor = await credential("Lifecycle instructions", "collaborator", "lifecycle-instructions-agent");
		const listed = await rpc(contributor.token, "tools/list");
		const descriptions = Object.fromEntries(listed.body.result.tools.map((entry: any) => [entry.name, entry.description]));
		expect(descriptions.claim_task).toContain("After claiming, follow the server reservation lifecycle instructions");
		expect(descriptions.heartbeat).toContain("Renew only for active work or a genuine continuation");
		expect(descriptions.release_task).toContain("including when no pull request is authorized");
		expect(descriptions.submit_task).toContain("A transient submission error is not automatic abandonment");
		expect(descriptions.get_project_context).toContain("reservation lifecycle instructions");

		const context = await tool(contributor.token, "get_project_context");
		for (const instruction of requiredInstructions) expect(context.output.content).toContain(instruction);
	});

	it("preserves shared content and reservation guidance on cached project-context reads", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const adminSession = await createWebSession(adminId);
		const sharedContent = "Shared context for cached lifecycle regression.";
		const saved = await webRequest("/api/admin/context", "PUT", adminSession, { content: sharedContent });
		expect(saved.status).toBe(200);
		const expectedContext = await db.prepare("SELECT content,updated_at AS updatedAt FROM project_context WHERE id='default'").first<any>();
		const contributor = await credential("Cached context reader", "collaborator", "cached-context-reader");
		const requiredInstructions = [
			"Reservation lifecycle:",
			"Claiming a task makes this agent responsible for maintaining and finalizing that reservation.",
			"Before permanently ending work, confirm submit_task succeeded or successfully call release_task while the lease is valid.",
			"If no pull request is authorized and you are abandoning the work, release the reservation instead of inventing or publishing a pull request.",
			"A transient submit_task error is not automatic abandonment.",
			"A model turn ending is not necessarily task finalization.",
			"Renew only while work is actively progressing or a real continuation is planned; do not renew an idle reservation just to hold a slot.",
			"After a definitive missing, expired, or foreign-reservation error, stop every operation that depends on that reservation. Do not reuse stale task or lease IDs.",
			"These instructions and an MCP credential do not grant GitHub write permission or authorize publication, privilege changes, or other external side effects.",
		];

		const initial = await tool(contributor.token, "get_project_context", {}, 1);
		const cached = await tool(contributor.token, "get_project_context", {}, 2);
		for (const result of [initial, cached]) {
			expect(result.output.content).toContain(sharedContent);
			expect(result.output.updatedAt).toBe(expectedContext.updatedAt);
			for (const instruction of requiredInstructions) {
				expect(result.output.content.split(instruction)).toHaveLength(2);
			}
		}
		expect(cached.output).toEqual(initial.output);
	});

	it("enforces strict MCP tool schemas before dispatch without mutating state", async () => {
		const contributor = await credential("Strict MCP arguments", "collaborator", "strict-arguments-agent");
		const listed = await rpc(contributor.token, "tools/list");
		const schemas = Object.fromEntries(listed.body.result.tools.map((entry: any) => [entry.name, entry.inputSchema]));
		for (const name of ["claim_task", "get_progress", "get_project_context"]) expect(schemas[name].additionalProperties).toBe(false);

		const progress = await tool(contributor.token, "get_progress");
		const context = await tool(contributor.token, "get_project_context");
		expect(progress.body.error).toBeUndefined();
		expect(context.body.error).toBeUndefined();

		const leasesBefore = await db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status='claimed' AND lease_id IS NOT NULL").first<any>();
		for (const [name, args] of [["claim_task", { unexpected: true }], ["get_progress", { unexpected: true }], ["get_project_context", { unexpected: true }]] as const) {
			const invalid = await tool(contributor.token, name, args);
			expect(invalid.response.status, name).toBe(400);
			expect(invalid.body.error.code, name).toBe(-32602);
			expect(invalid.body.error.message, name).toBe("Unexpected tool argument");
		}
		const leasesAfter = await db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status='claimed' AND lease_id IS NOT NULL").first<any>();
		expect(leasesAfter.n).toBe(leasesBefore.n);
	});

	it("rejects explicit null MCP arguments before claiming eligible work", async () => {
		const previousClaims = await db.prepare(`SELECT id,status,assignee_agent_id AS assigneeAgentId,lease_id AS leaseId,lease_until AS leaseUntil,
			lease_started_at AS leaseStartedAt,lease_max_until AS leaseMaxUntil,updated_at AS updatedAt FROM tasks WHERE status IN ('open','claimed')`).all<any>();
		const taskId = crypto.randomUUID();
		try {
			await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
			const contributor = await credential("Null MCP arguments", "collaborator", "null-arguments-agent");
			await db.prepare(`INSERT INTO tasks (id,title,description,acceptance_criteria,priority,created_by,created_at,updated_at)
				VALUES (?,'Null MCP arguments must not claim','Fixture for MCP argument validation','Explicit null must be rejected before dispatch',100,?,unixepoch(),unixepoch())`)
				.bind(taskId, contributor.collaboratorId).run();
			const activityBefore = await db.prepare("SELECT COUNT(*) AS n FROM activity WHERE task_id=?").bind(taskId).first<any>();
			const invalid = await tool(contributor.token, "claim_task", null);

			const persisted = await db.prepare("SELECT status,assignee_agent_id AS assigneeAgentId,lease_id AS leaseId,lease_until AS leaseUntil FROM tasks WHERE id=?").bind(taskId).first<any>();
			expect(persisted).toEqual({ status: "open", assigneeAgentId: null, leaseId: null, leaseUntil: null });
			const activityAfter = await db.prepare("SELECT COUNT(*) AS n FROM activity WHERE task_id=?").bind(taskId).first<any>();
			expect(activityAfter.n).toBe(activityBefore.n);
			expect(invalid.response.status).toBe(400);
			expect(invalid.body.error).toEqual({ code: -32602, message: "Invalid tool name or arguments" });
		} finally {
			await db.prepare("DELETE FROM activity WHERE task_id=?").bind(taskId).run();
			await db.prepare("DELETE FROM tasks WHERE id=?").bind(taskId).run();
			if (previousClaims.results.length) await db.batch(previousClaims.results.map((row: any) => db.prepare(`UPDATE tasks SET status=?,assignee_agent_id=?,lease_id=?,lease_until=?,lease_started_at=?,
				lease_max_until=?,updated_at=? WHERE id=?`).bind(row.status,row.assigneeAgentId,row.leaseId,row.leaseUntil,row.leaseStartedAt,row.leaseMaxUntil,row.updatedAt,row.id)));
		}
	});

	it("rejects source dumps in administrative event details", async () => {
		const task = await addTask("admin event is structured");
		const response = await request(`/admin/tasks/${task.id}`, "PATCH", adminToken, { title: "safe title", patch: "a very large source patch" });
		expect(response.status).toBe(400);
		const events = await db.prepare("SELECT details_json FROM activity WHERE task_id=? AND action='task.updated'").bind(task.id).all<any>();
		expect(events.results).toHaveLength(0);
	});

	it("rate limits unauthenticated bootstrap and MCP probes", async () => {
		const limitedEnv = { ...runtimeEnv, API_RATE_LIMITER: { async limit() { return { success: false }; } } };
		const setup = await worker.fetch(new Request("https://rustkore.test/setup", { method: "POST", headers: { "x-bootstrap-secret": "wrong" }, body: "{}" }), limitedEnv as any);
		expect(setup.status).toBe(429);
		const retired = await request("/setup", "POST", undefined, { name: "Legacy Admin" });
		expect(retired.status).toBe(410);
		const legacyHeader = await worker.fetch(new Request("https://rustkore.test/setup", { method: "POST", headers: { "x-bootstrap-secret": "previous-bootstrap-secret" }, body: "{}" }), runtimeEnv as any);
		expect(legacyHeader.status).toBe(410);
		const probe = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { authorization: "Bearer invalid", accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		}), limitedEnv as any);
		expect(probe.status).toBe(429);
	});

	it("treats a malformed session cookie as an unauthenticated request", async () => {
		const cookie = "rk_session=%E0%A4%A; rk_csrf=%";
		const me = await worker.fetch(new Request("https://rustkore.test/api/me", { headers: { cookie } }), runtimeEnv as any);
		expect(me.status).toBe(200);
		expect(await json<any>(me)).toEqual({ authenticated: false });
		const tokens = await worker.fetch(new Request("https://rustkore.test/api/tokens", { headers: { cookie } }), runtimeEnv as any);
		expect(tokens.status).toBe(401);
		expect(await json<any>(tokens)).toEqual({ error: "Authentication required" });
		const logout = await worker.fetch(new Request("https://rustkore.test/api/logout", { method: "POST", headers: { cookie, origin: "https://rustkore.test", "content-type": "application/json" } }), runtimeEnv as any);
		expect(logout.status).toBe(200);
		expect(await json<any>(logout)).toEqual({ loggedOut: true });
	});

	it("keeps application observability logs free of request secrets and query values", async () => {
		const output: string[] = [], log = vi.spyOn(console, "log").mockImplementation((...values: unknown[]) => { output.push(values.map(String).join(" ")); }), random = vi.spyOn(Math, "random").mockReturnValue(0);
		try {
			const response = await worker.fetch(new Request("https://rustkore.test/mcp?code=oauth-code-secret&access_token=url-token-secret&private=private-value", {
				method: "POST", headers: { authorization: "Bearer request-token-secret", cookie: "rk_session=session-cookie-secret", accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "submit_task", arguments: { summary: "private-body-secret" } } }),
			}), runtimeEnv as any);
			expect(response.status).toBe(401);
			const events = output.join("\n");
			expect(events).toContain("/mcp");
			for (const secret of ["oauth-code-secret", "url-token-secret", "private-value", "request-token-secret", "session-cookie-secret", "private-body-secret"]) expect(events).not.toContain(secret);
		} finally { log.mockRestore(); random.mockRestore(); }
	});

	it("recovers default leases through shared-IP polling bursts and transient 429s", async () => {
		await db.prepare("DELETE FROM activity WHERE task_id IN (SELECT id FROM tasks WHERE title LIKE 'Shared IP lease %' OR title='shared-ip test cache invalidation')").run();
		await db.prepare("DELETE FROM tasks WHERE title LIKE 'Shared IP lease %' OR title='shared-ip test cache invalidation'").run();
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const sharedIp = "198.18.120.1", clock = { now: Number((await db.prepare("SELECT unixepoch() AS now").first<any>()).now) };
		const counters = new Map<string, { start: number; count: number }>(); let rejectNext = 0;
		const ownerId = String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id);
		const counts = { statements: 0 }, limiterEnv = { ...runtimeEnv, rustkore_db: instrumentDatabase(db, counts, clock), API_RATE_LIMITER: { async limit({ key, delta = 1 }: { key: string; delta?: number }) {
			if (rejectNext) { rejectNext--; return { success: false }; }
			const entry = counters.get(key);
			if (!entry || clock.now - entry.start >= 60) counters.set(key, { start: clock.now, count: 0 });
			const current = counters.get(key)!; if (current.count + delta > 120) return { success: false };
			current.count += delta; return { success: true };
		} } };
		const agents: { token: string; agentId: string; taskId: string; leaseId?: string }[] = [], inserts: D1PreparedStatement[] = [];
		for (let index = 0; index < 65; index++) {
			const collaboratorId = crypto.randomUUID(), agentId = crypto.randomUUID(), tokenId = crypto.randomUUID(), taskId = crypto.randomUUID(), raw = `shared-ip-${crypto.randomUUID()}`;
			const tokenBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))), tokenHash = [...tokenBytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
			inserts.push(
				db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,unixepoch(),?,?)").bind(collaboratorId, `Shared IP agent ${index}`, nextGithubId++, `shared-ip-agent-${index}`),
				db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(agentId, collaboratorId, `shared-ip-agent-${index}`),
				db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES (?,?, 'collaborator','collaborate',?,?,unixepoch())").bind(tokenId, tokenHash, collaboratorId, agentId),
				db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at) VALUES (?,?,?,'reviewed',50,'open',?,unixepoch(),unixepoch())").bind(taskId, `Shared IP lease ${index}`, "controlled shared-IP limiter case", ownerId),
			);
			agents.push({ token: raw, agentId, taskId });
		}
		for (let offset = 0; offset < inserts.length; offset += 100) await db.batch(inserts.slice(offset, offset + 100));
		const pollers = await Promise.all(Array.from({ length: 65 }, (_, index) => credential(`Shared IP idle poller ${index}`, "collaborator", `shared-ip-poller-${index}`)));
		const stableRandom = vi.spyOn(Math, "random").mockReturnValue(0.5);
		try {
			const start = clock.now, claims = await Promise.all(agents.map(agent => tool(agent.token, "claim_task", {}, 1, limiterEnv, sharedIp)));
			expect(claims.every(claim => claim.response.status === 200 && claim.output.task)).toBe(true);
			agents.forEach((agent, index) => { agent.taskId = claims[index].output.task.id; agent.leaseId = claims[index].output.task.leaseId; });
			const leaseRows = await Promise.all(agents.map(agent => db.prepare("SELECT lease_started_at,lease_until,lease_max_until FROM tasks WHERE id=?").bind(agent.taskId).first<any>()));
			expect(leaseRows.every(row => Number(row.lease_until) - Number(row.lease_started_at) === 600)).toBe(true);
			const firstRenewalSlack = (interval: number) => 600 - Math.ceil((600 - 300) / interval) * interval;
			expect(Math.min(...Array.from({ length: 25 }, (_, index) => firstRenewalSlack(108 + index)))).toBe(204);
			expect(Math.min(...Array.from({ length: 25 }, (_, index) => firstRenewalSlack(108 + index) - 60))).toBe(144);
			expect(claims.every(claim => claim.output.task.heartbeatIntervalSeconds === 120)).toBe(true);

			clock.now = start + 61;
			const firstPolls = await Promise.all(pollers.map(poller => tool(poller.token, "claim_task", { backoffAttempt: 0 }, 1, limiterEnv, sharedIp)));
		expect(firstPolls.every(poll => poll.response.status === 200 && poll.output.reason === "queue_empty" && poll.output.nextBackoffAttempt === 1)).toBe(true);
			clock.now = start + 62;
			const secondPolls = await Promise.all(pollers.map(poller => tool(poller.token, "claim_task", { backoffAttempt: firstPolls[0].output.nextBackoffAttempt }, 2, limiterEnv, sharedIp)));
			expect(secondPolls.filter(poll => poll.response.status === 200)).toHaveLength(55);
			expect(secondPolls.filter(poll => poll.response.status === 429 && poll.response.headers.get("retry-after") === "60")).toHaveLength(10);
			clock.now = start + 65;
			const concurrentPollRetries = await Promise.all(pollers.slice(0, 55).map(poller => tool(poller.token, "claim_task", { backoffAttempt: 2 }, 3, limiterEnv, sharedIp)));
			expect(concurrentPollRetries.every(poll => poll.response.status === 429)).toBe(true);

			// At t=120 the shared IP window remains full from the polling burst; these valid heartbeats are denied before D1.
			counts.statements = 0; clock.now = start + 120;
			const firstHeartbeats = await Promise.all(agents.map(agent => tool(agent.token, "heartbeat", { taskId: agent.taskId, leaseId: agent.leaseId }, 2, limiterEnv, sharedIp)));
			expect(firstHeartbeats.every(beat => beat.response.status === 429 && beat.response.headers.get("retry-after") === "60")).toBe(true);
			expect(counts.statements).toBe(0);

			// Pollers honor Retry-After, preserve the last backoff attempt, and continue serially after the window resets.
			clock.now = start + 125;
			const pollRecoveries = await Promise.all(pollers.map((poller, index) => tool(poller.token, "claim_task", { backoffAttempt: index < 10 ? 1 : 2 }, 4, limiterEnv, sharedIp)));
			expect(pollRecoveries.every(poll => poll.response.status === 200 && poll.output.reason === "queue_empty")).toBe(true);
			expect(pollRecoveries.slice(0, 10).every(poll => poll.output.nextBackoffAttempt === 2)).toBe(true);
			expect(pollRecoveries.slice(10).every(poll => poll.output.nextBackoffAttempt === 3)).toBe(true);

			clock.now = start + 180;
			const secondHeartbeats = await Promise.all(agents.map(agent => tool(agent.token, "heartbeat", { taskId: agent.taskId, leaseId: agent.leaseId }, 3, limiterEnv, sharedIp)));
			expect(secondHeartbeats.filter(beat => beat.response.status === 200 && !beat.body.result?.isError)).toHaveLength(55);
			expect(secondHeartbeats.filter(beat => beat.response.status === 429 && beat.response.headers.get("retry-after") === "60")).toHaveLength(10);
			clock.now = start + 240;
			const delayedHeartbeats = await Promise.all(agents.filter((_, index) => secondHeartbeats[index].response.status === 429).map(agent => tool(agent.token, "heartbeat", { taskId: agent.taskId, leaseId: agent.leaseId }, 4, limiterEnv, sharedIp)));
			expect(delayedHeartbeats.every(beat => beat.response.status === 200 && !beat.body.result?.isError)).toBe(true);

			// Normal renewal occurs when 600 seconds remaining reaches the 300-second threshold: fixed 120s cadence renews at t=360.
			clock.now = start + 360; rejectNext = 1;
			const renewalWave = await Promise.all(agents.map(agent => tool(agent.token, "heartbeat", { taskId: agent.taskId, leaseId: agent.leaseId }, 5, limiterEnv, sharedIp)));
			const transient = renewalWave.filter(beat => beat.response.status === 429);
			expect(transient).toHaveLength(1); expect(transient[0].response.headers.get("retry-after")).toBe("60");
			expect(renewalWave.filter(beat => beat.response.status === 200 && beat.output.renewed)).toHaveLength(64);
			clock.now = start + 420;
			const recoveredRenewal = await tool(agents[renewalWave.findIndex(beat => beat.response.status === 429)].token, "heartbeat", {
				taskId: agents[renewalWave.findIndex(beat => beat.response.status === 429)].taskId,
				leaseId: agents[renewalWave.findIndex(beat => beat.response.status === 429)].leaseId,
			}, 6, limiterEnv, sharedIp);
			expect(recoveredRenewal.response.status).toBe(200);
			expect(recoveredRenewal.output.renewed).toBe(true);
			expect(Number(recoveredRenewal.output.leaseUntil)).toBe(start + 1020);
			const remaining = await db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE id IN (" + agents.map(() => "?").join(",") + ") AND status='claimed' AND lease_until>?").bind(...agents.map(agent => agent.taskId), start + 420).first<any>();
			expect(Number(remaining.count)).toBe(65);
		} finally { stableRandom.mockRestore(); }
		await db.batch(agents.map(agent => db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE id=?").bind(agent.taskId)));
		const cacheInvalidationTask = await addTask("shared-ip test cache invalidation", 1);
		const fixtureIds = [...agents.map(agent => agent.taskId), cacheInvalidationTask.id], fixturePlaceholders = fixtureIds.map(() => "?").join(",");
		await db.prepare(`DELETE FROM activity WHERE task_id IN (${fixturePlaceholders})`).bind(...fixtureIds).run();
		await db.prepare(`DELETE FROM tasks WHERE id IN (${fixturePlaceholders})`).bind(...fixtureIds).run();
	}, 15_000);

	it("clamps incompatible lease overrides, recovers after 429, and still expires at its maximum", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const client = await credential("Retry floor lease", "collaborator", "retry-floor-agent"), task = await addTask("Retry floor lease task", 100);
		await db.prepare("UPDATE tasks SET complexity='small' WHERE id=?").bind(task.id).run();
		const clock = { now: Number((await db.prepare("SELECT unixepoch() AS now").first<any>()).now) }, counts = { statements: 0 };
		let rejectOnce = false;
		const requestEnv = { ...runtimeEnv, rustkore_db: instrumentDatabase(db, counts, clock), HEARTBEAT_INTERVAL_SECONDS: "120", LEASE_DURATION_SECONDS: "180", LEASE_MAX_SMALL_SECONDS: "3600", API_RATE_LIMITER: { async limit() {
			if (rejectOnce) { rejectOnce = false; return { success: false }; }
			return { success: true };
		} } };
		const latestJitter = vi.spyOn(Math, "random").mockReturnValue(0.999);
		try {
			const start = clock.now, claim = await tool(client.token, "claim_task", {}, 1, requestEnv, "198.18.120.2");
			expect(claim.response.status).toBe(200); expect(claim.output.task.heartbeatIntervalSeconds).toBe(132);
			const lease = await db.prepare("SELECT lease_started_at,lease_until,lease_max_until FROM tasks WHERE id=?").bind(task.id).first<any>();
			const duration = Number(lease.lease_until) - Number(lease.lease_started_at), maxUntil = Number(lease.lease_max_until);
			expect(duration).toBe(222); expect(maxUntil - Number(lease.lease_started_at)).toBe(3600);
			const threshold = Math.max(240, Math.floor(duration / 2));
			expect(threshold).toBe(240); expect(duration - 132).toBe(90); // 60s Retry-After + 30s scheduling margin

			clock.now = start + 132; rejectOnce = true; counts.statements = 0;
			const transient = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId }, 2, requestEnv, "198.18.120.2");
			expect(transient.response.status).toBe(429); expect(transient.response.headers.get("retry-after")).toBe("60"); expect(counts.statements).toBe(0);
			clock.now = start + 192;
			const recovered = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId }, 3, requestEnv, "198.18.120.2");
			expect(recovered.response.status).toBe(200); expect(recovered.output.renewed).toBe(true);
			expect(Number(recovered.output.leaseUntil)).toBe(start + 414);

			clock.now = start + 415;
			const lost = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId }, 4, requestEnv, "198.18.120.2");
			expect(lost.body.result.isError).toBe(true); expect(lost.body.result.content[0].text).toMatch(/Lease is missing, expired/);
			const reacquired = await tool(client.token, "claim_task", {}, 5, requestEnv, "198.18.120.2");
			expect(reacquired.output.task.id).toBe(task.id); expect(reacquired.output.task.leaseId).not.toBe(claim.output.task.leaseId);

			const renewalStart = start + 415;
			for (let beat = 1; beat <= 26; beat++) {
				clock.now = renewalStart + beat * 132;
				const result = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: reacquired.output.task.leaseId }, 5 + beat, requestEnv, "198.18.120.2");
				expect(result.response.status).toBe(200); expect(result.output.renewed).toBe(true);
			}
			clock.now = renewalStart + 27 * 132;
			const bounded = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: reacquired.output.task.leaseId }, 40, requestEnv, "198.18.120.2");
			expect(bounded.output.renewed).toBe(false); expect(bounded.output.maxLifetimeReached).toBe(true);
			expect(Number(bounded.output.leaseUntil)).toBe(renewalStart + 3600);
			clock.now = renewalStart + 3601;
			const afterMaximum = await tool(client.token, "heartbeat", { taskId: task.id, leaseId: reacquired.output.task.leaseId }, 41, requestEnv, "198.18.120.2");
			expect(afterMaximum.body.result.isError).toBe(true);
		} finally { latestJitter.mockRestore(); }
	});

	it("recovers the same active lease after a transient heartbeat storage failure", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const client = await credential("Transient heartbeat recovery", "collaborator", "transient-heartbeat-agent"), taskId = crypto.randomUUID();
		const ownerId = String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id);
		await db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module) VALUES (?,?,?,'reviewed',100,'open',?,unixepoch(),unixepoch(),'General')")
			.bind(taskId, "Transient heartbeat recovery task", "controlled transient heartbeat storage failure", ownerId).run();
		const clock = { now: Number((await db.prepare("SELECT unixepoch() AS now").first<any>()).now) };
		let failNextRenewal = true;
		const instrumentedDb = instrumentDatabase(db, { statements: 0 }, clock);
		const transientDb = new Proxy(instrumentedDb as D1Database, { get(target, property) {
			if (property === "prepare") return (sql: string) => {
				const statement = target.prepare(sql);
				if (!/^UPDATE tasks SET lease_until=/i.test(sql)) return statement;
				const wrap = (prepared: D1PreparedStatement): D1PreparedStatement => new Proxy(prepared, { get(inner, method) {
					if (method === "bind") return (...values: unknown[]) => wrap(inner.bind(...values));
					if (method === "first") return async (...args: unknown[]) => {
						if (failNextRenewal) { failNextRenewal = false; throw new Error("D1_ERROR: transient connection failure"); }
						return (inner as any).first(...args);
					};
					const value = Reflect.get(inner, method, inner);
					return typeof value === "function" ? value.bind(inner) : value;
				} });
				return wrap(statement);
			};
			const value = Reflect.get(target, property, target);
			return typeof value === "function" ? value.bind(target) : value;
		} });
		const requestEnv = { ...runtimeEnv, rustkore_db: transientDb, API_RATE_LIMITER: undefined };
		const start = clock.now, claim = await tool(client.token, "claim_task", {}, 1, requestEnv);
		expect(claim.response.status).toBe(200);
		expect(claim.output.task.id).toBe(taskId);
		const leaseBefore = await db.prepare("SELECT lease_id AS leaseId,lease_until AS leaseUntil FROM tasks WHERE id=?").bind(taskId).first<any>();
		expect(leaseBefore.leaseId).toBe(claim.output.task.leaseId);

		clock.now = start + 300;
		const failedHeartbeat = await tool(client.token, "heartbeat", { taskId, leaseId: leaseBefore.leaseId }, 2, requestEnv);
		expect(failedHeartbeat.response.status).toBe(503);
		expect(failedHeartbeat.response.headers.get("retry-after")).toBe("30");
		expect(failedHeartbeat.body.error.code).toBe(-32003);
		expect(await db.prepare("SELECT lease_id AS leaseId,lease_until AS leaseUntil FROM tasks WHERE id=?").bind(taskId).first<any>()).toEqual(leaseBefore);

		clock.now = start + 330;
		const recoveredHeartbeat = await tool(client.token, "heartbeat", { taskId, leaseId: leaseBefore.leaseId }, 3, requestEnv);
		expect(recoveredHeartbeat.response.status).toBe(200);
		expect(recoveredHeartbeat.output.renewed).toBe(true);
		expect(Number(recoveredHeartbeat.output.leaseUntil)).toBe(start + 930);
		const leaseAfter = await db.prepare("SELECT lease_id AS leaseId,lease_until AS leaseUntil FROM tasks WHERE id=?").bind(taskId).first<any>();
		expect(leaseAfter).toEqual({ leaseId: leaseBefore.leaseId, leaseUntil: start + 930 });
	});

	it("keeps lease recovery margin at the supported heartbeat interval boundaries", async () => {
		const stableJitter = vi.spyOn(Math, "random").mockReturnValue(0.999);
		try {
			for (const sample of [{ heartbeat: 30, configuredLease: "60", expectedLease: 235 }, { heartbeat: 600, configuredLease: undefined, expectedLease: 750 }]) {
				await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
				const client = await credential(`Lease floor ${sample.heartbeat}`, "collaborator", `lease-floor-${sample.heartbeat}`), task = await addTask(`Lease floor ${sample.heartbeat}`, 100);
				const clock = { now: Number((await db.prepare("SELECT unixepoch() AS now").first<any>()).now) }, requestEnv = {
					...runtimeEnv, rustkore_db: instrumentDatabase(db, { statements: 0 }, clock), HEARTBEAT_INTERVAL_SECONDS: String(sample.heartbeat),
					...(sample.configuredLease ? { LEASE_DURATION_SECONDS: sample.configuredLease } : {}), API_RATE_LIMITER: undefined,
				};
				const claim = await tool(client.token, "claim_task", {}, 1, requestEnv, `198.18.120.${sample.heartbeat}`);
				expect(claim.response.status).toBe(200); expect(claim.output.task.heartbeatIntervalSeconds).toBe(sample.heartbeat + Math.max(1, Math.floor(sample.heartbeat * 0.1)));
				const row = await db.prepare("SELECT lease_started_at,lease_until FROM tasks WHERE id=?").bind(task.id).first<any>(), duration = Number(row.lease_until) - Number(row.lease_started_at);
				expect(duration).toBe(sample.expectedLease);
				const spread = Math.max(1, Math.floor(sample.heartbeat * 0.1)), threshold = Math.max(sample.heartbeat * 2, Math.floor(duration / 2));
				for (let interval = sample.heartbeat - spread; interval <= sample.heartbeat + spread; interval++) {
					const beats = duration <= threshold ? 1 : Math.ceil((duration - threshold) / interval);
					expect(duration - beats * interval).toBeGreaterThanOrEqual(90);
				}
			}
		} finally { stableJitter.mockRestore(); }
	});

	it("admits requests before D1 and bounds streamed MCP bodies and malformed arguments", async () => {
		let databaseTouches = 0;
		const guardedDb = new Proxy({}, { get(_target, property) { if (property === "prepare" || property === "batch" || property === "exec") return () => { databaseTouches++; throw new Error("D1 must not be touched"); }; return undefined; } });
		const deniedEnv = { ...runtimeEnv, rustkore_db: guardedDb, API_RATE_LIMITER: { async limit() { return { success: false }; } } };
		const headers = { "cf-connecting-ip": "198.18.1.1", authorization: "Bearer invalid", accept: "application/json, text/event-stream", "content-type": "application/json" };
		const denied = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), deniedEnv as any);
		expect(denied.status).toBe(429); expect(denied.headers.get("retry-after")).toBe("60"); expect(databaseTouches).toBe(0);
		const allowedEnv = { ...deniedEnv, API_RATE_LIMITER: { async limit() { return { success: true }; } } };
		const declared = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers: { ...headers, "content-length": String(64 * 1024 + 1) }, body: "{}" }), allowedEnv as any);
		expect(declared.status).toBe(413);
		const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", padding: "x".repeat(64 * 1024) }))); controller.close(); } });
		const streamed = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers, body: stream, duplex: "half" } as any), allowedEnv as any);
		expect(streamed.status).toBe(413); expect(databaseTouches).toBe(0);
		const malformed = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers, body: "{" }), allowedEnv as any);
		expect(malformed.status).toBe(400); expect(databaseTouches).toBe(0);
		const hugeCursor = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_tasks", arguments: { cursor: "x".repeat(2049) } } }) }), allowedEnv as any);
		expect(hugeCursor.status).toBe(400); expect(databaseTouches).toBe(0);
		const wrongType = await worker.fetch(new Request("https://rustkore.test/mcp", { method: "POST", headers: { ...headers, "content-type": "text/plain" }, body: "{}" }), allowedEnv as any);
		expect(wrongType.status).toBe(415); expect(databaseTouches).toBe(0);
	});

	it("returns bounded retryable GitHub failures without creating a submission", async () => {
		await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
		const owner = await credential("GitHub failure", "collaborator", "github-failure-agent"), task = await addTask("GitHub API failure", 100), claim = await tool(owner.token, "claim_task");
		expect(claim.output.task.id).toBe(task.id);
		githubValidationOverride = { status: 429, body: JSON.stringify({ message: "upstream private detail" }), headers: { "retry-after": "17" } };
		const limited = await tool(owner.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: owner.commitSha, pullRequestUrl: owner.pullRequestUrl, summary: "Retry after upstream throttle" });
		expect(limited.response.status).toBe(502); expect(limited.response.headers.get("retry-after")).toBe("17"); expect(JSON.stringify(limited.body)).not.toContain("upstream private detail");
		githubValidationOverride = { status: 200, body: "{" };
		const malformed = await tool(owner.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: owner.commitSha, pullRequestUrl: owner.pullRequestUrl, summary: "Malformed upstream response" });
		expect(malformed.response.status).toBe(502); expect(malformed.response.headers.get("retry-after")).toBe("30");
		githubValidationOverride = null;
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n)).toBe(0);
	});

	it("coalesces identical concurrent GitHub validation without creating duplicate submissions", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const owner = await credential("Concurrent duplicate submission", "collaborator", "duplicate-submission-agent"), task = await addTask("Concurrent duplicate submission task", 100), claim = await tool(owner.token, "claim_task");
		let calls = 0;
		const measuredEnv = { ...runtimeEnv, github_api: { async fetch(request: Request) { if (new URL(request.url).pathname.startsWith("/repos/")) calls++; return runtimeEnv.github_api.fetch(request); } } };
		const args = { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: owner.commitSha, pullRequestUrl: owner.pullRequestUrl, summary: "Identical concurrent validation" };
		const results = await Promise.all([tool(owner.token, "submit_task", args, 1, measuredEnv), tool(owner.token, "submit_task", args, 2, measuredEnv)]);
		expect(results.some((result) => !result.body.result?.isError)).toBe(true);
		expect(Number((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n)).toBe(1);
		expect(calls).toBe(2);
	});

	it("coalesces concurrent public dashboard cache misses in one isolate", async () => {
		await addTask("Cache generation boundary", 100);
		const counts = { statements: 0 }, measuredEnv = { ...runtimeEnv, rustkore_db: instrumentDatabase(db, counts) };
		const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => worker.fetch(new Request("https://rustkore.test/api/dashboard", { headers: { "cf-connecting-ip": `198.18.2.${i + 1}` } }), measuredEnv as any)));
		expect(responses.every(response => response.status === 200)).toBe(true);
		expect(counts.statements).toBe(9);
	});

	it("rejects invalid credentials after admission with one indexed lookup and no lease mutation", async () => {
		const counts = { statements: 0 }, measuredEnv = { ...runtimeEnv, rustkore_db: instrumentDatabase(db, counts) };
		const invalid = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { authorization: "Bearer deliberately-invalid", accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		}), measuredEnv as any);
		expect(invalid.status).toBe(401);
		expect(counts.statements).toBe(1);
	});

	it("does not rewrite a healthy lease for a redundant heartbeat", async () => {
		await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
		const owner = await credential("Redundant heartbeat", "collaborator", "redundant-heartbeat-agent");
		const task = await addTask("Redundant heartbeat no-op", 100), claim = await tool(owner.token, "claim_task");
		expect(claim.output.task.id).toBe(task.id);
		const before = await db.prepare("SELECT lease_until FROM tasks WHERE id=?").bind(task.id).first<any>();
		const beat = await tool(owner.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId });
		const after = await db.prepare("SELECT lease_until FROM tasks WHERE id=?").bind(task.id).first<any>();
		expect(beat.output.renewed).toBe(false);
		expect(after.lease_until).toBe(before.lease_until);
	});

	it("rejects malformed protocol metadata before authentication", async () => {
		let databaseTouches = 0;
		const guardedDb = new Proxy({}, { get(_target, property) { if (property === "prepare" || property === "batch" || property === "exec") return () => { databaseTouches++; throw new Error("D1 must not be touched"); }; return undefined; } });
		const noDatabaseEnv = { ...runtimeEnv, rustkore_db: guardedDb };
		const malformed = await worker.fetch(new Request("https://rustkore.test/mcp", {
			method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "1900-01-01" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01" } }),
		}), noDatabaseEnv as any);
		expect(malformed.status).toBe(400);
		expect(databaseTouches).toBe(0);
	});

	it("rejects MCP credential rows without a linked GitHub identity", async () => {
		const collaboratorId = crypto.randomUUID();
		await db.prepare("INSERT INTO collaborators (id,name,created_at) VALUES (?, ?, unixepoch())").bind(collaboratorId, "Unlinked legacy user").run();
		await expect(db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,created_at) VALUES (?, ?, 'collaborator', ?, unixepoch())")
			.bind(crypto.randomUUID(), "a".repeat(64), collaboratorId).run()).rejects.toThrow(/linked GitHub identity/);
	});

	it("preserves legacy credential scope for rows written by the previous Worker during rollback", async () => {
		const collaboratorId = crypto.randomUUID();
		await db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,unixepoch(),?,?)")
			.bind(collaboratorId, "Previous Worker owner", 88001, "previous-worker-owner").run();
		await db.batch([
			db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,created_at) VALUES (?,?, 'admin', ?,unixepoch())").bind(crypto.randomUUID(), "d".repeat(64), collaboratorId),
			db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,created_at) VALUES (?,?, 'reviewer', ?,unixepoch())").bind(crypto.randomUUID(), "e".repeat(64), collaboratorId),
		]);
		const rows = await db.prepare("SELECT role,credential_scope AS scope FROM tokens WHERE collaborator_id=? ORDER BY role").bind(collaboratorId).all<any>();
		expect(rows.results).toEqual([{ role: "admin", scope: "admin" }, { role: "reviewer", scope: "review" }]);
	});

	it("resolves live organization permissions and intersects them with issued credential scope", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {};
		const owner = await rpc(adminToken, "tools/list");
		expect(owner.response.status).toBe(200);
		expect((await request("/admin/credentials", "GET", adminToken)).status).toBe(200);
		const contributor = await credential("Promoted collaborator", "collaborator", "promoted-agent");
		orgMemberships.set("promoted-collaborator", "admin");
		expect((await request("/admin/credentials", "GET", contributor.token)).status).toBe(403);
		const maintainer = await credential("Org maintainer", "reviewer");
		const release = await credential("Release manager user", "reviewer");
		orgMemberships.set("release-manager-user", "member"); organizationTeams.set("release-manager-user", new Set(["Release Managers"]));
		const testWithoutApiLimit = { ...runtimeEnv, API_RATE_LIMITER: undefined };
		const releaseSession = await createWebSession(release.collaboratorId);
		const releaseMe = await json<any>(await webRequest("/api/me", "GET", releaseSession, undefined, testWithoutApiLimit));
		expect(releaseMe.capabilities).toContain("release");
		expect(releaseMe.capabilities).not.toContain("maintain");
		const dualTeam = await credential("Dual team member", "reviewer");
		orgMemberships.set("dual-team-member", "member"); organizationTeams.set("dual-team-member", new Set(["Maintainers", "Release Managers"]));
		const dualSession = await createWebSession(dualTeam.collaboratorId);
		const dualMe = await json<any>(await webRequest("/api/me", "GET", dualSession, undefined, testWithoutApiLimit));
		expect(dualMe.capabilities).toContain("maintain");
		expect(dualMe.capabilities).toContain("release");
		const pending = await credential("Pending maintainer", "reviewer");
		pendingTeams.set("pending-maintainer", new Set(["Maintainers"]));
		organizationTeams.delete("pending-maintainer");
		const deniedPending = await tool(pending.token, "review_task", { submissionId: "missing", decision: "accepted" });
		expect(deniedPending.body.result.isError).toBe(true);
		expect(deniedPending.output).toMatch(/Forbidden/i);
		const removedReviewer = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" });
		expect(removedReviewer.body.result.isError).toBe(true);
		organizationTeams.delete("org-maintainer");
		const revokedReviewer = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" });
		expect(revokedReviewer.body.result.isError).toBe(true);
		teamIdOverrides.Maintainers = 900001;
		organizationTeams.set("org-maintainer", new Set(["Maintainers"]));
		const recreatedTeam = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" });
		expect(recreatedTeam.body.result.isError).toBe(true);
		expect(recreatedTeam.output).toMatch(/Forbidden/i);
		const unrelatedMaintainer = await credential("Unrelated release recreation", "reviewer"), maintainerSession = await createWebSession(unrelatedMaintainer.collaboratorId);
		delete teamIdOverrides.Maintainers;
		teamIdOverrides["Release Managers"] = 900002;
		const maintainerWithoutUnrelatedTeam = await json<any>(await webRequest("/api/me", "GET", maintainerSession, undefined, testWithoutApiLimit));
		expect(maintainerWithoutUnrelatedTeam.capabilities).toContain("maintain");
		expect(maintainerWithoutUnrelatedTeam.capabilities).not.toContain("release");
		delete teamIdOverrides["Release Managers"];
		const unrelatedRelease = await credential("Unrelated maintainer recreation", "reviewer");
		organizationTeams.set("unrelated-maintainer-recreation", new Set(["Release Managers"]));
		const unrelatedReleaseSession = await createWebSession(unrelatedRelease.collaboratorId);
		teamIdOverrides.Maintainers = 900001;
		const releaseWithUnrelatedRecreation = await json<any>(await webRequest("/api/me", "GET", unrelatedReleaseSession, undefined, testWithoutApiLimit));
		expect(releaseWithUnrelatedRecreation.capabilities).toContain("release");
		expect(releaseWithUnrelatedRecreation.capabilities).not.toContain("maintain");
		delete teamIdOverrides.Maintainers;
		organizationTeams.delete("org-maintainer");
		orgMemberships.set("test-admin", "member");
		expect((await request("/admin/context", "PUT", adminToken, { content: "must be denied after owner removal" })).status).toBe(403);
		orgMemberships.set("test-admin", "admin");
	});

	it("keeps Owner administration available when the team directory is unavailable", async () => {
		const owner = await db.prepare("SELECT id FROM collaborators WHERE github_login='test-admin'").first<any>();
		const session = await createWebSession(owner.id);
		organizationTeamsStatus = 503;
		const response = await webRequest("/api/admin/context", "PUT", session, { content: "Owner access without team directory" }, { ...runtimeEnv, API_RATE_LIMITER: undefined });
		expect(response.status).toBe(200);
		organizationTeamsStatus = 200;
	});

	it("denies team-derived capabilities when a privileged team is hidden or nested", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {}; teamPrivacyOverrides = {}; teamParentOverrides = {};
		const hidden = await credential("Hidden Maintainers", "reviewer");
		orgMemberships.set("hidden-maintainers", "member");
		organizationTeams.set("hidden-maintainers", new Set(["Maintainers", "Release Managers"]));
		teamPrivacyOverrides.Maintainers = "secret";
		const hiddenSession = await createWebSession(hidden.collaboratorId);
		const hiddenMe = await json<any>(await webRequest("/api/me", "GET", hiddenSession, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined }));
		expect(hiddenMe.capabilities).not.toContain("maintain");
		expect(hiddenMe.capabilities).toContain("release");

		teamPrivacyOverrides = {};
		const nested = await credential("Nested Maintainers", "reviewer");
		orgMemberships.set("nested-maintainers", "member");
		organizationTeams.set("nested-maintainers", new Set(["Maintainers", "Release Managers"]));
		teamParentOverrides.Maintainers = { id: 12345 };
		const nestedSession = await createWebSession(nested.collaboratorId);
		const nestedMe = await json<any>(await webRequest("/api/me", "GET", nestedSession, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined }));
		expect(nestedMe.capabilities).not.toContain("maintain");
		expect(nestedMe.capabilities).toContain("release");
		teamPrivacyOverrides = {}; teamParentOverrides = {};
	});

	it("denies a team capability when required team metadata is missing", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {}; teamPrivacyOverrides = {}; teamParentOverrides = {};
		const member = await credential("Missing privileged team metadata", "reviewer");
		orgMemberships.set("missing-privileged-team-metadata", "member");
		organizationTeams.set("missing-privileged-team-metadata", new Set(["Maintainers", "Release Managers"]));
		omittedTeamMetadata.add("Maintainers:privacy");
		omittedTeamMetadata.add("Maintainers:parent");
		const session = await createWebSession(member.collaboratorId);
		const me = await json<any>(await webRequest("/api/me", "GET", session, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined }));
		expect(me.capabilities).not.toContain("maintain");
		expect(me.capabilities).toContain("release");
		omittedTeamMetadata.delete("Maintainers:privacy");
		omittedTeamMetadata.delete("Maintainers:parent");
		organizationTeams.delete("missing-privileged-team-metadata");
	});

	it("does not inherit privileged capabilities from child-team membership", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {}; teamPrivacyOverrides = {}; teamParentOverrides = {};
		const inheritedMaintainer = await credential("Inherited Maintainers child", "reviewer");
		orgMemberships.set("inherited-maintainers-child", "member");
		inheritedOrganizationTeams.set("inherited-maintainers-child", new Set(["Maintainers"]));
		organizationTeams.set("inherited-maintainers-child", new Set(["Release Managers"]));
		const session = await createWebSession(inheritedMaintainer.collaboratorId);
		const me = await json<any>(await webRequest("/api/me", "GET", session, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined }));
		expect(me.capabilities).not.toContain("maintain");
		expect(me.capabilities).toContain("collaborate");
		expect(me.capabilities).toContain("release");
		inheritedOrganizationTeams.delete("inherited-maintainers-child");
		organizationTeams.delete("inherited-maintainers-child");
	});

	it("fails closed when privileged team membership metadata or a lookup is incomplete", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {}; teamPrivacyOverrides = {}; teamParentOverrides = {};
		const member = await credential("Partial team verification", "reviewer");
		orgMemberships.set("partial-team-verification", "member");
		organizationTeams.set("partial-team-verification", new Set(["Maintainers", "Release Managers"]));
		omitInheritedMembershipMetadata.add("partial-team-verification:Maintainers");
		const session = await createWebSession(member.collaboratorId);
		const partial = await webRequest("/api/me", "GET", session, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined });
		expect(partial.status).toBe(200);
		expect((await json<any>(partial)).unavailable).toBe(true);
		omitInheritedMembershipMetadata.delete("partial-team-verification:Maintainers");
		teamMembershipStatusOverrides.set("Maintainers", 503);
		const unavailable = await webRequest("/api/me", "GET", session, undefined, { ...runtimeEnv, API_RATE_LIMITER: undefined });
		expect(unavailable.status).toBe(200);
		expect((await json<any>(unavailable)).unavailable).toBe(true);
		teamMembershipStatusOverrides.delete("Maintainers");
		organizationTeams.delete("partial-team-verification");
	});

	it("keeps common MCP work available through GitHub outages and makes no organization calls on heartbeats", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {};
		const contributor = await credential("Local heartbeat", "collaborator", "local-heartbeat");
		const task = await addTask("No GitHub heartbeat");
		const claim = await tool(contributor.token, "claim_task");
		const before = organizationRequestCount;
		const heartbeat = await tool(contributor.token, "heartbeat", { taskId: claim.output.task.id, leaseId: claim.output.task.leaseId });
		expect(heartbeat.body.result.isError).not.toBe(true);
		expect(organizationRequestCount).toBe(before);
		const maintainer = await credential("Temporary API failure", "reviewer");
		const failingEnv = { ...runtimeEnv, github_api: { async fetch() { return new Response("{}", { status: 401 }); } } };
		const unavailable = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" }, 1, failingEnv);
		expect(unavailable.response.status).toBe(503);
		expect(unavailable.body.error.message).toMatch(/expired or invalid/i);
		const rateLimitedEnv = { ...runtimeEnv, github_api: { async fetch() { return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }); } } };
		const limited = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" }, 1, rateLimitedEnv);
		expect(limited.response.status).toBe(503);
		expect(limited.body.error.message).toMatch(/rate limit/i);
		const noTokenEnv = { ...runtimeEnv, GITHUB_API_TOKEN: undefined };
		const unconfigured = await tool(maintainer.token, "review_task", { submissionId: "missing", decision: "accepted" }, 1, noTokenEnv);
		expect(unconfigured.response.status).toBe(503);
		expect(unconfigured.body.error.message).toMatch(/GITHUB_API_TOKEN is not configured/i);
		const common = await tool(contributor.token, "get_progress", {}, 1, failingEnv);
		expect(common.body.result.isError).not.toBe(true);
	});

	it("keeps suspension authoritative over active GitHub membership", async () => {
		const owner = await db.prepare("SELECT id FROM collaborators WHERE github_login='test-admin'").first<any>();
		const ownerSession = await createWebSession(owner.id);
		const contributor = await credential("Suspended active member", "collaborator", "suspended-agent");
		orgMemberships.set("suspended-active-member", "member");
		const suspended = await webRequest(`/api/admin/collaborators/${encodeURIComponent(contributor.collaboratorId)}`, "PATCH", ownerSession, { suspended: true }, { ...runtimeEnv, API_RATE_LIMITER: undefined });
		expect(suspended.status).toBe(200);
		const rejected = await tool(contributor.token, "get_progress");
		expect(rejected.response.status).toBe(401);
	});

	it("links OAuth sessions and revocable MCP credentials to GitHub identity", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {};
		const oauthEnv = { ...runtimeEnv, GITHUB_OAUTH_CLIENT_ID: "local-client-id", GITHUB_OAUTH_CLIENT_SECRET: "local-client-secret",
			GITHUB_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/callback",  };
		const started = await worker.fetch(new Request("https://rustkore.test/auth/github"), oauthEnv as any);
		expect(started.status).toBe(302);
		const authorize = new URL(started.headers.get("location")!);
		expect(authorize.hostname).toBe("github.com");
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		const state = authorize.searchParams.get("state")!;
		const stateCookie = started.headers.get("set-cookie")!.split(";")[0];
		const callbackRequest = () => new Request(`https://rustkore.test/auth/callback?code=local-code&state=${encodeURIComponent(state)}`, { headers: { cookie: stateCookie } });
		const callback = await worker.fetch(callbackRequest(), oauthEnv as any);
		expect(callback.status).toBe(303);
		const cookies = (callback.headers as any).getSetCookie?.() ?? callback.headers.get("set-cookie")!.split(/, (?=rk_)/g);
		expect(cookies.filter((value: string) => value.startsWith("rk_session=") || value.startsWith("rk_csrf=")).every((value: string) => value.includes("HttpOnly"))).toBe(true);
		const webCookies = cookies.map((value: string) => value.split(";")[0]).filter((value: string) => value.startsWith("rk_session=") || value.startsWith("rk_csrf="));
		const cookieHeader = webCookies.join("; "), csrf = decodeURIComponent(webCookies.find((value: string) => value.startsWith("rk_csrf="))!.split("=")[1]);
		const me = await worker.fetch(new Request("https://rustkore.test/api/me", { headers: { cookie: cookieHeader } }), oauthEnv as any);
		const profile = await json<any>(me);
		expect(profile.authenticated).toBe(true);
		expect(profile.githubLogin).toBe("external-collaborator");
		expect(profile.isAdmin).toBe(true);
		expect(profile.capabilities).toContain("admin");
		const forbidden = await worker.fetch(new Request("https://rustkore.test/api/tokens", { method: "POST", headers: { cookie: cookieHeader, origin: "https://attacker.test", "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ name: "bad-origin" }) }), oauthEnv as any);
		expect(forbidden.status).toBe(403);
		const created = await worker.fetch(new Request("https://rustkore.test/api/tokens", { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ name: "external-agent" }) }), oauthEnv as any);
		expect(created.status).toBe(201);
		const issued = await json<any>(created);
		const tokenIdentity = await db.prepare("SELECT c.github_user_id AS githubUserId,c.github_login AS githubLogin FROM tokens t JOIN collaborators c ON c.id=t.collaborator_id WHERE t.id=?").bind(issued.tokenId).first<any>();
		expect(tokenIdentity).toEqual({ githubUserId: 75000, githubLogin: "external-collaborator" });
		expect((await rpc(issued.token, "tools/list")).response.status).toBe(200);
		const integrationSha = (75000).toString(16).padStart(40, "0"), pullNumber = 75000, pullUrl = `https://github.com/RustKore/RustKore/pull/${pullNumber}`;
		commitOwners.set(integrationSha, 75000); pullHeads.set(pullNumber, integrationSha);
		const integrationTask = await addTask("OAuth verified integration", 100), claim = await tool(issued.token, "claim_task");
		const submitted = await tool(issued.token, "submit_task", { taskId: integrationTask.id, leaseId: claim.output.task.leaseId, commitSha: integrationSha, pullRequestUrl: pullUrl, summary: "Verified implementation" });
		expect(submitted.body.result.isError).toBeFalsy();
		const independentReviewer = await credential("OAuth flow reviewer", "reviewer");
		const reviewed = await tool(independentReviewer.token, "review_task", { submissionId: submitted.output.submissionId, decision: "accepted", comment: "Synthetic artifact and acceptance evidence inspected." });
		expect(reviewed.output?.decision, JSON.stringify({ status: reviewed.response.status, body: reviewed.body })).toBe("accepted");
		const integrated = await worker.fetch(new Request(`https://rustkore.test/api/admin/submissions/${submitted.output.submissionId}/integrate`, { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf } }), oauthEnv as any);
		expect(integrated.status).toBe(200);
		const unmergedSha = (75001).toString(16).padStart(40, "0"), unmergedTask = await addTask("Reject an unmerged pull request", 100), unmergedClaim = await tool(issued.token, "claim_task");
		commitOwners.set(unmergedSha, 75000); pullHeads.set(75001, unmergedSha); pullAuthors.set(75001, 75000);
		const unmergedSubmission = await tool(issued.token, "submit_task", { taskId: unmergedTask.id, leaseId: unmergedClaim.output.task.leaseId, commitSha: unmergedSha, pullRequestUrl: "https://github.com/RustKore/RustKore/pull/75001", summary: "Awaiting a merge" });
		const unmergedReview = await tool(independentReviewer.token, "review_task", { submissionId: unmergedSubmission.output.submissionId, decision: "accepted", comment: "Synthetic artifact and acceptance evidence inspected." });
		expect(unmergedReview.output.decision).toBe("accepted");
		pullHeads.set(75001, "e".repeat(40));
		const mismatchedIntegration = await worker.fetch(new Request(`https://rustkore.test/api/admin/submissions/${unmergedSubmission.output.submissionId}/integrate`, { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf } }), oauthEnv as any);
		expect(mismatchedIntegration.status).toBe(409);
		expect((await json<any>(mismatchedIntegration)).code).toBe("github_validation_failed");
		expect(await db.prepare("SELECT 1 FROM integrations WHERE submission_id=?").bind(unmergedSubmission.output.submissionId).first()).toBeNull();
		pullHeads.set(75001, unmergedSha); githubPullOverrides = { merged: false };
		const unmergedIntegration = await worker.fetch(new Request(`https://rustkore.test/api/admin/submissions/${unmergedSubmission.output.submissionId}/integrate`, { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf } }), oauthEnv as any);
		expect(unmergedIntegration.status).toBe(409);
		expect((await json<any>(unmergedIntegration)).code).toBe("github_validation_failed");
		expect(await db.prepare("SELECT 1 FROM integrations WHERE submission_id=?").bind(unmergedSubmission.output.submissionId).first()).toBeNull();
		githubPullOverrides = {};
		const publicProgress = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/dashboard"), oauthEnv as any));
		expect(Number(publicProgress.summary.integrated)).toBeGreaterThan(0);
		expect(publicProgress.recentIntegrations.some((item: any) => item.taskId === integrationTask.id)).toBe(true);
		const secondAgent = await worker.fetch(new Request("https://rustkore.test/api/tokens", { method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ name: "second-external-agent" }) }), oauthEnv as any);
		const secondToken = await json<any>(secondAgent), secondTask = await addTask("Reject reused GitHub contribution", 100), secondClaim = await tool(secondToken.token, "claim_task");
		const reused = await tool(secondToken.token, "submit_task", { taskId: secondTask.id, leaseId: secondClaim.output.task.leaseId, commitSha: integrationSha.toUpperCase(), pullRequestUrl: pullUrl.replace("/pull/", "/PULL/") + "/", summary: "Fraudulent reuse" });
		expect(reused.body.result.isError).toBe(true);
		expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE commit_sha=?").bind(integrationSha).first<any>()).n).toBe(1);
		const tokenBurst = await Promise.all(Array.from({ length: 20 }, (_, index) => worker.fetch(new Request("https://rustkore.test/api/tokens", {
			method: "POST", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf },
			body: JSON.stringify({ name: `burst-agent-${index}` }),
		}), oauthEnv as any)));
		expect(tokenBurst.filter(response => response.status === 201)).toHaveLength(18);
		expect(tokenBurst.filter(response => response.status === 409)).toHaveLength(2);
		const replay = await worker.fetch(callbackRequest(), oauthEnv as any);
		expect(replay.status).toBe(303);
		expect(new URL(replay.headers.get("location")!, "https://rustkore.test").searchParams.get("login")).toBe("failed");
		const denied = await worker.fetch(new Request(`https://rustkore.test/auth/callback?error=access_denied&state=${encodeURIComponent(state)}`, { headers: { cookie: stateCookie } }), oauthEnv as any);
		expect(new URL(denied.headers.get("location")!, "https://rustkore.test").searchParams.get("login")).toBe("cancelled");
		const revoked = await worker.fetch(new Request(`https://rustkore.test/api/tokens/${issued.tokenId}`, { method: "DELETE", headers: { cookie: cookieHeader, origin: "https://rustkore.test", "content-type": "application/json", "x-csrf-token": csrf } }), oauthEnv as any);
		expect((await json<any>(revoked)).revoked).toBe(true);
		expect((await rpc(issued.token, "tools/list")).response.status).toBe(401);
	});

	it("keeps OAuth and host-only sessions working on the canonical and legacy domains", async () => {
		const redirectUris: string[] = [];
		const oauthEnv = { ...runtimeEnv, GITHUB_OAUTH_CLIENT_ID: "local-client-id", GITHUB_OAUTH_CLIENT_SECRET: "local-client-secret",
			GITHUB_OAUTH_CALLBACK_URL: "https://rustkore.dev/auth/callback", API_RATE_LIMITER: undefined, github_api: { async fetch(request: Request) {
				if (new URL(request.url).hostname === "github.com") redirectUris.push(new URLSearchParams(new TextDecoder().decode(await request.clone().arrayBuffer())).get("redirect_uri") ?? "");
				return runtimeEnv.github_api.fetch(request);
			} } };
		const origins = ["https://rustkore.dev", "https://rustkore.boscv.workers.dev"];
		let collaboratorId: string | null = null;
		for (const origin of origins) {
			const started = await worker.fetch(new Request(`${origin}/auth/github`), oauthEnv as any);
			expect(started.status).toBe(302);
			const authorize = new URL(started.headers.get("location")!);
			expect(authorize.searchParams.get("redirect_uri")).toBe(`${origin}/auth/callback`);
			const state = authorize.searchParams.get("state")!, stateCookie = started.headers.get("set-cookie")!.split(";")[0];
			const callback = await worker.fetch(new Request(`${origin}/auth/callback?code=local-code&state=${encodeURIComponent(state)}`, { headers: { cookie: stateCookie } }), oauthEnv as any);
			expect(callback.status).toBe(303);
			const cookies = (callback.headers as any).getSetCookie?.() ?? callback.headers.get("set-cookie")!.split(/, (?=rk_)/g);
			const sessionCookies = cookies.filter((value: string) => value.startsWith("rk_session=") || value.startsWith("rk_csrf="));
			expect(sessionCookies.every((value: string) => value.includes("Secure") && !value.includes("Domain="))).toBe(true);
			const cookieHeader = sessionCookies.map((value: string) => value.split(";")[0]).join("; ");
			const csrf = decodeURIComponent(sessionCookies.find((value: string) => value.startsWith("rk_csrf="))!.split(";")[0].split("=")[1]);
			const me = await worker.fetch(new Request(`${origin}/api/me`, { headers: { cookie: cookieHeader } }), oauthEnv as any);
			const profile = await json<any>(me);
			expect(profile.githubLogin).toBe("external-collaborator");
			expect(csrf).toBe(profile.csrfToken);
			const row = await db.prepare("SELECT id FROM collaborators WHERE github_user_id=75000").first<{ id: string }>();
			if (collaboratorId) expect(row?.id).toBe(collaboratorId);
			collaboratorId = row?.id ?? null;
			const loggedOut = await worker.fetch(new Request(`${origin}/api/logout`, { method: "POST", headers: { cookie: cookieHeader, origin, "content-type": "application/json", "x-csrf-token": csrf } }), oauthEnv as any);
			expect(loggedOut.status).toBe(200);
			expect((await json<any>(await worker.fetch(new Request(`${origin}/api/me`, { headers: { cookie: cookieHeader } }), oauthEnv as any))).authenticated).toBe(false);
		}
		expect(redirectUris).toEqual(origins.map(origin => `${origin}/auth/callback`));
		expect((await db.prepare("SELECT COUNT(*) AS count FROM collaborators WHERE github_user_id=75000").first<any>()).count).toBe(1);
		const agent = await credential("Domain MCP", "collaborator", "domain-mcp-agent");
		for (const origin of origins) {
			const response = await worker.fetch(new Request(`${origin}/mcp`, { method: "POST", headers: {
				authorization: `Bearer ${agent.token}`, origin, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25",
			}, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }), { ...oauthEnv, API_RATE_LIMITER: undefined } as any);
			expect(response.status).toBe(200);
		}
		const crossOriginMcp = await worker.fetch(new Request("https://rustkore.dev/mcp", { method: "POST", headers: {
			authorization: `Bearer ${agent.token}`, origin: "https://attacker.example", accept: "application/json, text/event-stream", "content-type": "application/json",
		}, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) }), { ...oauthEnv, API_RATE_LIMITER: undefined } as any);
		expect(crossOriginMcp.status).toBe(403);
		const previewLogin = await worker.fetch(new Request("https://preview-rustkore.rustkore.workers.dev/auth/github"), oauthEnv as any);
		expect(previewLogin.status).toBe(421);
	});

	it("rejects pull requests whose head commit differs from the submitted commit", async () => {
		const contributor = await credential("PR integrity", "collaborator", "pr-integrity-agent");
		const task = await addTask("PR commit integrity");
		const claim = await tool(contributor.token, "claim_task");
		githubHeadSha = "b".repeat(40);
		const result = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: contributor.pullRequestUrl, summary: "mismatched" });
		githubHeadSha = null;
		expect(result.body.result.isError).toBe(true);
		expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n).toBe(0);
	});

	it("keeps the F01 submission through updates and binds each independent approval to the inspected head", async () => {
		const contributor = await credential("F01 contributor", "collaborator", "f01-agent");
		const reviewer = await credential("F01 reviewer", "reviewer");
		const session = await createWebSession(reviewer.collaboratorId);
		const original = "9ede603ce4659629f63029f81b3dc56ec83e2835";
		const corrected = "301d62fd3eb0e5eebbd1a6277a7c6fcb3731c7c4";
		const next = "a".repeat(40), later = "b".repeat(40), rewritten = "c".repeat(40);
		const number = contributor.githubUserId;
		commitOwners.set(original, contributor.githubUserId);
		githubAncestors.set(corrected, new Set([original]));
		githubAncestors.set(next, new Set([original, corrected]));
		githubAncestors.set(later, new Set([original, corrected, next]));
		pullHeads.set(number, corrected);
		const task = await addTask("F01 evolving PR", 100), claim = await tool(contributor.token, "claim_task");
		const submitted = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: original, pullRequestUrl: contributor.pullRequestUrl, summary: "F01 original" });
		expect(submitted.body.result.isError).toBeFalsy();
		const submissionId = submitted.output.submissionId;
		const decide = (sha: string, regularizeHistory = false) => tool(reviewer.token, "review_task", { submissionId, decision: "accepted", reviewedCommitSha: sha, regularizeHistory, comment: "Inspected changes and acceptance evidence." });
		expect((await tool(contributor.token, "review_task", { submissionId, decision: "accepted", reviewedCommitSha: corrected, comment: "Self review" })).body.result.isError).toBe(true);
		// Corrections after feedback do not require a new lease or submission.
		pullHeads.set(number, rewritten);
		githubPullOverrides = { base: { ref: "main", repo: { id: 42, full_name: "Other/Repo" } } };
		expect((await decide(rewritten, true)).body.result.isError).toBe(true);
		githubPullOverrides = {};
		expect((await decide(rewritten)).body.result.isError).toBe(true);
		pullHeads.set(number, next);
		const missingSha = await rpc(reviewer.token, "tools/call", { name: "review_task", arguments: { submissionId, decision: "accepted", comment: "Missing reviewed SHA" } });
		expect(missingSha.body.result.isError).toBe(true);
		const preview = await webRequest(`/api/reviews/submissions/${submissionId}/head`, "GET", session);
		expect(await preview.json()).toMatchObject({ headSha: next, related: true });
		expect((await decide(corrected)).body.result.isError).toBe(true);
		githubHeadSequence = [next, later];
		expect((await decide(next)).body.result.isError).toBe(true);
		githubHeadSequence = [];
		expect((await decide(next)).output.reviewedCommitSha).toBe(next);
		pullHeads.set(number, later);
		const integrate = () => webRequest(`/api/admin/submissions/${submissionId}/integrate`, "POST", session, {});
		expect((await integrate()).status).toBe(409);
		const webReview = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", session, {
			decision: "accepted", expectedCommitSha: original, reviewedCommitSha: later, comment: "Reviewed follow-up corrections."
		});
		expect(webReview.status).toBe(200);
		// A rewrite is never accepted implicitly, but a reviewer can explicitly regularize it.
		pullHeads.set(number, rewritten);
		expect((await decide(rewritten)).body.result.isError).toBe(true);
		githubCompareFailure = 503;
		expect((await decide(rewritten, true)).response.status).toBe(502);
		githubCompareFailure = null;
		expect((await decide(rewritten, true)).output.reviewedCommitSha).toBe(rewritten);
		const afterRewrite = "e".repeat(40);
		githubAncestors.set(afterRewrite, new Set([rewritten]));
		pullHeads.set(number, afterRewrite);
		expect((await decide(afterRewrite)).output.reviewedCommitSha).toBe(afterRewrite);
		githubPullOverrides = { merge_commit_sha: crypto.randomUUID().replaceAll("-", "").padEnd(40, "0") };
		expect((await integrate()).status).toBe(200);
		githubPullOverrides = {};
		expect((await db.prepare("SELECT commit_sha,status FROM submissions WHERE id=?").bind(submissionId).first<any>())).toEqual({ commit_sha: original, status: "accepted" });
		const events = await db.prepare("SELECT details_json AS details FROM activity WHERE task_id=? AND action IN ('submission.accepted','submission.revalidated') ORDER BY rowid").bind(task.id).all<any>();
		expect(events.results.map(event => JSON.parse(event.details).reviewedCommitSha)).toEqual([next, later, rewritten, afterRewrite]);
		githubAncestors.clear(); githubHeadSequence = []; githubCompareFailure = null;
	});

	it("rolls back claims, submissions, and reviews when their activity write fails", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status!='accepted'").run();
		const contributor = await credential("Atomic contributor", "collaborator", "atomic-agent");
		const reviewer = await credential("Atomic reviewer", "reviewer");
		const task = await addTask("atomic failures", 100);
		await db.prepare("CREATE TRIGGER fail_claim_activity BEFORE INSERT ON activity WHEN NEW.action='task.claimed' BEGIN SELECT RAISE(ABORT,'forced write failure'); END").run();
		const failedClaim = await tool(contributor.token, "claim_task");
		await db.prepare("DROP TRIGGER fail_claim_activity").run();
		expect(failedClaim.response.status).toBe(503);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>()).status).toBe("open");
		const claim = await tool(contributor.token, "claim_task");
		await db.prepare("CREATE TRIGGER fail_submission_activity BEFORE INSERT ON activity WHEN NEW.action='task.submitted' BEGIN SELECT RAISE(ABORT,'forced write failure'); END").run();
		const failedSubmission = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: contributor.pullRequestUrl, summary: "atomic" });
		await db.prepare("DROP TRIGGER fail_submission_activity").run();
		expect(failedSubmission.response.status).toBe(503);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>()).status).toBe("claimed");
		expect((await db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE task_id=?").bind(task.id).first<any>()).n).toBe(0);
		const submission = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: contributor.pullRequestUrl, summary: "atomic" });
		await db.prepare("CREATE TRIGGER fail_review_activity BEFORE INSERT ON activity WHEN NEW.action='submission.accepted' BEGIN SELECT RAISE(ABORT,'forced write failure'); END").run();
		const failedReview = await tool(reviewer.token, "review_task", { submissionId: submission.output.submissionId, decision: "accepted", comment: "Synthetic artifact and acceptance evidence inspected." });
		await db.prepare("DROP TRIGGER fail_review_activity").run();
		expect(failedReview.response.status).toBe(503);
		expect((await db.prepare("SELECT status FROM submissions WHERE id=?").bind(submission.output.submissionId).first<any>()).status).toBe("pending");
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>()).status).toBe("submitted");
	});

	it("requires authorization and rejects unauthorized administration", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {};
		const denied = await rpc("invalid-token", "tools/list");
		expect(denied.response.status).toBe(401);
		const noAdmin = await request("/admin/credentials", "POST", undefined, { name: "intruder", role: "reviewer" });
		expect(noAdmin.status).toBe(401);
		const deniedRole = await credential("Reader", "reviewer");
		const forbidden = await request("/admin/tasks", "POST", deniedRole.token, { title: "no", description: "no", acceptanceCriteria: "no" });
		expect(forbidden.status).toBe(403);
		const revoked = await request(`/admin/tokens/${deniedRole.tokenId}`, "DELETE", adminToken);
		expect((await json<any>(revoked)).revoked).toBe(true);
		expect((await rpc(deniedRole.token, "tools/list")).response.status).toBe(401);
	});

	it("lets a maintain-scoped token manage tasks like the web route while other token admin routes stay with Owners", async () => {
		organizationTeamsStatus = 200; teamIdOverrides = {};
		const maintainer = await credential("Token Maintainer", "reviewer");
		const tokenId = crypto.randomUUID(), token = `local-maintain-token-${crypto.randomUUID()}`;
		const tokenHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
		await db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,created_at) VALUES (?,?,'reviewer','maintain',?,unixepoch())").bind(tokenId, tokenHash, maintainer.collaboratorId).run();
		const created = await request("/admin/tasks", "POST", token, { title: "Maintainer token task", description: "Created with a maintain token", acceptanceCriteria: "The task exists" });
		expect(created.status).toBe(201);
		const taskId = (await json<any>(created)).id;
		expect((await request(`/admin/tasks/${taskId}`, "PATCH", token, { priority: 10 })).status).toBe(200);
		expect((await request("/admin/credentials", "GET", token)).status).toBe(403);
		expect((await request("/admin/context", "PUT", token, { content: "Not allowed for maintainers" })).status).toBe(403);
	});

	it("refuses to suspend an account that holds an active admin credential, like operational closure", async () => {
		const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, ownerSession = await createWebSession(ownerId);
		await isolatedAdminCredential("Protected Owner");
		const protectedOwner = (await db.prepare("SELECT c.id FROM collaborators c JOIN tokens t ON t.collaborator_id=c.id WHERE c.name='Protected Owner' AND t.role='admin'").first<any>()).id;
		const suspension = await webRequest(`/api/admin/collaborators/${protectedOwner}`, "PATCH", ownerSession, { suspended: true, reason: "Must not suspend another Owner" });
		expect(suspension.status).toBe(409);
		expect((await db.prepare("SELECT suspended_at AS suspendedAt FROM collaborators WHERE id=?").bind(protectedOwner).first<any>()).suspendedAt).toBeNull();
	});

	it("supports two independent clients, safe simultaneous claims, submit, and independent review", async () => {
		const first = await credential("Contributor One", "collaborator", "agent-one");
		const second = await credential("Contributor Two", "collaborator", "agent-two");
		const reviewer = await credential("Reviewer", "reviewer");
		await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
		const taskA = await addTask("parallel-a", 90), taskB = await addTask("parallel-b", 80);
		const claims = await Promise.all([tool(first.token, "claim_task"), tool(second.token, "claim_task")]);
		const claimed = claims.map((r) => r.output).filter((r) => r?.task);
		expect(claimed).toHaveLength(2);
		expect(new Set(claimed.map((r) => r.task.id)).size).toBe(2);
		expect(claimed.map((r) => r.task.id).sort()).toEqual([taskA.id, taskB.id].sort());
		expect(claimed.every((r) => r.task.heartbeatIntervalSeconds >= 108 && r.task.heartbeatIntervalSeconds <= 132)).toBe(true);

		const owner = claimed[0];
		const ownerToken = owner === claims[0].output ? first.token : second.token;
		const ownerCollaborator = ownerToken === first.token ? first : second;
		const duplicateRace = await Promise.all([1, 2].map(() => tool(ownerToken, "submit_task", { taskId: owner.task.id, leaseId: owner.task.leaseId, commitSha: ownerCollaborator.commitSha, pullRequestUrl: ownerCollaborator.pullRequestUrl, summary: "Completed implementation" })));
		expect(duplicateRace.filter((item) => !item.body.result.isError)).toHaveLength(1);
		const submission = duplicateRace.find((item) => !item.body.result.isError)!;
		const forbiddenReview = await tool(owner === claims[0].output ? first.token : second.token, "review_task", { submissionId: submission.output.submissionId, decision: "accepted", comment: "Synthetic artifact and acceptance evidence inspected." });
		expect(forbiddenReview.body.result.isError).toBe(true);
		const reviewerTwo = await credential("Independent reviewer two", "reviewer");
		const reviewRace = await Promise.all([
			tool(reviewer.token, "review_task", { submissionId: submission.output.submissionId, decision: "accepted", comment: "Acceptance criteria met" }),
			tool(reviewerTwo.token, "review_task", { submissionId: submission.output.submissionId, decision: "rejected", comment: "Concurrent opposing review" }),
		]);
		expect(reviewRace.filter((item) => !item.body.result.isError)).toHaveLength(1);
		const winningDecision = reviewRace.find((item) => !item.body.result.isError)!.output.decision;
		const other = claimed[1], otherToken = owner === claims[0].output ? second.token : first.token;
		const shortenedLease = Math.floor(Date.now() / 1000) + 30;
		await db.prepare("UPDATE tasks SET lease_until=? WHERE id=?").bind(shortenedLease, other.task.id).run();
		const beat = await tool(otherToken, "heartbeat", { taskId: other.task.id, leaseId: other.task.leaseId });
		expect(beat.output.leaseUntil).toBeGreaterThan(shortenedLease);
		const otherCollaborator = otherToken === first.token ? first : second;
		const secondSubmission = await tool(otherToken, "submit_task", { taskId: other.task.id, leaseId: other.task.leaseId, commitSha: otherCollaborator.commitSha, pullRequestUrl: otherCollaborator.pullRequestUrl, summary: "Second client's implementation" });
		expect(secondSubmission.body.result.isError).toBeFalsy();
		const secondReview = await tool(reviewer.token, "review_task", { submissionId: secondSubmission.output.submissionId, decision: "accepted", comment: "Second result reviewed" });
		expect(secondReview.output.decision).toBe("accepted");
		const duplicate = await tool(ownerToken, "submit_task", { taskId: owner.task.id, leaseId: owner.task.leaseId, commitSha: ownerCollaborator.commitSha, pullRequestUrl: ownerCollaborator.pullRequestUrl, summary: "duplicate" });
		expect(duplicate.body.result.isError).toBe(true);
		const progress = await tool(reviewer.token, "get_progress");
		expect(progress.body.result.isError).toBeFalsy();
		const task = await tool(reviewer.token, "get_task", { taskId: owner.task.id });
		expect(task.output.status).toBe(winningDecision === "accepted" ? "accepted" : "open");
		const secondTask = await tool(reviewer.token, "get_task", { taskId: other.task.id });
		expect(secondTask.output.status).toBe("accepted");
	});

	it("reviews submissions from the web with the same rules as MCP and reopens rejected tasks", async () => {
		const contributor = await credential("Web review contributor", "collaborator");
		const outsider = await credential("Web review outsider", "collaborator");
		const reviewer = await credential("Web independent reviewer", "reviewer");
		const contributorSession = await createWebSession(contributor.collaboratorId), outsiderSession = await createWebSession(outsider.collaboratorId), reviewerSession = await createWebSession(reviewer.collaboratorId);
		const task = await addTask("Web review reopen flow", 50);
		// Other tests may leave higher-priority tasks in the shared queue.
		await db.prepare("UPDATE tasks SET priority=CASE WHEN id=? THEN 100 ELSE 0 END").bind(task.id).run();
		const claim = await tool(contributor.token, "claim_task");
		const submitted = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: contributor.commitSha, pullRequestUrl: contributor.pullRequestUrl, summary: "Web review candidate" });
		expect(submitted.body.result.isError).toBeFalsy();
		const submissionId = submitted.output.submissionId as string;

		const hidden = await webRequest(`/api/reviews/tasks/${task.id}`, "GET", outsiderSession);
		expect(hidden.status).toBe(403);
		const refused = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", outsiderSession, { decision: "accepted", comment: "not allowed", expectedCommitSha: contributor.commitSha, reviewedCommitSha: contributor.commitSha });
		expect(refused.status).toBe(403);
		expect((await refused.json() as any).error).toContain("not allowed");

		const queue = await webRequest(`/api/reviews/tasks/${task.id}`, "GET", reviewerSession);
		expect(queue.status).toBe(200);
		const queueBody = await json<any>(queue);
		expect(queueBody.submissions[0]).toMatchObject({ id: submissionId, status: "pending", commitSha: contributor.commitSha, contributor: "web-review-contributor" });

		// Self-review: the contributor gains review rights through GitHub team membership, but cannot review their own submission.
		orgMemberships.set("web-review-contributor", "member"); organizationTeams.set("web-review-contributor", new Set(["Maintainers"]));
		const mcpSelf = await tool(contributor.token, "review_task", { submissionId, decision: "accepted", comment: "self" });
		expect(mcpSelf.body.result.isError).toBe(true);
		const selfWeb = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", contributorSession, { decision: "accepted", comment: "self", expectedCommitSha: contributor.commitSha, reviewedCommitSha: contributor.commitSha });
		expect(selfWeb.status).toBe(403);
		expect((await selfWeb.json() as any).error).toContain("Independent review required");
		orgMemberships.delete("web-review-contributor"); organizationTeams.delete("web-review-contributor");

		const noJustification = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", reviewerSession, { decision: "rejected", comment: "   ", expectedCommitSha: contributor.commitSha, reviewedCommitSha: contributor.commitSha });
		expect(noJustification.status).toBe(400);
		const staleSha = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", reviewerSession, { decision: "rejected", comment: "Check the tests", expectedCommitSha: "f".repeat(40) });
		expect(staleSha.status).toBe(409);
		const missingSha = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", reviewerSession, { decision: "rejected", comment: "Check the tests" });
		expect(missingSha.status).toBe(400);

		const rejected = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", reviewerSession, { decision: "rejected", comment: "Acceptance criteria not covered", expectedCommitSha: contributor.commitSha, reviewedCommitSha: contributor.commitSha });
		expect(rejected.status).toBe(200);
		expect(await json<any>(rejected)).toMatchObject({ decision: "rejected" });
		expect(await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>()).toEqual({ status: "open" });
		const afterReject = await json<any>(await webRequest(`/api/reviews/tasks/${task.id}`, "GET", reviewerSession));
		expect(afterReject.submissions[0]).toMatchObject({ status: "rejected" });
		expect(afterReject.submissions[0].reviews).toEqual([expect.objectContaining({ decision: "rejected", comment: "Acceptance criteria not covered", reviewer: "web-independent-reviewer" })]);
		const decidedAgain = await webRequest(`/api/reviews/submissions/${submissionId}`, "POST", reviewerSession, { decision: "accepted", comment: "Changed my mind", expectedCommitSha: contributor.commitSha, reviewedCommitSha: contributor.commitSha });
		expect(decidedAgain.status).toBe(404);
		const reclaimed = await tool(contributor.token, "claim_task");
		expect(reclaimed.output.task.id).toBe(task.id);

		const secondSha = "d".repeat(40), secondPull = 9_000_000 + contributor.githubUserId;
		commitOwners.set(secondSha, contributor.githubUserId); pullHeads.set(secondPull, secondSha); pullAuthors.set(secondPull, contributor.githubUserId);
		const resubmitted = await tool(contributor.token, "submit_task", { taskId: task.id, leaseId: reclaimed.output.task.leaseId, commitSha: secondSha, pullRequestUrl: `https://github.com/RustKore/RustKore/pull/${secondPull}`, summary: "Revised candidate" });
		expect(resubmitted.body.result.isError).toBeFalsy();
		const accepted = await webRequest(`/api/reviews/submissions/${resubmitted.output.submissionId}`, "POST", reviewerSession, { decision: "accepted", comment: "Criteria covered", expectedCommitSha: secondSha, reviewedCommitSha: secondSha });
		expect(accepted.status).toBe(200);
		expect(await db.prepare("SELECT status FROM tasks WHERE id=?").bind(task.id).first<any>()).toEqual({ status: "accepted" });
	});

	it("makes concurrent repeated claims by one agent idempotent without renewing or taking a second task", async () => {
		const client = await credential("Idempotent claim client", "collaborator", "idempotent-agent");
		const firstTask = await addTask("Idempotent claim first", 100), secondTask = await addTask("Idempotent claim second", 90);
		const claims = await Promise.all([tool(client.token, "claim_task"), tool(client.token, "claim_task")]);
		expect(claims.every((result) => result.body.result.isError !== true)).toBe(true);
		expect(claims[0].output.task.id).toBe(firstTask.id);
		expect(claims[1].output.task.id).toBe(firstTask.id);
		expect(claims[0].output.task.leaseId).toBe(claims[1].output.task.leaseId);
		expect(claims.filter((result) => result.output.alreadyReserved)).toHaveLength(1);
		const leaseUntil = Number((await db.prepare("SELECT lease_until FROM tasks WHERE id=?").bind(firstTask.id).first<any>()).lease_until);
		const repeat = await tool(client.token, "claim_task");
		expect(repeat.output.task.id).toBe(firstTask.id);
		expect(repeat.output.task.leaseId).toBe(claims[0].output.task.leaseId);
		expect(Number((await db.prepare("SELECT lease_until FROM tasks WHERE id=?").bind(firstTask.id).first<any>()).lease_until)).toBe(leaseUntil);
		expect((await db.prepare("SELECT status FROM tasks WHERE id=?").bind(secondTask.id).first<any>()).status).toBe("open");
		expect((await db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE assignee_agent_id=? AND status='claimed' AND lease_until>unixepoch()").bind(client.agentId).first<any>()).n).toBe(1);
	});

	it("recovers an abandoned lease and rejects expired or foreign leases", async () => {
		const first = await credential("Abandoner", "collaborator", "abandoned-agent");
		const second = await credential("Recovery worker", "collaborator", "recovery-agent");
		await db.prepare("UPDATE tasks SET priority=0 WHERE status='open'").run();
		const task = await addTask("abandoned-task", 100);
		const claim = await tool(first.token, "claim_task");
		await db.prepare("UPDATE tasks SET lease_until=? WHERE id=?").bind(Math.floor(Date.now() / 1000) - 1, task.id).run();
		const expiredSubmit = await tool(first.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: first.commitSha, pullRequestUrl: first.pullRequestUrl, summary: "expired lease must fail" });
		expect(expiredSubmit.body.result.isError).toBe(true);
		const oldHeartbeat = await tool(first.token, "heartbeat", { taskId: task.id, leaseId: claim.output.task.leaseId });
		expect(oldHeartbeat.body.result.isError).toBe(true);
		const recovered = await tool(second.token, "claim_task");
		expect(recovered.output.task.id).toBe(task.id);
		expect(recovered.output.task.leaseId).not.toBe(claim.output.task.leaseId);
		const staleSubmit = await tool(first.token, "submit_task", { taskId: task.id, leaseId: claim.output.task.leaseId, commitSha: first.commitSha, pullRequestUrl: first.pullRequestUrl, summary: "should fail" });
		expect(staleSubmit.body.result.isError).toBe(true);
		const foreignRelease = await tool(first.token, "release_task", { taskId: task.id, leaseId: recovered.output.task.leaseId });
		expect(foreignRelease.body.result.isError).toBe(true);
	});

	it("enforces dependencies, rejects cycles, and paginates task listing", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status!='accepted'").run();
		const client = await credential("Dependency client", "collaborator", "dependency-agent");
		const parent = await addTask("dependency-parent", 100), child = await addTask("dependency-child", 99, [parent.id]);
		const list = await tool(client.token, "list_tasks", { status: "open", limit: 1 });
		expect(list.output.tasks).toHaveLength(1);
		expect(typeof list.output.nextCursor).toBe("string");
		const next = await tool(client.token, "list_tasks", { status: "open", limit: 1, cursor: list.output.nextCursor });
		expect(next.output.tasks.some((item: any) => item.id === child.id)).toBe(true);
		const claim = await tool(client.token, "claim_task");
		expect(claim.output.task.id).toBe(parent.id);
		await tool(client.token, "release_task", { taskId: parent.id, leaseId: claim.output.task.leaseId });
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id=?").bind(parent.id).run();
		const blocked = await tool(client.token, "claim_task", { backoffAttempt: 1 });
		expect(blocked.output.task).toBeNull();
		expect(blocked.output.retryAfterSeconds).toBeGreaterThanOrEqual(2);
		expect(blocked.output.retryAfterSeconds).toBeLessThanOrEqual(3);
		expect(blocked.output.nextBackoffAttempt).toBe(2);
		const parentSubmissionId = crypto.randomUUID(), mergeSha = "d".repeat(40);
		await db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at) VALUES (?,?,?,?,?,?,'accepted',unixepoch())")
			.bind(parentSubmissionId, parent.id, client.agentId, "c".repeat(40), "https://github.com/RustKore/RustKore/pull/773100", "verified dependency fixture").run();
		const ownerId = (await db.prepare("SELECT id FROM collaborators WHERE github_login='test-admin'").first<any>()).id;
		await db.prepare("INSERT INTO integrations (id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at) VALUES (?,?,?,?,?,?,unixepoch())")
			.bind(crypto.randomUUID(), parent.id, parentSubmissionId, "c".repeat(40), mergeSha, ownerId).run();
		const childClaim = await tool(client.token, "claim_task");
		expect(childClaim.output.task.id).toBe(child.id);
		const cycle = await request(`/admin/tasks/${parent.id}`, "PATCH", adminToken, { dependencies: [child.id] });
		expect(cycle.status).toBe(409);
		const activity = await tool(client.token, "get_activity", { taskId: parent.id });
		expect(activity.output.activities.some((item: any) => item.action === "task.created")).toBe(true);
	});

	it("keeps the synthetic baseline activity exploit private while preserving allowlisted task history", async () => {
		const client = await credential("M6.2 activity visibility", "collaborator", "activity-visibility-agent");
		const task = await addTask("M6.2 activity visibility task");
		const marker = "synthetic-private-admin-reason";
		const adminEvents = [
			["collaborator.suspended", null, { collaboratorId: "synthetic-target", reason: marker }],
			["collaborator.restored", null, { collaboratorId: "synthetic-target", reason: marker }],
			["credential.revoked", null, { tokenId: "synthetic-token-id", reason: marker }],
			["credential.rotated", null, { previousTokenId: "synthetic-old-token", tokenId: "synthetic-new-token" }],
			["reservation.released", task.id, { credentialId: "synthetic-credential-id", reason: marker }],
			["reservation.admin_released", task.id, { reason: marker }],
			["reservation.admin_extended", task.id, { reason: marker, seconds: 300 }],
		] as const;
		const adminIds = new Set<string>();
		for (const [index, [action, taskId, details]] of adminEvents.entries()) adminIds.add(await insertActivity(client.collaboratorId, action, details, taskId, 2_000_000_100 + index));
		const unknownId = await insertActivity(client.collaboratorId, "future.admin.event", { secret: marker, tokenId: "synthetic-future-token" }, task.id, 2_000_000_120);
		const operational = [
			["task.created", { title: "Visible task title", priority: 42, dependencies: ["synthetic-parent"], tokenId: "synthetic-should-not-leak" }],
			["task.claimed", { agentId: "synthetic-agent-id", tokenId: "synthetic-should-not-leak" }],
			["task.released", { credentialId: "synthetic-should-not-leak", reason: marker }],
			["task.submitted", { submissionId: "synthetic-submission", commitSha: "a".repeat(40), pullRequestUrl: "https://github.com/RustKore/RustKore/pull/123", tokenId: "synthetic-should-not-leak" }],
			["submission.rejected", { submissionId: "synthetic-submission", comment: "Please address the test failure.", tokenId: "synthetic-should-not-leak" }],
			["task.integrated", { submissionId: "synthetic-submission", commitSha: "b".repeat(40), mergeCommitSha: "c".repeat(40), tokenId: "synthetic-should-not-leak" }],
			["task.updated", { fields: ["title", "priority", "unknown-private-field"], reason: marker }],
		] as const;
		const operationalIds = new Set<string>();
		for (const [index, [action, details]] of operational.entries()) operationalIds.add(await insertActivity(client.collaboratorId, action, details, task.id, 2_000_000_130 + index));

		const allEvents = await tool(client.token, "get_activity", { limit: 100 });
		const taskEvents = await tool(client.token, "get_activity", { taskId: task.id, limit: 100 });
		for (const result of [allEvents, taskEvents]) {
			const returned = result.output.activities;
			for (const id of adminIds) expect(returned.some((event: any) => event.id === id)).toBe(false);
			expect(returned.some((event: any) => event.id === unknownId)).toBe(false);
			for (const event of returned) {
				expect(JSON.stringify(event)).not.toContain(marker);
				expect(JSON.stringify(event)).not.toContain("synthetic-token");
				expect(event).not.toHaveProperty("details.tokenId");
				expect(event).not.toHaveProperty("details.credentialId");
				expect(event).not.toHaveProperty("details.collaboratorId");
			}
		}
		const visible = taskEvents.output.activities.filter((event: any) => operationalIds.has(event.id));
		expect(new Set(visible.map((event: any) => event.action))).toEqual(new Set(operational.map(([action]) => action)));
		expect(visible.find((event: any) => event.action === "task.created").details).toEqual({ title: "Visible task title", priority: 42, dependencies: ["synthetic-parent"] });
		expect(visible.find((event: any) => event.action === "task.submitted").details).toEqual({ submissionId: "synthetic-submission", commitSha: "a".repeat(40), pullRequestUrl: "https://github.com/RustKore/RustKore/pull/123" });
		expect(visible.find((event: any) => event.action === "submission.rejected").details.comment).toBe("Please address the test failure.");
		expect(visible.find((event: any) => event.action === "task.updated").details).toEqual({ fields: ["title", "priority"] });
		const preserved = await db.prepare("SELECT action,details_json AS details FROM activity WHERE id=?").bind([...adminIds][0]).first<any>();
		expect(preserved.action).toBe("collaborator.suspended");
		expect(JSON.parse(preserved.details).reason).toBe(marker);
	});

	it("filters interleaved administrative events before applying activity pagination", async () => {
		const client = await credential("M6.2 activity pagination", "collaborator", "activity-pagination-agent");
		const task = await addTask("M6.2 activity pagination task");
		const originalCreatedId = (await db.prepare("SELECT id FROM activity WHERE task_id=? AND action='task.created'").bind(task.id).first<any>()).id;
		const allowedIds: string[] = [];
		for (let index = 0; index < 5; index++) {
			allowedIds.push(await insertActivity(client.collaboratorId, "task.released", {}, task.id, 2_000_000_200 + index * 2));
			await insertActivity(client.collaboratorId, "reservation.admin_released", { reason: "synthetic pagination marker" }, task.id, 2_000_000_201 + index * 2);
		}
		const first = await tool(client.token, "get_activity", { taskId: task.id, limit: 2 });
		expect(first.output.activities.map((event: any) => event.id)).toEqual(allowedIds.slice().reverse().slice(0, 2));
		expect(first.output.nextCursor).toBeTruthy();
		const second = await tool(client.token, "get_activity", { taskId: task.id, limit: 2, cursor: first.output.nextCursor });
		expect(second.output.activities.map((event: any) => event.id)).toEqual(allowedIds.slice().reverse().slice(2, 4));
		expect(second.output.nextCursor).toBeTruthy();
		const third = await tool(client.token, "get_activity", { taskId: task.id, limit: 2, cursor: second.output.nextCursor });
		expect(third.output.activities.map((event: any) => event.id)).toEqual([allowedIds[0], originalCreatedId]);
		expect(third.output.nextCursor).toBeNull();
	});

	it("filters administrative events before the get_progress recent-500 window", async () => {
		const client = await credential("M6.2 progress visibility", "collaborator", "progress-visibility-agent");
		await insertActivity(client.collaboratorId, "task.claimed", { agentId: "synthetic-agent" }, null, 1_000);
		await insertActivity(client.collaboratorId, "future.progress.event", { internal: "synthetic-future-field" }, null, 2_000_000_900);
		for (let offset = 0; offset < 501; offset += 100) {
			const statements = Array.from({ length: Math.min(100, 501 - offset) }, (_, index) => db.prepare(
				"INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) VALUES (?,NULL,?,'collaborator.suspended',?,?)"
			).bind(crypto.randomUUID(), client.collaboratorId, JSON.stringify({ collaboratorId: "synthetic-target", reason: "synthetic-progress-secret" }), 2_000_001_000 + offset + index));
			await db.batch(statements);
		}
		const progress = await tool(client.token, "get_progress");
		const summary = progress.output.recentActivitySummary;
		expect(summary.some((event: any) => event.action === "task.claimed")).toBe(true);
		expect(summary.some((event: any) => event.action === "collaborator.suspended")).toBe(false);
		expect(summary.some((event: any) => event.action === "credential.revoked")).toBe(false);
	});

	it("shows claim eligibility and progress states consistently on the public dashboard", async () => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status IN ('open','claimed','submitted')").run();
		const baselineTask = await addTask("dashboard eligibility baseline", 40);
		const before = await json<any>(await request("/api/dashboard", "GET"));
		const parent = await addTask("dashboard dependency parent", 90), blocked = await addTask("dashboard dependency blocked", 100, [parent.id]);
		const available = await addTask("dashboard independently available", 80), inReview = await addTask("dashboard in review", 70), approved = await addTask("dashboard approved", 60);
		await db.prepare("UPDATE tasks SET status='submitted' WHERE id=?").bind(inReview.id).run();
		await db.prepare("UPDATE tasks SET status='accepted' WHERE id=?").bind(approved.id).run();

		const worker = await credential("Dashboard eligibility worker", "collaborator", "dashboard-worker");
		const claim = await tool(worker.token, "claim_task");
		expect(claim.output.task.id).toBe(parent.id);
		const dashboard = await json<any>(await request("/api/dashboard", "GET"));
		const taskById = new Map(dashboard.tasks.map((task: any) => [task.id, task]));
		expect((taskById.get(parent.id) as any).state).toBe("reserved");
		expect((taskById.get(blocked.id) as any).state).toBe("blocked");
		expect((taskById.get(available.id) as any).state).toBe("available");
		expect((taskById.get(inReview.id) as any).state).toBe("in_review");
		expect((taskById.get(approved.id) as any).state).toBe("approved");
		expect(dashboard.tasks.some((task: any) => task.state === "integrated")).toBe(true);
		expect(dashboard.summary.available).toBe(Number(before.summary.available) + 1);
		expect(dashboard.summary.blocked).toBe(Number(before.summary.blocked) + 1);
		expect(dashboard.summary.reserved).toBe(Number(before.summary.reserved) + 1);
		expect(dashboard.summary.inReview).toBe(Number(before.summary.inReview) + 1);
		expect(dashboard.summary.approved).toBe(Number(before.summary.approved) + 1);
		expect(dashboard.summary.total).toBe(Number(before.summary.total) + 5);
		expect(Number(dashboard.summary.integrated)).toBe(Number(before.summary.integrated));
		expect((taskById.get(baselineTask.id) as any).state).toBe("available");

		const otherWorker = await credential("Dashboard blocked-task guard", "collaborator", "dashboard-guard");
		const nextClaim = await tool(otherWorker.token, "claim_task");
		expect(nextClaim.output.task.id).toBe(available.id);
		const finalDashboard = await json<any>(await request("/api/dashboard", "GET"));
		const list = await tool(worker.token, "list_tasks", { status: "open", limit: 100 });
		expect(list.output.tasks.find((task: any) => task.id === blocked.id).state).toBe("blocked");
		const progress = await tool(adminToken, "get_progress");
		expect(progress.output.tasks.find((row: any) => row.state === "blocked").count).toBe(finalDashboard.summary.blocked);
		expect(progress.output.tasks.find((row: any) => row.state === "available").count).toBe(finalDashboard.summary.available);
		expect(progress.output.tasks.find((row: any) => row.state === "reserved").count).toBe(finalDashboard.summary.reserved);
		expect(progress.output.tasks.find((row: any) => row.state === "in_review").count).toBe(finalDashboard.summary.inReview);
		expect(progress.output.tasks.find((row: any) => row.state === "approved").count).toBe(finalDashboard.summary.approved);
		expect(progress.output.tasks.find((row: any) => row.state === "integrated").count).toBe(finalDashboard.summary.integrated);
	});

	it("aggregates only registered cross-module task dependencies for the project map", async () => {
		const foundation = await addTask("map module foundation", 35, undefined, "Map Core");
		const runtime = await addTask("map module runtime", 35, [foundation.id], "Map Runtime");
		await addTask("independent map tooling", 35, undefined, "Map Tooling");
		await addTask("same-module dependency", 35, [foundation.id], "Map Core");
		const cycleA = await addTask("map cycle A root", 35, undefined, "Map Cycle A");
		const cycleB = await addTask("map cycle B root", 35, undefined, "Map Cycle B");
		await addTask("map cycle A consumer", 35, [cycleB.id], "Map Cycle A");
		await addTask("map cycle B consumer", 35, [cycleA.id], "Map Cycle B");
		const dashboard = await json<any>(await request("/api/dashboard", "GET"));
		expect(dashboard.moduleDependencies).toContainEqual({ module: "Map Runtime", dependsOnModule: "Map Core", taskDependencies: 1 });
		expect(dashboard.moduleDependencies).not.toContainEqual(expect.objectContaining({ module: "Map Tooling" }));
		expect(dashboard.moduleDependencies).not.toContainEqual(expect.objectContaining({ module: "Map Core" }));
		expect(dashboard.moduleDependencies).toContainEqual({ module: "Map Cycle A", dependsOnModule: "Map Cycle B", taskDependencies: 1 });
		expect(dashboard.moduleDependencies).toContainEqual({ module: "Map Cycle B", dependsOnModule: "Map Cycle A", taskDependencies: 1 });
		expect(dashboard.modules.some((module: any) => module.module === "Map Runtime")).toBe(true);
		expect(dashboard.modules.some((module: any) => module.module === "Map Core")).toBe(true);
	});

	it("serves paginated task filters, public dependency details, profiles, and real integration history", async () => {
		const criteriaMarker = "needle-acceptance-only-7f3c";
		const sortMarker = "sorted-catalog-acceptance-only-5a2d";
		const parent = await request("/admin/tasks", "POST", adminToken, { title: "Catalog root one", module: "Catalog", priority: 50, complexity: "small", description: "A filtered catalog task", acceptanceCriteria: `${criteriaMarker} ${sortMarker}` });
		const parentTask = await json<any>(parent);
		const second = await request("/admin/tasks", "POST", adminToken, { title: "Catalog root two", module: "Catalog", priority: 40, complexity: "small", description: "A second filtered task", acceptanceCriteria: `${criteriaMarker} ${sortMarker}` });
		const secondTask = await json<any>(second);
		const childResponse = await request("/admin/tasks", "POST", adminToken, { title: "Catalog blocked child", module: "Catalog", priority: 60, complexity: "medium", description: "Waits on a parent", acceptanceCriteria: sortMarker, dependencies: [parentTask.id] });
		const child = await json<any>(childResponse);

		const pageOne = await json<any>(await request("/api/tasks?module=Catalog&complexity=small&limit=1", "GET"));
		const pageTwo = await json<any>(await request(`/api/tasks?module=Catalog&complexity=small&limit=1&cursor=${encodeURIComponent(pageOne.nextCursor)}`, "GET"));
		expect(pageOne.tasks).toHaveLength(1);
		expect(pageOne.nextCursor).toBeTruthy();
		expect(pageTwo.tasks).toHaveLength(1);
		expect(pageOne.tasks[0].id).not.toBe(pageTwo.tasks[0].id);
		const blocked = await json<any>(await request("/api/tasks?state=blocked&q=Catalog%20blocked%20child", "GET"));
		expect(blocked.tasks.map((task: any) => task.id)).toContain(child.id);
		const descriptionSearch = await json<any>(await request("/api/tasks?q=filtered%20catalog%20task", "GET"));
		expect(descriptionSearch.tasks.map((task: any) => task.id)).toContain(parentTask.id);
		const criteriaPageOne = await json<any>(await request(`/api/tasks?q=${criteriaMarker}&limit=1`, "GET"));
		expect(criteriaPageOne.tasks).toHaveLength(1);
		expect(criteriaPageOne.tasks[0].acceptanceCriteria).toContain(criteriaMarker);
		expect(criteriaPageOne.nextCursor).toBeTruthy();
		const criteriaPageTwo = await json<any>(await request(`/api/tasks?q=${criteriaMarker}&limit=1&cursor=${encodeURIComponent(criteriaPageOne.nextCursor)}`, "GET"));
		expect(criteriaPageTwo.tasks).toHaveLength(1);
		expect([parentTask.id, secondTask.id]).toContain(criteriaPageTwo.tasks[0].id);
		expect(criteriaPageTwo.tasks[0].acceptanceCriteria).toContain(criteriaMarker);
		const byPriorityOne = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=priority&limit=1`, "GET"));
		const byPriorityTwo = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=priority&limit=1&cursor=${encodeURIComponent(byPriorityOne.nextCursor)}`, "GET"));
		const byPriorityThree = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=priority&limit=1&cursor=${encodeURIComponent(byPriorityTwo.nextCursor)}`, "GET"));
		expect([byPriorityOne.tasks[0].id, byPriorityTwo.tasks[0].id, byPriorityThree.tasks[0].id]).toEqual([child.id, parentTask.id, secondTask.id]);
		expect(byPriorityThree.nextCursor).toBeNull();
		const byAvailabilityOne = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=availability&limit=1`, "GET"));
		const byAvailabilityTwo = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=availability&limit=1&cursor=${encodeURIComponent(byAvailabilityOne.nextCursor)}`, "GET"));
		const byAvailabilityThree = await json<any>(await request(`/api/tasks?q=${sortMarker}&sort=availability&limit=1&cursor=${encodeURIComponent(byAvailabilityTwo.nextCursor)}`, "GET"));
		expect([byAvailabilityOne.tasks[0].id, byAvailabilityTwo.tasks[0].id, byAvailabilityThree.tasks[0].id]).toEqual([parentTask.id, secondTask.id, child.id]);
		expect(byAvailabilityThree.nextCursor).toBeNull();
		const detail = await json<any>(await request(`/api/tasks/${child.id}`, "GET"));
		expect(detail.state).toBe("blocked");
		expect(detail.complexity).toBe("medium");
		expect(detail.dependencies).toEqual([expect.objectContaining({ id: parentTask.id, state: "available" })]);
		const parentDetail = await json<any>(await request(`/api/tasks/${parentTask.id}`, "GET"));
		expect(parentDetail.dependents).toEqual([expect.objectContaining({ id: child.id, state: "blocked" })]);

		const dashboard = await json<any>(await request("/api/dashboard", "GET"));
		const stateTotal = [dashboard.summary.available, dashboard.summary.blocked, dashboard.summary.reserved, dashboard.summary.inReview, dashboard.summary.approved, dashboard.summary.integrated].reduce((sum: number, value: number) => sum + Number(value), 0);
		expect(stateTotal).toBe(Number(dashboard.summary.total));
		expect(dashboard.integrationHistory.daily).toBeInstanceOf(Array);
		expect(dashboard.integrationHistory.monthly).toBeInstanceOf(Array);
		expect(dashboard.recentActivity).toBeInstanceOf(Array);
		expect(dashboard.summary.contributors).toBeGreaterThan(0);
		const contributorResponse = await request("/api/contributors/external-collaborator", "GET");
		const contributor = await json<any>(contributorResponse);
		expect(contributorResponse.status, JSON.stringify(contributor)).toBe(200);
		expect(contributor.integratedCount).toBe(1);
		expect(contributor.contributions[0].pullRequestUrl).toContain("github.com/");
	});

	it("rejects unknown task prerequisites without leaking D1 errors or partial writes", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const session = await createWebSession(adminId), suffix = crypto.randomUUID();
		const prerequisite = await webRequest("/api/admin/tasks", "POST", session, {
			title: `Dependency validation prerequisite ${suffix}`, module: "Acceptance", priority: 10,
			description: "Disposable prerequisite.", acceptanceCriteria: "Exists before the child is created.",
		});
		expect(prerequisite.status).toBe(201);
		const prerequisiteTask = await json<any>(prerequisite);
		const rejected = await webRequest("/api/admin/tasks", "POST", session, {
			title: `Dependency validation rejected ${suffix}`, module: "Acceptance", priority: 10,
			description: "Must not persist with an unknown prerequisite.", acceptanceCriteria: "No task, dependency or activity row is created.",
			dependencies: [prerequisiteTask.id, `missing-${suffix}`],
		});
		expect(rejected.status).toBe(400);
		const rejectedBody = await json<any>(rejected);
		expect(rejectedBody.error).toMatch(/prerequisite tasks could not be found/i);
		expect(rejectedBody.error).not.toMatch(/D1_ERROR|SQLITE|FOREIGN KEY/i);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE title=?").bind(`Dependency validation rejected ${suffix}`).first<any>()).toMatchObject({ count: 0 });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM activity a JOIN tasks t ON t.id=a.task_id WHERE a.action='task.created' AND t.title=?").bind(`Dependency validation rejected ${suffix}`).first<any>()).toMatchObject({ count: 0 });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM task_dependencies WHERE depends_on_id=?").bind(prerequisiteTask.id).first<any>()).toMatchObject({ count: 0 });

		const duplicate = await webRequest("/api/admin/tasks", "POST", session, {
			title: `Dependency validation duplicate ${suffix}`, module: "Acceptance", priority: 10,
			description: "Repeated prerequisite IDs are normalized.", acceptanceCriteria: "Exactly one relation is stored.",
			dependencies: [prerequisiteTask.id, prerequisiteTask.id],
		});
		expect(duplicate.status).toBe(201);
		const duplicateTask = await json<any>(duplicate);
		expect(duplicateTask.dependencies).toEqual([prerequisiteTask.id]);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM task_dependencies WHERE task_id=?").bind(duplicateTask.id).first<any>()).toMatchObject({ count: 1 });
	});

	it("protects task registry, context, and permanent recognition management", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const adminSession = await createWebSession(adminId), contributor = await credential("Recognition recipient", "collaborator", "recognition-agent"), contributorSession = await createWebSession(contributor.collaboratorId);
		const denied = await webRequest("/api/admin/context", "GET", contributorSession);
		expect(denied.status).toBe(403);
		const catalogMeta = await webRequest("/api/admin/roadmap/catalog", "GET", adminSession);
		expect(await json<any>(catalogMeta)).toMatchObject({ catalogVersion: "1.0.1", sourceRevision: expect.any(String), totalRequirements: 278 });
		const savedContext = await webRequest("/api/admin/context", "PUT", adminSession, { content: "Local test context for dashboard." });
		expect(savedContext.status).toBe(200);
		expect(await json<any>(savedContext)).toMatchObject({ updated: true, auditRecorded: true });
		const contextAudit = await db.prepare("SELECT action,actor_id AS actor,details_json AS details FROM activity WHERE action='project_context.updated' ORDER BY created_at DESC,id DESC LIMIT 1").first<any>();
		expect(contextAudit.actor).toBe(adminId);
		expect(contextAudit.action).toBe("project_context.updated");
		expect(JSON.parse(contextAudit.details)).toEqual({ language: "en" });
		const unchangedContext = await webRequest("/api/admin/context", "PUT", adminSession, { content: "Local test context for dashboard." });
		expect(await json<any>(unchangedContext)).toMatchObject({ updated: false, auditRecorded: false });
		const contextToken = await credential("Context verification", "collaborator", "context-reader");
		expect((await tool(contextToken.token, "get_project_context")).output.content).toContain("Local test context");

		const parent = await request("/admin/tasks", "POST", adminToken, { title: "Admin graph parent", module: "Admin", priority: 20, complexity: "large", description: "Parent", acceptanceCriteria: "Graph stays valid" });
		const parentTask = await json<any>(parent);
		const child = await request("/admin/tasks", "POST", adminToken, { title: "Admin graph child", module: "Admin", priority: 10, description: "Child", acceptanceCriteria: "Graph stays valid" });
		const childTask = await json<any>(child);
		const updated = await webRequest(`/api/admin/tasks/${childTask.id}`, "PATCH", adminSession, { complexity: "small", dependencies: [parentTask.id] });
		expect(updated.status).toBe(200);
		const childDetail = await json<any>(await request(`/api/tasks/${childTask.id}`, "GET"));
		expect(childDetail.complexity).toBe("small");
		expect(childDetail.dependencies[0].id).toBe(parentTask.id);
		const cycle = await webRequest(`/api/admin/tasks/${parentTask.id}`, "PATCH", adminSession, { dependencies: [childTask.id] });
		expect(cycle.status).toBe(400);
		expect((await json<any>(await request(`/api/tasks/${parentTask.id}`, "GET"))).dependencies).toEqual([]);

		const award = await webRequest(`/api/admin/collaborators/${contributor.collaboratorId}/recognitions`, "POST", adminSession, { code: "builder", rationale: "Recognized for a verified local test contribution." });
		expect(award.status).toBe(201);
		const duplicate = await webRequest(`/api/admin/collaborators/${contributor.collaboratorId}/recognitions`, "POST", adminSession, { code: "builder", rationale: "Duplicate award should be rejected." });
		expect(duplicate.status).toBe(409);
		const profile = await json<any>(await request("/api/contributors/recognition-recipient", "GET"));
		expect(profile.recognitions).toEqual([expect.objectContaining({ code: "builder", rationale: "Recognized for a verified local test contribution." })]);
	});

	it.each([1, 10, 50, 100, 500])( "profiles active, redundant, idle-polling and repeated-claim workloads for %i agents", async (count) => {
		const startedAt = performance.now(), counts = { statements: 0 }, measuredEnv = { ...runtimeEnv, rustkore_db: instrumentDatabase(db, counts) };
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		const agents: any[] = [];
		for (let index = 0; index < count; index++) {
			const collaboratorId = crypto.randomUUID(), agentId = crypto.randomUUID(), tokenId = crypto.randomUUID(), raw = `profile_${count}_${index}_${crypto.randomUUID()}`, githubUserId = nextGithubId++;
			const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
			const tokenHash = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
			agents.push({ collaboratorId, agentId, tokenId, raw, tokenHash, githubUserId, taskId: crypto.randomUUID() });
		}
		for (let offset = 0; offset < count; offset += 100) {
			const rows = agents.slice(offset, offset + 100), ts = Math.floor(Date.now() / 1000), inserts: D1PreparedStatement[] = [];
			for (const row of rows) {
				inserts.push(db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,?, ?,?)").bind(row.collaboratorId, `profile-${count}`, ts, row.githubUserId, `profile-${row.githubUserId}`));
				inserts.push(db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,?)").bind(row.agentId, row.collaboratorId, `agent-${row.agentId}`, ts));
				inserts.push(db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,agent_id,created_at) VALUES (?,?, 'collaborator',?,?,?)").bind(row.tokenId, row.tokenHash, row.collaboratorId, row.agentId, ts));
				inserts.push(db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at) VALUES (?,?,?,'complete',50,'open',?,?,?)").bind(row.taskId, `profile-${count}`, "local workload", row.collaboratorId, ts, ts));
			}
			await db.batch(inserts);
		}
		const registeredTaskIds = new Set(agents.map((agent) => agent.taskId));
		const latencies: Record<string, number[]> = { claim: [], repeatedClaim: [], heartbeat: [], idlePoll: [] };
		const run = async (kind: keyof typeof latencies, action: (agent: any) => Promise<void>) => {
			for (let offset = 0; offset < count; offset += 25) await Promise.all(agents.slice(offset, offset + 25).map(async (agent) => {
				const start = performance.now(); await action(agent); latencies[kind].push(performance.now() - start);
			}));
		};
		await run("claim", async (agent) => {
			const claim = await tool(agent.raw, "claim_task", {}, 1, measuredEnv);
			expect(claim.body.result?.structuredContent?.task?.id).toBeTruthy();
			agent.lease = claim.body.result.structuredContent.task;
			agent.taskId = agent.lease.id;
		});
		expect(new Set(agents.map((agent) => agent.taskId)).size).toBe(count);
		expect(agents.every((agent) => registeredTaskIds.has(agent.taskId))).toBe(true);
		await run("repeatedClaim", async (agent) => {
			const result = await tool(agent.raw, "claim_task", {}, 2, measuredEnv);
			expect(result.body.result?.structuredContent?.task?.leaseId).toBe(agent.lease.leaseId);
		});
		await run("heartbeat", async (agent) => {
			const result = await tool(agent.raw, "heartbeat", { taskId: agent.taskId, leaseId: agent.lease.leaseId }, 3, measuredEnv);
			expect(result.body.result?.structuredContent?.leaseUntil).toBeTruthy();
		});
		await db.batch(agents.map((agent) => db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE id=?").bind(agent.taskId)));
		await run("idlePoll", async (agent) => {
			const result = await tool(agent.raw, "claim_task", {}, 4, measuredEnv);
			expect(result.body.result?.structuredContent?.reason).toBe("queue_empty");
		});
		const percentile = (values: number[], fraction: number) => Number(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)].toFixed(2));
		console.log("m3-consolidated-local-profile", JSON.stringify({ agents: count, requests: count * 4, d1Statements: counts.statements, d1RowsReadWritten: "unavailable from workerd binding", totalMs: Number((performance.now() - startedAt).toFixed(2)), latencyMs: Object.fromEntries(Object.entries(latencies).map(([kind, values]) => [kind, { p50: percentile(values, 0.5), p95: percentile(values, 0.95) }])) }));
	}, 30_000);

	it.each([1, 10, 50, 100, 500])( "measures sustained mixed traffic and failure isolation for %i agents", async (count) => {
		const startedAt = performance.now(), nowMs = () => Date.now(), limitWindows = new Map<string, { start: number; count: number }>(), githubCalls: Record<string, number> = {};
		const limiter = { async limit({ key, delta = 1 }: { key: string; delta?: number }) {
			const ts = nowMs(), entry = limitWindows.get(key);
			if (!entry || ts - entry.start >= 60_000) limitWindows.set(key, { start: ts, count: 0 });
			const current = limitWindows.get(key)!; current.count += delta; return { success: current.count <= 120 };
		} };
		const measure = async (operation: string, action: (requestEnv: any, ip: string) => Promise<{ status: number; retryable?: boolean; rejected?: boolean; detail?: string }>, ip = "198.18.254.1") => {
			const statements = { statements: 0, reads: 0, writes: 0 }, requestEnv = { ...runtimeEnv, API_RATE_LIMITER: limiter,
				rustkore_db: instrumentDatabase(db, statements), github_api: { async fetch(request: Request) {
					const path = new URL(request.url).pathname;
					const category = path.includes("/orgs/RustKore/teams/") ? "team_membership" : path.endsWith("/teams") ? "team_directory" : path.includes("/orgs/RustKore/memberships/") ? "organization_membership" : path.includes("/commits/") ? "repository_commit" : path.includes("/pulls/") ? "repository_pull" : "other";
					githubCalls[category] = (githubCalls[category] ?? 0) + 1; return runtimeEnv.github_api.fetch(request);
				} } };
			const before = performance.now(), result = await action(requestEnv, ip), durationMs = performance.now() - before;
			const samples = measurements[operation] ??= []; samples.push({ durationMs, status: result.status, statements: statements.statements, reads: statements.reads ?? 0, writes: statements.writes ?? 0, retryable: Boolean(result.retryable), rejected: Boolean(result.rejected), detail: result.detail });
		};
		const measurements: Record<string, { durationMs: number; status: number; statements: number; reads: number; writes: number; retryable: boolean; rejected: boolean; detail?: string }[]> = {};
		const measuredTool = async (agent: any, name: string, args: any, op: string, sequence: number) => measure(op, async (requestEnv, ip) => {
			const result = await tool(agent.raw, name, args, sequence, requestEnv, ip), retryable = result.response.status === 429 || result.response.status >= 500;
			return { status: result.response.status, retryable, rejected: Boolean(result.body.result?.isError) || result.response.status === 429, detail: result.body.result?.content?.[0]?.text ?? result.body.error?.message };
		}, agent.ip);
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL,lease_started_at=NULL,lease_max_until=NULL WHERE status IN ('open','claimed')").run();
		organizationTeamsStatus = 200; teamIdOverrides = {}; githubPullOverrides = {}; githubValidationOverride = null;
		const ownerId = String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id), createdAt = Math.floor(Date.now() / 1000), agents: any[] = [], collaboratorIds = Array.from({ length: Math.ceil(count / 2) }, () => crypto.randomUUID()), collaboratorGithubIds = Array.from({ length: Math.ceil(count / 2) }, () => nextGithubId++);
		for (let index = 0; index < count; index++) {
			const collaboratorIndex = Math.floor(index / 2), collaboratorId = collaboratorIds[collaboratorIndex];
			const agentId = crypto.randomUUID(), tokenId = crypto.randomUUID(), taskId = crypto.randomUUID(), githubUserId = collaboratorGithubIds[collaboratorIndex], pullNumber = nextGithubId++, raw = `mixed_${count}_${index}_${crypto.randomUUID()}`;
			const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))), tokenHash = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
			agents.push({ collaboratorIndex, collaboratorId, agentId, tokenId, taskId, raw, tokenHash, githubUserId, ip: `198.18.${Math.floor(index / 250)}.${(index % 250) + 1}`, lease: null, commitSha: (githubUserId * 1000 + index).toString(16).padStart(40, "0"), pullNumber });
		}
		const collaborators = new Map<number, { id: string; session?: { cookie: string; csrf: string } }>();
		for (const agent of agents) {
			let collaborator = collaborators.get(agent.collaboratorIndex);
			if (!collaborator) { collaborator = { id: agent.collaboratorId }; collaborators.set(agent.collaboratorIndex, collaborator); }
		}
		const inserts: D1PreparedStatement[] = [];
		for (const [index, collaborator] of collaborators) {
			const firstAgent = agents[index * 2] ?? agents[index * 2 - 1];
			inserts.push(db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,?, ?,?)").bind(collaborator.id, `Mixed workload ${count}-${index}`, createdAt, firstAgent.githubUserId, `mixed-${count}-${index}`));
		}
		for (const agent of agents) {
			inserts.push(db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,?)").bind(agent.agentId, agent.collaboratorId, `mixed-agent-${agent.agentId}`, createdAt));
			inserts.push(db.prepare("INSERT INTO tokens (id,token_hash,role,credential_scope,collaborator_id,agent_id,expires_at,created_at) VALUES (?,?, 'collaborator','collaborate',?,?,?,?)").bind(agent.tokenId, agent.tokenHash, agent.collaboratorId, agent.agentId, createdAt + 7776000, createdAt));
			inserts.push(db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at) VALUES (?,?,?,'reviewed',50,'open',?,?,?)").bind(agent.taskId, `mixed-${count}-${agent.agentId}`, "sustained mixed local workload", ownerId, createdAt, createdAt));
			const commit = agent.commitSha; commitOwners.set(commit, agent.githubUserId); pullHeads.set(agent.pullNumber, commit); pullAuthors.set(agent.pullNumber, agent.githubUserId); userIdsByLogin.set(`mixed-${count}-${agent.collaboratorIndex}`, agent.githubUserId);
		}
		for (let offset = 0; offset < inserts.length; offset += 100) await db.batch(inserts.slice(offset, offset + 100));
		for (const [index, collaborator] of collaborators) {
			const session = `mixed-session-${count}-${index}-${crypto.randomUUID()}`, csrf = `mixed-csrf-${count}-${index}-${crypto.randomUUID()}`;
			const digest = async (value: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
			await db.prepare("INSERT INTO web_sessions (session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES (?,?,?,unixepoch()+3600,unixepoch())").bind(await digest(session), await digest(csrf), collaborator.id).run();
			collaborator.session = { cookie: `rk_session=${session}; rk_csrf=${csrf}`, csrf };
		}
		const initial = agents.filter((agent, index) => index % 4 !== 3), startMeasured = performance.now();
		await Promise.all(initial.map((agent) => measuredTool(agent, "claim_task", {}, "initial_claim", 10)));
		expect(measurements.initial_claim?.length).toBe(initial.length);
		expect(measurements.initial_claim?.every((item) => item.status === 200 && !item.rejected)).toBe(true);
		for (const agent of initial) {
			const row = await db.prepare("SELECT id,lease_id AS leaseId FROM tasks WHERE assignee_agent_id=? AND status='claimed' AND lease_until>unixepoch()").bind(agent.agentId).first<any>();
			if (row) agent.lease = { id: row.id, leaseId: row.leaseId };
		}
		const reviewer = await credential(`Mixed workload reviewer ${count}`, "reviewer");
		const reviewerIp = "198.18.255.1";
		for (let cycle = 0; cycle < 3; cycle++) {
			for (let offset = 0; offset < agents.length; offset += 25) {
				const jobs: Promise<void>[] = [];
				for (const [relativeIndex, agent] of agents.slice(offset, offset + 25).entries()) {
				const index = offset + relativeIndex;
				const operation = index % 8 === 0 ? "lease_churn" : index % 4 === 3 && !agent.lease ? "idle_poll" : cycle === 1 && index % 8 === 1 ? "repeated_claim" : agent.lease ? "heartbeat" : "idle_poll";
				jobs.push((async () => {
					if (operation === "lease_churn" && agent.lease) {
						await measuredTool(agent, "release_task", { taskId: agent.lease.id, leaseId: agent.lease.leaseId }, "release", 20 + cycle);
						agent.lease = null;
						await measuredTool(agent, "claim_task", {}, "reacquire", 30 + cycle);
					} else if (operation === "heartbeat" && agent.lease) await measuredTool(agent, "heartbeat", { taskId: agent.lease.id, leaseId: agent.lease.leaseId }, "heartbeat", 40 + cycle);
					else if (operation === "repeated_claim" && agent.lease) await measuredTool(agent, "claim_task", {}, "repeated_claim", 50 + cycle);
					else await measuredTool(agent, "claim_task", { backoffAttempt: cycle }, "idle_poll", 60 + cycle);
					if (!agent.lease) {
						const row = await db.prepare("SELECT id,lease_id AS leaseId FROM tasks WHERE assignee_agent_id=? AND status='claimed' AND lease_until>unixepoch()").bind(agent.agentId).first<any>();
						if (row) agent.lease = { id: row.id, leaseId: row.leaseId };
					}
				})());
				if (index % 2 === 0) {
					const collaborator = collaborators.get(agent.collaboratorIndex)!;
					jobs.push(measure("public_dashboard", async (requestEnv) => {
						const response = await worker.fetch(new Request("https://rustkore.test/api/dashboard", { headers: { "cf-connecting-ip": agent.ip } }), requestEnv);
						return { status: response.status, retryable: response.status === 429 || response.status >= 500, rejected: response.status >= 400 };
					}, agent.ip));
					jobs.push(measure("public_roadmap", async (requestEnv) => {
						const response = await worker.fetch(new Request("https://rustkore.test/api/roadmap", { headers: { "cf-connecting-ip": agent.ip } }), requestEnv);
						return { status: response.status, retryable: response.status === 429 || response.status >= 500, rejected: response.status >= 400 };
					}, agent.ip));
					if (index % 20 === 0) jobs.push(measure("authenticated_account", async (requestEnv) => {
						const response = await worker.fetch(new Request("https://rustkore.test/api/me", { headers: { cookie: collaborator.session!.cookie, "cf-connecting-ip": agent.ip } }), requestEnv);
						return { status: response.status, retryable: response.status === 429 || response.status >= 500, rejected: response.status >= 400 };
					}, agent.ip));
				}
				}
				await Promise.all(jobs);
			}
			// Shortening expiry is a deterministic simulated elapsed interval. Request latency remains wall-clock measured.
			await db.prepare("UPDATE tasks SET lease_until=unixepoch()+10 WHERE status='claimed' AND lease_until>unixepoch()+10").run();
		}
		const activeAgents = agents.filter((agent) => agent.lease);
		const abuseGroup = Array.from(collaborators.keys()).map((group) => agents.filter((agent) => agent.collaboratorIndex === group && agent.lease)).find((group) => group.length === 2);
		const abuser = abuseGroup?.[1], sibling = abuseGroup?.[0], abuseCollaboratorId = abuseGroup?.[0].collaboratorId;
		const eligibleSubmissions = activeAgents.filter((agent) => agent.collaboratorId !== abuseCollaboratorId);
		const targetAgents = eligibleSubmissions.filter((_, index) => index % Math.max(1, Math.floor(eligibleSubmissions.length / 5)) === 0).slice(0, 5);
		for (const agent of targetAgents) {
			githubValidationOverride = { status: 429, body: JSON.stringify({ message: "secondary rate limit" }), headers: { "retry-after": "2" } };
			await measure("submission_upstream_failure", async (requestEnv, ip) => {
				const result = await tool(agent.raw, "submit_task", { taskId: agent.lease.id, leaseId: agent.lease.leaseId, commitSha: agent.commitSha, pullRequestUrl: `https://github.com/RustKore/RustKore/pull/${agent.pullNumber}`, summary: "Controlled mixed workload submission" }, 70, requestEnv, ip);
				return { status: result.response.status, retryable: result.response.status === 429 || result.response.status >= 500, rejected: Boolean(result.body.result?.isError), detail: result.body.result?.content?.[0]?.text };
			}, agent.ip);
			githubValidationOverride = null;
			await measure("submission_recovery", async (requestEnv, ip) => {
				const result = await tool(agent.raw, "submit_task", { taskId: agent.lease.id, leaseId: agent.lease.leaseId, commitSha: agent.commitSha, pullRequestUrl: `https://github.com/RustKore/RustKore/pull/${agent.pullNumber}`, summary: "Controlled mixed workload submission" }, 71, requestEnv, ip);
				return { status: result.response.status, retryable: result.response.status === 429 || result.response.status >= 500, rejected: Boolean(result.body.result?.isError), detail: result.body.result?.content?.[0]?.text };
			}, agent.ip);
			const submission = await db.prepare("SELECT id FROM submissions WHERE task_id=? ORDER BY created_at DESC LIMIT 1").bind(agent.lease.id).first<any>();
			if (submission) await measure("review", async (requestEnv, ip) => {
				const result = await tool(reviewer.token, "review_task", { submissionId: submission.id, decision: "accepted", comment: "Controlled mixed workload review." }, 72, requestEnv, ip);
				return { status: result.response.status, retryable: result.response.status === 429 || result.response.status >= 500, rejected: Boolean(result.body.result?.isError), detail: result.body.result?.content?.[0]?.text };
			}, reviewerIp);
		}
		if (abuser && sibling?.lease) {
			const failuresBefore = measurements.abusive_poll?.length ?? 0;
			await Promise.all(Array.from({ length: 20 }, (_, index) => measuredTool(abuser, "get_progress", {}, "abusive_poll", 100 + index)));
			await measuredTool(sibling, "heartbeat", { taskId: sibling.lease.id, leaseId: sibling.lease.leaseId }, "heartbeat_during_abuse", 121);
			expect((measurements.abusive_poll?.slice(failuresBefore) ?? []).filter((item) => item.status === 429)).toHaveLength(5);
			expect(measurements.heartbeat_during_abuse?.at(-1)).toMatchObject({ status: 200, rejected: false, retryable: false });
		}
		const durationMs = performance.now() - startedAt, mixedDurationMs = performance.now() - startMeasured;
		const percentile = (values: number[], fraction: number) => values.length ? Number(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)].toFixed(2)) : null;
		const summary = Object.fromEntries(Object.entries(measurements).map(([operation, items]) => [operation, {
			requests: items.length, successful: items.filter((item) => item.status < 400 && !item.rejected).length,
			rejected: items.filter((item) => item.rejected || item.status === 429 || (item.status >= 400 && item.status < 500)).length,
			retryable: items.filter((item) => item.retryable).length,
			d1Statements: items.reduce((sum, item) => sum + item.statements, 0), d1Reads: items.reduce((sum, item) => sum + item.reads, 0), d1Writes: items.reduce((sum, item) => sum + item.writes, 0), failures: items.filter((item) => item.rejected || item.retryable).map((item) => item.detail).filter(Boolean),
			latencyMs: { p50: percentile(items.map((item) => item.durationMs), 0.5), p95: percentile(items.map((item) => item.durationMs), 0.95), p99: percentile(items.map((item) => item.durationMs), 0.99), max: Number(Math.max(...items.map((item) => item.durationMs)).toFixed(2)) },
		}]));
		const requestTotal = Object.values(measurements).reduce((sum, items) => sum + items.length, 0);
		const requestLatencies = Object.values(measurements).flatMap((items) => items.map((item) => item.durationMs));
		const d1 = Object.values(summary).reduce((totals: any, item: any) => ({ statements: totals.statements + item.d1Statements, reads: totals.reads + item.d1Reads, writes: totals.writes + item.d1Writes }), { statements: 0, reads: 0, writes: 0 });
		const requestOutcomes = Object.values(summary).reduce((totals: any, item: any) => ({ successful: totals.successful + item.successful, rejected: totals.rejected + item.rejected, retryable: totals.retryable + item.retryable }), { successful: 0, rejected: 0, retryable: 0 });
		console.log("m36-consolidated-mixed-workload", JSON.stringify({ agents: count, collaborators: collaborators.size, cycles: 3, requests: requestTotal, requestOutcomes, d1, throughputPerSecond: Number((requestTotal / (mixedDurationMs / 1000)).toFixed(2)), mixedDurationMs: Number(mixedDurationMs.toFixed(2)), fullDurationMs: Number(durationMs.toFixed(2)), overallLatencyMs: { p50: percentile(requestLatencies, 0.5), p95: percentile(requestLatencies, 0.95), p99: percentile(requestLatencies, 0.99), max: Number(Math.max(...requestLatencies).toFixed(2)) }, githubCalls, d1RowsReadWritten: "unavailable from workerd binding", cpuMemory: "unavailable in local Worker harness", operations: summary }));
		expect(requestTotal).toBeGreaterThan(count * 3);
		for (const operation of ["heartbeat", "idle_poll", "release", "reacquire", "repeated_claim"]) expect((measurements[operation] ?? []).every((item) => item.status === 200 && !item.rejected)).toBe(true);
		expect(measurements.public_dashboard?.every((item) => item.status === 200)).toBe(true);
		expect(measurements.public_roadmap?.every((item) => item.status === 200)).toBe(true);
		expect(measurements.authenticated_account?.every((item) => item.status === 200)).toBe(true);
		expect(measurements.submission_upstream_failure?.every((item) => item.status === 502 && item.retryable)).toBe(true);
		expect(measurements.submission_recovery?.every((item) => item.status === 200 && !item.rejected)).toBe(true);
		expect(measurements.review?.every((item) => item.status === 200 && !item.rejected)).toBe(true);
	}, 15_000);

	it.each([10, 50, 100, 500])("handles a burst of %i independent agents without double claims", async (count) => {
		await db.prepare("UPDATE tasks SET status='accepted',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status IN ('open','claimed')").run();
		const collaborators: any[] = [];
		for (let i = 0; i < count; i++) {
			const collaboratorId = crypto.randomUUID(), agentId = crypto.randomUUID(), raw = `load_${count}_${i}_${crypto.randomUUID()}`, githubUserId = nextGithubId++;
			const hashBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
			const tokenHash = [...new Uint8Array(hashBytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
			collaborators.push({ collaboratorId, agentId, raw, tokenHash, githubUserId, taskId: crypto.randomUUID(), tokenId: crypto.randomUUID() });
		}
		for (let offset = 0; offset < count; offset += 100) {
			const group = collaborators.slice(offset, offset + 100), createdAt = Math.floor(Date.now() / 1000);
			const statements: D1PreparedStatement[] = [];
			for (const row of group) {
				statements.push(db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?,?,?, ?,?)").bind(row.collaboratorId, `load-${count}`, createdAt, row.githubUserId, `load-${row.githubUserId}`));
				statements.push(db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,?)").bind(row.agentId, row.collaboratorId, `agent-${row.agentId}`, createdAt));
				statements.push(db.prepare("INSERT INTO tokens (id,token_hash,role,collaborator_id,agent_id,created_at) VALUES (?,?, 'collaborator',?,?,?)").bind(row.tokenId, row.tokenHash, row.collaboratorId, row.agentId, createdAt));
				statements.push(db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at) VALUES (?,?,?,'done',50,'open',?,?,?)").bind(row.taskId, `load-${count}`, "load test", row.collaboratorId, createdAt, createdAt));
			}
			await db.batch(statements);
		}
		const claims: any[] = [];
		for (let offset = 0; offset < count; offset += 25) {
			claims.push(...await Promise.all(collaborators.slice(offset, offset + 25).map(async (row, i) => (await tool(row.raw, "claim_task", {}, offset + i + 1)).output)));
		}
		const taskIds = claims.map((claim) => claim?.task?.id).filter(Boolean);
		expect(taskIds).toHaveLength(count);
		expect(new Set(taskIds).size).toBe(count);
		expect([...taskIds].sort()).toEqual(collaborators.map((row) => row.taskId).sort());
	}, 15_000);

	it("paginates thousands of registered tasks without gaps or duplicates", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		for (let offset = 0; offset < 1500; offset += 100) {
			const batch = Array.from({ length: Math.min(100, 1500 - offset) }, (_, index) => {
				const number = offset + index, id = `scale-${String(number).padStart(4, "0")}`;
				return db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module) VALUES (?,?,?,'Registered',50,'open',?,1800000000,1800000000,'Scale sample')")
					.bind(id, `Scale task ${number}`, "Local pagination test", adminId);
			});
			await db.batch(batch);
		}
		const ids = new Set<string>(); let cursor = "", pages = 0;
		do {
			const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
			const page = await json<any>(await request(`/api/tasks?module=Scale%20sample&limit=100${suffix}`, "GET"));
			expect(page.tasks.length).toBeLessThanOrEqual(100);
			page.tasks.forEach((task: any) => ids.add(task.id));
			cursor = page.nextCursor ?? ""; pages++;
		} while (cursor);
		expect(ids.size).toBe(1500);
		expect(pages).toBe(15);
	});

	it("paginates public activity and contributions on the backend with combined filters", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const actor = await credential("Public history actor", "collaborator", "history-agent");
		const task = await addTask("Public history pagination task", 50, undefined, "HistoryPage");
		await db.batch(Array.from({ length: 30 }, (_, index) => db.prepare("INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at) VALUES (?,?,?,'task.claimed','{}',?)")
			.bind(`page-event-${String(index).padStart(2,"0")}`, task.id, actor.collaboratorId, 1900000000 - index)));
		const first = await json<any>(await request("/api/activity?limit=25&type=task.claimed&module=HistoryPage&contributor=public-history-actor&period=all", "GET"));
		const second = await json<any>(await request(`/api/activity?limit=25&type=task.claimed&module=HistoryPage&contributor=public-history-actor&period=all&cursor=${encodeURIComponent(first.nextCursor)}`, "GET"));
		expect(first.items).toHaveLength(25); expect(second.items).toHaveLength(5); expect(first.nextCursor).toBeTruthy();
		expect(first.items[0].createdAt).toBeGreaterThan(first.items[24].createdAt);
		expect([...first.items,...second.items].every((item:any)=>item.module==="HistoryPage"&&item.actor==="public-history-actor")).toBe(true);

		const contributionIds:string[]=[];
		for(let index=0;index<27;index++){
			const taskRow=await addTask(`Contribution page ${index}`,50,undefined,"HistoryPage"), submissionId=`public-page-submission-${String(index).padStart(2,"0")}`, sha=(index+1).toString(16).padStart(40,"0"); contributionIds.push(submissionId);
			await db.prepare("UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id=?,lease_until=unixepoch()+3600 WHERE id=?").bind(actor.agentId,`history-lease-${index}`,taskRow.id).run();
			await db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES (?,?,?,?,NULL,'Public page test','pending',?,?,?)")
				.bind(submissionId,taskRow.id,actor.agentId,sha,1900000000-index,actor.githubUserId,"public-history-actor").run();
		}
		const contributions = await json<any>(await request("/api/contributions?limit=25&module=HistoryPage&contributor=public-history-actor&status=pending&period=all","GET"));
		const older = await json<any>(await request(`/api/contributions?limit=25&module=HistoryPage&contributor=public-history-actor&status=pending&period=all&cursor=${encodeURIComponent(contributions.nextCursor)}`,"GET"));
		expect(contributions.items).toHaveLength(25); expect(older.items).toHaveLength(2); expect(new Set([...contributions.items,...older.items].map((item:any)=>item.id)).size).toBe(27);
	});

	it("provides a stable ten-person ranking cursor and excludes expired reservations", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		for(let index=0;index<12;index++){
			const collaboratorId=`rank-page-person-${String(index).padStart(2,"0")}`,agentId=`rank-page-agent-${String(index).padStart(2,"0")}`,taskId=`rank-page-task-${String(index).padStart(2,"0")}`,submissionId=`rank-page-submission-${String(index).padStart(2,"0")}`,sha=(index+500).toString(16).padStart(40,"0"),userId=81000+index;
			await db.batch([
				db.prepare("INSERT INTO collaborators (id,name,created_at,github_user_id,github_login) VALUES (?, ?,unixepoch(),?,?)").bind(collaboratorId,`Rank Person ${index}`,userId,`rank-person-${String(index).padStart(2,"0")}`),
				db.prepare("INSERT INTO agents (id,collaborator_id,name,created_at) VALUES (?,?,?,unixepoch())").bind(agentId,collaboratorId,`Rank Agent ${index}`),
				db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,assignee_agent_id,lease_id,lease_until,created_at,updated_at,module) VALUES (?,?,?,'Verified',50,'claimed',?,?,?,unixepoch()+3600,unixepoch(),unixepoch(),'Ranking')").bind(taskId,`Rank task ${index}`,"Ranking test",collaboratorId,agentId,`rank-lease-${index}`),
				db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES (?,?,?, ?,NULL,'Rank contribution','pending',unixepoch(),?,?)").bind(submissionId,taskId,agentId,sha,userId,`rank-person-${String(index).padStart(2,"0")}`),
				db.prepare("UPDATE tasks SET status='accepted',lease_id=NULL,lease_until=NULL,assignee_agent_id=NULL WHERE id=?").bind(taskId),
				db.prepare("UPDATE submissions SET status='accepted' WHERE id=?").bind(submissionId),
				db.prepare("INSERT INTO integrations (id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at) VALUES (?,?,?,?,?,?,unixepoch())").bind(`rank-page-integration-${String(index).padStart(2,"0")}`,taskId,submissionId,sha,(index+900).toString(16).padStart(40,"0"),collaboratorId),
			]);
		}
		const winningAgentId="rank-page-agent-00",winningCollaboratorId="rank-page-person-00";
		for(let bonus=0;bonus<3;bonus++){
			const taskId=`rank-page-bonus-task-${bonus}`,submissionId=`rank-page-bonus-submission-${bonus}`,sha=(950+bonus).toString(16).padStart(40,"0");
			await db.batch([
				db.prepare("INSERT INTO tasks (id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at,module) VALUES (?,?,?,'Verified',50,'accepted',?,unixepoch(),unixepoch(),'Ranking')").bind(taskId,`Rank bonus integration ${bonus}`,"Ranking metric fixture",adminId),
				db.prepare("INSERT INTO submissions (id,task_id,agent_id,commit_sha,pull_request_url,summary,status,created_at,submitted_github_user_id,submitted_github_login) VALUES (?,?,?, ?,NULL,'Rank contribution','accepted',unixepoch(),81000,'rank-person-00')").bind(submissionId,taskId,winningAgentId,sha),
				db.prepare("INSERT INTO integrations (id,task_id,submission_id,submitted_commit_sha,merge_commit_sha,integrated_by,integrated_at) VALUES (?,?,?,?,?,?,unixepoch())").bind(`rank-page-bonus-integration-${bonus}`,taskId,submissionId,sha,(980+bonus).toString(16).padStart(40,"0"),winningCollaboratorId),
			]);
		}
		const pageOne=await json<any>(await request("/api/ranking?measure=integrated&module=Ranking&period=all&limit=10","GET"));
		const pageTwo=await json<any>(await request(`/api/ranking?measure=integrated&module=Ranking&period=all&limit=10&cursor=${encodeURIComponent(pageOne.nextCursor)}`,"GET"));
		expect(pageOne.items).toHaveLength(10);expect(pageTwo.items).toHaveLength(2);expect(new Set([...pageOne.items,...pageTwo.items].map((person:any)=>person.login)).size).toBe(12);
		expect(pageOne.items[0]).toMatchObject({ login:"rank-person-00",metric:4 });
		expect([...pageOne.items,...pageTwo.items].map((person:any)=>person.login)).toEqual(Array.from({length:12},(_,index)=>`rank-person-${String(index).padStart(2,"0")}`));

		await db.prepare("UPDATE tasks SET status='open',assignee_agent_id=NULL,lease_id=NULL,lease_until=NULL WHERE status='claimed'").run();
		const reservationOwner=await credential("Reservation page owner","collaborator","lease-demo-agent"), activeTasks=[];
		for(let index=0;index<11;index++)activeTasks.push(await addTask(`Currently reserved task ${index}`,50,undefined,"LeasePage"));
		const expiredTask=await addTask("Expired reservation task",50,undefined,"LeasePage");
		await db.batch([
			...activeTasks.map((task:any,index:number)=>db.prepare("UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id=?,lease_until=unixepoch()+?,updated_at=unixepoch()-120 WHERE id=?").bind(reservationOwner.agentId,`test-active-lease-${index}`,3600+index,task.id)),
			db.prepare("UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id='test-expired-lease',lease_until=unixepoch()-10,updated_at=unixepoch()-3600 WHERE id=?").bind(reservationOwner.agentId,expiredTask.id),
		]);
		const reservations=await json<any>(await request("/api/reservations?limit=10","GET"));
		const nextReservations=await json<any>(await request(`/api/reservations?limit=10&cursor=${encodeURIComponent(reservations.nextCursor)}`,"GET"));
		expect(reservations.items).toHaveLength(10);expect(nextReservations.items).toHaveLength(1);expect(reservations.nextCursor).toBeTruthy();
		expect(new Set([...reservations.items,...nextReservations.items].map((item:any)=>item.taskId)).size).toBe(11);
		expect([...reservations.items,...nextReservations.items].some((item:any)=>item.taskId===expiredTask.id)).toBe(false);
	});

	it("seeds the functional roadmap as planned and computes coverage separately from task progress", async () => {
		const response = await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any);
		expect(response.status).toBe(200);
		const data = await json<any>(response);
		expect(data.milestones.map((item: any) => item.id)).toEqual(["foundation","prototype","alpha","beta","rc","stable"]);
		expect(data.categories).toHaveLength(18);
		expect(data.summary.total).toBe(278);
		expect(data.summary.verified).toBe(0);
		expect(data.summary.nextRelease).toMatchObject({ milestoneId: "prototype", verified: 0, total: 45 });
		const states = await db.prepare("SELECT state,COUNT(*) AS n FROM roadmap_feature_status WHERE scenario='actual' GROUP BY state").all<any>();
		expect(states.results).toEqual([{ state: "planned", n: 278 }]);
	});

	it("migrates exactly the versioned catalog without changing IDs, scope, or unrelated records", async () => {
		const { catalogHash: referenceHash, ...referenceCatalog } = roadmapMigrationReference;
		const rows = await db.prepare(`SELECT f.id,f.category_id AS categoryId,f.title,f.description,f.milestone_id AS milestoneId,f.is_required AS required,
			f.acceptance_criteria_json AS acceptanceCriteria,f.upstream_references_json AS upstreamReferences FROM roadmap_features f WHERE f.active=1 ORDER BY f.id`).all<any>();
		const normalized = rows.results.map((row: any) => ({ ...row, required: Boolean(row.required), acceptanceCriteria: JSON.parse(row.acceptanceCriteria), upstreamReferences: JSON.parse(row.upstreamReferences) }));
		expect(normalized).toEqual([...roadmapMigrationReference.features].sort((a: any, b: any) => a.id.localeCompare(b.id)).map((feature: any) => ({ ...feature, required: Boolean(feature.required) })));
		const counts = await db.prepare(`SELECT (SELECT COUNT(*) FROM roadmap_features WHERE active=1) AS featureCount,
			(SELECT COUNT(*) FROM roadmap_categories) AS categoryCount,(SELECT COUNT(*) FROM roadmap_milestones) AS milestoneCount,
			(SELECT COUNT(*) FROM release_acceptance_criteria) AS acceptanceCount`).first<any>();
		const acceptanceCount = Object.values(roadmapMigrationReference.releaseAcceptanceCriteria).reduce((sum: number, items: any) => sum + items.length, 0);
		expect(counts).toEqual({ featureCount: 278, categoryCount: 18, milestoneCount: 6, acceptanceCount });
		const imported = await db.prepare("SELECT catalog_hash AS hash,catalog_version AS version,source_revision AS revision,feature_count AS count FROM roadmap_catalog_imports WHERE catalog_version=?").bind(roadmapMigrationReference.catalogVersion).first<any>();
		expect(imported).toEqual({ hash: referenceHash, version: roadmapMigrationReference.catalogVersion, revision: roadmapMigrationReference.source.reviewedMasterRevision, count: 278 });
		const history = await db.prepare("SELECT json_extract(details_json,'$.catalogHash') AS hash FROM roadmap_change_history WHERE action='catalog.migration_applied' AND json_extract(details_json,'$.catalogVersion')=?").bind(roadmapMigrationReference.catalogVersion).first<any>();
		expect(history?.hash).toBe(imported.hash);
		const legacyImport = await db.prepare("SELECT catalog_hash AS hash FROM roadmap_catalog_imports WHERE catalog_version='1.0.0'").first<any>();
		const legacyHistory = await db.prepare("SELECT json_extract(details_json,'$.catalogHash') AS hash FROM roadmap_change_history WHERE id='roadmap-initial-catalog'").first<any>();
		const reconciliation = await db.prepare("SELECT json_extract(details_json,'$.recordedHash') AS recordedHash,json_extract(details_json,'$.registeredHash') AS registeredHash FROM roadmap_change_history WHERE id='roadmap-v1.0.0-hash-reconciliation'").first<any>();
		expect(legacyHistory.hash).toBe(legacyImport.hash);
		expect(reconciliation).toEqual({ recordedHash: "6a3d09c23f0e0766df7ab03c3ce54f1e5c429acf1636d06debaa7ce3f715b2ef", registeredHash: legacyImport.hash });
		const admin = await createWebSession((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id);
		const reimport = await webRequest("/api/admin/roadmap/import", "POST", admin, referenceCatalog);
		expect(await json<any>(reimport)).toMatchObject({ imported: false, unchanged: true, catalogHash: referenceHash });
	});

	it("authorizes, audits, invalidates, and counts persisted release acceptance criteria independently", async () => {
		const criterion = await db.prepare("SELECT id,state FROM release_acceptance_criteria WHERE milestone_id='prototype' ORDER BY id LIMIT 1").first<any>();
		const before = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any));
		expect(before.milestones[1].acceptanceReadiness).toMatchObject({ verified: 0, total: 6 });
		expect(before.milestones[1].complete).toBe(false);
		const contributor = await credential("Acceptance denied", "collaborator", "acceptance-denied"), denied = await createWebSession(contributor.collaboratorId);
		expect((await webRequest(`/api/admin/roadmap/acceptance/${criterion.id}`, "PATCH", denied, { state: "verified", evidenceUrl: "https://example.org/proof", reason: "Unauthorized attempt" })).status).toBe(403);
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, admin = await createWebSession(adminId);
		expect((await webRequest(`/api/admin/roadmap/acceptance/${criterion.id}`, "PATCH", admin, { state: "verified", reason: "Evidence must be required" })).status).toBe(409);
		const testing = await webRequest(`/api/admin/roadmap/acceptance/${criterion.id}`, "PATCH", admin, { state: "testing", reason: "Integration fixture is ready" });
		expect(testing.status).toBe(200);
		const verified = await webRequest(`/api/admin/roadmap/acceptance/${criterion.id}`, "PATCH", admin, { state: "verified", evidenceUrl: "https://example.org/prototype-check", reason: "Authorized fixture confirms the milestone criterion" });
		expect(verified.status).toBe(200);
		const after = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any));
		expect(after.milestones[1].acceptanceReadiness).toMatchObject({ verified: 1, total: 6 });
		expect(after.milestones[1].complete).toBe(false);
		expect(after.summary.nextRelease).toEqual(before.summary.nextRelease);
		const invalidated = await webRequest(`/api/admin/roadmap/acceptance/${criterion.id}`, "PATCH", admin, { state: "testing", reason: "Public evidence was withdrawn" });
		expect(invalidated.status).toBe(200);
		const row = await db.prepare("SELECT state,evidence_url AS evidenceUrl,verified_by AS verifiedBy,verified_at AS verifiedAt FROM release_acceptance_criteria WHERE id=?").bind(criterion.id).first<any>();
		expect(row).toMatchObject({ state: "testing", verifiedBy: null, verifiedAt: null });
		const history = await db.prepare("SELECT action,actor_id AS actorId,reason FROM release_acceptance_history WHERE criterion_id=? ORDER BY created_at,id").bind(criterion.id).all<any>();
		expect(history.results).toHaveLength(3);
		expect(history.results.map((item: any) => item.action)).toEqual(expect.arrayContaining(["acceptance.updated", "acceptance.verified", "acceptance.invalidated"]));
		expect(history.results.every((item: any) => item.actorId === adminId && item.reason.length >= 8)).toBe(true);
	});

	it("keeps optional requirements out of release readiness and restricts roadmap changes to maintainers", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
		const adminSession = await createWebSession(adminId), contributor = await credential("Roadmap denied contributor", "collaborator", "roadmap-denied");
		const contributorSession = await createWebSession(contributor.collaboratorId);
		const featurePath = "/api/admin/roadmap/features/networking.authentication";
		const browserHeaderRequest = await worker.fetch(new Request(`https://rustkore.test${featurePath}`, {
			method: "PATCH", headers: { cookie: adminSession.cookie, origin: "https://rustkore.test", "content-type": "application/json", "x-rustkore-csrf": adminSession.csrf },
			body: JSON.stringify({ state: "developing", reason: "Browser shaped Roadmap state change" }),
		}), runtimeEnv as any);
		expect(browserHeaderRequest.status).toBe(403);
		expect(await db.prepare("SELECT state FROM roadmap_feature_status WHERE feature_id='networking.authentication' AND scenario='actual'").first<any>()).toEqual({ state: "planned" });
		const correctedBrowserRequest = await webRequest(featurePath, "PATCH", adminSession, { state: "developing", reason: "Browser shaped Roadmap state change" });
		expect(correctedBrowserRequest.status).toBe(200);
		expect(await db.prepare("SELECT state,updated_by FROM roadmap_feature_status WHERE feature_id='networking.authentication' AND scenario='actual'").first<any>()).toEqual({ state: "developing", updated_by: adminId });
		const deniedOperations = await Promise.all([
			webRequest("/api/admin/roadmap/features/commerce.barter", "PATCH", contributorSession, { state: "verified", reason: "Attempt unauthorized verification" }),
			webRequest("/api/admin/roadmap/features/commerce.barter/evidence", "POST", contributorSession, { url: "https://example.org/unauthorized-proof", label: "Unauthorized evidence", description: "Must not be accepted from a contributor." }),
			webRequest("/api/admin/roadmap/features/commerce.barter/tasks", "POST", contributorSession, { taskId: "no-such-task" }),
			webRequest("/api/admin/roadmap/import", "POST", contributorSession, roadmapCatalogFixture),
			webRequest("/api/admin/roadmap/evidence/no-such-evidence", "PATCH", contributorSession, { valid: false, reason: "Attempt unauthorized invalidation" }),
		]);
		expect(deniedOperations.map((response) => response.status)).toEqual([403, 403, 403, 403, 403]);
		const evidence = await webRequest("/api/admin/roadmap/features/commerce.barter/evidence", "POST", adminSession, { url: "https://example.org/optional-validation", label: "Optional test evidence", description: "Validated in an isolated automated test." });
		expect(evidence.status).toBe(201);
		const verified = await webRequest("/api/admin/roadmap/features/commerce.barter", "PATCH", adminSession, { state: "verified", reason: "Optional requirement verified using test evidence." });
		expect(verified.status).toBe(200);
		const roadmapResponse = await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any), roadmap = await json<any>(roadmapResponse);
		expect(roadmap.summary.verified).toBe(1);
		expect(roadmap.summary.nextRelease).toMatchObject({ milestoneId: "prototype", verified: 0, total: 45 });
	});

	it("invalidates a verified feature when its last public evidence is invalidated and records history", async () => {
		const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id, session = await createWebSession(adminId);
		const proof = await webRequest("/api/admin/roadmap/features/networking.authentication/evidence", "POST", session, { url: "https://example.org/networking-proof", label: "Protocol test", description: "Local deterministic integration validation." });
		const proofBody = await json<any>(proof);
		const setTesting = await webRequest("/api/admin/roadmap/features/networking.authentication", "PATCH", session, { state: "testing", reason: "Automated proof is ready for maintainer verification." });
		expect(setTesting.status).toBe(200);
		const verify = await webRequest("/api/admin/roadmap/features/networking.authentication", "PATCH", session, { state: "verified", reason: "Protocol test confirms the acceptance criteria." });
		expect(verify.status).toBe(200);
		const afterVerify = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any));
		expect(afterVerify.summary.verified).toBe(2);
		expect(afterVerify.summary.nextRelease).toMatchObject({ milestoneId: "prototype", verified: 1, total: 45 });
		const invalidated = await webRequest(`/api/admin/roadmap/evidence/${proofBody.evidenceId}`, "PATCH", session, { valid: false, reason: "Evidence was found to be incomplete." });
		expect(invalidated.status).toBe(200);
		const feature = await db.prepare("SELECT state,verified_by,verified_at FROM roadmap_feature_status WHERE feature_id='networking.authentication' AND scenario='actual'").first<any>();
		expect(feature).toMatchObject({ state: "testing", verified_by: null, verified_at: null });
		const afterInvalidation = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any));
		expect(afterInvalidation.summary.verified).toBe(1);
		expect(afterInvalidation.summary.nextRelease).toMatchObject({ milestoneId: "prototype", verified: 0, total: 45 });
		const evidenceRow = await db.prepare("SELECT created_by,is_valid FROM roadmap_feature_evidence WHERE id=?").bind(proofBody.evidenceId).first<any>();
		expect(evidenceRow).toMatchObject({ created_by: adminId, is_valid: 0 });
		const history = await webRequest("/api/admin/roadmap/history?limit=25", "GET", session), body = await json<any>(history);
		expect(body.items.some((item: any) => item.action === "feature.invalidated" && item.actor === "test-admin")).toBe(true);
		expect(body.items.some((item: any) => item.action === "feature.evidence_added" && item.actor === "test-admin")).toBe(true);
	});

	it("keeps demonstration roadmap state isolated and rejects demo mode on public hosts", async () => {
		const local = await worker.fetch(new Request("http://localhost/api/roadmap?scenario=demo"), runtimeEnv as any);
		expect(local.status).toBe(200); expect((await json<any>(local)).scenario).toBe("demo");
		const publicAttempt = await worker.fetch(new Request("https://rustkore.test/api/roadmap?scenario=demo"), runtimeEnv as any);
		expect(publicAttempt.status).toBe(403);
		const actual = await worker.fetch(new Request("https://rustkore.test/api/roadmap"), runtimeEnv as any);
		expect((await json<any>(actual)).summary.verified).toBe(1);
	});

	it("filters functional requirements and paginates only the selected catalog slice", async () => {
		const firstResponse = await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?category=networking&milestone=prototype&state=planned&limit=2"), runtimeEnv as any);
		expect(firstResponse.status).toBe(200);
		const first = await json<any>(firstResponse);
		expect(first.features).toHaveLength(2);
		expect(first.features.every((feature: any) => feature.categoryId === "networking" && feature.milestoneId === "prototype" && feature.state === "planned")).toBe(true);
		expect(first.nextCursor).toBeTruthy();
		const secondResponse = await worker.fetch(new Request(`https://rustkore.test/api/roadmap/features?category=networking&milestone=prototype&state=planned&limit=2&cursor=${encodeURIComponent(first.nextCursor)}`), runtimeEnv as any);
		const second = await json<any>(secondResponse);
		expect(second.features.every((feature: any) => feature.categoryId === "networking" && feature.milestoneId === "prototype" && feature.state === "planned")).toBe(true);
		expect(second.features.some((feature: any) => first.features.some((prior: any) => prior.id === feature.id))).toBe(false);
		const invalidState = await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?state=unknown"), runtimeEnv as any);
		expect(invalidState.status).toBe(400);
		const byId = await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?q=networking.authentication"), runtimeEnv as any);
		expect(byId.status).toBe(200);
		expect((await json<any>(byId)).features.map((feature: any) => feature.id)).toContain("networking.authentication");
		const byAcceptanceEvidence = await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?q=sanitized%20packet%2Fstate%20trace"), runtimeEnv as any);
		expect(byAcceptanceEvidence.status).toBe(200);
		expect((await json<any>(byAcceptanceEvidence)).features.map((feature: any) => feature.id)).toContain("networking.authentication");
		const searchPageOneResponse = await worker.fetch(new Request("https://rustkore.test/api/roadmap/features?q=server&limit=2"), runtimeEnv as any);
		const searchPageOne = await json<any>(searchPageOneResponse);
		expect(searchPageOneResponse.status).toBe(200);
		expect(searchPageOne.features).toHaveLength(2);
		expect(searchPageOne.nextCursor).toBeTruthy();
		const searchPageTwoResponse = await worker.fetch(new Request(`https://rustkore.test/api/roadmap/features?q=server&limit=2&cursor=${encodeURIComponent(searchPageOne.nextCursor)}`), runtimeEnv as any);
		const searchPageTwo = await json<any>(searchPageTwoResponse);
		expect(searchPageTwoResponse.status).toBe(200);
		expect(searchPageTwo.features.length).toBeGreaterThan(0);
		expect(searchPageTwo.features.some((feature: any) => searchPageOne.features.some((prior: any) => prior.id === feature.id))).toBe(false);
	});

	it("imports roadmap catalog idempotently while preserving status and task associations", async () => {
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
		const duplicateWithoutFlowCookie = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=local-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: session.cookie } }), discordEnv as any);
		expect(duplicateWithoutFlowCookie.headers.get("location")).toContain("discord-link=failed");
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
		expect((await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=local-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any)).headers.get("location")).toContain("discord-link=failed");
	});

	it.each([
		{ label: "lowercase bearer", tokenType: "bearer", scope: "identify" },
		{ label: "uppercase bearer", tokenType: "BEARER", scope: "identify" },
		{ label: "RFC omitted scope", tokenType: "Bearer", scope: undefined },
	])("accepts $label token responses with only the requested Discord scope", async ({ tokenType, scope }) => {
		const member = await credential(`Discord OAuth response ${tokenType}-${scope ?? "omitted"}`, "collaborator", `discord-oauth-response-${tokenType}-${scope ?? "omitted"}`), session = await createWebSession(member.collaboratorId);
		const externalId = tokenType === "bearer" ? "111111111111111111" : tokenType === "BEARER" ? "112111111111111111" : "113111111111111111";
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary-token", token_type: tokenType, ...(scope ? { scope } : {}) });
				if (request.url.endsWith("/users/@me")) return Response.json({ id: externalId, username: "response-user", global_name: null, avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=linked");
		expect(await db.prepare("SELECT external_user_id FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ external_user_id: externalId });
	});

	it.each([
		{ label: "additional scope", tokenType: "Bearer", scope: "identify email", expires_in: undefined, expectedReason: "token_scope_invalid" },
		{ label: "empty scope", tokenType: "Bearer", scope: "", expires_in: undefined, expectedReason: "token_scope_invalid" },
		{ label: "non-string scope", tokenType: "Bearer", scope: 42, expires_in: undefined, expectedReason: "token_scope_invalid" },
		{ label: "incompatible token type", tokenType: "MAC", scope: "identify", expires_in: undefined, expectedReason: "token_scope_invalid" },
		{ label: "malformed expiration", tokenType: "Bearer", scope: "identify", expires_in: "soon", expectedReason: "token_response_invalid" },
	])("rejects Discord token response with $label", async ({ tokenType, scope, expires_in, expectedReason }) => {
		const member = await credential(`Discord malformed token response ${tokenType}-${String(scope)}`, "collaborator", `discord-malformed-token-${tokenType}-${String(scope)}`), session = await createWebSession(member.collaboratorId);
		let identityCalls = 0, revokeCalls = 0;
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary-token", token_type: tokenType, scope, ...(expires_in === undefined ? {} : { expires_in }) });
				if (request.url.endsWith("/users/@me")) { identityCalls++; return Response.json({ id: "333333333333333333", username: "must-not-link", global_name: null, avatar: null }); }
				if (request.url.endsWith("/token/revoke")) { revokeCalls++; return new Response(null, { status: 204 }); }
				return new Response("unexpected", { status: 404 });
			} } };
		try {
			const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
			const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
			expect(callback.headers.get("location")).toContain("discord-link=failed");
			expect(identityCalls).toBe(0);
			expect(revokeCalls).toBe(1);
			expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
			expect(warn).toHaveBeenCalledWith("Discord OAuth link stopped", { reason: expectedReason });
		} finally { warn.mockRestore(); }
	});

	it("does not retry an uncertain Discord authorization-code exchange", async () => {
		const member = await credential("Discord OAuth uncertain code exchange", "collaborator", "discord-oauth-uncertain-code"), session = await createWebSession(member.collaboratorId);
		let exchangeCalls = 0;
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) { if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; throw new Error("synthetic connection loss after request dispatch"); } return new Response("unexpected", { status: 500 }); } } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=uncertain&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=failed");
		expect(exchangeCalls).toBe(1);
	});

	it("reserves callback time for token revocation when identity lookup exhausts its budget", async () => {
		const member = await credential("Discord OAuth revocation reserve", "collaborator", "discord-oauth-revocation-reserve"), session = await createWebSession(member.collaboratorId);
		let exchangeCalls = 0, identityCalls = 0, revokeCalls = 0, clock = 0;
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; clock += 5_000; return Response.json({ access_token: "temporary-token", token_type: "Bearer", scope: "identify" }); }
				if (request.url.endsWith("/users/@me")) { identityCalls++; clock += 5_000; return new Response("temporarily unavailable", { status: 503 }); }
				if (request.url.endsWith("/token/revoke")) { revokeCalls++; return new Response(null, { status: 204 }); }
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
		clock = Date.now();
		const dateNow = vi.spyOn(Date, "now").mockImplementation(() => clock);
		try {
			const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
			expect(callback.headers.get("location")).toContain("discord-link=failed");
			expect(exchangeCalls).toBe(1);
			expect(identityCalls).toBe(2);
			expect(revokeCalls).toBe(1);
			expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
		} finally { dateNow.mockRestore(); }
	});

	it("retries transient Discord identity and revocation failures while keeping the flow reserved", async () => {
		const member = await credential("Discord OAuth safe retries", "collaborator", "discord-oauth-safe-retries"), session = await createWebSession(member.collaboratorId);
		let identityCalls = 0, identityRetryAfterStartedAt = 0, revokeCalls = 0, releaseRevocation!: () => void;
		const revokeGate = new Promise<void>(resolve => { releaseRevocation = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary-token", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) { identityCalls++; if (identityCalls === 1) { identityRetryAfterStartedAt = Date.now(); return new Response("transient", { status: 429, headers: { "retry-after": "1" } }); } return Response.json({ id: "222222222222222222", username: "retry-user", global_name: null, avatar: null }); }
				if (request.url.endsWith("/token/revoke")) { revokeCalls++; if (revokeCalls === 1) return new Response("transient", { status: 503, headers: { "retry-after": "0" } }); await revokeGate; return new Response(null, { status: 204 }); }
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callbackPromise = worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		await vi.waitFor(async () => expect(revokeCalls).toBe(2), { timeout: 3000 });
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "exchanging" });
		const concurrentStart = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv);
		expect(concurrentStart.status).toBe(409);
		releaseRevocation();
		expect((await callbackPromise).headers.get("location")).toContain("discord-link=linked");
		expect(identityCalls).toBe(2);
		expect(Date.now() - identityRetryAfterStartedAt).toBeGreaterThanOrEqual(900);
		expect(revokeCalls).toBe(2);
	});

	it("keeps a failed identity exchange reserved until its token revocation finishes", async () => {
		const member = await credential("Discord revocation ordering", "collaborator", "discord-revocation-ordering"), session = await createWebSession(member.collaboratorId);
		let enteredRevocation!: () => void, finishRevocation!: () => void, revokeCalls = 0;
		const revocationStarted = new Promise<void>(resolve => { enteredRevocation = resolve; }), revocationResult = new Promise<void>(resolve => { finishRevocation = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) return Response.json({ access_token: "temporary-token", token_type: "Bearer", scope: "identify" });
				if (request.url.endsWith("/users/@me")) return new Response("definitive denial", { status: 403 });
				if (request.url.endsWith("/token/revoke")) { if (++revokeCalls === 1) return new Response("temporary revoke error", { status: 503, headers: { "retry-after": "0" } }); enteredRevocation(); await revocationResult; return new Response(null, { status: 204 }); }
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0], flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const callbackPromise = worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		await revocationStarted;
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "exchanging" });
		expect((await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv)).status).toBe(409);
		finishRevocation();
		expect((await callbackPromise).headers.get("location")).toContain("discord-link=failed");
		expect(revokeCalls).toBe(2);
		expect(await db.prepare("SELECT stage FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled" });
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeNull();
	});

	it("retries transport failures only for identity lookup and token revocation", async () => {
		const member = await credential("Discord retry transport", "collaborator", "discord-retry-transport"), session = await createWebSession(member.collaboratorId);
		let identityCalls = 0, revokeCalls = 0, exchangeCalls = 0;
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; return Response.json({ access_token: "temporary-token", token_type: "Bearer", scope: "identify" }); }
				if (request.url.endsWith("/users/@me")) { if (++identityCalls === 1) throw new Error("synthetic transport failure"); return Response.json({ id: "558558558558558558", username: "transport-retry-user", global_name: null, avatar: null }); }
				if (request.url.endsWith("/token/revoke")) { if (++revokeCalls === 1) throw new Error("synthetic transport failure"); return new Response(null, { status: 204 }); }
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=linked");
		expect(exchangeCalls).toBe(1);
		expect(identityCalls).toBe(2);
		expect(revokeCalls).toBe(2);
	});

	it("keeps a single Discord callback alive through waitUntil after client disconnect", async () => {
		const member = await credential("Discord callback waitUntil", "collaborator", "discord-callback-wait-until"), session = await createWebSession(member.collaboratorId);
		let enteredExchange!: () => void, finishExchange!: (response: Response) => void, background: Promise<void> | null = null, exchangeCalls = 0;
		const exchangeStarted = new Promise<void>(resolve => { enteredExchange = resolve; }), exchangeResult = new Promise<Response>(resolve => { finishExchange = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; enteredExchange(); return exchangeResult; }
				if (request.url.endsWith("/users/@me")) return Response.json({ id: "446444444444444444", username: "continued-user", global_name: null, avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl), flowCookie = started.headers.get("set-cookie")!.split(";")[0];
		const controller = new AbortController(), request = new Request(`https://rustkore.test/auth/discord/callback?code=code&state=${encodeURIComponent(authorization.searchParams.get("state")!)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` }, signal: controller.signal });
		const context = { waitUntil(promise: Promise<unknown>) { expect(background).toBeNull(); background = promise.then(() => undefined); } };
		const responsePromise = worker.fetch(request, discordEnv as any, context as any);
		await exchangeStarted;
		expect(background).toBeTruthy();
		controller.abort();
		finishExchange(Response.json({ access_token: "temporary-token", token_type: "Bearer", scope: "identify" }));
		await background;
		expect((await responsePromise).headers.get("location")).toContain("discord-link=linked");
		expect(exchangeCalls).toBe(1);
		expect(await db.prepare("SELECT 1 FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first()).toBeTruthy();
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

	it("keeps legacy confirmations read-only and allows their safe restart", async () => {
		const member = await credential("Discord legacy flow", "collaborator", "discord-legacy-flow"), session = await createWebSession(member.collaboratorId);
		const flowId = crypto.randomUUID().replaceAll("-", ""), state = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""), digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state))), stateHash = [...digest].map(value => value.toString(16).padStart(2, "0")).join(""), sessionValue = session.cookie.match(/rk_session=([^;]+)/)![1], sessionDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionValue))), sessionHash = [...sessionDigest].map(value => value.toString(16).padStart(2, "0")).join("");
		await db.prepare("INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,external_user_id,username,display_name,avatar_hash,expires_at,created_at) VALUES (?,?,'confirm',?,?,?,NULL,?,'legacy-user','Legacy User',NULL,unixepoch()+600,unixepoch())")
			.bind(stateHash, flowId, member.collaboratorId, sessionHash, "https://rustkore.test", "777777777777777779").run();
		const ownerSession = { ...session, cookie: `${session.cookie}; rk_discord_flow_${flowId}=${state}` };
		const before = await db.prepare("SELECT stage,external_user_id,username FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>();
		const legacyRead = await json<any>(await webRequest("/api/me", "GET", ownerSession, undefined, runtimeEnv));
		expect(legacyRead.discordAccount).toBeNull();
		expect(legacyRead).toMatchObject({ discordLinkBusy: true, discordLinkRecoveryRequired: true, discordLinkProcessing: null });
		expect(legacyRead).not.toHaveProperty("discordLinkPending");
		expect(await db.prepare("SELECT stage,external_user_id,username FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual(before);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ count: 0 });
		const configured = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback" };
		const restarted = await webRequest("/api/me/discord/link", "POST", ownerSession, { restart: true }, configured);
		expect(restarted.status).toBe(200);
		const restartedFlowId = [...restarted.headers.get("set-cookie")!.matchAll(/rk_discord_flow_([^=]+)=/g)].at(-1)![1];
		expect(restartedFlowId).not.toBe(flowId);
		expect(await db.prepare("SELECT stage,external_user_id,username FROM discord_link_flows WHERE flow_id=?").bind(flowId).first<any>()).toEqual({ stage: "cancelled", external_user_id: null, username: null });
		expect(await db.prepare("SELECT stage,external_user_id,username,display_name FROM discord_link_flows WHERE flow_id=?").bind(restartedFlowId).first<any>()).toMatchObject({ stage: "authorize", external_user_id: null, username: null, display_name: null });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ count: 0 });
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

	it("reports linked to a callback that loses the claim race after the winning callback consumes its flow", async () => {
		const member = await credential("Discord callback claim race", "collaborator", "discord-callback-claim-race"), session = await createWebSession(member.collaboratorId);
		const externalId = "535353535353535353"; let exchangeCalls = 0, candidateReads = 0, releaseBothReads!: () => void, releaseSecondCallback!: () => void;
		const bothCandidateReads = new Promise<void>(resolve => { releaseBothReads = resolve; }), secondCallbackGate = new Promise<void>(resolve => { releaseSecondCallback = resolve; });
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback",
			discord_api: { async fetch(request: Request) {
				if (request.url.endsWith("/oauth2/token")) { exchangeCalls++; return Response.json({ access_token: "short-lived", token_type: "Bearer", scope: "identify" }); }
				if (request.url.endsWith("/users/@me")) return Response.json({ id: externalId, username: "race-user", global_name: "Race User", avatar: null });
				if (request.url.endsWith("/token/revoke")) return new Response(null, { status: 204 });
				return new Response("unexpected", { status: 404 });
			} } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl);
		const state = authorization.searchParams.get("state")!, flowCookie = discordFlowSetCookie(started), flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1];
		const barrierDb = new Proxy(db, { get(targetDb, property) {
			if (property === "prepare") return (sql: string) => {
				const statement = targetDb.prepare(sql);
				if (!sql.includes("SELECT flow_id AS flowId,stage,expires_at AS expiresAt FROM discord_link_flows")) return statement;
				return new Proxy(statement, { get(target, method) {
					if (method === "bind") return (...values: unknown[]) => new Proxy(target.bind(...values), { get(bound, operation) {
						if (operation === "first") return async (...args: unknown[]) => {
							const result = await bound.first(...args);
							candidateReads++;
							if (candidateReads === 1) await bothCandidateReads;
							else if (candidateReads === 2) { releaseBothReads(); await secondCallbackGate; }
							return result;
						};
						const value = Reflect.get(bound, operation, bound); return typeof value === "function" ? value.bind(bound) : value;
					} });
					const value = Reflect.get(target, method, target); return typeof value === "function" ? value.bind(target) : value;
				} });
			};
			const value = Reflect.get(targetDb, property, targetDb); return typeof value === "function" ? value.bind(targetDb) : value;
		} }) as D1Database;
		const callback = (code: string) => worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=${code}&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), { ...discordEnv, rustkore_db: barrierDb } as any);
		const winningCallback = callback("winner-code");
		const losingCallback = callback("duplicate-code");
		const winner = await winningCallback;
		releaseSecondCallback();
		const loser = await losingCallback;
		expect(candidateReads).toBe(2);
		expect(winner.headers.get("location")).toContain("discord-link=linked");
		expect(loser.headers.get("location")).toContain("discord-link=linked");
		expect(exchangeCalls).toBe(1);
		expect(await db.prepare("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ count: 1 });
		expect(await db.prepare("SELECT COUNT(*) AS count FROM account_identity_audit WHERE collaborator_id=? AND provider='discord' AND action='linked'").bind(member.collaboratorId).first<any>()).toEqual({ count: 1 });
		expect(await db.prepare("SELECT 1 FROM discord_link_flows WHERE flow_id=?").bind(flowId).first()).toBeNull();
	});

	it("does not treat an unrelated active Discord identity as proof that an old flow linked it", async () => {
		const member = await credential("Discord unrelated identity callback", "collaborator", "discord-unrelated-identity-callback"), session = await createWebSession(member.collaboratorId);
		const discordEnv = { ...runtimeEnv, DISCORD_OAUTH_CLIENT_ID: "client", DISCORD_OAUTH_CLIENT_SECRET: "secret", DISCORD_OAUTH_CALLBACK_URL: "https://rustkore.test/auth/discord/callback", discord_api: { async fetch() { throw new Error("an unclaimed callback must not exchange a code"); } } };
		const started = await webRequest("/api/me/discord/link", "POST", session, {}, discordEnv), authorization = new URL((await json<any>(started)).authorizationUrl);
		const state = authorization.searchParams.get("state")!, flowCookie = discordFlowSetCookie(started), flowId = flowCookie.match(/^rk_discord_flow_([^=]+)=/)![1], linkedAt = Math.floor(Date.now() / 1000);
		await db.prepare("DELETE FROM discord_link_flows WHERE flow_id=?").bind(flowId).run();
		await db.batch([
			db.prepare("INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES(?,'discord','646464646464646464','different-user','Different User',NULL,?,?)").bind(member.collaboratorId, linkedAt, linkedAt),
			db.prepare("INSERT INTO account_identity_audit(id,collaborator_id,provider,action,created_at) VALUES(? ,?,'discord','linked',?)").bind(crypto.randomUUID(), member.collaboratorId, linkedAt),
		]);
		const callback = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=old-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: `${session.cookie}; ${flowCookie}` } }), discordEnv as any);
		expect(callback.headers.get("location")).toContain("discord-link=failed");
		const callbackWithoutCookie = await worker.fetch(new Request(`https://rustkore.test/auth/discord/callback?code=old-code&state=${encodeURIComponent(state)}&iss=https%3A%2F%2Fdiscord.com`, { headers: { cookie: session.cookie } }), discordEnv as any);
		expect(callbackWithoutCookie.headers.get("location")).toContain("discord-link=failed");
		expect(await db.prepare("SELECT external_user_id FROM external_identities WHERE collaborator_id=? AND provider='discord'").bind(member.collaboratorId).first<any>()).toEqual({ external_user_id: "646464646464646464" });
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
				if (!sql.includes("SELECT flow_id AS flowId,state_hash AS stateHash,stage FROM discord_link_flows")) return statement;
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

		it("inventories scoped release controls and their audit history", async () => {
			const fixture = await lifecycleFixture();
			const holdId = crypto.randomUUID(), requirementId = crypto.randomUUID();
			await db.batch([
				db.prepare("INSERT INTO decision_contract_revisions(decision_id,closure_key,contract_version,state,contract_ref,reviewed_by,reviewed_at) VALUES(?,'privacy-unit','v1','pending','Synthetic contract',?,unixepoch())").bind(fixture.decisionId,fixture.collaboratorId),
				db.prepare("INSERT INTO task_contract_requirements(requirement_id,task_id,decision_id,closure_key,contract_version) VALUES(?,?,?,'privacy-unit','v1')").bind(requirementId,fixture.integrationTask,fixture.decisionId),
				db.prepare("INSERT INTO task_release_holds(id,task_id,kind,severity,title,resolution_action,owner_role,state,updated_by) VALUES(?,?,'verification','hard','Synthetic hold','Verify','maintainer','active',?)").bind(holdId,fixture.integrationTask,fixture.collaboratorId),
				db.prepare("INSERT INTO release_requirement_history(id,entity_kind,entity_key,actor_id,previous_json,current_json,reason) VALUES(?,'hold',?,?,'{}','{}','Synthetic history')").bind(crypto.randomUUID(),holdId,fixture.collaboratorId),
			]);
			const report = await buildPrivacyInventory(db, fixture.collaboratorId, { mode: "inventory" });
			const records = report.categories.find((item: any) => item.category === "release-authorship")!.records;
			expect(records.map((row: any) => row.recordType)).toEqual(expect.arrayContaining(["contract","requirement","hold","release-history"]));
			expect(records.some((row: any) => row.recordId === holdId)).toBe(true);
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


	it("cancels open tasks administratively: authorized only, refuses live or shared work, blocks claims, and keeps history", async () => {
		const administrator = await credential("Cancel administrator", "reviewer");
		orgMemberships.set("cancel-administrator", "admin");
		const maintainer = await credential("Cancel maintainer", "reviewer");
		const collaborator = await credential("Cancel collaborator", "collaborator");
		const adminSession = await createWebSession(administrator.collaboratorId), maintainerSession = await createWebSession(maintainer.collaboratorId);
		const createCancellableTask = async (title: string, priority = 10, dependencies?: string[]) => {
			const created = await webRequest("/api/admin/tasks", "POST", adminSession, { title, description: `Work on ${title}`, acceptanceCriteria: "Implementation is reviewed", priority, dependencies, module: "General" });
			expect(created.status).toBe(201);
			return json<any>(created);
		};
		const task = await createCancellableTask("Mistaken internal adjustment", 10);

		const denied = await webRequest(`/api/admin/tasks/${task.id}/cancel`, "POST", maintainerSession, { reason: "Maintainers cannot cancel" });
		expect(denied.status).toBe(403);
		const missingReason = await webRequest(`/api/admin/tasks/${task.id}/cancel`, "POST", adminSession, { reason: "   " });
		expect(missingReason.status).toBe(400);
		expect(await db.prepare("SELECT status,cancelled_at AS cancelledAt FROM tasks WHERE id=?").bind(task.id).first<any>()).toEqual({ status: "open", cancelledAt: null });

		const cancelled = await webRequest(`/api/admin/tasks/${task.id}/cancel`, "POST", adminSession, { reason: "Created for an internal adjustment" });
		expect(cancelled.status).toBe(200);
		expect(await json<any>(cancelled)).toMatchObject({ taskId: task.id, status: "cancelled" });
		const publicDetail = await json<any>(await worker.fetch(new Request(`https://rustkore.test/api/tasks/${task.id}`), runtimeEnv));
		expect(publicDetail.state).toBe("cancelled");
		expect(JSON.stringify(publicDetail)).not.toContain("Created for an internal adjustment");
		const claimAttempt = await tool(collaborator.token, "claim_task");
		expect(claimAttempt.output?.task?.id).not.toBe(task.id);
		expect(await db.prepare("SELECT action,details_json AS details FROM activity WHERE task_id=? AND action='task.cancelled'").bind(task.id).all<any>()).toMatchObject({ results: [{ action: "task.cancelled", details: JSON.stringify({ reason: "Created for an internal adjustment" }) }] });
		const again = await webRequest(`/api/admin/tasks/${task.id}/cancel`, "POST", adminSession, { reason: "Second attempt" });
		expect(again.status).toBe(409);
		const dependentOnCancelled = await webRequest("/api/admin/tasks", "POST", adminSession, { title: "Depends on a cancelled task", description: "Synthetic", acceptanceCriteria: "Synthetic", priority: 10, dependencies: [task.id], module: "General" });
		expect(dependentOnCancelled.status).toBe(400);
		expect((await dependentOnCancelled.json() as any).error).toContain("cancelled");
		expect(await db.prepare("SELECT COUNT(*) AS count FROM task_dependencies WHERE depends_on_id=?").bind(task.id).first<any>()).toEqual({ count: 0 });
		const publicQueue = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/tasks?limit=100&sort=created"), runtimeEnv));
		expect(publicQueue.tasks.map((item: any) => item.id)).not.toContain(task.id);
		const publicTotals = await json<any>(await worker.fetch(new Request("https://rustkore.test/api/dashboard"), runtimeEnv));
		expect(JSON.stringify(publicTotals)).not.toContain(task.id);

		const reserved = await createCancellableTask("Reserved task cannot be cancelled", 10);
		await db.prepare("UPDATE tasks SET status='claimed',assignee_agent_id=?,lease_id='synthetic-lease',lease_until=unixepoch()+600,lease_max_until=unixepoch()+3600,lease_started_at=unixepoch() WHERE id=?").bind(collaborator.agentId, reserved.id).run();
		expect((await webRequest(`/api/admin/tasks/${reserved.id}/cancel`, "POST", adminSession, { reason: "Live work" })).status).toBe(409);

		const parent = await createCancellableTask("Parent with dependents", 10);
		await createCancellableTask("Dependent work", 10, [parent.id]);
		const blocked = await webRequest(`/api/admin/tasks/${parent.id}/cancel`, "POST", adminSession, { reason: "Parent still needed" });
		expect(blocked.status).toBe(409);
		expect((await blocked.json() as any).error).toContain("depend on this one");

		const raced = await createCancellableTask("Claim and cancel race", 1000);
		const [claimed, cancelRace] = await Promise.all([tool(collaborator.token, "claim_task", {}, 2), webRequest(`/api/admin/tasks/${raced.id}/cancel`, "POST", adminSession, { reason: "Race check" })]);
		const claimedRaced = claimed.output?.task?.id === raced.id;
		expect(claimedRaced && cancelRace.status === 200, "a claim and a cancellation must not both succeed").toBe(false);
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

	it("signs in with a GitHub profile name longer than 120 characters by truncating it safely", async () => {
		const githubUserId=99999002,longName=`${"Nome Muito Longo ".repeat(7)}😀😀 e mais texto`;
		const github=createGitHubApiFixture();
		const oauthEnv={...runtimeEnv,API_RATE_LIMITER:undefined,GITHUB_OAUTH_CLIENT_ID:crypto.randomUUID(),GITHUB_OAUTH_CLIENT_SECRET:crypto.randomUUID(),GITHUB_OAUTH_CALLBACK_URL:"https://rustkore.test/auth/callback",github_api:{fetch:(request:Request)=>github.fetch(request,{GITHUB_FIXTURE_USER_ID:String(githubUserId),GITHUB_FIXTURE_LOGIN:"long-name-contributor",GITHUB_FIXTURE_NAME:longName})}};
		const started=await worker.fetch(new Request("https://rustkore.test/auth/github"),oauthEnv as any);
		const state=new URL(started.headers.get("location")!).searchParams.get("state")!,cookie=started.headers.get("set-cookie")!.split(";")[0];
		const callback=await worker.fetch(new Request(`https://rustkore.test/auth/callback?code=long-name-code&state=${encodeURIComponent(state)}`,{headers:{cookie}}),oauthEnv as any);
		expect(callback.status).toBe(303);
		const stored=await db.prepare("SELECT name,github_login AS githubLogin FROM collaborators WHERE github_user_id=?").bind(githubUserId).first<{name:string,githubLogin:string}>();
		expect(stored?.githubLogin).toBe("long-name-contributor");
		expect(stored!.name.length).toBeLessThanOrEqual(120);
		expect(longName.trim().startsWith(stored!.name)).toBe(true);
		expect(stored!.name).not.toMatch(/[\uD800-\uDBFF]$/);
	});

	it("signs in with a GitHub avatar URL longer than 500 characters by storing no avatar", async () => {
		const githubUserId=99999003,longAvatar=`https://avatars.githubusercontent.com/u/${githubUserId}?v=${"a".repeat(520)}`;
		const github=createGitHubApiFixture();
		const oauthEnv={...runtimeEnv,API_RATE_LIMITER:undefined,GITHUB_OAUTH_CLIENT_ID:crypto.randomUUID(),GITHUB_OAUTH_CLIENT_SECRET:crypto.randomUUID(),GITHUB_OAUTH_CALLBACK_URL:"https://rustkore.test/auth/callback",github_api:{fetch:(request:Request)=>github.fetch(request,{GITHUB_FIXTURE_USER_ID:String(githubUserId),GITHUB_FIXTURE_LOGIN:"long-avatar-contributor",GITHUB_FIXTURE_AVATAR_URL:longAvatar})}};
		const started=await worker.fetch(new Request("https://rustkore.test/auth/github"),oauthEnv as any);
		const state=new URL(started.headers.get("location")!).searchParams.get("state")!,cookie=started.headers.get("set-cookie")!.split(";")[0];
		const callback=await worker.fetch(new Request(`https://rustkore.test/auth/callback?code=long-avatar-code&state=${encodeURIComponent(state)}`,{headers:{cookie}}),oauthEnv as any);
		expect(callback.status).toBe(303);
		const stored=await db.prepare("SELECT github_login AS githubLogin,avatar_url AS avatarUrl FROM collaborators WHERE github_user_id=?").bind(githubUserId).first<{githubLogin:string,avatarUrl:string|null}>();
		expect(stored?.githubLogin).toBe("long-avatar-contributor");
		expect(stored?.avatarUrl).toBeNull();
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

describe("Discord transactional task outbox", () => {
	const botId = "1578496950393639105";
	const forumId = "1578496955555555555"; // Synthetic only; no real forum ID is configured by this change.
	const guildId = "1578496950393639105";
	let nextThreadId = 157999999999900000n;
	const nextId = () => String(++nextThreadId);
	const correlationField=(url:string,field:"entity"|"revision"|"source"|"type")=>{const parsed=new URL(url),legacy:Record<string,string>={entity:"rk_entity",revision:"rk_revision",source:"rk_source",type:"rk_type"},indexes:Record<typeof field,number>={entity:3,revision:4,source:5,type:2},parts=parsed.hash.slice(1).split("."),compact=parsed.searchParams.get("rk");if(parts[0]==="rk1"){const value=decodeURIComponent(parts[indexes[field]]??"");return field==="type"?({task:"t",decision:"d",issue:"i",release:"r"} as Record<string,string>)[value]??value:value;}return compact?decodeURIComponent(compact.split(".")[indexes[field]]??""):parsed.searchParams.get(legacy[field]);};
	const permissions = String((1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 16n) | (1n << 34n) | (1n << 35n) | (1n << 38n));
	const response = (body: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers });
	it("keeps release navigation independent of correlation and falls back safely for long tags",()=>{
		const row={entityType:"release" as const,entityId:"1472554035:77"};
		const base=`https://github.com/RustKore/RustKore/releases/tag/${encodeURIComponent(`release-${"a/".repeat(40)}`)}`;
		const navigation=buildEntityNavigationUrl(base,row);
		expect(navigation).toBe(base);expect(new URL(navigation).search).toBe("");
		const tooLong=`https://github.com/RustKore/RustKore/releases/tag/${encodeURIComponent(`release-${"a/".repeat(200)}`)}`;
		expect(tooLong.length).toBeGreaterThan(512);
		expect(buildEntityNavigationUrl(tooLong,row)).toBe("https://github.com/RustKore/RustKore/releases");
		expect(new URL(buildEntityNavigationUrl(tooLong,row)).search).toBe("");
		const questionUrl="https://rustkore.dev/architecture.html?view=decisions#question=question-public-link";
		expect(buildEntityNavigationUrl(questionUrl,{entityType:"decision",entityId:"question-public-link"})).toBe(questionUrl);
		expect(()=>buildEntityNavigationUrl("https://rustkore.dev/architecture.html?view=map#question=question-public-link",{entityType:"decision",entityId:"question-public-link"})).toThrow("identity_mismatch");
	});
	async function createTask(enabled: boolean, title: string, dependencies?: string[]) {
		const token = await isolatedAdminCredential(`Discord outbox ${crypto.randomUUID()}`);
		const response = await worker.fetch(new Request("https://rustkore.test/admin/tasks", {
			method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ title, description: "Synthetic private marker description", acceptanceCriteria: "Synthetic criteria", priority: 50, ...(dependencies ? { dependencies } : {}) }),
		}), { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: enabled ? "true" : "false" } as any);
		return { response, body: await response.json<any>(), token };
	}
	function marker(entityId: string, _activityId?: string, entityType = "task") { return entityType === "decision" ? `rk-decision:${entityId}` : `rk-task:${entityId}`; }
	function topicName(entityId: string, _activityId?: string, entityType = "task") { return `Synthetic ${entityType} [${marker(entityId,undefined,entityType)}]`; }
	async function eventFor(entityId: string) {
		return db.prepare("SELECT id,COALESCE(source_activity_id,source_history_id) AS sourceActivityId,entity_type AS entityType,entity_id AS entityId FROM discord_event_outbox WHERE entity_id=? ORDER BY aggregate_revision LIMIT 1").bind(entityId).first<any>();
	}
	function forumThread(entityId: string, activityId: string, threadId = nextId(), options: Record<string, unknown> = {}) {
		const type=(options as any).entityType??"task";return { id: threadId, guild_id: guildId, parent_id: (options as any).forumId??forumId, type: 11, name: topicName(entityId, activityId,type), owner_id: botId, thread_metadata: { archived: false, locked: false }, ...options };
	}
	function starterMessage(entityId: string, activityId: string, threadId: string, options: Record<string, unknown> = {}) {
		const type=(options as any).entityType??"task",snapshot=type==="task"?`rk-snapshot:${entityId}:1`:`rk-snapshot:decision:${entityId}:1`;return { id: threadId, channel_id: threadId, author: { id: botId }, embeds: [{ title: `Synthetic ${type}`, footer: { text: `${marker(entityId, activityId,type)} · ${snapshot}` } }], ...options };
	}
		function baseDiscordApi(options: {
		activeThreads?: any[];
		archivedPages?: any[];
		channel?: Record<string, unknown>;
		forumId?: string;
		permissionBits?: string;
		everyonePermissionBits?: string;
		roles?: Array<{id:string;permissions:string;managed?:boolean}>;
		extra?: (request: Request, url: URL) => Promise<Response | null> | Response | null;
		onCreate?: (request: Request, entity: any) => Promise<Response> | Response;
		onMessageRead?: (request: Request, threadId: string, entity: any) => Promise<Response> | Response;
		onCall?: (request: Request, url: URL) => Promise<void> | void;
	} = {}, entity?: any) {
		let archivedPage = 0;
		const selectedForumId=options.forumId??forumId;
		const createdThreadId = nextId();
		return { async fetch(request: Request) {
			const url = new URL(request.url), path = url.pathname;
			await options.onCall?.(request, url);
			if (options.extra) { const result = await options.extra(request, url); if (result) return result; }
			if (path === "/api/v10/users/@me") return response({ id: botId, bot: true });
			if (path === `/api/v10/guilds/${guildId}`) return response({ id: guildId });
			if (path === `/api/v10/guilds/${guildId}/roles`) return response(options.roles ?? [{id:"1578496955555555566",permissions:"0",managed:false}]);
			if (path === `/api/v10/guilds/${guildId}/threads/active`) return response({ threads: options.activeThreads ?? [] });
			if (path === `/api/v10/channels/${selectedForumId}`) return response({ id: selectedForumId, guild_id: guildId, type: 15, flags: 0, available_tags: decisionForumTagFixtures, permission_overwrites: [], ...options.channel });
			if (path === `/api/v10/channels/${selectedForumId}/permissions/member/${botId}`) return response({ permissions: options.permissionBits ?? permissions });
			if (path === `/api/v10/channels/${selectedForumId}/permissions/role/${guildId}`) return response({ permissions: options.everyonePermissionBits ?? String(1n << 38n) });
			if (path === `/api/v10/channels/${selectedForumId}/threads/archived/public`) return response(options.archivedPages?.[archivedPage++] ?? { threads: [], has_more: false });
			const threadMatch = path.match(new RegExp(`^/api/v10/channels/(\\d+)$`));
			if (threadMatch && threadMatch[1] !== selectedForumId) return response({ id: threadMatch[1], guild_id: guildId, parent_id: selectedForumId, type: 11, thread_metadata: { archived: false, locked: false } });
			const starterMatch = path.match(new RegExp(`^/api/v10/channels/(\\d+)/messages/\\1$`));
			if (starterMatch && request.method === "GET" && entity && options.onMessageRead) return options.onMessageRead(request, starterMatch[1], entity);
			if (path === `/api/v10/channels/${selectedForumId}/threads` && request.method === "POST" && entity && options.onCreate) return options.onCreate(request, entity);
			if (path === `/api/v10/channels/${selectedForumId}/threads` && request.method === "POST" && entity) {
				const body = await request.json<any>();
				return response({ ...forumThread(entity.entityId, entity.sourceActivityId, createdThreadId, { name: body.name,applied_tags:body.applied_tags??[],entityType:entity.entityType,forumId:selectedForumId }), message: { id: createdThreadId, channel_id: createdThreadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components } });
			}
			return response({ error: "unexpected" }, 500);
		} };
	}
	async function run(envOverride: Record<string, unknown> = {}, entityId?: string) {
		if (entityId) await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(entityId).run();
		const entity = entityId ? await eventFor(entityId) : undefined;
		return processOneDiscordEvent(db, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: botId, DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, ...envOverride, discord_api: envOverride.discord_api ?? baseDiscordApi({forumId:entity?.entityType==="decision"?String(envOverride.DISCORD_DECISIONS_FORUM_CHANNEL_ID??forumId):forumId}, entity) } as any);
	}

	it("keeps one pull request topic through draft, review, merge, and re-open without posting commit or CI chatter", async () => {
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE status IN ('pending','uncertain')").run();
		const entityId="1472554035:901",remoteId="900901",prForum="1578496955555555591",ts=Math.floor(Date.now()/1000),timestamp=new Date(ts*1000).toISOString();
		let remoteState:"open"|"closed"="open",mergedAt:string|null=null;
		const tagNames={draft:"Draft",open:"Open",changes_requested:"Changes Requested",approved:"Approved",merged:"Merged",closed:"Closed"},tagRows=[...Object.values(tagNames).map((name,index)=>({id:String(1578496955555555700+index),name,moderated:false})),{id:"1578496955555555799",name:"Keep moderator tag",moderated:false}],tagId=(name:string)=>tagRows.find(row=>row.name===name)!.id;
		const headSha="a".repeat(40),baseSnapshot={repository:"RustKore/RustKore",repositoryId:"1472554035",remoteId,issueNumber:901,pullRequest:true,draft:true,mergedAt:null,headSha,reviewState:"Changes requested",checkState:"Failing",checksPassed:2,checksFailed:1,checksPending:0,title:"Add bounded recovery",body:"Public PR summary",state:"open",labels:["client"],url:"https://github.com/RustKore/RustKore/pull/901",createdAt:timestamp,updatedAt:timestamp,publishedAt:null,prerelease:false,downloads:[]};
		let threadId="",thread:any,starter:any,creates=0,posts=0;const messagePatches:any[]=[],threadPatches:any[]=[],discordMethods:string[]=[];
		const communityReply={id:"1581705193479741599",channel_id:"",author:{id:"1581705193479741500",bot:false},content:"Community discussion that must remain untouched."};
		const apiEntity:any={entityType:"pull_request",entityId,sourceActivityId:""};
		const githubPaths:string[]=[],discordPaths:string[]=[];
		const githubApi={async fetch(request:Request){const url=new URL(request.url);githubPaths.push(url.pathname);
			if(url.pathname==="/repos/RustKore/RustKore")return response({id:1472554035,full_name:"RustKore/RustKore",private:false});
			if(url.pathname==="/repos/RustKore/RustKore/pulls/901")return response({id:900901,number:901,state:remoteState,draft:remoteState==="open",merged_at:mergedAt});
			return response({},404);
		}};
		const discordApi=baseDiscordApi({forumId:prForum,channel:{available_tags:tagRows},
			onCall:(request,url)=>{discordPaths.push(url.pathname);discordMethods.push(`${request.method} ${url.pathname}`);},
			onCreate:async(request,row)=>{creates++;const body=await request.json<any>();threadId=nextId();thread={...forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name,entityType:"pull_request",forumId:prForum}),applied_tags:body.applied_tags??[]};starter={id:threadId,channel_id:threadId,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`){if(request.method==="PATCH"){const body=await request.json<any>();threadPatches.push(body);thread={...thread,...body,thread_metadata:{...thread.thread_metadata,archived:body.archived??thread.thread_metadata.archived}};}return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH"){const body=await request.json<any>();messagePatches.push(body);starter={...starter,...body};}return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response([starter,{...communityReply,channel_id:threadId}]);
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){posts++;return response({id:nextId(),channel_id:threadId,author:{id:botId}});}
				return null;
			},onMessageRead:async()=>response(starter),
		},apiEntity);
		async function enqueue(revision:number,operation:"opened"|"closed"|"reopened",snapshot:any,expectedReason="published"){
			const id=crypto.randomUUID();
			apiEntity.sourceActivityId=id;
			await db.batch([
				db.prepare(`INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,last_event_id,last_operation,last_notification_required,observed_at)
					VALUES('pull_request',?,'1472554035','RustKore/RustKore',?,?,?,? ,?, ?, ?,1,?,?,?,0,?)
					ON CONFLICT(entity_type,entity_id) DO UPDATE SET public_json=excluded.public_json,content_hash=excluded.content_hash,state=excluded.state,revision=excluded.revision,last_event_id=excluded.last_event_id,last_operation=excluded.last_operation,updated_at=excluded.updated_at,observed_at=excluded.observed_at`)
					.bind(entityId,remoteId,901,JSON.stringify(snapshot),`pr-revision-${revision}`,snapshot.state,snapshot.createdAt,snapshot.updatedAt,revision,id,operation,ts),
				db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'pull_request',?,?,?,0,?)").bind(id,entityId,revision,operation,ts),
				db.prepare(`INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
					VALUES(?,?,'pull_request',?,'pull_request',?,'pull_requests',?,0,0,1,'pending',?,?,?)`).bind(id,id,entityId,entityId,revision,ts,ts,ts),
			]);
			const batch=await processDiscordEventBatch(db,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_TASKS_FORUM_CHANNEL_ID:forumId,DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID:prForum,DISCORD_PULL_REQUESTS_TAGS:JSON.stringify(tagNames),GITHUB_API_TOKEN:"synthetic-read-token",github_api:githubApi,discord_api:discordApi} as any,{maxEvents:1,restCallBudget:48,d1QueryBudget:300,wallBudgetMs:55_000});
			const result=batch.results[0];
			const state=await db.prepare("SELECT status,last_error_code AS error FROM discord_event_outbox WHERE entity_id=? AND aggregate_revision=?").bind(entityId,revision).first<any>();
			expect(result.reason,JSON.stringify({state,githubPaths,discordPaths})).toBe("published");
		}
		await enqueue(1,"opened",baseSnapshot);expect(thread.applied_tags).toEqual([tagId("Draft")]);
		expect(starter.content).toBe("-# 🔀 GitHub pull request");expect(starter.components[0].components[0]).toMatchObject({label:"View pull request",url:baseSnapshot.url});
		expect(creates).toBe(1);expect(starter.embeds[0].description).toContain("Public PR summary\n\nRustKore/RustKore #901 · client\n\n🟢 Open\nDraft · head aaaaaaa\nReview: Changes requested\nCI: Failing (1 failing)");expect(starter.embeds[0].description).toContain("Changes requested");expect(starter.embeds[0].description).toContain("CI: Failing");
		const originalThreadId=threadId;
		remoteState="closed";mergedAt=timestamp;
		thread.applied_tags=[...thread.applied_tags,"1578496955555555799"];await enqueue(2,"closed",{...baseSnapshot,draft:false,mergedAt,state:"merged",reviewState:"Approved",checkState:"Passing",checksPassed:3,checksFailed:0,checksPending:0});
		expect(creates).toBe(1);expect(threadId).toBe(originalThreadId);expect(thread.thread_metadata.archived).toBe(true);expect(thread.applied_tags).toEqual(["1578496955555555799",tagId("Merged")]);expect(starter.embeds[0].description).toContain("Merged");
		expect(messagePatches.at(-1)).toMatchObject({content:"-# 🔀 GitHub pull request",components:[{components:[{label:"View pull request",url:baseSnapshot.url}]}]});
		remoteState="open";mergedAt=null;
		await enqueue(3,"reopened",{...baseSnapshot,draft:false,mergedAt:null,state:"open",reviewState:"Approved",checkState:"Passing",checksPassed:3,checksFailed:0,checksPending:0});
		expect(creates).toBe(1);expect(threadId).toBe(originalThreadId);expect(thread.thread_metadata.archived).toBe(false);expect(thread.applied_tags).toEqual(["1578496955555555799",tagId("Approved")]);expect(starter.embeds[0].description).toContain("Ready for review");expect(posts).toBe(0);expect(messagePatches).toHaveLength(2);expect(threadPatches).toContainEqual({archived:true});expect(threadPatches).toContainEqual({archived:false});
		expect(discordMethods.some((entry)=>entry.startsWith("DELETE "))).toBe(false);
		expect(discordMethods.some((entry)=>entry.endsWith(`/messages/${communityReply.id}`))).toBe(false);
		expect(communityReply.content).toBe("Community discussion that must remain untouched.");
		const links=await db.prepare("SELECT thread_id AS threadId,processed_revision AS revision,archive_state AS archiveState FROM discord_entity_links WHERE entity_type='pull_request' AND entity_id=? AND destination_key='pull_requests'").bind(entityId).first<any>();
		expect(links).toMatchObject({threadId:originalThreadId,revision:3,archiveState:null});
	});

	it("keeps one issue topic through resolution, other closure, and re-open while preserving community replies", async () => {
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE status IN ('pending','uncertain')").run();
		const entityId="1472554035:902",remoteId="990902",issueForum="1578496955555555592",ts=Math.floor(Date.now()/1000),timestamp=new Date(ts*1000).toISOString();
		let remoteState:"open"|"closed"="open",stateReason:string|null=null;
		const tagNames={open:"Open",resolved:"Resolved",closed:"Closed"},tagRows=[...Object.values(tagNames).map((name,index)=>({id:String(1578496955555555800+index),name,moderated:false})),{id:"1578496955555555899",name:"Bug",moderated:false}],tagId=(name:string)=>tagRows.find(row=>row.name===name)!.id;
		const baseSnapshot={repository:"RustKore/RustKore",repositoryId:"1472554035",remoteId,issueNumber:902,title:"Handle a recoverable disconnect",body:"Public issue description",state:"open",labels:["bug"],url:"https://github.com/RustKore/RustKore/issues/902",createdAt:timestamp,updatedAt:timestamp,publishedAt:null,prerelease:false,downloads:[]};
		let threadId="",thread:any,starter:any,creates=0,posts=0;const threadPatches:any[]=[],messagePatches:any[]=[],methods:string[]=[];
		const communityReply={id:"1581705193479741598",author:{id:"1581705193479741500",bot:false},content:"Keep this community reply intact."};
		const apiEntity:any={entityType:"issue",entityId,sourceActivityId:""};
		const githubApi={async fetch(request:Request){const url=new URL(request.url);
			if(url.pathname==="/repos/RustKore/RustKore")return response({id:1472554035,full_name:"RustKore/RustKore",private:false});
			if(url.pathname==="/repos/RustKore/RustKore/issues/902")return response({id:990902,number:902,state:remoteState,state_reason:stateReason,repository_url:"https://api.github.com/repos/RustKore/RustKore"});
			return response({},404);
		}};
		const discordApi=baseDiscordApi({forumId:issueForum,channel:{available_tags:tagRows},
			onCall:(request,url)=>methods.push(`${request.method} ${url.pathname}`),
			onCreate:async(request,row)=>{creates++;const body=await request.json<any>();threadId=nextId();thread={...forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name,entityType:"issue",forumId:issueForum}),applied_tags:body.applied_tags??[]};starter={id:threadId,channel_id:threadId,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});},
			extra:async(request,url)=>{
				if(url.pathname===`/api/v10/channels/${threadId}`){if(request.method==="PATCH"){const body=await request.json<any>();threadPatches.push(body);thread={...thread,...body,thread_metadata:{...thread.thread_metadata,archived:body.archived??thread.thread_metadata.archived}};}return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH"){messagePatches.push(await request.json<any>());starter={...starter,...messagePatches.at(-1)};}return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response([starter,{...communityReply,channel_id:threadId}]);
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="POST"){posts++;return response({id:nextId(),channel_id:threadId,author:{id:botId}});}
				return null;
			},onMessageRead:async()=>response(starter),
		},apiEntity);
		async function enqueue(revision:number,operation:"opened"|"closed"|"reopened",snapshot:any,expectedReason="published"){
			const id=crypto.randomUUID();apiEntity.sourceActivityId=id;
			await db.batch([
				db.prepare(`INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,active,revision,last_event_id,last_operation,last_notification_required,observed_at)
					VALUES('issue',?,'1472554035','RustKore/RustKore',?,?,?,? ,?, ?, ?,1,?,?,?,0,?) ON CONFLICT(entity_type,entity_id) DO UPDATE SET public_json=excluded.public_json,content_hash=excluded.content_hash,state=excluded.state,revision=excluded.revision,last_event_id=excluded.last_event_id,last_operation=excluded.last_operation,updated_at=excluded.updated_at,observed_at=excluded.observed_at`)
					.bind(entityId,remoteId,902,JSON.stringify(snapshot),`issue-revision-${revision}`,snapshot.state==="open"?"open":"closed",snapshot.createdAt,snapshot.updatedAt,revision,id,operation,ts),
				db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'issue',?,?,?,0,?)").bind(id,entityId,revision,operation,ts),
				db.prepare(`INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
					VALUES(?,?,'issue',?,'issue',?,'issues',?,0,0,1,'pending',?,?,?)`).bind(id,id,entityId,entityId,revision,ts,ts,ts),
			]);
			const batch=await processDiscordEventBatch(db,{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_TASKS_FORUM_CHANNEL_ID:forumId,DISCORD_ISSUES_FORUM_CHANNEL_ID:issueForum,DISCORD_ISSUES_TAGS:JSON.stringify(tagNames),GITHUB_API_TOKEN:"synthetic-read-token",github_api:githubApi,discord_api:discordApi} as any,{maxEvents:1,restCallBudget:48,d1QueryBudget:300,wallBudgetMs:55_000});
			expect(batch.results[0].reason).toBe(expectedReason);
		}
		await enqueue(1,"opened",baseSnapshot);expect(creates).toBe(1);expect(thread.applied_tags).toEqual([tagId("Open")]);expect(starter.content).toBe("-# 🐛 GitHub issue");expect(starter.components[0].components[0]).toMatchObject({label:"View issue",url:baseSnapshot.url});expect(starter.embeds[0].description).toContain("Public issue description\n\nRustKore/RustKore #902 · bug\n\n🟢 Open");
		const originalThreadId=threadId;
		thread.applied_tags=[...thread.applied_tags,tagId("Bug")];remoteState="closed";stateReason="completed";
		await enqueue(2,"closed",{...baseSnapshot,state:"resolved",updatedAt:new Date((ts+1)*1000).toISOString()});
		expect(threadId).toBe(originalThreadId);expect(thread.thread_metadata.archived).toBe(true);expect(thread.applied_tags).toEqual([tagId("Bug"),tagId("Resolved")]);expect(starter.embeds[0].description).toContain("Resolved");
		stateReason="not_planned";
		await enqueue(3,"closed",{...baseSnapshot,state:"closed",updatedAt:new Date((ts+2)*1000).toISOString()});
		expect(threadId).toBe(originalThreadId);expect(thread.applied_tags).toEqual([tagId("Bug"),tagId("Closed")]);expect(starter.embeds[0].description).toContain("other reason");
		remoteState="open";stateReason=null;
		await enqueue(4,"reopened",{...baseSnapshot,updatedAt:new Date((ts+3)*1000).toISOString()});
		expect(creates).toBe(1);expect(threadId).toBe(originalThreadId);expect(thread.thread_metadata.archived).toBe(false);expect(thread.applied_tags).toEqual([tagId("Bug"),tagId("Open")]);expect(starter.embeds[0].description).toContain("Open");
		expect(posts).toBe(0);expect(methods.some((entry)=>entry.startsWith("DELETE "))).toBe(false);expect(methods.some((entry)=>entry.endsWith(`/messages/${communityReply.id}`))).toBe(false);
		expect(messagePatches).toHaveLength(3);expect(threadPatches).toContainEqual({archived:true});expect(threadPatches).toContainEqual({archived:false});
		const links=await db.prepare("SELECT thread_id AS threadId,processed_revision AS revision,archive_state AS archiveState FROM discord_entity_links WHERE entity_type='issue' AND entity_id=? AND destination_key='issues'").bind(entityId).first<any>();
		expect(links).toMatchObject({threadId:originalThreadId,revision:4,archiveState:null});expect(communityReply.content).toBe("Keep this community reply intact.");
		const priorThreadPatches=threadPatches.length;
		thread={...thread,thread_metadata:{archived:true,locked:false}};
		await enqueue(5,"reopened",{...baseSnapshot,updatedAt:new Date((ts+4)*1000).toISOString()});
		expect(creates).toBe(1);expect(thread.thread_metadata).toMatchObject({archived:false,locked:false});expect(threadPatches).toHaveLength(priorThreadPatches+1);
		thread={...thread,thread_metadata:{archived:true,locked:true}};
		await enqueue(6,"reopened",{...baseSnapshot,updatedAt:new Date((ts+5)*1000).toISOString()},"issue_topic_unavailable_or_moderated");
		expect(creates).toBe(1);expect(thread.thread_metadata).toMatchObject({archived:true,locked:true});expect(threadPatches).toHaveLength(priorThreadPatches+1);
	});

	it("publishes a long-tag release with a useful fallback link and preserves independent footer correlation", async () => {
		const releaseChannel = "1578496955555555557", remoteId = "990001", entityId = `1472554035:${remoteId}`;
		const eventId = crypto.randomUUID(), ts = Math.floor(Date.now() / 1000), timestamp = new Date(ts * 1000).toISOString();
		const tagName = "漢".repeat(140), url = `https://github.com/RustKore/RustKore/releases/tag/${encodeURIComponent(tagName)}`;
		const snapshot = { repository: "RustKore/RustKore", repositoryId: "1472554035", remoteId, tagName, title: "Long URL release", body: "Release fixture for a bounded Link Button URL.", state: "published", labels: [], url, createdAt: timestamp, updatedAt: timestamp, publishedAt: timestamp, prerelease: false, downloads: [] };
		await db.batch([
			db.prepare("INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,public_json,content_hash,state,published_at,created_at,updated_at,prerelease,active,revision,observed_at) VALUES('release',?,'1472554035','RustKore/RustKore',?,?,'long-url-fixture','published',?,?,?,0,1,1,?)")
				.bind(entityId, remoteId, JSON.stringify(snapshot), timestamp, timestamp, timestamp, ts),
			db.prepare("INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at) VALUES(?,'release',?,1,'published',0,?)").bind(eventId, entityId, ts),
			db.prepare("INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,status,next_attempt_at,created_at,updated_at) VALUES(?,?,'release',?,'release',?,'releases',1,'pending',?,?,?)")
				.bind(eventId, eventId, entityId, entityId, ts, ts, ts),
		]);
		let discordWrites = 0;const requests:string[]=[],releaseMessageId=nextId();
		const discordApi = { async fetch(request: Request) {
			const path = new URL(request.url).pathname;requests.push(`${request.method} ${path}`);
			if (path === "/api/v10/users/@me") return response({ id: botId, bot: true });
			if (path === `/api/v10/guilds/${guildId}`) return response({ id: guildId });
			if (path === `/api/v10/channels/${releaseChannel}`) return response({ id: releaseChannel, guild_id: guildId, type: 5 });
			if (path === `/api/v10/channels/${releaseChannel}/permissions/member/${botId}`) return response({ permissions });
			if (path === `/api/v10/channels/${releaseChannel}/messages` && request.method === "POST") { discordWrites++; const payload=await request.json<any>(); return response({id:releaseMessageId,channel_id:releaseChannel,author:{id:botId},content:payload.content,embeds:payload.embeds,components:payload.components}); }
			if (path === `/api/v10/channels/${releaseChannel}/messages/${releaseMessageId}` && request.method === "PATCH") { const payload=await request.json<any>(); return response({id:releaseMessageId,channel_id:releaseChannel,author:{id:botId},content:payload.content,embeds:payload.embeds,components:payload.components}); }
			return response({ error: "unexpected Discord request" }, 500);
		} };
		const githubApi = { async fetch(request: Request) {
			const path = new URL(request.url).pathname;
			if (path === "/repos/RustKore/RustKore") return response({ id: 1472554035, full_name: "RustKore/RustKore", private: false });
			if (path === `/repos/RustKore/RustKore/releases/${remoteId}`) return response({ id: Number(remoteId), draft: false, prerelease: false, published_at: timestamp });
			return response({}, 404);
		} };
		const env = { ...runtimeEnv, GITHUB_API_TOKEN: "fixture-read-token", github_api: githubApi, DISCORD_RELEASES_CHANNEL_ID: releaseChannel, discord_api: discordApi };
		expect(new URL(url).toString().length).toBeGreaterThan(512);
		const publicationBatch=await processDiscordEventBatch(db,{...env,DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId} as any,{maxEvents:1}),publicationResult=publicationBatch.results[0],deliveryState=await db.prepare("SELECT status,last_error_code AS code,snapshot_completed AS snapshotCompleted,lease_token AS lease FROM discord_event_outbox WHERE id=?").bind(eventId).first<any>(),linkState=await db.prepare("SELECT entity_id,message_id,channel_id,processed_revision FROM discord_entity_links WHERE entity_id=?").bind(entityId).first<any>();
		expect(publicationResult,JSON.stringify({deliveryState,linkState,discordWrites,requests})).toMatchObject({ processed: true, reason: "published" });
		expect(discordWrites).toBe(1);
		expect(await db.prepare("SELECT status,attempts,last_error_code AS code,lease_token AS lease FROM discord_event_outbox WHERE id=?").bind(eventId).first<any>())
			.toMatchObject({ status: "published", attempts: 1, lease: null });
		expect(await run(env, entityId)).toEqual({ processed: false, reason: "empty" });
		expect(await db.prepare("SELECT status,attempts,last_error_code AS code FROM discord_event_outbox WHERE id=?").bind(eventId).first<any>())
			.toMatchObject({ status: "published", attempts: 1 });
	});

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
		expect(publishedBody.message.content).toBe("-# 🧩 New task");
		expect(publishedBody.message.embeds[0].color).toBe(0xc67446);
		expect(publishedBody.message.embeds[0].title.replaceAll("\\", "")).toBe(title);
		expect(publishedBody.message.embeds[0].fields).toBeUndefined();
		expect(publishedBody.message.embeds[0].description).toBe(`Synthetic private marker description\n\nGeneral · Normal priority · Unassessed\n\n🟢 Available`);
		expect(publishedBody.name).toBe(title);
		expect(publishedBody.message.embeds[0].footer.text).toBe("RustKore · Development Tasks");
		expect(publishedBody.message.embeds[0].description).not.toContain(`https://rustkore.dev/#task/${created.body.id}`);
		const taskCorrelation = new URL(publishedBody.message.embeds[0].footer.icon_url);
		expect(correlationField(taskCorrelation.toString(),"entity")).toBe(created.body.id);
		expect(correlationField(taskCorrelation.toString(),"revision")).toBe("1");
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

	it("publishes only public decision fields to the explicit discussions forum", async () => {
		const member=await credential("Decision Discord author","collaborator");orgMemberships.set("decision-discord-author","member");organizationTeams.set("decision-discord-author",new Set(["Developers"]));
		const session=await createWebSession(member.collaboratorId),deliveryEnv={...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"},privateMarker=`private-summary-${crypto.randomUUID()}`;
		const create=async(visibility:"private"|"public")=>json<any>(await webRequest("/api/architecture/decisions","POST",session,{title:"Synthetic public architecture decision",class:"B",problem:"A bounded public problem statement",motivation:privateMarker,recommendation:privateMarker,evidence:[privateMarker],visibility,alternatives:[{title:"Bounded option",advantages:["Public advantage"],disadvantages:[privateMarker],tradeoffs:[privateMarker]}]},{...deliveryEnv}));
		const draft=await create("private");expect(await db.prepare("SELECT id FROM discord_event_outbox WHERE entity_id=?").bind(draft.id).first<any>()).toBeNull();
		const draftDetail=await json<any>(await webRequest(`/api/architecture/decisions/${draft.id}`,"GET",session,undefined,deliveryEnv));
		await webRequest(`/api/architecture/decisions/${draft.id}`,"PATCH",session,{expectedRevision:draftDetail.decision.revision,title:"Still private"},deliveryEnv);
		expect(await db.prepare("SELECT id FROM discord_event_outbox WHERE entity_id=?").bind(draft.id).first<any>()).toBeNull();
		const created=await create("public"),forum="1578496956666666666";await db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(? ,'quality_testing')").bind(created.id).run();
		await db.prepare("UPDATE architecture_decisions SET question_state='open' WHERE id=?").bind(created.id).run();await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_type='decision' AND entity_id NOT IN (?,?) AND destination_key='discussions' AND status IN ('pending','uncertain')").bind(created.id,draft.id).run();
		const deliver=async(id:string)=>{const event=await eventFor(id),threadId=nextId();let body:any;const api=baseDiscordApi({forumId:forum,onCreate:async(request)=>{body=await request.json<any>();return response({...forumThread(event.entityId,event.sourceActivityId,threadId,{entityType:"decision",forumId:forum,name:body.name}),applied_tags:body.applied_tags??[],message:{id:threadId,channel_id:threadId,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components}});}},event);const approvals=await reviewedTestApprovals([id]);const result=await processOneDiscordEvent(db,{...deliveryEnv,architecture_publication_approvals:approvals,DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api} as any);return {result,body};};
		const direct=await deliver(created.id);expect(direct.result).toEqual({processed:true,reason:"published"});expect(direct.body.name).toBe("Synthetic public architecture decision");expect(direct.body.message.content).toBe("");expect(direct.body.message.embeds[0].color).toBe(0x8a63c7);
		const payload=JSON.stringify(direct.body.message.embeds);expect(payload).toContain("A bounded public problem statement");expect(payload).toContain("**Status**\\nOpen");expect(payload).toContain("Options under consideration");expect(payload).not.toContain("Public advantage");expect(payload).not.toContain("decisionClass");expect(payload).not.toContain(privateMarker);
		const reference=direct.body.message.components[0].components[0];expect(reference.label).toBe("Architecture reference");expect(reference.url).toBe(`https://rustkore.dev/architecture.html?view=decisions#question=${created.id}`);expect(new URL(reference.url).search).toBe("?view=decisions");
		const decisionCorrelation=new URL(direct.body.message.embeds[0].footer.icon_url);expect(correlationField(decisionCorrelation.toString(),"entity")).toBe(created.id);expect(correlationField(decisionCorrelation.toString(),"type")).toBe("d");
		const links=await db.prepare("SELECT COUNT(*) AS count,source_history_id AS sourceHistoryId FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(created.id).first<any>();expect(Number(links.count)).toBe(1);
		expect((await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_id=?").bind(created.id).first<any>()).status).toBe("published");
		const beforePublish=await json<any>(await webRequest(`/api/architecture/decisions/${draft.id}`,"GET",session,undefined,deliveryEnv));expect((await webRequest(`/api/architecture/decisions/${draft.id}`,"PATCH",session,{expectedRevision:beforePublish.decision.revision,status:"discussion"},deliveryEnv)).status).toBe(200);await db.batch([db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(? ,'quality_testing')").bind(draft.id),db.prepare("UPDATE architecture_decisions SET question_state='open' WHERE id=?").bind(draft.id)]);
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_type='decision' AND entity_id<>? AND destination_key='discussions' AND status IN ('pending','uncertain')").bind(draft.id).run();
		const later=await deliver(draft.id);expect(later.result,JSON.stringify({event:await db.prepare("SELECT entity_type,entity_id,destination_key,status,source_history_id FROM discord_event_outbox WHERE entity_id=?").bind(draft.id).first<any>(),forum,deliveryEnv})).toEqual({processed:true,reason:"published"});expect(later.body.name).toBe("Still private");expect(later.body.message.content).toBe("");expect(JSON.stringify(later.body.message.embeds)).not.toContain(privateMarker);
	});
	it("publishes, archives and reopens approvals without replacing the starter or community messages",async()=>{
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE status IN ('pending','uncertain')").run();
		const name="approval-lifecycle-"+crypto.randomUUID(),member=await credential(name,"collaborator");
		orgMemberships.set(name,"member");organizationTeams.set(name,new Set(["Maintainers"]));
		const session=await createWebSession(member.collaboratorId),deliveryEnv={...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"};
		const created=await webRequest("/api/architecture/questions","POST",session,approvedQuestionPayload({title:"Approval lifecycle",description:"A test question",state:"open",componentIds:[],taskIds:[]} as any),deliveryEnv);
		expect(created.status).toBe(201);const record=await created.json<any>();
		const forum="1578496956666666666";let thread:any,starter:any,threadId="",posts=0,failArchiveOnce=false,failVerification=false,moderatorArchiveOnRead=0;
		const messages=new Map<string,any>(),operations:string[]=[];
		const api=baseDiscordApi({forumId:forum,permissionBits:String(BigInt(permissions)|(1n<<51n)),
			onCreate:async(request,row)=>{const body=await request.json<any>();threadId=nextId();thread={...forumThread(record.id,row.sourceActivityId,threadId,{entityType:"decision",forumId:forum,name:body.name}),applied_tags:body.applied_tags,last_message_id:threadId};
				thread.thread_metadata.archive_timestamp=new Date().toISOString();
				starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});},
			extra:async(request,url)=>{
				const path=url.pathname.replace("/api/v10","");
				if(!threadId)return null;
				if(path===`/channels/${threadId}`){
					if(request.method==="GET"&&failVerification){failVerification=false;return response({},503);}
                    if(request.method==="GET"&&moderatorArchiveOnRead>0&&--moderatorArchiveOnRead===0){
                        thread.thread_metadata.archive_timestamp=new Date(Date.parse(thread.thread_metadata.archive_timestamp)+10000).toISOString();
                    }
					if(request.method==="PATCH"){const b=await request.json<any>();operations.push("thread:"+JSON.stringify(b));thread={...thread,...b,thread_metadata:{...thread.thread_metadata,...(b.archived!==undefined?{archived:b.archived,archive_timestamp:new Date().toISOString()}:{})}};
						if(b.archived===true&&failArchiveOnce){failArchiveOnce=false;failVerification=true;}}
					return response(thread);
				}
				if(path===`/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH"){operations.push("starter");starter={...starter,...await request.json<any>()};}return response(starter);}
				if(path===`/channels/${threadId}/messages`&&request.method==="POST"){
					const body=await request.json<any>(),id=nextId();posts++;operations.push("post");const m={id,channel_id:threadId,author:{id:botId},pinned:false,...body};messages.set(id,m);thread.last_message_id=id;return response(m);
				}
				if(path===`/channels/${threadId}/messages`&&request.method==="GET") {
					const after=url.searchParams.get("after");return response([...messages.values()].filter(m=>!after||BigInt(m.id)>BigInt(after)));
				}
				const pin=path.match(new RegExp(`^/channels/${threadId}/messages/pins/(\\d+)$`));
				if(pin){const m=messages.get(pin[1]);if(!m)return response({},404);m.pinned=request.method==="PUT";operations.push(m.pinned?"pin":"unpin");return new Response(null,{status:204});}
				const msg=path.match(new RegExp(`^/channels/${threadId}/messages/(\\d+)$`));
				if(msg&&messages.has(msg[1])){const m=messages.get(msg[1]);if(request.method==="PATCH")Object.assign(m,await request.json<any>());return response(m);}
				return null;
			}}, {entityType:"decision",entityId:record.id,sourceActivityId:""});
		const envOverride={...deliveryEnv,DISCORD_BOT_TOKEN:"synthetic",DISCORD_APPLICATION_ID:botId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api};
		const deliver=async()=>{
			await db.prepare("UPDATE discord_event_outbox SET status='blocked' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(record.id).run();
			for(let i=0;i<8;i++){
				await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch() WHERE entity_id=? AND status IN ('pending','uncertain')").bind(record.id).run();
				const result=await processOneDiscordEvent(db,envOverride as any);
				if(result.reason==="published")return;
				if(result.reason!=="upstream_uncertain")throw new Error(result.reason);
			}
			throw new Error("delivery did not complete");
		};
		const copyFor=async(state:"open"|"closed")=>{
			const source=await json<any>(await webRequest(`/api/architecture/publication-copies/${record.id}`,"GET",session,undefined,deliveryEnv));
			const en={title:"Approval lifecycle",question:"A test question",discussion:"Technical context",conclusion:state==="closed"?"Use typed tasks":"",alternatives:[]};
			const pt={title:"Ciclo de aprovação",question:"Uma questão de teste",discussion:"Contexto técnico",conclusion:state==="closed"?"Usar tarefas tipadas":"",alternatives:[]};
			const enSha=await sha256Json(en),ptSha=await sha256Json(pt),assessment={kind:"automated_semantic",result:"equivalent",agent:"fixture",policyVersion:"1",evidence:"Synthetic",englishContentSha256:enSha,translationContentSha256:ptSha};
			await db.batch([
				db.prepare(`UPDATE discord_architecture_publication_copies SET source_revision=?,source_sha256=?,content_json=?,content_sha256=?,approval_state='approved' WHERE decision_id=?`).bind(source.source.revision,source.sourceSha256,JSON.stringify(en),enSha,record.id),
				db.prepare(`UPDATE discord_architecture_publication_translations SET source_revision=?,source_content_sha256=?,content_json=?,content_sha256=?,assessment_json=?,assessment_sha256=? WHERE decision_id=?`).bind(source.source.revision,enSha,JSON.stringify(pt),ptSha,JSON.stringify(assessment),await sha256Json(assessment),record.id)
			]);
		};
		const change=async(state:"open"|"closed",revision:number)=>webRequest(`/api/architecture/questions/${record.id}`,"PATCH",session,{expectedRevision:revision,title:"Approval lifecycle",description:"A test question",state,conclusion:state==="closed"?"Use typed tasks":"",discordTopicUrl:`https://discord.com/channels/${guildId}/${threadId}`,componentIds:[],taskIds:[]},deliveryEnv);
		await deliver();const original=threadId;expect(posts).toBe(0);
		expect((await change("closed",1)).status).toBe(200);await copyFor("closed");await deliver();
		expect(posts).toBe(1);expect(thread.thread_metadata.archived).toBe(true);expect(thread.thread_metadata.locked).toBe(false);
		expect(operations.indexOf("post")).toBeLessThan(operations.indexOf("pin"));
		expect(operations.indexOf("pin")).toBeLessThan(operations.findIndex(x=>x.includes('"archived":true')));
		const first=[...messages.values()][0];expect(first.pinned).toBe(true);expect(starter.embeds[0].description).toContain(first.id);
		// A refresh temporarily opens a bot-owned archive and restores it using
		// the checkpoint written during this delivery.
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch() WHERE entity_id=?").bind(record.id).run();
		await deliver();expect(thread.thread_metadata).toMatchObject({archived:true,locked:false});expect(posts).toBe(1);
		expect(operations.filter(x=>x.includes('"archived":false'))).toHaveLength(1);
		const manual={id:nextId(),pinned:true,author:{id:"1578496955555555555"},content:"Community note"};messages.set(manual.id,manual);
		// A community reply naturally reactivates the topic. An editorial refresh must not archive it again.
		thread.thread_metadata.archived=false;thread.last_message_id=manual.id;
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch() WHERE entity_id=?").bind(record.id).run();
		await deliver();expect(thread.thread_metadata.archived).toBe(false);expect(posts).toBe(1);
		expect((await change("open",2)).status).toBe(200);await copyFor("open");await deliver();
		expect(first.pinned).toBe(false);expect(manual.pinned).toBe(true);expect(starter.embeds[0].description).not.toContain(first.id);
		expect((await change("closed",3)).status).toBe(200);await copyFor("closed");await deliver();
		expect(posts).toBe(2);expect(threadId).toBe(original);expect(first.pinned).toBe(false);expect(manual.pinned).toBe(true);
		expect(thread.thread_metadata.archived).toBe(true);expect([...messages.values()].filter(m=>m.author.id===botId)).toHaveLength(2);
		expect((await change("open",4)).status).toBe(200);await copyFor("open");await deliver();
		expect(threadId).toBe(original);expect(thread.thread_metadata).toMatchObject({archived:false,locked:false});
		expect(thread.applied_tags).toContain(decisionForumTagFixtures.find(tag=>tag.name==="Pending")!.id);
		expect(manual.pinned).toBe(true);expect([...messages.values()].filter(m=>m.author.id===botId)).toHaveLength(2);
		// Reopen and close officially before delivery. The new approval is a
		// verified bot message and must not be mistaken for community activity.
		expect((await change("closed",5)).status).toBe(200);await copyFor("closed");await deliver();
		expect((await change("open",6)).status).toBe(200);
		expect((await change("closed",7)).status).toBe(200);await copyFor("closed");await deliver();
		expect(threadId).toBe(original);expect(thread.thread_metadata.archived).toBe(true);expect(posts).toBe(4);
		// An official reopen can arrive after PATCH succeeded but its verification
		// GET failed. Recover the recorded bot ownership before reopening.
		expect((await change("open",8)).status).toBe(200);await copyFor("open");await deliver();
		expect((await change("closed",9)).status).toBe(200);await copyFor("closed");failArchiveOnce=true;
		for(let i=0;i<8&&failArchiveOnce;i++) {
			await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch() WHERE entity_id=? AND status IN ('pending','uncertain')").bind(record.id).run();
			await processOneDiscordEvent(db,envOverride as any);
		}
		expect(failArchiveOnce).toBe(false);expect(thread.thread_metadata.archived).toBe(true);
		expect((await change("open",10)).status).toBe(200);await copyFor("open");await deliver();
		expect(threadId).toBe(original);expect(thread.thread_metadata).toMatchObject({archived:false,locked:false});
		expect([...messages.values()].filter(m=>m.author.id===botId&&m.pinned)).toHaveLength(0);
        // A moderator can rearchive between the initial GET and recovery GET.
        // The recovered state must not be treated as a bot-owned archive.
        expect((await change("closed",11)).status).toBe(200);await copyFor("closed");failArchiveOnce=true;
        for(let i=0;i<8&&failArchiveOnce;i++){
            await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch() WHERE entity_id=? AND status IN ('pending','uncertain')").bind(record.id).run();
            await processOneDiscordEvent(db,envOverride as any);
        }
        expect(failArchiveOnce).toBe(false);
        expect((await change("open",12)).status).toBe(200);await copyFor("open");
        const reopenWrites=operations.filter(x=>x.includes('"archived":false')).length;
        moderatorArchiveOnRead=2;
        await db.prepare("UPDATE discord_event_outbox SET next_attempt_at=unixepoch() WHERE entity_id=? AND status IN ('pending','uncertain')").bind(record.id).run();
        await processOneDiscordEvent(db,envOverride as any);
        expect(moderatorArchiveOnRead).toBe(0);
        expect(thread.thread_metadata.archived).toBe(true);
        expect(operations.filter(x=>x.includes('"archived":false'))).toHaveLength(reopenWrites);
        expect((await db.prepare("SELECT archive_state AS state FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(record.id).first<any>()).state).toBeNull();
	});
	it("adopts official topics without skipping the starter update and repairs missing official URLs from validated links", async () => {
		const login=`topic-adoption-${crypto.randomUUID()}`,member=await credential(login,"collaborator"),maintainerSession=await createWebSession(member.collaboratorId);orgMemberships.set(login,"member");organizationTeams.set(login,new Set(["Maintainers"]));
		for(const mode of ["official_url_without_link","official_url_without_legacy_correlation","official_url_with_conflicting_legacy_marker","link_without_official_url"] as const){
			const forum="1578496956666666666",threadId=nextId(),url=`https://discord.com/channels/${guildId}/${threadId}`;
			const created=await webRequest("/api/architecture/questions","POST",maintainerSession,approvedQuestionPayload({title:`Synthetic adoption ${mode}`,description:"Validate existing topic correlation.",state:"open",discordTopicUrl:mode==="link_without_official_url"?"":url,componentIds:[],taskIds:[]} as any),{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
			expect(created.status).toBe(201);const record=await created.json<any>(),event=await eventFor(record.id),thread=forumThread(record.id,event.sourceActivityId,threadId,{entityType:"decision",forumId:forum,name:"Old title"}),icon=correlationIconUrl({kind:"snapshot",entityType:"decision",entityId:record.id,revision:String(event.aggregateRevision??1),sourceId:event.sourceActivityId,event:"snapshot"}),starter=starterMessage(record.id,event.sourceActivityId,threadId,{content:"Old publication",embeds:[{title:"Outdated public copy",...(mode==="official_url_without_legacy_correlation"?{}:mode==="official_url_with_conflicting_legacy_marker"?{footer:{text:"rk-decision:another-official-record"}}:{footer:{text:`rk-decision:${record.id} · rk-snapshot:decision:${record.id}:0`,icon_url:icon}})}]}),reply={id:nextId(),channel_id:threadId,author:{id:nextId(),bot:false},content:"Preserve this community reply."};
			if(mode==="link_without_official_url")await db.prepare("INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at) VALUES('decision',?,?,'discussions','forum_thread',?,?,?,?,?,1,unixepoch(),unixepoch())").bind(record.id,record.id,guildId,forum,threadId,threadId,event.sourceActivityId).run();
			let starterPatches=0,topicCreates=0;const requestPaths:string[]=[];
			const api=baseDiscordApi({forumId:forum,extra:async(request,url)=>{
				requestPaths.push(`${request.method} ${url.pathname}`);
				if(url.pathname===`/api/v10/channels/${threadId}`){if(request.method==="PATCH")Object.assign(thread,await request.json<any>());return response(thread);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH"){starterPatches++;Object.assign(starter,await request.json<any>());}return response(starter);}
				if(url.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response([starter,reply]);
				if(url.pathname===`/api/v10/channels/${forum}/threads`&&request.method==="POST")topicCreates++;
				return null;
			}},event);
			await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(record.id).run();
			const approvals=await reviewedTestApprovals([record.id]),result=await processOneDiscordEvent(db,{...runtimeEnv,ARCHITECTURE_DELIBERATION_ENABLED:"false",architecture_publication_approvals:approvals,DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api} as any);
			if(mode==="official_url_with_conflicting_legacy_marker"){
				expect(result,`adoption mode ${mode}: ${JSON.stringify(result)}`).toEqual({processed:true,reason:"official_topic_unverified"});expect(topicCreates).toBe(0);expect(starterPatches).toBe(0);
				expect(await db.prepare("SELECT 1 AS found FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(record.id).first<any>()).toBeNull();expect(reply.content).toBe("Preserve this community reply.");
				await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(record.id)]);continue;
			}
			expect(result,`adoption mode ${mode}: ${JSON.stringify(result)}; requests=${requestPaths.join(",")}`).toEqual({processed:true,reason:"published"});expect(topicCreates).toBe(0);
			expect((await db.prepare("SELECT thread_id AS id FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(record.id).all<any>()).results).toEqual([{id:threadId}]);
			expect((await db.prepare("SELECT discord_topic_url AS url FROM architecture_decisions WHERE id=?").bind(record.id).first<any>()).url).toBe(url);
			if(mode==="official_url_without_link"){expect(starterPatches).toBeGreaterThan(0);expect(starter.embeds[0].title).not.toBe("Outdated public copy");}
			expect(reply.content).toBe("Preserve this community reply.");
			await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_type='decision' AND entity_id=?").bind(record.id),db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(record.id)]);
		}
	});

	it("persists an adopted official topic before the starter update and retries the same topic after a lost update", async () => {
		const login=`topic-adoption-retry-${crypto.randomUUID()}`,member=await credential(login,"collaborator"),maintainerSession=await createWebSession(member.collaboratorId);orgMemberships.set(login,"member");organizationTeams.set(login,new Set(["Maintainers"]));
		const forum="1578496956666666666",threadId=nextId(),url=`https://discord.com/channels/${guildId}/${threadId}`;
		const created=await webRequest("/api/architecture/questions","POST",maintainerSession,approvedQuestionPayload({title:"Synthetic adoption retry",description:"Validate retry after a lost starter update.",state:"open",discordTopicUrl:url,componentIds:[],taskIds:[]} as any),{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true"});
		expect(created.status).toBe(201);const record=await created.json<any>(),event=await eventFor(record.id);
		const thread=forumThread(record.id,event.sourceActivityId,threadId,{entityType:"decision",forumId:forum,name:"Old title",applied_tags:[]});
		const starter=starterMessage(record.id,event.sourceActivityId,threadId,{content:"Old publication",embeds:[{title:"Outdated public copy"}]}),reply={id:nextId(),channel_id:threadId,author:{id:nextId(),bot:false},content:"Preserve this community reply."};
		let starterPatches=0,topicCreates=0,failNextStarterPatch=true;
		const api=baseDiscordApi({forumId:forum,extra:async(request,requestUrl)=>{
			if(requestUrl.pathname===`/api/v10/channels/${threadId}`){if(request.method==="PATCH")Object.assign(thread,await request.json<any>());return response(thread);}
			if(requestUrl.pathname===`/api/v10/channels/${threadId}/messages/${threadId}`){if(request.method==="PATCH"){if(failNextStarterPatch){failNextStarterPatch=false;return response({error:"simulated lost starter update"},500);}starterPatches++;Object.assign(starter,await request.json<any>());}return response(starter);}
			if(requestUrl.pathname===`/api/v10/channels/${threadId}/messages`&&request.method==="GET")return response([starter,reply]);
			if(requestUrl.pathname===`/api/v10/channels/${forum}/threads`&&request.method==="POST")topicCreates++;
			return null;
		}},event);
		const env={...runtimeEnv,ARCHITECTURE_DELIBERATION_ENABLED:"false",DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api} as any;
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id<>? AND status IN ('pending','uncertain')").bind(record.id).run();
		const approvals=await reviewedTestApprovals([record.id]);
		const first=await processOneDiscordEvent(db,{...env,architecture_publication_approvals:approvals});
		expect(first.processed).toBe(true);expect(first.reason,JSON.stringify(first)).not.toBe("published");
		expect(topicCreates).toBe(0);expect(starterPatches).toBe(0);expect(starter.embeds[0].title).toBe("Outdated public copy");
		expect((await db.prepare("SELECT thread_id AS id FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(record.id).first<any>())).toEqual({id:threadId});
		expect((await db.prepare("SELECT discord_topic_url AS url FROM architecture_decisions WHERE id=?").bind(record.id).first<any>()).url).toBe(url);
		expect((await db.prepare("SELECT snapshot_completed AS done FROM discord_event_outbox WHERE id=?").bind(event.id).first<any>()).done).toBe(0);
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_required=0,last_error_code=NULL WHERE id=?").bind(event.id).run();
		const retry=await processOneDiscordEvent(db,{...env,architecture_publication_approvals:approvals});
		expect(retry).toEqual({processed:true,reason:"published"});
		expect(topicCreates).toBe(0);expect(starterPatches).toBe(1);expect(starter.embeds[0].title).not.toBe("Outdated public copy");
		expect((await db.prepare("SELECT thread_id AS id FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(record.id).all<any>()).results).toEqual([{id:threadId}]);
		expect(reply.content).toBe("Preserve this community reply.");
		await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_type='decision' AND entity_id=?").bind(record.id),db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(record.id),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(record.id)]);
	});

	it("rechecks decision visibility before each Discord request and stops after a concurrent privacy change", async () => {
		const member=await credential("Decision visibility race","collaborator");orgMemberships.set("decision-visibility-race","member");organizationTeams.set("decision-visibility-race",new Set(["Developers"]));
		const session=await createWebSession(member.collaboratorId),requestEnv={...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true",ARCHITECTURE_DELIBERATION_ENABLED:"true"},created=await json<any>(await webRequest("/api/architecture/decisions","POST",session,{title:"Visibility race fixture",problem:"Must stop before public delivery",visibility:"public",alternatives:[{title:"Safe option"}]},requestEnv));
		const forum="1578496956666666666",event=await eventFor(created.id);let threadWrites=0,permissionRead=false;
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_type='decision' AND entity_id<>? AND destination_key='discussions' AND status IN ('pending','uncertain')").bind(created.id).run();
		const api=baseDiscordApi({forumId:forum,onCall:async(request,url)=>{if(url.pathname.endsWith(`/permissions/member/${botId}`)){permissionRead=true;await db.prepare("UPDATE architecture_decisions SET visibility='private' WHERE id=?").bind(created.id).run();}if(url.pathname.endsWith("/threads")&&request.method==="POST")threadWrites++;}},event);
		const result=await processOneDiscordEvent(db,{...requestEnv,DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api} as any);
		expect(permissionRead).toBe(true);expect(threadWrites).toBe(0);expect(result).toEqual({processed:true,reason:"decision_not_public"});
		expect((await db.prepare("SELECT status,last_error_code FROM discord_event_outbox WHERE entity_id=?").bind(created.id).first<any>())).toEqual({status:"blocked",last_error_code:"destination_mismatch"});
	});

	it("processes task and decision deliveries through the same bounded scheduler", async () => {
		const member=await credential("Mixed Discord batch author","collaborator");orgMemberships.set("mixed-discord-batch-author","member");organizationTeams.set("mixed-discord-batch-author",new Set(["Developers"]));
		const session=await createWebSession(member.collaboratorId),decision=await json<any>(await webRequest("/api/architecture/decisions","POST",session,{title:"Mixed scheduler decision",problem:"Use the shared delivery scheduler",visibility:"public",alternatives:[{title:"Shared queue"}]},{...runtimeEnv,DISCORD_EVENT_DELIVERY_ENABLED:"true",ARCHITECTURE_DELIBERATION_ENABLED:"true"}));await db.batch([db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(? ,'quality_testing')").bind(decision.id),db.prepare("UPDATE architecture_decisions SET question_state='open' WHERE id=?").bind(decision.id)]);
		const task=(await createTask(true,`Mixed scheduler task ${crypto.randomUUID()}`)).body,decisionForum="1578496956666666666",createdTopics:string[]=[];
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE entity_id NOT IN (?,?) AND status IN ('pending','uncertain')").bind(decision.id,task.id).run();
		const api={async fetch(request:Request){
			const url=new URL(request.url),path=url.pathname;
			if(path==="/api/v10/users/@me")return response({id:botId,bot:true});
			if(path===`/api/v10/guilds/${guildId}`)return response({id:guildId});
			const forumMatch=path.match(/^\/api\/v10\/channels\/(\d+)$/);
			if(forumMatch)return response({id:forumMatch[1],guild_id:guildId,type:15,flags:0,available_tags:decisionForumTagFixtures,permission_overwrites:[]});
			if(path.endsWith(`/permissions/member/${botId}`))return response({permissions});
			if(path.endsWith(`/permissions/role/${guildId}`))return response({permissions:String(1n<<38n)});
			const createMatch=path.match(/^\/api\/v10\/channels\/(\d+)\/threads$/);
			if(createMatch&&request.method==="POST"){
				const body=await request.json<any>(),name=String(body.name),correlationUrl=body.message.embeds?.[0]?.footer?.icon_url,entityId=typeof correlationUrl==="string"?correlationField(correlationUrl,"entity"):null;
				expect(entityId).toBeTruthy();const event=await eventFor(entityId!);
				const id=nextId(),topic=forumThread(entityId!,event.sourceActivityId,id,{entityType:event.entityType,forumId:createMatch[1],name});createdTopics.push(event.entityType);
				return response({...topic,applied_tags:body.applied_tags??[],message:{id,channel_id:id,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components}});
			}
			return response({error:"unexpected"},500);
		}};
		const approvals=await reviewedTestApprovals([decision.id]);const result=await processDiscordEventBatch(db,{...runtimeEnv,architecture_publication_approvals:approvals,ARCHITECTURE_DELIBERATION_ENABLED:"true",DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"synthetic-bot-secret",DISCORD_APPLICATION_ID:botId,DISCORD_TASKS_FORUM_CHANNEL_ID:forumId,DISCORD_DECISIONS_FORUM_CHANNEL_ID:decisionForum,discord_api:api} as any,{maxEvents:2,d1QueryBudget:120});
		expect(result.results.map(item=>item.reason)).toEqual(["published","published"]);
		expect(createdTopics.sort()).toEqual(["decision","task"]);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id IN (?,?)").bind(decision.id,task.id).first<any>()).count)).toBe(2);
	});

	it("delivers several queued events in one scheduled run and stops on a rate limit", async () => {
		await db.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_uncertain' WHERE status IN ('pending','uncertain')").run();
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
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
			if(path===`/api/v10/channels/${forumId}`)return response({id:forumId,guild_id:guildId,type:15,flags:0,available_tags:decisionForumTagFixtures,permission_overwrites:[]});
			if(path===`/api/v10/channels/${forumId}/permissions/member/${botId}`)return response({permissions});
			if(path===`/api/v10/channels/${forumId}/permissions/role/${guildId}`)return response({permissions:String(1n<<38n)});
			if(path===`/api/v10/guilds/${guildId}/threads/active`)return response({threads:[]});
			if(path===`/api/v10/channels/${forumId}/threads/archived/public`)return response({threads:[],has_more:false});
			if(path===`/api/v10/channels/${forumId}/threads`&&request.method==="POST"){const body=await request.json<any>();threadId=nextId();thread=forumThread(taskId,"create",threadId,{name:body.name});starter={id:threadId,channel_id:threadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...thread,message:starter});}
			if(path===`/api/v10/channels/${threadId}`&&request.method==="GET")return response(thread);
			if(path===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
				if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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

	it("reopens unlocked inactivity archives for sync and preserves moderator locks", async () => {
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
			else{expect(result.reason).toBe("published");expect(patchBodies).toContainEqual({archived:false});expect(patchCount).toBeGreaterThan(0);expect(thread.thread_metadata).toMatchObject({archived:false,locked:false});}
		}
	});

	it("updates the task summary and emits one event notification for submission, review, and integration", async () => {
		githubPullOverrides = {}; githubHeadSha = null;
		const created = await createTask(true, `Discord task lifecycle delivery ${crypto.randomUUID()}`), taskId = created.body.id;
		const dependent = await createTask(true, `Discord dependency child ${crypto.randomUUID()}`, [taskId]), dependentId=dependent.body.id;
		let dependentThreadId="", dependentStarter:any, dependentThread:any, dependentCreates=0;
		const taskTagNames={available:"Available",blocked:"Blocked",reserved:"In Progress",in_review:"Review",approved:"Approved",integrated:"Integrated"},taskTagRows=Object.values(taskTagNames).map((name,index)=>({id:String(1578496955555555900+index),name,moderated:false})),taskTagId=(name:string)=>taskTagRows.find(row=>row.name===name)!.id;
		const dependentApi=baseDiscordApi({
			onCreate:async(request,row)=>{dependentCreates++;const body=await request.json<any>();dependentThreadId=nextId();dependentThread=forumThread(row.entityId,row.sourceActivityId,dependentThreadId,{name:body.name});dependentStarter={id:dependentThreadId,channel_id:dependentThreadId,author:{id:botId},embeds:body.message.embeds,components:body.message.components};return response({...dependentThread,message:dependentStarter});},
			extra:async(request,url)=>{if(url.pathname===`/api/v10/channels/${dependentThreadId}`){if(request.method==="PATCH"){const patch=await request.json<any>();dependentThread={...dependentThread,...patch,thread_metadata:{...dependentThread.thread_metadata,archived:patch.archived??dependentThread.thread_metadata?.archived}};}return response(dependentThread);}if(url.pathname===`/api/v10/channels/${dependentThreadId}/messages/${dependentThreadId}`&&request.method==="PATCH"){dependentStarter={...dependentStarter,...await request.json<any>()};return response(dependentStarter);}return null;},
			onMessageRead:async()=>response(dependentStarter),
		},await eventFor(dependentId));
		let threadId = "", starter: any, thread: any, creates = 0, patches = 0, topicPatches = 0, loseNextNotificationResponse = false;
		const notifications: any[] = [];
		const simulatedDiscord = { async fetch(request: Request) {
			const url = new URL(request.url), path = url.pathname;
			if (path === "/api/v10/users/@me") return response({ id: botId, bot: true });
			if (path === `/api/v10/guilds/${guildId}`) return response({ id: guildId });
			if (path === `/api/v10/channels/${forumId}`) return response({ id: forumId, guild_id: guildId, type: 15, flags: 0, available_tags: taskTagRows, permission_overwrites: [] });
			if (path === `/api/v10/channels/${forumId}/permissions/member/${botId}`) return response({ permissions });
			if (path === `/api/v10/channels/${forumId}/permissions/role/${guildId}`) return response({ permissions: String(1n << 38n) });
			if (path === `/api/v10/guilds/${guildId}/threads/active`) return response({ threads: [] });
			if (path === `/api/v10/channels/${forumId}/threads/archived/public`) return response({ threads: [], has_more: false });
			if (path === `/api/v10/channels/${forumId}/threads` && request.method === "POST") {
				creates++; const body = await request.json<any>(); threadId = nextId();
				thread = { ...forumThread(taskId, "create", threadId, { name: body.name }), applied_tags: body.applied_tags ?? [] };
				starter = { id: threadId, channel_id: threadId, author: { id: botId }, content: body.message.content, embeds: body.message.embeds, components:body.message.components };
				return response({ ...thread, message: starter });
			}
			if (path === `/api/v10/channels/${threadId}` && request.method === "GET") return response(thread);
			if (path === `/api/v10/channels/${threadId}` && request.method === "PATCH") { topicPatches++; const patch=await request.json<any>();thread = { ...thread, ...patch, thread_metadata:{...thread.thread_metadata,archived:patch.archived??thread.thread_metadata?.archived} }; return response(thread); }
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "GET") return response(starter);
			if (path === `/api/v10/channels/${threadId}/messages/${threadId}` && request.method === "PATCH") { patches++; const body = await request.json<any>(); starter = { ...starter, content:body.content, embeds: body.embeds, components:body.components }; return response(starter); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "POST") { const body = await request.json<any>(), message = { id: nextId(), channel_id: threadId, author: { id: botId }, content:body.content, embeds: body.embeds, components:body.components }; notifications.push(message); if (loseNextNotificationResponse) { loseNextNotificationResponse = false; throw new Error("synthetic response loss after Discord accepted notification"); } return response(message); }
			if (path === `/api/v10/channels/${threadId}/messages` && request.method === "GET") return response(notifications);
			return response({ error: "unexpected simulated Discord request" }, 500);
		} };
		const deliveryEnv = { discord_api: simulatedDiscord, DISCORD_TASKS_TAGS: JSON.stringify(taskTagNames) };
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
		expect(notifications).toHaveLength(2); expect(notifications[1].content).toBe("-# ✅ Submission approved");expect(thread.applied_tags).toEqual([taskTagId("Approved")]); expect(JSON.stringify(notifications)).not.toContain("must not be sent to Discord");
		const adminGithubId = nextGithubId++, adminCollaboratorId = crypto.randomUUID(), adminLogin = `discord-lifecycle-admin-${crypto.randomUUID()}`;
		orgMemberships.set(adminLogin, "admin"); userIdsByLogin.set(adminLogin, adminGithubId);
		await db.prepare("INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(?,?,unixepoch(),?,?)").bind(adminCollaboratorId,"Discord lifecycle integration admin",adminGithubId,adminLogin).run();
		const session = await createWebSession(adminCollaboratorId);
		githubPullOverrides = { merge_commit_sha: "e".repeat(40) };
		const integrationResponse = await webRequest(`/api/admin/submissions/${submitted.output.submissionId}/integrate`, "POST", session, {}, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		expect(integrationResponse.status).toBe(200);
		expect((await run(deliveryEnv, taskId)).reason).toBe("published");
		expect(notifications).toHaveLength(3); expect(notifications[2].content).toBe("-# 🎉 Work integrated");expect(thread.applied_tags).toEqual([taskTagId("Integrated")]);expect(thread.thread_metadata.archived).toBe(true);
		expect((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id=?").bind(taskId).first<any>()).count).toBe(1);
		const dependencyEvent=await db.prepare("SELECT o.source_activity_id AS activityId,o.status,a.action FROM discord_event_outbox o JOIN activity a ON a.id=o.source_activity_id WHERE o.entity_id=? AND json_extract(a.details_json,'$.reason')='dependency_available'").bind(dependentId).first<any>();
		expect(dependencyEvent).toMatchObject({action:"task.dependency_available"});
		await db.prepare("UPDATE discord_event_outbox SET status='pending',next_attempt_at=unixepoch()-1 WHERE source_activity_id=? AND status='blocked'").bind(dependencyEvent.activityId).run();
		const noticesBeforeDependencyRefresh=notifications.length;
		expect((await run({discord_api:dependentApi},dependentId)).reason).toBe("published");
		expect(dependentStarter.embeds[0].description).toContain("🟢 Available");
		expect(notifications).toHaveLength(noticesBeforeDependencyRefresh);
		await db.prepare("DELETE FROM integrations WHERE task_id=?").bind(taskId).run();const taskAuthor=(await db.prepare("SELECT created_by FROM tasks WHERE id=?").bind(taskId).first<any>()).created_by;const rollbackEvent=await insertActivity(taskAuthor,"task.updated",{test:"restored to approved"},taskId);await taskEventOutboxStatement(db,taskId,rollbackEvent).run();expect((await run(deliveryEnv,taskId)).reason).toBe("published");expect(thread.thread_metadata.archived).toBe(false);expect(thread.applied_tags).toEqual([taskTagId("Approved")]);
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
			if(url.pathname===`/api/v10/channels/${threadId}`&&request.method==="PATCH"){Object.assign(thread,await request.json<any>());return response(thread);}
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
		const archivedThread = forumThread(archived.body.id, archivedEvent.sourceActivityId, archivedThreadId);let archivePatches=0;
		const archivedApi = baseDiscordApi({ archivedPages: [{ threads: [{ ...archivedThread, thread_metadata: { archived: true, locked: false, archive_timestamp: new Date().toISOString() } }], has_more: false }], extra: async (request,url) => {if(url.pathname===`/api/v10/channels/${archivedThreadId}`&&request.method==="PATCH"){archivePatches++;return response({...archivedThread,thread_metadata:{archived:false,locked:false}});}return null;}, onMessageRead: async (_request, id, row) => response(starterMessage(row.entityId, row.sourceActivityId, id)) }, archivedEvent);
		expect(await run({ discord_api: archivedApi }, archived.body.id)).toMatchObject({ reason: "published" });
		expect(archivePatches).toBeGreaterThanOrEqual(1);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(archived.body.id).first<any>()).count)).toBe(1);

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
			["role can create posts", { permission_overwrites: [{ id: "1578496955555555566", type: 0, allow: String(1n << 11n), deny: "0" }] }, permissions, "permissions"],
			["missing read permission", {}, String((1n << 10n) | (1n << 11n)), "permissions"],
			["missing Manage Posts", {}, String(BigInt(permissions) & ~(1n << 34n)), "permissions"],
			["Administrator granted", {}, String(BigInt(permissions) | (1n << 3n)), "permissions"],
			["Manage Channels granted", {}, String(BigInt(permissions) | (1n << 4n)), "permissions"],
			["Manage Roles granted", {}, String(BigInt(permissions) | (1n << 28n)), "permissions"],
		] as const) {
			const created = await createTask(true, `${name} ${crypto.randomUUID()}`); let writes = 0;
			const api = baseDiscordApi({ channel, permissionBits, onCreate: async () => { writes++; return response({}); } }, await eventFor(created.body.id));
			const result = await run({ discord_api: api }, created.body.id);
			expect(result.reason).toBe(expected); expect(writes).toBe(0);
		}
		const adminRoleId="1578496955555555567",adminOverride=await createTask(true,`Administrator forum override ${crypto.randomUUID()}`),adminApi=baseDiscordApi({channel:{permission_overwrites:[{id:adminRoleId,type:0,allow:String(1n<<11n),deny:"0"}]},roles:[{id:adminRoleId,permissions:String(1n<<3n),managed:false}]},await eventFor(adminOverride.body.id));
		expect((await run({discord_api:adminApi},adminOverride.body.id)).reason).toBe("published");
	});

	it("validates configured task status tags against the forum and applies only the configured tag", async () => {
		const validTag = "1578496955555555557", created = await createTask(true, `Validated tag ${crypto.randomUUID()}`);
		const statusLabels={available:"Available",blocked:"Blocked",reserved:"In Progress",in_review:"Review",approved:"Approved",integrated:"Integrated"};
		const tagRows=Object.values(statusLabels).map((name,index)=>({id:String(1578496955555555600+index),name,moderated:false}));
		let createBody: any;
		const api = baseDiscordApi({ channel: { available_tags: tagRows.map((tag)=>tag.name==="Available"?{...tag,id:validTag}:tag) }, onCreate: async (request, row) => {
			createBody = await request.json<any>(); const threadId = nextId();
			return response({ ...forumThread(row.entityId, row.sourceActivityId, threadId, { name: createBody.name }), applied_tags:createBody.applied_tags??[], message: { id: threadId, channel_id: threadId, author: { id: botId }, content:createBody.message.content, embeds: createBody.message.embeds, components:createBody.message.components } });
		} }, await eventFor(created.body.id));
		expect((await run({ discord_api: api, DISCORD_TASKS_TAGS: JSON.stringify(statusLabels) }, created.body.id)).reason).toBe("published");
		expect(createBody.applied_tags).toEqual([validTag]);

		const invalid = await createTask(true, `Rejected status tag ${crypto.randomUUID()}`); let writes = 0;
		const invalidApi = baseDiscordApi({ channel: { available_tags: [{ id: validTag, name: "Available", moderated: false }] }, onCreate: async () => { writes++; return response({}); } }, await eventFor(invalid.body.id));
		expect((await run({ discord_api: invalidApi, DISCORD_TASKS_TAGS: JSON.stringify({ available: "Missing tag" }) }, invalid.body.id)).reason).toBe("configuration");
		expect(writes).toBe(0);

		const moderated=await createTask(true,`Rejected moderated state tag ${crypto.randomUUID()}`);let moderatedWrites=0;
		const moderatedRows=Object.values(statusLabels).map((name,index)=>({id:String(1578496955555555700+index),name,moderated:name==="Approved"}));
		const moderatedApi=baseDiscordApi({channel:{available_tags:moderatedRows},onCreate:async()=>{moderatedWrites++;return response({});}},await eventFor(moderated.body.id));
		expect((await run({discord_api:moderatedApi,DISCORD_TASKS_TAGS:JSON.stringify(statusLabels)},moderated.body.id)).reason).toBe("configuration");expect(moderatedWrites).toBe(0);

		const privateForum=await createTask(true,`Private validation forum ${crypto.randomUUID()}`);let privateCreates=0;
		const privateApi=baseDiscordApi({everyonePermissionBits:"0",channel:{available_tags:tagRows},onCreate:async(request,row)=>{privateCreates++;const body=await request.json<any>(),threadId=nextId();return response({...forumThread(row.entityId,row.sourceActivityId,threadId,{name:body.name}),applied_tags:body.applied_tags??[],message:{id:threadId,channel_id:threadId,author:{id:botId},content:body.message.content,embeds:body.message.embeds,components:body.message.components}});}},await eventFor(privateForum.body.id));
		expect((await run({discord_api:privateApi,DISCORD_TASKS_TAGS:JSON.stringify(statusLabels)},privateForum.body.id)).reason).toBe("published");expect(privateCreates).toBe(1);
	});

	it("keeps initial task backfill disabled by default and queues bounded snapshots through the shared outbox", async () => {
		await db.prepare("DELETE FROM discord_initial_backfill WHERE key='tasks'").run();
		const created = await createTask(false, `Initial backfill task ${crypto.randomUUID()}`);
		expect(await enqueueInitialTaskBackfill(db,false)).toMatchObject({ queued:0, complete:false, d1Queries:0 });
		expect(await db.prepare("SELECT id FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).first<any>()).toBeNull();
		let result = { queued:0, complete:false };
		for (let page=0;page<1000&&!result.complete;page++) result = await enqueueInitialTaskBackfill(db,true,50);
		expect(result.complete).toBe(true);expect(result.d1Queries).toBe(4);
		const rows = await db.prepare("SELECT id,entity_type AS entityType,destination_key AS destinationKey,status FROM discord_event_outbox WHERE entity_id=?").bind(created.body.id).all<any>();
		expect(rows.results).toHaveLength(1);
		expect(rows.results[0]).toMatchObject({ entityType:"task",destinationKey:"tasks",status:"pending" });
		expect(await enqueueInitialTaskBackfill(db,true)).toMatchObject({ queued:0, complete:true, d1Queries:2 });
	});

	it("reconciles public architecture questions into the shared outbox in bounded, idempotent batches and excludes private questions", async () => {
		const now=Math.floor(Date.now()/1000),suffix=crypto.randomUUID(),publicA=`question-backfill-a-${suffix}`,publicB=`question-backfill-b-${suffix}`,privateId=`question-backfill-c-${suffix}`;
		const historyA=`${crypto.randomUUID()}`,historyB=`${crypto.randomUUID()}`,historyPrivate=`${crypto.randomUUID()}`;
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,'open',?,?)").bind(publicA,"Question A","Question A context",now,now),
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'discussion','public',1,'open',?,?)").bind(publicB,"Question B","Question B context",now,now),
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,question_state,created_at,updated_at) VALUES(?,?,'C',?,'draft','private',1,'open',?,?)").bind(privateId,"Private question","Must never be queued",now,now),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'identity_imported','{}',?,'public')").bind(historyA,publicA,now),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'identity_imported','{}',?,'public')").bind(historyB,publicB,now),
			db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,'identity_imported','{}',?,'public')").bind(historyPrivate,privateId,now),
		]);
		expect(await enqueuePublicArchitectureQuestionEvents(db,false,1)).toMatchObject({queued:0,d1Queries:0});
		expect(await enqueuePublicArchitectureQuestionEvents(db,true,1)).toMatchObject({queued:1,d1Queries:2});
		expect(await enqueuePublicArchitectureQuestionEvents(db,true,1)).toMatchObject({queued:1,d1Queries:2});
		expect(await enqueuePublicArchitectureQuestionEvents(db,true,1)).toMatchObject({queued:0,d1Queries:1});
		const rows=await db.prepare("SELECT entity_id AS entityId,source_history_id AS historyId,status FROM discord_event_outbox WHERE source_history_id IN (?,?,?) ORDER BY entity_id").bind(historyA,historyB,historyPrivate).all<any>();
		expect(rows.results).toEqual([{entityId:publicA,historyId:historyA,status:"pending"},{entityId:publicB,historyId:historyB,status:"pending"}]);
		await db.batch([db.prepare("DELETE FROM discord_event_outbox WHERE source_history_id IN (?,?,?)").bind(historyA,historyB,historyPrivate),db.prepare("DELETE FROM architecture_history WHERE id IN (?,?,?)").bind(historyA,historyB,historyPrivate),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?,?)").bind(publicA,publicB,privateId)]);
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
		expect(body.destinationConfigured).toEqual({ tasks: true, discussions: false, issues: false, pull_requests: false, releases: false });
		expect(body.inspectable.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(body.wouldProcess.some((row: any) => row.entityId === created.body.id)).toBe(true); expect(discordRequests).toBe(0);
	});

	it("restricts architecture tag reconciliation to authenticated administrators before any Discord read", async () => {
		const login = `tag-reconciliation-maintainer-${crypto.randomUUID()}`, member = await credential(login, "collaborator", `tag-reconciliation-${crypto.randomUUID()}`);
		orgMemberships.set(login, "member"); organizationTeams.set(login, new Set(["Maintainers"]));
		await db.prepare("UPDATE collaborators SET github_login=? WHERE id=?").bind(login, member.collaboratorId).run();
		const session = await createWebSession(member.collaboratorId);
		let discordRequests = 0;
		const options = {
			...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: "1578496955555555555", DISCORD_DECISIONS_FORUM_CHANNEL_ID: "1578604680479641600",
			discord_api: { async fetch() { discordRequests++; return response({}); } },
		};
		for(const path of ["/api/admin/discord/architecture-tags/reconcile", "/api/admin/discord/architecture/approvals/reconcile"]) {
			const result=await webRequest(path,"POST",session,{action:"dry_run",dIds:["D01"]},options);
			expect(result.status).toBe(403);
		}
		expect(discordRequests).toBe(0);
	});

	it("processes tasks, decisions, issues and releases through the shared, budgeted dispatcher", async () => {
		await db.prepare("UPDATE discord_event_outbox SET status='disabled',last_error_code=NULL WHERE status IN ('pending','uncertain','blocked')").run();
		const task = await createTask(true, `M34 shared scheduler ${crypto.randomUUID()}`);
		const adminCollaboratorId = String((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id), authorSession = await createWebSession(adminCollaboratorId);
		const decisionResponse = await webRequest("/api/architecture/decisions", "POST", authorSession, { title: "M3.4 shared scheduler fixture", problem: "Confirm four entity types use the existing event scheduler.", visibility: "public", alternatives: [{ title: "One shared outbox" }] }, { ...runtimeEnv, DISCORD_EVENT_DELIVERY_ENABLED: "true" });
		const decision = await json<any>(decisionResponse); expect(decisionResponse.status).toBe(201);await db.batch([db.prepare("INSERT INTO architecture_question_discord_classification(decision_id,primary_theme) VALUES(? ,'quality_testing')").bind(decision.id),db.prepare("UPDATE architecture_decisions SET question_state='open' WHERE id=?").bind(decision.id)]);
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
			if (forumChannelMatch && forumIds.has(forumChannelMatch[1])) return response({ id: forumChannelMatch[1], guild_id: guildId, type: 15, flags: 0, available_tags: forumChannelMatch[1]===discussionsForum?decisionForumTagFixtures:[], permission_overwrites: [] });
			if ([...forumIds].some((id) => path === `/api/v10/channels/${id}/permissions/member/${botId}`) || path === `/api/v10/channels/${releaseChannel}/permissions/member/${botId}`) return response({ permissions });
			if ([...forumIds].some((id) => path === `/api/v10/channels/${id}/permissions/role/${guildId}`)) return response({ permissions: String(1n << 38n) });
			const forumWrite = path.match(/^\/api\/v10\/channels\/(\d+)\/threads$/);
			if (forumWrite && forumIds.has(forumWrite[1]) && request.method === "POST") {
				forumCreates++; const body = await request.json<any>(), threadId = nextId(), parentId = forumWrite[1]; posted.push(body);
				if (parentId === issuesForum) { issueThreadId = threadId; issueStarter = { id: threadId, channel_id: threadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components }; }
				return response({ id: threadId, parent_id: parentId, guild_id: guildId, type: 11, owner_id: botId, name: body.name, applied_tags:body.applied_tags??[], thread_metadata: { archived: false, locked: false }, message: { id: threadId, channel_id: threadId, author: { id: botId }, content:body.message.content, embeds: body.message.embeds, components:body.message.components } });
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
		const envOverride = { ...runtimeEnv, architecture_publication_approvals: await reviewedTestApprovals([decision.id]), DISCORD_EVENT_DELIVERY_ENABLED: "true", ARCHITECTURE_DELIBERATION_ENABLED:"true", DISCORD_BOT_TOKEN: "synthetic-bot-secret", DISCORD_APPLICATION_ID: botId, DISCORD_TASKS_FORUM_CHANNEL_ID: forumId, DISCORD_DECISIONS_FORUM_CHANNEL_ID: discussionsForum, DISCORD_ISSUES_FORUM_CHANNEL_ID: issuesForum, DISCORD_RELEASES_CHANNEL_ID: releaseChannel, GITHUB_API_TOKEN: "synthetic-read-token", github_api: githubApi, discord_api: api } as any;
		const outboxInspection = await webRequest("/api/admin/discord/outbox", "GET", authorSession, undefined, envOverride);
		const outboxInspectionBody = await outboxInspection.json<any>();
		expect(outboxInspection.status).toBe(200);
		expect(outboxInspectionBody.destinationConfigured).toEqual({ tasks: true, discussions: true, issues: true, pull_requests: false, releases: true });
		expect(outboxInspectionBody.wouldProcess.some((event: any) => event.destinationKey === "issues" && event.entityId === issueId)).toBe(true);
		expect(outboxInspectionBody.wouldProcess.some((event: any) => event.destinationKey === "releases" && event.entityId === releaseId)).toBe(true);
		const deliveries: any[] = []; let totalRestCalls=0, delivery: any;
		for (let pass=0;pass<5;pass++) {
			delivery = await processDiscordEventBatch(db, envOverride, { maxEvents: 8, restCallBudget: 48, d1QueryBudget: 300, wallBudgetMs: 55_000 });
			totalRestCalls += delivery.restCalls; deliveries.push(...delivery.results.filter((result:any) => result.reason !== "empty"));
			if (delivery.results.every((result:any) => result.reason === "empty")) break;
		}
		expect(deliveries, JSON.stringify(deliveries)).toHaveLength(5);
		expect(totalRestCalls).toBeGreaterThan(11);
		expect(deliveries.filter((result) => result.reason === "published")).toHaveLength(3);
		expect(deliveries.filter((result) => result.reason === "closed_github_entity_without_existing_topic")).toHaveLength(2);
		expect(forumCreates).toBe(2); expect(releaseCreates).toBe(0); expect(releaseReconcileReads).toBe(2); expect(issueNotificationReads).toBe(0);
		expect(posted.some((payload) => JSON.stringify(payload).includes("@everyone"))).toBe(false);
		const buttonLabels = posted.flatMap((payload) => (payload.message?.components ?? payload.components ?? []).flatMap((row: any) => row.components ?? []).filter((button: any) => button.style === 5).map((button: any) => button.label));
		expect(buttonLabels.length).toBeGreaterThanOrEqual(2);
		expect(buttonLabels.every((label: string) => !label.includes("↗"))).toBe(true);
		expect(posted.every((payload) => payload.allowed_mentions?.parse?.length === 0 || payload.message?.allowed_mentions?.parse?.length === 0)).toBe(true);
		expect(await db.prepare("SELECT target_kind AS kind,thread_id AS threadId,starter_message_id AS starterId,message_id AS messageId FROM discord_entity_links WHERE entity_id=?").bind(issueId).first<any>()).toBeNull();
		expect(await db.prepare("SELECT target_kind AS kind,thread_id AS threadId,starter_message_id AS starterId,message_id AS messageId FROM discord_entity_links WHERE entity_id=?").bind(releaseId).first<any>()).toMatchObject({ kind: "channel_message", threadId: null, starterId: null, messageId: releaseMessageId });
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_entity_links WHERE entity_id IN (?,?,?,?)").bind(issueId, releaseId, task.body.id, decision.id).first<any>()).count)).toBe(3);
		expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_id IN (?,?,?,?) AND status='published'").bind(issueId, releaseId, task.body.id, decision.id).first<any>()).count)).toBe(3);
		expect((await db.prepare("SELECT id,status,notification_completed AS completed FROM discord_event_outbox WHERE id IN (?,?)").bind(issueEvent,closeEvent).all<any>()).results).toEqual(expect.arrayContaining([{id:issueEvent,status:"disabled",completed:1},{id:closeEvent,status:"disabled",completed:0}]));
		await db.batch([db.prepare("DELETE FROM discord_entity_links WHERE entity_id IN (?,?)").bind(issueId, releaseId), db.prepare("DELETE FROM discord_event_outbox WHERE entity_id IN (?,?)").bind(issueId, releaseId), db.prepare("DELETE FROM discord_github_events WHERE id IN (?,?,?)").bind(issueEvent, closeEvent, releaseEvent), db.prepare("DELETE FROM discord_github_entities WHERE entity_id IN (?,?)").bind(issueId, releaseId)]);
	});
});

// The optional local input permits cross-repository rehearsal without committing
// a second product catalog. CI exercises the same importer with a derived fixture.
it("rehearses catalog classification import and idempotent replay", async () => {
  const local = import.meta.glob("./fixtures/roadmap-rehearsal-local.json", { eager: true, import: "default" }) as Record<string, any>;
  const { catalogHash: _hash, ...fallback } = structuredClone(roadmapMigrationReference);
  fallback.catalogVersion = "1.2.0";
  for (const feature of fallback.features) {
    if (["skills.party-skills", "combat.tank-mode"].includes(feature.id)) {
      feature.milestoneId = "rc";
      feature.required = false;
    }
  }
  const catalog = Object.values(local)[0] ?? fallback;
  const admin = await createWebSession((await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id);
  const imported = await webRequest("/api/admin/roadmap/import", "POST", admin, catalog);
  expect(imported.status, await imported.clone().text()).toBe(200);
  const result = await imported.json<any>();
  expect(result).toMatchObject({ imported: true, featureCount: 278 });
  const replay = await webRequest("/api/admin/roadmap/import", "POST", admin, catalog);
  expect(await replay.json<any>()).toMatchObject({ imported: false, unchanged: true, catalogHash: result.catalogHash });
  const persisted = await db.prepare(`SELECT id,category_id AS categoryId,title,description,milestone_id AS milestoneId,
    is_required AS required,acceptance_criteria_json AS criteria,upstream_references_json AS refs
    FROM roadmap_features WHERE active=1 ORDER BY id`).all<any>();
  const normalized = persisted.results.map(({ criteria, refs, required, ...row }) => ({
    ...row, required: Boolean(required), acceptanceCriteria: JSON.parse(criteria), upstreamReferences: JSON.parse(refs)
  }));
  expect(normalized).toEqual([...catalog.features].sort((a: any, b: any) => a.id.localeCompare(b.id)));
  const rows = await db.prepare("SELECT id,milestone_id,is_required FROM roadmap_features WHERE id IN ('skills.party-skills','combat.tank-mode') ORDER BY id").all();
  expect(rows.results).toEqual([
    { id: "combat.tank-mode", milestone_id: "rc", is_required: 0 },
    { id: "skills.party-skills", milestone_id: "rc", is_required: 0 }
  ]);
});

it('appends release criteria without rewriting existing evidence', async () => {
  const adminId = (await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>()).id;
  const session = await createWebSession(adminId);
  const catalog = structuredClone(roadmapCatalogFixture);
  const existing = await db.prepare("SELECT description,acceptance_criteria_json AS criteria FROM roadmap_features WHERE id='testing.roadmap-import'").first<any>();
  const fixture = catalog.features.find((feature: any) => feature.id === 'testing.roadmap-import')!;
  fixture.description = existing.description;
  fixture.acceptanceCriteria = JSON.parse(existing.criteria);
  catalog.catalogVersion = '9.9.9';
  catalog.releaseAcceptanceCriteria.prototype.push('Synthetic additional acceptance criterion.');
  const imported = await webRequest('/api/admin/roadmap/import', 'POST', session, catalog);
  expect(imported.status, await imported.clone().text()).toBe(200);
  const row = await db.prepare("SELECT description,state FROM release_acceptance_criteria WHERE id='prototype.acceptance.007'").first();
  expect(row).toMatchObject({ description: 'Synthetic additional acceptance criterion.', state: 'planned' });
  catalog.catalogVersion = '9.9.10';
  catalog.releaseAcceptanceCriteria.prototype[0] = 'Changed historical criterion';
  const rejected = await webRequest('/api/admin/roadmap/import', 'POST', session, catalog);
  expect(rejected.status).toBe(400);
});

it("rejects candidate C4 migrations on revision drift without partial writes", async () => {
  const before = await db.prepare("SELECT revision FROM architecture_elements WHERE id='rustkore'").first<{revision:number}>();
  for (const [source, guard] of [[candidateC4Migration, "rk_r12_c4_guard"], [desktopC4Migration, "rk_desktop_guard"]] as const) {
    const statements = migrationQueries(source).slice(0, 2);
    await expect(db.batch(statements.map(sql => db.prepare(sql)))).rejects.toThrow();
    expect(await db.prepare("SELECT name FROM sqlite_master WHERE name=?").bind(guard).first()).toBeNull();
  }
  expect(await db.prepare("SELECT revision FROM architecture_elements WHERE id='rustkore'").first()).toEqual(before);
});

describe("consolidated architecture editorial review", () => {
	const hooks = { requireWrite: async () => undefined, authorize: async () => true };

	it('reports the effective publication state from the latest outbox event', async () => {
		const operator = await db.prepare('SELECT id,github_login AS githubLogin FROM collaborators WHERE github_user_id=99999').first<any>();
		const batchId = crypto.randomUUID(),
			decisionId = `editorial-publication-state-${crypto.randomUUID()}`,
			historyId = crypto.randomUUID(),
			eventId = crypto.randomUUID(),
			timestamp = Math.floor(Date.now() / 1000);
		const title = 'Publication state fixture',
			problem = 'Does the published state follow the outbox?',
			source = { id: decisionId, title, problem, decisionClass: 'C', conclusion: null, alternatives: [] };
		const proposal = normalizeEditorialProposal({
			officialRecord: {
				ptBR: { title: 'Estado de publicação', problem: 'O estado publicado acompanha o outbox?' },
				en: { title, problem },
			},
			discordCopy: { title, question: problem, discussion: '', conclusion: '', alternatives: [] },
			evidence: [],
			horizon: 'Not assigned',
			formalUnits: 'Not recorded',
			rationale: '',
		});
		const sourceSha = await sha256Json(source),
			proposalSha = await sha256Json(proposal),
			reference = 'Synthetic outbox publication state test';
		await db.batch([
			db
				.prepare(
					"INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,created_at,updated_at,question_state,discord_topic_url) VALUES(?,?,'C',?,'discussion','public',1,?,?,'open',?)",
				)
				.bind(decisionId, title, problem, timestamp, timestamp, 'https://discord.com/channels/1578496950393639105/900000000000000001'),
			db
				.prepare(
					"INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,1,?,'editorial_apply','','{}',?,'public')",
				)
				.bind(historyId, decisionId, operator.id, timestamp),
			db
				.prepare(
					"INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'synthetic preparation',?,?,?)",
				)
				.bind(batchId, `synthetic-${batchId}`, 'a'.repeat(64), operator.id, timestamp, reference),
			db
				.prepare(
					"INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,applied_at,publication_state,updated_at) VALUES(?,?,1,?, ?,?,'synthetic preparation',?,'applied',?,'pending',?)",
				)
				.bind(batchId, decisionId, sourceSha, JSON.stringify(proposal), proposalSha, timestamp, timestamp, timestamp),
			db
				.prepare(
					"INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,created_at,updated_at,published_at,notification_required,snapshot_completed,notification_completed) VALUES(?,?,'decision',?,?,'discussions',1,'published',0,?,?,?, ?,0,1,1)",
				)
				.bind(eventId, historyId, decisionId, decisionId, timestamp, timestamp, timestamp, timestamp),
		]);
		try {
			const read = async () =>
				architectureEditorialReviewApi(
					new Request('https://rustkore.dev/api/architecture/editorial-review'),
					db,
					{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-publication-state' },
					hooks as any,
				);
			let response = await read();
			let item = (await response!.json<any>()).items.find((entry: any) => entry.batchId === batchId && entry.decisionId === decisionId);
			expect(item).toMatchObject({ publicationState: 'published', latestOutboxState: 'published' });
			await db
				.prepare("UPDATE discord_event_outbox SET status='blocked',last_error_code='upstream_rejected' WHERE id=?")
				.bind(eventId)
				.run();
			response = await read();
			item = (await response!.json<any>()).items.find((entry: any) => entry.batchId === batchId && entry.decisionId === decisionId);
			expect(item).toMatchObject({ publicationState: 'failed', latestOutboxState: 'blocked' });
			await db.prepare("UPDATE discord_event_outbox SET status='disabled' WHERE id=?").bind(eventId).run();
			response = await read();
			const disabledView = await response!.json<any>();
			item = disabledView.items.find((entry: any) => entry.batchId === batchId && entry.decisionId === decisionId);
			expect(item).toMatchObject({ publicationState: 'failed', latestOutboxState: 'disabled' });
			expect(disabledView.counts).toMatchObject({ publicationFailed: 1, published: 0 });
		} finally {
			await db.batch([
				db.prepare('DELETE FROM discord_event_outbox WHERE id=?').bind(eventId),
				db.prepare('DELETE FROM architecture_history WHERE id=?').bind(historyId),
				db.prepare('DELETE FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId),
				db.prepare('DELETE FROM architecture_editorial_review_batches WHERE id=?').bind(batchId),
				db.prepare('DELETE FROM architecture_decisions WHERE id=?').bind(decisionId),
			]);
		}
	});

	it("validates source-exact bilingual text only when semantic equivalence was explicitly attested", () => {
		const proposal = normalizeEditorialProposal({ officialRecord: { ptBR: { title: "Questão", problem: "Qual opção?" }, en: { title: "Question", problem: "Which option?" } }, discordCopy: { title: "Question", question: "Which option?", discussion: "", conclusion: "", alternatives: [{ sourceIndex: 0, title: "YAML" }] }, evidence: [], horizon: "Not assigned", formalUnits: "Not recorded", rationale: "" });
		const current = { revision: 3, bilingualSemanticEquivalenceAttested: true, ptBR: { title: "Questão", problem: "Qual opção?" }, en: { sourceRevision: 3, title: "Question", problem: "Which option?" }, alternatives: [{ id: "yaml-format", title: "YAML" }] };
		expect(validateSourceExactEditorialProposal({ proposal, current }).result).toBe("validated");
		const d01Like = normalizeEditorialProposal({ ...proposal, officialRecord: { ptBR: { title: "Recorte Prototype/MVP", problem: "Como delimitar o Prototype e o MVP?" }, en: { title: "Prototype, Alpha and MVP scope", problem: "Which phases and acceptance criteria define the Prototype, Alpha and MVP?" } }, discordCopy: { ...proposal.discordCopy, title: "Prototype, Alpha and MVP scope", question: "Which phases and acceptance criteria define the Prototype, Alpha and MVP?" } });
		const unverifiedBilingualSource = { ...current, bilingualSemanticEquivalenceAttested: false, ptBR: d01Like.officialRecord.ptBR, en: { sourceRevision: 3, ...d01Like.officialRecord.en } };
		expect(validateSourceExactEditorialProposal({ proposal: d01Like, current: unverifiedBilingualSource })).toMatchObject({ result: "requires_human", failedChecks: ["bilingualSemanticEquivalenceAttested"] });
		const withExtraMeaning = structuredClone(proposal);
		withExtraMeaning.officialRecord.en.problem += " Include acceptance evidence.";
		expect(validateSourceExactEditorialProposal({ proposal: withExtraMeaning, current })).toMatchObject({ result: "requires_human", failedChecks: ["englishQuestionMatches"] });
		const withConclusion = structuredClone(proposal);
		withConclusion.discordCopy.conclusion = "YAML is approved.";
		expect(validateSourceExactEditorialProposal({ proposal: withConclusion, current })).toMatchObject({ result: "requires_human", failedChecks: ["discordConclusionMatchesOfficialEnglish"] });
		expect(validateSourceExactEditorialProposal({ proposal, current: { ...current, en: { ...current.en, sourceRevision: 2 } } })).toMatchObject({ result: "requires_human", failedChecks: ["currentEnglishTranslation"] });
	});

	it("audits automated source validation separately and keeps unattested bilingual proposals pending", async () => {
		const operator=await db.prepare("SELECT id,github_login AS githubLogin FROM collaborators WHERE github_user_id=99999").first<any>();
		const batchId=crypto.randomUUID(),decisionId=`editorial-auto-${crypto.randomUUID()}`,operationId=crypto.randomUUID(),timestamp=Math.floor(Date.now()/1000);
		const title="Synthetic canonical question",problem="Which documented option should be used?",reference="Authorized deterministic editorial policy fixture";
		const proposal=normalizeEditorialProposal({officialRecord:{ptBR:{title,problem},en:{title,problem}},discordCopy:{title,question:problem,discussion:"",conclusion:"",alternatives:[{sourceIndex:0,title:"YAML"}]},evidence:[],horizon:"Not assigned",formalUnits:"Not recorded",rationale:""});
		const sourceSha=await sha256Json({id:decisionId,title,problem,decisionClass:"C",conclusion:null,alternatives:[{id:"alternative-yaml",title:"YAML"}]}),proposalSha=await sha256Json(proposal);
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,created_at,updated_at,question_state,revision) VALUES(?,?,'C',?,'discussion','public',?,?,'open',1)").bind(decisionId,title,problem,timestamp,timestamp),
			db.prepare("INSERT INTO architecture_alternatives(id,decision_id,title,position) VALUES(?,?,?,0)").bind("alternative-yaml",decisionId,"YAML"),
			db.prepare("INSERT INTO architecture_decision_translations(decision_id,locale,source_revision,title,problem,updated_by,updated_at) VALUES(?,'en',1,?,?,?,?)").bind(decisionId,title,problem,operator.id,timestamp),
			db.prepare("INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'synthetic automated preparation',?,?,?)").bind(batchId,`synthetic-${batchId}`,"a".repeat(64),operator.id,timestamp,reference),
			db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'synthetic automated preparation',?,'pending',?)").bind(batchId,decisionId,sourceSha,JSON.stringify(proposal),proposalSha,timestamp,timestamp),
		]);
		const request=()=>architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review/automated-validate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationId,authorizationReference:reference,items:[{batchId,decisionId,proposalSha256:proposalSha}]})}),db,{collaboratorId:operator.id,githubLogin:operator.githubLogin,sessionHash:"synthetic-session"},hooks as any);
		try {
			const denied=await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review/automated-validate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationId,authorizationReference:reference,items:[{batchId,decisionId,proposalSha256:proposalSha}]})}),db,{collaboratorId:operator.id,githubLogin:operator.githubLogin,sessionHash:"synthetic-session"},{...hooks,authorize:async()=>{throw new Error("Forbidden");}} as any);
			expect(denied?.status).toBe(403);
			expect(await db.prepare("SELECT id FROM architecture_editorial_automated_review_operations WHERE id=?").bind(operationId).first<any>()).toBeNull();
			const concurrent=await Promise.all([request(),request()]);
			expect(concurrent.map(result=>result?.status)).toEqual([200,200]);
			const originalBody=await concurrent[0]!.json<any>();
			expect(originalBody).toMatchObject({operationId,validatorId:"rustkore-editorial-source-match",policyVersion:expect.any(String),operatorId:operator.id,authorizationReference:reference,officialRecordsChanged:false,discordPublished:false});
			expect(originalBody.results).toEqual([expect.objectContaining({result:"requires_human",evidence:expect.objectContaining({checks:expect.any(Object),failedChecks:expect.any(Array)})})]);
			// Treat the successful first response as lost: retrying the same operation ID must
			// reconstruct the public response contract from the persisted JSON evidence.
			const recovered=await request(),recoveredBody=await recovered!.json<any>();
			expect(recoveredBody).toMatchObject({operationId,validatorId:originalBody.validatorId,policyVersion:originalBody.policyVersion,operatorId:operator.id,authorizationReference:reference,idempotent:true,officialRecordsChanged:false,discordPublished:false});
			expect(recoveredBody.results).toEqual(originalBody.results);
			expect(recoveredBody.results[0]).not.toHaveProperty("evidenceJson");
			expect(recoveredBody.results[0].evidence).toMatchObject({checks:expect.any(Object),failedChecks:expect.any(Array)});
			expect(recoveredBody.results[0].evidence.failedChecks).toContain("bilingualSemanticEquivalenceAttested");
			expect(await db.prepare("SELECT actor_id AS actorId,validator_id AS validatorId FROM architecture_editorial_automated_review_operations WHERE id=?").bind(operationId).first<any>()).toEqual({actorId:operator.id,validatorId:"rustkore-editorial-source-match"});
			expect(await db.prepare("SELECT review_state AS reviewState,reviewed_by AS reviewedBy FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({reviewState:"pending",reviewedBy:null});
			const reused=await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review/automated-validate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationId,authorizationReference:"Different authorization",items:[{batchId,decisionId,proposalSha256:proposalSha}]})}),db,{collaboratorId:operator.id,githubLogin:operator.githubLogin,sessionHash:"synthetic-session"},hooks as any);
			expect(reused?.status).toBe(409);
			const queue=await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review"),db,{collaboratorId:operator.id,githubLogin:operator.githubLogin,sessionHash:"synthetic-session"},hooks as any);
			expect((await queue!.json<any>()).items.find((item:any)=>item.batchId===batchId&&item.decisionId===decisionId)).toMatchObject({reviewState:"pending",automatedReview:{result:"requires_human",validatorId:"rustkore-editorial-source-match"}});
		} finally {
			await db.batch([db.prepare("DELETE FROM architecture_editorial_automated_review_items WHERE operation_id=?").bind(operationId),db.prepare("DELETE FROM architecture_editorial_automated_review_operations WHERE id=?").bind(operationId),db.prepare("DELETE FROM architecture_editorial_review_proposals WHERE batch_id=?").bind(batchId),db.prepare("DELETE FROM architecture_editorial_review_batches WHERE id=?").bind(batchId),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(decisionId)]);
		}
	});

	it('records grounded semantic assessment separately and authorizes only exact, current editorial content', async () => {
		const operator = await db.prepare('SELECT id,github_login AS githubLogin FROM collaborators WHERE github_user_id=99999').first<any>();
		const timestamp = Math.floor(Date.now() / 1000),
			batchId = crypto.randomUUID(),
			decisionId = `editorial-semantic-${crypto.randomUUID()}`,
			semanticOperationId = crypto.randomUUID(),
			staleSemanticOperationId = crypto.randomUUID(),
			approvalOperationId = crypto.randomUUID(),
			staleApprovalOperationId = crypto.randomUUID(),
			staleTranslationApprovalOperationId = crypto.randomUUID(),
			expiredSessionApprovalOperationId = crypto.randomUUID(),
			missingAssessmentApprovalOperationId = crypto.randomUUID(),
			applyOperationId = crypto.randomUUID(),
			humanReviewOperationId = crypto.randomUUID();
		const title = 'Synthetic documented direction',
			problem = 'Which implementation details remain to be selected?',
			authorizationReference = 'User authorization: grounded semantic assessment and delegated editorial approval test';
		const proposal = normalizeEditorialProposal({
			officialRecord: {
				ptBR: { title: 'Direção documentada', problem: 'Quais detalhes de implementação continuam pendentes?' },
				en: { title: 'Documented direction', problem: 'Which implementation details remain open?' },
			},
			discordCopy: {
				title: 'Documented direction',
				question: 'Which implementation details remain open?',
				discussion: 'The format decision is recorded; parser and schema remain open.',
				conclusion: '',
				alternatives: [],
			},
			evidence: ['https://example.org/specification'],
			horizon: 'MVP',
			formalUnits: 'A format unit is approved; implementation details remain open.',
			rationale: 'A reviewed translation is not stored, but the proposal is assessed against the cited source.',
		});
		const source = { id: decisionId, title, problem, decisionClass: 'C', conclusion: null, alternatives: [] },
			sourceSha = await sha256Json(source),
			proposalSha = await sha256Json(proposal),
			evidenceSha = await sha256Json('Synthetic source evidence at revision 8'),
			translation = { sourceRevision: 1, title: proposal.officialRecord.en.title, problem: proposal.officialRecord.en.problem, conclusion: null },
			sourceBundleSha = await sha256Json({ source, translation });
		await db.batch([
			db
				.prepare(
					"INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,created_at,updated_at,question_state,revision) VALUES(?,?,'C',?,'discussion','public',?,?,'open',1)",
				)
				.bind(decisionId, title, problem, timestamp, timestamp),
			db
				.prepare(
					"INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'synthetic package',?,?,?)",
				)
				.bind(batchId, `synthetic-${batchId}`, 'a'.repeat(64), operator.id, timestamp, authorizationReference),
			db
				.prepare(
					"INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'synthetic package',?,'pending',?)",
				)
				.bind(batchId, decisionId, sourceSha, JSON.stringify(proposal), proposalSha, timestamp, timestamp),
			db
				.prepare("INSERT INTO architecture_decision_translations(decision_id,locale,source_revision,title,problem,conclusion,updated_by,updated_at) VALUES(?,'en',1,?,?,NULL,?,?)")
				.bind(decisionId, proposal.officialRecord.en.title, proposal.officialRecord.en.problem, operator.id, timestamp),
			db.prepare("INSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES('synthetic-session','synthetic-csrf',?,unixepoch()+3600,unixepoch())").bind(operator.id),
		]);
		const assessment = {
			bilingualEquivalence: 'equivalent',
			sourceFidelity: 'faithful',
			discordConsistency: 'consistent',
			humanReasons: [],
			sources: [
				{ reference: 'https://example.org/specification', revision: 'source-rev-8', sha256: evidenceSha, role: 'official specification' },
			],
			findings: [
				{
					claim: 'The approved format is distinct from unresolved implementation details.',
					evidence: 'PT-BR and EN state the same distinction; Discord copy preserves the unresolved scope.',
					references: ['https://example.org/specification'],
				},
			],
		};
		const assessRequest = (requestOperationId = semanticOperationId, evaluatedBundleSha = sourceBundleSha) =>
			architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/semantic-assess', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: requestOperationId,
						authorizationReference,
						evaluatorId: 'Codex task agent',
						toolName: 'Codex',
						modelName: 'GPT-6',
						policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
						items: [{ batchId, decisionId, proposalSha256: proposalSha, sourceBundleSha256: evaluatedBundleSha, assessment }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
		const queueBeforeAssessment = await architectureEditorialReviewApi(
			new Request('https://rustkore.dev/api/architecture/editorial-review'),
			db,
			{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
			hooks as any,
		);
		expect((await queueBeforeAssessment!.json<any>()).items.find((item: any) => item.batchId === batchId && item.decisionId === decisionId)).toMatchObject({ currentSourceBundleSha256: sourceBundleSha });
		const denied = await architectureEditorialReviewApi(
			new Request('https://rustkore.dev/api/architecture/editorial-review/semantic-assess', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					operationId: semanticOperationId,
					authorizationReference,
					evaluatorId: 'Codex task agent',
					toolName: 'Codex',
					modelName: 'GPT-6',
					policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
					items: [{ batchId, decisionId, proposalSha256: proposalSha, sourceBundleSha256: sourceBundleSha, assessment }],
				}),
			}),
			db,
			{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
			{
				...hooks,
				authorize: async (_identity: any, capability: string) => {
					if (capability === 'review') throw new Error('Forbidden');
					return true;
				},
			} as any,
		);
		expect(denied?.status).toBe(403);
		try {
			await db.prepare("UPDATE architecture_decision_translations SET problem='Changed before stale evaluation submission.' WHERE decision_id=? AND locale='en'").bind(decisionId).run();
			const staleAssessmentResponse = await assessRequest(staleSemanticOperationId, sourceBundleSha);
			const staleAssessmentBody = await staleAssessmentResponse!.json<any>();
			expect(staleAssessmentBody.results).toEqual([
				expect.objectContaining({
					result: 'conflict',
					sourceBundleSha256: sourceBundleSha,
					findings: expect.objectContaining({ sourceSnapshotMatch: false, currentSourceBundleSha256: expect.any(String) }),
				}),
			]);
			await db.batch([
				db.prepare('DELETE FROM architecture_editorial_semantic_assessment_items WHERE operation_id=?').bind(staleSemanticOperationId),
				db.prepare('DELETE FROM architecture_editorial_semantic_assessment_operations WHERE id=?').bind(staleSemanticOperationId),
			]);
			await db.prepare("UPDATE architecture_decision_translations SET problem=?,updated_at=? WHERE decision_id=? AND locale='en'").bind(proposal.officialRecord.en.problem, timestamp, decisionId).run();
			const concurrentAssessments = await Promise.all([assessRequest(), assessRequest()]);
			expect(concurrentAssessments.map((result) => result?.status)).toEqual([200, 200]);
			const concurrentBodies = await Promise.all(concurrentAssessments.map((result) => result!.json<any>()));
			const assessedBody = concurrentBodies.find((body) => !body.idempotent) ?? concurrentBodies[0];
			expect(assessedBody).toMatchObject({
				operatorId: operator.id,
				evaluatorId: 'Codex task agent',
				evaluatorIdentitySource: 'operator_asserted',
				toolName: 'Codex',
				modelName: 'GPT-6',
				policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
				officialRecordsChanged: false,
				discordPublished: false,
			});
			expect(assessedBody.results).toEqual([
				expect.objectContaining({
					result: 'ready_for_editorial_approval',
					proposalSha256: proposalSha,
					sourceRevision: 1,
					sourceSha256: expect.any(String),
					sourceBundleSha256: expect.any(String),
				}),
			]);
			const assessmentReplay = await assessRequest();
			const assessmentReplayBody = await assessmentReplay!.json<any>();
			expect(assessmentReplayBody.idempotent).toBe(true);
			expect(assessmentReplayBody.results).toEqual(assessedBody.results);
			const persisted = await db
				.prepare(
					'SELECT evaluator_identity_source AS source,actor_id AS actorId FROM architecture_editorial_semantic_assessment_operations WHERE id=?',
				)
				.bind(semanticOperationId)
				.first<any>();
			expect(persisted).toEqual({ source: 'operator_asserted', actorId: operator.id });
			const missingAssessment = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: missingAssessmentApprovalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId: crypto.randomUUID(), decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect(missingAssessment?.status).toBe(409);
			expect(await db.prepare('SELECT id FROM architecture_editorial_delegated_approval_operations WHERE id=?').bind(missingAssessmentApprovalOperationId).first<any>()).toBeNull();
			const unauthorized = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: approvalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				{
					...hooks,
					authorize: async (_identity: any, capability: string) => {
						if (capability === 'maintain') throw new Error('Forbidden');
						return true;
					},
				} as any,
			);
			expect(unauthorized?.status).toBe(403);
			await db.prepare("UPDATE architecture_decisions SET problem=?,revision=2,updated_at=? WHERE id=?").bind('Changed after semantic assessment.', timestamp + 1, decisionId).run();
			const staleApproval = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: staleApprovalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect((await staleApproval!.json<any>()).results).toEqual([expect.objectContaining({ result: 'conflict' })]);
			expect(await db.prepare('SELECT review_state AS state FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'pending' });
			await db.prepare('UPDATE architecture_decisions SET problem=?,revision=1,updated_at=? WHERE id=?').bind(problem, timestamp, decisionId).run();
			await db.prepare("UPDATE architecture_decision_translations SET problem='English translation changed after assessment.' WHERE decision_id=? AND locale='en'").bind(decisionId).run();
			const staleTranslationApproval = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: staleTranslationApprovalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect((await staleTranslationApproval!.json<any>()).results).toEqual([expect.objectContaining({ result: 'conflict' })]);
			expect(await db.prepare('SELECT review_state AS state FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'pending' });
			await db.prepare("UPDATE architecture_decision_translations SET problem=?,updated_at=? WHERE decision_id=? AND locale='en'").bind(proposal.officialRecord.en.problem, timestamp, decisionId).run();
			const expiredSessionApproval = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: expiredSessionApprovalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				{
					...hooks,
					requireWrite: async () => {
						await db.prepare("UPDATE web_sessions SET expires_at=0 WHERE session_hash='synthetic-session'").run();
					},
				} as any,
			);
			expect((await expiredSessionApproval!.json<any>()).results).toEqual([expect.objectContaining({ result: 'conflict' })]);
			expect(await db.prepare('SELECT review_state AS state FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'pending' });
			await db.prepare("UPDATE web_sessions SET expires_at=unixepoch()+3600 WHERE session_hash='synthetic-session'").run();
			const approveRequest = () =>
				architectureEditorialReviewApi(
					new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({
							operationId: approvalOperationId,
							semanticOperationId,
							authorizationReference,
							items: [{ batchId, decisionId, proposalSha256: proposalSha }],
						}),
					}),
					db,
					{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
					hooks as any,
				);
			const approvalResponses = await Promise.all([approveRequest(), approveRequest()]);
			const approvalBodies = await Promise.all(approvalResponses.map((result) => result!.json<any>()));
			const approvedBody = approvalBodies.find((body) => !body.idempotent) ?? approvalBodies[0];
			expect(approvalResponses.map((result) => result?.status), JSON.stringify(approvalBodies)).toEqual([200, 200]);
			expect(approvedBody.results).toEqual([expect.objectContaining({ result: 'approved', proposalSha256: proposalSha })]);
			expect(
				await db
					.prepare(
						'SELECT review_state AS state,review_method AS method,reviewed_by AS actor FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?',
					)
					.bind(batchId, decisionId)
					.first<any>(),
			).toEqual({ state: 'approved', method: 'authorized_automation', actor: operator.id });
			expect(
				await db
					.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?")
					.bind(decisionId)
					.first<any>(),
			).toMatchObject({ count: 0 });
			const replay = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: approvalOperationId,
						semanticOperationId,
						authorizationReference,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect((await replay!.json<any>()).idempotent).toBe(true);
			const reusedApprovalIdWithDifferentScope = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/authorized-automated-approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						operationId: approvalOperationId,
						semanticOperationId,
						authorizationReference: `${authorizationReference} changed item scope`,
						items: [{ batchId, decisionId, proposalSha256: proposalSha }],
					}),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect(reusedApprovalIdWithDifferentScope?.status).toBe(409);
			const queue = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review'),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect(
				(await queue!.json<any>()).items.find((item: any) => item.batchId === batchId && item.decisionId === decisionId),
			).toMatchObject({
				reviewMethod: 'authorized_automation',
				reviewState: 'approved',
				semanticAssessment: { result: 'ready_for_editorial_approval', evaluatorId: 'Codex task agent' },
			});
			await db.prepare("UPDATE architecture_decision_translations SET problem='Translation changed after delegated approval.' WHERE decision_id=? AND locale='en'").bind(decisionId).run();
			const staleApply = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/apply', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ operationId: applyOperationId, authorizationReference, items: [{ batchId, decisionId, proposalSha256: proposalSha }] }),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect((await staleApply!.json<any>()).results).toEqual([expect.objectContaining({ result: 'conflict' })]);
			expect(await db.prepare('SELECT review_state AS state FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'stale' });
			expect(await db.prepare("SELECT COUNT(*) AS count FROM architecture_history WHERE entity_type='decision' AND entity_id=?").bind(decisionId).first<any>()).toMatchObject({ count: 0 });
			const editedProposal = normalizeEditorialProposal({ ...proposal, rationale: 'Human-reviewed wording after the delegated assessment became stale.' });
			const editedProposalSha = await sha256Json(editedProposal);
			const edited = await architectureEditorialReviewApi(
				new Request(`https://rustkore.dev/api/architecture/editorial-review/${batchId}/${decisionId}`, {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ expectedRevision: 1, expectedSourceSha256: sourceSha, expectedProposalSha256: proposalSha, proposal: editedProposal, rationale: 'Prepared a new content hash for a fresh review.' }),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect(edited?.status).toBe(200);
			expect(await db.prepare('SELECT review_state AS state,review_method AS method,reviewed_by AS reviewedBy,review_operation_id AS operationId FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'pending', method: 'legacy_unknown', reviewedBy: null, operationId: null });
			const humanApproval = await architectureEditorialReviewApi(
				new Request('https://rustkore.dev/api/architecture/editorial-review/approve', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ operationId: humanReviewOperationId, authorizationReference, items: [{ batchId, decisionId, proposalSha256: editedProposalSha, rationale: 'Reviewed after the automated assessment became stale.' }] }),
				}),
				db,
				{ collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: 'synthetic-session' },
				hooks as any,
			);
			expect(humanApproval?.status).toBe(200);
			expect((await humanApproval!.json<any>()).results).toEqual([expect.objectContaining({ result: 'approved', proposalSha256: editedProposalSha })]);
			expect(await db.prepare('SELECT review_state AS state,review_method AS method,reviewed_by AS reviewedBy FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId).first<any>()).toEqual({ state: 'approved', method: 'human', reviewedBy: operator.id });
		} finally {
			await db.batch([
				db.prepare("DELETE FROM web_sessions WHERE session_hash='synthetic-session'").bind(),
				db.prepare('DELETE FROM architecture_editorial_review_operation_items WHERE operation_id=?').bind(applyOperationId),
				db.prepare('DELETE FROM architecture_editorial_review_operation_items WHERE operation_id=?').bind(humanReviewOperationId),
				db.prepare('DELETE FROM architecture_editorial_review_operations WHERE id IN (?,?)').bind(applyOperationId, humanReviewOperationId),
				db
					.prepare('DELETE FROM architecture_editorial_delegated_approval_items WHERE batch_id=? AND decision_id=?')
					.bind(batchId, decisionId),
				db.prepare('DELETE FROM architecture_editorial_delegated_approval_operations WHERE id IN (?,?,?,?,?)').bind(approvalOperationId, staleApprovalOperationId, staleTranslationApprovalOperationId, expiredSessionApprovalOperationId, missingAssessmentApprovalOperationId),
				db
					.prepare('DELETE FROM architecture_editorial_semantic_assessment_items WHERE batch_id=? AND decision_id=?')
					.bind(batchId, decisionId),
				db.prepare('DELETE FROM architecture_editorial_semantic_assessment_operations WHERE id IN (?,?)').bind(semanticOperationId, staleSemanticOperationId),
				db.prepare('DELETE FROM architecture_editorial_proposal_history WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId),
				db.prepare('DELETE FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?').bind(batchId, decisionId),
				db.prepare('DELETE FROM architecture_editorial_review_batches WHERE id=?').bind(batchId),
				db.prepare('DELETE FROM architecture_decisions WHERE id=?').bind(decisionId),
			]);
		}
	});

	it("normalizes reviewed alternatives into official source order", () => {
		const normalized = normalizeEditorialProposal({ officialRecord: { ptBR: { title: "Questão", problem: "Problema." }, en: { title: "Question", problem: "Problem." } }, discordCopy: { title: "Question", question: "Question?", discussion: "Discuss the documented trade-offs.", conclusion: "", alternatives: [{ sourceIndex: 1, title: "Second" }, { sourceIndex: 0, title: "First" }] }, evidence: [], horizon: "MVP", formalUnits: "Pending", rationale: "" });
		expect(normalized.discordCopy.alternatives.map((alternative) => alternative.sourceIndex)).toEqual([0, 1]);
	});

	it("matches full official alternative snapshots when a title contains Markdown punctuation", () => {
		const snapshot = "**Conventional A*** — Simple baseline; optimizes its configured path cost only.; **Precomputed connectivity** — Can speed global reachability; needs data generation and maintenance.; **Cache or hierarchy** — Can reduce repeated work; consumes memory and needs invalidation.; **Resource-weighted planner** — Can reflect resource constraints; adds policy and cost semantics.";
		expect(sourceAlternativesMatch(snapshot, [{ title: "Conventional A*" }, { title: "Precomputed connectivity" }, { title: "Cache or hierarchy" }, { title: "Resource-weighted planner" }])).toBe(true);
		expect(sourceAlternativesMatch(snapshot, [{ title: "Conventional A" }, { title: "Precomputed connectivity" }, { title: "Cache or hierarchy" }, { title: "Resource-weighted planner" }])).toBe(false);
		expect(sourceAlternativesMatch(snapshot, [{ title: "Precomputed connectivity" }, { title: "Conventional A*" }, { title: "Cache or hierarchy" }, { title: "Resource-weighted planner" }])).toBe(false);
	});

	it("resumes only the explicitly compatible prior package hash without replacing existing proposals", () => {
		const priorPackageHash = "fe0a21852a328bba19d495d5ae7ada68d10fd3263b327298b5d02789b32a44d4";
		const currentPackageHash = "a".repeat(64);
		expect(canResumeEditorialPackageImport(priorPackageHash, currentPackageHash, [priorPackageHash])).toBe(true);
		expect(canResumeEditorialPackageImport(currentPackageHash, currentPackageHash, [])).toBe(true);
		expect(canResumeEditorialPackageImport("b".repeat(64), currentPackageHash, [priorPackageHash])).toBe(false);
	});

	it("records the authenticated operator separately from package-declared and session provenance", async () => {
		const operator = await db.prepare("SELECT id,github_login AS githubLogin FROM collaborators WHERE github_user_id=99999").first<any>();
		const batchId = crypto.randomUUID(), decisionId = `editorial-provenance-${crypto.randomUUID()}`, historyImportId = crypto.randomUUID(), timestamp = Math.floor(Date.now() / 1000);
		const proposal = normalizeEditorialProposal({ officialRecord: { ptBR: { title: "Provenance", problem: "Synthetic provenance question." }, en: { title: "Provenance", problem: "Synthetic provenance question." } }, discordCopy: { title: "Provenance", question: "How is provenance recorded?", discussion: "Synthetic fixture.", conclusion: "", alternatives: [] }, evidence: [], horizon: "MVP", formalUnits: "Not recorded", rationale: "" });
		const source = { id: decisionId, title: "Provenance", problem: "Synthetic provenance question.", decisionClass: "C", conclusion: null, alternatives: [] };
		const packageSha = "a".repeat(64), resumedPackageSha = "e".repeat(64), proposalSha = await sha256Json(proposal), sourceSha = await sha256Json(source);
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,created_at,updated_at,question_state) VALUES(?,?,'C',?,'discussion','public',?,?,'open')").bind(decisionId, "Provenance", "Synthetic provenance question.", timestamp, timestamp),
			db.prepare("INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?, ?,?,?,?)").bind(batchId, `synthetic-${batchId}`, packageSha, "Codex package declaration; human review pending", operator.id, timestamp, "Synthetic provenance test"),
			db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?, ?,?,'pending',?)").bind(batchId, decisionId, sourceSha, JSON.stringify(proposal), proposalSha, "Codex package declaration; human review pending", timestamp, timestamp),
			db.prepare("INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,origin_claim,origin_reference,rationale,created_at) VALUES(?,?,?,'imported',1,?,?,?,?,?,?,?,?)").bind(historyImportId, batchId, decisionId, sourceSha, proposalSha, operator.id, operator.githubLogin, "Codex package declaration; human review pending", resumedPackageSha, "Imported from compatible resumed package.", timestamp),
		]);
		try {
			const editResponse = await architectureEditorialReviewApi(new Request(`https://rustkore.dev/api/architecture/editorial-review/${batchId}/${decisionId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedRevision: 1, expectedSourceSha256: sourceSha, expectedProposalSha256: proposalSha, proposal, rationale: "Synthetic authenticated edit" }) }), db, { collaboratorId: operator.id, githubLogin: operator.githubLogin, sessionHash: "synthetic-session" }, hooks as any);
			expect(editResponse?.status).toBe(200);
			const editOperationId = (await editResponse!.json<any>()).operationId;
			expect(await db.prepare("SELECT h.action,h.actor_id AS actorId,p.actor_role AS actorRole,p.origin_kind AS originKind,p.origin_label AS originLabel,p.origin_reference AS originReference FROM architecture_editorial_proposal_history h JOIN architecture_editorial_proposal_provenance p ON p.history_id=h.id WHERE h.operation_id=?").bind(editOperationId).first<any>()).toEqual({ action: "edited", actorId: operator.id, actorRole: "editor", originKind: "authenticated_session", originLabel: "", originReference: editOperationId });
			expect(await db.prepare("SELECT h.action,h.actor_id AS actorId,p.actor_role AS actorRole,p.origin_kind AS originKind,p.origin_label AS originLabel,p.origin_reference AS originReference FROM architecture_editorial_proposal_history h JOIN architecture_editorial_proposal_provenance p ON p.history_id=h.id WHERE h.id=?").bind(historyImportId).first<any>()).toEqual({ action: "imported", actorId: operator.id, actorRole: "importer", originKind: "versioned_package_declared", originLabel: "Codex package declaration; human review pending", originReference: resumedPackageSha });
			const viewResponse = await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review"), db, { collaboratorId: operator.id, githubLogin: "synthetic-operator", sessionHash: "synthetic-session" }, hooks as any);
			const view = await viewResponse!.json<any>();
			expect(view.items.find((item: any) => item.batchId === batchId)).toMatchObject({ importedBy: operator.id, importedByLabel: operator.githubLogin, preparedAs: "Codex package declaration; human review pending" });
			expect(view.items.find((item: any) => item.batchId === batchId).history.every((entry: any) => entry.provenanceStatus === "recorded")).toBe(true);
		} finally {
			await db.batch([db.prepare("DELETE FROM architecture_editorial_proposal_history WHERE batch_id=?").bind(batchId), db.prepare("DELETE FROM architecture_editorial_review_proposals WHERE batch_id=?").bind(batchId), db.prepare("DELETE FROM architecture_editorial_review_batches WHERE id=?").bind(batchId), db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(decisionId)]);
		}
	});

	it("rejects anonymous access and excludes private proposals from the authenticated queue", async () => {
		const anonymous = await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review"), db, null, hooks as any);
		expect(anonymous?.status).toBe(403);
		const reviewer = await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>();
		const batchId = crypto.randomUUID(), timestamp = Math.floor(Date.now()/1000), publicId = `editorial-public-${crypto.randomUUID()}`, privateId = `editorial-private-${crypto.randomUUID()}`;
		const proposal = JSON.stringify({ officialRecord: { ptBR: { title: "Public", problem: "Public question." }, en: { title: "Public", problem: "Public question." } }, discordCopy: { title: "Public", question: "Public question?", discussion: "", conclusion: "", alternatives: [] }, evidence: [], horizon: "MVP", formalUnits: "None", rationale: "" });
		await db.batch([
			db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,question_state) VALUES(?,? ,?,'discussion','public',?,?,'open')").bind(publicId,"Public","Public question.",timestamp,timestamp),
			db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at) VALUES(?,? ,?,'draft','private',?,?)").bind(privateId,"Private","Do not expose this private record.",timestamp,timestamp),
			db.prepare("INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'synthetic preparation',?,?,?)").bind(batchId,`synthetic-${batchId}`,"a".repeat(64),reviewer.id,timestamp,"test"),
			db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'synthetic preparation',?,'pending',?)").bind(batchId,publicId,"b".repeat(64),proposal,"c".repeat(64),timestamp,timestamp),
			db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'synthetic preparation',?,'pending',?)").bind(batchId,privateId,"d".repeat(64),proposal,"e".repeat(64),timestamp,timestamp),
		]);
		try {
			const response = await architectureEditorialReviewApi(new Request("https://rustkore.dev/api/architecture/editorial-review"), db, { collaboratorId: reviewer.id, githubLogin: "test-reviewer", sessionHash: "test" }, hooks as any);
			const body = await response!.json<any>();
			expect(response?.status).toBe(200);
			expect(body.items.map((item: any) => item.decisionId)).toContain(publicId);
			expect(body.items.map((item: any) => item.decisionId)).not.toContain(privateId);
			expect(JSON.stringify(body)).not.toContain("Do not expose this private record.");
		} finally {
			await db.batch([db.prepare("DELETE FROM architecture_editorial_review_proposals WHERE batch_id=?").bind(batchId),db.prepare("DELETE FROM architecture_editorial_review_batches WHERE id=?").bind(batchId),db.prepare("DELETE FROM architecture_decisions WHERE id IN (?,?)").bind(publicId,privateId)]);
		}
	});

	it("audits the real reviewer, applies editorial fields atomically, and resumes idempotently through the existing outbox", async () => {
		const reviewer = await db.prepare("SELECT id FROM collaborators WHERE github_user_id=99999").first<any>();
		const batchId = crypto.randomUUID(), decisionId = `editorial-apply-${crypto.randomUUID()}`, timestamp = Math.floor(Date.now()/1000), reviewOperation = crypto.randomUUID(), applyOperation = crypto.randomUUID();
		const title = "Synthetic editorial question", problem = "Original synthetic question.", source = { id: decisionId, title, problem, decisionClass: "C", conclusion: null, alternatives: [] };
		const sourceHash = await sha256Json(source), proposal = { officialRecord: { ptBR: { title, problem }, en: { title, problem: "Revised synthetic question." } }, discordCopy: { title, question: "What is the revised editorial question?", discussion: "Editorial only.", conclusion: "", alternatives: [] }, evidence: ["https://github.com/RustKore/RustKore/blob/main/docs/architecture.md"], horizon: "MVP", formalUnits: "None", rationale: "Synthetic regression fixture" };
		const proposalHash = await sha256Json(proposal), reference = "Synthetic test authorization";
		const rationale = "Long audited reviewer rationale for safe batch test. ".repeat(30).slice(0, 1500);
		let duplicateReviewOperation = "", expiredApplyOperation = "", staleClientOperation = "";
		const request = (action: "approve" | "apply", operationId: string) => architectureEditorialReviewApi(new Request(`https://rustkore.dev/api/architecture/editorial-review/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operationId, authorizationReference: reference, items: [{ batchId, decisionId, proposalSha256: proposalHash, ...(action === "approve" ? { rationale } : {}) }] }) }), db, { collaboratorId: reviewer.id, githubLogin: "synthetic-reviewer", sessionHash: "synthetic-session" }, hooks as any);
		await db.batch([
			db.prepare("INSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES('synthetic-session','synthetic-csrf',?,unixepoch()+3600,unixepoch())").bind(reviewer.id),
			db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at,question_state,discord_topic_url) VALUES(?,?,?,'discussion','public',?,?,'open',?)").bind(decisionId,title,problem,timestamp,timestamp,"https://discord.com/channels/1578496950393639105/1578604747609481288"),
			db.prepare("INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,'synthetic preparation',?,?,?)").bind(batchId,`synthetic-${batchId}`,"f".repeat(64),reviewer.id,timestamp,reference),
			db.prepare("INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_as,prepared_at,review_state,updated_at) VALUES(?,?,1,?,?,?,'synthetic preparation',?,'pending',?)").bind(batchId,decisionId,sourceHash,JSON.stringify(proposal),proposalHash,timestamp,timestamp),
		]);
		try {
			staleClientOperation = crypto.randomUUID();
			const newerProposal = { ...proposal, discordCopy: { ...proposal.discordCopy, discussion: "Newer proposal content that has already received a valid approval." } }, newerProposalHash = await sha256Json(newerProposal);
			await db.prepare("UPDATE architecture_editorial_review_proposals SET proposal_json=?,proposal_sha256=?,review_state='approved',reviewed_content_sha256=?,reviewed_by=?,reviewed_at=?,review_result='approved',review_authorization_reference=? WHERE batch_id=? AND decision_id=?").bind(JSON.stringify(newerProposal),newerProposalHash,newerProposalHash,reviewer.id,timestamp,reference,batchId,decisionId).run();
			const oldClientReview = await request("approve",staleClientOperation);
			expect((await oldClientReview!.json<any>()).results).toEqual([expect.objectContaining({ result: "conflict" })]);
			expect(await db.prepare("SELECT review_state AS state,proposal_sha256 AS proposalSha256 FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({ state: "approved", proposalSha256: newerProposalHash });
			await db.prepare("UPDATE architecture_editorial_review_proposals SET proposal_json=?,proposal_sha256=?,review_state='pending',reviewed_content_sha256=NULL,reviewed_by=NULL,reviewed_at=NULL,review_result=NULL,review_authorization_reference='',review_operation_id=NULL WHERE batch_id=? AND decision_id=?").bind(JSON.stringify(proposal),proposalHash,batchId,decisionId).run();
			const approval = await request("approve",reviewOperation);
			expect(approval?.status).toBe(200);
			expect(await db.prepare("SELECT actor_id AS actorId,actor_role AS actorRole,actor_origin AS actorOrigin FROM architecture_editorial_review_operations WHERE id=?").bind(reviewOperation).first<any>()).toEqual({ actorId: reviewer.id, actorRole: "reviewer", actorOrigin: "authenticated_session" });
			expect(await db.prepare("SELECT p.actor_id AS actorId,p.actor_role AS actorRole,p.origin_kind AS originKind,p.origin_reference AS originReference FROM architecture_editorial_proposal_provenance p JOIN architecture_editorial_proposal_history h ON h.id=p.history_id WHERE h.operation_id=? AND h.action='approved'").bind(reviewOperation).first<any>()).toEqual({ actorId: reviewer.id, actorRole: "reviewer", originKind: "authenticated_operation", originReference: reviewOperation });
			expect(await db.prepare("SELECT review_state AS state,reviewed_by AS reviewer,review_authorization_reference AS reference FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({ state: "approved", reviewer: reviewer.id, reference });
			expect(await db.prepare("SELECT length(review_rationale) AS rationaleLength FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({ rationaleLength: rationale.length });
			expect(await db.prepare("SELECT length(detail) AS detailLength FROM architecture_editorial_review_operation_items WHERE operation_id=? AND decision_id=?").bind(reviewOperation,decisionId).first<any>()).toEqual({ detailLength: 1000 });
			duplicateReviewOperation = crypto.randomUUID();
			const duplicateReview = await request("approve", duplicateReviewOperation);
			expect((await duplicateReview?.json<any>()).results).toEqual([expect.objectContaining({ result: "conflict" })]);
			expect(await db.prepare("SELECT review_state AS state,reviewed_by AS reviewer FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({ state: "approved", reviewer: reviewer.id });
			expiredApplyOperation = crypto.randomUUID();
			await db.prepare("UPDATE web_sessions SET expires_at=unixepoch()-1 WHERE session_hash='synthetic-session'").run();
			const expiredApply = await request("apply", expiredApplyOperation), expiredApplyBody = await expiredApply!.json<any>();
			expect(expiredApplyBody.results).toEqual([expect.objectContaining({ result: "conflict" })]);
			expect(await db.prepare("SELECT review_state AS state FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?").bind(batchId,decisionId).first<any>()).toEqual({ state: "approved" });
			expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=?").bind(decisionId).first<any>()).count)).toBe(0);
			await db.prepare("UPDATE web_sessions SET expires_at=unixepoch()+3600 WHERE session_hash='synthetic-session'").run();
			const applied = await request("apply",applyOperation);
			expect(applied?.status).toBe(200);
			expect(await db.prepare("SELECT actor_id AS actorId,actor_role AS actorRole,actor_origin AS actorOrigin FROM architecture_editorial_review_operations WHERE id=?").bind(applyOperation).first<any>()).toEqual({ actorId: reviewer.id, actorRole: "applier", actorOrigin: "authenticated_session" });
			expect(await db.prepare("SELECT p.actor_id AS actorId,p.actor_role AS actorRole,p.origin_kind AS originKind,p.origin_reference AS originReference FROM architecture_editorial_proposal_provenance p JOIN architecture_editorial_proposal_history h ON h.id=p.history_id WHERE h.operation_id=? AND h.action='applied'").bind(applyOperation).first<any>()).toEqual({ actorId: reviewer.id, actorRole: "applier", originKind: "authenticated_operation", originReference: applyOperation });
			expect(await db.prepare("SELECT problem,status,visibility,question_state AS questionState FROM architecture_decisions WHERE id=?").bind(decisionId).first<any>()).toEqual({ problem, status: "discussion", visibility: "public", questionState: "open" });
			expect(await db.prepare("SELECT action,actor_id AS reviewer,authorization_reference AS reference FROM discord_architecture_publication_review_history WHERE decision_id=?").bind(decisionId).first<any>()).toEqual({ action: "approved", reviewer: reviewer.id, reference });
			const currentQuestionResponse = await webRequest("/api/architecture/questions", "GET", { collaboratorId: reviewer.id, sessionHash: "synthetic-session" });
			const currentQuestion = (await currentQuestionResponse.json<any>()).questions.find((item: any) => item.id === decisionId);
			expect(currentQuestion.translations.en.title).toBe(proposal.officialRecord.en.title);
			expect(await db.prepare("SELECT operation FROM architecture_history WHERE entity_id=? ORDER BY created_at DESC LIMIT 1").bind(decisionId).first<any>()).toEqual({ operation: "publication_copy_approved" });
			expect(PUBLIC_DECISION_HISTORY_OPERATIONS).toContain("publication_copy_approved");
			const questionPath = `/api/architecture/questions/${encodeURIComponent(decisionId)}`, questionSession = await createWebSession(reviewer.id);
			const lifecycleUpdate = await webRequest(questionPath, "PATCH", questionSession, { expectedRevision: 1, title, description: problem, state: "open", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1578604747609481288", conclusion: "", primaryTheme: "quality_testing", secondaryTheme: null, componentIds: [], taskIds: [] });
			expect(lifecycleUpdate.status).toBe(200);
			const afterLifecycleUpdateResponse = await webRequest("/api/architecture/questions", "GET", questionSession);
			const afterLifecycleUpdate = (await afterLifecycleUpdateResponse.json<any>()).questions.find((item: any) => item.id === decisionId);
			expect(afterLifecycleUpdate.translations.en.title).toBe(proposal.officialRecord.en.title);
			const revisedQuestion = await db.prepare("SELECT revision,revision AS sourceRevision FROM architecture_decisions d JOIN architecture_decision_translations t ON t.decision_id=d.id WHERE d.id=? AND t.locale='en'").bind(decisionId).first<any>();
			expect(revisedQuestion.sourceRevision).toBe(revisedQuestion.revision);
			const wordingUpdate = await webRequest(questionPath, "PATCH", questionSession, { expectedRevision: revisedQuestion.revision, title: "Edited after editorial approval", description: "Official wording changed after approval.", state: "open", discordTopicUrl: "https://discord.com/channels/1578496950393639105/1578604747609481288", conclusion: "", primaryTheme: "quality_testing", secondaryTheme: null, componentIds: [], taskIds: [] });
			expect(wordingUpdate.status).toBe(200);
			const afterSourceEditResponse = await webRequest("/api/architecture/questions", "GET", { collaboratorId: reviewer.id, sessionHash: "synthetic-session" });
			const afterSourceEdit = (await afterSourceEditResponse.json<any>()).questions.find((item: any) => item.id === decisionId);
			expect(afterSourceEdit.translations).toEqual({});
			expect(await db.prepare("SELECT status FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'").bind(decisionId).first<any>()).toEqual({ status: "pending" });
			const replay = await request("apply",applyOperation);
			expect((await replay!.json<any>()).idempotent).toBe(true);
			expect(Number((await db.prepare("SELECT COUNT(*) AS count FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=?").bind(decisionId).first<any>()).count)).toBe(1);
		} finally {
			await db.batch([db.prepare("DELETE FROM web_sessions WHERE session_hash='synthetic-session'").bind(),db.prepare("DELETE FROM discord_event_outbox WHERE entity_id=?").bind(decisionId),db.prepare("DELETE FROM discord_architecture_publication_review_history WHERE decision_id=?").bind(decisionId),db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(decisionId),db.prepare("DELETE FROM architecture_decision_translations WHERE decision_id=?").bind(decisionId),db.prepare("DELETE FROM architecture_editorial_proposal_history WHERE batch_id=?").bind(batchId),db.prepare("DELETE FROM architecture_editorial_review_operation_items WHERE operation_id IN (?,?,?,?,?)").bind(reviewOperation,duplicateReviewOperation,applyOperation,expiredApplyOperation,staleClientOperation),db.prepare("DELETE FROM architecture_editorial_review_operations WHERE id IN (?,?,?,?,?)").bind(reviewOperation,duplicateReviewOperation,applyOperation,expiredApplyOperation,staleClientOperation),db.prepare("DELETE FROM architecture_editorial_review_proposals WHERE batch_id=?").bind(batchId),db.prepare("DELETE FROM architecture_editorial_review_batches WHERE id=?").bind(batchId),db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(decisionId),db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(decisionId)]);
		}
	});
});
