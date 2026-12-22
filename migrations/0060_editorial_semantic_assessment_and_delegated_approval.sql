ALTER TABLE architecture_editorial_review_proposals
  ADD COLUMN review_method TEXT NOT NULL DEFAULT 'legacy_unknown'
  CHECK (review_method IN ('human','authorized_automation','legacy_unknown'));

ALTER TABLE architecture_editorial_review_operations
  ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'legacy_unknown'
  CHECK (approval_mode IN ('human','authorized_automation','not_an_approval','legacy_unknown'));

CREATE TABLE architecture_editorial_semantic_assessment_operations (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES collaborators(id),
  authorization_reference TEXT NOT NULL CHECK (length(authorization_reference) BETWEEN 1 AND 500),
  evaluator_id TEXT NOT NULL CHECK (length(evaluator_id) BETWEEN 1 AND 120),
  evaluator_identity_source TEXT NOT NULL CHECK (evaluator_identity_source='operator_asserted'),
  tool_name TEXT NOT NULL CHECK (length(tool_name) BETWEEN 1 AND 120),
  model_name TEXT NOT NULL DEFAULT '' CHECK (length(model_name) <= 120),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 80),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256)=64),
  created_at INTEGER NOT NULL
);

CREATE TABLE architecture_editorial_semantic_assessment_items (
  operation_id TEXT NOT NULL REFERENCES architecture_editorial_semantic_assessment_operations(id),
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256)=64),
  source_revision INTEGER NOT NULL CHECK (source_revision>0),
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  source_bundle_sha256 TEXT NOT NULL CHECK (length(source_bundle_sha256)=64),
  translation_revision INTEGER,
  translation_title TEXT,
  translation_problem TEXT,
  translation_conclusion TEXT,
  bilingual_equivalence TEXT NOT NULL CHECK (bilingual_equivalence IN ('equivalent','different','uncertain')),
  source_fidelity TEXT NOT NULL CHECK (source_fidelity IN ('faithful','divergent','uncertain')),
  discord_consistency TEXT NOT NULL CHECK (discord_consistency IN ('consistent','inconsistent','uncertain')),
  human_required INTEGER NOT NULL CHECK (human_required IN (0,1)),
  result TEXT NOT NULL CHECK (result IN ('ready_for_editorial_approval','requires_human','conflict')),
  findings_json TEXT NOT NULL CHECK (json_valid(findings_json)),
  findings_sha256 TEXT NOT NULL CHECK (length(findings_sha256)=64),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(operation_id,batch_id,decision_id),
  FOREIGN KEY(batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id)
);
CREATE INDEX architecture_editorial_semantic_assessment_current
  ON architecture_editorial_semantic_assessment_items(batch_id,decision_id,proposal_sha256,source_revision,source_sha256,created_at);

CREATE TABLE architecture_editorial_delegated_approval_operations (
  id TEXT PRIMARY KEY,
  semantic_operation_id TEXT NOT NULL REFERENCES architecture_editorial_semantic_assessment_operations(id),
  actor_id TEXT NOT NULL REFERENCES collaborators(id),
  authorization_reference TEXT NOT NULL CHECK (length(authorization_reference) BETWEEN 1 AND 500),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 80),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256)=64),
  created_at INTEGER NOT NULL
);
CREATE TABLE architecture_editorial_delegated_approval_items (
  operation_id TEXT NOT NULL REFERENCES architecture_editorial_delegated_approval_operations(id),
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256)=64),
  source_revision INTEGER NOT NULL CHECK (source_revision>0),
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  semantic_operation_id TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('approved','conflict','failed')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(operation_id,batch_id,decision_id),
  FOREIGN KEY(batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id),
  FOREIGN KEY(semantic_operation_id,batch_id,decision_id)
    REFERENCES architecture_editorial_semantic_assessment_items(operation_id,batch_id,decision_id)
);
