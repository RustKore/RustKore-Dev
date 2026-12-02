-- Reorganize the public model around one candidate application container.
-- This is a logical C4 presentation only; it does not decide process or crate topology.

UPDATE architecture_elements
SET name='RustKore Headless Application',
	description='Candidate application container for the initial headless experience and its runtime responsibilities. Its C4 boundary does not decide process, thread, service, or crate topology.',
	responsibilities_json='["Provide the initial headless application boundary for the foundation and early Prototype deliveries.","Compose presentation, application operations, session lifecycle, and shared capabilities through explicit contracts."]',
	boundaries_json='["A final process, thread, service, or crate topology.","The complete future RustKore product scope."]',
	contracts_json='["The CLI / Presentation component adapts operator input to Application API operations.","Runtime ownership and protocol boundaries remain logical until their related decisions are resolved."]',
	definition_state='proposed',
	revision=revision+1,
	updated_at=unixepoch()
WHERE id='cli-container' AND kind='container' AND archived_at IS NULL;

UPDATE architecture_elements
SET parent_id='cli-container',
	display_order=CASE id
		WHEN 'application-api' THEN 100 WHEN 'supervisor' THEN 200 WHEN 'session-runtime' THEN 300
		WHEN 'session-gateway' THEN 400 WHEN 'transport-protocol' THEN 500 WHEN 'protocol' THEN 600 WHEN 'world-state' THEN 700
		WHEN 'policies-objectives' THEN 800 WHEN 'scheduler' THEN 900 WHEN 'arbitration-execution' THEN 1000 WHEN 'navigation' THEN 1100
		WHEN 'configuration' THEN 1200 WHEN 'shared-resources' THEN 1300 WHEN 'observability' THEN 1400 ELSE display_order END,
	revision=revision+1,
	updated_at=unixepoch()
WHERE kind='component' AND parent_id='runtime-container' AND archived_at IS NULL;

INSERT OR IGNORE INTO architecture_elements(
	id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,
	definition_state,implementation_state,display_order
) VALUES (
	'cli-presentation','CLI / Presentation','component','cli-container',
	'Adapts command-line input and output to semantic application operations and read-only session views.',
	'["Parse operator commands and present validation results, status, events, and diagnostics.","Translate presentation actions into Application API requests and display their outcomes."]',
	'["Session lifecycle ownership, protocol I/O, gameplay policy, and direct mutation of session state."]',
	'["Presentation input → validated Application API operation; results are presented without implying remote completion."]',
	'recommended','not_implemented',0
);

