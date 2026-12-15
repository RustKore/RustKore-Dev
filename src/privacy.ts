import { PRIVACY_EXCLUDED_SOURCES, PRIVACY_REQUIRED_CATEGORIES, PRIVACY_REQUIRED_SOURCES } from "./privacy-coverage.ts";

export type PrivacyTreatment = "DELETE CANDIDATE" | "REDACTION CANDIDATE" | "RETENTION REVIEW" | "EXTERNAL PROVIDER ACTION" | "MANUAL CONTENT REVIEW" | "NO ACTION REQUIRED" | "UNRESOLVED";
export type PrivacyMode = "inventory" | "export" | "plan";
type PrivacyRow = Record<string, unknown> & { recordId?: string; relationship?: string; visibility?: string; manualReviewRequired?: boolean; truncatedFields?: string[]; omittedFields?: string[]; reviewFields?: string[]; sanitizedFields?: string[] };
type QueryDefinition = {
	category: string; source: string; purpose: string; relationship: string;
	visibility: string; treatment: PrivacyTreatment; dependencies: string[]; humanReason?: string; sql: string;
};
type D1Meta = { duration?: number; timings?: { sql_duration_ms?: number }; rows_read?: number };

const PAGE_SIZE_MAX = 25;
const OFFSET_MAX = 1_000_000;
const MAX_FIELD_CHARS = 4_096;
const MAX_FIELD_BYTES = 16_384;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_INVENTORY_BYTES = 4 * 1024 * 1024;
const MAX_PLAN_BYTES = 2 * 1024 * 1024;
const MAX_JSON_DEPTH = 12;
const MAX_SERIALIZED_JSON_LAYERS = 4;
const SECRET_KEY = /(?:token|secret|password|cookie|csrf|verifier|oauth[_-]?state|authorization|credential[_-]?hash|api[_-]?key|private[_-]?key)/i;
const TEXT_KEY = /(?:name|title|description|criteria|summary|comment|rationale|reason|problem|motivation|recommendation|snapshot|details|content|evidence|url|login|username|displayname|changesjson|body|label|meaning|purpose|conclusion|state_note)/i;
const STRUCTURED_KEY = /(?:json|snapshot|evidence|changes|alternatives|responsibilities|boundaries|contracts|criteria)/i;
const JSON_LIKE = /^[\[{]/;
const queryCatalog: QueryDefinition[] = [
	{ category:"profile",source:"collaborators",purpose:"GitHub identity, sign-in and account display",relationship:"direct",visibility:"restricted account; selected fields may be public",treatment:"RETENTION REVIEW",dependencies:["authorization","all authored history"],sql:"SELECT id AS recordId,name,github_user_id AS githubUserId,github_login AS githubLogin,avatar_url AS avatarUrl,reviewer_enabled AS reviewerEnabled,suspended_at AS suspendedAt,operationally_closed_at AS operationallyClosedAt,created_at AS createdAt FROM collaborators WHERE id=? LIMIT 1" },
	{ category:"external-identities",source:"external_identities",purpose:"Optional linked provider identity",relationship:"direct",visibility:"restricted account",treatment:"DELETE CANDIDATE",dependencies:["provider unlink","account_identity_audit"],sql:"SELECT provider,external_user_id AS externalUserId,username,display_name AS displayName,avatar_hash AS avatarHash,linked_at AS linkedAt,updated_at AS updatedAt FROM external_identities WHERE collaborator_id=? ORDER BY provider LIMIT ?" },
	{ category:"external-identity-audit",source:"account_identity_audit",purpose:"Record provider link/unlink events",relationship:"direct",visibility:"administrative",treatment:"RETENTION REVIEW",dependencies:["external-identities"],sql:"SELECT id AS recordId,provider,action,created_at AS createdAt FROM account_identity_audit WHERE collaborator_id=? ORDER BY created_at,id LIMIT ?" },
	{ category:"external-oauth-flows",source:"discord_link_flows",purpose:"Temporary account-link flow",relationship:"direct",visibility:"restricted operational",treatment:"DELETE CANDIDATE",dependencies:["session","external identity callback"],humanReason:"Check flow stage and callback races before any future operation.",sql:"SELECT flow_id AS recordId,stage,external_user_id AS externalUserId,username,display_name AS displayName,avatar_hash AS avatarHash,expires_at AS expiresAt,created_at AS createdAt FROM discord_link_flows WHERE collaborator_id=? ORDER BY created_at,flow_id LIMIT ?" },
	{ category:"sessions",source:"web_sessions",purpose:"Authenticated web access and CSRF protection",relationship:"direct",visibility:"restricted authentication metadata",treatment:"DELETE CANDIDATE",dependencies:["collaborator","Discord flows"],sql:"SELECT created_at AS createdAt,expires_at AS expiresAt,expires_at<=unixepoch() AS expired FROM web_sessions WHERE collaborator_id=? ORDER BY created_at,expires_at LIMIT ?" },
	{ category:"agents",source:"agents",purpose:"Register a contributor's MCP agents",relationship:"direct",visibility:"account and some public activity",treatment:"RETENTION REVIEW",dependencies:["tokens","tasks","submissions","activity"],sql:"SELECT id AS recordId,name,created_at AS createdAt FROM agents WHERE collaborator_id=? ORDER BY created_at,id LIMIT ?" },
	{ category:"credential-metadata",source:"tokens",purpose:"MCP authentication and authorization lifecycle",relationship:"direct",visibility:"restricted account/admin metadata",treatment:"DELETE CANDIDATE",dependencies:["agent","active reservations"],humanReason:"Only non-secret metadata is included; credential hashes and bearer values are excluded.",sql:"SELECT id AS recordId,role,credential_scope AS scope,name,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt,last_used_at AS lastUsedAt,(revoked_at IS NOT NULL OR (expires_at IS NOT NULL AND expires_at<=unixepoch())) AS inactive FROM tokens WHERE collaborator_id=? OR agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY created_at,id LIMIT ?" },
	{ category:"tasks",source:"tasks",purpose:"Coordinate community project work",relationship:"direct-or-indirect",visibility:"public or restricted by endpoint/status",treatment:"MANUAL CONTENT REVIEW",dependencies:["task_dependencies","submissions","integrations","activity"],humanReason:"Text may include incidental personal data or third-party content.",sql:"SELECT t.id AS recordId,t.title,substr(t.description,1,4097) AS description,substr(t.acceptance_criteria,1,4097) AS acceptanceCriteria,t.priority,t.status,t.module,t.created_by AS createdBy,t.assignee_agent_id AS assigneeAgentId,t.lease_until AS leaseUntil,t.created_at AS createdAt,t.updated_at AS updatedAt,length(t.description)>4096 AS descriptionTruncated,length(t.acceptance_criteria)>4096 AS criteriaTruncated FROM tasks t WHERE t.created_by=? OR t.assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY t.created_at,t.id LIMIT ?" },
	{ category:"task-dependencies",source:"task_dependencies",purpose:"Represent task prerequisites",relationship:"indirect",visibility:"project/task visibility",treatment:"NO ACTION REQUIRED",dependencies:["tasks"],sql:"SELECT task_id AS taskId,depends_on_id AS dependsOnId FROM task_dependencies WHERE task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) OR depends_on_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY task_id,depends_on_id LIMIT ?" },
	{ category:"reservations",source:"tasks lease fields",purpose:"Temporarily assign work to an agent",relationship:"indirect",visibility:"operational/admin; some public summaries",treatment:"DELETE CANDIDATE",dependencies:["agents","tasks","activity"],humanReason:"A live lease would require a supported conditional release.",sql:"SELECT id AS taskId,status,assignee_agent_id AS agentId,lease_until AS leaseUntil,lease_started_at AS leaseStartedAt,lease_max_until AS leaseMaxUntil,updated_at AS updatedAt,(status='claimed' AND lease_until>unixepoch()) AS active FROM tasks WHERE assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?) ORDER BY updated_at DESC,id LIMIT ?" },
	{ category:"submissions",source:"submissions",purpose:"Record work submitted by an agent",relationship:"indirect",visibility:"public contribution history or restricted task",treatment:"RETENTION REVIEW",dependencies:["tasks","agents","reviews","integrations","GitHub PR/commit"],humanReason:"Summary, PR URL, commit SHA and GitHub snapshot may identify contributors or third parties.",sql:"SELECT s.id AS recordId,s.task_id AS taskId,s.agent_id AS agentId,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,substr(s.summary,1,4097) AS summary,s.status,s.created_at AS createdAt,s.submitted_github_user_id AS submittedGithubUserId,s.submitted_github_login AS submittedGithubLogin,length(s.summary)>4096 AS summaryTruncated FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? ORDER BY s.created_at,s.id LIMIT ?" },
	{ category:"reviews-authored",source:"reviews",purpose:"Record reviews written by the collaborator",relationship:"direct",visibility:"varies by submission",treatment:"MANUAL CONTENT REVIEW",dependencies:["submissions","tasks"],sql:"SELECT r.id AS recordId,r.submission_id AS submissionId,r.decision,substr(r.comment,1,4097) AS comment,r.created_at AS createdAt,length(r.comment)>4096 AS commentTruncated FROM reviews r WHERE r.reviewer_id=? ORDER BY r.created_at,r.id LIMIT ?" },
	{ category:"reviews-on-submissions",source:"reviews joined to submissions",purpose:"Reviews on the collaborator's submissions",relationship:"indirect",visibility:"may contain restricted content from another reviewer",treatment:"MANUAL CONTENT REVIEW",dependencies:["submissions","reviewer identity"],humanReason:"Decision metadata is included; another person's comment is withheld for manual review.",sql:"SELECT r.id AS recordId,r.submission_id AS submissionId,r.decision,r.created_at AS createdAt,1 AS thirdPartyCommentWithheld FROM reviews r JOIN submissions s ON s.id=r.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=? AND r.reviewer_id<>? ORDER BY r.created_at,r.id LIMIT ?" },
	{ category:"integrations",source:"integrations",purpose:"Record accepted work integrated into GitHub",relationship:"direct-or-indirect",visibility:"public project history",treatment:"RETENTION REVIEW",dependencies:["submissions","tasks","GitHub commit history"],humanReason:"GitHub URLs/SHAs may identify contributors; provider copies and public repository history are outside RustKore's control.",sql:"SELECT i.id AS recordId,i.task_id AS taskId,i.submission_id AS submissionId,i.submitted_commit_sha AS submittedCommitSha,i.merge_commit_sha AS mergeCommitSha,i.integrated_by AS integratedBy,i.integrated_at AS integratedAt FROM integrations i WHERE i.integrated_by=? OR i.submission_id IN (SELECT s.id FROM submissions s JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=?) ORDER BY i.integrated_at,i.id LIMIT ?" },
	{ category:"activity-authored",source:"activity",purpose:"Record actions on owned tasks and account operations",relationship:"direct-or-indirect",visibility:"action-specific; some public",treatment:"MANUAL CONTENT REVIEW",dependencies:["tasks","agents","submissions","credentials"],humanReason:"details_json may contain free-text reasons or identifiers for other people; only indexed actor/task relationships are followed.",sql:"SELECT id AS recordId,task_id AS taskId,action,substr(details_json,1,4097) AS detailsJson,created_at AS createdAt,length(details_json)>4096 AS detailsTruncated,CASE WHEN actor_id=? THEN 'direct' ELSE 'indirect' END AS relationship FROM activity WHERE actor_id=? OR task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY created_at,id LIMIT ?" },
	{ category:"discord-publications",source:"discord_event_outbox and discord_entity_links",purpose:"Track task or public architectural decision delivery and its linked forum topic",relationship:"indirect via task authorship/assignment or decision authorship/ownership",visibility:"administrative delivery metadata; destination points to a public forum topic",treatment:"RETENTION REVIEW",dependencies:["task or public decision","activity or public architecture history","Discord forum topic"],humanReason:"Snowflakes and delivery references link a contributor to Discord; payload content is not copied into delivery metadata.",sql:`SELECT 'delivery' AS recordType,o.id AS recordId,o.source_activity_id AS sourceActivityId,o.entity_id AS entityId,o.destination_key AS destinationKey,o.aggregate_revision AS revision,o.notification_required AS notificationRequired,o.snapshot_completed AS snapshotCompleted,o.notification_completed AS notificationCompleted,o.notification_reconcile_required AS notificationReconcileRequired,o.status,o.attempts,o.next_attempt_at AS nextAttemptAt,o.reconcile_required AS reconcileRequired,o.last_error_code AS lastErrorCode,o.created_at AS createdAt,o.updated_at AS updatedAt,o.published_at AS publishedAt,NULL AS discordThreadId FROM discord_event_outbox o JOIN tasks t ON t.id=o.entity_id LEFT JOIN agents a ON a.id=t.assignee_agent_id WHERE o.entity_type='task' AND (t.created_by=? OR a.collaborator_id=?) UNION ALL SELECT 'entity-link',l.entity_type||':'||l.entity_id||':'||l.destination_key,l.source_activity_id,l.entity_id,l.destination_key,l.processed_revision,NULL,NULL,NULL,NULL,'linked',NULL,NULL,0,NULL,l.created_at,l.updated_at,NULL,l.thread_id FROM discord_entity_links l JOIN tasks t ON t.id=l.entity_id LEFT JOIN agents a ON a.id=t.assignee_agent_id WHERE l.entity_type='task' AND (t.created_by=? OR a.collaborator_id=?) UNION ALL SELECT 'delivery',o.id,o.source_history_id,o.entity_id,o.destination_key,o.aggregate_revision,o.notification_required,o.snapshot_completed,o.notification_completed,o.notification_reconcile_required,o.status,o.attempts,o.next_attempt_at,o.reconcile_required,o.last_error_code,o.created_at,o.updated_at,o.published_at,NULL FROM discord_event_outbox o JOIN architecture_decisions d ON d.id=o.entity_id WHERE o.entity_type='decision' AND (d.author_id=? OR d.owner_id=?) UNION ALL SELECT 'entity-link',l.entity_type||':'||l.entity_id||':'||l.destination_key,l.source_history_id,l.entity_id,l.destination_key,l.processed_revision,NULL,NULL,NULL,NULL,'linked',NULL,NULL,0,NULL,l.created_at,l.updated_at,NULL,l.thread_id FROM discord_entity_links l JOIN architecture_decisions d ON d.id=l.entity_id WHERE l.entity_type='decision' AND (d.author_id=? OR d.owner_id=?) ORDER BY createdAt,recordId LIMIT ?` },
	{ category:"recognition-received",source:"collaborator_recognitions",purpose:"Recognize contribution roles",relationship:"direct",visibility:"some public profile data",treatment:"MANUAL CONTENT REVIEW",dependencies:["awarder","ranking"],sql:"SELECT id AS recordId,code,substr(rationale,1,4097) AS rationale,awarded_by AS awardedBy,awarded_at AS awardedAt,length(rationale)>4096 AS rationaleTruncated FROM collaborator_recognitions WHERE collaborator_id=? ORDER BY awarded_at,id LIMIT ?" },
	{ category:"recognition-authored",source:"collaborator_recognitions",purpose:"Record recognition awarded by the collaborator",relationship:"direct; contains third-party subject",visibility:"administrative/public recognition",treatment:"MANUAL CONTENT REVIEW",dependencies:["recipient","ranking"],humanReason:"Recipient IDs and rationale are withheld to avoid disclosing another person.",sql:"SELECT id AS recordId,code,awarded_at AS awardedAt,1 AS thirdPartyDetailsWithheld FROM collaborator_recognitions WHERE awarded_by=? ORDER BY awarded_at,id LIMIT ?" },
	{ category:"roadmap-authorship",source:"roadmap status, evidence and change history",purpose:"Track feature status and verification",relationship:"direct",visibility:"scenario/feature visibility",treatment:"MANUAL CONTENT REVIEW",dependencies:["feature/task","history snapshots","evidence URLs"],humanReason:"Historical JSON, external URLs and descriptions may contain unrelated contributor data.",sql:"SELECT 'status' AS recordType,feature_id||':'||scenario AS recordId,feature_id AS featureId,scenario,state,substr(change_reason,1,4097) AS content,updated_at AS occurredAt,updated_by AS actorId,length(change_reason)>4096 AS contentTruncated FROM roadmap_feature_status WHERE updated_by=? OR verified_by=? UNION ALL SELECT 'evidence',id,NULL,scenario,label,json_object('url',substr(url,1,1025),'description',substr(description,1,4097),'invalidatedBy',invalidated_by),created_at,created_by,(length(url)>1024 OR length(description)>4096) FROM roadmap_feature_evidence WHERE created_by=? OR invalidated_by=? UNION ALL SELECT 'history',id,NULL,scenario,action,substr(details_json,1,4097),created_at,actor_id,length(details_json)>4096 FROM roadmap_change_history WHERE actor_id=? ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"roadmap-linked-records",source:"roadmap_catalog_imports, roadmap_feature_tasks and linked roadmap_features",purpose:"Attribute imports and task-linked roadmap context",relationship:"direct and indirect",visibility:"shared roadmap catalog",treatment:"MANUAL CONTENT REVIEW",dependencies:["tasks","roadmap features","import history"],humanReason:"Shared feature descriptions and upstream references may include incidental personal data.",sql:"SELECT 'catalog-import' AS recordType,catalog_hash AS recordId,source_revision AS label,'import' AS kind,json_object('catalogVersion',catalog_version,'featureCount',feature_count) AS content,imported_at AS occurredAt,imported_by AS actorId,0 AS contentTruncated FROM roadmap_catalog_imports WHERE imported_by=? UNION ALL SELECT 'feature-task',ft.id,ft.scenario,'task-link',json_object('title',f.title,'taskId',ft.task_id,'featureId',ft.feature_id,'linkedBy',ft.linked_by,'updatedBy',ft.updated_by,'featureDescription',substr(f.description,1,4097),'acceptanceCriteria',substr(f.acceptance_criteria_json,1,4097),'upstreamReferences',substr(f.upstream_references_json,1,4097)),ft.linked_at,ft.linked_by,(length(f.description)>4096 OR length(f.acceptance_criteria_json)>4096 OR length(f.upstream_references_json)>4096) FROM roadmap_feature_tasks ft JOIN roadmap_features f ON f.id=ft.feature_id WHERE ft.linked_by=? OR ft.updated_by=? OR ft.task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"release-authorship",source:"release acceptance criteria, contracts, task requirements, holds and history",purpose:"Track release readiness evidence and task release controls",relationship:"direct",visibility:"project/admin",treatment:"MANUAL CONTENT REVIEW",dependencies:["milestones","evidence URLs","other verifiers"],humanReason:"History snapshots and evidence URLs may identify or describe others.",sql:"SELECT * FROM (SELECT 'criterion' AS recordType,id AS recordId,substr(description,1,4097) AS content,json_object('state',state,'evidenceUrl',substr(evidence_url,1,1025),'reason',substr(change_reason,1,4097),'verifiedAt',verified_at) AS detailsJson,updated_at AS occurredAt,updated_by AS actorId,(length(description)>4096 OR length(evidence_url)>1024 OR length(change_reason)>4096) AS contentTruncated FROM release_acceptance_criteria WHERE verified_by=? OR updated_by=? UNION ALL SELECT 'history',h.id,h.action,json_object('previous',substr(h.previous_json,1,4097),'current',substr(h.current_json,1,4097),'reason',substr(h.reason,1,4097)),h.created_at,h.actor_id,(length(h.previous_json)>4096 OR length(h.current_json)>4096 OR length(h.reason)>4096) FROM release_acceptance_history h WHERE h.actor_id=? UNION ALL SELECT 'contract',c.decision_id||':'||c.closure_key||':'||c.contract_version,c.closure_key,json_object('state',c.state,'contractRef',substr(c.contract_ref,1,1001),'evidenceRef',substr(c.evidence_ref,1,1001)),c.reviewed_at,c.reviewed_by,(length(c.contract_ref)>1000 OR length(c.evidence_ref)>1000) FROM decision_contract_revisions c WHERE c.reviewed_by=?) UNION ALL SELECT * FROM (SELECT 'requirement',r.requirement_id,r.closure_key,json_object('taskId',r.task_id,'decisionId',r.decision_id,'version',r.contract_version),NULL,NULL,0 FROM task_contract_requirements r WHERE r.task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) OR r.decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) UNION ALL SELECT 'hold',h.id,h.title,json_object('taskId',h.task_id,'kind',h.kind,'state',h.state,'action',h.resolution_action,'ownerRole',h.owner_role,'evidenceRef',substr(h.evidence_ref,1,1001)),h.updated_at,h.updated_by,(length(h.evidence_ref)>1000) FROM task_release_holds h WHERE h.updated_by=? UNION ALL SELECT 'release-history',h.id,h.reason,json_object('kind',h.entity_kind,'key',h.entity_key,'previous',substr(h.previous_json,1,4097),'current',substr(h.current_json,1,4097)),h.created_at,h.actor_id,(length(h.previous_json)>4096 OR length(h.current_json)>4096 OR length(h.reason)>4096) FROM release_requirement_history h WHERE h.actor_id=?) ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"decision-identity-authorship",source:"decision_identity_associations",purpose:"Attribute canonical decision identity associations",relationship:"direct",visibility:"restricted administrative",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture decisions"],humanReason:"Preserve identity mappings and review private decision references before disclosure.",sql:"SELECT canonical_id AS recordId,decision_id AS decisionId,source_digest AS sourceDigest,created_at AS createdAt FROM decision_identity_associations WHERE created_by=? ORDER BY created_at,canonical_id LIMIT ? OFFSET ?" },
	{ category:"architecture-decisions",source:"architecture_decisions",purpose:"Author/own technical decisions",relationship:"direct",visibility:"private or public per decision",treatment:"MANUAL CONTENT REVIEW",dependencies:["alternatives","changes","comments","architecture history","evidence"],humanReason:"Free text, frozen snapshots and private/public visibility require item-level review.",sql:"SELECT d.id AS recordId,d.title,d.decision_class AS decisionClass,substr(d.problem,1,4097) AS problem,substr(d.motivation,1,4097) AS motivation,substr(d.recommendation,1,4097) AS recommendation,substr(d.evidence_json,1,4097) AS evidenceJson,substr(d.frozen_snapshot_json,1,4097) AS frozenSnapshotJson,substr(d.state_note,1,1025) AS stateNote,substr(d.conclusion,1,4097) AS conclusion,d.question_state AS questionState,d.discord_topic_url AS discordTopicUrl,d.status,d.visibility,d.revision,d.author_id AS authorId,d.owner_id AS ownerId,d.created_at AS createdAt,d.updated_at AS updatedAt,d.published_at AS publishedAt,(length(d.problem)>4096 OR length(d.motivation)>4096 OR length(d.recommendation)>4096 OR length(d.evidence_json)>4096 OR length(d.frozen_snapshot_json)>4096 OR length(d.state_note)>1024 OR length(d.conclusion)>4096 OR length(d.discord_topic_url)>1000) AS contentTruncated FROM architecture_decisions d WHERE d.author_id=? OR d.owner_id=? ORDER BY d.updated_at,d.id LIMIT ?" },
	{ category:"architecture-comments-authored",source:"architecture_comments, comment history and Discord synchronization metadata",purpose:"Comments written by the collaborator and their synchronization state",relationship:"direct",visibility:"inherited from decision and archive state; Discord destinations are public topics",treatment:"MANUAL CONTENT REVIEW",dependencies:["decision visibility","revision history","Discord message metadata"],humanReason:"Discord message and topic IDs can identify a contributor; only the current comment body is retained as comment text.",sql:"SELECT c.id AS recordId,c.decision_id AS decisionId,substr(c.body,1,4097) AS body,c.created_at AS createdAt,c.edited_at AS editedAt,c.archived_at AS archivedAt,d.visibility,length(c.body)>4096 AS bodyTruncated,s.guild_id AS discordGuildId,s.forum_channel_id AS discordForumId,s.thread_id AS discordThreadId,s.message_id AS discordMessageId,s.origin AS syncOrigin,s.ordinal AS syncOrdinal,s.revision AS syncRevision,s.sync_state AS syncState,s.updated_at AS syncUpdatedAt,o.status AS deliveryStatus,o.attempts AS deliveryAttempts,o.last_error_code AS deliveryErrorCode,o.delivered_at AS deliveredAt,r.outcome AS discordReceiptOutcome,r.created_at AS discordReceiptCreatedAt,cl.revision AS lifecycleRevision,cl.state AS lifecycleState,cl.site_edited_at AS siteEditedAt,cl.discord_edited_at AS discordEditedAt,lo.operation AS lifecycleOperation,lo.status AS lifecycleDeliveryStatus,(SELECT json_group_array(json_object('revision',h.revision,'operation',h.operation,'source',h.source,'createdAt',h.created_at)) FROM (SELECT revision,operation,source,created_at FROM architecture_comment_history WHERE comment_id=c.id ORDER BY revision DESC LIMIT 100) h) AS lifecycleHistory,(SELECT json_group_array(json_object('eventId',lr.event_id,'eventKind',lr.event_kind,'outcome',lr.outcome,'createdAt',lr.created_at)) FROM (SELECT event_id,event_kind,outcome,created_at FROM discord_comment_lifecycle_receipts WHERE message_id=s.message_id ORDER BY created_at DESC LIMIT 100) lr) AS lifecycleReceipts FROM architecture_comments c JOIN architecture_decisions d ON d.id=c.decision_id LEFT JOIN discord_comment_sync s ON s.comment_id=c.id LEFT JOIN discord_comment_outbox o ON o.comment_id=c.id LEFT JOIN discord_comment_event_receipts r ON r.message_id=s.message_id LEFT JOIN discord_comment_lifecycle cl ON cl.comment_id=c.id LEFT JOIN discord_comment_lifecycle_outbox lo ON lo.comment_id=c.id WHERE c.author_id=? OR EXISTS(SELECT 1 FROM architecture_comment_history h WHERE h.comment_id=c.id AND h.actor_id=?) ORDER BY c.created_at,c.rowid LIMIT ?" },
	{ category:"architecture-elements-and-links",source:"architecture elements, relationships, evidence and work links",purpose:"Model technical components and work relationships",relationship:"direct and indirect",visibility:"public architecture model unless constrained",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture history","tasks","roadmap","decisions"],humanReason:"Descriptions, URLs and link context can contain incidental personal data.",sql:"SELECT 'element' AS recordType,e.id AS recordId,e.name AS label,e.kind,json_object('description',substr(e.description,1,4097),'responsibilities',substr(e.responsibilities_json,1,4097),'boundaries',substr(e.boundaries_json,1,4097),'contracts',substr(e.contracts_json,1,4097)) AS body,e.revision,e.created_by AS createdBy,e.updated_by AS updatedBy,e.created_at AS createdAt,e.updated_at AS updatedAt,NULL AS visibility,(length(e.description)>4096 OR length(e.responsibilities_json)>4096 OR length(e.boundaries_json)>4096 OR length(e.contracts_json)>4096) AS textTruncated FROM architecture_elements e WHERE e.created_by=? OR e.updated_by=? UNION ALL SELECT 'relationship',r.id,r.purpose,r.kind,json_object('meaning',substr(r.meaning,1,4097),'sourceId',r.source_id,'targetId',r.target_id),r.revision,r.created_by,r.created_by,r.created_at,r.created_at,NULL,length(r.purpose)>4096 OR length(r.meaning)>4096 FROM architecture_relationships r WHERE r.created_by=? OR r.source_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) OR r.target_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) UNION ALL SELECT 'work-link',w.id,w.link_kind,w.link_kind,json_object('taskId',w.task_id,'elementId',w.element_id,'decisionId',w.decision_id,'featureId',w.feature_id,'derivedFromDecision',w.derived_from_decision),NULL,w.created_by,w.created_by,w.created_at,w.created_at,NULL,0 FROM architecture_work_links w WHERE w.created_by=? OR w.task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) OR w.element_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) OR w.decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) OR w.derived_from_decision IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) UNION ALL SELECT 'evidence',v.id,v.label,'evidence',json_object('url',substr(v.url,1,1025),'description',substr(v.description,1,4097),'elementId',v.element_id,'taskId',v.task_id),NULL,v.created_by,v.created_by,v.created_at,v.created_at,NULL,(length(v.url)>1024 OR length(v.description)>4096) FROM architecture_evidence v WHERE v.created_by=? OR v.element_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) OR v.task_id IN (SELECT id FROM tasks WHERE created_by=? OR assignee_agent_id IN (SELECT id FROM agents WHERE collaborator_id=?)) ORDER BY createdAt,recordId LIMIT ?" },
	{ category:"architecture-supporting-records",source:"architecture_alternatives, architecture_changes, architecture_decision_elements, architecture_decision_links and architecture_apply_assertions",purpose:"Record supporting architecture decisions and applied technical changes",relationship:"direct and indirect",visibility:"inherited from decision or element",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture decisions","architecture elements","history"],humanReason:"Supporting JSON and references inherit their parent decision's visibility and may contain other contributors' information.",sql:"SELECT 'alternative' AS recordType,a.id AS recordId,a.decision_id AS parentId,a.created_by AS actorId,a.created_at AS occurredAt,a.title AS label,json_object('advantages',substr(a.advantages_json,1,4097),'disadvantages',substr(a.disadvantages_json,1,4097),'tradeoffs',substr(a.tradeoffs_json,1,4097)) AS content,(length(a.advantages_json)>4096 OR length(a.disadvantages_json)>4096 OR length(a.tradeoffs_json)>4096) AS contentTruncated FROM architecture_alternatives a LEFT JOIN architecture_decisions d ON d.id=a.decision_id WHERE a.created_by=? OR d.author_id=? OR d.owner_id=? UNION ALL SELECT 'change',c.decision_id,c.decision_id,c.applied_by,c.applied_at,'Applied decision change',substr(c.changes_json,1,4097),length(c.changes_json)>4096 FROM architecture_changes c JOIN architecture_decisions d ON d.id=c.decision_id WHERE c.applied_by=? OR d.author_id=? OR d.owner_id=? UNION ALL SELECT 'decision-element',x.decision_id||':'||x.element_id,x.decision_id,NULL,NULL,'Decision element link',json_object('elementId',x.element_id),0 FROM architecture_decision_elements x WHERE x.decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) OR x.element_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) UNION ALL SELECT 'decision-link',l.decision_id||':'||l.related_decision_id||':'||l.relation,l.decision_id,NULL,NULL,l.relation,json_object('relatedDecisionId',l.related_decision_id),0 FROM architecture_decision_links l WHERE l.decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) OR l.related_decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) UNION ALL SELECT 'apply-assertion',q.decision_id||':assertion',q.decision_id,NULL,NULL,'Apply assertion',json_object('assertionOk',q.assertion_ok),0 FROM architecture_apply_assertions q WHERE q.decision_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?) ORDER BY occurredAt,recordId LIMIT ?" },
	{ category:"architecture-history",source:"architecture_history",purpose:"Preserve revision/provenance records",relationship:"direct and indirect",visibility:"row/entity visibility",treatment:"MANUAL CONTENT REVIEW",dependencies:["architecture decisions/elements/relationships"],humanReason:"Snapshots may repeat old identities or third-party content; each is bounded and marked if truncated.",sql:"SELECT h.id AS recordId,h.entity_type AS entityType,h.entity_id AS entityId,h.revision,h.operation,substr(h.reason,1,4097) AS reason,substr(h.snapshot_json,1,4097) AS snapshotJson,h.created_at AS createdAt,h.visibility,length(h.reason)>4096 OR length(h.snapshot_json)>4096 AS snapshotTruncated FROM architecture_history h WHERE h.actor_id=? OR (h.entity_type='decision' AND h.entity_id IN (SELECT id FROM architecture_decisions WHERE author_id=? OR owner_id=?)) OR (h.entity_type='element' AND h.entity_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?)) OR (h.entity_type='relationship' AND h.entity_id IN (SELECT id FROM architecture_relationships WHERE created_by=? OR source_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?) OR target_id IN (SELECT id FROM architecture_elements WHERE created_by=? OR updated_by=?))) ORDER BY h.created_at,h.id LIMIT ?" },
	{ category:"project-context",source:"project_context",purpose:"Maintain shared guidance for contributors and agents",relationship:"direct updater, shared content",visibility:"shared project context",treatment:"MANUAL CONTENT REVIEW",dependencies:["all contributors using shared context"],humanReason:"Shared text may contain third-party data; included for the updater but requires review.",sql:"SELECT id AS recordId,substr(content,1,4097) AS content,updated_at AS updatedAt,updated_by AS updatedBy,length(content)>4096 AS contentTruncated FROM project_context WHERE updated_by=? ORDER BY id LIMIT ?" },
];

