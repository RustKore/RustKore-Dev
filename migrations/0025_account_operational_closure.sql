-- Operational closure blocks account use without deleting identity or history.
ALTER TABLE collaborators ADD COLUMN operationally_closed_at INTEGER;
