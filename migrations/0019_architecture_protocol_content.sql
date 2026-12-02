-- Curated protocol architecture update. Existing collaborative revisions are left untouched.

UPDATE architecture_elements
SET name='Transport',
	description='Owns session network I/O while keeping byte transfer separate from protocol interpretation.',
	responsibilities_json='["Open and close session connections.","Read and write byte chunks and manage bounded I/O buffers.","Report partial writes, failures, and disconnections to the session owner.","Integrate with an execution runtime selected later."]',
	boundaries_json='["Packet framing, profile selection, or message interpretation; those belong to Protocol.","Gameplay policy, action selection, or world-state mutation.","A decision about process, thread, service, or crate boundaries."]',
	contracts_json='["Transport I/O: byte chunks and connection outcomes; no packet or gameplay semantics.","Connection and write failures are explicit outcomes; runtime choice remains open."]',
	definition_state='proposed',
	implementation_state='not_implemented',
	revision=revision+1,
	updated_at=unixepoch()
WHERE id='transport-protocol'
	AND revision=1
	AND name='Transport & Protocol';

INSERT OR IGNORE INTO architecture_elements(
	id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,
	definition_state,implementation_state,display_order
) VALUES (
	'protocol','Protocol','component','runtime-container',
	'Owns profile-aware framing and binary codecs as a Sans-I/O responsibility. A separate experimental implementation has informed this proposal; RustKore integration and profile verification have not been demonstrated.',
	'["FrameBuffer: incrementally frame bounded byte input without treating TCP reads as messages.","PacketCodec: dispatch definitions by profile, phase, direction, and packet identity.","VersionedCodec and Packet Definitions: encode and decode context-dependent binary structures with inline version differences where they remain compatible.","ProtocolProfile and ProtocolPhase: select the applicable profile and message lifecycle phase.","Convert binary frames into Typed Messages and normalize them without leaking wire versions into gameplay state.","Return explicit errors for malformed, unknown, or incompatible input."]',
	'["Socket ownership, byte transport, or connection lifecycle; those belong to Transport.","Gameplay decisions, action selection, or direct world-state mutation.","A decision about process, thread, service, or crate boundaries."]',
	'["FrameBuffer: bounded incremental input yields complete frames while incomplete bytes remain available for later input.","PacketCodec: profile, phase, direction, and packet identity select a typed decode or encode operation with an explicit error result.","VersionedCodec: version context selects packet structure; deku remains a candidate, not an approved dependency.","Packet Definitions: one definition per packet may carry inline compatible version differences; incompatible meanings need not be forced into one type.","Typed Messages and Normalization: binary representations become profile-neutral messages before domain handling.","Profile identity and phase must remain consistent across framing and codec dispatch.","Authentication material must not leak through Debug output, serialization, or logs."]',
	'proposed','not_implemented',450
);

-- Keep stable relationship IDs and direction while separating byte I/O from codecs.
UPDATE architecture_relationships
SET target_id='protocol',
	purpose='selects protocol profile and codec context',
	meaning='Session Runtime → Protocol. Supplies profile, phase, and byte input to a Sans-I/O boundary; Protocol returns typed messages or encoded bytes without owning sockets.',
	revision=revision+1
WHERE id='runtime-protocol' AND revision=1 AND target_id='transport-protocol';

UPDATE architecture_relationships
SET target_id='protocol',
	purpose='encodes validated commands',
	meaning='Arbitration & Action Execution → Protocol. Requests profile-specific encoding for validated commands; encoding or sending does not establish remote effect completion.',
	revision=revision+1
WHERE id='arbitration-transport' AND revision=1 AND target_id='transport-protocol';

UPDATE architecture_relationships
SET source_id='protocol',
	purpose='returns ordered typed messages',
	meaning='Protocol → World State & Reducer. Provides decoded typed messages as ordered facts; the reducer owns validity and state mutation.',
	revision=revision+1
WHERE id='transport-state' AND revision=1 AND source_id='transport-protocol';

INSERT OR IGNORE INTO architecture_relationships(
	id,source_id,target_id,kind,stage,purpose,meaning,definition_state
)
SELECT 'runtime-transport','session-runtime','transport-protocol','structural','external',
	'owns session connection lifecycle',
	'Session Runtime → Transport. Coordinates connection lifecycle and byte I/O through an execution-runtime adapter; Transport does not interpret protocol messages.',
	'proposed'
WHERE EXISTS(SELECT 1 FROM architecture_elements WHERE id='session-runtime' AND archived_at IS NULL)
	AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='transport-protocol' AND archived_at IS NULL);
