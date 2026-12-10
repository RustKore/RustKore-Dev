ALTER TABLE architecture_comments ADD COLUMN kind TEXT NOT NULL DEFAULT 'note' CHECK(kind IN ('note','question','objection','suggestion'));
ALTER TABLE architecture_comments ADD COLUMN resolved_at INTEGER;
