PRAGMA foreign_keys = ON;

CREATE TABLE architecture_elements (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  kind TEXT NOT NULL CHECK(kind IN ('softwareSystem','person','externalSystem','container','component','dataStore')),
  parent_id TEXT REFERENCES architecture_elements(id),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=4000),
  responsibilities_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(responsibilities_json)),
  boundaries_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(boundaries_json)),
  contracts_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(contracts_json)),
  definition_state TEXT NOT NULL DEFAULT 'proposed' CHECK(definition_state IN ('agreed','proposed','recommended','hypothesis','future')),
  implementation_state TEXT NOT NULL DEFAULT 'not_implemented' CHECK(implementation_state IN ('not_implemented','in_progress','implemented','unknown','not_applicable')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  created_by TEXT REFERENCES collaborators(id),
  updated_by TEXT REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
  archived_at INTEGER,
  CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE INDEX architecture_elements_parent ON architecture_elements(parent_id,archived_at,kind,id);

CREATE TABLE architecture_relationships (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES architecture_elements(id),
  target_id TEXT NOT NULL REFERENCES architecture_elements(id),
  kind TEXT NOT NULL CHECK(kind IN ('structural','operational','contract','dependency')),
  stage TEXT NOT NULL DEFAULT 'external' CHECK(stage IN ('external','facts','decisions','shared')),
  purpose TEXT NOT NULL CHECK(length(purpose) BETWEEN 1 AND 300),
  meaning TEXT NOT NULL DEFAULT '' CHECK(length(meaning)<=1200),
  definition_state TEXT NOT NULL DEFAULT 'proposed' CHECK(definition_state IN ('agreed','proposed','recommended','hypothesis','future')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  created_by TEXT REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  archived_at INTEGER,
  CHECK(source_id<>target_id)
);
CREATE INDEX architecture_relationships_source ON architecture_relationships(source_id,archived_at,target_id);
CREATE INDEX architecture_relationships_target ON architecture_relationships(target_id,archived_at,source_id);

CREATE TABLE architecture_decisions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
  decision_class TEXT NOT NULL DEFAULT 'C' CHECK(length(decision_class) BETWEEN 1 AND 7),
  problem TEXT NOT NULL CHECK(length(problem) BETWEEN 1 AND 4000),
  motivation TEXT NOT NULL DEFAULT '' CHECK(length(motivation)<=4000),
  recommendation TEXT NOT NULL DEFAULT '' CHECK(length(recommendation)<=4000),
  evidence_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(evidence_json)),
  state_note TEXT NOT NULL DEFAULT '' CHECK(length(state_note)<=300),
  status TEXT NOT NULL DEFAULT 'discussion' CHECK(status IN ('draft','discussion','approved','rejected','deferred','superseded')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('private','public')),
  conclusion TEXT,
  approved_alternative_id TEXT,
  frozen_snapshot_json TEXT CHECK(frozen_snapshot_json IS NULL OR json_valid(frozen_snapshot_json)),
  content_hash TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  author_id TEXT REFERENCES collaborators(id),
  owner_id TEXT REFERENCES collaborators(id),
  superseded_by TEXT REFERENCES architecture_decisions(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
  published_at INTEGER,
  decided_at INTEGER,
  CHECK((status='approved' AND frozen_snapshot_json IS NOT NULL AND content_hash IS NOT NULL AND decided_at IS NOT NULL) OR status<>'approved')
);
CREATE INDEX architecture_decisions_visibility ON architecture_decisions(visibility,status,updated_at DESC,id);
CREATE INDEX architecture_decisions_author ON architecture_decisions(author_id,visibility,updated_at DESC);

CREATE TABLE architecture_alternatives (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  advantages_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(advantages_json)),
  disadvantages_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(disadvantages_json)),
  tradeoffs_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tradeoffs_json)),
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  UNIQUE(decision_id,position)
);
CREATE INDEX architecture_alternatives_decision ON architecture_alternatives(decision_id,position,id);

CREATE TABLE architecture_decision_elements (
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  element_id TEXT NOT NULL REFERENCES architecture_elements(id),
  PRIMARY KEY(decision_id,element_id)
);
CREATE INDEX architecture_decision_elements_element ON architecture_decision_elements(element_id,decision_id);