const requiredRelations = PRIVACY_REQUIRED_SOURCES.flatMap((source) => source.queries.map((query) => `${source.table}→${query}`));
const querySourceTables: Record<string, string[]> = {
	"profile":["collaborators"], "agents":["agents"], "credential-metadata":["tokens","agents"], "sessions":["web_sessions"],
	"tasks":["tasks","agents"], "task-dependencies":["task_dependencies","tasks","agents"], "reservations":["tasks","agents"],
	"submissions":["submissions","agents"], "reviews-authored":["reviews"], "reviews-on-submissions":["reviews","submissions","agents"],
	"integrations":["integrations","submissions","agents"], "activity-authored":["activity","tasks","agents"], "project-context":["project_context"],
	"recognition-received":["collaborator_recognitions"], "recognition-authored":["collaborator_recognitions"], "discord-publications":["discord_event_outbox","discord_entity_links","tasks","agents","architecture_decisions","architecture_history"],
	"external-identities":["external_identities"], "external-oauth-flows":["discord_link_flows"], "external-identity-audit":["account_identity_audit"],
	"roadmap-authorship":["roadmap_feature_status","roadmap_feature_evidence","roadmap_change_history"],
	"roadmap-linked-records":["roadmap_catalog_imports","roadmap_feature_tasks","roadmap_features","tasks","agents"],
	"release-authorship":["release_acceptance_criteria","release_acceptance_history","decision_contract_revisions","task_contract_requirements","task_release_holds","release_requirement_history"],
	"decision-identity-authorship":["decision_identity_associations"], "architecture-decisions":["architecture_decisions"], "architecture-comments-authored":["architecture_comments","architecture_comment_history","architecture_decisions","discord_comment_sync","discord_comment_outbox","discord_comment_event_receipts","discord_comment_lifecycle","discord_comment_lifecycle_outbox","discord_comment_lifecycle_receipts"],
	"architecture-elements-and-links":["architecture_elements","architecture_relationships","architecture_evidence","architecture_work_links","architecture_decisions","tasks","agents"],
	"architecture-supporting-records":["architecture_alternatives","architecture_changes","architecture_decision_elements","architecture_decision_links","architecture_apply_assertions","architecture_decisions","architecture_elements"],
	"architecture-history":["architecture_history","architecture_decisions","architecture_elements","architecture_relationships"],
};

