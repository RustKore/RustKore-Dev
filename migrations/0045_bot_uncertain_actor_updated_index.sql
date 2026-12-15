-- Keep cross-day cooldown admission bounded as the retained ledger grows.
CREATE INDEX IF NOT EXISTS bot_request_ledger_uncertain_actor_updated
	ON bot_request_ledger(actor_key,updated_at)
	WHERE record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable';