CREATE TABLE architecture_decision_links (
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  related_decision_id TEXT NOT NULL REFERENCES architecture_decisions(id),
  relation TEXT NOT NULL CHECK(relation IN ('depends_on','supersedes','related')),
  PRIMARY KEY(decision_id,related_decision_id,relation),
  CHECK(decision_id<>related_decision_id)
);

CREATE TABLE architecture_changes (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  expected_model_revision INTEGER NOT NULL,
  changes_json TEXT NOT NULL CHECK(json_valid(changes_json)),
  applied_at INTEGER,
  applied_by TEXT REFERENCES collaborators(id)
);

CREATE TABLE architecture_comments (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES collaborators(id),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  edited_at INTEGER,
  archived_at INTEGER
);
CREATE INDEX architecture_comments_decision ON architecture_comments(decision_id,archived_at,created_at,id);

CREATE TABLE architecture_history (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('element','relationship','decision','model')),
  entity_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  actor_id TEXT REFERENCES collaborators(id),
  operation TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=1000),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
  created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX architecture_history_entity ON architecture_history(entity_type,entity_id,revision DESC);

CREATE TABLE architecture_evidence (
  id TEXT PRIMARY KEY,
  element_id TEXT NOT NULL REFERENCES architecture_elements(id),
  task_id TEXT REFERENCES tasks(id),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 160),
  url TEXT NOT NULL CHECK(length(url) BETWEEN 8 AND 1000),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=2000),
  created_by TEXT REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX architecture_evidence_element ON architecture_evidence(element_id,created_at DESC,id);

CREATE TABLE architecture_work_links (
  id TEXT PRIMARY KEY,
  element_id TEXT REFERENCES architecture_elements(id),
  decision_id TEXT REFERENCES architecture_decisions(id),
  task_id TEXT NOT NULL REFERENCES tasks(id),
  feature_id TEXT REFERENCES roadmap_features(id),
  derived_from_decision TEXT UNIQUE REFERENCES architecture_decisions(id),
  link_kind TEXT NOT NULL DEFAULT 'implements' CHECK(link_kind IN ('implements','tracks','evidence')),
  created_by TEXT REFERENCES collaborators(id),
  created_at INTEGER NOT NULL DEFAULT(unixepoch()),
  CHECK(element_id IS NOT NULL OR decision_id IS NOT NULL OR feature_id IS NOT NULL),
  UNIQUE(element_id,decision_id,task_id,feature_id,link_kind)
);
CREATE INDEX architecture_work_links_task ON architecture_work_links(task_id);
CREATE INDEX architecture_work_links_element ON architecture_work_links(element_id,decision_id);