UPDATE architecture_elements SET
	description='Receives semantic application operations and returns standardized operation results and read-only status.',
	responsibilities_json='["Validate application-level requests and delegate lifecycle operations to Supervisor.","Expose create, start, stop, restart, reload, list, and inspect operations without exposing mutable session internals."]',
	boundaries_json='["Command-line parsing and presentation.","Socket ownership, protocol interpretation, or direct mutation of session-owned state."]',
	contracts_json='["Application API operations: create/start/stop/restart/reload/list/inspect → typed result and read-only status."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='application-api' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Owns the product-level session catalog and lifecycle of Session Runtime handles.',
	responsibilities_json='["Create, start, stop, restart, and coordinate session handles and profiles.","Track lifecycle generations and product-level session metrics."]',
	boundaries_json='["Mutable gameplay or world state owned by each Session Runtime.","Direct transport, packet interpretation, or gameplay action selection."]',
	contracts_json='["SessionHandle: session identity and generation; stale generation commands are rejected.","Lifecycle coordination does not grant Supervisor ownership of session state."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='supervisor' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Coordinates one logical session and owns its mutable operational state, including ordered facts and action reconciliation.',
	responsibilities_json='["Own the single mutable state authority for one logical session.","Coordinate transport, protocol, state reduction, scheduling, action execution, configuration, shared resources, and observation through explicit contracts.","Process session facts and controls in a defined order and preserve session identity and generation."]',
	boundaries_json='["Product-wide lifecycle catalog owned by Supervisor.","A decision about one process, thread, executor, or crate per session."]',
	contracts_json='["One Session Runtime is the mutable operational-state owner for its logical session.","SessionHandle carries identity and generation; cross-session events require explicit scope.","Sent commands, acknowledgements, observed effects, and objective completion remain distinct. "]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='session-runtime' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Defines the minimum normalized session-facing operations, events, and results without prescribing proxy infrastructure.',
	responsibilities_json='["Provide the narrow session interaction contract used by the application boundary.","Expose normalized operations, events, and results while leaving concrete integration capabilities open."]',
	boundaries_json='["Proxy, relay, or external-integration infrastructure unless separately justified.","CLI presentation details or an assumption that send or acknowledgement means remote completion."]',
	contracts_json='["SessionGateway: normalized session operations → events and results; no CLI dependency.","The gateway is a logical contract and does not imply a process, service, or network hop."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='session-gateway' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Owns connection lifecycle and byte I/O while remaining independent of protocol interpretation.',
	responsibilities_json='["Open and close session connections.","Read and write byte chunks and manage bounded I/O buffers.","Report partial writes, failures, and disconnections to the session owner.","Integrate with an execution runtime selected later."]',
	boundaries_json='["Framing, profile selection, packet identity, or message interpretation; those belong to Protocol.","Gameplay policy, action selection, or world-state mutation.","A decision about process, thread, service, or crate boundaries."]',
	contracts_json='["Transport I/O exchanges byte chunks and explicit connection outcomes; it carries no packet or gameplay semantics.","Connection failures and partial writes are explicit outcomes; runtime choice remains open."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='transport-protocol' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Owns profile-aware incremental framing and binary codecs as a Sans-I/O responsibility; RustKore integration and profile verification remain unverified.',
	responsibilities_json='["FrameBuffer incrementally separates bounded frames from byte input without treating TCP reads as messages.","PacketCodec dispatches definitions by profile, phase, direction, and packet identity.","VersionedCodec and Packet Definitions encode and decode context-dependent structures; compatible version differences may be inline.","ProtocolProfile and ProtocolPhase select the applicable definitions and message lifecycle context.","Typed Messages and Normalization convert wire representations into profile-neutral domain facts.","Return explicit outcomes for malformed, unknown, or incompatible messages."]',
	boundaries_json='["Socket ownership, byte transport, or connection lifecycle; those belong to Transport.","Gameplay decisions, action selection, or direct world-state mutation.","A decision about process, thread, service, or crate boundaries."]',
	contracts_json='["FrameBuffer: bounded incremental input yields complete frames while incomplete bytes remain available for later input.","PacketCodec: profile, phase, direction, and packet identity select one typed encode/decode operation with an explicit result.","VersionedCodec selects a compatible structure using explicit version context; deku remains a candidate, not an approved dependency.","Packet Definitions remain per packet where useful; incompatible structures or semantics need not be forced into one type.","Typed Messages and Normalization keep binary representations and profile versions out of domain state.","One profile identity and phase context are used consistently by framing and codec dispatch.","Unknown messages are distinguished from malformed frames; credential material is excluded from Debug, serialization, and logs."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='protocol' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Reduces normalized domain facts into session-owned state while preserving the source and certainty of each value.',
	responsibilities_json='["Apply ordered domain facts to the one mutable state owned by Session Runtime.","Represent direct observation separately from estimates and derived values.","Track validity, freshness, provenance, and uncertainty so consumers can reason about confidence.","Reconcile command acknowledgements and later observations without treating them as equivalent."]',
	boundaries_json='["Sockets, packet framing, and binary decoding.","Configuration syntax, policy decisions, action authorization, or navigation planning."]',
	contracts_json='["Reducer: ordered normalized domain facts → revisioned state with provenance, validity, freshness, and uncertainty.","Only Session Runtime coordinates mutation; Protocol does not write this state directly."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='world-state' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Evaluates goals and policies against typed facts and validity-aware state, then proposes finite candidate work.',
	responsibilities_json='["Evaluate affected policies and persistent objectives using read-only state views.","Propose candidate tasks, intentions, and navigation requests for scheduling."]',
	boundaries_json='["Packet encoding, socket access, or sending commands.","Final action authorization, execution scheduling, or a separate task lifecycle for every policy."]',
	contracts_json='["Policy evaluation: typed facts and read-only state → candidate work with explicit relevance and constraints.","Policies propose work; Scheduler determines when eligible work is evaluated."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='policies-objectives' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Coordinates bounded work for one session across task priorities, deadlines, interruptions, timers, and fairness.',
	responsibilities_json='["Order and coordinate eligible work, deadlines, interrupts, cancellation, and priorities.","Bound execution budgets and reevaluate work in response to relevant facts and timers.","Coordinate navigation steps and arbitration without assuming a remote action succeeded."]',
	boundaries_json='["Blocking network or diagnostic I/O, unbounded polling, or direct packet encoding.","Assuming command submission or acknowledgement proves a world-state change."]',
	contracts_json='["Clock: monotonic time and timers → logical instant; replay avoids real sleeps.","Scheduler coordinates eligibility and budgets but leaves final authorization to Arbitration & Action Execution."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='scheduler' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Performs the final action authorization and validation, commits correlated commands, and reconciles distinct evidence of execution.',
	responsibilities_json='["Arbitrate compatible eligible intentions and acquire required semantic resources.","Revalidate current context and authorization immediately before sending a command.","Track local acceptance, transport send, server acknowledgement, observed effect, and objective completion as distinct outcomes."]',
	boundaries_json='["Gameplay policy or navigation planning.","Direct socket ownership or an assumption that a sent command or acknowledgement proves completion."]',
	contracts_json='["ActionExecution: intention plus current context → authorized local command and correlated evidence.","Every action passes final arbitration and validation; remote results are established only by applicable observations."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='arbitration-execution' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Separates route planning, bounded step execution, and progress monitoring based on observations.',
	responsibilities_json='["Planner returns a route or an explicit reason without sending actions.","Executor performs one bounded semantic step when coordinated by Scheduler.","Progress monitor reports observed arrival, blockage, divergence, or a need to replan."]',
	boundaries_json='["Socket access or packet encoding.","Final action authorization, strategy-wide policy, or treating an estimate or sent destination as observed arrival."]',
	contracts_json='["NavigationPlan: origin, destination, map revision, and constraints → plan or reason.","Execution progress is reported from observations; send confirmation and movement start do not prove arrival."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='navigation' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Resolves modular user configuration inputs into validated, immutable configuration snapshots identified by revision.',
	responsibilities_json='["Load purpose-oriented user files and references.","Resolve and validate a deterministic configuration model with localized diagnostics.","Expose immutable configuration snapshots so each session can identify the revision it uses."]',
	boundaries_json='["Gameplay decisions or arbitrary callbacks.","An approved file format, schema, or serialization technology; these remain open."]',
	contracts_json='["Modular, separately editable configuration is the current direction; file format and schema remain undecided.","ConfigResolver: inputs and references → deterministic validated immutable model with revision identity."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='configuration' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Provides shared, immutable, versioned reference resources to session runtimes.',
	responsibilities_json='["Resolve keys and versions to consistent read-only resource views.","Share reusable reference data without taking ownership of session state."]',
	boundaries_json='["Mutable session world state or mandatory process/executor topology.","An assumption that resource snapshots require a distinct persistent data store."]',
	contracts_json='["ResourceRegistry: resource key plus version → immutable view.","In-memory snapshots are an internal responsibility of the registry unless persistence is explicitly established."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='shared-resources' AND archived_at IS NULL;

