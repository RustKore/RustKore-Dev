-- Add public GitHub issues and releases to the existing Discord event pipeline.
-- The observed entity and event rows are the durable poll checkpoint: each page is
-- committed with its cursor and any resulting outbox event in one D1 batch.
CREATE TABLE discord_github_entities (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','release')),
  entity_id TEXT NOT NULL,
  repository_id TEXT NOT NULL,
  repository_name TEXT NOT NULL CHECK (repository_name IN ('RustKore/RustKore','RustKore/RustKore-Dev')),
  remote_id TEXT NOT NULL,
  issue_number INTEGER,
  public_json TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  prerelease INTEGER NOT NULL DEFAULT 0 CHECK (prerelease IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  last_event_id TEXT,
  last_operation TEXT CHECK (last_operation IS NULL OR last_operation IN ('opened','updated','closed','reopened','published','edited','withdrawn','baseline')),
  last_notification_required INTEGER NOT NULL DEFAULT 0 CHECK (last_notification_required IN (0,1)),
  observed_at INTEGER NOT NULL,
  PRIMARY KEY(entity_type,entity_id),
  UNIQUE(entity_type,repository_id,remote_id),
  CHECK ((entity_type='issue' AND issue_number IS NOT NULL AND issue_number > 0 AND published_at IS NULL AND prerelease=0)
    OR (entity_type='release' AND issue_number IS NULL AND published_at IS NOT NULL))
);
CREATE INDEX discord_github_entities_repository ON discord_github_entities(repository_id,entity_type,updated_at,remote_id);

CREATE TABLE discord_github_events (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','release')),
  entity_id TEXT NOT NULL,
  aggregate_revision INTEGER NOT NULL CHECK (aggregate_revision > 0),
  operation TEXT NOT NULL CHECK (operation IN ('opened','updated','closed','reopened','published','edited','withdrawn')),
  notification_required INTEGER NOT NULL CHECK (notification_required IN (0,1)),
  created_at INTEGER NOT NULL,
  UNIQUE(entity_type,entity_id,aggregate_revision),
  UNIQUE(id,entity_type,entity_id),
  FOREIGN KEY(entity_type,entity_id) REFERENCES discord_github_entities(entity_type,entity_id)
);
CREATE INDEX discord_github_events_entity_order ON discord_github_events(entity_type,entity_id,aggregate_revision);

CREATE TABLE discord_github_poll_sources (
  source_key TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL,
  repository_name TEXT NOT NULL CHECK (repository_name IN ('RustKore/RustKore','RustKore/RustKore-Dev')),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('issue','release')),
  activated_at INTEGER NOT NULL,
  watermark TEXT,
  scan_since TEXT,
  page INTEGER NOT NULL DEFAULT 1 CHECK (page > 0),
  initialized INTEGER NOT NULL DEFAULT 0 CHECK (initialized IN (0,1)),
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code IN ('rate_limited','upstream_rejected','upstream_uncertain','invalid_response','identity_mismatch','storage')),
  updated_at INTEGER NOT NULL,
  UNIQUE(repository_id,entity_type)
);
CREATE INDEX discord_github_poll_due ON discord_github_poll_sources(next_attempt_at,source_key);

