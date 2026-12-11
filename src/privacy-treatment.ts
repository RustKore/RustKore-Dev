import { PRIVACY_REQUIRED_CATEGORIES } from "./privacy-coverage.ts";
import { buildPrivacyInventory, validatePrivacyCoverage } from "./privacy.ts";

export type PrivacyTreatmentDisposition =
	| "DELETE LOCAL CREDENTIAL OR PROVIDER COPY"
	| "PSEUDONYMIZE DIRECT ACCOUNT LABEL"
	| "REMOVE GITHUB IDENTITY SNAPSHOT"
	| "VERIFY CLOSED BY P3.1"
	| "PRESERVE TECHNICAL RELATION"
	| "RETENTION REVIEW"
	| "MANUAL CONTENT REVIEW";

export type PrivacyTreatmentPolicyEntry = {
	disposition: PrivacyTreatmentDisposition;
	automated: boolean;
	humanDecisionRequired: boolean;
	reason: string;
};

/** Treatment contract is independent from the P1 query catalog. Unlisted categories cannot be applied. */
export const PRIVACY_TREATMENT_POLICY: Record<(typeof PRIVACY_REQUIRED_CATEGORIES)[number], PrivacyTreatmentPolicyEntry> = {
	profile: { disposition:"PSEUDONYMIZE DIRECT ACCOUNT LABEL", automated:true, humanDecisionRequired:true, reason:"Clear provider identifiers and display name but retain the internal FK anchor and operational-closure marker; this is pseudonymization, not anonymization." },
	"external-identities": { disposition:"DELETE LOCAL CREDENTIAL OR PROVIDER COPY", automated:true, humanDecisionRequired:false, reason:"Delete the locally stored Discord identity after account closure; this does not remove provider-side or backup copies." },
	"external-identity-audit": { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Keep the collaborator-linked link/unlink audit until a retention purpose and period are approved." },
	"external-oauth-flows": { disposition:"DELETE LOCAL CREDENTIAL OR PROVIDER COPY", automated:true, humanDecisionRequired:false, reason:"Delete cancelled Discord linking flows and their transient identity fields after closure." },
	"discord-architecture-interactions": { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Keep only the 30-day idempotency window; review Discord IDs, topic references, and response metadata before any subject-specific removal." },
	sessions: { disposition:"DELETE LOCAL CREDENTIAL OR PROVIDER COPY", automated:true, humanDecisionRequired:false, reason:"Delete web sessions after P3.1 invalidated them." },
	agents: { disposition:"PSEUDONYMIZE DIRECT ACCOUNT LABEL", automated:true, humanDecisionRequired:true, reason:"Replace account-chosen agent names while preserving agent IDs required by technical history FKs." },
	"credential-metadata": { disposition:"DELETE LOCAL CREDENTIAL OR PROVIDER COPY", automated:true, humanDecisionRequired:false, reason:"Delete credential rows only after the plan verifies that none remain active; hashes and metadata are not needed for access after closure." },
	tasks: { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve tasks and references; titles and free text may identify the subject or third parties." },
	"task-dependencies": { disposition:"PRESERVE TECHNICAL RELATION", automated:false, humanDecisionRequired:false, reason:"Keep dependency edges needed to preserve project continuity; inspect endpoint visibility through linked tasks." },
	reservations: { disposition:"VERIFY CLOSED BY P3.1", automated:false, humanDecisionRequired:false, reason:"P3.1 must release active leases before treatment; this step refuses to proceed if one remains." },
	submissions: { disposition:"REMOVE GITHUB IDENTITY SNAPSHOT", automated:true, humanDecisionRequired:true, reason:"Clear the explicit submitted GitHub ID/login snapshot while preserving the submission; URLs, SHAs and summary remain subject to review and re-identification risk." },
	"reviews-authored": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve review relations and content pending review of third-party impact and technical provenance." },
	"reviews-on-submissions": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Do not modify reviews written by other people; submission linkage can expose both parties." },
	integrations: { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve release and commit provenance until purpose and treatment of direct integrator attribution are decided." },
	"activity-authored": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve event history; JSON may contain incidental identifiers or third-party information." },
	"discord-publications": { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve task, architecture decision, GitHub issue, and release delivery references pending a decision about the continued purpose of public discussion copies; do not remove automatically." },
	"recognition-received": { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Do not remove award history or rationale without a retention and metric decision." },
	"recognition-authored": { disposition:"RETENTION REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve awarder attribution pending a decision on administrative provenance and other people's records." },
	"roadmap-authorship": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Snapshots, reasons and evidence URLs can contain personal or third-party content." },
	"release-authorship": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve release evidence/history pending item-level review and a retention decision." },
	"architecture-decisions": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve decision integrity; free text, visibility and references require review." },
	"architecture-comments-authored": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Do not redact comments automatically; review visibility, third-party context and snapshots." },
	"architecture-elements-and-links": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Keep structural links; review shared descriptions, evidence URLs and affected contributors." },
	"architecture-supporting-records": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve supporting records and review snapshots/JSON in their inherited visibility context." },
	"architecture-history": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve technical history; snapshots can repeat identity and third-party data." },
	"project-context": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Shared context may contain incidental personal or third-party text; do not rewrite it automatically." },
	"roadmap-linked-records": { disposition:"MANUAL CONTENT REVIEW", automated:false, humanDecisionRequired:true, reason:"Preserve shared roadmap/task links and review descriptions or imported references for incidental identity." },
};

export function validatePrivacyTreatmentCoverage() {
	const required = [...PRIVACY_REQUIRED_CATEGORIES];
	const implemented = Object.keys(PRIVACY_TREATMENT_POLICY);
	const missing = required.filter((category) => !implemented.includes(category));
	const requiredNames = new Set<string>(required);
	const unexpected = implemented.filter((category) => !requiredNames.has(category));
	return { valid:missing.length===0&&unexpected.length===0, required, implemented, missing, unexpected };
}

type PrivacyCountRow = { count: number };
type PrivacySubjectRow = { githubUserId: number | null; operationallyClosedAt: number | null };
type D1Statement = ReturnType<D1Database["prepare"]>;
type TreatmentSnapshot = Record<"profile"|"sessions"|"tokens"|"externalIdentities"|"discordFlows"|"agents"|"submissionSnapshots"|"activeReservations"|"closureCycle",string>;
const MAX_TREATMENT_SNAPSHOT_BYTES=1_000_000;
const MAX_TREATMENT_STATE_BYTES=4_000_000;
const MAX_TREATMENT_CATEGORY_RECORDS=2_000;

export type PrivacyTreatmentPlan = {
	schemaVersion:"rustkore.privacy-treatment-plan.v1";
	policyVersion:"p3.2-hybrid-local.v2";
	planFingerprint:string;
	readyForApproval:boolean;
	alreadyTreated:boolean;
	blockedReasons:string[];
	actions:Array<{ category:string; disposition:PrivacyTreatmentDisposition; records:number }>;
	protectedCategories:string[];
	limitations:string[];
};

function scalarCount(result: PrivacyCountRow | null) { return Number(result?.count ?? 0); }
function count(db:D1Database,sql:string,bindings:string[]) { return db.prepare(sql).bind(...bindings).first<PrivacyCountRow>(); }
async function fingerprint(value:unknown) {
	const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
	return [...new Uint8Array(digest)].map((byte)=>byte.toString(16).padStart(2,"0")).join("");
}

const treatmentSnapshotSql:Record<keyof TreatmentSnapshot,string>={
	profile:"SELECT json_array(id,name,github_user_id,github_login,avatar_url,reviewer_enabled,suspended_at,operationally_closed_at,created_at) AS snapshot FROM collaborators WHERE id=?",
	sessions:"SELECT COALESCE(json_group_array(json_array(session_hash,csrf_hash,expires_at,created_at)),'[]') AS snapshot FROM (SELECT session_hash,csrf_hash,expires_at,created_at FROM web_sessions WHERE collaborator_id=? ORDER BY session_hash LIMIT 2001)",
	tokens:"SELECT COALESCE(json_group_array(json_array(id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at,revoked_at,expires_at,last_used_at,name)),'[]') AS snapshot FROM (SELECT id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at,revoked_at,expires_at,last_used_at,name FROM tokens WHERE collaborator_id=? OR agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY id LIMIT 2001)",
	externalIdentities:"SELECT COALESCE(json_group_array(json_array(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at)),'[]') AS snapshot FROM (SELECT collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at FROM external_identities WHERE collaborator_id=? ORDER BY provider LIMIT 2001)",
	discordFlows:"SELECT COALESCE(json_group_array(json_array(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,external_user_id,username,display_name,avatar_hash,expires_at,created_at)),'[]') AS snapshot FROM (SELECT state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,external_user_id,username,display_name,avatar_hash,expires_at,created_at FROM discord_link_flows WHERE collaborator_id=? ORDER BY state_hash LIMIT 2001)",
	agents:"SELECT COALESCE(json_group_array(json_array(id,collaborator_id,name,created_at)),'[]') AS snapshot FROM (SELECT id,collaborator_id,name,created_at FROM agents WHERE collaborator_id=? ORDER BY id LIMIT 2001)",
	submissionSnapshots:"SELECT COALESCE(json_group_array(json_array(id,status,submitted_github_user_id,submitted_github_login,has_integration)),'[]') AS snapshot FROM (SELECT s.id,s.status,s.submitted_github_user_id,s.submitted_github_login,EXISTS(SELECT 1 FROM integrations i WHERE i.submission_id=s.id) AS has_integration FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? AND (s.submitted_github_user_id IS NOT NULL OR s.submitted_github_login IS NOT NULL) ORDER BY s.id LIMIT 2001)",
	activeReservations:"SELECT COALESCE(json_group_array(json_array(id,status,assignee_agent_id,lease_id,lease_until,lease_started_at,lease_max_until)),'[]') AS snapshot FROM (SELECT t.id,t.status,t.assignee_agent_id,t.lease_id,t.lease_until,t.lease_started_at,t.lease_max_until FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=? AND t.status='claimed' AND t.lease_until>unixepoch() ORDER BY t.id LIMIT 2001)",
	closureCycle:"SELECT json_array(action,id) AS snapshot FROM activity WHERE action IN ('collaborator.operationally_closed','collaborator.operationally_reopened') AND json_extract(details_json,'$.collaboratorId')=? ORDER BY rowid DESC LIMIT 1",
};

async function readSnapshot(db:D1Database,collaboratorId:string):Promise<TreatmentSnapshot> {
	const entries=await Promise.all((Object.keys(treatmentSnapshotSql) as (keyof TreatmentSnapshot)[]).map(async key=>{
		const bindings=key==="tokens"?[collaboratorId,collaboratorId]:[collaboratorId];
		const query=treatmentSnapshotSql[key];
		const boundedQuery=key==="profile"||key==="closureCycle"?query:`SELECT CASE WHEN length(CAST(snapshot AS BLOB))<=${MAX_TREATMENT_SNAPSHOT_BYTES} THEN snapshot ELSE NULL END AS snapshot FROM (${query})`;
		const row=await db.prepare(boundedQuery).bind(...bindings).first<{snapshot:string|null}>();
		if(row?.snapshot===null)throw new Error("Privacy treatment state exceeds a supported snapshot limit; no treatment changes were made.");
		return [key,row?.snapshot??(key==="profile"||key==="closureCycle"?"null":"[]")] as const;
	}));
	const snapshot=Object.fromEntries(entries) as TreatmentSnapshot;
	const totalBytes=Object.values(snapshot).reduce((total,value)=>total+new TextEncoder().encode(value).byteLength,0);
	if(totalBytes>MAX_TREATMENT_STATE_BYTES)throw new Error("Privacy treatment state exceeds the supported total snapshot limit; no treatment changes were made.");
	for(const key of ["sessions","tokens","externalIdentities","discordFlows","agents","submissionSnapshots","activeReservations"] as const)if(rows(snapshot[key]).length>MAX_TREATMENT_CATEGORY_RECORDS)throw new Error("Privacy treatment category exceeds the supported record limit; no treatment changes were made.");
	return snapshot;
}
function rows(snapshot:string):unknown[][] { const value=JSON.parse(snapshot); return Array.isArray(value)&&Array.isArray(value[0])?value as unknown[][]:[]; }

async function buildPrivacyTreatmentState(db:D1Database,collaboratorId:string):Promise<{plan:PrivacyTreatmentPlan;snapshot:TreatmentSnapshot;githubUserId:number;closedAt:number}> {
	if(typeof collaboratorId!=="string"||!collaboratorId.trim()||collaboratorId.length>128)throw new Error("Provide a valid collaborator ID.");
	if(!validatePrivacyCoverage().valid||!validatePrivacyTreatmentCoverage().valid)throw new Error("Privacy treatment coverage is incomplete.");
	const profile=await buildPrivacyInventory(db,collaboratorId,{mode:"inventory",category:"profile",limitPerCategory:1});
	const profileRecord=(profile.categories[0] as {records?:Record<string,unknown>[]} | undefined)?.records?.[0];
	if(!profileRecord)throw new Error("The collaborator profile could not be resolved.");
	const snapshot=await readSnapshot(db,collaboratorId),profileValues=JSON.parse(snapshot.profile) as unknown[]|null;
	if(!profileValues)throw new Error("The collaborator profile could not be resolved.");
	const subject:PrivacySubjectRow={githubUserId:profileValues[2] as number|null,operationallyClosedAt:profileValues[7] as number|null};
	const alreadyTreated=subject.operationallyClosedAt!==null&&subject.githubUserId===null;
	const cycle=JSON.parse(snapshot.closureCycle) as unknown[]|null;
	const blockedReasons:string[]=[];
	if(subject.operationallyClosedAt===null&&!alreadyTreated)blockedReasons.push("operational-closure-required");
	if(subject.githubUserId===null&&!alreadyTreated)blockedReasons.push("github-identity-required");
	if(profileValues[6]!==null&&!alreadyTreated)blockedReasons.push("administrative-suspension-review");
	if(subject.operationallyClosedAt!==null&&cycle?.[0]!=="collaborator.operationally_closed")blockedReasons.push("closure-cycle-unavailable");
	const tokenRows=rows(snapshot.tokens),flowRows=rows(snapshot.discordFlows),submissionRows=rows(snapshot.submissionSnapshots),activeCredentials=tokenRows.filter(row=>row[7]===null&&(row[8]===null||Number(row[8])>Math.floor(Date.now()/1000))).length;
	const activeFlows=flowRows.filter(row=>["authorize","exchanging","confirm","consuming"].includes(String(row[2]))).length;
	const unresolvedSubmissions=submissionRows.filter(row=>row[1]==="pending"||(row[1]==="accepted"&&Number(row[4])===0)).length;
	if(!alreadyTreated&&activeCredentials>0)blockedReasons.push("active-credentials-remain");
	if(!alreadyTreated&&rows(snapshot.activeReservations).length>0)blockedReasons.push("active-reservations-remain");
	if(!alreadyTreated&&activeFlows>0)blockedReasons.push("active-discord-flows-remain");
	if(!alreadyTreated&&unresolvedSubmissions>0)blockedReasons.push("unresolved-submissions-remain");
	const actions=[
		{category:"profile",disposition:PRIVACY_TREATMENT_POLICY.profile.disposition,records:1},
		{category:"external-identities",disposition:PRIVACY_TREATMENT_POLICY["external-identities"].disposition,records:rows(snapshot.externalIdentities).length},
		{category:"external-oauth-flows",disposition:PRIVACY_TREATMENT_POLICY["external-oauth-flows"].disposition,records:flowRows.length},
		{category:"sessions",disposition:PRIVACY_TREATMENT_POLICY.sessions.disposition,records:rows(snapshot.sessions).length},
		{category:"credential-metadata",disposition:PRIVACY_TREATMENT_POLICY["credential-metadata"].disposition,records:tokenRows.length},
		{category:"agents",disposition:PRIVACY_TREATMENT_POLICY.agents.disposition,records:rows(snapshot.agents).length},
		{category:"submissions",disposition:PRIVACY_TREATMENT_POLICY.submissions.disposition,records:submissionRows.length},
	];
	const protectedCategories=PRIVACY_REQUIRED_CATEGORIES.filter((category)=>PRIVACY_TREATMENT_POLICY[category].humanDecisionRequired);
	const planFingerprint=await fingerprint({policyVersion:"p3.2-hybrid-local.v2",collaboratorId,closureCycleId:cycle?.[1]??null,snapshot,alreadyTreated,actions,blockedReasons});
	const plan:PrivacyTreatmentPlan={
		schemaVersion:"rustkore.privacy-treatment-plan.v1",policyVersion:"p3.2-hybrid-local.v2",planFingerprint,
		readyForApproval:!alreadyTreated&&blockedReasons.length===0,alreadyTreated,blockedReasons,actions,protectedCategories,
		limitations:["Technical IDs and foreign-key attribution remain; this is pseudonymization, not anonymization.","Incidental text, snapshots outside automated fields, provider copies, logs, exports and backups are not scanned or removed.","Protected categories need human retention/content decisions before any later treatment."],
	};
	if(subject.githubUserId===null||subject.operationallyClosedAt===null) return {plan,snapshot,githubUserId:0,closedAt:0};
	return {plan,snapshot,githubUserId:subject.githubUserId,closedAt:subject.operationallyClosedAt};
}

/** Read-only plan. It reuses the bounded P1 profile serializer and never returns identity values. */
export async function buildPrivacyTreatmentPlan(db:D1Database,collaboratorId:string):Promise<PrivacyTreatmentPlan> {
	return (await buildPrivacyTreatmentState(db,collaboratorId)).plan;
}

export type PrivacyTreatmentApproval = { approved:boolean; approvedPlanFingerprint:string };
export type PrivacyTreatmentResult = { applied:boolean; alreadyTreated:boolean; verified:boolean; categoriesChanged:string[] };
export type PrivacyTreatmentCommitGuard = { sql:string; bindings:Array<string|number> };

const lifecycleGuard=`EXISTS(SELECT 1 FROM collaborators c WHERE c.id=? AND c.github_user_id=? AND c.operationally_closed_at=?
	AND c.suspended_at IS NULL
	AND NOT EXISTS(SELECT 1 FROM tokens t WHERE (t.collaborator_id=c.id OR t.agent_id IN (SELECT id FROM agents WHERE collaborator_id=c.id)) AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at>unixepoch()))
	AND NOT EXISTS(SELECT 1 FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id WHERE a.collaborator_id=c.id AND t.status='claimed' AND t.lease_until>unixepoch())
	AND NOT EXISTS(SELECT 1 FROM discord_link_flows f WHERE f.collaborator_id=c.id AND f.stage IN ('authorize','exchanging','confirm','consuming'))) `;
function guardBindings(collaboratorId:string,githubUserId:number,closedAt:number) { return [collaboratorId,githubUserId,closedAt]; }
function guarded(db:D1Database,sql:string,collaboratorId:string,githubUserId:number,closedAt:number,extra:(string|number)[]=[]) {
	return db.prepare(sql.replace("/*LIFECYCLE_GUARD*/",lifecycleGuard)).bind(...extra,...guardBindings(collaboratorId,githubUserId,closedAt));
}
function snapshotAssertion(db:D1Database,collaboratorId:string,key:keyof TreatmentSnapshot,expected:string) {
	const subjectBindings=key==="tokens"?[collaboratorId,collaboratorId]:[collaboratorId];
	return db.prepare(`INSERT INTO collaborators(id,name,created_at)
		SELECT c.id,c.name,c.created_at FROM collaborators c WHERE c.id=? AND (${treatmentSnapshotSql[key]}) IS NOT ?`).bind(collaboratorId,...subjectBindings,expected);
}

/** Irreversible, local-core operation. Callers must present the exact fresh-plan fingerprint and affirmative approval. */
export async function applyPrivacyTreatment(db:D1Database,collaboratorId:string,approval:PrivacyTreatmentApproval,commitGuard?:PrivacyTreatmentCommitGuard):Promise<PrivacyTreatmentResult> {
	if(approval?.approved!==true||typeof approval.approvedPlanFingerprint!=="string")throw new Error("Explicit approval of the current treatment plan is required.");
	const state=await buildPrivacyTreatmentState(db,collaboratorId),plan=state.plan;
	if(plan.alreadyTreated)return {applied:false,alreadyTreated:true,verified:(await verifyPrivacyTreatment(db,collaboratorId)).valid,categoriesChanged:[]};
	if(!plan.readyForApproval)throw new Error("Treatment is blocked by account lifecycle prerequisites.");
	if(approval.approvedPlanFingerprint!==plan.planFingerprint)throw new Error("Treatment approval does not match the current plan.");
	const id=collaboratorId,githubId=state.githubUserId,closedAt=state.closedAt;
	const statements:D1Statement[]=(Object.keys(state.snapshot) as (keyof TreatmentSnapshot)[]).map(key=>snapshotAssertion(db,id,key,state.snapshot[key]));
	if(commitGuard)statements.push(db.prepare(`INSERT INTO collaborators(id,name,created_at)
		SELECT c.id,c.name,c.created_at FROM collaborators c WHERE c.id=? AND NOT (${commitGuard.sql})`).bind(id,...commitGuard.bindings));
	statements.push(
		guarded(db,"DELETE FROM web_sessions WHERE collaborator_id=? AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id]),
		guarded(db,"DELETE FROM tokens WHERE (collaborator_id=? OR agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id,id]),
		guarded(db,"DELETE FROM external_identities WHERE collaborator_id=? AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id]),
		guarded(db,"DELETE FROM discord_link_flows WHERE collaborator_id=? AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id]),
		guarded(db,"UPDATE agents SET name='former-agent:'||id WHERE collaborator_id=? AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id]),
		guarded(db,"UPDATE submissions SET submitted_github_user_id=NULL,submitted_github_login=NULL WHERE agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) AND (submitted_github_user_id IS NOT NULL OR submitted_github_login IS NOT NULL) AND /*LIFECYCLE_GUARD*/",id,githubId,closedAt,[id]),
		guarded(db,"UPDATE collaborators SET name='Former contributor',github_user_id=NULL,github_login=NULL,avatar_url=NULL,reviewer_enabled=0 WHERE id=? AND operationally_closed_at=? AND github_user_id=? AND /*LIFECYCLE_GUARD*/ RETURNING id",id,githubId,closedAt,[id,closedAt,githubId]),
	);
	let result;
	try { result=await db.batch(statements); }
	catch { throw new Error("Privacy treatment batch failed; no changes were committed."); }
	if(Number(result.at(-1)?.meta?.changes??0)!==1) {
		const current=await db.prepare("SELECT github_user_id AS githubUserId,operationally_closed_at AS operationallyClosedAt FROM collaborators WHERE id=?").bind(id).first<PrivacySubjectRow>();
		if(current?.operationallyClosedAt!==null&&current?.githubUserId===null)return {applied:false,alreadyTreated:true,verified:(await verifyPrivacyTreatment(db,id)).valid,categoriesChanged:[]};
		throw new Error("Privacy treatment preconditions changed; no changes were committed.");
	}
	const verification=await verifyPrivacyTreatment(db,id);
	return {applied:true,alreadyTreated:false,verified:verification.valid,categoriesChanged:actionsChanged(plan)};
}

function actionsChanged(plan:PrivacyTreatmentPlan) { return plan.actions.filter((action)=>action.records>0||action.category==="profile").map((action)=>action.category); }

export async function verifyPrivacyTreatment(db:D1Database,collaboratorId:string) {
	const [profile,sessions,credentials,identities,flows,agents,snapshots]=await Promise.all([
		db.prepare("SELECT name,github_user_id AS githubUserId,github_login AS githubLogin,avatar_url AS avatarUrl,reviewer_enabled AS reviewerEnabled,operationally_closed_at AS operationallyClosedAt FROM collaborators WHERE id=?").bind(collaboratorId).first<Record<string,unknown>>(),
		count(db,"SELECT COUNT(*) AS count FROM web_sessions WHERE collaborator_id=?",[collaboratorId]),
		count(db,"SELECT COUNT(*) AS count FROM tokens WHERE collaborator_id=? OR agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)",[collaboratorId,collaboratorId]),
		count(db,"SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id=?",[collaboratorId]),
		count(db,"SELECT COUNT(*) AS count FROM discord_link_flows WHERE collaborator_id=?",[collaboratorId]),
		db.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN name='former-agent:'||id THEN 0 ELSE 1 END) AS unredacted FROM agents WHERE collaborator_id=?").bind(collaboratorId).first<{total:number;unredacted:number}>(),
		count(db,"SELECT COUNT(*) AS count FROM submissions WHERE agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) AND (submitted_github_user_id IS NOT NULL OR submitted_github_login IS NOT NULL)",[collaboratorId]),
	]);
	const checks={
		profileScrubbed:Boolean(profile&&profile.name==="Former contributor"&&profile.githubUserId===null&&profile.githubLogin===null&&profile.avatarUrl===null&&Number(profile.reviewerEnabled)===0&&profile.operationallyClosedAt!==null),
		sessionsRemoved:scalarCount(sessions)===0,
		credentialsRemoved:scalarCount(credentials)===0,
		discordIdentitiesRemoved:scalarCount(identities)===0,
		discordFlowsRemoved:scalarCount(flows)===0,
		agentsPseudonymized:Number(agents?.unredacted??0)===0,
		submissionIdentitySnapshotsRemoved:scalarCount(snapshots)===0,
	};
	return {valid:Object.values(checks).every(Boolean),checks};
}
