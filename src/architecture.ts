import { approvedDecisionCopies, currentDecisionApproval, stageDecisionApproval } from "./discord-decision-approvals.js";
import { taskDashboardStateSql } from "./task-state.js";
import channelConfig from "../integrations/discord/channels.json";
import { sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import { architectureEditorialReviewApi } from "./architecture-editorial-review.js";
import { decisionEmbed } from "./discord-events.js";

type ArchitectureSession = { collaboratorId: string; githubLogin: string; sessionHash: string };
type ArchitectureHooks = {
	getIdentity(request: Request): Promise<ArchitectureSession | null>;
	requireWrite(request: Request, identity: ArchitectureSession): Promise<void>;
	authorize(identity: ArchitectureSession, capability: "collaborate" | "review" | "maintain"): Promise<unknown>;
	createTask(input: any, identity: ArchitectureSession, decisionId: string): Promise<any>;
};

const randomId = () => crypto.randomUUID();
const epoch = () => Math.floor(Date.now() / 1000);
const validText = (v: unknown, label: string, max: number, optional = false) => {
	if (optional && (v == null || v === "")) return "";
	if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error(`${label} must be a non-empty string (max ${max} characters)`);
	return v.trim();
};
const list = (value: unknown, label: string, limit = 30): string[] => {
	if (value == null) return [];
	if (!Array.isArray(value) || value.length > limit || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 1000)) throw new Error(`${label} must be a list of up to ${limit} strings`);
	return [...new Set(value.map((item) => item.trim()))];
};
const parse = (value: unknown, fallback: unknown = []) => { try { return JSON.parse(String(value ?? "")); } catch { return fallback; } };
// Internal collaborator IDs never leave the server; the approved snapshot and its hash stay visible as the audit record.
const publicDecisionFields = (row: Record<string, unknown>) => {
	const { author_id: _author, owner_id: _owner, ...visible } = row;
	return visible;
};
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const isMutationConflict = (error: unknown) => error instanceof Error && (/NOT NULL constraint failed: architecture_history\.revision/.test(error.message) || /CHECK constraint failed: assertion_ok=1/.test(error.message));
const officialDiscordTopic = (value: string) => {
	const match = value.match(/^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})$/);
	return Boolean(match && match[1] === channelConfig.guildId);
};
const level = (kind: string) => kind === "softwareSystem" || kind === "person" || kind === "externalSystem" ? "C1" : kind === "container" || kind === "dataStore" ? "C2" : "C3";
const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === "object" && !Array.isArray(value);
const c4Kinds = ["softwareSystem", "person", "externalSystem", "container", "component", "dataStore"];
const definitionStates = ["agreed", "proposed", "recommended", "hypothesis", "future"];
const implementationStates = ["not_implemented", "in_progress", "implemented", "unknown", "not_applicable"];
const relationshipKinds = ["structural", "operational", "contract", "dependency"];
const relationshipStages = ["external", "facts", "decisions", "shared"];
export const architectureQuestionDiscordThemes = ["ai_runtime", "navigation", "configuration", "network_protocol", "gameplay", "data_resources", "security_safety", "quality_testing", "platform_distribution", "product_ux"] as const;
type ArchitectureQuestionDiscordTheme = typeof architectureQuestionDiscordThemes[number];
const validQuestionTheme = (value: unknown): ArchitectureQuestionDiscordTheme => {
	if (typeof value !== "string" || !(architectureQuestionDiscordThemes as readonly string[]).includes(value)) throw new Error("Select a supported primary Discord theme");
	return value as ArchitectureQuestionDiscordTheme;
};
const optionalQuestionTheme = (value: unknown, primary: ArchitectureQuestionDiscordTheme): ArchitectureQuestionDiscordTheme | null => {
	if (value == null || value === "") return null;
	const theme = validQuestionTheme(value);
	if (theme === primary) throw new Error("Primary and secondary Discord themes must differ");
	return theme;
};
const normalizeQuestionPublicationTranslation = (input: Record<string, unknown>, englishAlternatives: Array<{ id: string; title: string }>) => {
	if (!Array.isArray(input.alternatives)) throw new Error("Portuguese alternatives must map to the approved English alternatives");
	const alternatives = input.alternatives.map((item: any) => {
		if (!isRecord(item) || typeof item.id !== "string") throw new Error("Each Portuguese alternative must map to an official alternative");
		return { id: item.id, title: validText(item.title, "Portuguese alternative title", 200) };
	});
	if (alternatives.length !== englishAlternatives.length || alternatives.some((item, index) => item.id !== englishAlternatives[index]?.id)) throw new Error("Portuguese alternatives must match the approved English alternatives in the same order");
	return { title: validText(input.title, "Portuguese publication title", 200), question: validText(input.question, "Portuguese publication question", 2000), discussion: validText(input.discussion, "Portuguese discussion", 4000, true), conclusion: validText(input.conclusion ?? "", "Portuguese conclusion", 2000, true), alternatives };
};
const translationAssessmentMatches = (assessment: any, sourceContentSha256: string, translationContentSha256: string) => {
	if (assessment?.result !== "equivalent" || assessment.translationContentSha256 !== translationContentSha256) return false;
	if (assessment.kind === "automated_semantic") return assessment.englishContentSha256 === sourceContentSha256;
	if (assessment.kind === "human_editorial_review") return assessment.sourceContentSha256 === sourceContentSha256;
	return false;
};
const validatePortugueseDiscordEmbed = (source: any, english: any, portuguese: any, questionState: "open" | "closed" | null) => {
	const id = String(source.id ?? "editorial-validation"), state = String(source.status ?? (questionState === "closed" ? "applied" : "discussion"));
	const snapshot={ id, publicId: typeof source.publicId === "string" ? source.publicId : null, sourceSha256: "", discordTopicUrl: null, title: english.title, problem: english.question, discussion: english.discussion, decisionClass: String(source.decisionClass ?? "C"), state, questionState, conclusion: english.conclusion || null, primaryTheme: null, secondaryTheme: null, alternatives: english.alternatives.map((item: any) => ({ id: item.id, title: item.title, advantages: [], disadvantages: [], tradeoffs: [] })) };
	const row={ entityType: "decision" as const, entityId: id, sourceActivityId: "editorial-validation", aggregateRevision: 1 };
	decisionEmbed(snapshot,row,{locale:"pt-BR",content:{...portuguese,problem:portuguese.question},footerIconUrl:null,rejectTruncation:true});
	if(questionState==="closed"&&english.conclusion&&portuguese.conclusion) {
		for(const [locale,copy] of [["en",english],["pt-BR",portuguese]] as const) {
			decisionEmbed(snapshot,row,{locale,content:{...copy,problem:copy.question},footerIconUrl:null,approvalRevision:1,rejectTruncation:true,
				officialRecordUrl:`https://rustkore.dev/architecture.html?view=decisions#question=${encodeURIComponent(id)}`});
		}
	}
};

function planChangeSet(patch: unknown, elementRows: any[], relationshipRows: any[]) {
	if (!isRecord(patch) || !Array.isArray(patch.elements) || !Array.isArray(patch.relationships) || patch.elements.length > 50 || patch.relationships.length > 100) throw new Error("Architectural changes must contain bounded element and relationship lists");
	const elements = new Map<string, any>(elementRows.map((row) => [row.id, { id: row.id, kind: row.kind, parentId: row.parent_id, revision: row.revision, archived: row.archived_at !== null }]));
	const relationships = new Map<string, any>(relationshipRows.map((row) => [row.id, { id: row.id, sourceId: row.source_id, targetId: row.target_id, revision: row.revision, archived: row.archived_at !== null }]));
	const elementOps: any[] = [], relationshipOps: any[] = [], touched = new Set<string>();
	const touch = (kind: string, id: string) => { const key = `${kind}:${id}`; if (touched.has(key)) throw new Error(`A change set may alter ${kind} ${id} only once`); touched.add(key); };
	const keys = (value: Record<string, any>, allowed: string[], label: string) => { const unsupported = Object.keys(value).filter((key) => !allowed.includes(key)); if (unsupported.length) throw new Error(`${label} contains unsupported field ${unsupported[0]}`); };
	keys(patch, ["elements", "relationships"], "Architectural change set");
	const revision = (value: unknown) => { const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw new Error("Change revision must be a positive integer"); return n; };
	const boundedOrder = (value: unknown) => { if (!Number.isSafeInteger(value) || Math.abs(Number(value)) > 1_000_000_000) throw new Error("displayOrder must be a bounded integer"); return Number(value); };
	const normalizeElementPatch = (value: unknown) => {
		if (!isRecord(value)) throw new Error("Element patch must be an object");
		keys(value, ["name", "description", "responsibilities", "boundaries", "contracts", "definitionState", "implementationState", "displayOrder"], "Element patch");
		const result: Record<string, any> = {};
		for (const key of ["name", "description"] as const) if (value[key] !== undefined) result[key] = validText(value[key], key, key === "name" ? 160 : 4000, key === "description");
		for (const key of ["responsibilities", "boundaries", "contracts"] as const) if (value[key] !== undefined) result[key] = list(value[key], key);
		if (value.definitionState !== undefined) { if (!definitionStates.includes(value.definitionState)) throw new Error("Unsupported definitionState"); result.definitionState = value.definitionState; }
		if (value.implementationState !== undefined) { if (!implementationStates.includes(value.implementationState)) throw new Error("Unsupported implementationState"); result.implementationState = value.implementationState; }
		if (value.displayOrder !== undefined) result.displayOrder = boundedOrder(value.displayOrder);
		if (!Object.keys(result).length) throw new Error("Element patch must change at least one supported field");
		return result;
	};
	const normalizeRelationshipPatch = (value: unknown) => {
		if (!isRecord(value)) throw new Error("Relationship patch must be an object");
		keys(value, ["kind", "stage", "purpose", "meaning", "definitionState"], "Relationship patch");
		const result: Record<string, any> = {};
		if (value.kind !== undefined) { if (!relationshipKinds.includes(value.kind)) throw new Error("Unsupported relationship kind"); result.kind = value.kind; }
		if (value.stage !== undefined) { if (!relationshipStages.includes(value.stage)) throw new Error("Unsupported relationship stage"); result.stage = value.stage; }
		if (value.purpose !== undefined) result.purpose = validText(value.purpose, "purpose", 300);
		if (value.meaning !== undefined) result.meaning = validText(value.meaning, "meaning", 1200, true);
		if (value.definitionState !== undefined) { if (!definitionStates.includes(value.definitionState)) throw new Error("Unsupported definitionState"); result.definitionState = value.definitionState; }
		if (!Object.keys(result).length) throw new Error("Relationship patch must change at least one supported field");
		return result;
	};

	for (const change of patch.elements) {
		if (!isRecord(change)) throw new Error("Each element change must be an object");
		if (change.op === "add") {
			keys(change, ["op", "element"], "Element add");
			const input = change.element;
			if (!isRecord(input)) throw new Error("Added element must be an object");
			keys(input, ["id", "name", "type", "parentId", "description", "responsibilities", "boundaries", "contracts", "definitionState", "implementationState", "displayOrder"], "Added element");
			const id = validText(input.id, "element id", 100), kind = validText(input.type, "type", 30), name = validText(input.name, "name", 160);
			if (!c4Kinds.includes(kind)) throw new Error("Unsupported C4 element type");
			touch("element", id);
			if (elements.has(id)) throw new Error(`Element ${id} already exists`);
			const parentId = input.parentId == null ? null : validText(input.parentId, "parentId", 100), description = input.description === undefined ? "Architecture element" : validText(input.description, "description", 4000, true);
			const responsibilities = list(input.responsibilities, "responsibilities"), boundaries = list(input.boundaries, "boundaries"), contracts = list(input.contracts, "contracts");
			const definitionState = input.definitionState ?? "proposed", implementationState = input.implementationState ?? "not_implemented";
			if (!definitionStates.includes(definitionState)) throw new Error("Unsupported definitionState");
			if (!implementationStates.includes(implementationState)) throw new Error("Unsupported implementationState");
			const displayOrder = input.displayOrder === undefined ? null : boundedOrder(input.displayOrder);
			const value = { id, kind, parentId, revision: 1, archived: false };
			elements.set(id, value);
			elementOps.push({ op: "add", element: { id, kind, name, parentId, description, responsibilities, boundaries, contracts, definitionState, implementationState, displayOrder } });
		} else if (change.op === "update" || change.op === "archive") {
			keys(change, change.op === "update" ? ["op", "id", "revision", "patch"] : ["op", "id", "revision"], "Element change");
			const id = validText(change.id, "element id", 100), current = elements.get(id);
			touch("element", id);
			if (!current || current.archived || current.revision !== revision(change.revision)) throw new Error(`Element ${id} is missing, archived, or has a stale revision`);
			if (change.op === "update") { const normalized = normalizeElementPatch(change.patch); current.revision++; elementOps.push({ op: "update", id, revision: Number(change.revision), patch: normalized }); }
			else { keys(change, ["op", "id", "revision"], "Element archive"); current.archived = true; current.revision++; elementOps.push({ op: "archive", id, revision: Number(change.revision) }); }
		} else throw new Error("Unsupported element change operation");
	}
	for (const change of patch.relationships) {
		if (!isRecord(change)) throw new Error("Each relationship change must be an object");
		if (change.op === "add") {
			keys(change, ["op", "relationship"], "Relationship add");
			const input = change.relationship;
			if (!isRecord(input)) throw new Error("Added relationship must be an object");
			keys(input, ["id", "sourceId", "targetId", "kind", "stage", "purpose", "meaning", "definitionState"], "Added relationship");
			const id = validText(input.id, "relationship id", 100), sourceId = validText(input.sourceId, "sourceId", 100), targetId = validText(input.targetId, "targetId", 100);
			touch("relationship", id);
			if (relationships.has(id)) throw new Error(`Relationship ${id} already exists`);
			if (sourceId === targetId) throw new Error("A relationship cannot point to itself");
			const kind = validText(input.kind, "kind", 30), stage = input.stage ?? "external", purpose = validText(input.purpose, "purpose", 300), meaning = validText(input.meaning ?? "", "meaning", 1200, true), definitionState = input.definitionState ?? "proposed";
			if (!relationshipKinds.includes(kind) || !relationshipStages.includes(stage) || !definitionStates.includes(definitionState)) throw new Error("Unsupported relationship kind, stage, or definition state");
			relationships.set(id, { id, sourceId, targetId, revision: 1, archived: false });
			relationshipOps.push({ op: "add", relationship: { id, sourceId, targetId, kind, stage, purpose, meaning, definitionState } });
		} else if (change.op === "update" || change.op === "archive") {
			keys(change, change.op === "update" ? ["op", "id", "revision", "patch"] : ["op", "id", "revision"], "Relationship change");
			const id = validText(change.id, "relationship id", 100), current = relationships.get(id);
			touch("relationship", id);
			if (!current || current.archived || current.revision !== revision(change.revision)) throw new Error(`Relationship ${id} is missing, archived, or has a stale revision`);
			if (change.op === "update") { const normalized = normalizeRelationshipPatch(change.patch); current.revision++; relationshipOps.push({ op: "update", id, revision: Number(change.revision), patch: normalized }); }
			else { keys(change, ["op", "id", "revision"], "Relationship archive"); current.archived = true; current.revision++; relationshipOps.push({ op: "archive", id, revision: Number(change.revision) }); }
		} else throw new Error("Unsupported relationship change operation");
	}

	const parentKinds: Record<string, string> = { container: "softwareSystem", dataStore: "softwareSystem", component: "container" };
	for (const element of elements.values()) {
		if (element.archived) continue;
		const requiredParent = parentKinds[element.kind];
		if (requiredParent) {
			const parent = element.parentId ? elements.get(element.parentId) : null;
			if (!parent || parent.archived || parent.kind !== requiredParent) throw new Error(`${element.kind} ${element.id} requires an active ${requiredParent} parent`);
		} else if (element.parentId !== null) throw new Error(`${element.kind} ${element.id} must be top-level`);
	}
	for (const relationship of relationships.values()) {
		if (relationship.archived) continue;
		const source = elements.get(relationship.sourceId), target = elements.get(relationship.targetId);
		if (!source || source.archived || !target || target.archived) throw new Error(`Relationship ${relationship.id} must connect active elements in the resulting model`);
	}
	return { elementOps, relationshipOps, elements, relationships };
}

