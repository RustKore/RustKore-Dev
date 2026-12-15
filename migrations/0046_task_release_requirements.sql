-- Explicit release requirements are independent of question and task workflow states.
-- No existing task is implicitly associated with a decision.
PRAGMA foreign_keys = ON;

CREATE TABLE decision_contract_revisions (
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  closure_key TEXT NOT NULL,
  contract_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','approved','revoked')),
  contract_ref TEXT NOT NULL,
  evidence_ref TEXT,
  reviewed_by TEXT REFERENCES collaborators(id),
  reviewed_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  PRIMARY KEY(decision_id,closure_key,contract_version),
  CHECK(state<>'approved' OR (evidence_ref IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE TABLE task_contract_requirements (
  requirement_id TEXT NOT NULL UNIQUE,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  closure_key TEXT NOT NULL,
  contract_version TEXT NOT NULL,
  PRIMARY KEY(task_id,decision_id,closure_key,contract_version)
);
CREATE INDEX task_contract_requirements_decision ON task_contract_requirements(decision_id,closure_key,contract_version);
CREATE TABLE task_release_holds (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  kind TEXT NOT NULL CHECK(kind IN ('license_data','environment','verification','operational')),
  severity TEXT NOT NULL CHECK(severity IN ('hard','informational')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','public')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
  resolution_action TEXT NOT NULL CHECK(length(resolution_action) BETWEEN 1 AND 1000),
  owner_role TEXT NOT NULL CHECK(length(owner_role) BETWEEN 1 AND 100),
  state TEXT NOT NULL CHECK(state IN ('active','resolved')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  evidence_ref TEXT,
  updated_by TEXT NOT NULL REFERENCES collaborators(id),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
  CHECK(state<>'resolved' OR evidence_ref IS NOT NULL)
);
CREATE INDEX task_release_holds_active ON task_release_holds(task_id,state,severity);
CREATE TABLE release_requirement_history (
  id TEXT PRIMARY KEY,
  entity_kind TEXT NOT NULL CHECK(entity_kind IN ('contract','requirement','hold')),
  entity_key TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES collaborators(id),
  previous_json TEXT NOT NULL CHECK(json_valid(previous_json)),
  current_json TEXT NOT NULL CHECK(json_valid(current_json)),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX release_requirement_history_entity ON release_requirement_history(entity_kind,entity_key,created_at DESC);
