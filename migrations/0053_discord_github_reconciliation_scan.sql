CREATE TABLE discord_github_reconciliation_scans (
  source_key TEXT PRIMARY KEY REFERENCES discord_github_poll_sources(source_key) ON DELETE CASCADE,
  page INTEGER NOT NULL DEFAULT 1 CHECK (page > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete')),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX discord_github_reconciliation_due
  ON discord_github_reconciliation_scans(status, source_key);