UPDATE architecture_elements SET
	description='Publishes bounded diagnostics and read-only observations on a flow independent of operational authority.',
	responsibilities_json='["Expose bounded logs, metrics, traces, and read-only snapshots for observation.","Allow slow consumers to observe a gap or newer snapshot without blocking session execution."]',
	boundaries_json='["Command authority, mutable state ownership, prolonged execution locks, or unbounded queues.","A claim that diagnostic output is persisted in files before retention and storage are decided."]',
	contracts_json='["Diagnostic publication is bounded and non-blocking; telemetry cannot change operational state or delay the decision path."]',
	revision=revision+1,updated_at=unixepoch()
WHERE id='observability' AND archived_at IS NULL;

UPDATE architecture_elements SET archived_at=unixepoch(),revision=revision+1,updated_at=unixepoch()
WHERE id IN ('runtime-container','resource-store','observability-output') AND archived_at IS NULL;

-- The former store and output nodes are archived because persistence is not established.
-- Their records, identifiers, evidence, and any links remain intact for history.
UPDATE architecture_relationships SET archived_at=unixepoch(),revision=revision+1
WHERE id IN ('runtime-resources','runtime-diagnostics','telemetry-output') AND archived_at IS NULL;

UPDATE architecture_relationships SET
	source_id='cli-presentation',target_id='application-api',kind='operational',stage='decisions',
	purpose='calls application operations',
	meaning='CLI / Presentation → Application API. Validated operator input invokes semantic application operations and displays their result; presentation does not own lifecycle or session state.',
	revision=revision+1
