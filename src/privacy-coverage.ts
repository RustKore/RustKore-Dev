/** Independent privacy coverage contract derived from migrations/0001–0024. */
export const PRIVACY_REQUIRED_CATEGORIES = [
	"profile", "external-identities", "external-identity-audit", "external-oauth-flows", "sessions", "agents", "credential-metadata",
	"tasks", "task-dependencies", "reservations", "submissions", "reviews-authored", "reviews-on-submissions", "integrations", "activity-authored",
	"recognition-received", "recognition-authored", "discord-publications", "roadmap-authorship", "release-authorship", "architecture-decisions", "architecture-comments-authored",
	"architecture-elements-and-links", "architecture-supporting-records", "architecture-history", "project-context", "roadmap-linked-records",
] as const;

export type PrivacyCoverageSource = {
	table: string;
	personalFields: string[];
	directReferences: string[];
	indirectReferences: string[];
	queries: string[];
	manualReview: boolean;
};

/** Every subject-linked schema relation must map to a query key in privacy.ts. */
export const PRIVACY_REQUIRED_SOURCES: PrivacyCoverageSource[] = [
	{ table:"collaborators", personalFields:["name","github_user_id","github_login","avatar_url","created_at","reviewer_enabled","suspended_at"], directReferences:["id"], indirectReferences:[], queries:["profile"], manualReview:false },
	{ table:"agents", personalFields:["name","created_at"], directReferences:["collaborator_id"], indirectReferences:["id → tasks.assignee_agent_id → submissions.agent_id → reviews/integrations/activity"], queries:["agents","credential-metadata","tasks","task-dependencies","reservations","submissions","reviews-on-submissions","integrations","activity-authored","discord-publications","roadmap-linked-records","architecture-elements-and-links"], manualReview:true },
	{ table:"tokens", personalFields:["role","credential_scope","name","created_at","expires_at","revoked_at","last_used_at"], directReferences:["collaborator_id"], indirectReferences:["agent_id → agents.collaborator_id"], queries:["credential-metadata"], manualReview:true },
	{ table:"web_sessions", personalFields:["created_at","expires_at"], directReferences:["collaborator_id"], indirectReferences:[], queries:["sessions"], manualReview:false },
	{ table:"oauth_states", personalFields:["state_hash","code_verifier","expires_at","created_at"], directReferences:[], indirectReferences:[], queries:[], manualReview:true },
	{ table:"tasks", personalFields:["title","description","acceptance_criteria","created_at","updated_at","lease fields"], directReferences:["created_by"], indirectReferences:["assignee_agent_id → agents.collaborator_id","task_dependencies","submissions","integrations","activity","roadmap_feature_tasks","architecture_work_links","architecture_evidence","discord_event_outbox","discord_entity_links"], queries:["tasks","task-dependencies","reservations","activity-authored","discord-publications","roadmap-linked-records","architecture-elements-and-links"], manualReview:true },
	{ table:"task_dependencies", personalFields:["task_id","depends_on_id"], directReferences:[], indirectReferences:["either endpoint → tasks linked to collaborator"], queries:["task-dependencies"], manualReview:true },
	{ table:"submissions", personalFields:["commit_sha","pull_request_url","summary","submitted_github_user_id","submitted_github_login","created_at"], directReferences:[], indirectReferences:["agent_id → agents.collaborator_id","task_id → tasks.created_by/assignee_agent_id","reviews","integrations"], queries:["submissions","reviews-on-submissions","integrations"], manualReview:true },
	{ table:"reviews", personalFields:["reviewer_id","comment","created_at"], directReferences:["reviewer_id"], indirectReferences:["submission_id → submissions.agent_id → agents.collaborator_id"], queries:["reviews-authored","reviews-on-submissions"], manualReview:true },
	{ table:"integrations", personalFields:["commit SHAs","integrated_by","integrated_at"], directReferences:["integrated_by"], indirectReferences:["submission_id → submissions.agent_id → agents.collaborator_id"], queries:["integrations"], manualReview:true },
	{ table:"activity", personalFields:["actor_id","details_json","created_at"], directReferences:["actor_id"], indirectReferences:["task_id → tasks linked to collaborator"], queries:["activity-authored"], manualReview:true },
	{ table:"discord_event_outbox", personalFields:["source_activity_id","source_history_id","entity_id","destination_key","status","attempts","last_error_code","created_at","updated_at","published_at"], directReferences:[], indirectReferences:["entity_id → tasks.created_by/assignee_agent_id → agents.collaborator_id or architecture_decisions.author_id/owner_id"], queries:["discord-publications"], manualReview:true },
	{ table:"discord_entity_links", personalFields:["guild_id","channel_id","thread_id","starter_message_id","source_activity_id","created_at","updated_at"], directReferences:[], indirectReferences:["entity_id → tasks.created_by/assignee_agent_id → agents.collaborator_id or architecture_decisions.author_id/owner_id"], queries:["discord-publications"], manualReview:true },
	{ table:"project_context", personalFields:["content","updated_at"], directReferences:["updated_by"], indirectReferences:[], queries:["project-context"], manualReview:true },
	{ table:"collaborator_recognitions", personalFields:["rationale","awarded_at"], directReferences:["collaborator_id","awarded_by"], indirectReferences:[], queries:["recognition-received","recognition-authored"], manualReview:true },
	{ table:"external_identities", personalFields:["external_user_id","username","display_name","avatar_hash","linked_at","updated_at"], directReferences:["collaborator_id"], indirectReferences:[], queries:["external-identities"], manualReview:true },
	{ table:"discord_link_flows", personalFields:["stage","external_user_id","username","display_name","avatar_hash","expires_at","created_at"], directReferences:["collaborator_id"], indirectReferences:[], queries:["external-oauth-flows"], manualReview:true },
	{ table:"account_identity_audit", personalFields:["provider","action","created_at"], directReferences:["collaborator_id"], indirectReferences:[], queries:["external-identity-audit"], manualReview:true },
	{ table:"roadmap_catalog_imports", personalFields:["source_revision","imported_at"], directReferences:["imported_by"], indirectReferences:[], queries:["roadmap-linked-records"], manualReview:true },
	{ table:"roadmap_feature_status", personalFields:["state","change_reason","updated_at","verified_at"], directReferences:["updated_by","verified_by"], indirectReferences:["feature_id → roadmap_features"], queries:["roadmap-authorship"], manualReview:true },
	{ table:"roadmap_feature_evidence", personalFields:["url","label","description","created_at","invalidated_at"], directReferences:["created_by","invalidated_by"], indirectReferences:["feature_id → roadmap_features","task association → roadmap_feature_tasks"], queries:["roadmap-authorship"], manualReview:true },
	{ table:"roadmap_change_history", personalFields:["action","details_json","created_at"], directReferences:["actor_id"], indirectReferences:["feature_id → roadmap_features"], queries:["roadmap-authorship"], manualReview:true },
	{ table:"roadmap_feature_tasks", personalFields:["linked_at","updated_at"], directReferences:["linked_by","updated_by"], indirectReferences:["task_id → tasks linked to collaborator","feature_id → roadmap_features"], queries:["roadmap-linked-records"], manualReview:true },
	{ table:"roadmap_features", personalFields:["description","acceptance_criteria_json","upstream_references_json"], directReferences:[], indirectReferences:["feature_id → roadmap_feature_tasks → tasks linked to collaborator"], queries:["roadmap-linked-records"], manualReview:true },
	{ table:"release_acceptance_criteria", personalFields:["description","evidence_url","change_reason","verified_at","updated_at"], directReferences:["verified_by","updated_by"], indirectReferences:[], queries:["release-authorship"], manualReview:true },
	{ table:"release_acceptance_history", personalFields:["previous_json","current_json","reason","created_at"], directReferences:["actor_id"], indirectReferences:["criterion_id → release_acceptance_criteria"], queries:["release-authorship"], manualReview:true },
	{ table:"architecture_decisions", personalFields:["title","problem","motivation","recommendation","evidence_json","state_note","frozen_snapshot_json","conclusion","created_at","updated_at"], directReferences:["author_id","owner_id"], indirectReferences:["alternatives","changes","decision_elements","decision_links","apply_assertions","comments","history","evidence","work_links","discord_event_outbox","discord_entity_links"], queries:["architecture-decisions","architecture-comments-authored","architecture-history","architecture-elements-and-links","architecture-supporting-records","discord-publications"], manualReview:true },
	{ table:"architecture_alternatives", personalFields:["title","advantages_json","disadvantages_json","tradeoffs_json","created_at"], directReferences:["created_by"], indirectReferences:["decision_id → architecture_decisions.author_id/owner_id"], queries:["architecture-supporting-records"], manualReview:true },
	{ table:"architecture_changes", personalFields:["changes_json","applied_at"], directReferences:["applied_by"], indirectReferences:["decision_id → architecture_decisions.author_id/owner_id"], queries:["architecture-supporting-records"], manualReview:true },
	{ table:"architecture_decision_elements", personalFields:[], directReferences:[], indirectReferences:["decision_id → subject decision","element_id → subject-created/updated element"], queries:["architecture-supporting-records"], manualReview:true },
	{ table:"architecture_decision_links", personalFields:["relation"], directReferences:[], indirectReferences:["decision_id or related_decision_id → subject decision"], queries:["architecture-supporting-records"], manualReview:true },
	{ table:"architecture_apply_assertions", personalFields:["assertion_ok"], directReferences:[], indirectReferences:["decision_id → subject decision"], queries:["architecture-supporting-records"], manualReview:false },
	{ table:"architecture_comments", personalFields:["body","created_at","edited_at","archived_at"], directReferences:["author_id"], indirectReferences:["decision_id → subject decision"], queries:["architecture-comments-authored"], manualReview:true },
	{ table:"architecture_history", personalFields:["reason","snapshot_json","created_at"], directReferences:["actor_id"], indirectReferences:["entity_type/entity_id → subject decisions, elements, relationships or model","source_history_id → discord delivery metadata"], queries:["architecture-history","discord-publications"], manualReview:true },
	{ table:"architecture_elements", personalFields:["name","description","responsibilities_json","boundaries_json","contracts_json","created_at","updated_at"], directReferences:["created_by","updated_by"], indirectReferences:["parent_id","decision_elements","relationships","evidence","work_links"], queries:["architecture-elements-and-links","architecture-supporting-records","architecture-history"], manualReview:true },
	{ table:"architecture_relationships", personalFields:["purpose","meaning","created_at"], directReferences:["created_by"], indirectReferences:["source_id/target_id → subject-created/updated elements"], queries:["architecture-elements-and-links","architecture-history"], manualReview:true },
	{ table:"architecture_evidence", personalFields:["label","url","description","created_at"], directReferences:["created_by"], indirectReferences:["element_id → subject element","task_id → subject-linked task"], queries:["architecture-elements-and-links"], manualReview:true },
	{ table:"architecture_work_links", personalFields:["created_at"], directReferences:["created_by"], indirectReferences:["element_id,decision_id,task_id,feature_id,derived_from_decision"], queries:["architecture-elements-and-links"], manualReview:true },
	{ table:"architecture_sequences", personalFields:[], directReferences:[], indirectReferences:[], queries:[], manualReview:false },
];

/** Deliberate exclusions are explicit; they are not claims that the tables contain no personal values. */
export const PRIVACY_EXCLUDED_SOURCES = [
	{ table:"oauth_states", fields:["state_hash","code_verifier","expires_at"], reason:"Transient GitHub OAuth state has no collaborator foreign key or stable subject mapping. It contains authentication secrets and expired/unused attempts cannot safely be attributed to a person by this inventory." },
	{ table:"roadmap_categories", fields:["id","name","position"], reason:"Shared static taxonomy with no collaborator reference; feature content and attributable changes are covered through linked roadmap records." },
	{ table:"roadmap_milestones", fields:["name","objective","release_acceptance_json"], reason:"Shared release catalog has no subject reference; subject-linked release criteria/history and task-linked roadmap features are covered separately. Incidental mentions cannot be enumerated without a whole-content scan." },
	{ table:"architecture_sequences", fields:["name","next_value"], reason:"Global identifier counters contain no subject reference or authored content." },
];
