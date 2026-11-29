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

-- The deployed Worker predates expires_at and omits it when issuing a token.
-- Give those writes the same bounded lifetime as the original role mapping.
CREATE TRIGGER tokens_legacy_insert_expiry
AFTER INSERT ON tokens
WHEN NEW.revoked_at IS NULL AND NEW.expires_at IS NULL
BEGIN
  UPDATE tokens
  SET expires_at=unixepoch()+CASE NEW.role
    WHEN 'admin' THEN 604800
    WHEN 'reviewer' THEN 2592000
    ELSE 7776000
  END
  WHERE id=NEW.id AND revoked_at IS NULL AND expires_at IS NULL;
END;

-- A pre-0016 Worker claims and renews leases without the new maximum fields.
-- Initialize each new legacy lease once and cap its renewals at that maximum.
CREATE TRIGGER tasks_legacy_claim_lease_window
AFTER UPDATE OF status,assignee_agent_id,lease_id,lease_until ON tasks
WHEN NEW.status='claimed' AND (
  OLD.status!='claimed' OR OLD.assignee_agent_id IS NOT NEW.assignee_agent_id
  OR OLD.lease_id IS NOT NEW.lease_id OR NEW.lease_started_at IS NULL OR NEW.lease_max_until IS NULL
)
BEGIN
  UPDATE tasks
  SET lease_started_at=CASE
        WHEN NEW.lease_started_at IS NOT OLD.lease_started_at THEN NEW.lease_started_at
        WHEN OLD.status!='claimed' OR OLD.assignee_agent_id IS NOT NEW.assignee_agent_id OR OLD.lease_id IS NOT NEW.lease_id THEN unixepoch()
        ELSE COALESCE(NEW.lease_started_at,unixepoch())
      END,
      lease_max_until=CASE
        WHEN NEW.lease_max_until IS NOT OLD.lease_max_until THEN NEW.lease_max_until
        WHEN OLD.status!='claimed' OR OLD.assignee_agent_id IS NOT NEW.assignee_agent_id OR OLD.lease_id IS NOT NEW.lease_id THEN unixepoch()+CASE NEW.complexity
          WHEN 'small' THEN 86400
          WHEN 'medium' THEN 259200
          WHEN 'large' THEN 1209600
          WHEN 'extra_large' THEN 1814400
          ELSE 259200
        END
        ELSE COALESCE(NEW.lease_max_until,COALESCE(NEW.lease_started_at,unixepoch())+CASE NEW.complexity
          WHEN 'small' THEN 86400
          WHEN 'medium' THEN 259200
          WHEN 'large' THEN 1209600
          WHEN 'extra_large' THEN 1814400
          ELSE 259200
        END)
      END
  WHERE id=NEW.id AND status='claimed' AND lease_id=NEW.lease_id;
END;

CREATE TRIGGER tasks_legacy_lease_renewal_cap
AFTER UPDATE OF lease_until ON tasks
WHEN OLD.status='claimed' AND NEW.status='claimed' AND OLD.lease_id IS NEW.lease_id
  AND NEW.lease_max_until IS NOT NULL AND NEW.lease_until>NEW.lease_max_until
BEGIN
  UPDATE tasks SET lease_until=NEW.lease_max_until
  WHERE id=NEW.id AND status='claimed' AND lease_id=NEW.lease_id AND lease_until=NEW.lease_until;
END;

-- Older release and submission paths do not clear the fields added in 0016.
CREATE TRIGGER tasks_clear_lease_window_on_exit
AFTER UPDATE OF status ON tasks
WHEN OLD.status='claimed' AND NEW.status!='claimed'
  AND (NEW.lease_started_at IS NOT NULL OR NEW.lease_max_until IS NOT NULL)
BEGIN
  UPDATE tasks SET lease_started_at=NULL,lease_max_until=NULL WHERE id=NEW.id AND status=NEW.status;
END;
