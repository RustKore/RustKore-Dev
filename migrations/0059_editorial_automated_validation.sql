CREATE TABLE architecture_editorial_automated_review_operations (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES collaborators(id),
  authorization_reference TEXT NOT NULL CHECK (length(authorization_reference) BETWEEN 1 AND 500),
  validator_id TEXT NOT NULL CHECK (length(validator_id) BETWEEN 1 AND 120),
  policy_version TEXT NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 80),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
  created_at INTEGER NOT NULL
);

CREATE TABLE architecture_editorial_automated_review_items (
  operation_id TEXT NOT NULL REFERENCES architecture_editorial_automated_review_operations(id),
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256) = 64),
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  result TEXT NOT NULL CHECK (result IN ('validated','requires_human','conflict')),
  evidence_json TEXT NOT NULL CHECK (json_valid(evidence_json)),
  evidence_sha256 TEXT NOT NULL CHECK (length(evidence_sha256) = 64),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (operation_id,batch_id,decision_id),
  FOREIGN KEY (batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id)
);
CREATE INDEX architecture_editorial_automated_review_items_current
  ON architecture_editorial_automated_review_items(batch_id,decision_id,proposal_sha256,source_revision,created_at);
