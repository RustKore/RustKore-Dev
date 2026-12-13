-- Minimal privacy-preserving receipt and global inference budget ledger.
-- Contains HMAC keys and operational metadata only. No conversation content or raw Discord IDs are stored.
CREATE TABLE bot_request_ledger (
	request_key TEXT NOT NULL CHECK(length(request_key)=64 AND request_key NOT GLOB '*[^0-9a-f]*'),
	attempt_no INTEGER NOT NULL CHECK(attempt_no BETWEEN 0 AND 2),
	day_utc TEXT NOT NULL CHECK(length(day_utc)=10),
	actor_key TEXT NOT NULL CHECK(length(actor_key)=64 AND actor_key NOT GLOB '*[^0-9a-f]*'),
	record_kind TEXT NOT NULL CHECK(record_kind IN ('request','inference')),
	status TEXT NOT NULL CHECK(status IN ('processing','completed','rejected','failed','reserved','uncertain','settled','settled_over_budget','released','provider_limited')),
	estimated_neurons INTEGER NOT NULL DEFAULT 0 CHECK(estimated_neurons>=0),
	actual_neurons INTEGER CHECK(actual_neurons IS NULL OR actual_neurons>=0),
	error_code TEXT CHECK(error_code IS NULL OR error_code IN ('account_limited','invalid_input','request_timeout','provider_rejected','provider_uncertain','usage_unavailable')),
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	PRIMARY KEY(request_key,attempt_no),
	CHECK((attempt_no=0 AND record_kind='request' AND estimated_neurons=0) OR (attempt_no>0 AND record_kind='inference' AND estimated_neurons>0)),
	CHECK((record_kind='request' AND status IN ('processing','completed','rejected','failed')) OR (record_kind='inference' AND status NOT IN ('processing','completed','rejected','failed')))
);

-- Prevent two isolates from holding simultaneous inference reservations for one user/day.
CREATE UNIQUE INDEX bot_request_ledger_active_actor
	ON bot_request_ledger(day_utc,actor_key)
	WHERE record_kind='inference' AND status IN ('reserved','uncertain');

CREATE INDEX bot_request_ledger_day_status
	ON bot_request_ledger(day_utc,record_kind,status);

CREATE INDEX bot_request_ledger_expiry
	ON bot_request_ledger(expires_at);