WHERE id='cli-runtime' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	target_id='cli-container',purpose='loads validated configuration',
	meaning='User configuration files → RustKore Headless Application. Configuration resolves inputs to a deterministic, validated, immutable model; file format remains open.',
	revision=revision+1
WHERE id='runtime-config' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='operational',stage='decisions',purpose='delegates lifecycle operations',
	meaning='Application API → Supervisor. Semantic application calls request product-level lifecycle operations; Supervisor does not control gameplay state.',
	revision=revision+1
WHERE id='api-supervisor' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='structural',stage='shared',purpose='owns session lifecycle handles',
	meaning='Supervisor → Session Runtime. Supervisor creates and coordinates session handles and lifecycle generations, not per-session world mutation.',
	revision=revision+1
WHERE id='supervisor-runtime' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='contract',stage='external',purpose='uses the session gateway contract',
	meaning='Session Runtime → Session Gateway. The gateway is the minimum normalized session-facing contract; no proxy or external service topology is implied.',
	revision=revision+1
WHERE id='runtime-gateway' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='contract',stage='shared',purpose='provides protocol context',
	meaning='Session Runtime → Protocol. Supplies profile, phase, and message context to a Sans-I/O boundary; Protocol returns typed messages or encoded bytes without owning sockets or world state.',
	revision=revision+1
WHERE id='runtime-protocol' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='contract',stage='shared',purpose='coordinates connection lifecycle',
	meaning='Session Runtime → Transport. Coordinates connection lifecycle and byte I/O through an execution-runtime adapter; Transport does not interpret protocol messages.',
	revision=revision+1
WHERE id='runtime-transport' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='structural',stage='shared',purpose='owns mutable session state',
	meaning='Session Runtime → World State & Reducer. One logical session has one mutable-state authority; normalized facts are reduced in order with provenance and uncertainty.',
	revision=revision+1
WHERE id='runtime-world' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='structural',stage='decisions',purpose='coordinates bounded decision work',
	meaning='Session Runtime → Scheduler. Session Runtime scopes the work cycle and its state; Scheduler coordinates deadlines, interrupts, priorities, and execution budgets.',
	revision=revision+1
WHERE id='runtime-scheduler' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='structural',stage='decisions',purpose='coordinates action authority',
	meaning='Session Runtime → Arbitration & Action Execution. The session owner coordinates final authorization and reconciles send, acknowledgement, and observed outcome separately.',
	revision=revision+1
WHERE id='runtime-arbiter' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='operational',stage='shared',purpose='publishes bounded observations',
	meaning='Session Runtime → Observability. Bounded read-only telemetry is emitted on an independent flow and cannot alter operational state or authority.',
	revision=revision+1
WHERE id='runtime-observe' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='operational',stage='facts',purpose='normalizes typed messages into domain facts',
	meaning='Protocol → World State & Reducer. Protocol decodes and normalizes typed messages into ordered domain facts; only the session state owner applies them.',
	revision=revision+1
WHERE id='transport-state' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='operational',stage='decisions',purpose='requests a destination plan',
	meaning='Policies & Objectives → Navigation. Requests a route or explicit planning reason; planning does not send actions.',
	revision=revision+1
WHERE id='navigation-planning' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	source_id='navigation',target_id='policies-objectives',kind='operational',stage='facts',
	purpose='returns plan and planning outcome',
	meaning='Navigation → Policies & Objectives. Returns a route, explicit planning reason, or observed progress context; policies still cannot send packets.',
	revision=revision+1