/** Public questions are readable without an account; reviewer visibility is added only for authorized users. */
export async function readPublicArchitectureQuestions(db: D1Database, canReview = false, limit?: number) {
	const limitSql = limit === undefined ? "" : " LIMIT ?";
	const relatedLimitSql = limit === undefined ? "" : " LIMIT 10";
	const statement = db.prepare(`SELECT d.id,identity.canonical_id AS canonicalId,d.title,d.problem AS description,d.question_state AS state,d.discord_topic_url AS discordTopicUrl,d.conclusion,d.revision,d.updated_at AS updatedAt,classification.primary_theme AS primaryTheme,classification.secondary_theme AS secondaryTheme,
		(SELECT json_object('en',json_object('title',t.title,'description',t.problem,'sourceRevision',t.source_revision)) FROM architecture_decision_translations t WHERE t.decision_id=d.id AND t.locale='en' AND t.source_revision=d.revision) AS translationsJson,
		(SELECT json_group_array(json_object('id',component_id,'name',component_name)) FROM (SELECT e.id AS component_id,e.name AS component_name FROM architecture_decision_elements de JOIN architecture_elements e ON e.id=de.element_id WHERE de.decision_id=d.id AND e.archived_at IS NULL ORDER BY e.name,e.id${relatedLimitSql})) AS componentsJson,
		(SELECT json_group_array(json_object('key',closure_key,'version',contract_version,'state',state)) FROM decision_contract_revisions WHERE decision_id=d.id) AS contractsJson,
        (SELECT json_group_array(json_object('id',task_id,'title',task_title,'closureKey',closure_key,'version',contract_version)) FROM (
          SELECT t.id AS task_id,t.title AS task_title,r.closure_key,r.contract_version FROM task_contract_requirements r
          JOIN tasks t ON t.id=r.task_id WHERE r.decision_id=d.id
          AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id)
          AND NOT EXISTS(SELECT 1 FROM decision_contract_revisions c WHERE c.decision_id=r.decision_id
            AND c.closure_key=r.closure_key AND c.contract_version=r.contract_version AND c.state='approved'
            AND c.evidence_ref IS NOT NULL AND c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL)
          ORDER BY t.id,r.closure_key LIMIT 100
        )) AS blockingTasksJson,
        (SELECT json_group_array(json_object('id',task_id,'title',task_title)) FROM (SELECT t.id AS task_id,t.title AS task_title FROM architecture_work_links w JOIN tasks t ON t.id=w.task_id WHERE w.decision_id=d.id ORDER BY t.created_at,t.id${relatedLimitSql})) AS tasksJson
		FROM architecture_decisions d LEFT JOIN decision_identity_associations identity ON identity.decision_id=d.id LEFT JOIN architecture_question_discord_classification classification ON classification.decision_id=d.id
		WHERE (d.visibility='public' OR (?=1 AND d.visibility='private')) AND d.question_state IS NOT NULL ORDER BY CASE d.question_state WHEN 'open' THEN 0 ELSE 1 END,d.updated_at DESC,d.id${limitSql}`);
	const rows = await (limit === undefined ? statement.bind(canReview ? 1 : 0) : statement.bind(canReview ? 1 : 0, Math.max(1, Math.min(50, Math.trunc(limit) || 1)))).all<any>();
	return rows.results.map((row: any) => ({ ...row, translations: parse(row.translationsJson, {}), components: parse(row.componentsJson), tasks: parse(row.tasksJson), contracts: parse(row.contractsJson), blockingTasks: parse(row.blockingTasksJson), translationsJson: undefined, contractsJson: undefined, blockingTasksJson: undefined, componentsJson: undefined, tasksJson: undefined }));
}

export async function readPublicArchitectureModel(db: D1Database, identityId = "", canReview = false, limits?: { elements?: number; relationships?: number }) {
	const elementLimit = limits?.elements === undefined ? "" : " LIMIT ?";
	const relationshipLimit = limits?.relationships === undefined ? "" : " LIMIT ?";
	const elementsQuery = db.prepare(`SELECT e.*,(SELECT COUNT(DISTINCT w.task_id) FROM architecture_work_links w
    JOIN tasks t ON t.id=w.task_id LEFT JOIN architecture_decisions d ON d.id=w.decision_id
    WHERE w.element_id=e.id AND ${taskDashboardStateSql("t")}='blocked'
    AND (w.decision_id IS NULL OR (d.question_state IS NULL AND (d.visibility='public' OR d.author_id=? OR ?=1)) OR (d.question_state IS NOT NULL AND ?=1))) AS blocked_task_count
    FROM architecture_elements e WHERE e.archived_at IS NULL ORDER BY e.parent_id,e.display_order,e.name,e.id${elementLimit}`);
	const relationshipsQuery = db.prepare(`SELECT * FROM architecture_relationships WHERE archived_at IS NULL ORDER BY kind,id${relationshipLimit}`);
	const [elements, relationships, links, evidence] = await Promise.all([
		elementsQuery.bind(identityId, canReview ? 1 : 0, identityId ? 1 : 0, ...(limits?.elements === undefined ? [] : [Math.max(1, Math.min(500, Math.trunc(limits.elements) || 1))])).all<any>(),
		(limits?.relationships === undefined ? relationshipsQuery : relationshipsQuery.bind(Math.max(1, Math.min(500, Math.trunc(limits.relationships) || 1)))).all<any>(),
		db.prepare(`SELECT w.*,t.title AS task_title,f.title AS feature_title,${taskDashboardStateSql("t")} AS task_state FROM architecture_work_links w LEFT JOIN architecture_decisions d ON d.id=w.decision_id LEFT JOIN tasks t ON t.id=w.task_id LEFT JOIN roadmap_features f ON f.id=w.feature_id WHERE w.decision_id IS NULL OR (d.question_state IS NULL AND (d.visibility='public' OR d.author_id=? OR ?=1)) OR (d.question_state IS NOT NULL AND ?=1) ORDER BY w.created_at DESC LIMIT 500`).bind(identityId, canReview ? 1 : 0, identityId ? 1 : 0).all<any>(),
		db.prepare(`SELECT id,element_id AS elementId,task_id AS taskId,label,url,description,created_at AS createdAt FROM architecture_evidence ORDER BY created_at DESC LIMIT 500`).all<any>(),
	]);
	return {
		elements: elements.results.map((e: any) => ({ id: e.id, name: e.name, type: e.kind, level: level(e.kind), parentId: e.parent_id, displayOrder: e.display_order, description: e.description, responsibilities: parse(e.responsibilities_json), excludes: parse(e.boundaries_json), contracts: parse(e.contracts_json), definitionState: e.definition_state, implementationState: e.implementation_state.replaceAll("_", " "), revision: e.revision, decisionIds: [], blockedTaskCount: Number(e.blocked_task_count ?? 0), evidence: evidence.results.filter((ev: any) => ev.elementId === e.id), tasks: links.results.filter((link: any) => link.element_id === e.id) })),
		relationships: relationships.results.map((r: any) => ({ id: r.id, fromId: r.source_id, toId: r.target_id, kind: r.kind, stage: r.stage, label: r.purpose, direction: `${r.source_id} → ${r.target_id}`, meaning: r.meaning, definitionState: r.definition_state })),
		workLinks: links.results,
	};
}

