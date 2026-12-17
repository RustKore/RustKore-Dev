-- A cursor only controls the one-time initial scan. Resulting tasks still use the shared outbox.
CREATE TABLE discord_initial_backfill (
  key TEXT PRIMARY KEY CHECK (key='tasks'),
  cursor_task_id TEXT,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0,1)),
  updated_at INTEGER NOT NULL
);
