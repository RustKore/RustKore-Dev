ALTER TABLE architecture_editorial_review_operations
  ADD COLUMN actor_id TEXT REFERENCES collaborators(id);
ALTER TABLE architecture_editorial_review_operations
  ADD COLUMN actor_role TEXT NOT NULL DEFAULT 'legacy_unknown' CHECK (actor_role IN ('reviewer','applier','legacy_unknown'));
ALTER TABLE architecture_editorial_review_operations
  ADD COLUMN actor_origin TEXT NOT NULL DEFAULT 'legacy_unknown' CHECK (actor_origin IN ('authenticated_session','legacy_unknown'));
ALTER TABLE architecture_editorial_proposal_history
  ADD COLUMN origin_claim TEXT NOT NULL DEFAULT '' CHECK (length(origin_claim) <= 120);
ALTER TABLE architecture_editorial_proposal_history
  ADD COLUMN origin_reference TEXT NOT NULL DEFAULT '' CHECK (length(origin_reference) <= 500);

CREATE TABLE architecture_editorial_proposal_provenance (
  history_id TEXT PRIMARY KEY REFERENCES architecture_editorial_proposal_history(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL,
  decision_id TEXT NOT NULL,
  actor_id TEXT REFERENCES collaborators(id),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('importer','editor','reviewer','applier','system','recorded_actor')),
  origin_kind TEXT NOT NULL CHECK (origin_kind IN ('versioned_package_declared','authenticated_session','authenticated_operation','system','legacy_unknown')),
  origin_label TEXT NOT NULL DEFAULT '' CHECK (length(origin_label) <= 120),
  origin_reference TEXT NOT NULL DEFAULT '' CHECK (length(origin_reference) <= 500),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (batch_id,decision_id) REFERENCES architecture_editorial_review_proposals(batch_id,decision_id)
);

CREATE TRIGGER architecture_editorial_proposal_provenance_after_insert
AFTER INSERT ON architecture_editorial_proposal_history
BEGIN
  INSERT INTO architecture_editorial_proposal_provenance(
    history_id,batch_id,decision_id,actor_id,actor_role,origin_kind,origin_label,origin_reference,created_at
  ) VALUES (
    NEW.id,
    NEW.batch_id,
    NEW.decision_id,
    NEW.actor_id,
    CASE NEW.action
      WHEN 'imported' THEN 'importer'
      WHEN 'edited' THEN 'editor'
      WHEN 'approved' THEN 'reviewer'
      WHEN 'rejected' THEN 'reviewer'
      WHEN 'changes_requested' THEN 'reviewer'
      WHEN 'applied' THEN 'applier'
      WHEN 'published' THEN 'system'
      WHEN 'failed' THEN 'system'
      ELSE 'recorded_actor'
    END,
    CASE NEW.action
      WHEN 'imported' THEN 'versioned_package_declared'
      WHEN 'edited' THEN 'authenticated_session'
      WHEN 'approved' THEN 'authenticated_operation'
      WHEN 'rejected' THEN 'authenticated_operation'
      WHEN 'changes_requested' THEN 'authenticated_operation'
      WHEN 'applied' THEN 'authenticated_operation'
      WHEN 'published' THEN 'system'
      WHEN 'failed' THEN 'system'
      ELSE CASE WHEN NEW.actor_id IS NULL THEN 'legacy_unknown' ELSE 'authenticated_session' END
    END,
    CASE WHEN NEW.action='imported' THEN NEW.origin_claim ELSE '' END,
    COALESCE(NULLIF(NEW.origin_reference,''),NEW.operation_id,''),
    NEW.created_at
  );
END;