CREATE TABLE discord_event_outbox_v32 (
  id TEXT PRIMARY KEY,
  source_activity_id TEXT UNIQUE,
  source_history_id TEXT UNIQUE REFERENCES architecture_history(id),
  source_github_event_id TEXT UNIQUE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','decision','issue','release')),
  entity_id TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id),
  decision_id TEXT REFERENCES architecture_decisions(id),
  github_entity_type TEXT,
  github_entity_id TEXT,
  destination_key TEXT NOT NULL CHECK (destination_key IN ('tasks','discussions','issues','releases')),
  aggregate_revision INTEGER NOT NULL CHECK (aggregate_revision > 0),
  status TEXT NOT NULL CHECK (status IN ('disabled','pending','processing','uncertain','published','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (reconcile_required IN (0,1)),
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code IN ('configuration','identity_mismatch','destination_mismatch','permissions','rate_limited','upstream_rejected','upstream_uncertain','invalid_response','storage')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  notification_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_required IN (0,1)),
  snapshot_completed INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_completed IN (0,1)),
  notification_completed INTEGER NOT NULL DEFAULT 0 CHECK (notification_completed IN (0,1)),
  notification_reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_reconcile_required IN (0,1)),
  UNIQUE(entity_type,entity_id,destination_key,aggregate_revision),
  FOREIGN KEY(source_activity_id,task_id) REFERENCES activity(id,task_id),
  FOREIGN KEY(source_github_event_id,entity_type,entity_id) REFERENCES discord_github_events(id,entity_type,entity_id),
  FOREIGN KEY(github_entity_type,github_entity_id) REFERENCES discord_github_entities(entity_type,entity_id),
  CHECK (
    (entity_type='task' AND task_id IS NOT NULL AND task_id=entity_id AND source_activity_id IS NOT NULL AND source_history_id IS NULL AND source_github_event_id IS NULL AND decision_id IS NULL AND github_entity_type IS NULL AND github_entity_id IS NULL AND destination_key='tasks')
    OR
    (entity_type='decision' AND decision_id IS NOT NULL AND decision_id=entity_id AND source_history_id IS NOT NULL AND source_activity_id IS NULL AND source_github_event_id IS NULL AND task_id IS NULL AND github_entity_type IS NULL AND github_entity_id IS NULL AND destination_key='discussions')
    OR
    (entity_type IN ('issue','release') AND github_entity_type=entity_type AND github_entity_id=entity_id AND source_github_event_id IS NOT NULL AND source_activity_id IS NULL AND source_history_id IS NULL AND task_id IS NULL AND decision_id IS NULL AND destination_key=entity_type || 's')
  ),
  CHECK ((status='processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR status<>'processing')
);
INSERT INTO discord_event_outbox_v32(id,source_activity_id,source_history_id,source_github_event_id,entity_type,entity_id,task_id,decision_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,notification_required,snapshot_completed,notification_completed,notification_reconcile_required)
SELECT id,source_activity_id,source_history_id,NULL,entity_type,entity_id,task_id,decision_id,NULL,NULL,destination_key,aggregate_revision,status,attempts,next_attempt_at,lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,notification_required,snapshot_completed,notification_completed,notification_reconcile_required FROM discord_event_outbox;
DROP TABLE discord_event_outbox;
ALTER TABLE discord_event_outbox_v32 RENAME TO discord_event_outbox;
CREATE INDEX discord_event_outbox_due ON discord_event_outbox(status,next_attempt_at,created_at,id);
CREATE INDEX discord_event_outbox_entity_order ON discord_event_outbox(entity_type,entity_id,destination_key,aggregate_revision,status);
CREATE INDEX discord_event_outbox_destination_due ON discord_event_outbox(destination_key,status,next_attempt_at,created_at,id);
CREATE UNIQUE INDEX discord_event_outbox_activity_source ON discord_event_outbox(source_activity_id) WHERE source_activity_id IS NOT NULL;
CREATE UNIQUE INDEX discord_event_outbox_history_source ON discord_event_outbox(source_history_id) WHERE source_history_id IS NOT NULL;
CREATE UNIQUE INDEX discord_event_outbox_github_source ON discord_event_outbox(source_github_event_id) WHERE source_github_event_id IS NOT NULL;

CREATE TABLE discord_entity_links_v32 (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','decision','issue','release')),
  entity_id TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id),
  decision_id TEXT REFERENCES architecture_decisions(id),
  github_entity_type TEXT,
  github_entity_id TEXT,
  destination_key TEXT NOT NULL CHECK (destination_key IN ('tasks','discussions','issues','releases')),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('forum_thread','channel_message')),
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  thread_id TEXT,
  starter_message_id TEXT,
  message_id TEXT,
  source_activity_id TEXT,
  source_history_id TEXT REFERENCES architecture_history(id),
  source_github_event_id TEXT,
  processed_revision INTEGER NOT NULL CHECK (processed_revision > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(entity_type,entity_id,destination_key),
  UNIQUE(guild_id,channel_id,thread_id),
  UNIQUE(guild_id,channel_id,starter_message_id),
  UNIQUE(guild_id,channel_id,message_id),
  FOREIGN KEY(source_activity_id,task_id) REFERENCES activity(id,task_id),
  FOREIGN KEY(source_github_event_id,entity_type,entity_id) REFERENCES discord_github_events(id,entity_type,entity_id),
  FOREIGN KEY(github_entity_type,github_entity_id) REFERENCES discord_github_entities(entity_type,entity_id),
  CHECK (
    (entity_type='task' AND task_id IS NOT NULL AND task_id=entity_id AND source_activity_id IS NOT NULL AND source_history_id IS NULL AND source_github_event_id IS NULL AND decision_id IS NULL AND github_entity_type IS NULL AND github_entity_id IS NULL AND destination_key='tasks' AND target_kind='forum_thread' AND thread_id IS NOT NULL AND starter_message_id IS NOT NULL AND message_id IS NULL)
    OR
    (entity_type='decision' AND decision_id IS NOT NULL AND decision_id=entity_id AND source_history_id IS NOT NULL AND source_activity_id IS NULL AND source_github_event_id IS NULL AND task_id IS NULL AND github_entity_type IS NULL AND github_entity_id IS NULL AND destination_key='discussions' AND target_kind='forum_thread' AND thread_id IS NOT NULL AND starter_message_id IS NOT NULL AND message_id IS NULL)
    OR
    (entity_type='issue' AND github_entity_type='issue' AND github_entity_id=entity_id AND source_github_event_id IS NOT NULL AND source_activity_id IS NULL AND source_history_id IS NULL AND task_id IS NULL AND decision_id IS NULL AND destination_key='issues' AND target_kind='forum_thread' AND thread_id IS NOT NULL AND starter_message_id IS NOT NULL AND message_id IS NULL)
    OR
    (entity_type='release' AND github_entity_type='release' AND github_entity_id=entity_id AND source_github_event_id IS NOT NULL AND source_activity_id IS NULL AND source_history_id IS NULL AND task_id IS NULL AND decision_id IS NULL AND destination_key='releases' AND target_kind='channel_message' AND thread_id IS NULL AND starter_message_id IS NULL AND message_id IS NOT NULL)
  )
);
INSERT INTO discord_entity_links_v32(entity_type,entity_id,task_id,decision_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,message_id,source_activity_id,source_history_id,source_github_event_id,processed_revision,created_at,updated_at)
SELECT entity_type,entity_id,task_id,decision_id,NULL,NULL,destination_key,'forum_thread',guild_id,channel_id,thread_id,starter_message_id,NULL,source_activity_id,source_history_id,NULL,processed_revision,created_at,updated_at FROM discord_entity_links;
DROP TABLE discord_entity_links;
ALTER TABLE discord_entity_links_v32 RENAME TO discord_entity_links;
CREATE INDEX discord_entity_links_thread ON discord_entity_links(guild_id,channel_id,thread_id);
CREATE INDEX discord_entity_links_message ON discord_entity_links(guild_id,channel_id,message_id);

CREATE TRIGGER discord_event_outbox_decision_source_insert
BEFORE INSERT ON discord_event_outbox WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
) BEGIN SELECT RAISE(ABORT,'decision outbox source does not match its entity'); END;
CREATE TRIGGER discord_event_outbox_decision_source_update
BEFORE UPDATE OF source_history_id,entity_type,entity_id,decision_id ON discord_event_outbox WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
) BEGIN SELECT RAISE(ABORT,'decision outbox source does not match its entity'); END;
CREATE TRIGGER discord_entity_links_decision_source_insert
BEFORE INSERT ON discord_entity_links WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
) BEGIN SELECT RAISE(ABORT,'decision link source does not match its entity'); END;
CREATE TRIGGER discord_entity_links_decision_source_update
BEFORE UPDATE OF source_history_id,entity_type,entity_id,decision_id ON discord_entity_links WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
) BEGIN SELECT RAISE(ABORT,'decision link source does not match its entity'); END;
