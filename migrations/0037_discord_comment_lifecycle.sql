PRAGMA foreign_keys = ON;

-- Lifecycle metadata and idempotency receipts keep the canonical comment in
-- architecture_comments; message bodies are never copied into the outbox.
CREATE TABLE discord_comment_lifecycle (
  comment_id TEXT PRIMARY KEY REFERENCES architecture_comments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  discord_edited_at TEXT,
  site_edited_at INTEGER,
  state TEXT NOT NULL DEFAULT 'synced' CHECK(state IN ('synced','pending','uncertain','blocked','site_edit_not_reflected','conflict','deleted')),
  updated_at INTEGER NOT NULL
);

CREATE TABLE architecture_comment_history (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES architecture_comments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision > 0),
  operation TEXT NOT NULL CHECK(operation IN ('created','edited','deleted','discord_edited')),
  actor_id TEXT REFERENCES collaborators(id),
  source TEXT NOT NULL CHECK(source IN ('site','discord')),
  created_at INTEGER NOT NULL,
  UNIQUE(comment_id,revision)
);
CREATE INDEX architecture_comment_history_comment ON architecture_comment_history(comment_id,revision);

CREATE TABLE discord_comment_lifecycle_receipts (
  event_id TEXT PRIMARY KEY CHECK(length(event_id) BETWEEN 1 AND 120),
  message_id TEXT NOT NULL CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
  event_kind TEXT NOT NULL CHECK(event_kind IN ('message_update','message_delete')),
  outcome TEXT NOT NULL CHECK(outcome IN ('updated','deleted','ignored','conflict','duplicate')),
  created_at INTEGER NOT NULL
);
CREATE INDEX discord_comment_lifecycle_receipts_created ON discord_comment_lifecycle_receipts(created_at,event_id);

-- One coalescing operation per comment. Repeated edits update the desired
-- revision; delivery reads the current canonical body at send time.
CREATE TABLE discord_comment_lifecycle_outbox (
  comment_id TEXT PRIMARY KEY REFERENCES architecture_comments(id) ON DELETE CASCADE,
  operation TEXT NOT NULL CHECK(operation IN ('edit','delete')),
  revision INTEGER NOT NULL CHECK(revision > 0),
  status TEXT NOT NULL CHECK(status IN ('pending','processing','uncertain','delivered','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  last_error TEXT CHECK(last_error IS NULL OR last_error IN ('destination_mismatch','author_mismatch','rate_limited','upstream_rejected','upstream_uncertain','authorization_revoked','authorization_unavailable')),
  updated_at INTEGER NOT NULL,
  CHECK((status='processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR status<>'processing')
);
CREATE INDEX discord_comment_lifecycle_outbox_due ON discord_comment_lifecycle_outbox(status,next_attempt_at,updated_at,comment_id);
