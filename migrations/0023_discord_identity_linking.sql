CREATE TABLE external_identities (
	collaborator_id TEXT NOT NULL REFERENCES collaborators(id) ON DELETE CASCADE,
	provider TEXT NOT NULL CHECK(provider='discord'),
	external_user_id TEXT NOT NULL CHECK(length(external_user_id) BETWEEN 17 AND 20 AND external_user_id NOT GLOB '*[^0-9]*'),
	username TEXT NOT NULL,
	display_name TEXT,
	avatar_hash TEXT,
	linked_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY(collaborator_id, provider),
	UNIQUE(provider, external_user_id)
);

CREATE TABLE discord_link_flows (
	state_hash TEXT PRIMARY KEY,
	stage TEXT NOT NULL CHECK(stage IN ('authorize','confirm','consuming')),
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
	CHECK((stage='authorize' AND code_verifier IS NOT NULL AND external_user_id IS NULL) OR (stage IN ('confirm','consuming') AND code_verifier IS NULL AND external_user_id IS NOT NULL))
);
CREATE INDEX discord_link_flows_expiry ON discord_link_flows(expires_at);

CREATE TABLE account_identity_audit (
	id TEXT PRIMARY KEY,
	collaborator_id TEXT NOT NULL REFERENCES collaborators(id),
	provider TEXT NOT NULL CHECK(provider='discord'),
	action TEXT NOT NULL CHECK(action IN ('linked','unlinked')),
	created_at INTEGER NOT NULL
);
CREATE INDEX account_identity_audit_collaborator ON account_identity_audit(collaborator_id, created_at DESC);
