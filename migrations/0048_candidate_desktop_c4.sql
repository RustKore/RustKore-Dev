-- Candidate Desktop boundaries. Proposed logical model only; no runtime or decision approvals.

CREATE TABLE rk_desktop_guard (ok INTEGER NOT NULL CHECK(ok=1));

INSERT INTO rk_desktop_guard SELECT CASE WHEN EXISTS(SELECT 1 FROM architecture_elements WHERE id='rustkore' AND revision=2 AND archived_at IS NULL) AND EXISTS(SELECT 1 FROM architecture_elements WHERE id='application-api' AND revision=4 AND archived_at IS NULL) AND NOT EXISTS(SELECT 1 FROM architecture_elements WHERE id LIKE 'desktop-%') AND NOT EXISTS(SELECT 1 FROM architecture_relationships WHERE id LIKE 'desktop-%') THEN 1 ELSE 0 END;

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-application','RustKore Desktop','container','rustkore','Candidate post-MVP local Desktop boundary.','["Presents the client through a modular desktop workspace."]','["Physical process and topology remain subject to D09 and D17."]','["Semantic access to Application API without gameplay authority."]','proposed','not_implemented',5000);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-application','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-application';

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-shell','Desktop shell','component','desktop-application','Owns window lifecycle, navigation and workspace composition.','["Coordinates visual modules and accessible controls."]','["No protocol, sockets or gameplay arbitration."]','["Visual intentions pass through the presentation adapter."]','proposed','not_implemented',5100);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-shell','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-shell';

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-presentation','Presentation adapter','component','desktop-application','Adapts read-only projections and correlated operation results.','["Bounds visual work and preserves command context."]','["Core owns state and validates all commands."]','["Contextual queries and intents use Application API."]','proposed','not_implemented',5200);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-presentation','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-presentation';

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-modules','Internal visual modules','component','desktop-application','Presents scoped state and captures user intentions.','["Supports independent instances with Selected, Pinned or Global binding."]','["No external plugin ABI or direct Core mutation."]','["Visual preferences and explicit scope accompany each instance."]','proposed','not_implemented',5300);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-modules','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-modules';

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-layout','Desktop layout storage','component','desktop-application','Stores versioned visual layouts and preferences.','["Restores workspaces and preserves incompatible originals."]','["Exclude secrets, observed gameplay and pending commands."]','["Visual storage remains separate from gameplay YAML."]','proposed','not_implemented',5400);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-layout','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-layout';

INSERT INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,display_order) VALUES('desktop-visual-world','Visual World','component','desktop-application','Optional future renderer of semantic world projections.','["Uses separately authorized assets and bounded decoding."]','["Rendering has no gameplay authority; D21 and D37 govern assets."]','["Optional rendering consumes read-only world projections."]','future','not_implemented',5500);

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-element-desktop-visual-world','element',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'description',description,'definitionState',definition_state),'public' FROM architecture_elements WHERE id='desktop-visual-world';

INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES('desktop-shell-modules','desktop-shell','desktop-modules','operational','external','Hosts internal visual modules.','The shell manages visual lifecycle and selection.','proposed');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-relation-desktop-shell-modules','relationship',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'meaning',meaning,'definitionState',definition_state),'public' FROM architecture_relationships WHERE id='desktop-shell-modules';

INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES('desktop-shell-layout','desktop-shell','desktop-layout','contract','shared','Saves and restores visual layout.','Layout data excludes gameplay state and secrets.','proposed');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-relation-desktop-shell-layout','relationship',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'meaning',meaning,'definitionState',definition_state),'public' FROM architecture_relationships WHERE id='desktop-shell-layout';

INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES('desktop-modules-adapter','desktop-modules','desktop-presentation','contract','decisions','Submits scoped intentions and reads projections.','Modules use the shared presentation boundary.','proposed');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-relation-desktop-modules-adapter','relationship',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'meaning',meaning,'definitionState',definition_state),'public' FROM architecture_relationships WHERE id='desktop-modules-adapter';

INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES('desktop-adapter-api','desktop-presentation','application-api','contract','decisions','Uses semantic operations and queries.','The Core validates identity and authority; physical topology remains open.','proposed');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-relation-desktop-adapter-api','relationship',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'meaning',meaning,'definitionState',definition_state),'public' FROM architecture_relationships WHERE id='desktop-adapter-api';

INSERT INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state) VALUES('desktop-world-modules','desktop-visual-world','desktop-modules','contract','external','Optional visual world presentation.','Visual World is independent of the lightweight tactical map.','future');

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-relation-desktop-world-modules','relationship',id,revision,NULL,'proposed','Candidate Desktop subsystem',json_object('id',id,'meaning',meaning,'definitionState',definition_state),'public' FROM architecture_relationships WHERE id='desktop-world-modules';

INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility) SELECT 'rk-desktop-model','model','architecture',next_value,NULL,'proposed','Candidate Desktop subsystem',json_object('scope','post-MVP Desktop'),'public' FROM architecture_sequences WHERE name='model_revision';

UPDATE architecture_sequences SET next_value=next_value+1 WHERE name='model_revision';

DROP TABLE rk_desktop_guard;
