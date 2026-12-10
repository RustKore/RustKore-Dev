PRAGMA foreign_keys = ON;

-- M4 is separate from the M3 institutional publication outbox. No message body is duplicated here.
CREATE TABLE discord_comment_sync (
  comment_id TEXT PRIMARY KEY REFERENCES architecture_comments(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  guild_id TEXT NOT NULL CHECK(length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  forum_channel_id TEXT NOT NULL CHECK(length(forum_channel_id) BETWEEN 17 AND 20 AND forum_channel_id NOT GLOB '*[^0-9]*'),
  thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
  message_id TEXT UNIQUE CHECK(message_id IS NULL OR (length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*')),
  author_collaborator_id TEXT REFERENCES collaborators(id),
  origin TEXT NOT NULL CHECK(origin IN ('site','discord')),
  ordinal INTEGER NOT NULL CHECK(ordinal > 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  sync_state TEXT NOT NULL CHECK(sync_state IN ('pending','synced','uncertain','paused','blocked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK((origin='discord' AND message_id IS NOT NULL AND sync_state='synced') OR origin='site')
);
CREATE INDEX discord_comment_sync_decision ON discord_comment_sync(decision_id,created_at,comment_id);
CREATE UNIQUE INDEX discord_comment_sync_ordinal ON discord_comment_sync(decision_id,ordinal);

CREATE TABLE discord_comment_outbox (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL UNIQUE REFERENCES architecture_comments(id) ON DELETE CASCADE,
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  guild_id TEXT NOT NULL CHECK(length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  forum_channel_id TEXT NOT NULL CHECK(length(forum_channel_id) BETWEEN 17 AND 20 AND forum_channel_id NOT GLOB '*[^0-9]*'),
  thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
  status TEXT NOT NULL CHECK(status IN ('pending','processing','uncertain','delivered','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  last_error_code TEXT CHECK(last_error_code IS NULL OR last_error_code IN ('configuration','destination_mismatch','authorization_revoked','permissions','rate_limited','upstream_rejected','upstream_uncertain','invalid_response','storage')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  delivered_at INTEGER,
  CHECK((status='processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR status<>'processing')
);
CREATE INDEX discord_comment_outbox_due ON discord_comment_outbox(status,next_attempt_at,created_at,id);
CREATE INDEX discord_comment_outbox_decision ON discord_comment_outbox(decision_id,status,created_at,id);

-- Idempotency tombstones store identifiers and outcome only, never message content or unlinked author IDs.
CREATE TABLE discord_comment_event_receipts (
  message_id TEXT PRIMARY KEY CHECK(length(message_id) BETWEEN 17 AND 20 AND message_id NOT GLOB '*[^0-9]*'),
  guild_id TEXT NOT NULL CHECK(length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  forum_channel_id TEXT NOT NULL CHECK(length(forum_channel_id) BETWEEN 17 AND 20 AND forum_channel_id NOT GLOB '*[^0-9]*'),
  thread_id TEXT NOT NULL CHECK(length(thread_id) BETWEEN 17 AND 20 AND thread_id NOT GLOB '*[^0-9]*'),
  outcome TEXT NOT NULL CHECK(outcome IN ('accepted','ignored_topic','ignored_unlinked','ignored_unauthorized','ignored_private','ignored_closed','ignored_inactive')),
  created_at INTEGER NOT NULL
);
CREATE INDEX discord_comment_event_receipts_created ON discord_comment_event_receipts(created_at,message_id);

CREATE TABLE discord_comment_request_nonces (
  nonce TEXT PRIMARY KEY CHECK(length(nonce)=36),
  used_at INTEGER NOT NULL
);
CREATE INDEX discord_comment_request_nonces_used ON discord_comment_request_nonces(used_at);
