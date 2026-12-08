CREATE TABLE discord_event_outbox (
  id TEXT PRIMARY KEY,
  source_activity_id TEXT NOT NULL UNIQUE REFERENCES activity(id),
  entity_type TEXT NOT NULL CHECK (entity_type = 'task'),
  entity_id TEXT NOT NULL REFERENCES tasks(id),
  destination_key TEXT NOT NULL CHECK (destination_key IN ('tasks', 'discussions', 'issues', 'releases')),
  aggregate_revision INTEGER NOT NULL CHECK (aggregate_revision > 0),
  notification_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_required IN (0, 1)),
  snapshot_completed INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_completed IN (0, 1)),
  notification_completed INTEGER NOT NULL DEFAULT 0 CHECK (notification_completed IN (0, 1)),
  notification_reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_reconcile_required IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('disabled', 'pending', 'processing', 'uncertain', 'published', 'blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (reconcile_required IN (0, 1)),
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code IN ('configuration', 'identity_mismatch', 'destination_mismatch', 'permissions', 'rate_limited', 'upstream_rejected', 'upstream_uncertain', 'invalid_response', 'storage')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  UNIQUE(entity_type, entity_id, destination_key, aggregate_revision),
  CHECK ((status = 'processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR status != 'processing')
);
CREATE INDEX discord_event_outbox_due ON discord_event_outbox(status, next_attempt_at, created_at, id);
CREATE INDEX discord_event_outbox_entity_order ON discord_event_outbox(entity_type, entity_id, destination_key, aggregate_revision, status);

CREATE TABLE discord_entity_links (
  entity_type TEXT NOT NULL CHECK (entity_type = 'task'),
  entity_id TEXT NOT NULL REFERENCES tasks(id),
  destination_key TEXT NOT NULL CHECK (destination_key IN ('tasks', 'discussions', 'issues', 'releases')),
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  starter_message_id TEXT NOT NULL,
  source_activity_id TEXT NOT NULL REFERENCES activity(id),
  processed_revision INTEGER NOT NULL CHECK (processed_revision > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(entity_type, entity_id, destination_key),
  UNIQUE(guild_id, channel_id, thread_id),
  UNIQUE(guild_id, channel_id, starter_message_id)
);
CREATE INDEX discord_entity_links_thread ON discord_entity_links(guild_id, channel_id, thread_id);