export async function architectureApi(request: Request, env: { rustkore_db: D1Database; DISCORD_EVENT_DELIVERY_ENABLED?: string; ARCHITECTURE_DELIBERATION_ENABLED?: string }, hooks: ArchitectureHooks) {
	const db = env.rustkore_db, url = new URL(request.url), path = url.pathname;
	const discordDeliveryEnabled = env.DISCORD_EVENT_DELIVERY_ENABLED === "true";
	const deliberationEnabled = env.ARCHITECTURE_DELIBERATION_ENABLED === "true";
	const identity = await hooks.getIdentity(request);
	const editorialReview = await architectureEditorialReviewApi(request, db, identity, hooks);
	if (editorialReview) return editorialReview;
	const canReview = identity ? await hooks.authorize(identity, "review").then(() => true, () => false) : false;
	const visibleDecision = async (decisionId: string) => {
		const row = await db.prepare(`SELECT * FROM architecture_decisions WHERE id=? AND question_state IS NULL AND (visibility='public' OR author_id=? OR ?=1)`).bind(decisionId, identity?.collaboratorId ?? "", canReview ? 1 : 0).first<any>();
		return row;
	};
	const guard = async (capability: "collaborate" | "review" | "maintain") => {
		if (!identity) throw new Error("Forbidden: authentication is required");
		await hooks.requireWrite(request, identity);
		await hooks.authorize(identity, capability);
		return identity;
	};
	const historyAfterMutation = (entityType: "element" | "relationship", entityId: string, revision: number, actor: ArchitectureSession, operation: string, reason: string, snapshot: unknown) => {
		const id = randomId();
		return { id, statement: db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,?,?,CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN ? ELSE NULL END,?,?,?,?,?, 'public')`).bind(id, entityType, entityId, actor.sessionHash, actor.collaboratorId, revision, actor.collaboratorId, operation, reason.slice(0, 1000), JSON.stringify(snapshot), epoch()) };
	};
	const decisionCreationHistory = (historyId: string, decisionId: string, actor: ArchitectureSession, operation: string, snapshot: unknown, createdAt: number) => db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility)
		SELECT ?, 'decision', d.id, CASE WHEN EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN d.revision ELSE NULL END,
		?, ?, '', ?, ?, d.visibility FROM architecture_decisions d WHERE d.id=? AND d.author_id=?`)
		.bind(historyId, actor.sessionHash, actor.collaboratorId, actor.collaboratorId, operation, JSON.stringify(snapshot), createdAt, decisionId, actor.collaboratorId);
	const architectureEventOutbox = (historyId: string, decisionId: string) => db.prepare(`INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT h.id,h.id,'decision',d.id,d.id,'discussions',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='decision' AND q.entity_id=d.id AND q.destination_key='discussions'),1),
		CASE WHEN h.operation IN ('approved','rejected','superseded','applied_decision') THEN 1 ELSE 0 END,0,
		CASE WHEN h.operation IN ('approved','rejected','superseded','applied_decision') THEN 0 ELSE 1 END,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM architecture_history h JOIN architecture_decisions d ON d.id=? WHERE h.id=? AND h.visibility='public' AND d.visibility='public' AND d.status<>'draft'
		AND (?=1 OR h.operation IN ('question_recorded','question_updated','publication_copy_approved')) AND ((h.entity_type='decision' AND h.entity_id=d.id AND h.operation IN ('proposed','published','edited','alternative_added','approved','rejected','deferred','superseded','publication_copy_approved')) OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=d.id) OR (h.entity_type='decision' AND h.entity_id=d.id AND h.operation IN ('question_recorded','question_updated') AND d.question_state IS NOT NULL))
		ON CONFLICT(source_history_id) DO NOTHING`).bind(decisionId,historyId,deliberationEnabled ? 1 : 0);
	const modelRevisionAfterHistory = (historyId: string) => db.prepare(`UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND EXISTS(SELECT 1 FROM architecture_history WHERE id=?)`).bind(historyId);

	const publicationCopyMatch = path.match(/^\/api\/architecture\/publication-copies\/([^/]+)$/);
	if (publicationCopyMatch) {
		const decisionId = decodeURIComponent(publicationCopyMatch[1]);
		if (!identity) return response({ error: "Forbidden" }, 403);
		const canMaintainCopy = await hooks.authorize(identity, "maintain").then(() => true, () => false);
		const canApproveCopy = await hooks.authorize(identity, "review").then(() => true, () => false);
		const loadSource = async () => {
			const [decision, alternatives] = await Promise.all([
				db.prepare("SELECT id,title,problem,decision_class AS decisionClass,conclusion,status,question_state AS questionState,revision FROM architecture_decisions WHERE id=? AND visibility='public'").bind(decisionId).first<any>(),
				db.prepare("SELECT id,title FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id").bind(decisionId).all<any>(),
			]);
			if (!decision) return null;
			const editorialSource = { id: decision.id, title: decision.title, problem: decision.problem, decisionClass: decision.decisionClass, conclusion: decision.conclusion ?? null, alternatives: alternatives.results };
			return { decision, alternatives: alternatives.results, editorialSource, source: { ...editorialSource, revision: Number(decision.revision) }, sourceSha256: await sha256Json(editorialSource) };
		};
		if (request.method === "GET") {
			if (!canMaintainCopy && !canApproveCopy) return response({ error: "Forbidden" }, 403);
			const current = await loadSource(); if (!current) return response({ error: "Decision not found" }, 404);
			const [saved, translationRow, audit] = await Promise.all([
				db.prepare("SELECT source_revision AS sourceRevision,source_sha256 AS sourceSha256,content_json AS contentJson,content_sha256 AS contentSha256,approval_state AS approvalState,updated_by AS updatedBy,reviewed_by AS reviewedBy,reviewed_at AS reviewedAt FROM discord_architecture_publication_copies WHERE decision_id=?").bind(decisionId).first<any>(),
				db.prepare("SELECT source_revision AS sourceRevision,source_content_sha256 AS sourceContentSha256,content_json AS contentJson,content_sha256 AS contentSha256,assessment_json AS assessmentJson,assessment_sha256 AS assessmentSha256 FROM discord_architecture_publication_translations WHERE decision_id=? AND locale='pt-BR'").bind(decisionId).first<any>(),
				db.prepare("SELECT h.action,h.source_revision AS sourceRevision,h.source_sha256 AS sourceSha256,h.content_sha256 AS contentSha256,h.authorization_reference AS authorizationReference,h.created_at AS createdAt,COALESCE(c.github_login,c.name,'Collaborator') AS actor FROM discord_architecture_publication_review_history h JOIN collaborators c ON c.id=h.actor_id WHERE h.decision_id=? ORDER BY h.rowid LIMIT 100").bind(decisionId).all<any>(),
			]);
			let copy: unknown = null; try { copy = saved ? JSON.parse(saved.contentJson) : null; } catch { /* invalid content is never exposed as approved */ }
			let translation: unknown = null, translationAssessment: any = null; try { translation = translationRow ? JSON.parse(translationRow.contentJson) : null; translationAssessment = translationRow ? JSON.parse(translationRow.assessmentJson) : null; } catch { /* invalid translation is never treated as current */ }
			const legacySourceStillMatches = saved ? await sha256Json({ ...current.editorialSource, revision: Number(saved.sourceRevision) }) === saved.sourceSha256 : false;
			const translationCurrent = Boolean(translationRow && translation && saved && translationRow.sourceContentSha256 === saved.contentSha256 && Number(translationRow.sourceRevision) === Number(saved.sourceRevision) && translationAssessmentMatches(translationAssessment,saved.contentSha256,translationRow.contentSha256));
			return response({ source: current.source, sourceSha256: current.sourceSha256, copy, translation, translationReview: translationRow ? { sourceRevision: translationRow.sourceRevision, sourceContentSha256: translationRow.sourceContentSha256, contentSha256: translationRow.contentSha256, assessment: translationAssessment, current: translationCurrent } : null, review: saved ? { sourceRevision: saved.sourceRevision, sourceSha256: saved.sourceSha256, contentSha256: saved.contentSha256, approvalState: saved.approvalState, updatedBy: saved.updatedBy, reviewedBy: saved.reviewedBy, reviewedAt: saved.reviewedAt, stale: saved.sourceSha256 !== current.sourceSha256 && !legacySourceStillMatches } : null, reviewHistory: audit.results });
		}
		if (request.method !== "PUT") return response({ error: "Method not allowed" }, 405);
		let body: any; try { body = await request.json(); } catch { return response({ error: "Invalid JSON" }, 400); }
		const action = body?.action;
		if (action !== "save" && action !== "approve") return response({ error: "action must be save or approve" }, 400);
		let authorizationReference = "";
		if (action === "approve") { try { authorizationReference = validText(body.authorizationReference, "authorizationReference", 500); } catch (error) { return response({ error: error instanceof Error ? error.message : "An authorization reference is required" }, 400); } }
		if (action === "save" ? !canMaintainCopy : !canApproveCopy) return response({ error: "Forbidden" }, 403);
		try {
			await hooks.requireWrite(request, identity);
			const current = await loadSource(); if (!current) return response({ error: "Decision not found" }, 404);
			const priorApproval = await db.prepare("SELECT source_revision AS sourceRevision,source_sha256 AS sourceSha256,content_sha256 AS contentSha256 FROM discord_architecture_publication_review_history WHERE decision_id=? AND action='approved' ORDER BY rowid DESC LIMIT 1").bind(decisionId).first<any>();
			const priorTranslation=await db.prepare("SELECT content_sha256 AS sha,json_extract(assessment_json,'$.kind') AS kind FROM discord_architecture_publication_translations WHERE decision_id=? AND locale='pt-BR'").bind(decisionId).first<{sha:string;kind:string}>();
			if (Number(body.sourceRevision) !== current.source.revision) return response({ error: "Official record changed; reload before saving or approving" }, 409);
			const input = body.copy;
			if (!isRecord(input)) return response({ error: "copy must be an object" }, 400);
			const title = validText(input.title, "title", 200), question = validText(input.question, "question", 2000), discussion = validText(input.discussion, "discussion", 4000, true), conclusion = validText(input.conclusion ?? "", "conclusion", 2000, true);
			if (!Array.isArray(input.alternatives) || input.alternatives.length > current.alternatives.length || input.alternatives.length > 20) return response({ error: "Discord alternatives must be a unique subset of the official alternatives" }, 400);
			const official = new Set(current.alternatives.map((item: any) => item.id)), seen = new Set<string>();
			const alternatives = input.alternatives.map((item: any) => {
				if (!isRecord(item) || typeof item.id !== "string" || !official.has(item.id) || seen.has(item.id)) throw new Error("Each English alternative must map to one official alternative");
				seen.add(item.id); return { id: item.id, title: validText(item.title, "alternative title", 200) };
			});
				const copy = { title, question, discussion, conclusion, alternatives }, translationInput = body.translation;
				if (!isRecord(translationInput) || !Array.isArray(translationInput.alternatives) || translationInput.alternatives.length !== alternatives.length) throw new Error("A Portuguese publication matching the English fields and alternative order is required");
				const translationAlternatives = translationInput.alternatives.map((item: any, index: number) => {
					if (!isRecord(item) || item.id !== alternatives[index]?.id) throw new Error("Portuguese alternatives must match the English alternatives in the same order");
					return { id: item.id, title: validText(item.title, "Portuguese alternative title", 200) };
				});
				const translation = { title: validText(translationInput.title, "Portuguese publication title", 200), question: validText(translationInput.question, "Portuguese publication question", 2000), discussion: validText(translationInput.discussion, "Portuguese discussion", 4000, true), conclusion: validText(translationInput.conclusion ?? "", "Portuguese conclusion", 2000, true), alternatives: translationAlternatives };
				if(action==="approve"&&current.decision.questionState==="closed"&&(!conclusion||!translation.conclusion))return response({error:"Approved conclusions in both languages are required for a closed question"},400);
				validatePortugueseDiscordEmbed(current.decision, copy, translation, current.decision.questionState === "open" || current.decision.questionState === "closed" ? current.decision.questionState : null);
				const copySha256 = await sha256Json(copy), translationSha256 = await sha256Json(translation), approved = action === "approve", eventId = randomId(), ts = epoch();
				const translationAssessment = approved ? { kind: "human_editorial_review", result: "equivalent", reviewerId: identity.collaboratorId, reviewedAt: ts, authorizationReference, sourceContentSha256: copySha256, translationContentSha256: translationSha256 } : { kind: "pending_human_editorial_review", result: "requires_review", sourceContentSha256: copySha256, translationContentSha256: translationSha256 };
				const translationAssessmentSha256 = await sha256Json(translationAssessment);
				const contentSha256 = copySha256;
			const refreshPublishedSnapshot = approved && (!priorApproval || priorApproval.sourceSha256 !== current.sourceSha256 || priorApproval.contentSha256 !== contentSha256 || priorTranslation?.sha !== translationSha256 || priorTranslation?.kind === "pending_human_editorial_review");
			const architecturalApproval=approved&&current.decision.questionState==="closed"
				?await currentDecisionApproval(db,decisionId,current.decision.conclusion):null;
			const staged=architecturalApproval&&conclusion&&translation.conclusion?stageDecisionApproval(db,{id:decisionId,historyId:architecturalApproval.id,
				revision:architecturalApproval.revision,sourceSha:current.sourceSha256,copySha:contentSha256,translationSha:translationSha256,
				copyJson:JSON.stringify(copy),translationJson:JSON.stringify(translation)}):null;
			const result = await db.batch([
				db.prepare(`INSERT INTO discord_architecture_publication_copies(decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
					ON CONFLICT(decision_id) DO UPDATE SET source_revision=excluded.source_revision,source_sha256=excluded.source_sha256,content_json=excluded.content_json,content_sha256=excluded.content_sha256,approval_state=excluded.approval_state,updated_by=excluded.updated_by,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,updated_at=excluded.updated_at`)
					.bind(decisionId, current.source.revision, current.sourceSha256, JSON.stringify(copy), contentSha256, approved ? "approved" : "draft", identity.collaboratorId, approved ? identity.collaboratorId : null, approved ? ts : null, ts, ts),
				db.prepare("INSERT INTO discord_architecture_publication_review_history(id,decision_id,action,source_revision,source_sha256,content_sha256,content_json,actor_id,created_at,authorization_reference) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(eventId, decisionId, approved ? "approved" : "draft_saved", current.source.revision, current.sourceSha256, contentSha256, JSON.stringify(copy), identity.collaboratorId, ts, authorizationReference),
				db.prepare(`INSERT INTO discord_architecture_publication_translations(decision_id,locale,source_revision,source_content_sha256,content_json,content_sha256,assessment_json,assessment_sha256) VALUES(?,'pt-BR',?,?,?,?,?,?)
					ON CONFLICT(decision_id,locale) DO UPDATE SET source_revision=excluded.source_revision,source_content_sha256=excluded.source_content_sha256,content_json=excluded.content_json,content_sha256=excluded.content_sha256,assessment_json=excluded.assessment_json,assessment_sha256=excluded.assessment_sha256`).bind(decisionId,current.source.revision,contentSha256,JSON.stringify(translation),translationSha256,JSON.stringify(translationAssessment),translationAssessmentSha256),
				...(approved ? [db.prepare("UPDATE discord_event_outbox SET status='pending',attempts=0,next_attempt_at=unixepoch(),last_error_code=NULL,publication_block_reason=NULL,updated_at=unixepoch() WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND status='blocked' AND (publication_block_reason='architecture_copy_not_reviewed' OR last_error_code IN ('architecture_approval_unverified','architecture_translation_not_reviewed') OR (last_error_code='destination_mismatch' AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=discord_event_outbox.entity_id AND d.visibility='public' AND d.status<>'draft' AND d.discord_topic_url IS NOT NULL)))").bind(decisionId)] : []),
				...(refreshPublishedSnapshot ? [db.prepare(`UPDATE discord_event_outbox SET aggregate_revision=CASE WHEN status IN ('pending','uncertain') THEN aggregate_revision ELSE (SELECT COALESCE(MAX(revision.aggregate_revision),0)+1 FROM discord_event_outbox revision WHERE revision.entity_type='decision' AND revision.entity_id=? AND revision.destination_key='discussions') END,status='pending',attempts=0,next_attempt_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_required=0,last_error_code=NULL,publication_block_reason=NULL,published_at=NULL,notification_required=CASE WHEN status IN ('pending','uncertain') THEN notification_required ELSE 0 END,snapshot_completed=0,notification_completed=CASE WHEN status IN ('pending','uncertain') THEN notification_completed ELSE 1 END,notification_reconcile_required=CASE WHEN status IN ('pending','uncertain') THEN notification_reconcile_required ELSE 0 END,updated_at=unixepoch()
					WHERE id=(SELECT refresh.id FROM discord_event_outbox refresh WHERE refresh.entity_type='decision' AND refresh.entity_id=? AND refresh.destination_key='discussions' AND refresh.status IN ('published','pending','uncertain') ORDER BY refresh.aggregate_revision DESC LIMIT 1)
					AND EXISTS(SELECT 1 FROM discord_entity_links link WHERE link.entity_type='decision' AND link.entity_id=? AND link.destination_key='discussions')`).bind(decisionId, decisionId, decisionId), db.prepare(`INSERT INTO discord_decision_topic_lifecycle(decision_id,publication_refresh_requested,updated_at)
					SELECT ?,1,unixepoch() WHERE EXISTS(SELECT 1 FROM discord_event_outbox active WHERE active.entity_type='decision' AND active.entity_id=? AND active.destination_key='discussions' AND active.status='processing')
					AND NOT EXISTS(SELECT 1 FROM discord_event_outbox refresh WHERE refresh.entity_type='decision' AND refresh.entity_id=? AND refresh.destination_key='discussions' AND refresh.status IN ('published','pending','uncertain'))
					ON CONFLICT(decision_id) DO UPDATE SET publication_refresh_requested=1,updated_at=unixepoch()`).bind(decisionId,decisionId,decisionId)] : []),
				...(staged?[staged]:[]),
			]);
			if ((result[0].meta.changes ?? 0) !== 1) return response({ error: "Copy could not be saved" }, 409);
				const resumedEvents = approved ? (result[3]?.meta.changes ?? 0) + (result[4]?.meta.changes ?? 0) + (result[5]?.meta.changes ?? 0) : 0;
				return response({ saved: true, approved, contentSha256, translationSha256, translationReview: approved ? "human_editorial_review" : "requires_review", resumedEvents });
		} catch (error) { if (/Forbidden|session|authoriz/i.test(error instanceof Error ? error.message : "")) return response({ error: "Forbidden" }, 403); return response({ error: error instanceof Error ? error.message : "Copy could not be saved" }, 400); }
	}

	// Formal proposals remain stored for history, but their write API is deliberately dormant.
	// The separate question index below is a small manual record, not a proposal workflow.
	if (!deliberationEnabled && (path === "/api/architecture/decisions" || path.startsWith("/api/architecture/decisions/") || path.includes("/comments"))) return response({ error: "Architectural deliberation is disabled" }, 410);
	if (path === "/api/architecture/questions" && request.method === "GET") {
		const canReview = identity ? await hooks.authorize(identity, "review").then(() => true, () => false) : false;
		return response({ questions: await readPublicArchitectureQuestions(db, canReview), permissions: { maintain: identity ? await hooks.authorize(identity, "maintain").then(() => true, () => false) : false, review: canReview } });
	}
	const publicQuestionMatch = path.match(/^\/api\/architecture\/questions\/([^/]+)$/);
	if (publicQuestionMatch && request.method === "GET") {
		const id = decodeURIComponent(publicQuestionMatch[1]);
		const canReview = identity ? await hooks.authorize(identity, "review").then(() => true, () => false) : false;
		const question = (await readPublicArchitectureQuestions(db, canReview)).find((item) => item.id === id);
		return question ? response({ question }) : response({ error: "Question not found" }, 404);
	}
	if (path === "/api/architecture/questions" && request.method === "POST") {
		let actor: ArchitectureSession; try { actor = await guard("maintain"); } catch { return response({ error: "Forbidden" }, 403); }
		try {
			const body = await request.json<any>(), title = validText(body.title, "title", 200), description = validText(body.description, "description", 1000), topic = validText(body.discordTopicUrl, "discordTopicUrl", 150, true);
			try { await hooks.authorize(actor, "review"); } catch { return response({ error: "A reviewer must approve the English Discord copy before a question can be made public" }, 403); }
			if (topic && !officialDiscordTopic(topic)) return response({ error: "A topic URL in the official RustKore Discord server is required" }, 400);
			const components = list(body.componentIds, "componentIds", 30), tasks = list(body.taskIds, "taskIds", 30), state = body.state ?? "open", conclusion = validText(body.conclusion ?? "", "conclusion", 1000, true);
			const primaryTheme = validQuestionTheme(body.primaryTheme), secondaryTheme = optionalQuestionTheme(body.secondaryTheme, primaryTheme);
			if (state !== "open" && state !== "closed") return response({ error: "state must be open or closed" }, 400);
			if (state === "closed" && !conclusion) return response({ error: "A conclusion is required to close a question" }, 400);
			const editorial = body.publicationCopy;
			if (!isRecord(editorial)) return response({ error: "An approved English publicationCopy is required before a question can become public" }, 400);
			const portugueseEditorial = body.publicationTranslation;
			if (!isRecord(portugueseEditorial)) return response({ error: "A reviewed Portuguese publicationTranslation is required before a question can become public" }, 400);
			const authorizationReference = validText(body.authorizationReference, "authorizationReference", 500);
			const id = `question-${randomId()}`;
			const copy = { title: validText(editorial.title, "publication title", 200), question: validText(editorial.question, "publication question", 2000), discussion: validText(editorial.discussion, "discussion prompt", 2000), conclusion: validText(editorial.conclusion ?? "", "publication conclusion", 2000, true), alternatives: [] as Array<{id:string;title:string}> };
			const translation = normalizeQuestionPublicationTranslation(portugueseEditorial, copy.alternatives);
			validatePortugueseDiscordEmbed({ id, status: state === "open" ? "discussion" : "applied" }, copy, translation, state);
			if (state === "closed" && !copy.conclusion) return response({ error: "An English conclusion is required before publishing a closed question" }, 400);
			if (state === "closed" && !translation.conclusion) return response({ error: "A reviewed Portuguese conclusion is required before publishing a closed question" }, 400);
			const check = await db.batch([
				db.prepare(`SELECT COUNT(*) AS count FROM architecture_elements WHERE archived_at IS NULL AND id IN (${components.map(() => "?").join(",") || "NULL"})`).bind(...components),
				db.prepare(`SELECT COUNT(*) AS count FROM tasks WHERE id IN (${tasks.map(() => "?").join(",") || "NULL"})`).bind(...tasks),
			]);
			if (Number((check[0].results?.[0] as any)?.count) !== components.length || Number((check[1].results?.[0] as any)?.count) !== tasks.length) return response({ error: "Unknown component or task" }, 400);
			const ts = epoch(), rev = 1, historyId = randomId(), sourceSha256 = await sha256Json({ id, title, problem: description, decisionClass: "C", conclusion: conclusion || null, alternatives: [] }), contentSha256 = await sha256Json(copy), translationSha256 = await sha256Json(translation), translationAssessment = { kind: "human_editorial_review", result: "equivalent", reviewerId: actor.collaboratorId, reviewedAt: ts, authorizationReference, sourceContentSha256: contentSha256, translationContentSha256: translationSha256 }, translationAssessmentSha256 = await sha256Json(translationAssessment), statements: D1PreparedStatement[] = [
				db.prepare(`INSERT INTO architecture_decisions(id,title,decision_class,problem,status,visibility,conclusion,revision,author_id,owner_id,created_at,updated_at,published_at,question_state,discord_topic_url) SELECT ?,?,'C',?,'discussion','public',?,?,?, ?,?,?,? ,?,? WHERE EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(id,title,description,conclusion || null,rev,actor.collaboratorId,actor.collaboratorId,ts,ts,ts,state,topic || null,actor.sessionHash,actor.collaboratorId),
				db.prepare(`INSERT INTO architecture_apply_assertions(decision_id,assertion_ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.revision=1 AND d.question_state=? AND d.author_id=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)) THEN 1 ELSE 0 END WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=?)`).bind(id,id,state,actor.collaboratorId,actor.sessionHash,actor.collaboratorId,id),
			];
			statements.push(db.prepare(`INSERT INTO architecture_question_discord_classification(decision_id,primary_theme,secondary_theme,updated_by,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND visibility='public')`).bind(id,primaryTheme,secondaryTheme,actor.collaboratorId,ts,id));
			for (const componentId of components) statements.push(db.prepare(`INSERT INTO architecture_decision_elements(decision_id,element_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL)`).bind(id,componentId,id,componentId));
			for (const taskId of tasks) statements.push(db.prepare(`INSERT INTO architecture_work_links(id,decision_id,task_id,link_kind,created_by) SELECT ?,?,?, 'tracks',? WHERE EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM tasks WHERE id=?)`).bind(randomId(),id,taskId,actor.collaboratorId,id,taskId));
			statements.push(db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) SELECT ?,'decision',?,?,?,?,?,?,?,'public' WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=?) AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?)`).bind(historyId,id,rev,actor.collaboratorId,"question_recorded","",JSON.stringify({title,description,state,conclusion:conclusion||null,discordTopicUrl:topic}),ts,id,id));
			statements.push(db.prepare(`INSERT INTO discord_architecture_publication_copies(decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,created_at,updated_at)
				SELECT ?,1,?,?,?,'approved',?,?,?, ?,? WHERE EXISTS(SELECT 1 FROM architecture_history WHERE id=? AND visibility='public')`).bind(id,sourceSha256,JSON.stringify(copy),contentSha256,actor.collaboratorId,actor.collaboratorId,ts,ts,ts,historyId));
			statements.push(db.prepare(`INSERT INTO discord_architecture_publication_translations(decision_id,locale,source_revision,source_content_sha256,content_json,content_sha256,assessment_json,assessment_sha256)
				SELECT ?,'pt-BR',1,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM discord_architecture_publication_copies WHERE decision_id=? AND approval_state='approved' AND content_sha256=?)`).bind(id,contentSha256,JSON.stringify(translation),translationSha256,JSON.stringify(translationAssessment),translationAssessmentSha256,id,contentSha256));
			statements.push(db.prepare("INSERT INTO discord_architecture_publication_review_history(id,decision_id,action,source_revision,source_sha256,content_sha256,content_json,actor_id,created_at,authorization_reference) SELECT ?,?,'approved',1,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM discord_architecture_publication_copies WHERE decision_id=? AND approval_state='approved')").bind(randomId(),id,sourceSha256,contentSha256,JSON.stringify(copy),actor.collaboratorId,ts,authorizationReference,id));
			if(state==="closed")statements.push(stageDecisionApproval(db,{id,historyId,revision:rev,sourceSha:sourceSha256,
				copySha:contentSha256,translationSha:translationSha256,copyJson:JSON.stringify(copy),translationJson:JSON.stringify(translation)}));
			statements.push(db.prepare(`UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND EXISTS(SELECT 1 FROM architecture_history WHERE id=?) AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(historyId,id,actor.sessionHash,actor.collaboratorId));
			statements.push(db.prepare(`UPDATE architecture_apply_assertions SET assertion_ok=CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) AND (SELECT COUNT(*) FROM architecture_decision_elements WHERE decision_id=?)=? AND (SELECT COUNT(*) FROM architecture_work_links WHERE decision_id=? AND link_kind='tracks')=? THEN 1 ELSE 0 END WHERE decision_id=?`).bind(actor.sessionHash,actor.collaboratorId,id,components.length,id,tasks.length,id));
			statements.push(db.prepare(`DELETE FROM architecture_apply_assertions WHERE decision_id=?`).bind(id));
			if (discordDeliveryEnabled) statements.push(architectureEventOutbox(historyId,id));
			try {
				const result = await db.batch(statements);
				if (result[0].meta.changes !== 1) return response({ error: "Write authorization expired" }, 403);
					return response({ id, revision: rev, primaryTheme, secondaryTheme, bilingualPublication: true }, 201);
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Question creation conflicted with an expired or changed authorization" }, 409);
				throw error;
			}
		} catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid question" }, 400); }
	}
	const questionMatch = path.match(/^\/api\/architecture\/questions\/([^/]+)$/);
	if (questionMatch && request.method === "PATCH") {
		let actor: ArchitectureSession; try { actor = await guard("maintain"); } catch { return response({ error: "Forbidden" }, 403); }
		try {
			const id = decodeURIComponent(questionMatch[1]), body = await request.json<any>(), expected = Number(body.expectedRevision);
			if (Object.prototype.hasOwnProperty.call(body, "visibility")) return response({ error: "Question visibility cannot be changed through this update path; private/public transitions need a separate privacy review" }, 409);
			if (!Number.isSafeInteger(expected) || expected < 1) return response({ error: "expectedRevision is required" }, 400);
			const title = validText(body.title, "title", 200), description = validText(body.description, "description", 1000), topic = validText(body.discordTopicUrl, "discordTopicUrl", 150, true);
			const existingClassification = await db.prepare("SELECT primary_theme AS primaryTheme,secondary_theme AS secondaryTheme FROM architecture_question_discord_classification WHERE decision_id=?").bind(id).first<any>();
			const primaryTheme = validQuestionTheme(body.primaryTheme ?? existingClassification?.primaryTheme), secondaryTheme = optionalQuestionTheme(body.secondaryTheme === undefined ? existingClassification?.secondaryTheme : body.secondaryTheme, primaryTheme);
			if (topic && !officialDiscordTopic(topic)) return response({ error: "A topic URL in the official RustKore Discord server is required" }, 400);
			const components = list(body.componentIds, "componentIds", 30), tasks = list(body.taskIds, "taskIds", 30), state = body.state, conclusion = validText(body.conclusion ?? "", "conclusion", 1000, true);
			if ((state !== "open" && state !== "closed") || (state === "closed" && !conclusion)) return response({ error: "Use open or closed; closing requires a conclusion" }, 400);
			const priorQuestion=await db.prepare("SELECT question_state AS state,conclusion,decision_class AS decisionClass FROM architecture_decisions WHERE id=? AND visibility='public'").bind(id).first<{state:string;conclusion:string|null;decisionClass:string}>();
			if(priorQuestion?.state==="closed"&&state==="closed"&&(priorQuestion.conclusion??"")!==conclusion)
				return response({error:"Reopen the question before approving a different architectural conclusion; edit publication copy for editorial corrections"},409);
			const check = await db.batch([
				db.prepare(`SELECT COUNT(*) AS count FROM architecture_elements WHERE archived_at IS NULL AND id IN (${components.map(() => "?").join(",") || "NULL"})`).bind(...components),
				db.prepare(`SELECT COUNT(*) AS count FROM tasks WHERE id IN (${tasks.map(() => "?").join(",") || "NULL"})`).bind(...tasks),
			]);
			if (Number((check[0].results?.[0] as any)?.count) !== components.length || Number((check[1].results?.[0] as any)?.count) !== tasks.length) return response({ error: "Unknown component or task" }, 400);
			const ts = epoch(), next = expected + 1, historyId = randomId(), statements: D1PreparedStatement[] = [
				db.prepare(`INSERT INTO architecture_apply_assertions(decision_id,assertion_ok) SELECT d.id,CASE WHEN d.revision=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN 1 ELSE 0 END FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND d.question_state IS NOT NULL`).bind(expected,actor.sessionHash,actor.collaboratorId,id),
				db.prepare(`UPDATE architecture_decision_translations SET source_revision=? WHERE decision_id=? AND locale='en' AND source_revision=? AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=? AND assertion_ok=1) AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.revision=? AND d.title=? AND d.problem=?)`).bind(next,id,expected,id,id,expected,title,description),
				db.prepare(`UPDATE architecture_decisions SET title=?,problem=?,question_state=?,discord_topic_url=?,conclusion=?,revision=revision+1,updated_at=? WHERE id=? AND visibility='public' AND question_state IS NOT NULL AND revision=? AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(title,description,state,topic||null,conclusion||null,ts,id,expected,id,actor.sessionHash,actor.collaboratorId),
				db.prepare(`UPDATE architecture_apply_assertions SET assertion_ok=CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN 1 ELSE 0 END WHERE decision_id=?`).bind(actor.sessionHash,actor.collaboratorId,id),
				db.prepare(`INSERT INTO architecture_question_discord_classification(decision_id,primary_theme,secondary_theme,updated_by,updated_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=? AND assertion_ok=1) ON CONFLICT(decision_id) DO UPDATE SET primary_theme=excluded.primary_theme,secondary_theme=excluded.secondary_theme,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).bind(id,primaryTheme,secondaryTheme,actor.collaboratorId,ts,id),
				db.prepare(`DELETE FROM architecture_decision_elements WHERE decision_id=? AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?)`).bind(id,id),
				db.prepare(`DELETE FROM architecture_work_links WHERE decision_id=? AND link_kind='tracks' AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?)`).bind(id,id),
			];
			for (const componentId of components) statements.push(db.prepare(`INSERT INTO architecture_decision_elements(decision_id,element_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL)`).bind(id,componentId,id,componentId));
			for (const taskId of tasks) statements.push(db.prepare(`INSERT INTO architecture_work_links(id,decision_id,task_id,link_kind,created_by) SELECT ?,?,?, 'tracks',? WHERE EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM tasks WHERE id=?)`).bind(randomId(),id,taskId,actor.collaboratorId,id,taskId));
			statements.push(db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) SELECT ?,'decision',?,?,?,?,?,?,?,'public' FROM architecture_decisions d WHERE d.id=? AND d.revision=? AND EXISTS(SELECT 1 FROM architecture_question_discord_classification c WHERE c.decision_id=d.id AND c.primary_theme=? AND c.secondary_theme IS ?) AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(historyId,id,next,actor.collaboratorId,"question_updated","",JSON.stringify({title,description,state,discordTopicUrl:topic,conclusion,primaryTheme,secondaryTheme}),ts,id,next,primaryTheme,secondaryTheme,id,actor.sessionHash,actor.collaboratorId));
			if(priorQuestion?.state==="open"&&state==="closed") {
				const alternatives=await db.prepare("SELECT id,title FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id").bind(id).all<{id:string;title:string}>();
				const sourceSha=await sha256Json({id,title,problem:description,decisionClass:priorQuestion.decisionClass,conclusion,alternatives:alternatives.results});
				const copies=await approvedDecisionCopies(db,{id,sourceSha256:sourceSha});
				if(copies)statements.push(stageDecisionApproval(db,{id,historyId,revision:next,sourceSha:copies.sourceSha,copySha:copies.copySha,
					translationSha:copies.translationSha,copyJson:copies.copyJson,translationJson:copies.translationJson}));
			}
			statements.push(db.prepare(`UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND EXISTS(SELECT 1 FROM architecture_history WHERE id=?) AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(historyId,id,actor.sessionHash,actor.collaboratorId));
			statements.push(db.prepare(`UPDATE architecture_apply_assertions SET assertion_ok=CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) AND (SELECT COUNT(*) FROM architecture_decision_elements WHERE decision_id=?)=? AND (SELECT COUNT(*) FROM architecture_work_links WHERE decision_id=? AND link_kind='tracks')=? THEN 1 ELSE 0 END WHERE decision_id=?`).bind(actor.sessionHash,actor.collaboratorId,id,components.length,id,tasks.length,id));
			statements.push(db.prepare(`DELETE FROM architecture_apply_assertions WHERE decision_id=?`).bind(id));
			if (discordDeliveryEnabled) statements.push(architectureEventOutbox(historyId,id));
			try {
				const result = await db.batch(statements);
				if (result[2].meta.changes !== 1) return response({ error: "Question changed or write authorization expired" }, 409);
					return response({ id, revision: next, primaryTheme, secondaryTheme });
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Question changed or write authorization expired" }, 409);
				throw error;
			}
		} catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid question" }, 400); }
	}

	if (path === "/api/architecture/model" && request.method === "GET") {
		const model = await readPublicArchitectureModel(db, identity?.collaboratorId ?? "", canReview);
		return response({ ...model, decisions: [], permissions: { maintain: identity ? await hooks.authorize(identity, "maintain").then(() => true, () => false) : false } });
	}
	if (path === "/api/architecture/decisions" && request.method === "GET") {
		const rows = await db.prepare(`SELECT d.id,d.title,d.decision_class AS class,d.problem AS question,d.motivation,d.recommendation,d.evidence_json,d.state_note,d.status,d.visibility,d.revision,(SELECT github_login FROM collaborators c WHERE c.id=d.author_id) AS author,(SELECT github_login FROM collaborators c WHERE c.id=d.owner_id) AS owner,d.conclusion,d.approved_alternative_id AS approvedAlternativeId,d.superseded_by AS supersededBy,d.created_at AS createdAt,d.updated_at AS updatedAt,d.decided_at AS decidedAt,
			(SELECT json_group_array(json_object('id',a.id,'name',a.title,'advantages',json(a.advantages_json),'disadvantages',json(a.disadvantages_json),'tradeoffs',json(a.tradeoffs_json))) FROM architecture_alternatives a WHERE a.decision_id=d.id) AS alternativesJson,
			(SELECT json_group_array(element_id) FROM architecture_decision_elements WHERE decision_id=d.id) AS elementIdsJson,
			(SELECT json_group_array(json_object('id',l.related_decision_id,'relation',l.relation)) FROM architecture_decision_links l JOIN architecture_decisions related_decision ON related_decision.id=l.related_decision_id WHERE l.decision_id=d.id AND (related_decision.visibility='public' OR related_decision.author_id=? OR ?=1)) AS relatedJson,
			(SELECT json_group_array(c.body) FROM architecture_comments c WHERE c.decision_id=d.id AND c.archived_at IS NULL AND (c.visibility='public' OR d.author_id=? OR ?=1)) AS commentsJson
			FROM architecture_decisions d WHERE d.question_state IS NULL AND (d.visibility='public' OR d.author_id=? OR ?=1) ORDER BY d.id`).bind(identity?.collaboratorId ?? "", canReview ? 1 : 0, identity?.collaboratorId ?? "", canReview ? 1 : 0, identity?.collaboratorId ?? "", canReview ? 1 : 0).all<any>();
		const decisions = rows.results.map((d: any) => ({ ...d, evidence: parse(d.evidence_json), alternatives: parse(d.alternativesJson), elementIds: parse(d.elementIdsJson), related: parse(d.relatedJson), commentCount: parse(d.commentsJson).length, state: d.state_note }));
		return response({ decisions, permissions: { authenticated: !!identity, collaborate: !!identity && await hooks.authorize(identity, "collaborate").then(() => true, () => false), review: canReview, maintain: !!identity && await hooks.authorize(identity, "maintain").then(() => true, () => false) } });
	}
