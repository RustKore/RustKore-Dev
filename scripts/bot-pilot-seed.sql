-- Synthetic operational fixture for the disposable local BOT pilot database only.
INSERT OR IGNORE INTO collaborators (id, name, created_at)
VALUES ('bot-m52-fixture-collaborator', 'BOT-M5.2 synthetic fixture', unixepoch());

INSERT OR IGNORE INTO agents (id, collaborator_id, name, created_at)
VALUES ('bot-m52-fixture-agent', 'bot-m52-fixture-collaborator', 'synthetic-reservation', unixepoch());

INSERT OR IGNORE INTO tasks (
	id, title, description, acceptance_criteria, priority, status, created_by,
	assignee_agent_id, lease_id, lease_until, module, created_at, updated_at
)
VALUES (
	'bot-m52-fixture-reservation', 'BOT pilot synthetic reservation', 'Disposable local query fixture.',
	'Public aggregate query returns one valid reservation.', 50, 'claimed', 'bot-m52-fixture-collaborator',
	'bot-m52-fixture-agent', 'bot-m52-fixture-lease', unixepoch() + 3600, 'BOT pilot fixture', unixepoch(), unixepoch()
);