WHERE id='navigation-policy' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	source_id='scheduler',target_id='navigation',kind='operational',stage='decisions',
	purpose='dispatches a bounded navigation step',
	meaning='Scheduler → Navigation. Coordinates one eligible semantic step, deadline, or interruption; final action authorization remains with Arbitration & Action Execution.',
	revision=revision+1
WHERE id='navigation-execution' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='operational',stage='shared',purpose='provides a validated config revision',
	meaning='Configuration → Session Runtime. Supplies a validated immutable snapshot identified by revision; format and schema remain open.',
	revision=revision+1
WHERE id='config-runtime-c3' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	kind='contract',stage='shared',purpose='provides versioned read-only resources',
	meaning='Shared Resource Registry → Session Runtime. Provides immutable versioned resource views; session state remains separately owned.',
	revision=revision+1
WHERE id='resource-runtime' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	purpose='encodes an authorized command',
	meaning='Arbitration & Action Execution → Protocol. Supplies a finally validated command for profile-aware encoding; successful encoding or transport send does not establish remote effect completion.',
	revision=revision+1
WHERE id='arbitration-transport' AND archived_at IS NULL;

UPDATE architecture_relationships SET
	purpose='exchanges authorized session traffic',
	meaning='RustKore → Authorized game server. Sends protocol traffic only for a selected authorized profile; incoming observations are represented by the reverse relationship.',
	revision=revision+1
WHERE id='client-server' AND archived_at IS NULL;

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'server-rustkore','authorized-game-server','rustkore','operational','facts','returns protocol observations',
	'Authorized game server → RustKore. Server responses and observations return to the system; they do not by themselves prove every requested action completed.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='authorized-game-server' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='rustkore' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'operator-application','operator','cli-container','operational','external','operates the headless application',
	'Player / operator → RustKore Headless Application. Provides input and receives presented status through the candidate application boundary.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='operator' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='cli-container' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'application-server','cli-container','authorized-game-server','operational','external','sends authorized protocol traffic',
	'RustKore Headless Application → Authorized game server. The candidate application exchanges traffic only under an explicitly selected authorized profile.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='cli-container' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='authorized-game-server' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'server-application','authorized-game-server','cli-container','operational','facts','returns server observations',
	'Authorized game server → RustKore Headless Application. Server responses are received by the candidate application; this does not assert process or connection-library choices.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='cli-container' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='authorized-game-server' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'transport-protocol-inbound','transport-protocol','protocol','operational','facts','passes incoming bytes for framing',
	'Transport → Protocol. Byte chunks enter the Sans-I/O framing and codec boundary; Transport does not interpret packet semantics.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='transport-protocol' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='protocol' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'protocol-transport-outbound','protocol','transport-protocol','operational','decisions','passes encoded bytes for writing',
	'Protocol → Transport. Encoded byte chunks are handed to the I/O boundary for writing; partial writes and failures remain explicit transport outcomes.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='protocol' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='transport-protocol' AND archived_at IS NULL);

INSERT OR IGNORE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state)
SELECT 'navigation-progress','navigation','scheduler','operational','facts','reports observed navigation progress',
	'Navigation → Scheduler. Reports observed progress, blockage, divergence, or arrival evidence; neither a sent step nor movement-start confirmation alone proves arrival.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='navigation' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='scheduler' AND archived_at IS NULL);

UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision';
INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,reason,snapshot_json)
SELECT 'seed-model-0021','model','architecture',next_value-1,'reorganized',
	'Reframed C2 as a candidate application container, clarified ownership and operational contracts, and archived unsubstantiated storage boundaries.',
	json_object(
		'migration','0021',
		'activeContainer','cli-container',
		'addedElements',json_array('cli-presentation'),
		'archivedElements',json_array('runtime-container','resource-store','observability-output'),
		'archivedRelationships',json_array('runtime-resources','runtime-diagnostics','telemetry-output'),
		'preservedDecisionIds',json_array('D04','D06','D07','D14','D49','D50','D51','D52','D53','D54','D55','D56'),
		'processTopology','undecided'
	)
FROM architecture_sequences WHERE name='model_revision';
