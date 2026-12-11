ALTER TABLE discord_architecture_interaction_receipts
  ADD COLUMN decision_id TEXT REFERENCES architecture_decisions(id) ON DELETE SET NULL;

CREATE INDEX discord_architecture_receipts_decision
  ON discord_architecture_interaction_receipts(decision_id,created_at,interaction_id);
