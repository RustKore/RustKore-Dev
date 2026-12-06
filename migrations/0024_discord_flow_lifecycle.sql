-- OAuth flows are short-lived, transient state. Recreating this table invalidates
-- pending flows created before deployment and gives each flow an unguessable ID.
DROP TABLE discord_link_flows;

CREATE TABLE discord_link_flows (
	state_hash TEXT PRIMARY KEY,
	flow_id TEXT NOT NULL UNIQUE CHECK(length(flow_id) BETWEEN 32 AND 64 AND flow_id NOT GLOB '*[^A-Za-z0-9_-]*'),
	stage TEXT NOT NULL CHECK(stage IN ('authorize','exchanging','confirm','consuming','cancelled')),
	collaborator_id TEXT NOT NULL REFERENCES collaborators(id) ON DELETE CASCADE,
	session_hash TEXT NOT NULL,
	origin TEXT NOT NULL,
	code_verifier TEXT,
	external_user_id TEXT CHECK(external_user_id IS NULL OR (length(external_user_id) BETWEEN 17 AND 20 AND external_user_id NOT GLOB '*[^0-9]*')),
	username TEXT,
	display_name TEXT,
	avatar_hash TEXT,
	expires_at INTEGER NOT NULL,
	created_at INTEGER NOT NULL,
	CHECK((stage IN ('authorize','exchanging') AND code_verifier IS NOT NULL AND external_user_id IS NULL)
		OR (stage IN ('confirm','consuming') AND code_verifier IS NULL AND external_user_id IS NOT NULL)
		OR (stage='cancelled' AND code_verifier IS NULL AND external_user_id IS NULL))
);
CREATE INDEX discord_link_flows_expiry ON discord_link_flows(expires_at);
CREATE INDEX discord_link_flows_collaborator ON discord_link_flows(collaborator_id, stage, expires_at);
CREATE UNIQUE INDEX discord_link_flows_one_active_per_collaborator ON discord_link_flows(collaborator_id)
	WHERE stage IN ('authorize','exchanging','confirm','consuming');
