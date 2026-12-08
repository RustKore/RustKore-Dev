-- Tighten the polymorphic task/decision references introduced by migration 0030.
-- The composite task source foreign key ensures a task event cannot point at
-- another task's activity while retaining the ordinary activity ID reference.
CREATE UNIQUE INDEX activity_id_task_reference ON activity(id,task_id);

CREATE TABLE discord_event_outbox_v31 (
  id TEXT PRIMARY KEY,
  source_activity_id TEXT UNIQUE,
  source_history_id TEXT UNIQUE REFERENCES architecture_history(id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','decision')),
  entity_id TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id),
  decision_id TEXT REFERENCES architecture_decisions(id),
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
  CHECK (
    (entity_type='task' AND task_id IS NOT NULL AND task_id=entity_id AND source_activity_id IS NOT NULL AND decision_id IS NULL AND source_history_id IS NULL AND destination_key='tasks')
    OR
    (entity_type='decision' AND decision_id IS NOT NULL AND decision_id=entity_id AND source_history_id IS NOT NULL AND task_id IS NULL AND source_activity_id IS NULL AND destination_key='discussions')
  ),
  CHECK ((status='processing' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR status<>'processing')
);
INSERT INTO discord_event_outbox_v31(id,source_activity_id,source_history_id,entity_type,entity_id,task_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,notification_required,snapshot_completed,notification_completed,notification_reconcile_required)
SELECT id,source_activity_id,source_history_id,entity_type,entity_id,task_id,decision_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,notification_required,snapshot_completed,notification_completed,notification_reconcile_required FROM discord_event_outbox;
DROP TABLE discord_event_outbox;
ALTER TABLE discord_event_outbox_v31 RENAME TO discord_event_outbox;
CREATE INDEX discord_event_outbox_due ON discord_event_outbox(status,next_attempt_at,created_at,id);
CREATE INDEX discord_event_outbox_entity_order ON discord_event_outbox(entity_type,entity_id,destination_key,aggregate_revision,status);
CREATE UNIQUE INDEX discord_event_outbox_activity_source ON discord_event_outbox(source_activity_id) WHERE source_activity_id IS NOT NULL;
CREATE UNIQUE INDEX discord_event_outbox_history_source ON discord_event_outbox(source_history_id) WHERE source_history_id IS NOT NULL;

CREATE TABLE discord_entity_links_v31 (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','decision')),
  entity_id TEXT NOT NULL,
  task_id TEXT REFERENCES tasks(id),
  decision_id TEXT REFERENCES architecture_decisions(id),
  destination_key TEXT NOT NULL CHECK (destination_key IN ('tasks','discussions','issues','releases')),
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  starter_message_id TEXT NOT NULL,
  source_activity_id TEXT,
  source_history_id TEXT REFERENCES architecture_history(id),
  processed_revision INTEGER NOT NULL CHECK (processed_revision > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(entity_type,entity_id,destination_key),
  UNIQUE(guild_id,channel_id,thread_id),
  UNIQUE(guild_id,channel_id,starter_message_id),
  FOREIGN KEY(source_activity_id,task_id) REFERENCES activity(id,task_id),
  CHECK (
    (entity_type='task' AND task_id IS NOT NULL AND task_id=entity_id AND source_activity_id IS NOT NULL AND decision_id IS NULL AND source_history_id IS NULL AND destination_key='tasks')
    OR
    (entity_type='decision' AND decision_id IS NOT NULL AND decision_id=entity_id AND source_history_id IS NOT NULL AND task_id IS NULL AND source_activity_id IS NULL AND destination_key='discussions')
  )
);
INSERT INTO discord_entity_links_v31(entity_type,entity_id,task_id,decision_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,source_history_id,processed_revision,created_at,updated_at)
SELECT entity_type,entity_id,task_id,decision_id,destination_key,guild_id,channel_id,thread_id,starter_message_id,source_activity_id,source_history_id,processed_revision,created_at,updated_at FROM discord_entity_links;
DROP TABLE discord_entity_links;
ALTER TABLE discord_entity_links_v31 RENAME TO discord_entity_links;
CREATE INDEX discord_entity_links_thread ON discord_entity_links(guild_id,channel_id,thread_id);

CREATE TRIGGER discord_event_outbox_decision_source_insert
BEFORE INSERT ON discord_event_outbox
WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
)
BEGIN SELECT RAISE(ABORT,'decision outbox source does not match its entity'); END;

CREATE TRIGGER discord_event_outbox_decision_source_update
BEFORE UPDATE OF source_history_id,entity_type,entity_id,decision_id ON discord_event_outbox
WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
)
BEGIN SELECT RAISE(ABORT,'decision outbox source does not match its entity'); END;

CREATE TRIGGER discord_entity_links_decision_source_insert
BEFORE INSERT ON discord_entity_links
WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
)
BEGIN SELECT RAISE(ABORT,'decision link source does not match its entity'); END;

CREATE TRIGGER discord_entity_links_decision_source_update
BEFORE UPDATE OF source_history_id,entity_type,entity_id,decision_id ON discord_entity_links
WHEN NEW.entity_type='decision' AND NOT EXISTS (
  SELECT 1 FROM architecture_history h WHERE h.id=NEW.source_history_id
  AND ((h.entity_type='decision' AND h.entity_id=NEW.entity_id)
    OR (h.entity_type='model' AND h.operation='applied_decision' AND json_extract(h.snapshot_json,'$.decisionId')=NEW.entity_id))
)
BEGIN SELECT RAISE(ABORT,'decision link source does not match its entity'); END;
