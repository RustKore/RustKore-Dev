ALTER TABLE discord_event_outbox ADD COLUMN publication_block_reason TEXT;

CREATE TABLE discord_architecture_publication_copies (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  source_revision INTEGER NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  content_json TEXT NOT NULL CHECK (json_valid(content_json)),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256)=64),
  approval_state TEXT NOT NULL CHECK (approval_state IN ('draft','approved')),
  updated_by TEXT NOT NULL REFERENCES collaborators(id),
  reviewed_by TEXT REFERENCES collaborators(id),
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK ((approval_state='draft' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR
         (approval_state='approved' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE discord_architecture_publication_review_history (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('draft_saved','approved','invalidated')),
  source_revision INTEGER NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256)=64),
  content_json TEXT NOT NULL CHECK (json_valid(content_json)),
  actor_id TEXT NOT NULL REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX discord_architecture_publication_review_history_decision
  ON discord_architecture_publication_review_history(decision_id,created_at,id);
