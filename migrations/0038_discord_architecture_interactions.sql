PRAGMA foreign_keys = ON;

-- Idempotency metadata only. No interaction tokens or proposal/comment text.
CREATE TABLE discord_architecture_interaction_receipts (
  interaction_id TEXT PRIMARY KEY CHECK(length(interaction_id) BETWEEN 17 AND 20 AND interaction_id NOT GLOB '*[^0-9]*'),
  discord_user_id TEXT NOT NULL CHECK(length(discord_user_id) BETWEEN 17 AND 20 AND discord_user_id NOT GLOB '*[^0-9]*'),
  collaborator_id TEXT NOT NULL REFERENCES collaborators(id) ON DELETE CASCADE,
  guild_id TEXT NOT NULL CHECK(length(guild_id) BETWEEN 17 AND 20 AND guild_id NOT GLOB '*[^0-9]*'),
  channel_id TEXT NOT NULL CHECK(length(channel_id) BETWEEN 17 AND 20 AND channel_id NOT GLOB '*[^0-9]*'),
  operation TEXT NOT NULL CHECK(operation IN ('create','edit','alternative')),
  status TEXT NOT NULL CHECK(status IN ('processing','completed')),
  response_status INTEGER,
  response_json TEXT,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  CHECK((status='processing' AND response_status IS NULL AND response_json IS NULL AND completed_at IS NULL) OR
        (status='completed' AND response_status BETWEEN 100 AND 599 AND response_json IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE INDEX discord_architecture_receipts_retention ON discord_architecture_interaction_receipts(created_at,interaction_id);
