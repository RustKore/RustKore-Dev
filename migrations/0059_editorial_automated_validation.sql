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

ALTER TABLE discord_architecture_publication_review_history
  ADD COLUMN approval_kind TEXT NOT NULL DEFAULT 'human' CHECK (approval_kind IN ('human','automated'));
ALTER TABLE discord_architecture_publication_review_history
  ADD COLUMN validator_id TEXT NOT NULL DEFAULT '' CHECK (length(validator_id) <= 120);

CREATE TABLE discord_architecture_publication_copies_0059 (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  source_revision INTEGER NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  content_json TEXT NOT NULL CHECK (json_valid(content_json)),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256)=64),
  approval_state TEXT NOT NULL CHECK (approval_state IN ('draft','approved')),
  updated_by TEXT NOT NULL REFERENCES collaborators(id),
  reviewed_by TEXT REFERENCES collaborators(id),
  reviewed_at INTEGER,
  approval_kind TEXT NOT NULL DEFAULT 'human' CHECK (approval_kind IN ('human','automated')),
  validator_id TEXT NOT NULL DEFAULT '' CHECK (length(validator_id) <= 120),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (
    (approval_state='draft' AND reviewed_by IS NULL AND reviewed_at IS NULL AND validator_id='') OR
    (approval_state='approved' AND approval_kind='human' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND validator_id='') OR
    (approval_state='approved' AND approval_kind='automated' AND reviewed_by IS NULL AND reviewed_at IS NOT NULL AND length(validator_id)>0)
  )
);
INSERT INTO discord_architecture_publication_copies_0059(
  decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,approval_kind,validator_id,created_at,updated_at
)
SELECT decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,'human','',created_at,updated_at
FROM discord_architecture_publication_copies;
DROP TABLE discord_architecture_publication_copies;
ALTER TABLE discord_architecture_publication_copies_0059 RENAME TO discord_architecture_publication_copies;
