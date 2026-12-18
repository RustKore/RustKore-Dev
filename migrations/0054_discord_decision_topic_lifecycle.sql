CREATE TABLE discord_decision_topic_lifecycle (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  pending_action TEXT CHECK (pending_action IS NULL OR pending_action IN ('archive','reopen')),
  archive_timestamp TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
