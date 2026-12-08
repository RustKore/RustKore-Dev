UPDATE discord_event_outbox
SET status='disabled',
	notification_required=0,
	snapshot_completed=1,
	notification_completed=1,
	notification_reconcile_required=0,
	reconcile_required=0,
	lease_token=NULL,
	lease_until=NULL,
	last_error_code=NULL,
	updated_at=unixepoch()
WHERE NOT EXISTS (
	SELECT 1 FROM activity WHERE activity.id=discord_event_outbox.source_activity_id
);
