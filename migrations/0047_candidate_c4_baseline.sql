-- Candidate baseline reconciliation. Abort on drift from the inspected local migration baseline.

CREATE TABLE rk_r12_c4_guard (ok INTEGER NOT NULL CHECK(ok=1));

INSERT INTO rk_r12_c4_guard SELECT CASE WHEN COUNT(*)=17 THEN 1 ELSE 0 END FROM architecture_elements WHERE (id='rustkore' AND revision=1 AND archived_at IS NULL) OR (id='cli-container' AND revision=2 AND archived_at IS NULL) OR (id='cli-presentation' AND revision=1 AND archived_at IS NULL) OR (id='application-api' AND revision=3 AND archived_at IS NULL) OR (id='supervisor' AND revision=3 AND archived_at IS NULL) OR (id='session-runtime' AND revision=3 AND archived_at IS NULL) OR (id='transport-protocol' AND revision=4 AND archived_at IS NULL) OR (id='protocol' AND revision=3 AND archived_at IS NULL) OR (id='world-state' AND revision=3 AND archived_at IS NULL) OR (id='policies-objectives' AND revision=3 AND archived_at IS NULL) OR (id='scheduler' AND revision=3 AND archived_at IS NULL) OR (id='arbitration-execution' AND revision=3 AND archived_at IS NULL) OR (id='navigation' AND revision=3 AND archived_at IS NULL) OR (id='configuration' AND revision=3 AND archived_at IS NULL) OR (id='configuration-files' AND revision=1 AND archived_at IS NULL) OR (id='shared-resources' AND revision=3 AND archived_at IS NULL) OR (id='observability' AND revision=3 AND archived_at IS NULL);

CREATE TABLE rk_r12_c4_changes (id TEXT PRIMARY KEY,description TEXT NOT NULL,boundary TEXT NOT NULL,responsibilities TEXT,contracts TEXT);

INSERT INTO rk_r12_c4_changes VALUES('rustkore','Independent Rust client for authorized Ragnarok Online automation.','Product scope is defined by the client architecture specification.','["Independent Rust client for authorized Ragnarok Online automation."]','["Authorized automation client with external coordination."]');

INSERT INTO rk_r12_c4_changes VALUES('cli-container','Candidate headless application boundary for the MVP.','Process, thread and crate topology remain subject to D08, D09 and D17.','["Candidate headless application boundary for the MVP."]','["CLI and application operations share semantic contracts."]');

INSERT INTO rk_r12_c4_changes VALUES('cli-presentation','Adapts CLI input and output to semantic operations shared with automation.','GUI is outside MVP. Presentation never mutates session state directly.','["Adapts CLI input and output to semantic operations shared with automation."]','["Operator input → application request → observable result."]');

INSERT INTO rk_r12_c4_changes VALUES('application-api','Provides semantic session and objective operations with explicit results.','Exact public operations remain subject to D17. Reload is post-MVP.','["Provides semantic session and objective operations with explicit results."]','["Create, start, stop, inspect and request or cancel objectives through typed results."]');

INSERT INTO rk_r12_c4_changes VALUES('supervisor','Coordinates logical session lifecycle and isolates session ownership.','Physical deployment and concurrency remain subject to D08 and D09.','["Coordinates logical session lifecycle and isolates session ownership."]','["Session identity and generation → lifecycle handle."]');

INSERT INTO rk_r12_c4_changes VALUES('session-runtime','Owns mutable state for one logical session and processes ordered facts.','Bound work and queues. Distinguish generation, connection and map entry.','["Owns mutable state for one logical session and processes ordered facts."]','["Ordered facts and validated commands → session state and results."]');

INSERT INTO rk_r12_c4_changes VALUES('transport-protocol','Transports bounded streams and reports partial writes or disconnects.','Network runtime and failure policies remain subject to D08 and D12.','["Transports bounded streams and reports partial writes or disconnects."]','["Bounded byte stream → frames; report partial writes and disconnects."]');

INSERT INTO rk_r12_c4_changes VALUES('protocol','Frames and decodes profile-specific traffic into typed semantic events.','Unknown lengths fail explicitly. Initial profile and framing remain subject to D11, D46 and D59.','["Frames and decodes profile-specific traffic into typed semantic events."]','["Profile-specific frames → typed events; validated operations → encoded messages."]');

INSERT INTO rk_r12_c4_changes VALUES('world-state','Owns observed session facts and distinguishes confirmed, inferred, stale and unknown values.','Intended movement is not confirmed position. Session and map identities have distinct lifetimes.','["Owns observed session facts and distinguishes confirmed, inferred, stale and unknown values."]','["Observed events → confirmed, inferred, stale or unknown facts."]');

