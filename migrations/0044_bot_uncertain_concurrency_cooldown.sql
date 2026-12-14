-- An uncertain receipt continues reserving its estimated budget, but stops
-- acting as a permanent concurrency lock. Proven active reservations remain
-- exclusive per actor, including across UTC day boundaries.
DROP INDEX bot_request_ledger_active_actor;

CREATE UNIQUE INDEX bot_request_ledger_active_actor
	ON bot_request_ledger(actor_key)
	WHERE record_kind='inference' AND status='reserved';
