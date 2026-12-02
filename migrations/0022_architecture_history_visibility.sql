-- Preserve private decision revisions after their parent proposal is published.
ALTER TABLE architecture_history
	ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'
	CHECK (visibility IN ('public', 'private'));

-- Recover draft history visibility for existing private proposals. Use revision
-- order when a publication event exists so public edits in the same Unix second
-- remain public. Fall back to the timestamp only for legacy rows without one.
UPDATE architecture_history
SET visibility='private'
WHERE entity_type='decision'
	AND operation NOT IN ('proposed', 'published')
	AND EXISTS (
		SELECT 1
		FROM architecture_decisions d
		WHERE d.id=architecture_history.entity_id
			AND (
				d.visibility='private'
				OR (
					d.published_at IS NOT NULL
					AND (
						(
							EXISTS (
								SELECT 1 FROM architecture_history publication
								WHERE publication.entity_type='decision'
									AND publication.entity_id=d.id
									AND publication.operation='published'
							)
							AND architecture_history.revision < (
								SELECT MIN(publication.revision) FROM architecture_history publication
								WHERE publication.entity_type='decision'
									AND publication.entity_id=d.id
									AND publication.operation='published'
							)
						)
						OR (
							NOT EXISTS (
								SELECT 1 FROM architecture_history publication
								WHERE publication.entity_type='decision'
									AND publication.entity_id=d.id
									AND publication.operation='published'
							)
							AND architecture_history.created_at<=d.published_at
						)
					)
				)
			)
	);

CREATE INDEX architecture_history_visibility
	ON architecture_history(entity_type,entity_id,visibility,revision DESC);
