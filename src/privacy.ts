export type PrivacyTreatment = "DELETE CANDIDATE" | "REDACTION CANDIDATE" | "RETENTION REVIEW" | "EXTERNAL PROVIDER ACTION" | "MANUAL CONTENT REVIEW" | "NO ACTION REQUIRED" | "UNRESOLVED";
export type PrivacyMode = "inventory" | "export" | "plan";
type PrivacyRow = Record<string, unknown> & { recordId?: string; relationship?: string; visibility?: string; manualReviewRequired?: boolean; truncatedFields?: string[] };
type QueryDefinition = {
	category: string; source: string; purpose: string; relationship: string;
	visibility: string; treatment: PrivacyTreatment; dependencies: string[]; humanReason?: string; sql: string;
};

const MAX_CATEGORY_ROWS = 100;
const MAX_FIELD_CHARS = 16_384;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const SECRET_KEY = /(?:token|secret|password|cookie|csrf|verifier|oauth[_-]?state|authorization|credential[_-]?hash)/i;
const TEXT_KEY = /(?:name|title|description|criteria|summary|comment|rationale|reason|problem|motivation|recommendation|snapshot|details|content|evidence|url|login|username|displayname)/i;
const queries: QueryDefinition[] = [
	{ category:"profile",source:"collaborators",purpose:"GitHub identity, sign-in and account display",relationship:"direct",visibility:"restricted account; selected fields may be public",treatment:"RETENTION REVIEW",dependencies:["authorization","all authored history"],sql:"SELECT id AS recordId,name,github_user_id AS githubUserId,github_login AS githubLogin,avatar_url AS avatarUrl,reviewer_enabled AS reviewerEnabled,suspended_at AS suspendedAt,created_at AS createdAt FROM collaborators WHERE id=? LIMIT 1" },
	{ category:"external-identities",source:"external_identities",purpose:"Optional linked provider identity",relationship:"direct",visibility:"restricted account",treatment:"DELETE CANDIDATE",dependencies:["provider unlink","account_identity_audit"],sql:"SELECT provider,external_user_id AS externalUserId,username,display_name AS displayName,avatar_hash AS avatarHash,linked_at AS linkedAt,updated_at AS updatedAt FROM external_identities WHERE collaborator_id=? ORDER BY provider LIMIT ?" },
	{ category:"external-identity-audit",source:"account_identity_audit",purpose:"Record provider link/unlink events",relationship:"direct",visibility:"administrative",treatment:"RETENTION REVIEW",dependencies:["external-identities"],sql:"SELECT id AS recordId,provider,action,created_at AS createdAt FROM account_identity_audit WHERE collaborator_id=? ORDER BY created_at,id LIMIT ?" },
	{ category:"external-oauth-flows",source:"discord_link_flows",purpose:"Temporary account-link flow",relationship:"direct",visibility:"restricted operational",treatment:"DELETE CANDIDATE",dependencies:["session","external identity callback"],humanReason:"Check flow stage and callback races before any future operation.",sql:"SELECT flow_id AS recordId,stage,external_user_id AS externalUserId,username,display_name AS displayName,avatar_hash AS avatarHash,expires_at AS expiresAt,created_at AS createdAt FROM discord_link_flows WHERE collaborator_id=? ORDER BY created_at,flow_id LIMIT ?" },
	{ category:"sessions",source:"web_sessions",purpose:"Authenticated web access and CSRF protection",relationship:"direct",visibility:"restricted authentication metadata",treatment:"DELETE CANDIDATE",dependencies:["collaborator","Discord flows"],sql:"SELECT expires_at AS expiresAt,created_at AS createdAt,expires_at<=unixepoch() AS expired FROM web_sessions WHERE collaborator_id=? ORDER BY created_at LIMIT ?" },
	{ category:"agents",source:"agents",purpose:"Register a contributor's MCP agents",relationship:"direct",visibility:"account and some public activity",treatment:"RETENTION REVIEW",dependencies:["tokens","tasks","submissions","activity"],sql:"SELECT id AS recordId,name,created_at AS createdAt FROM agents WHERE collaborator_id=? ORDER BY created_at,id LIMIT ?" },
	{ category:"credential-metadata",source:"tokens",purpose:"MCP authentication and authorization lifecycle",relationship:"direct",visibility:"restricted account/admin metadata",treatment:"DELETE CANDIDATE",dependencies:["agent","active reservations"],humanReason:"Only non-secret metadata is included; credential hashes and bearer values are excluded.",sql:"SELECT id AS recordId,role,credential_scope AS scope,name,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt,last_used_at AS lastUsedAt,(revoked_at IS NOT NULL OR (expires_at IS NOT NULL AND expires_at<=unixepoch())) AS inactive FROM tokens WHERE collaborator_id=? ORDER BY created_at,id LIMIT ?" },
	{ category:"tasks",source:"tasks",purpose:"Coordinate community project work",relationship:"direct",visibility:"public or restricted by endpoint/status",treatment:"MANUAL CONTENT REVIEW",dependencies:["task_dependencies","submissions","integrations","activity"],humanReason:"Text may include incidental personal data or third-party content.",sql:"SELECT t.id AS recordId,t.title,substr(t.description,1,16385) AS description,substr(t.acceptance_criteria,1,16385) AS acceptanceCriteria,t.priority,t.status,t.module,t.created_by AS createdBy,t.assignee_agent_id AS assigneeAgentId,t.lease_until AS leaseUntil,t.created_at AS createdAt,t.updated_at AS updatedAt,length(t.description)>16384 AS descriptionTruncated,length(t.acceptance_criteria)>16384 AS criteriaTruncated FROM tasks t WHERE t.created_by=? OR t.assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY t.created_at,t.id LIMIT ?" },
	{ category:"task-dependencies",source:"task_dependencies",purpose:"Represent task prerequisites",relationship:"indirect",visibility:"project/task visibility",treatment:"NO ACTION REQUIRED",dependencies:["tasks"],sql:"SELECT task_id AS taskId,depends_on_id AS dependsOnId FROM task_dependencies WHERE task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) OR depends_on_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY task_id,depends_on_id LIMIT ?" },
	{ category:"reservations",source:"tasks lease fields",purpose:"Temporarily assign work to an agent",relationship:"indirect",visibility:"operational/admin; some public summaries",treatment:"DELETE CANDIDATE",dependencies:["agents","tasks","activity"],humanReason:"A live lease would require a supported conditional release.",sql:"SELECT id AS taskId,status,assignee_agent_id AS agentId,lease_until AS leaseUntil,lease_started_at AS leaseStartedAt,lease_max_until AS leaseMaxUntil,updated_at AS updatedAt,(status='claimed' AND lease_until>unixepoch()) AS active FROM tasks WHERE assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY updated_at DESC,id LIMIT ?" },
	{ category:"submissions",source:"submissions",purpose:"Record work submitted by an agent",relationship:"indirect",visibility:"public contribution history or restricted task",treatment:"RETENTION REVIEW",dependencies:["tasks","agents","reviews","integrations","GitHub PR/commit"],humanReason:"Summary, PR URL, commit SHA and GitHub snapshot may identify contributors or third parties.",sql:"SELECT s.id AS recordId,s.task_id AS taskId,s.agent_id AS agentId,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,substr(s.summary,1,16385) AS summary,s.status,s.created_at AS createdAt,s.submitted_github_user_id AS submittedGithubUserId,s.submitted_github_login AS submittedGithubLogin,length(s.summary)>16384 AS summaryTruncated FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? ORDER BY s.created_at,s.id LIMIT ?" },
	{ category:"reviews-authored",source:"reviews",purpose:"Record reviews written by the collaborator",relationship:"direct",visibility:"varies by submission",treatment:"MANUAL CONTENT REVIEW",dependencies:["submissions","tasks"],sql:"SELECT r.id AS recordId,r.submission_id AS submissionId,r.decision,substr(r.comment,1,16385) AS comment,r.created_at AS createdAt,length(r.comment)>16384 AS commentTruncated FROM reviews r WHERE r.reviewer_id=? ORDER BY r.created_at,r.id LIMIT ?" },
	{ category:"reviews-on-submissions",source:"reviews joined to submissions",purpose:"Reviews on the collaborator's submissions",relationship:"indirect",visibility:"may contain restricted content from another reviewer",treatment:"MANUAL CONTENT REVIEW",dependencies:["submissions","reviewer identity"],humanReason:"Decision metadata is included; another person's comment is withheld for manual review.",sql:"SELECT r.id AS recordId,r.submission_id AS submissionId,r.decision,r.created_at AS createdAt,1 AS thirdPartyCommentWithheld FROM reviews r JOIN submissions s ON s.id=r.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? AND r.reviewer_id<>? ORDER BY r.created_at,r.id LIMIT ?" },
	{ category:"integrations",source:"integrations",purpose:"Record accepted work integrated into GitHub",relationship:"direct-or-indirect",visibility:"public project history",treatment:"RETENTION REVIEW",dependencies:["submissions","tasks","GitHub commit history"],humanReason:"GitHub URLs/SHAs may identify contributors; provider copies and public repository history are outside RustKore's control.",sql:"SELECT i.id AS recordId,i.task_id AS taskId,i.submission_id AS submissionId,i.submitted_commit_sha AS submittedCommitSha,i.merge_commit_sha AS mergeCommitSha,i.integrated_by AS integratedBy,i.integrated_at AS integratedAt FROM integrations i WHERE i.integrated_by=? OR i.submission_id IN (SELECT s.id FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=?) ORDER BY i.integrated_at,i.id LIMIT ?" },
	{ category:"activity-authored",source:"activity",purpose:"Record actions on owned tasks and account operations",relationship:"direct-or-indirect",visibility:"action-specific; some public",treatment:"MANUAL CONTENT REVIEW",dependencies:["tasks","agents","submissions","credentials"],humanReason:"details_json may contain free-text reasons or identifiers for other people; only indexed actor/task relationships are followed.",sql:"SELECT id AS recordId,task_id AS taskId,action,substr(details_json,1,16385) AS detailsJson,created_at AS createdAt,length(details_json)>16384 AS detailsTruncated,CASE WHEN actor_id=? THEN 'direct' ELSE 'indirect' END AS relationship FROM activity WHERE actor_id=? OR task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY created_at,id LIMIT ?" },
	{ category:"recognition-received",source:"collaborator_recognitions",purpose:"Recognize contribution roles",relationship:"direct",visibility:"some public profile data",treatment:"MANUAL CONTENT REVIEW",dependencies:["awarder","ranking"],sql:"SELECT id AS recordId,code,substr(rationale,1,16385) AS rationale,awarded_by AS awardedBy,awarded_at AS awardedAt,length(rationale)>16384 AS rationaleTruncated FROM collaborator_recognitions WHERE collaborator_id=? ORDER BY awarded_at,id LIMIT ?" },
	{ category:"recognition-authored",source:"collaborator_recognitions",purpose:"Record recognition awarded by the collaborator",relationship:"direct; contains third-party subject",visibility:"administrative/public recognition",treatment:"MANUAL CONTENT REVIEW",dependencies:["recipient","ranking"],humanReason:"Recipient IDs and rationale are withheld to avoid disclosing another person.",sql:"SELECT id AS recordId,code,awarded_at AS awardedAt,1 AS thirdPartyDetailsWithheld FROM collaborator_recognitions WHERE awarded_by=? ORDER BY awarded_at,id LIMIT ?" },
	{ category:"roadmap-authorship",source:"roadmap status, evidence and change history",purpose:"Track feature status and verification",relationship:"direct",visibility:"scenario/feature visibility",treatment:"MANUAL CONTENT REVIEW",dependencies:["feature/task","history snapshots","evidence URLs"],humanReason:"Historical JSON, external URLs and descriptions may contain unrelated contributor data.",sql:"SELECT 'status' AS recordType,feature_id AS recordId,scenario,state,change_reason AS reason,updated_at AS occurredAt,verified_by AS relatedCollaborator FROM roadmap_feature_status WHERE updated_by=? OR verified_by=? UNION ALL SELECT 'evidence',id,scenario,label,substr(description,1,16385),created_at,invalidated_by FROM roadmap_feature_evidence WHERE created_by=? OR invalidated_by=? UNION ALL SELECT 'history',id,scenario,action,substr(details_json,1,16385),created_at,actor_id FROM roadmap_change_history WHERE actor_id=? ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"release-authorship",source:"release acceptance criteria and history",purpose:"Track release readiness evidence",relationship:"direct",visibility:"project/admin",treatment:"MANUAL CONTENT REVIEW",dependencies:["milestones","evidence URLs","other verifiers"],humanReason:"History snapshots and evidence URLs may identify or describe others.",sql:"SELECT 'criterion' AS recordType,id AS recordId,description,state,evidence_url AS evidenceUrl,change_reason AS reason,updated_at AS occurredAt FROM release_acceptance_criteria WHERE verified_by=? OR updated_by=? UNION ALL SELECT 'history',h.id,h.action,h.previous_json,h.current_json,h.reason,h.created_at FROM release_acceptance_history h WHERE h.actor_id=? ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"architecture-decisions",source:"architecture_decisions",purpose:"Author/own technical decisions",relationship:"direct",visibility:"private or public per decision",treatment:"MANUAL CONTENT REVIEW",dependencies:["alternatives","comments","architecture history","evidence"],humanReason:"Free text, frozen snapshots and private/public visibility require item-level review.",sql:"SELECT id AS recordId,title,decision_class AS decisionClass,substr(problem,1,16385) AS problem,substr(motivation,1,16385) AS motivation,substr(recommendation,1,16385) AS recommendation,evidence_json AS evidenceJson,status,visibility,conclusion,revision,author_id AS authorId,owner_id AS ownerId,created_at AS createdAt,updated_at AS updatedAt,published_at AS publishedAt,length(problem)>16384 AS problemTruncated,length(motivation)>16384 AS motivationTruncated,length(recommendation)>16384 AS recommendationTruncated FROM architecture_decisions WHERE author_id=? OR owner_id=? ORDER BY updated_at,id LIMIT ?" },
	{ category:"architecture-comments-authored",source:"architecture_comments",purpose:"Comments written by the collaborator",relationship:"direct",visibility:"inherited from decision and archive state",treatment:"MANUAL CONTENT REVIEW",dependencies:["decision visibility","revisions"],sql:"SELECT c.id AS recordId,c.decision_id AS decisionId,substr(c.body,1,16385) AS body,c.created_at AS createdAt,c.edited_at AS editedAt,c.archived_at AS archivedAt,d.visibility,length(c.body)>16384 AS bodyTruncated FROM architecture_comments c JOIN architecture_decisions d ON d.id=c.decision_id WHERE c.author_id=? ORDER BY c.created_at,c.id LIMIT ?" },
	{ category:"architecture-elements-and-links",source:"architecture elements, relationships and work links",purpose:"Model technical components and work relationships",relationship:"direct",visibility:"public architecture model unless constrained",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture history","tasks","roadmap"],humanReason:"Descriptions can contain incidental personal data and link to shared tasks.",sql:"SELECT 'element' AS recordType,id AS recordId,name AS label,kind,substr(description,1,16385) AS body,revision,created_by AS createdBy,updated_by AS updatedBy,created_at AS createdAt,updated_at AS updatedAt FROM architecture_elements WHERE created_by=? OR updated_by=? UNION ALL SELECT 'relationship',id,purpose,kind,meaning,revision,created_by,created_by,created_at,created_at FROM architecture_relationships WHERE created_by=? UNION ALL SELECT 'work-link',id,link_kind,link_kind,task_id,NULL,created_by,created_by,created_at,created_at FROM architecture_work_links WHERE created_by=? ORDER BY createdAt,recordId LIMIT ?" },
	{ category:"architecture-history",source:"architecture_history",purpose:"Preserve revision/provenance records",relationship:"direct-or-indirect",visibility:"row/entity visibility",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture decisions/elements/relationships"],humanReason:"Snapshots may repeat old identities or third-party content; each is bounded and marked if truncated.",sql:"SELECT h.id AS recordId,h.entity_type AS entityType,h.entity_id AS entityId,h.revision,h.operation,substr(h.reason,1,16385) AS reason,substr(h.snapshot_json,1,16385) AS snapshotJson,h.created_at AS createdAt,h.visibility,length(h.snapshot_json)>16384 AS snapshotTruncated FROM architecture_history h WHERE h.actor_id=? OR (h.entity_type='decision' AND h.entity_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?)) OR (h.entity_type='element' AND h.entity_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?)) OR (h.entity_type='relationship' AND h.entity_id IN (SELECT id FROM architecture_relationships WHERE created_by=?)) ORDER BY h.created_at,h.id LIMIT ?" },
	{ category:"project-context",source:"project_context",purpose:"Maintain shared guidance for contributors and agents",relationship:"direct updater, shared content",visibility:"shared project context",treatment:"MANUAL CONTENT REVIEW",dependencies:["all contributors using shared context"],humanReason:"Shared text may contain third-party data; included for the updater but requires review.",sql:"SELECT id AS recordId,substr(content,1,16385) AS content,updated_at AS updatedAt,updated_by AS updatedBy,length(content)>16384 AS contentTruncated FROM project_context WHERE updated_by=? LIMIT 1" },
];
const requiredCategories = queries.map((query) => query.category);
function originFor(query: QueryDefinition): string {
	if (query.category === "profile") return "GitHub OAuth and account settings managed by RustKore";
	if (query.category.startsWith("external-")) return query.category === "external-identities" || query.category === "external-oauth-flows" ? "Discord OAuth and RustKore linking flow" : "RustKore account-linking audit";
	if (query.category === "sessions" || query.category === "credential-metadata" || query.category === "agents") return "RustKore authentication and agent operations";
	if (["tasks","task-dependencies","reservations","submissions","reviews-authored","reviews-on-submissions","integrations","activity-authored"].includes(query.category)) return "RustKore collaboration data; some references originate in GitHub";
	if (["recognition-received","recognition-authored","roadmap-authorship","release-authorship","architecture-decisions","architecture-comments-authored","architecture-elements-and-links","architecture-history","project-context"].includes(query.category)) return "RustKore users, operators and shared project records";
	return "RustKore application";
}

