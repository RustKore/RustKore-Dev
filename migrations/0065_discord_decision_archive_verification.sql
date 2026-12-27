-- Checkpoints for the existing decision-topic lifecycle and outbox.
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN archive_approval_id TEXT;
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN archive_attempt_timestamp TEXT;
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN archive_attempt_last_message_id TEXT;
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN archive_response_timestamp TEXT;
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN last_archive_check_at INTEGER;
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN archive_observation TEXT
  CHECK(archive_observation IS NULL OR archive_observation IN ('verified','external_or_unknown','unavailable'));
CREATE INDEX discord_decision_archive_check ON discord_decision_topic_lifecycle(last_archive_check_at,decision_id);
ALTER TABLE discord_decision_topic_lifecycle ADD COLUMN verified_last_message_id TEXT;
