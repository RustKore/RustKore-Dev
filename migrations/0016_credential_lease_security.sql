-- Existing active credentials receive a transition window from migration time;
-- credentials are not revoked, hashes/scopes are preserved, and the duration
-- follows the already-issued immutable credential scope.
ALTER TABLE tokens ADD COLUMN name TEXT;
ALTER TABLE tokens ADD COLUMN expires_at INTEGER;
ALTER TABLE tokens ADD COLUMN last_used_at INTEGER;

UPDATE tokens
SET expires_at=unixepoch()+CASE credential_scope
  WHEN 'admin' THEN 604800
  WHEN 'review' THEN 2592000
  WHEN 'maintain' THEN 2592000
  WHEN 'release' THEN 2592000
  ELSE 7776000
END
WHERE revoked_at IS NULL AND expires_at IS NULL;

ALTER TABLE tasks ADD COLUMN lease_started_at INTEGER;
ALTER TABLE tasks ADD COLUMN lease_max_until INTEGER;

-- Preserve active leases and grant their existing holder a full complexity-based
-- maximum window from migration time. Existing heartbeat expiration is retained.
UPDATE tasks
SET lease_started_at=unixepoch(),
    lease_max_until=unixepoch()+CASE complexity
      WHEN 'small' THEN 86400
      WHEN 'medium' THEN 259200
      WHEN 'large' THEN 1209600
      WHEN 'extra_large' THEN 1814400
      ELSE 259200
    END
WHERE status='claimed';

CREATE INDEX agents_collaborator ON agents(collaborator_id,id);
CREATE INDEX tasks_active_reservations ON tasks(lease_until,id) WHERE status='claimed';
CREATE INDEX tokens_collaborator_active_expiry ON tokens(collaborator_id,expires_at) WHERE revoked_at IS NULL;

-- Scope tokens by active, unexpired count; retain the existing limit of 20.
DROP TRIGGER tokens_active_limit;
CREATE TRIGGER tokens_active_limit
BEFORE INSERT ON tokens
WHEN NEW.revoked_at IS NULL AND (NEW.expires_at IS NULL OR NEW.expires_at>unixepoch()) AND (
  SELECT COUNT(*) FROM tokens
  WHERE collaborator_id=NEW.collaborator_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>unixepoch())
) >= 20
BEGIN
  SELECT RAISE(ABORT, 'active token limit reached');
END;