function paramsFor(query: QueryDefinition, subject: string, limit: number, offset: number): (string | number)[] {
	const page = [limit + 1, offset];
	switch (query.category) {
		case "profile": return [subject];
		case "architecture-comments-authored": return [subject,subject,...page];
		case "external-identities": case "external-identity-audit": case "external-oauth-flows": case "sessions": case "agents": case "reservations": case "reviews-authored": case "recognition-received": case "recognition-authored": case "project-context": return [subject, ...page];
		case "credential-metadata": return [subject,subject,...page];
		case "tasks": case "integrations": return [subject,subject,...page];
		case "submissions": return [subject,...page];
		case "task-dependencies": return [subject,subject,subject,subject,...page];
		case "reviews-on-submissions": return [subject,subject,...page];
		case "activity-authored": return [subject,subject,subject,subject,...page];
		case "roadmap-authorship": return [subject,subject,subject,subject,subject,...page];
		case "roadmap-linked-records": return [subject,subject,subject,subject,subject,...page];
		case "discord-publications": return [...Array(8).fill(subject),...page];
		case "release-authorship": return [...Array(10).fill(subject),...page];
		case "decision-identity-authorship": return [subject,...page];
		case "architecture-decisions": return [subject,subject,...page];
		case "architecture-elements-and-links": return [...Array(21).fill(subject),...page];
		case "architecture-supporting-records": return [...Array(16).fill(subject),...page];
		case "architecture-history": return [subject,subject,subject,subject,subject,subject,subject,subject,subject,subject,...page];
		default: throw new Error(`No bound-parameter contract exists for ${query.category}.`);
	}
}

