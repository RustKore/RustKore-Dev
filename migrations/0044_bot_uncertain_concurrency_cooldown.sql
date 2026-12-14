-- An uncertain receipt continues reserving its estimated budget, but stops
-- acting as a permanent concurrency lock. Proven active reservations remain
-- exclusive per actor, including across UTC day boundaries.
DROP INDEX bot_request_ledger_active_actor;

CREATE UNIQUE INDEX bot_request_ledger_active_actor
	ON bot_request_ledger(actor_key)
	WHERE record_kind='inference' AND status='reserved';

-- Keep cross-day cooldown admission bounded as the retained ledger grows.
CREATE INDEX IF NOT EXISTS bot_request_ledger_uncertain_actor_updated
	ON bot_request_ledger(actor_key,updated_at)
	WHERE record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable';
