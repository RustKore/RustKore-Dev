-- A completed provider run with unreadable usage remains budget-reserved, but
-- no longer represents an active inference for per-user concurrency.
DROP INDEX bot_request_ledger_active_actor;

CREATE UNIQUE INDEX bot_request_ledger_active_actor
	ON bot_request_ledger(day_utc,actor_key)
	WHERE record_kind='inference'
		AND (status='reserved' OR (status='uncertain' AND error_code IS NOT 'usage_unavailable'));