function utf8Bytes(value: string) { return new TextEncoder().encode(value).byteLength; }
function truncateUtf8(value: string, maxBytes: number, maxCharacters = Number.POSITIVE_INFINITY): { value: string; truncated: boolean } {
	let bytes = 0, characters = 0, result = "";
	for (const point of value) {
		const length = utf8Bytes(point);
		if (bytes + length > maxBytes || characters + 1 > maxCharacters) return { value:result, truncated:true };
		result += point; bytes += length; characters++;
	}
	return { value:result, truncated:false };
}
function scrubUrl(value: string): { value: string; changed: boolean } {
	let changed = false;
	const userInfo = value.replace(/(https?:\/\/)[^/@\s:]+:[^/@\s]+@/gi, (_match, prefix) => { changed=true; return `${prefix}[REDACTED]@`; });
	const queryScrubbed = userInfo.replace(/([?&](?:access[_-]?token|refresh[_-]?token|token|secret|password|api[_-]?key|code|state|client[_-]?secret)=)[^&#\s]*/gi, (_match, prefix) => { changed=true; return `${prefix}[REDACTED]`; });
	return {value:queryScrubbed,changed};
}
type SafeResult = { value?: unknown; omitted: string[]; truncated: boolean; changed: boolean };
function safeValue(value: unknown, path: string, depth = 0, layer = 0, structured = false): SafeResult {
	if (depth > MAX_JSON_DEPTH) return {omitted:[path],truncated:false,changed:true};
	if (Array.isArray(value)) {
		const out: unknown[] = [], omitted: string[] = []; let truncated=false, changed=false;
		for (let i=0;i<value.length;i++) {
			const item=safeValue(value[i],`${path}[${i}]`,depth+1,layer,false);
			if (item.value !== undefined) out.push(item.value);
			omitted.push(...item.omitted); truncated ||= item.truncated; changed ||= item.changed;
		}
		return {value:out,omitted,truncated,changed};
	}
	if (value && typeof value === "object") {
		const out: Record<string,unknown> = {}, omitted: string[] = []; let truncated=false, changed=false;
		for (const [key,itemValue] of Object.entries(value as Record<string,unknown>)) {
			const itemPath = `${path}.${key}`;
			if (SECRET_KEY.test(key)) { omitted.push(itemPath); changed=true; continue; }
			const item=safeValue(itemValue,itemPath,depth+1,layer,STRUCTURED_KEY.test(key));
			if (item.value !== undefined) out[key]=item.value;
			omitted.push(...item.omitted); truncated ||= item.truncated; changed ||= item.changed;
		}
		return {value:out,omitted,truncated,changed};
	}
	if (typeof value === "string") {
		const bounded=truncateUtf8(value,MAX_FIELD_BYTES,MAX_FIELD_CHARS); let text=bounded.value, omitted: string[]=[], changed=bounded.truncated, truncated=bounded.truncated;
		const looksStructured=structured || JSON_LIKE.test(text.trim());
		if (looksStructured) {
			if (bounded.truncated || utf8Bytes(text)>MAX_JSON_BYTES) return {omitted:[path],truncated:true,changed:true};
			let parsed: unknown;
			try { parsed=JSON.parse(text); } catch { return {omitted:[path],truncated:false,changed:true}; }
			if (typeof parsed === "string" && (JSON_LIKE.test(parsed.trim()) || layer+1<MAX_SERIALIZED_JSON_LAYERS && structured)) {
				if (layer+1>=MAX_SERIALIZED_JSON_LAYERS) return {omitted:[path],truncated:false,changed:true};
				const nested=safeValue(parsed,path,depth+1,layer+1,structured);
				return {...nested,changed:true};
			}
			return safeValue(parsed,path,depth+1,layer+1,false);
		}
		const url=scrubUrl(text); text=url.value; changed ||= url.changed;
		return {value:text,omitted,truncated,changed};
	}
	return {value,omitted:[],truncated:false,changed:false};
}
function transformRows(query: QueryDefinition, rows: PrivacyRow[]) {
	return rows.map((source) => {
		const row={...source,relationship:source.relationship??query.relationship} as PrivacyRow;
		const truncatedFields=Object.entries(row).filter(([key,value])=>key.endsWith("Truncated")&&Number(value)===1).map(([key])=>key.replace(/Truncated$/,""));
		for (const key of Object.keys(row)) if (key.endsWith("Truncated")) delete row[key];
		const omittedFields: string[]=[], reviewFields: string[]=[], sanitizedFields: string[]=[];
		for (const [key,value] of Object.entries(row)) {
			if (key==="relationship" || value===null || value===undefined) continue;
			if (typeof value === "string" && TEXT_KEY.test(key)) reviewFields.push(key);
			const safe=safeValue(value,key,0,0,STRUCTURED_KEY.test(key));
			if (safe.value===undefined) { delete row[key]; omittedFields.push(...(safe.omitted.length?safe.omitted:[key])); }
			else row[key]=safe.value;
			omittedFields.push(...safe.omitted); if(safe.truncated)truncatedFields.push(key); if(safe.changed && !safe.omitted.length){reviewFields.push(key);sanitizedFields.push(key);}
		}
		if (truncatedFields.length) omittedFields.push(...truncatedFields.map((key)=>`${key} (truncated)`));
		row.truncatedFields=[...new Set(truncatedFields)];
		row.omittedFields=[...new Set(omittedFields)];
		row.reviewFields=[...new Set(reviewFields)];
		row.sanitizedFields=[...new Set(sanitizedFields)];
		row.manualReviewRequired=Boolean(reviewFields.length||omittedFields.length||query.humanReason);
		return row;
	});
}

function coverageSnapshot(catalog: QueryDefinition[]) {
	const categories=[...new Set(catalog.map((query)=>query.category))];
	const relations=[...new Set(catalog.flatMap((query)=>(querySourceTables[query.category]??[]).map((table)=>`${table}→${query.category}`)))];
	return {categories,relations};
}
export function validatePrivacyCoverage(implemented = coverageSnapshot(queryCatalog)) {
	const requiredCategories:string[]=[...PRIVACY_REQUIRED_CATEGORIES];
	const requiredRelations=requiredRelationsForContract();
	const missingCategories=requiredCategories.filter((category)=>!implemented.categories.includes(category));
	const unexpectedCategories=implemented.categories.filter((category)=>!requiredCategories.includes(category));
	const missingRelations=requiredRelations.filter((relation)=>!implemented.relations.includes(relation));
	const unexpectedRelations=implemented.relations.filter((relation)=>!requiredRelations.includes(relation));
	const queryParameterMismatches=queryCatalog.filter((query)=>{
		const sql=query.category==="profile"?query.sql:queryPageSql(query);
		return (sql.match(/\?/g)?.length??0)!==paramsFor(query,"privacy-coverage-subject",PAGE_SIZE_MAX,0).length;
	}).map((query)=>query.category);
	const sourceStatus=PRIVACY_REQUIRED_SOURCES.map((source)=>({table:source.table,queries:source.queries,directReferences:source.directReferences,indirectReferences:source.indirectReferences,personalFields:source.personalFields,manualReview:source.manualReview,covered:source.queries.every((category)=>implemented.categories.includes(category)&&implemented.relations.includes(`${source.table}→${category}`))}));
	const valid=!missingCategories.length&&!unexpectedCategories.length&&!missingRelations.length&&!unexpectedRelations.length&&!queryParameterMismatches.length&&sourceStatus.every((source)=>source.covered);
	return {valid,requiredCategories,implementedCategories:implemented.categories,missingCategories,unexpectedCategories,requiredRelations,implementedRelations:implemented.relations,missingRelations,unexpectedRelations,queryParameterMismatches,sources:sourceStatus,excludedSources:PRIVACY_EXCLUDED_SOURCES};
}
function requiredRelationsForContract() { return [...new Set(requiredRelations)]; }
function originFor(category:string): string {
	if(category==="profile")return "GitHub OAuth and RustKore account settings";
	if(category.startsWith("external-"))return category==="external-identities"||category==="external-oauth-flows"?"Discord OAuth and RustKore linking flow":"RustKore account-linking audit";
	if(["sessions","credential-metadata","agents"].includes(category))return "RustKore authentication and agent operations";
	if(category.includes("architecture"))return "RustKore users, operators and shared architecture records";
	if(category.includes("roadmap"))return "RustKore users, operators and shared roadmap records";
	if(category.startsWith("release"))return "RustKore users, operators and shared release records";
	if(category==="discord-publications")return "RustKore task events linked to the official Discord destination";
	return "RustKore collaboration data; some references originate in GitHub";
}
function selectorFor(category:string,row:PrivacyRow,offset:number,index:number) {
	if(typeof row.recordType==="string"&&typeof row.recordId==="string")return {key:"recordType+recordId",value:`${row.recordType}:${row.recordId}`,stable:true};
	if(typeof row.recordId==="string"&&row.recordId) return {key:"recordId",value:row.recordId,stable:true};
	if(typeof row.taskId==="string"&&typeof row.dependsOnId==="string")return {key:"taskId+dependsOnId",value:`${row.taskId}:${row.dependsOnId}`,stable:true};
	if(typeof row.taskId==="string")return {key:"taskId",value:row.taskId,stable:true};
	if(typeof row.provider==="string")return {key:"provider",value:row.provider,stable:true};
	if(typeof row.createdAt==="number"||typeof row.expiresAt==="number")return {key:"createdAt+expiresAt",value:`${row.createdAt??""}:${row.expiresAt??""}`,stable:false};
	return {key:"category-page-position",value:`${category}:${offset+index}`,stable:false};
}
function exportFields(category:string,row:PrivacyRow) {
	const safeStringKeys=new Set(["profile: name","profile: githubLogin","external-identities: username","external-identities: displayName","agents: name"]);
	const profileExportFields=new Set(["name","githubUserId","githubLogin","reviewerEnabled","suspendedAt","operationallyClosedAt","createdAt"]);
	const out:Record<string,unknown>={},withheld:string[]=[];
	for(const [key,value] of Object.entries(row)){
		if(["manualReviewRequired","truncatedFields","omittedFields","reviewFields","sanitizedFields","relationship"].includes(key))continue;
		if(category==="profile"&&!profileExportFields.has(key)){withheld.push(key);continue;}
		if(value===null||typeof value!=="object"&&typeof value!=="string"){out[key]=value;continue;}
		if(typeof value==="string"&&safeStringKeys.has(`${category}: ${key}`)&&!row.omittedFields?.includes(key)){out[key]=value;continue;}
		withheld.push(key);
	}
	return {record:out,withheld};
}
function compactBytes(value:unknown) { return utf8Bytes(JSON.stringify(value)); }
function setSerializedBytes(report:Record<string,any>) {
	report.coverage.serializedBytes=0;
	report.coverage.serializedBytes=compactBytes(report);
	report.coverage.serializedBytes=compactBytes(report);
	return report.coverage.serializedBytes as number;
}
function queryPageSql(query:QueryDefinition) {
	if(query.category==="profile")return query.sql;
	return query.sql.replace(/LIMIT\s+(?:\?|1)\s*$/i,"LIMIT ? OFFSET ?");
}
function getMetric(meta:D1Meta|undefined,key:"duration"|"rows_read") {
	const value=key==="duration"?meta?.timings?.sql_duration_ms??meta?.duration:meta?.rows_read;
	return typeof value==="number"&&Number.isFinite(value)?value:null;
}
export async function inspectPrivacyQueryPlans(db:D1Database) {
	const result=[];
	for(const query of queryCatalog){
		const sql=query.category==="profile"?query.sql:queryPageSql(query);
		const params=paramsFor(query,"privacy-plan-only",PAGE_SIZE_MAX,0);
		let rows;
		try { rows=await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...params).all<Record<string,unknown>>(); }
		catch { throw new Error(`Privacy query plan failed for category: ${query.category}`); }
		result.push({category:query.category,source:query.source,plan:(rows.results??[]).map((row)=>row.detail)});
	}
	return result;
}
export async function buildPrivacyInventory(db:D1Database,collaboratorId:string,options:{mode?:PrivacyMode;limitPerCategory?:number;offsetPerCategory?:number;category?:string}={}) {
	if(typeof collaboratorId!=="string"||!collaboratorId.trim()||collaboratorId.length>128)throw new Error("Provide a valid collaborator ID.");
	const mode=options.mode??"inventory";
	const limit=Math.max(1,Math.min(PAGE_SIZE_MAX,Number.isInteger(options.limitPerCategory)?options.limitPerCategory!:PAGE_SIZE_MAX));
	const offset=Math.max(0,Math.min(OFFSET_MAX,Number.isInteger(options.offsetPerCategory)?options.offsetPerCategory!:0));
	const coverage=validatePrivacyCoverage(); if(!coverage.valid)throw new Error("Privacy inventory category or relation coverage is incomplete.");
	if(options.category&&!coverage.requiredCategories.includes(options.category as typeof PRIVACY_REQUIRED_CATEGORIES[number]))throw new Error("Unknown privacy category.");
	const profileQuery=queryCatalog[0];
	const profileQueryResult=await db.prepare(profileQuery.sql).bind(collaboratorId).all<PrivacyRow>();
	const profileResult=profileQueryResult.results?.[0];
	if(!profileResult)throw new Error("No collaborator was found for the supplied reference.");
	const profileMeta=(profileQueryResult as unknown as {meta?:D1Meta}).meta;
	const profileDuration=getMetric(profileMeta,"duration"), profileRowsRead=getMetric(profileMeta,"rows_read");
	const profileRecord=transformRows(profileQuery,[profileResult])[0];
	const queries=options.category?queryCatalog.filter((query)=>query.category===options.category):queryCatalog;
	const outputLimit=mode==="plan"?MAX_PLAN_BYTES:mode==="export"?MAX_JSON_BYTES:MAX_INVENTORY_BYTES;
	let bytesUsed=32*1024, recordsReturned=0, recordsExamined=0, queryCount=1, totalDurationMs=profileDuration??0, durationSamples=profileDuration===null?0:1, rowsReadTotal=profileRowsRead??0, rowsReadAvailable=profileRowsRead!==null, stopForBudget=false;
	const categories:Array<Record<string,any>>=[];
	const makeCategory=(query:QueryDefinition,status:string):Record<string,any>=>({category:query.category,source:query.source,origin:originFor(query.category),purpose:query.purpose,visibility:query.visibility,relationship:query.relationship,treatment:query.treatment,dependencies:query.dependencies,offset,limit,status,records:[] as PrivacyRow[],returned:0,examined:0,hasMore:false,nextOffset:null as number|null,...(query.humanReason?{humanReviewReason:query.humanReason}:{})});
	const includeProfile=!options.category||options.category==="profile";
	const initial=includeProfile?[{category:"profile",source:profileQuery.source,origin:originFor("profile"),purpose:profileQuery.purpose,visibility:profileQuery.visibility,relationship:"direct",treatment:profileQuery.treatment,dependencies:profileQuery.dependencies,offset:0,limit:1,status:"complete",pageComplete:true,categoryComplete:true,contentComplete:profileRecord.omittedFields?.length===0&&profileRecord.truncatedFields?.length===0&&profileRecord.sanitizedFields?.length===0,records:[profileRecord],returned:1,examined:1,hasMore:false,nextOffset:null}]:[];
	if(initial.length){categories.push(...initial);recordsReturned++;recordsExamined++;bytesUsed+=compactBytes(initial[0].records[0]);}
	let humanReviewRequired=false, anyIncomplete=false, omittedRecordCount=0;
	for(const query of queries.filter((item)=>item.category!=="profile")){
		const category=makeCategory(query,"pending");categories.push(category);
		if(stopForBudget){category.status="not-run-global-budget";category.hasMore=true;category.nextOffset=offset;anyIncomplete=true;continue;}
		try{
			const sql=queryPageSql(query), params=paramsFor(query,collaboratorId,limit,offset), result=await db.prepare(sql).bind(...params).all<PrivacyRow>();
			queryCount++;
			const meta=(result as unknown as {meta?:D1Meta}).meta;
			const duration=getMetric(meta,"duration"); if(duration!==null){totalDurationMs+=duration;durationSamples++;}
			const rowsRead=getMetric(meta,"rows_read"); if(rowsRead===null)rowsReadAvailable=false; else rowsReadTotal+=rowsRead;
			const rows=result.results??[]; category.examined=rows.length; recordsExamined+=rows.length;
			const pageRows=rows.slice(0,limit), transformed=transformRows(query,pageRows);
			category.hasMore=rows.length>limit;
			for(let index=0;index<transformed.length;index++){
				const row=transformed[index];
				const estimated=compactBytes(row);
				if(bytesUsed+estimated>outputLimit){category.hasMore=true;category.status="partial-byte-budget";category.nextOffset=offset+index;omittedRecordCount+=transformed.length-index;stopForBudget=true;anyIncomplete=true;break;}
				category.records.push(row);category.returned++;recordsReturned++;bytesUsed+=estimated;
				if(row.manualReviewRequired)humanReviewRequired=true;
				if(row.omittedFields?.length||row.truncatedFields?.length)anyIncomplete=true;
			}
			if(category.status==="pending")category.status=category.hasMore?"partial-page":"complete";
			if(category.hasMore){category.nextOffset=category.nextOffset??offset+pageRows.length;anyIncomplete=true;}
			category.pageComplete=category.status==="complete"||category.status==="partial-page";
			category.categoryComplete=category.pageComplete&&offset===0&&!category.hasMore;
			category.contentComplete=category.records.every((row:PrivacyRow)=>row.omittedFields?.length===0&&row.truncatedFields?.length===0&&row.sanitizedFields?.length===0);
		}catch{
			queryCount++;category.status="query-failed";category.hasMore=true;category.nextOffset=offset;category.pageComplete=false;category.categoryComplete=false;category.contentComplete=false;category.error="query-failed";anyIncomplete=true;
		}
	}
	const included=new Set(categories.map((category)=>category.category));
	const omittedCategories=coverage.requiredCategories.filter((category)=>!included.has(category));
	if(omittedCategories.length)anyIncomplete=true;
	const generatedAt=new Date().toISOString();
	const subject={collaboratorId:profileRecord.recordId,githubLogin:typeof profileRecord.githubLogin==="string"?profileRecord.githubLogin:null};
	const pagesComplete=categories.every((category)=>category.pageComplete===true);
	const inventoryComplete=coverage.requiredCategories.every((category)=>categories.some((item)=>item.category===category&&item.categoryComplete===true));
	const contentComplete=categories.every((category)=>category.contentComplete===true);
	const coverageResult={valid:true,requiredCategories:coverage.requiredCategories,includedCategories:[...included],omittedCategories,queryCount,recordsReturned,recordsExamined,rowsRead:rowsReadAvailable?rowsReadTotal:null,sqlDurationMs:durationSamples?totalDurationMs:null,serializedBytes:bytesUsed,limitPerCategory:limit,offsetPerCategory:offset,pageComplete:pagesComplete,inventoryComplete,contentComplete,complete:inventoryComplete&&contentComplete,omittedRecordCountAtLeast:omittedRecordCount,excludedSources:PRIVACY_EXCLUDED_SOURCES.map(({table,reason})=>({table,reason}))};
	const reviewCategories=categories.filter((category)=>category.records.some((record:PrivacyRow)=>record.manualReviewRequired)||category.humanReviewReason||category.status!=="complete").map((category)=>category.category);
	const limitations=["This bounded inventory follows only the explicit covered references; incidental mentions and provider-held copies cannot be discovered exhaustively.","Text and JSON fields have character and UTF-8 byte caps. Truncated or invalid structured content is omitted and requires review.","Rows returned/examined here mean rows materialized by the query. D1 rows_read is null when the runtime does not report scan metrics.","Review a page's nextOffset with --category and --offset to continue local investigation; offsets can shift if source data changes.","Secret-like names and URL credentials are filtered, but this is not universal secret detection. Free text remains restricted and requires review."];
	const inventory={schemaVersion:"rustkore.privacy-inventory.v2",classification:"restricted-operational",generatedAt,subject,mode,coverage:coverageResult,categories,humanReviewRequired:humanReviewRequired||reviewCategories.length>0,humanReviewCategories:reviewCategories,limitations};
	const inventoryBytes=setSerializedBytes(inventory);
	if(mode==="inventory"){
		if(inventoryBytes>outputLimit)throw new Error("Privacy inventory exceeds its 4 MiB compact JSON safety limit; select one category page.");
		return inventory;
	}
	if(mode==="export"){
		const withheldCategories:string[]=[],reviewPending:string[]=[];
		const candidateCategories=categories.map((category)=>{
			const records=category.records.map((row:PrivacyRow,index:number)=>{
				const {record,withheld}=exportFields(category.category,row);
				const selector=selectorFor(category.category,row,category.offset,index);
				const pending=Boolean(withheld.length||row.manualReviewRequired||!selector.stable||category.humanReviewReason||category.status!=="complete");
				if(pending)reviewPending.push(`${category.category}:${selector.value}`);
				return {selector,fields:record,withheldFields:withheld,reviewState:pending?"pending-review":"candidate",...(row.omittedFields?.length?{sanitizationOmissions:row.omittedFields}:{}),...(row.sanitizedFields?.length?{sanitizedFields:row.sanitizedFields}:{}),...(row.truncatedFields?.length?{truncatedFields:row.truncatedFields}:{})};
			});
			if(!records.length&&(category.status!=="complete"||category.humanReviewReason))withheldCategories.push(category.category);
			const candidateContentComplete=category.categoryComplete===true&&records.every((record:any)=>record.reviewState==="candidate"&&record.withheldFields.length===0&&!record.sanitizationOmissions?.length&&!record.sanitizedFields?.length&&!record.truncatedFields?.length);
			return {category:category.category,source:category.source,origin:category.origin,purpose:category.purpose,visibility:category.visibility,records,status:category.status,pageComplete:category.pageComplete===true,categoryComplete:category.categoryComplete===true,contentComplete:candidateContentComplete,returned:category.returned,hasMore:category.hasMore,nextOffset:category.nextOffset,...(category.humanReviewReason?{humanReviewReason:category.humanReviewReason}:{})};
		});
		const candidateContentComplete=candidateCategories.every((category)=>category.contentComplete)&&withheldCategories.length===0;
		const candidateCoverage={...coverageResult,contentComplete:candidateContentComplete,complete:coverageResult.inventoryComplete&&candidateContentComplete};
		const candidate={schemaVersion:"rustkore.privacy-export-candidate.v1",classification:"candidate-not-for-delivery",generatedAt,subject,categories:candidateCategories,omittedCategories,withheldCategories:[...new Set(withheldCategories)],reviewPending,readyForDelivery:false,reviewStatus:"pending-human-review",coverage:candidateCoverage,limitations};
		if(setSerializedBytes(candidate)>MAX_JSON_BYTES)throw new Error("Privacy export candidate exceeds the 8 MiB compact JSON safety limit; use --category with a reviewed local page.");
		return candidate;
	}
	const operations=categories.flatMap((category)=>category.records.map((record:PrivacyRow,index:number)=>{
		const selector=selectorFor(category.category,record,category.offset,index);
		return {category:category.category,selector,recordId:typeof record.recordId==="string"?record.recordId:undefined,relationship:record.relationship??category.relationship,treatment:category.treatment,dependencies:category.dependencies,visibility:category.visibility,expectedImpact:category.treatment==="DELETE CANDIDATE"?"May invalidate access or remove a provider relation; review dependencies and concurrency.":category.treatment==="MANUAL CONTENT REVIEW"?"Review content, visibility, truncation and third-party references before selecting an action.":"Select any treatment only after purpose, dependencies and applicable decisions are reviewed.",reidentificationRisk:["submissions","integrations","architecture-history","roadmap-authorship","roadmap-linked-records"].includes(category.category)?"high: public URLs, commit SHAs or historical context may identify a contributor":category.relationship.includes("indirect")?"medium: relational links can identify the collaborator":"context-dependent; assess content and joins",manualReviewRequired:Boolean(record.manualReviewRequired||category.humanReviewReason||!selector.stable),reviewFields:record.reviewFields??[],omittedFields:record.omittedFields??[],sanitizedFields:record.sanitizedFields??[],truncatedFields:record.truncatedFields??[]};
	}));
	const plan={schemaVersion:"rustkore.privacy-treatment-plan.v2",classification:"restricted-diagnostic",generatedAt,subject,diagnosticOnly:true,applyAvailable:false,coverage:coverageResult,categories:categories.map(({category,source,status,offset,limit,returned,examined,hasMore,nextOffset,pageComplete,categoryComplete,contentComplete,error})=>({category,source,status,offset,limit,returned,examined,hasMore,nextOffset,pageComplete:pageComplete===true,categoryComplete:categoryComplete===true,contentComplete:contentComplete===true,...(error?{error}:{})})),operations,omittedCategories,humanReviewRequired:humanReviewRequired||anyIncomplete,limitations};
	if(setSerializedBytes(plan)>MAX_PLAN_BYTES)throw new Error("Privacy diagnostic plan exceeds its 2 MiB compact JSON safety limit; select one category page.");
	return plan;
}