INSERT INTO rk_r12_c4_changes VALUES('policies-objectives','Evaluates configured policies against current facts to express objectives.','Policy evaluation does not send commands. Decision contracts remain subject to D02, D04 and D51.','["Evaluates configured policies against current facts to express objectives."]','["Current facts and validated configuration → objective with reason."]');

INSERT INTO rk_r12_c4_changes VALUES('scheduler','Tracks task progress, cancellation and revalidated resumption.','Scheduling and lifecycle guarantees remain subject to D60.','["Tracks task progress, cancellation and revalidated resumption."]','["Objective and operation results → progress, cancellation or revalidated resumption."]');

INSERT INTO rk_r12_c4_changes VALUES('arbitration-execution','Validates authority and semantic resource conflicts before admitting operations.','Send commitment and remote evidence remain distinct under D03, D05 and D57.','["Validates authority and semantic resource conflicts before admitting operations."]','["Semantic request → admission, conflict or bounded execution result."]');

INSERT INTO rk_r12_c4_changes VALUES('navigation','Plans local and global routes and reconciles execution against observed movement. Send confirmation and movement start do not prove arrival.','Geometry and dynamic state are separate. Algorithms and global scope remain subject to D06, D07 and D27.','["Plans local and global routes and reconciles execution against observed movement. Send confirmation and movement start do not prove arrival."]','["Current geometry, context and destination → route or explicit failure."]');

INSERT INTO rk_r12_c4_changes VALUES('configuration','Validates native YAML and prepares typed configuration by responsibility.','Schema, defaults and composition remain subject to D49 through D54 and D62. Legacy conversion is post-MVP.','["Validates native YAML and prepares typed configuration by responsibility."]','["YAML inputs → validated typed configuration or localized diagnostics."]');

INSERT INTO rk_r12_c4_changes VALUES('configuration-files','Native YAML configuration inputs with useful defaults and documented areas.','No approved final schema or parser is implied by D14 format approval.','["Native YAML configuration inputs with useful defaults and documented areas."]','["Documented native YAML inputs → coherent validated revision."]');

INSERT INTO rk_r12_c4_changes VALUES('shared-resources','Provides compatible immutable reference snapshots with explicit identity and provenance.','Mutable session state is private. Data authorization remains subject to D37.','["Provides compatible immutable reference snapshots with explicit identity and provenance."]','["Identity and revision → immutable compatible resource view."]');

INSERT INTO rk_r12_c4_changes VALUES('observability','Provides bounded correlated diagnostics without operational authority.','Redact secrets and avoid blocking decisions; retention and format remain subject to D26.','["Provides bounded correlated diagnostics without operational authority."]','["Correlated read-only observations → bounded diagnostic output."]');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility)
SELECT 'rk-r12-element-'||e.id,'element',e.id,e.revision+1,NULL,'baseline_reconciled',
'Candidate baseline RK-MVP-2026-12-15-r1.2',
json_object('previous',json_object('description',e.description,'boundaries',json(e.boundaries_json),'responsibilities',json(e.responsibilities_json),'contracts',json(e.contracts_json),'revision',e.revision),
'proposed',json_object('description',c.description,'boundaries',json_array(c.boundary),'responsibilities',json(c.responsibilities),'contracts',json(c.contracts))), 'public'
FROM architecture_elements e JOIN rk_r12_c4_changes c ON c.id=e.id;

UPDATE architecture_elements SET description=(SELECT description FROM rk_r12_c4_changes c WHERE c.id=architecture_elements.id),
boundaries_json=json_array((SELECT boundary FROM rk_r12_c4_changes c WHERE c.id=architecture_elements.id)),
responsibilities_json=(SELECT responsibilities FROM rk_r12_c4_changes c WHERE c.id=architecture_elements.id),
contracts_json=(SELECT contracts FROM rk_r12_c4_changes c WHERE c.id=architecture_elements.id),
revision=revision+1,updated_at=unixepoch() WHERE id IN (SELECT id FROM rk_r12_c4_changes);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility)
SELECT 'rk-r12-model','model','architecture',next_value,NULL,'baseline_reconciled',
'Candidate baseline RK-MVP-2026-12-15-r1.2',json_object('elements',(SELECT json_group_array(id) FROM rk_r12_c4_changes)),'public'
FROM architecture_sequences WHERE name='model_revision';
UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision';
DROP TABLE rk_r12_c4_changes;

DROP TABLE rk_r12_c4_guard;
