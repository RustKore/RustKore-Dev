-- Record why the bot archived a synchronized topic so reopen can distinguish the
-- bot's terminal-state archive from a moderator's deliberate archive.
ALTER TABLE discord_entity_links ADD COLUMN archive_state TEXT
  CHECK (archive_state IS NULL OR archive_state IN ('closed_by_bot','integrated_by_bot'));
