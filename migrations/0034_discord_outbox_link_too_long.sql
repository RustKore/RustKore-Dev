CREATE TABLE discord_event_outbox_v34 (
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
	last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code IN ('configuration','identity_mismatch','destination_mismatch','permissions','rate_limited','upstream_rejected','upstream_uncertain','invalid_response','link_too_long','storage')),
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	published_at INTEGER,
	notification_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_required IN (0,1)),
	snapshot_completed INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_completed IN (0,1)),
	notification_completed INTEGER NOT NULL DEFAULT 0 CHECK (notification_completed IN (0,1)),
	notification_reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_reconcile_required IN (0,1)),
	attempted_topic_name TEXT,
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

INSERT INTO discord_event_outbox_v34(
	id,source_activity_id,source_history_id,source_github_event_id,entity_type,entity_id,task_id,decision_id,
	github_entity_type,github_entity_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,
	lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,
	notification_required,snapshot_completed,notification_completed,notification_reconcile_required,attempted_topic_name
)
SELECT
	id,source_activity_id,source_history_id,source_github_event_id,entity_type,entity_id,task_id,decision_id,
	github_entity_type,github_entity_id,destination_key,aggregate_revision,status,attempts,next_attempt_at,
	lease_token,lease_until,reconcile_required,last_error_code,created_at,updated_at,published_at,
	notification_required,snapshot_completed,notification_completed,notification_reconcile_required,attempted_topic_name
FROM discord_event_outbox;

DROP TABLE discord_event_outbox;
ALTER TABLE discord_event_outbox_v34 RENAME TO discord_event_outbox;

CREATE INDEX discord_event_outbox_due ON discord_event_outbox(status,next_attempt_at,created_at,id);
CREATE INDEX discord_event_outbox_entity_order ON discord_event_outbox(entity_type,entity_id,destination_key,aggregate_revision,status);
CREATE INDEX discord_event_outbox_destination_due ON discord_event_outbox(destination_key,status,next_attempt_at,created_at,id);
CREATE UNIQUE INDEX discord_event_outbox_activity_source ON discord_event_outbox(source_activity_id) WHERE source_activity_id IS NOT NULL;
CREATE UNIQUE INDEX discord_event_outbox_history_source ON discord_event_outbox(source_history_id) WHERE source_history_id IS NOT NULL;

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
