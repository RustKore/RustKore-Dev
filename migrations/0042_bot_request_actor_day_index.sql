-- Supports bounded atomic per-actor daily interaction admission in the existing receipt ledger.
CREATE INDEX bot_request_ledger_actor_day_request
	ON bot_request_ledger(day_utc,actor_key)
	WHERE record_kind='request';