const commentLifecycleMatch = path.match(/^\/api\/architecture\/decisions\/([^/]+)\/comments\/([^/]+)$/);
if (commentLifecycleMatch && (request.method === "PATCH" || request.method === "DELETE")) {
	const actor = await guard(request.method === "DELETE" && canReview ? "review" : "collaborate");
	const decisionId = decodeURIComponent(commentLifecycleMatch[1]), commentId = decodeURIComponent(commentLifecycleMatch[2]);
	const deleting = request.method === "DELETE";
	const current = await db.prepare(`SELECT c.body,c.author_id AS authorId,c.visibility,c.archived_at AS archivedAt,d.status AS decisionStatus,
		(SELECT COALESCE(MAX(h.revision),1) FROM architecture_comment_history h WHERE h.comment_id=c.id) AS revision
		FROM architecture_comments c JOIN architecture_decisions d ON d.id=c.decision_id WHERE c.id=? AND c.decision_id=?`).bind(commentId, decisionId).first<any>();
	if (!current || current.archivedAt !== null) return response({ error: "Comment not found" }, 404);
	if (!deleting && current.decisionStatus !== "discussion" && current.decisionStatus !== "draft") return response({ error: "Decision is closed" }, 409);
	if (current.visibility === "private" && current.authorId !== actor.collaboratorId && !canReview) return response({ error: "Comment not found" }, 404);
	const moderator = current.authorId !== actor.collaboratorId;
	if (moderator) {
		if (request.method !== "DELETE") return response({ error: "Only the comment author can edit this comment" }, 403);
		await hooks.authorize(actor, "review");
	}
	const body = await request.json<any>().catch(() => null);
	if (!body || !Number.isSafeInteger(Number(body.expectedRevision)) || Number(body.expectedRevision) !== Number(current.revision)) return response({ error: "Comment changed; reload before editing" }, 409);
	const nextRevision = Number(current.revision) + 1, timestamp = epoch(), historyId = randomId();
	const nextBody = deleting ? "[deleted]" : validText(body.body, "body", 4000);
	const result = await db.batch([
		db.prepare(`UPDATE architecture_comments SET body=?,edited_at=?,archived_at=CASE WHEN ?=1 THEN ? ELSE archived_at END
			WHERE id=? AND decision_id=? AND body=? AND archived_at IS NULL AND (SELECT COALESCE(MAX(h.revision),1) FROM architecture_comment_history h WHERE h.comment_id=architecture_comments.id)=?
			AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND (?=1 OR d.status IN ('draft','discussion')))
			AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL)`)
			.bind(nextBody, timestamp, deleting ? 1 : 0, timestamp, commentId, decisionId, current.body, Number(current.revision), decisionId, deleting ? 1 : 0, actor.sessionHash, actor.collaboratorId),
		db.prepare(`INSERT INTO architecture_comment_history(id,comment_id,revision,operation,actor_id,source,created_at)
			SELECT ?,?,?,?,?,'site',? WHERE changes()=1`).bind(historyId,commentId,nextRevision,deleting ? "deleted" : "edited",actor.collaboratorId,timestamp),
	]);
	if ((result[0]?.meta.changes ?? 0) !== 1 || (result[1]?.meta.changes ?? 0) !== 1) return response({ error: "Comment changed or write authorization expired" }, 409);
	return response({ ok: true, revision: nextRevision });
}
const commentResolveMatch = path.match(/^\/api\/architecture\/decisions\/([^/]+)\/comments\/([^/]+)\/resolve$/);
if (commentResolveMatch && request.method === "POST") {
	const actor = await guard("review");
	const body = (await request.json().catch(() => null)) as { resolved?: unknown } | null;
	if (!body || typeof body.resolved !== "boolean") return response({ error: "resolved must be a boolean" }, 400);
	const changed = await db.prepare(`UPDATE architecture_comments SET resolved_at=CASE WHEN ? THEN COALESCE(resolved_at, unixepoch()) ELSE NULL END WHERE id=? AND decision_id=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(body.resolved ? 1 : 0, decodeURIComponent(commentResolveMatch[2]), decodeURIComponent(commentResolveMatch[1]), actor.sessionHash, actor.collaboratorId).run();
	if (changed.meta.changes !== 1) return response({ error: "Comment not found" }, 404);
	return response({ ok: true });
}
const decisionMatch = path.match(/^\/api\/architecture\/decisions\/([^/]+)(?:\/(comments|alternatives|approve|apply|task|history|resolve))?$/);
	if (decisionMatch) {
		const decisionId = decodeURIComponent(decisionMatch[1]), action = decisionMatch[2];
		if (!action && request.method === "GET") {
			const d = await visibleDecision(decisionId); if (!d) return response({ error: "Decision not found" }, 404);
			const [alts, affected, related, comments, change, links] = await Promise.all([
				db.prepare(`SELECT id,title AS name,advantages_json,disadvantages_json,tradeoffs_json,position FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id`).bind(decisionId).all<any>(),
				db.prepare(`SELECT element_id AS id FROM architecture_decision_elements WHERE decision_id=?`).bind(decisionId).all<any>(),
				db.prepare(`SELECT l.related_decision_id AS id,l.relation FROM architecture_decision_links l JOIN architecture_decisions related_decision ON related_decision.id=l.related_decision_id WHERE l.decision_id=? AND (related_decision.visibility='public' OR related_decision.author_id=? OR ?=1)`).bind(decisionId, identity?.collaboratorId ?? "", canReview ? 1 : 0).all<any>(),
				db.prepare(`SELECT c.id,c.body,c.created_at AS createdAt,c.edited_at AS editedAt,c.kind AS kind,c.resolved_at AS resolvedAt,COALESCE(p.github_login,'Collaborator') AS author,
					CASE WHEN c.author_id=? THEN 1 ELSE 0 END AS canEdit,(SELECT COALESCE(MAX(h.revision),1) FROM architecture_comment_history h WHERE h.comment_id=c.id) AS revision
					FROM architecture_comments c JOIN architecture_decisions d ON d.id=c.decision_id LEFT JOIN collaborators p ON p.id=c.author_id
					WHERE c.decision_id=? AND c.archived_at IS NULL AND (c.visibility='public' OR d.author_id=? OR ?=1) ORDER BY c.created_at,c.id`).bind(identity?.collaboratorId ?? "",decisionId, identity?.collaboratorId ?? "", canReview ? 1 : 0).all<any>(),
				db.prepare(`SELECT changes_json,expected_model_revision,applied_at FROM architecture_changes WHERE decision_id=?`).bind(decisionId).first<any>(),
				db.prepare(`SELECT id,task_id,element_id,feature_id,link_kind FROM architecture_work_links WHERE decision_id=? ORDER BY created_at DESC`).bind(decisionId).all<any>(),
			]);
			return response({ decision: { ...publicDecisionFields(d), isAuthor: Boolean(identity && d.author_id === identity.collaboratorId), class: d.decision_class, question: d.problem, workflowStatus: d.status, state: d.state_note, evidence: parse(d.evidence_json), alternatives: alts.results.map((a: any) => ({ ...a, advantages: parse(a.advantages_json), disadvantages: parse(a.disadvantages_json), tradeoffs: parse(a.tradeoffs_json) })), elementIds: affected.results.map((x: any) => x.id), related: related.results, comments: comments.results, proposedChanges: change ? parse(change.changes_json) : null, expectedModelRevision: change?.expected_model_revision ?? null, appliedAt: change?.applied_at ?? null, tasks: links.results } });
		}
		if (action === "history" && request.method === "GET") {
			const d = await visibleDecision(decisionId); if (!d) return response({ error: "Decision not found" }, 404);
			const rows = await db.prepare(`SELECT h.revision,h.operation,h.reason,h.snapshot_json,h.created_at AS createdAt,COALESCE(c.github_login,'System') AS author FROM architecture_history h LEFT JOIN collaborators c ON c.id=h.actor_id JOIN architecture_decisions d ON d.id=h.entity_id WHERE h.entity_type='decision' AND h.entity_id=? AND (h.visibility='public' OR d.author_id=? OR ?=1) ORDER BY h.revision DESC,h.created_at DESC LIMIT 100`).bind(decisionId, identity?.collaboratorId ?? "", canReview ? 1 : 0).all<any>();
			return response({ history: rows.results.map((r: any) => ({ ...r, snapshot: parse(r.snapshot_json) })) });
		}
		if (action === "alternatives" && request.method === "POST") {
			const actor = await guard("collaborate"), d = await visibleDecision(decisionId);
			if (!d || d.status !== "discussion" || d.visibility !== "public") return response({ error: "Only a public discussion can accept new alternatives" }, 409);
			const body = await request.json<any>();
			if (Number(body.expectedRevision) !== d.revision) return response({ error: "Decision changed; reload before adding an alternative" }, 409);
			const title = validText(body.title, "title", 160), advantages = list(body.advantages, "advantages", 20), disadvantages = list(body.disadvantages, "disadvantages", 20), tradeoffs = list(body.tradeoffs, "tradeoffs", 20);
			const alternativeId = randomId(), eventId = randomId(), ts = epoch(), nextRevision = d.revision + 1;
			const statements = [
				db.prepare(`UPDATE architecture_decisions SET revision=revision+1,updated_at=? WHERE id=? AND status='discussion' AND visibility='public' AND revision=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(ts, decisionId, d.revision, actor.sessionHash, actor.collaboratorId),
				db.prepare(`INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position,created_by) SELECT ?,?,?,?,?,?,COALESCE((SELECT MAX(position)+1 FROM architecture_alternatives WHERE decision_id=?),0),? WHERE changes()=1 AND EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='discussion' AND visibility='public' AND revision=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(alternativeId, decisionId, title, JSON.stringify(advantages), JSON.stringify(disadvantages), JSON.stringify(tradeoffs), decisionId, actor.collaboratorId, decisionId, nextRevision, actor.sessionHash, actor.collaboratorId),
				db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,snapshot_json,created_at,visibility) VALUES(?,'decision',?,CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM architecture_alternatives WHERE id=? AND decision_id=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN ? ELSE NULL END,?,'alternative_added',?,?, 'public')`).bind(eventId, decisionId, alternativeId, decisionId, actor.sessionHash, actor.collaboratorId, nextRevision, actor.collaboratorId, JSON.stringify({ title, advantages, disadvantages, tradeoffs }), ts),
				...(discordDeliveryEnabled ? [architectureEventOutbox(eventId,decisionId)] : []),
			];
			try { await db.batch(statements); }
			catch (error) { if (isMutationConflict(error)) return response({ error: "Decision changed or write authorization expired" }, 409); throw error; }
			return response({ id: alternativeId, revision: nextRevision }, 201);
		}
		if (action === "comments" && request.method === "POST") {
			const actor = await guard("collaborate"), d = await visibleDecision(decisionId); if (!d || !["discussion", "draft"].includes(d.status)) return response({ error: "Decision is not open for discussion" }, 409);
			if (d.visibility === "private" && d.author_id !== actor.collaboratorId && !canReview) return response({ error: "Decision not found" }, 404);
			const body = await request.json<any>(), commentId = randomId(), content = validText(body.body, "body", 4000), kind = ["note", "question", "objection", "suggestion"].includes(body.kind) ? body.kind : "note";
			const result = await db.prepare(`INSERT INTO architecture_comments(id,decision_id,author_id,body,visibility,kind) SELECT ?,?,?,?,d.visibility,? FROM architecture_decisions d WHERE d.id=? AND d.status IN ('draft','discussion') AND d.revision=?
				AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`)
				.bind(commentId, decisionId, actor.collaboratorId, content, kind, decisionId, d.revision, actor.sessionHash, actor.collaboratorId).run();
			if (result.meta.changes !== 1) return response({ error: "Decision changed or write authorization expired" }, 409);
			return response({ id: commentId, body: content, kind }, 201);
		}
		if (action === "approve" && request.method === "POST") {
			const actor = await guard("review"), body = await request.json<any>(), d = await visibleDecision(decisionId);
			if (!d || d.status !== "discussion") return response({ error: "Only a discussion can be approved" }, 409);
			if (Number(body.expectedRevision) !== d.revision) return response({ error: "Decision changed; reload before approving" }, 409);
			const alternativeId = validText(body.alternativeId, "alternativeId", 100), alternative = await db.prepare(`SELECT id,title FROM architecture_alternatives WHERE id=? AND decision_id=?`).bind(alternativeId, decisionId).first<any>();
			if (!alternative) return response({ error: "Choose an alternative belonging to this decision" }, 400);
			const conclusion = validText(body.conclusion, "conclusion", 4000), changes = body.changes ?? { elements: [], relationships: [] };
			if (JSON.stringify(changes).length > 30000 || !Array.isArray(changes.elements) || !Array.isArray(changes.relationships)) return response({ error: "Architectural changes must contain bounded element and relationship lists" }, 400);
			try {
				const [modelElements, modelRelationships] = await Promise.all([
					db.prepare("SELECT id,kind,parent_id,revision,archived_at FROM architecture_elements").all<any>(),
					db.prepare("SELECT id,source_id,target_id,revision,archived_at FROM architecture_relationships").all<any>(),
				]);
				planChangeSet(changes, modelElements.results, modelRelationships.results);
			} catch (error) {
				return response({ error: error instanceof Error ? error.message : "Invalid architectural change set" }, 400);
			}
			const [alternatives, elements, related] = await Promise.all([
				db.prepare(`SELECT id,title,advantages_json,disadvantages_json,tradeoffs_json FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id`).bind(decisionId).all<any>(),
				db.prepare(`SELECT element_id AS id FROM architecture_decision_elements WHERE decision_id=? ORDER BY element_id`).bind(decisionId).all<any>(),
				db.prepare(`SELECT l.related_decision_id AS id,l.relation FROM architecture_decision_links l JOIN architecture_decisions related_decision ON related_decision.id=l.related_decision_id WHERE l.decision_id=? AND related_decision.visibility='public' ORDER BY l.related_decision_id`).bind(decisionId).all<any>(),
			]);
			const snapshot = { id: decisionId, title: d.title, class:d.decision_class, problem: d.problem, motivation: d.motivation, recommendation: d.recommendation, evidence:parse(d.evidence_json), elements:elements.results.map((row:any)=>row.id), related:related.results, alternativeId, selectedAlternative: alternative.title, conclusion, revision: d.revision, alternatives: alternatives.results.map((a: any) => ({ ...a, advantages: parse(a.advantages_json), disadvantages: parse(a.disadvantages_json), tradeoffs: parse(a.tradeoffs_json) })), changes };
			const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(snapshot))), contentHash = [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, "0")).join(""), ts = epoch(), eventId = randomId();
			let result: D1Result[];
			try { result = await db.batch([
				db.prepare(`UPDATE architecture_decisions SET status='approved',conclusion=?,approved_alternative_id=?,frozen_snapshot_json=?,content_hash=?,revision=revision+1,owner_id=?,decided_at=?,updated_at=? WHERE id=? AND status='discussion' AND visibility='public' AND revision=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(conclusion, alternativeId, JSON.stringify(snapshot), contentHash, actor.collaboratorId, ts, ts, decisionId, d.revision, actor.sessionHash, actor.collaboratorId),
				db.prepare(`INSERT INTO architecture_changes(decision_id,expected_model_revision,changes_json) SELECT ?,CAST((SELECT next_value-1 FROM architecture_sequences WHERE name='model_revision') AS INTEGER),? WHERE changes()=1 AND EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?) ON CONFLICT(decision_id) DO UPDATE SET expected_model_revision=excluded.expected_model_revision,changes_json=excluded.changes_json,applied_at=NULL,applied_by=NULL`).bind(decisionId, JSON.stringify(changes), decisionId, contentHash),
				db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'decision',?,CASE WHEN changes()=1 THEN ? ELSE NULL END,?,'approved',?,?,?,'public')`).bind(eventId, decisionId, d.revision + 1, actor.collaboratorId, `Selected ${alternative.title}: ${conclusion}`, JSON.stringify(snapshot), ts),
				...(discordDeliveryEnabled ? [architectureEventOutbox(eventId,decisionId)] : []),
			]); } catch (error) { if (isMutationConflict(error)) return response({ error: "Decision changed or approval authorization expired" }, 409); throw error; }
			if (result[0].meta.changes !== 1) return response({ error: "Decision changed or approval authorization expired" }, 409);
			return response({ approved: true, id: decisionId, contentHash });
		}
		if (action === "resolve" && request.method === "POST") {
			const actor = await guard("review"), body = await request.json<any>(), d = await visibleDecision(decisionId), next = body.status;
			if (!d || !["discussion", "deferred", "approved"].includes(d.status)) return response({ error: "This decision cannot change outcome" }, 409);
			if (Number(body.expectedRevision) !== d.revision) return response({ error: "Decision changed; reload before reviewing" }, 409);
			if (!["discussion", "rejected", "deferred", "superseded"].includes(next) || (d.status === "approved" && next !== "superseded") || (next === d.status && next !== "discussion")) return response({ error: "Unsupported decision transition" }, 400);
			let successor: string | null = null;
			if (next === "superseded") {
				successor = validText(body.supersededBy, "supersededBy", 100);
				const validSuccessor = await db.prepare(`SELECT id FROM architecture_decisions WHERE id=? AND visibility='public' AND status IN ('discussion','approved')`).bind(successor).first<any>();
				if (successor === decisionId || !validSuccessor) return response({ error: "A public successor decision is required" }, 400);
			}
			const conclusion = validText(body.conclusion, "conclusion", 4000), ts = epoch(), eventId = randomId(), nextRevision = d.revision + 1;
			const snapshot = { status: next, supersededBy: successor, reason: conclusion, retainedApprovalHash: d.status === "approved" ? d.content_hash : null };
			const statements = [
				db.prepare(`UPDATE architecture_decisions SET status=?,conclusion=CASE WHEN status='approved' THEN conclusion ELSE ? END,superseded_by=?,revision=revision+1,owner_id=CASE WHEN status='approved' THEN owner_id ELSE ? END,decided_at=CASE WHEN status='approved' THEN decided_at ELSE ? END,updated_at=? WHERE id=? AND revision=? AND status IN ('discussion','deferred','approved') AND (status<>'approved' OR ?='superseded') AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(next, conclusion, successor, actor.collaboratorId, ts, ts, decisionId, d.revision, next, actor.sessionHash, actor.collaboratorId),
				db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) SELECT ?, 'decision', d.id, CASE WHEN changes()=1 AND d.revision=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN d.revision ELSE NULL END, ?, ?, ?, ?, ?, d.visibility FROM architecture_decisions d WHERE d.id=?`).bind(eventId, nextRevision, actor.sessionHash, actor.collaboratorId, actor.collaboratorId, next, conclusion, JSON.stringify(snapshot), ts, decisionId),
				...(discordDeliveryEnabled ? [architectureEventOutbox(eventId,decisionId)] : []),
				db.prepare(`INSERT OR IGNORE INTO architecture_decision_links(decision_id,related_decision_id,relation) SELECT ?,?,'supersedes' WHERE ?='superseded' AND EXISTS(SELECT 1 FROM architecture_history WHERE id=?)`).bind(successor ?? decisionId, decisionId, next, eventId),
			];
			let result: D1Result[];
			try { result = await db.batch(statements); }
			catch (error) { if (isMutationConflict(error)) return response({ error: "Decision changed or write authorization expired" }, 409); throw error; }
			if (result[0].meta.changes !== 1 || result[1].meta.changes !== 1) return response({ error: "Decision changed or review history could not be recorded" }, 409);
			return response({ status: next, supersededBy: successor });
		}
		if (action === "apply" && request.method === "POST") {
			const actor = await guard("maintain");
			const d = await visibleDecision(decisionId);
			if (!d || d.status !== "approved") return response({ error: "Only an approved decision can update the architecture" }, 409);
			const changes = await db.prepare("SELECT * FROM architecture_changes WHERE decision_id=?").bind(decisionId).first<any>();
			if (!changes || changes.applied_at) return response({ error: changes ? "Architectural changes are already applied" : "No approved changes are available" }, 409);
			const body = await request.json<any>();
			const modelRevision = Number(body.expectedModelRevision);
			if (modelRevision !== changes.expected_model_revision) return response({ error: "Architecture changed; reload the preview before applying" }, 409);

			let patch: any, plan: ReturnType<typeof planChangeSet>;
			try {
				patch = parse(changes.changes_json, null);
				const approvedSnapshot = parse(d.frozen_snapshot_json, null);
				const approvalDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(d.frozen_snapshot_json ?? "")));
				const approvalHash = [...new Uint8Array(approvalDigest)].map((value) => value.toString(16).padStart(2, "0")).join("");
				if (!approvedSnapshot || approvalHash !== d.content_hash || JSON.stringify(approvedSnapshot.changes) !== changes.changes_json) return response({ error: "Stored architectural changes no longer match the approved snapshot" }, 409);
				const [elements, relationships] = await Promise.all([
					db.prepare("SELECT id,kind,parent_id,revision,archived_at FROM architecture_elements").all<any>(),
					db.prepare("SELECT id,source_id,target_id,revision,archived_at FROM architecture_relationships").all<any>(),
				]);
				plan = planChangeSet(patch, elements.results, relationships.results);
			} catch (error) {
				return response({ error: error instanceof Error ? error.message : "Invalid architectural change set" }, 400);
			}

			const ts = epoch();
			const statements: D1PreparedStatement[] = [
				db.prepare("DELETE FROM architecture_apply_assertions WHERE decision_id=?").bind(decisionId),
				db.prepare("INSERT INTO architecture_apply_assertions(decision_id,assertion_ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?) AND EXISTS(SELECT 1 FROM architecture_changes WHERE decision_id=? AND applied_at IS NULL AND expected_model_revision=?) AND EXISTS(SELECT 1 FROM architecture_sequences WHERE name='model_revision' AND next_value=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN 1 ELSE 0 END").bind(decisionId, decisionId, d.content_hash, decisionId, modelRevision, modelRevision + 1, actor.sessionHash, actor.collaboratorId),
			];
			const recordMutation = (entityType: "element" | "relationship", entityId: string, revision: number, operation: string, reason: string, snapshot: unknown) => {
				statements.push(db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,?,?,CASE WHEN changes()=1 AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN ? ELSE NULL END,?,?,?,?,?,'public')")
					.bind(randomId(), entityType, entityId, actor.sessionHash, actor.collaboratorId, revision, actor.collaboratorId, operation, reason, JSON.stringify(snapshot), ts));
			};
			const guarded = (sql: string) => sql + " AND EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?)";
			const decisionGuard = [decisionId, d.content_hash];
			const additions = plan.elementOps.filter((entry: any) => entry.op === "add");
			const depth = (elementId: string): number => {
				let value = plan.elements.get(elementId), count = 0;
				while (value?.parentId) { count++; value = plan.elements.get(value.parentId); if (count > 10) break; }
				return count;
			};
			additions.sort((a: any, b: any) => depth(a.element.id) - depth(b.element.id));

			for (const change of additions) {
				const e = change.element;
				statements.push(db.prepare("INSERT INTO architecture_elements(id,name,kind,parent_id,display_order,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,created_by,updated_by) SELECT ?,?,?,?,COALESCE(?,(SELECT COALESCE(MAX(display_order)+100,0) FROM architecture_elements WHERE parent_id IS ? AND archived_at IS NULL)),?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?)")
					.bind(e.id, e.name, e.kind, e.parentId, e.displayOrder, e.parentId, e.description, JSON.stringify(e.responsibilities), JSON.stringify(e.boundaries), JSON.stringify(e.contracts), e.definitionState, e.implementationState, actor.collaboratorId, actor.collaboratorId, decisionId, d.content_hash));
				recordMutation("element", e.id, 1, "introduced_by_decision", decisionId, e);
			}
			for (const change of plan.elementOps.filter((entry: any) => entry.op === "update")) {
				const sets: string[] = [], values: unknown[] = [], patchFields: Record<string, string> = {
					name: "name", description: "description", responsibilities: "responsibilities_json", boundaries: "boundaries_json",
					contracts: "contracts_json", definitionState: "definition_state", implementationState: "implementation_state", displayOrder: "display_order",
				};
				for (const [key, value] of Object.entries(change.patch)) {
					const column = patchFields[key];
					sets.push(column + "=?");
					values.push(["responsibilities", "boundaries", "contracts"].includes(key) ? JSON.stringify(value) : value);
				}
				sets.push("revision=revision+1", "updated_at=?", "updated_by=?");
				values.push(ts, actor.collaboratorId, change.id, change.revision, ...decisionGuard);
				statements.push(db.prepare(guarded("UPDATE architecture_elements SET " + sets.join(",") + " WHERE id=? AND revision=? AND archived_at IS NULL")).bind(...values));
				recordMutation("element", change.id, change.revision + 1, "changed_by_decision", decisionId, change.patch);
			}

			for (const change of plan.relationshipOps) {
				if (change.op === "add") {
					const r = change.relationship;
					statements.push(db.prepare("INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state,created_by) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?)")
						.bind(r.id, r.sourceId, r.targetId, r.kind, r.stage, r.purpose, r.meaning, r.definitionState, actor.collaboratorId, decisionId, d.content_hash));
					recordMutation("relationship", r.id, 1, "introduced_by_decision", decisionId, r);
				} else if (change.op === "update") {
					const columns: Record<string, string> = { kind: "kind", stage: "stage", purpose: "purpose", meaning: "meaning", definitionState: "definition_state" };
					const sets: string[] = [], values: unknown[] = [];
					for (const [key, value] of Object.entries(change.patch)) { sets.push(columns[key] + "=?"); values.push(value); }
					sets.push("revision=revision+1");
					values.push(change.id, change.revision, ...decisionGuard);
					statements.push(db.prepare(guarded("UPDATE architecture_relationships SET " + sets.join(",") + " WHERE id=? AND revision=? AND archived_at IS NULL")).bind(...values));
					recordMutation("relationship", change.id, change.revision + 1, "changed_by_decision", decisionId, change.patch);
				} else {
					statements.push(db.prepare(guarded("UPDATE architecture_relationships SET archived_at=?,revision=revision+1 WHERE id=? AND revision=? AND archived_at IS NULL")).bind(ts, change.id, change.revision, ...decisionGuard));
					recordMutation("relationship", change.id, change.revision + 1, "archived_by_decision", decisionId, {});
				}
			}
			const elementArchives = plan.elementOps.filter((entry: any) => entry.op === "archive").sort((a: any, b: any) => depth(b.id) - depth(a.id));
			for (const change of elementArchives) {
				statements.push(db.prepare(guarded("UPDATE architecture_elements SET archived_at=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM architecture_elements child WHERE child.parent_id=architecture_elements.id AND child.archived_at IS NULL) AND NOT EXISTS(SELECT 1 FROM architecture_relationships r WHERE (r.source_id=architecture_elements.id OR r.target_id=architecture_elements.id) AND r.archived_at IS NULL)"))
					.bind(ts, ts, actor.collaboratorId, change.id, change.revision, ...decisionGuard));
				recordMutation("element", change.id, change.revision + 1, "archived_by_decision", decisionId, {});
			}

			const applyIndex = statements.length;
			statements.push(db.prepare("UPDATE architecture_changes SET applied_at=?,applied_by=? WHERE decision_id=? AND applied_at IS NULL AND expected_model_revision=? AND EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND status='approved' AND content_hash=?) AND EXISTS(SELECT 1 FROM architecture_apply_assertions WHERE decision_id=?)").bind(ts, actor.collaboratorId, decisionId, modelRevision, decisionId, d.content_hash, decisionId));
			statements.push(db.prepare("UPDATE architecture_apply_assertions SET assertion_ok=CASE WHEN changes()=1 THEN 1 ELSE 0 END WHERE decision_id=?").bind(decisionId));
			statements.push(db.prepare("UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND next_value=?").bind(modelRevision + 1));
			const appliedEventId = randomId();
			statements.push(db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) VALUES(?,'model','architecture',CASE WHEN changes()=1 THEN ? ELSE NULL END,?,'applied_decision',?,?,?,'public')")
				.bind(appliedEventId, modelRevision + 1, actor.collaboratorId, decisionId, JSON.stringify({ decisionId, changes: patch }), ts));
			if(discordDeliveryEnabled)statements.push(architectureEventOutbox(appliedEventId,decisionId));
			statements.push(db.prepare("DELETE FROM architecture_apply_assertions WHERE decision_id=?").bind(decisionId));

			try {
				const result = await db.batch(statements);
				if (result[applyIndex]?.meta.changes !== 1) return response({ error: "Architecture changed or approved snapshot no longer matches" }, 409);
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Architecture changed or an approved operation could not be applied" }, 409);
				throw error;
			}
			return response({ applied: true, decisionId, modelRevision: modelRevision + 1 });
		}
		if (action === "task" && request.method === "POST") {
			const actor = await guard("maintain"), d=await visibleDecision(decisionId); if(!d||d.status!=="approved")return response({error:"An approved decision is required to create a task"},409);
			const prior=await db.prepare(`SELECT task_id AS taskId FROM architecture_work_links WHERE decision_id=? AND link_kind='implements' ORDER BY created_at DESC LIMIT 1`).bind(decisionId).first<any>();if(prior)return response({error:"This decision already links to a task",taskId:prior.taskId},409);
			const body=await request.json<any>(),task=await hooks.createTask({title:validText(body.title,"title",200),module:validText(body.module??"Architecture","module",100),description:validText(body.description,"description",4000),acceptanceCriteria:validText(body.acceptanceCriteria,"acceptanceCriteria",4000),priority:Number.isInteger(body.priority)?body.priority:50,complexity:body.complexity??"medium",dependencies:[]},actor,decisionId);
			return response({taskId:task.id,title:task.title},201);
		}
		if (!action && request.method === "PATCH") {
			const actor = await guard("collaborate"), d = await visibleDecision(decisionId);
			if (!d || !["draft", "discussion"].includes(d.status)) return response({ error: "Only an open proposal can be edited" }, 409);
			if (d.author_id !== actor.collaboratorId && !canReview) return response({ error: "Only the proposal author or an authorized reviewer can edit its content" }, 403);
			const body = await request.json<any>();
			if (Number(body.expectedRevision) !== d.revision) return response({ error: "Decision changed; reload before editing" }, 409);
			const allowed = new Set(["title", "problem", "motivation", "recommendation", "evidence", "visibility", "status", "reason"]);
			if (Object.keys(body).some((key) => key !== "expectedRevision" && !allowed.has(key))) return response({ error: "Unsupported decision field" }, 400);
			if (body.status !== undefined && !(d.status === "draft" && body.status === "discussion")) return response({ error: "Drafts may only be published for discussion" }, 400);
			if (body.visibility !== undefined && body.visibility !== "public") return response({ error: "visibility must be public when publishing a draft" }, 400);
			if (body.visibility === "public" && !(d.status === "draft" && body.status === "discussion")) return response({ error: "A draft must be explicitly published to change visibility" }, 400);
			const updates: string[] = [], values: unknown[] = [];
			for (const [key, column, max] of [["title", "title", 200], ["problem", "problem", 4000], ["motivation", "motivation", 4000], ["recommendation", "recommendation", 4000]] as const) {
				if (body[key] !== undefined) { updates.push(`${column}=?`); values.push(validText(body[key], key, max)); }
			}
			if (body.evidence !== undefined) { updates.push("evidence_json=?"); values.push(JSON.stringify(list(body.evidence, "evidence", 40))); }
			const publishing = d.status === "draft" && body.status === "discussion";
			if (publishing) { updates.push("status='discussion'", "visibility='public'", "published_at=?"); values.push(epoch()); }
			if (!updates.length) return response({ error: "Provide proposal changes or explicitly publish the draft" }, 400);
			updates.push("revision=revision+1", "updated_at=?");
			values.push(epoch(), decisionId, d.revision, actor.collaboratorId, canReview ? 1 : 0, actor.sessionHash, actor.collaboratorId);
			const nextRevision = d.revision + 1, operation = publishing ? "published" : "edited", reason = validText(body.reason ?? "", "reason", 1000, true), eventId = randomId(), snapshot = JSON.stringify(body), eventAt = epoch();
			const statements = [
				db.prepare(`UPDATE architecture_decisions SET ${updates.join(",")} WHERE id=? AND revision=? AND status IN ('draft','discussion') AND (author_id=? OR ?=1) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(...values),
				db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) SELECT ?, 'decision', d.id, CASE WHEN changes()=1 AND d.revision=? AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL) THEN d.revision ELSE NULL END, ?, ?, ?, ?, ?, d.visibility FROM architecture_decisions d WHERE d.id=?`).bind(eventId, nextRevision, actor.sessionHash, actor.collaboratorId, actor.collaboratorId, operation, reason, snapshot, eventAt, decisionId),
				...(discordDeliveryEnabled && (publishing || d.visibility === "public") ? [architectureEventOutbox(eventId,decisionId)] : []),
			];
			let result: D1Result[];
			try { result = await db.batch(statements); }
			catch (error) { if (isMutationConflict(error)) return response({ error: "Decision changed or edit authorization expired" }, 409); throw error; }
			if (result[0].meta.changes !== 1 || result[1].meta.changes !== 1) return response({ error: "Decision changed or edit history could not be recorded" }, 409);
			return response({ updated: true, revision: nextRevision, visibility: publishing ? "public" : d.visibility });
		}
		return response({ error: "Not found" }, 404);
	}
	if (path === "/api/architecture/decisions" && request.method === "POST") {
		const actor=await guard("collaborate"),body=await request.json<any>(),visibility=body.visibility===undefined?"private":body.visibility;
		if(!["private","public"].includes(visibility))return response({error:"visibility must be private or public"},400);
		const title=validText(body.title,"title",200),problem=validText(body.problem,"problem",4000),motivation=validText(body.motivation??"","motivation",4000,true),recommendation=validText(body.recommendation??"","recommendation",4000,true),evidence=list(body.evidence,"evidence",40),status=visibility==="private"?"draft":"discussion",alternatives=Array.isArray(body.alternatives)?body.alternatives:[];
		if(alternatives.length>20) return response({error:"A decision can have up to 20 alternatives"},400);
		if(!/^(?:[A-D](?:\/[A-D])*)$/.test(body.class??"C"))return response({error:"class must use A, B, C, D or a combined class"},400);
		const decisionId=`decision-${randomId()}`,ts=epoch(), statements:D1PreparedStatement[]=[];
		statements.push(db.prepare(`INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,status,visibility,author_id,owner_id,created_at,updated_at,published_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?='public' THEN ? ELSE NULL END WHERE EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(decisionId,title,body.class??"C",problem,motivation,recommendation,JSON.stringify(evidence),status,visibility,actor.collaboratorId,actor.collaboratorId,ts,ts,visibility,ts,actor.sessionHash,actor.collaboratorId));
		const ids=list(body.elementIds,"elementIds",50);for(const elementId of ids)statements.push(db.prepare(`INSERT INTO architecture_decision_elements(decision_id,element_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=?) AND EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL)`).bind(decisionId,elementId,decisionId,elementId));
		for(const [position,a] of alternatives.entries()){const altTitle=validText(a.title??a.name,"alternative title",160);statements.push(db.prepare(`INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position,created_by) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_decisions WHERE id=?)`).bind(randomId(),decisionId,altTitle,JSON.stringify(list(a.advantages,"advantages",20)),JSON.stringify(list(a.disadvantages,"disadvantages",20)),JSON.stringify(list(a.tradeoffs,"tradeoffs",20)),position,actor.collaboratorId,decisionId));}
		const historyId=randomId();statements.push(decisionCreationHistory(historyId,decisionId,actor,status==="draft"?"created_private_draft":"proposed",{title,problem,visibility,alternatives},ts));if(visibility==="public"&&discordDeliveryEnabled)statements.push(architectureEventOutbox(historyId,decisionId));let result:D1Result[];try{result=await db.batch(statements);}catch(error){if(isMutationConflict(error))return response({error:"Decision changed or write authorization expired"},409);throw error;}if(result[0].meta.changes!==1||result.at(-1)?.meta.changes!==1)return response({error:"Decision changed or write authorization expired"},409);return response({id:decisionId,status,visibility},201);
	}
	if (path === "/api/architecture/elements" && request.method === "POST") {
		const actor=await guard("maintain"),b=await request.json<any>(),elementId=validText(b.id??randomId(),"id",100),name=validText(b.name,"name",160),kind=validText(b.type,"type",30);if(!["softwareSystem","person","externalSystem","container","component","dataStore"].includes(kind))return response({error:"Unsupported element type"},400);const parentId=b.parentId==null?null:validText(b.parentId,"parentId",100),parentKind=kind==="container"||kind==="dataStore"?"softwareSystem":kind==="component"?"container":null;if(parentKind&&!parentId)return response({error:"This C4 type requires a parent"},400);if(!parentKind&&parentId)return response({error:"This C4 type must be a top-level element"},400);
		const statements=[db.prepare(`INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,created_by,updated_by,display_order) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(display_order)+100,0) FROM architecture_elements WHERE parent_id IS ? AND archived_at IS NULL) WHERE (? IS NULL OR EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND kind=? AND archived_at IS NULL)) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(elementId,name,kind,parentId,validText(b.description??"New architectural element","description",4000,true),JSON.stringify(list(b.responsibilities,"responsibilities")),JSON.stringify(list(b.boundaries,"boundaries")),JSON.stringify(list(b.contracts,"contracts")),b.definitionState??"proposed",b.implementationState??"not_implemented",actor.collaboratorId,actor.collaboratorId,parentId,parentId,parentId,parentKind,actor.sessionHash,actor.collaboratorId),db.prepare(`UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND created_by=?)`).bind(elementId,actor.collaboratorId),db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,snapshot_json) SELECT ?, 'element', id, revision, ?, 'created', ? FROM architecture_elements WHERE id=? AND created_by=?`).bind(randomId(),actor.collaboratorId,JSON.stringify(b),elementId,actor.collaboratorId)];const result=await db.batch(statements);if(result[0].meta.changes!==1)return response({error:"Parent not found or write authorization expired"},409);return response({id:elementId,revision:1},201);
	}
	const elementMatch=path.match(/^\/api\/architecture\/elements\/([^/]+)(?:\/(evidence|history))?$/);
	if(elementMatch){const elementId=decodeURIComponent(elementMatch[1]),action=elementMatch[2];if(action==="history"&&request.method==="GET"){const rows=await db.prepare(`SELECT h.revision,h.operation,h.reason,h.snapshot_json,h.created_at AS createdAt,COALESCE(c.github_login,'System') AS author FROM architecture_history h LEFT JOIN collaborators c ON c.id=h.actor_id WHERE h.entity_type='element' AND h.entity_id=? ORDER BY h.revision DESC LIMIT 100`).bind(elementId).all<any>();return response({history:rows.results.map((row:any)=>({...row,snapshot:parse(row.snapshot_json)}))});}
		if (action === "evidence" && request.method === "POST") {
			const actor = await guard("maintain"), body = await request.json<any>();
			const label = validText(body.label, "label", 160), description = validText(body.description ?? "", "description", 2000, true), urlValue = validText(body.url, "url", 1000);
			let parsedUrl: URL;
			try { parsedUrl = new URL(urlValue); } catch { return response({ error: "url must be a valid HTTPS link" }, 400); }
			if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) return response({ error: "Evidence links must use HTTPS" }, 400);
			const stateValue = body.implementationState ?? "in_progress";
			if (!["not_implemented", "in_progress", "implemented", "unknown"].includes(stateValue)) return response({ error: "Unsupported implementation state" }, 400);
			const evidenceId = randomId(), current = await db.prepare("SELECT revision FROM architecture_elements WHERE id=? AND archived_at IS NULL").bind(elementId).first<any>();
			if (!current) return response({ error: "Element not found" }, 404);
			const ts = epoch(), event = historyAfterMutation("element", elementId, current.revision + 1, actor, "implementation_evidence_added", description, { evidenceId, label, url: urlValue, description });
			const statements = [
				db.prepare("INSERT INTO architecture_evidence(id,element_id,task_id,label,url,description,created_by,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND revision=? AND archived_at IS NULL) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)").bind(evidenceId, elementId, body.taskId ?? null, label, urlValue, description, actor.collaboratorId, ts, elementId, current.revision, actor.sessionHash, actor.collaboratorId),
				db.prepare("UPDATE architecture_elements SET implementation_state=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND revision=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM architecture_evidence WHERE id=? AND created_by=?) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)").bind(stateValue, actor.collaboratorId, ts, elementId, current.revision, evidenceId, actor.collaboratorId, actor.sessionHash, actor.collaboratorId),
				event.statement,
				modelRevisionAfterHistory(event.id),
			];
			try {
				const result = await db.batch(statements);
				if (result[0].meta.changes !== 1 || result[1].meta.changes !== 1 || result[3].meta.changes !== 1) return response({ error: "Element changed while recording evidence" }, 409);
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Element changed or write authorization expired" }, 409);
				throw error;
			}
			return response({ id: evidenceId, implementationState: stateValue }, 201);
		}
		if (!action && request.method === "PATCH") {
			const actor = await guard("maintain"), body = await request.json<any>(), current = await db.prepare("SELECT * FROM architecture_elements WHERE id=? AND archived_at IS NULL").bind(elementId).first<any>();
			if (!current) return response({ error: "Element not found" }, 404);
			if (Number(body.expectedRevision) !== current.revision) return response({ error: "Element changed; reload before editing" }, 409);
			const allowed = new Set(["name", "description", "responsibilities", "boundaries", "contracts", "definitionState", "implementationState", "displayOrder", "archived"]);
			if (Object.keys(body).some((key) => key !== "expectedRevision" && key !== "reason" && !allowed.has(key))) return response({ error: "Unsupported element field" }, 400);
			const updates: string[] = [], values: unknown[] = [];
			for (const [key, column, max] of [["name", "name", 160], ["description", "description", 4000], ["definitionState", "definition_state", 30], ["implementationState", "implementation_state", 30]] as const) {
				if (body[key] === undefined) continue;
				const value = validText(body[key], key, max);
				if (key === "definitionState" && !definitionStates.includes(value)) return response({ error: "Unsupported definition state" }, 400);
				if (key === "implementationState" && !implementationStates.includes(value)) return response({ error: "Unsupported implementation state" }, 400);
				updates.push(column + "=?"); values.push(value);
			}
			if (body.displayOrder !== undefined) {
				if (!Number.isSafeInteger(body.displayOrder) || Math.abs(body.displayOrder) > 1_000_000_000) return response({ error: "displayOrder must be a bounded integer" }, 400);
				updates.push("display_order=?"); values.push(body.displayOrder);
			}
			for (const [key, column] of [["responsibilities", "responsibilities_json"], ["boundaries", "boundaries_json"], ["contracts", "contracts_json"]] as const) {
				if (body[key] !== undefined) { updates.push(column + "=?"); values.push(JSON.stringify(list(body[key], key))); }
			}
			if (body.archived === true) { updates.push("archived_at=?"); values.push(epoch()); }
			if (!updates.length) return response({ error: "Provide fields to update" }, 400);
			const ts = epoch(), operation = body.archived === true ? "archived" : body.displayOrder !== undefined ? "reordered" : "edited";
			updates.push("revision=revision+1", "updated_at=?", "updated_by=?");
			values.push(ts, actor.collaboratorId, elementId, current.revision, body.archived === true ? 1 : 0, actor.sessionHash, actor.collaboratorId);
			const event = historyAfterMutation("element", elementId, current.revision + 1, actor, operation, validText(body.reason ?? "", "reason", 1000, true), body);
			const statements = [
				db.prepare("UPDATE architecture_elements SET " + updates.join(",") + " WHERE id=? AND revision=? AND archived_at IS NULL AND (?=0 OR (NOT EXISTS(SELECT 1 FROM architecture_elements child WHERE child.parent_id=architecture_elements.id AND child.archived_at IS NULL) AND NOT EXISTS(SELECT 1 FROM architecture_relationships r WHERE (r.source_id=architecture_elements.id OR r.target_id=architecture_elements.id) AND r.archived_at IS NULL))) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)").bind(...values),
				event.statement,
				modelRevisionAfterHistory(event.id),
			];
			try {
				const result = await db.batch(statements);
				if (result[0].meta.changes !== 1 || result[2].meta.changes !== 1) return response({ error: "Element changed, is still referenced, or authorization expired" }, 409);
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Element changed, is still referenced, or authorization expired" }, 409);
				throw error;
			}
			return response({ updated: true, revision: current.revision + 1 });
		}
	}
	if (path === "/api/architecture/relationships" && request.method === "POST") {
		const actor=await guard("maintain"),b=await request.json<any>(),rid=validText(b.id??randomId(),"id",100),source=validText(b.sourceId,"sourceId",100),target=validText(b.targetId,"targetId",100),kind=validText(b.kind,"kind",30),stage=b.stage??"external",purpose=validText(b.purpose,"purpose",300);
		if(source===target||!["structural","operational","contract","dependency"].includes(kind)||!["external","facts","decisions","shared"].includes(stage))return response({error:"Unsupported relationship kind or stage"},400);
		const ts=epoch(),statements=[db.prepare(`INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state,created_by) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL) AND EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(rid,source,target,kind,stage,purpose,validText(b.meaning??"","meaning",1200,true),b.definitionState??"proposed",actor.collaboratorId,source,target,actor.sessionHash,actor.collaboratorId),db.prepare(`UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision' AND EXISTS(SELECT 1 FROM architecture_relationships WHERE id=? AND created_by=?)`).bind(rid,actor.collaboratorId),db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,snapshot_json,created_at) SELECT ?, 'relationship', id, revision, ?, 'created', ?, ? FROM architecture_relationships WHERE id=? AND created_by=?`).bind(randomId(),actor.collaboratorId,JSON.stringify(b),ts,rid,actor.collaboratorId)];const result=await db.batch(statements);if(result[0].meta.changes!==1)return response({error:"A relationship endpoint was not found or authorization expired"},409);return response({id:rid,revision:1},201);
	}
	const relationshipMatch=path.match(/^\/api\/architecture\/relationships\/([^/]+)(?:\/(history))?$/);
	if (relationshipMatch) {
		const relationshipId = decodeURIComponent(relationshipMatch[1]);
		if (relationshipMatch[2] === "history" && request.method === "GET") {
			const rows = await db.prepare("SELECT h.revision,h.operation,h.reason,h.snapshot_json,h.created_at AS createdAt,COALESCE(c.github_login,'System') AS author FROM architecture_history h LEFT JOIN collaborators c ON c.id=h.actor_id WHERE h.entity_type='relationship' AND h.entity_id=? ORDER BY h.revision DESC LIMIT 100").bind(relationshipId).all<any>();
			return response({ history: rows.results.map((row: any) => ({ ...row, snapshot: parse(row.snapshot_json) })) });
		}
		if (request.method === "PATCH") {
			const actor = await guard("maintain"), body = await request.json<any>(), current = await db.prepare("SELECT * FROM architecture_relationships WHERE id=? AND archived_at IS NULL").bind(relationshipId).first<any>();
			if (!current) return response({ error: "Relationship not found" }, 404);
			if (Number(body.expectedRevision) !== current.revision) return response({ error: "Relationship changed; reload before editing" }, 409);
			const allowed = new Set(["purpose", "meaning", "kind", "stage", "definitionState", "archived"]);
			if (Object.keys(body).some((key) => key !== "expectedRevision" && key !== "reason" && !allowed.has(key))) return response({ error: "Unsupported relationship field" }, 400);
			const updates: string[] = [], values: unknown[] = [];
			for (const [key, column, max] of [["purpose", "purpose", 300], ["meaning", "meaning", 1200], ["kind", "kind", 30], ["stage", "stage", 20], ["definitionState", "definition_state", 30]] as const) {
				if (body[key] === undefined) continue;
				const value = validText(body[key], key, max);
				if (key === "kind" && !relationshipKinds.includes(value)) return response({ error: "Unsupported relationship kind" }, 400);
				if (key === "stage" && !relationshipStages.includes(value)) return response({ error: "Unsupported relationship stage" }, 400);
				if (key === "definitionState" && !definitionStates.includes(value)) return response({ error: "Unsupported definition state" }, 400);
				updates.push(column + "=?"); values.push(value);
			}
			if (body.archived === true) { updates.push("archived_at=?"); values.push(epoch()); }
			if (!updates.length) return response({ error: "Provide fields to update" }, 400);
			updates.push("revision=revision+1"); values.push(relationshipId, current.revision, actor.sessionHash, actor.collaboratorId);
			const operation = body.archived === true ? "archived" : "edited";
			const event = historyAfterMutation("relationship", relationshipId, current.revision + 1, actor, operation, validText(body.reason ?? "", "reason", 1000, true), body);
			const statements = [
				db.prepare("UPDATE architecture_relationships SET " + updates.join(",") + " WHERE id=? AND revision=? AND archived_at IS NULL AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)").bind(...values),
				event.statement,
				modelRevisionAfterHistory(event.id),
			];
			try {
				const result = await db.batch(statements);
				if (result[0].meta.changes !== 1 || result[2].meta.changes !== 1) return response({ error: "Relationship changed or authorization expired" }, 409);
			} catch (error) {
				if (isMutationConflict(error)) return response({ error: "Relationship changed or authorization expired" }, 409);
				throw error;
			}
			return response({ updated: true, revision: current.revision + 1 });
		}
	}
	if (path === "/api/architecture/links" && request.method === "POST") {
		const actor=await guard("maintain"),b=await request.json<any>(),taskId=validText(b.taskId,"taskId",100),decisionId=b.decisionId?validText(b.decisionId,"decisionId",100):null,elementId=b.elementId?validText(b.elementId,"elementId",100):null,featureId=b.featureId?validText(b.featureId,"featureId",100):null;if(!decisionId&&!elementId&&!featureId)return response({error:"Link an element, decision, or roadmap feature"},400);const result=await db.prepare(`INSERT INTO architecture_work_links(id,decision_id,element_id,feature_id,task_id,link_kind,created_by) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM architecture_decisions WHERE id=? AND visibility='public')) AND (? IS NULL OR EXISTS(SELECT 1 FROM architecture_elements WHERE id=? AND archived_at IS NULL)) AND (? IS NULL OR EXISTS(SELECT 1 FROM roadmap_features WHERE id=? AND active=1)) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`).bind(randomId(),decisionId,elementId,featureId,taskId,b.linkKind??"implements",actor.collaboratorId,taskId,decisionId,decisionId,elementId,elementId,featureId,featureId,actor.sessionHash,actor.collaboratorId).run();if(result.meta.changes!==1)return response({error:"A linked task, feature, or element was not found"},409);return response({linked:true},201);
	}
	return response({ error: "Not found" }, 404);
}
