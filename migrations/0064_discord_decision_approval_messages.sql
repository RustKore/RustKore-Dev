-- Delivery identities refer to the existing architectural history, not a second approval system.
CREATE TABLE discord_decision_approval_messages (
  approval_history_id TEXT PRIMARY KEY REFERENCES architecture_history(id),
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  approval_revision INTEGER NOT NULL CHECK(approval_revision > 0),
  thread_id TEXT,
  message_id TEXT UNIQUE,
  delivery_state TEXT NOT NULL CHECK(delivery_state IN ('ready','sending','sent')),
  copy_sha256 TEXT NOT NULL CHECK(length(copy_sha256)=64),
  translation_sha256 TEXT NOT NULL CHECK(length(translation_sha256)=64),
  copy_json TEXT NOT NULL CHECK(json_valid(copy_json)),
  translation_json TEXT NOT NULL CHECK(json_valid(translation_json)),
  managed_pin INTEGER NOT NULL DEFAULT 0 CHECK(managed_pin IN (0,1)),
  pin_pending INTEGER NOT NULL DEFAULT 0 CHECK(pin_pending IN (0,1)),
  archive_completed INTEGER NOT NULL DEFAULT 0 CHECK(archive_completed IN (0,1)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK((delivery_state IN ('ready','sending') AND message_id IS NULL) OR (delivery_state='sent' AND message_id IS NOT NULL))
);
CREATE INDEX discord_decision_approval_messages_decision ON discord_decision_approval_messages(decision_id,approval_revision DESC);

-- A temporarily opened bot archive may be restored only if no new discussion appeared.
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN restore_after_refresh INTEGER NOT NULL DEFAULT 0 CHECK(restore_after_refresh IN (0,1));
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN restore_last_message_id TEXT;
