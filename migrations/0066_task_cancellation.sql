-- Administrative cancellation keeps the task row and its history; it never deletes work or evidence.
ALTER TABLE tasks ADD COLUMN cancelled_at INTEGER;
ALTER TABLE tasks ADD COLUMN cancelled_by TEXT;
ALTER TABLE tasks ADD COLUMN cancel_reason TEXT;
