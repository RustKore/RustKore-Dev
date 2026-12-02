ALTER TABLE architecture_elements
	ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX idx_architecture_elements_parent_display
	ON architecture_elements(parent_id, display_order, id)
	WHERE archived_at IS NULL;

UPDATE architecture_elements AS element
SET display_order = (
	SELECT COUNT(*) * 100
	FROM architecture_elements AS sibling
	WHERE sibling.parent_id IS element.parent_id
		AND sibling.archived_at IS NULL
		AND sibling.rowid < element.rowid
);
