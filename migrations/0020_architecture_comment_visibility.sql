-- Keep private draft review notes private when a proposal is later published.
ALTER TABLE architecture_comments
	ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'
	CHECK (visibility IN ('public', 'private'));

-- Comments written before a private proposal was published remain private.
UPDATE architecture_comments
SET visibility='private'
WHERE EXISTS (
	SELECT 1
	FROM architecture_decisions d
	WHERE d.id=architecture_comments.decision_id
		AND (
			d.visibility='private'
			OR (d.published_at IS NOT NULL AND architecture_comments.created_at<=d.published_at)
		)
);