function paramsFor(query: QueryDefinition, subject: string, limit: number): string[] {
	switch (query.category) {
		case "tasks": return [subject, subject, String(limit + 1)];
		case "task-dependencies": return [subject, subject, subject, subject, String(limit + 1)];
		case "reviews-on-submissions": return [subject, subject, String(limit + 1)];
		case "activity-authored": return [subject, subject, subject, subject, String(limit + 1)];
		case "integrations": return [subject, subject, String(limit + 1)];
		case "roadmap-authorship": return [subject, subject, subject, subject, subject, String(limit + 1)];
		case "release-authorship": return [subject, subject, subject, String(limit + 1)];
		case "architecture-decisions": return [subject, subject, String(limit + 1)];
		case "architecture-elements-and-links": return [subject, subject, subject, subject, String(limit + 1)];
		case "architecture-history": return [subject, subject, subject, subject, subject, subject, String(limit + 1)];
		case "project-context": return [subject];
		default: return [subject, String(limit + 1)];
	}
}

function safeValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(safeValue);
	if (value && typeof value === "object") {
		const result: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) if (!SECRET_KEY.test(key)) result[key] = safeValue(item);
		return result;
	}
	if (typeof value === "string" && /^[{[]/.test(value.trim())) {
		try { return safeValue(JSON.parse(value)); } catch { return value; }
	}
	return value;
}
function transformRows(query: QueryDefinition, rows: PrivacyRow[]) {
	return rows.map((source) => {
		const row = { ...source, relationship: source.relationship ?? query.relationship } as PrivacyRow;
		const truncatedFields = Object.entries(row).filter(([key, value]) => key.endsWith("Truncated") && Number(value) === 1).map(([key]) => key.replace(/Truncated$/, ""));
		for (const key of Object.keys(row)) if (key.endsWith("Truncated")) delete row[key];
		const hasText = Object.keys(row).some((key) => TEXT_KEY.test(key));
		if (hasText || query.humanReason || truncatedFields.length) row.manualReviewRequired = true;
		if (truncatedFields.length) row.truncatedFields = truncatedFields;
		return safeValue(row) as PrivacyRow;
	});
}
export function validatePrivacyCoverage() {
	const present = [...new Set(queries.map((query) => query.category))];
	return { valid: present.length === requiredCategories.length && requiredCategories.every((category) => present.includes(category)), required: requiredCategories, implemented: present, missing: requiredCategories.filter((category) => !present.includes(category)), unexpected: present.filter((category) => !requiredCategories.includes(category)) };
}
export async function buildPrivacyInventory(db: D1Database, collaboratorId: string, options: { mode?: PrivacyMode; limitPerCategory?: number } = {}) {
	if (typeof collaboratorId !== "string" || !collaboratorId.trim() || collaboratorId.length > 128) throw new Error("Provide a valid collaborator ID.");
	const mode = options.mode ?? "inventory";
	const limit = Math.max(1, Math.min(MAX_CATEGORY_ROWS, Number.isInteger(options.limitPerCategory) ? options.limitPerCategory! : MAX_CATEGORY_ROWS));
	const coverage = validatePrivacyCoverage();
	if (!coverage.valid) throw new Error("Privacy inventory category coverage is incomplete.");
	const first = queries[0];
	const profile = await db.prepare(first.sql).bind(collaboratorId).first<PrivacyRow>();
	if (!profile) throw new Error("No collaborator was found for the supplied reference.");
	const categories: Array<Record<string, any>> = [{ category:first.category,source:first.source,origin:originFor(first),purpose:first.purpose,visibility:first.visibility,records:[{...profile,relationship:"direct"}],truncated:false,treatment:first.treatment,dependencies:first.dependencies }];
	let queryCount = 1, recordCount = 1;
	for (const query of queries.slice(1)) {
		const result = await db.prepare(query.sql).bind(...paramsFor(query,collaboratorId,limit)).all<PrivacyRow>();
		queryCount++;
		const rows = result.results ?? [], truncated = rows.length > limit;
		const records = transformRows(query, rows.slice(0,limit));
		recordCount += records.length;
		categories.push({category:query.category,source:query.source,origin:originFor(query),purpose:query.purpose,visibility:query.visibility,relationship:query.relationship,records,truncated,treatment:query.treatment,dependencies:query.dependencies,...(query.humanReason?{humanReviewReason:query.humanReason}:{})});
	}
	const generatedAt = new Date().toISOString();
	const humanReviewCategories = categories.filter((category) => category.records.some((record: PrivacyRow) => record.manualReviewRequired) || category.humanReviewReason).map((category) => category.category);
	const limitations = [
		"Inventory is scoped to this collaborator and explicit direct/indirect links; it is not a whole-database scan.",
		"Incidental personal data in content authored by others and data held by GitHub, Discord, Cloudflare, email, caches or exports cannot be located exhaustively by these queries.",
		"Selected text/snapshots are capped at 16 KiB per field; truncated fields and categories require review before completeness can be claimed.",
		"Provider settings, production copies, backups, logs and legal retention decisions require human/provider review.",
	];
	const subject = {collaboratorId,githubLogin:profile.githubLogin??null};
	const inventory = {schemaVersion:"rustkore.privacy-inventory.v1",generatedAt,subject,mode,coverage:{valid:coverage.valid,requiredCategories:coverage.required,queryCount,recordCount},categories,humanReviewRequired:humanReviewCategories.length>0||categories.some((category)=>category.truncated),humanReviewCategories,limitations};
	if (mode === "inventory") return inventory;
	if (mode === "export") {
		const output = {schemaVersion:"rustkore.privacy-export.v1",generatedAt,subject,categories:categories.map(({category,source,origin,purpose,visibility,records,truncated,treatment,dependencies,humanReviewReason})=>({category,source,origin,purpose,visibility,treatment,dependencies,...(humanReviewReason?{humanReviewReason}:{}),records,truncated})),limitations,complete:!categories.some((category)=>category.truncated||category.records.some((record:PrivacyRow)=>record.truncatedFields?.length)),humanReviewRequired:inventory.humanReviewRequired,humanReviewCategories};
		if (new TextEncoder().encode(JSON.stringify(output)).byteLength > MAX_JSON_BYTES) throw new Error("Privacy export exceeds the 8 MiB safety limit; use a reviewed scoped export.");
		return output;
	}
	return {
		schemaVersion:"rustkore.privacy-treatment-plan.v1",generatedAt,subject,diagnosticOnly:true,applyAvailable:false,
		operations:categories.flatMap((category)=>category.records.map((record:PrivacyRow)=>({
			category:category.category,origin:category.origin,recordId:record.recordId??null,relationship:record.relationship??category.relationship??"direct",
			treatment:category.treatment as PrivacyTreatment,dependencies:category.dependencies,visibility:record.visibility??category.visibility,
			expectedImpact:category.treatment==="DELETE CANDIDATE"?"May invalidate access or remove a current provider relation; check dependencies and concurrency."
				:category.treatment==="EXTERNAL PROVIDER ACTION"?"RustKore cannot perform or verify provider-side deletion from this diagnostic."
				:category.treatment==="MANUAL CONTENT REVIEW"?"Review content, visibility and third-party references before selecting any action."
				:"Retain, redact or remove only after purpose, dependencies and applicable decisions are reviewed.",
			reidentificationRisk:["submissions","integrations","architecture-history","roadmap-authorship"].includes(category.category)?"high: public URLs, commit SHAs or historical context may identify the contributor":category.relationship==="indirect"||category.relationship==="direct-or-indirect"?"medium: relational links can identify the collaborator":"context-dependent; assess content and joins",
			manualReviewRequired:Boolean(record.manualReviewRequired||category.humanReviewReason||record.truncatedFields?.length),...(record.truncatedFields?.length?{truncatedFields:record.truncatedFields}:{}),...(category.humanReviewReason?{humanReviewReason:category.humanReviewReason}:{})
		}))),
		limitations,
	};
}
