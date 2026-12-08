ALTER TABLE discord_event_outbox
  ADD COLUMN notification_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_required IN (0, 1));
ALTER TABLE discord_event_outbox
  ADD COLUMN snapshot_completed INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_completed IN (0, 1));
ALTER TABLE discord_event_outbox
  ADD COLUMN notification_completed INTEGER NOT NULL DEFAULT 0 CHECK (notification_completed IN (0, 1));
ALTER TABLE discord_event_outbox
  ADD COLUMN notification_reconcile_required INTEGER NOT NULL DEFAULT 0 CHECK (notification_reconcile_required IN (0, 1));

UPDATE discord_event_outbox
SET notification_required = CASE WHEN (
	SELECT action FROM activity WHERE activity.id = discord_event_outbox.source_activity_id
) IN ('task.submitted', 'submission.accepted', 'submission.rejected', 'task.integrated') THEN 1 ELSE 0 END,
snapshot_completed = CASE WHEN status = 'published' THEN 1 ELSE 0 END,
notification_completed = CASE WHEN status = 'published' OR (
	SELECT action FROM activity WHERE activity.id = discord_event_outbox.source_activity_id
) NOT IN ('task.submitted', 'submission.accepted', 'submission.rejected', 'task.integrated') THEN 1 ELSE 0 END,
notification_reconcile_required = 0;
