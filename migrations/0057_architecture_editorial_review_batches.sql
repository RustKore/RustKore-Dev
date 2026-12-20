CREATE TABLE architecture_decision_translations (
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  locale TEXT NOT NULL CHECK (locale IN ('en')),
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  problem TEXT NOT NULL CHECK (length(problem) BETWEEN 1 AND 4000),
  conclusion TEXT CHECK (conclusion IS NULL OR length(conclusion) <= 4000),
  updated_by TEXT NOT NULL REFERENCES collaborators(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (decision_id, locale)
);

CREATE TABLE architecture_editorial_review_batches (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL UNIQUE CHECK (length(package_id) BETWEEN 1 AND 120),
  package_sha256 TEXT NOT NULL CHECK (length(package_sha256) = 64),
  prepared_by TEXT REFERENCES collaborators(id),
  prepared_as TEXT NOT NULL CHECK (length(prepared_as) BETWEEN 1 AND 120),
  imported_by TEXT NOT NULL REFERENCES collaborators(id),
  imported_at INTEGER NOT NULL,
  authorization_reference TEXT NOT NULL CHECK (length(authorization_reference) BETWEEN 1 AND 500)
);

CREATE TABLE architecture_editorial_review_proposals (
  batch_id TEXT NOT NULL REFERENCES architecture_editorial_review_batches(id),
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  proposal_json TEXT NOT NULL CHECK (json_valid(proposal_json)),
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256) = 64),
  prepared_by TEXT REFERENCES collaborators(id),
  prepared_as TEXT NOT NULL CHECK (length(prepared_as) BETWEEN 1 AND 120),
  prepared_at INTEGER NOT NULL,
  review_state TEXT NOT NULL CHECK (review_state IN ('pending','approved','rejected','changes_requested','stale','applied','publication_pending','published','failed')),
  reviewed_by TEXT REFERENCES collaborators(id),
  reviewed_at INTEGER,
  reviewed_content_sha256 TEXT,
  review_result TEXT CHECK (review_result IS NULL OR review_result IN ('approved','rejected','changes_requested')),
  review_authorization_reference TEXT NOT NULL DEFAULT '' CHECK (length(review_authorization_reference) <= 500),
  review_rationale TEXT NOT NULL DEFAULT '' CHECK (length(review_rationale) <= 2000),
  review_operation_id TEXT,
  applied_by TEXT REFERENCES collaborators(id),
  applied_at INTEGER,
  publication_state TEXT NOT NULL DEFAULT 'not_applied' CHECK (publication_state IN ('not_applied','pending','published','failed')),
  last_error TEXT NOT NULL DEFAULT '' CHECK (length(last_error) <= 1000),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (batch_id, decision_id),
  CHECK ((reviewed_by IS NULL AND reviewed_at IS NULL AND reviewed_content_sha256 IS NULL AND review_result IS NULL) OR
         (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_content_sha256 IS NOT NULL AND review_result IS NOT NULL))
);
CREATE INDEX architecture_editorial_review_proposals_state
  ON architecture_editorial_review_proposals(review_state,updated_at,decision_id);

CREATE TABLE architecture_editorial_proposal_history (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('imported','edited','approved','rejected','changes_requested','stale','applied','published','failed')),
  source_revision INTEGER NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256) = 64),
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256) = 64),
  actor_id TEXT REFERENCES collaborators(id),
  actor_label TEXT NOT NULL CHECK (length(actor_label) BETWEEN 1 AND 120),
  operation_id TEXT,
  rationale TEXT NOT NULL DEFAULT '' CHECK (length(rationale) <= 2000),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id)
);
CREATE INDEX architecture_editorial_proposal_history_record
  ON architecture_editorial_proposal_history(batch_id,decision_id,created_at,id);

CREATE TABLE architecture_editorial_review_operations (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL CHECK (action IN ('approve','reject','request_changes','apply')),
  reviewer_id TEXT NOT NULL REFERENCES collaborators(id),
  authorization_reference TEXT NOT NULL CHECK (length(authorization_reference) BETWEEN 1 AND 500),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
  created_at INTEGER NOT NULL
);

CREATE TABLE architecture_editorial_review_operation_items (
  operation_id TEXT NOT NULL REFERENCES architecture_editorial_review_operations(id),
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  proposal_sha256 TEXT NOT NULL CHECK (length(proposal_sha256) = 64),
  result TEXT NOT NULL CHECK (result IN ('approved','rejected','changes_requested','applied','conflict','failed')),
  detail TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 1000),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (operation_id,batch_id,decision_id),
  FOREIGN KEY (batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id)
);
CREATE INDEX architecture_editorial_review_operation_items_proposal
  ON architecture_editorial_review_operation_items(batch_id,decision_id,created_at);

CREATE TABLE architecture_editorial_review_assertions (
  operation_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  assertion_ok INTEGER NOT NULL CHECK (assertion_ok = 1),
  PRIMARY KEY (operation_id,batch_id,decision_id)
);
