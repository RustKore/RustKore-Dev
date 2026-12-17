-- Canonical planning identifiers are separate from immutable decision identities.
CREATE TABLE decision_identity_associations (
  canonical_id TEXT PRIMARY KEY CHECK(length(canonical_id)=3 AND canonical_id GLOB 'D[0-9][0-9]'),
  decision_id TEXT NOT NULL UNIQUE REFERENCES architecture_decisions(id),
  source_digest TEXT NOT NULL CHECK(length(source_digest)=64),
  created_by TEXT NOT NULL REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX decision_identity_associations_author ON decision_identity_associations(created_by);