CREATE TABLE architecture_sequences (
  name TEXT PRIMARY KEY,
  next_value INTEGER NOT NULL CHECK(next_value>0)
);
INSERT INTO architecture_sequences(name,next_value) VALUES ('decision',57),('model_revision',2);
CREATE TABLE architecture_apply_assertions (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  assertion_ok INTEGER NOT NULL CHECK(assertion_ok=1)
);

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('rustkore','RustKore','softwareSystem',NULL,'A community-built Rust reimplementation of useful OpenKore capabilities, with a new architecture and no promise of legacy compatibility.','["Provide progressively demonstrated functional capabilities.","Represent uncertainty when the server protocol cannot confirm an effect."]','["RustKore-DEV coordination, dashboard, and MCP platform.","Official succession to or institutional affiliation with OpenKore."]','[]','proposed','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('operator','Player / operator','person',NULL,'Human who configures, starts, observes, and stops an authorized RustKore session.','["Use the application interface to manage a session.","Review current status, events, and diagnostics."]','[]','[]','agreed','not_applicable');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('authorized-game-server','Authorized game server','externalSystem',NULL,'An external system that exchanges protocol traffic with RustKore. The first concrete endpoint and protocol profile remain open.','["Exchange protocol traffic with the client."]','[]','["Use an explicitly selected, authorized protocol profile for each session."]','agreed','not_applicable');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('cli-container','Headless / CLI application','container','rustkore','Command-line application that adapts user operations to the Application API.','["Validate profiles and start/stop sessions.","Expose status, events, and logs."]','["Interface presentation details."]','["Application API: create/start/stop/restart/reload/list/inspect."]','agreed','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('runtime-container','Application & session runtime','container','rustkore','Logical execution boundary for application services, supervision, shared resources, and isolated session runtimes.','["Compose application, supervisor, shared resources, and isolated session runtimes."]','["Physical deployment topology."]','["Session state has one clear mutable owner; cross-session events need explicit scope."]','proposed','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('configuration-files','User configuration files','dataStore','rustkore','Purpose-oriented user configuration files are editable separately. Format and schema remain open.','["Supply configuration inputs to a deterministic resolver."]','["An approved file format or schema."]','["ConfigResolver: inputs and references → validated configuration model."]','agreed','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('resource-store','Shared resource snapshots','dataStore','rustkore','Shared reference data exposed to sessions as immutable, versioned snapshots.','["Provide consistent, read-only snapshots to a session."]','["Mutable ownership of per-session world state."]','["ResourceRegistry: key + version → immutable view."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('observability-output','Logs & diagnostic output','dataStore','rustkore','Logs and read-only diagnostic snapshots. Output format and retention remain open.','["Expose session behavior without blocking operational work."]','["Control of commands or mutable session state."]','["Telemetry has its own bounded, non-blocking flow."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('application-api','Application API','component','runtime-container','Receives create/start/stop/restart/reload/list/inspect operations and returns standardized results and status.','["Application API operations; never exposes internal mutable state."]','["CLI, UI, sockets, and direct session-state mutation."]','["Application operations: create/start/stop/restart/reload/list/inspect."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('supervisor','Supervisor','component','runtime-container','Owns product-level session catalog, lifecycle, and session metrics.','["Coordinates Session Runtime handles and profiles."]','["Session-owned state."]','["SessionHandle: command identity and generation; reject stale generations."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('session-runtime','Session Runtime','component','runtime-container','Owns the mutable operational state of one logical session and processes session facts sequentially.','["Session identity/generation, I/O ports, and bounded work scheduling."]','["Strategy choices, UI, or another session''s mutable state."]','["SessionHandle: session identity/generation and explicit lifecycle.","EventDispatcher (if needed): typed event scope; no cross-session flow without explicit policy."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('session-gateway','Session Gateway','component','runtime-container','Separates clientless session access from proxy and external integration boundaries. Concrete capabilities remain open.','["Normalized operations, events, and results."]','["CLI details or assumptions that send/ack mean remote completion."]','["SessionGateway: normalized operations → events/results; no CLI dependency."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('transport-protocol','Transport & Protocol','component','runtime-container','Handles connection, framing, phase-aware codec, validation, and encoding for the selected protocol profile.','["Bytes → frames → protocol events; validated commands → bytes and transport."]','["Gameplay policy, scheduler, UI, or plugin logic."]','["ProtocolProfile: server + variant + version + phase → definitions; one consistent session snapshot."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('world-state','World State & Reducer','component','runtime-container','Turns ordered protocol/domain facts into session-owned state with validity and uncertainty.','["Typed facts, state revisions, actor observations, and reconcilable outcomes."]','["Sockets, external configuration syntax, or strategy."]','["Reducer: ordered facts → state, validity, and uncertainty."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('policies-objectives','Policies & Objectives','component','runtime-container','Evaluates affected policies and persistent goals; proposes finite tasks and intentions.','["Facts and read-only state views → candidate work."]','["Packet encoding, socket access, or a separate task lifecycle for each policy."]','["GoalControl: validated goal → identity, progress, and result."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('scheduler','Scheduler','component','runtime-container','Processes bounded ordered facts and controls, updates validity/deadlines, reconciles uncertain actions, evaluates affected work, and yields execution.','["Objectives, task lifecycle, timers, cancellation, budgets, and fairness for one session."]','["Blocking network/log I/O, assumed remote success, or unbounded polling."]','["Clock: monotonic time/timers → logical instant; replay avoids real sleeps."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('arbitration-execution','Arbitration & Action Execution','component','runtime-container','Selects compatible eligible intentions, acquires semantic resources, revalidates context, and commits correlated commands.','["Intent → arbitration and validation → command; execution evidence returns to state."]','["Direct socket access by policy/navigation/automation, or generic implicit priority rules."]','["ActionExecution: intent + context → local acceptance and later observation; send/ack is not completion."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('navigation','Navigation','component','runtime-container','Separates destination planning, stepwise execution, and progress monitoring. Global route transitions remain a later discussion question.','["Planner: path or reason, no send. Executor: one semantic step at a time. Progress monitor: arrived/blocked/diverged/replan from observations."]','["Socket/packet encoding, strategy-wide policy, or an assumption that estimated/sent destination equals observed arrival."]','["NavigationPlan: origin, destination, map/revisions → plan or reason; planning does not send actions."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('configuration','Configuration','component','runtime-container','Resolves purpose-oriented user files and references into a validated model. Modular, separately editable files are the current direction; format and schema remain open.','["Deterministic resolution and localized diagnostics through ConfigResolver."]','["Gameplay decisions, arbitrary callbacks, or approved serialization/schema choices."]','["ConfigResolver: inputs and references → deterministic, validated model."]','agreed','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('shared-resources','Shared Resource Registry','component','runtime-container','Provides immutable, versioned snapshots of shared reference data.','["Read-only handles for sessions; shared data without repeated allocation."]','["Mutating session state or a mandatory sharing executor/process design."]','["ResourceRegistry: key + version → immutable view."]','recommended','not_implemented');
INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES ('observability','Observability','component','runtime-container','Publishes bounded logs, metrics, tracing, and read-only snapshots on an independent flow.','["Diagnostics and evidence to local output or future views."]','["Commands, prolonged gameplay locks, or unbounded queues."]','["Bounded non-blocking telemetry and read-only snapshots; slow consumers may see a gap or newer snapshot."]','recommended','not_implemented');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('operator-cli','operator','rustkore','operational','external','configures and operates','Player / operator → RustKore. Uses the headless/CLI application direction.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('client-server','rustkore','authorized-game-server','operational','external','clientless protocol session','RustKore ↔ Authorized game server. Sends commands and receives protocol observations in an authorized environment.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('cli-runtime','cli-container','runtime-container','structural','external','calls semantic operations','Headless / CLI application → Application & session runtime. CLI is an adapter; the Application API does not depend on terminal or web.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-config','configuration-files','runtime-container','operational','shared','loads validated settings','User configuration files → Application & session runtime. ConfigResolver returns a deterministic validated model.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-resources','resource-store','runtime-container','operational','shared','supplies immutable snapshots','Shared resource snapshots → Application & session runtime. Sessions consume versioned immutable resources.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-diagnostics','runtime-container','observability-output','operational','shared','publishes bounded diagnostics','Application & session runtime → Logs & diagnostic output. The independent telemetry flow cannot block the decision path.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('api-supervisor','application-api','supervisor','structural','external','delegates lifecycle operations','Application API → Supervisor. Semantic application operations delegate product-level lifecycle to the supervisor.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('supervisor-runtime','supervisor','session-runtime','structural','external','manages session handles','Supervisor → Session Runtime. Supervisor owns lifecycle, not per-session world mutation.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-gateway','session-runtime','session-gateway','structural','external','uses session capability boundary','Session Runtime → Session Gateway. The gateway isolates clientless/proxy/integrator capabilities.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-protocol','session-runtime','transport-protocol','structural','external','owns connection lifecycle','Session Runtime → Transport & Protocol. Session identity, generation, and lifecycle surround protocol I/O.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-world','session-runtime','world-state','structural','external','owns mutable session state','Session Runtime → World State & Reducer. One logical session has one mutable-state owner.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-scheduler','session-runtime','scheduler','structural','external','runs bounded decision work','Session Runtime → Scheduler. Scheduler work and budgets are scoped to the session.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-arbiter','session-runtime','arbitration-execution','structural','external','composes action authority','Session Runtime → Arbitration & Action Execution. The session owner coordinates arbitration and command execution.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('runtime-observe','session-runtime','observability','structural','external','publishes read-only views','Session Runtime → Observability. Observers receive copies/events and cannot mutate operational state.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('policy-state','world-state','policies-objectives','operational','facts','supplies current facts and state','World State & Reducer → Policies & Objectives. Policies read typed facts and validity-aware state.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('policy-scheduler','policies-objectives','scheduler','operational','decisions','proposes affected work','Policies & Objectives → Scheduler. Policies create candidate work; bounded scheduling decides when to reevaluate.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('scheduler-arbitration','scheduler','arbitration-execution','operational','decisions','submits candidate intentions','Scheduler → Arbitration & Action Execution. Eligible intentions are arbitrated before a correlated command is committed.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('arbitration-transport','arbitration-execution','transport-protocol','operational','decisions','sends validated commands','Arbitration & Action Execution → Transport & Protocol. Revalidate at send; send/ack does not establish effect completion.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('transport-state','transport-protocol','world-state','operational','facts','returns ordered protocol/domain facts','Transport & Protocol → World State & Reducer. Observations return to state with origin and correlation where applicable.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('resource-runtime','shared-resources','session-runtime','operational','shared','provides versioned read-only views','Shared Resource Registry → Session Runtime. Shared resources are immutable snapshots.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('config-runtime-c3','configuration','session-runtime','operational','shared','provides validated config snapshot','Configuration → Session Runtime. The same inputs resolve deterministically to a validated model.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('navigation-policy','navigation','policies-objectives','structural','external','exposes navigation operations','Navigation → Policies & Objectives. Planner/executor/monitor capabilities compose with shared goal/task control.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('navigation-planning','policies-objectives','navigation','operational','decisions','requests a destination plan','Policies & Objectives → Navigation. Planning returns a route or reason and does not send actions.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('navigation-execution','navigation','scheduler','operational','decisions','executes one semantic step and reports progress','Navigation → Scheduler. The executor and monitor report progress, arrival, blocking, divergence, or replan needs.','proposed');
INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES ('telemetry-output','observability','observability-output','operational','shared','emits bounded diagnostic stream','Observability → Logs & diagnostic output. Consumers may observe gaps or newer snapshots; they do not control the session.','proposed');
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D04','When should the AI be evaluated?','B','When should the AI evaluate goals and policies?','Full polling spends CPU while idle; evaluating on every packet risks event storms and reentrancy.','Reactive hybrid with timers and bounded work budget.','["Measure idle CPU, burst handling, p99 decision latency, and delay for urgent operations.","Use controlled clock, ordered input, and replayable event sequences."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D06','How should local and future global navigation be structured?','B','How should local and future global navigation be structured?','Avoid rewriting Route/MapRoute while keeping responsibility boundaries clear.','Separate planning, stepwise execution, and progress monitoring. A* remains a candidate; verify arrival from observed state, and add global transitions only when needed.','["Validate an obstructed path and explicit unreachable result without an infinite loop.","Verify observed arrival, cancellation/map-change safety, stale-result rejection, and bounded replan.","Keep planning pure: it returns a path/reason and sends no actions."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D07','Which navigation data, cost, and algorithms are needed?','C','Which map data, costs, and navigation algorithms are useful?','The shortest path may not be the most useful; cost, constraints, and uncertainty affect the result.','Start with a simple baseline and compact maps. Decide cost semantics and caching before advanced navigation.','["Benchmark obstacles, disconnected components, and dynamic restrictions.","Compare search time, allocations, cache size, path quality, and observed execution cost.","Exercise invalid destination, no progress, changed map, cancellation, and stale calculation results."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D14','Which text format fits modular configuration?','B','Which textual format best serves the agreed modular configuration direction?','Manual editing should remain simple, including lists of rules.','Restricted YAML is the preferred candidate, with TOML as the main comparison. This remains open; close the format before publishing a schema.','["Compare equivalent representative rule sets across candidate formats.","Evaluate localized errors, comments, round-trip behavior, parser maintenance, and portability."]','open · preferred candidate, not approved','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D49','What canonical files and responsibilities should users see?','B','Which files and responsibility boundaries should be canonical?','Avoid a monolithic file and duplicated policy.','Propose an initial split by capability area. Validate the boundaries with representative tasks and allow the file list to evolve.','["Try locating and editing representative configuration without duplicating policy."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D50','What defaults and templates should be delivered?','B','Which defaults and templates should ship, and how will users discover options?','Balance visibility and useful onboarding against volume and obscure overrides.','Maintain a canonical definition for defaults and schema, with generated or verified templates. Avoid overwriting user edits.','["Test discovery and first-run setup, including behavior when some files already exist."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D51','How should conditions, targets, units, and language be expressed?','B/D','What grammar should represent conditions, targets, units, and language?','Avoid hundreds of incompatible parameters while keeping configuration understandable.','Use common typed predicates and explicit operators. Define handling of unknown values, bounds, and target scope without prescribing a grammar.','["Test representative predicates, unknown values, target scope, units, and explicit logical operators."]','open · proposed direction','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D52','How should priorities and overlapping rules be resolved?','B','How should priorities, overlapping rules, and conflicts between files be resolved?','Keep evaluation deterministic and separate configuration precedence from action arbitration.','Separate configuration precedence from action priority; choose deterministic tie-break, hysteresis, and an explanation for each resolution.','["Exercise overlapping rules with different priorities and shared resource claims; verify deterministic resolution."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D53','How should profiles, absence, disablement, lists, and overrides work?','B/D','How should users reuse profiles and represent absent, disabled, list, and override values?','Support useful reuse without accidental or implicit inheritance.','Start with defaults plus control; define partial profiles and explicit composition before implementation. Lists replace by default; list addition remains a hypothesis.','["Test removals, nulls, empty lists, and overrides for profile composition."]','open · proposed direction','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D54','How should config evolve without losing preferences?','B/D','How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?','Regeneration can overwrite edits; localized edits and migrations carry different costs.','Provide schema validation and localized errors early, create only missing files, and define a safe update approach before incompatible changes.','["Test ambiguous references, unknown fields, updates, existing-file preservation, and localized diagnostics."]','open · proposed recommendation','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D55','Optional visual configuration','D','How could optional visual editing use the same configuration model?','A separate UI model can diverge from the actual user files.','Treat visual editing as a future option. If considered, it should use the same model and preserve data it does not display.','["Evaluate round-trip behavior, preservation of unedited values, and concurrent changes before enabling writes."]','open · future evolution','discussion','public',1);
INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,revision) VALUES ('D56','How will configuration usability be demonstrated?','A/C','What evidence will show that configuration is genuinely user friendly?','Developer opinion is quick but biased; representative tasks provide observable evidence.','Compare representative tasks across formats. Set criteria in advance and measure completion time, errors, and requests for help.','["Compare representative edits across candidate formats.","Test error recovery, existing values, and localization of diagnostics.","Measure task completion time, errors, and requests for assistance."]','open · evidence required; usability validation is the agreed direction','discussion','public',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D04-A1','D04','Fixed tick','[]','[]','["Predictable cadence; pays idle cost."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D04-A2','D04','Pure events','[]','[]','["Reactive; risks reentrancy and packet-driven storms."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D04-A3','D04','Hybrid','[]','[]','["Timers and event grouping; adds scheduling policy."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D04','scheduler');
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D04','policies-objectives');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D04','decision','D04',1,'seeded','Public discussion baseline','{"title":"When should the AI be evaluated?","question":"When should the AI evaluate goals and policies?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D06-A1','D06','Monolithic routine','[]','[]','["Fast at first; couples planning, execution, and progress."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D06-A2','D06','Separate planning and execution','[]','[]','["Reusable boundary; requires a clear result/progress contract."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D06-A3','D06','Universal graph framework','[]','[]','["Premature breadth and framework cost."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D06','navigation');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D06','decision','D06',1,'seeded','Public discussion baseline','{"title":"How should local and future global navigation be structured?","question":"How should local and future global navigation be structured?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D07-A1','D07','Conventional A*','[]','[]','["Simple baseline; optimizes its configured path cost only."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D07-A2','D07','Precomputed connectivity','[]','[]','["Can speed global reachability; needs data generation and maintenance."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D07-A3','D07','Cache or hierarchy','[]','[]','["Can reduce repeated work; consumes memory and needs invalidation."]',2);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D07-A4','D07','Resource-weighted planner','[]','[]','["Can reflect resource constraints; adds policy and cost semantics."]',3);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D07','navigation');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D07','decision','D07',1,'seeded','Public discussion baseline','{"title":"Which navigation data, cost, and algorithms are needed?","question":"Which map data, costs, and navigation algorithms are useful?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D14-A1','D14','Restricted YAML','[]','[]','["Readable hierarchy; indentation and ambiguity risks."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D14-A2','D14','TOML','[]','[]','["Clear types; nested lists can be more verbose."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D14-A3','D14','JSON','[]','[]','["Interoperable; no standard comments."]',2);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D14-A4','D14','Purpose-built DSL','[]','[]','["Potentially ergonomic; creates parser and maintenance cost."]',3);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D14','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D14','decision','D14',1,'seeded','Public discussion baseline','{"title":"Which text format fits modular configuration?","question":"Which textual format best serves the agreed modular configuration direction?","state":"open · preferred candidate, not approved"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D49-A1','D49','File per function','[]','[]','["Easy to locate; requires agreement on capability boundaries."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D49-A2','D49','File per entity','[]','[]','["Entity cohesion; can fragment policies across files."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D49-A3','D49','Many files per detail','[]','[]','["Fine grained; raises discovery and maintenance complexity."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D49','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D49','decision','D49',1,'seeded','Public discussion baseline','{"title":"What canonical files and responsibilities should users see?","question":"Which files and responsibility boundaries should be canonical?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D50-A1','D50','Everything populated','[]','[]','["Visible and discoverable; can be noisy."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D50-A2','D50','Overrides only','[]','[]','["Compact; hides available configuration."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D50-A3','D50','Essentials active, advanced options commented','[]','[]','["Balanced; needs clear canonical defaults/schema."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D50','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D50','decision','D50',1,'seeded','Public discussion baseline','{"title":"What defaults and templates should be delivered?","question":"Which defaults and templates should ship, and how will users discover options?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D51-A1','D51','Typed predicates','[]','[]','["Simple and extensible; requires a defined vocabulary."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D51-A2','D51','Text expressions','[]','[]','["Compact; adds a parser and expression semantics."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D51-A3','D51','Full DSL','[]','[]','["Expressive; raises power and maintenance cost."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D51','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D51','decision','D51',1,'seeded','Public discussion baseline','{"title":"How should conditions, targets, units, and language be expressed?","question":"What grammar should represent conditions, targets, units, and language?","state":"open · proposed direction"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D52-A1','D52','First matching rule','[]','[]','["Simple; sensitive to file/order changes."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D52-A2','D52','Explicit priority and tie-break','[]','[]','["Predictable; requires more fields and a deterministic rule."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D52-A3','D52','Policy arbitration','[]','[]','["Useful for action conflicts; should not replace config precedence."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D52','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D52','decision','D52',1,'seeded','Public discussion baseline','{"title":"How should priorities and overlapping rules be resolved?","question":"How should priorities, overlapping rules, and conflicts between files be resolved?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D53-A1','D53','No profiles','[]','[]','["Minimal semantics; repeats settings."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D53-A2','D53','Partial profiles','[]','[]','["Reusable; needs explicit composition."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D53-A3','D53','Implicit inheritance','[]','[]','["Flexible; adds complexity."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D53','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D53','decision','D53',1,'seeded','Public discussion baseline','{"title":"How should profiles, absence, disablement, lists, and overrides work?","question":"How should users reuse profiles and represent absent, disabled, list, and override values?","state":"open · proposed direction"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D54-A1','D54','Regenerate everything','[]','[]','["Easy to implement; risks losing preferences."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D54-A2','D54','Explicit migration/diff','[]','[]','["Safer; takes more implementation effort."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D54-A3','D54','Localized editing','[]','[]','["Preserves comments; may require a specialized library."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D54','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D54','decision','D54',1,'seeded','Public discussion baseline','{"title":"How should config evolve without losing preferences?","question":"How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?","state":"open · proposed recommendation"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D55-A1','D55','Assisted text editor','[]','[]','["Low cost; relies on text fluency."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D55-A2','D55','Form per area','[]','[]','["Accessible; must round-trip the same model."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D55-A3','D55','Independent UI model','[]','[]','["Can diverge from user files and validation."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D55','configuration');
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D55','cli-container');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D55','decision','D55',1,'seeded','Public discussion baseline','{"title":"Optional visual configuration","question":"How could optional visual editing use the same configuration model?","state":"open · future evolution"}');
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D56-A1','D56','Developer opinion','[]','[]','["Low cost; high bias."]',0);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D56-A2','D56','Representative tasks across formats','[]','[]','["Relevant comparison; requires a prepared test and participants."]',1);
INSERT INTO architecture_alternatives(id,decision_id,title,advantages_json,disadvantages_json,tradeoffs_json,position) VALUES ('D56-A3','D56','Extensive usability study','[]','[]','["Broader evidence; higher time and cost."]',2);
INSERT INTO architecture_decision_elements(decision_id,element_id) VALUES ('D56','configuration');
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json) VALUES ('seed-D56','decision','D56',1,'seeded','Public discussion baseline','{"title":"How will configuration usability be demonstrated?","question":"What evidence will show that configuration is genuinely user friendly?","state":"open · evidence required; usability validation is the agreed direction"}');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D06','D07','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D07','D06','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D55','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D14','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D55','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D49','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D50','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D51','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D52','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D52','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D52','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D52','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D52','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D53','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D55','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D54','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D55','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D55','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D55','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D55','D56','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D14','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D49','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D50','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D51','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D52','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D53','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D54','related');
INSERT INTO architecture_decision_links(decision_id,related_decision_id,relation) VALUES ('D56','D55','related');
