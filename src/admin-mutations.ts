import { taskEventOutboxStatement } from './discord-events.js';

type Database = D1Database;
type CommitGuard = { sql: string; bindings: unknown[] };

function requiredText(value: unknown, name: string, max: number): string {
	if (typeof value !== 'string' || !value.trim() || value.length > max) {
		throw new Error(`${name} must be a non-empty string (max ${max} characters)`);
	}
	return value.trim();
}

export async function patchAdminTask(
	db: Database,
	input: {
		taskId: string;
		body: Record<string, any>;
		actorId: string;
		guard: CommitGuard;
		discordDeliveryEnabled: boolean;
		updatedAt: number;
		eventId: string;
	},
) {
	const { taskId, body, actorId, guard, discordDeliveryEnabled, updatedAt, eventId } = input;
	const sets: string[] = [],
		values: unknown[] = [];
	const fields: Record<string, string> = {
		title: 'title',
		description: 'description',
		acceptanceCriteria: 'acceptance_criteria',
		module: 'module',
	};
	const allowedFields = new Set([...Object.keys(fields), 'priority', 'complexity', 'dependencies']);
	if (Object.keys(body).some((field) => !allowedFields.has(field))) throw new Error('Unsupported task field');

	for (const [field, column] of Object.entries(fields)) {
		if (body[field] !== undefined) {
			sets.push(`${column}=?`);
			values.push(requiredText(body[field], field, field === 'title' ? 200 : field === 'module' ? 100 : 4000));
		}
	}
	if (body.priority !== undefined) {
		if (!Number.isInteger(body.priority) || body.priority < 0 || body.priority > 100)
			throw new Error('priority must be an integer from 0 to 100');
		sets.push('priority=?');
		values.push(body.priority);
	}
	if (body.complexity !== undefined) {
		const complexity = body.complexity === '' ? null : body.complexity;
		if (complexity !== null && !['small', 'medium', 'large', 'extra_large'].includes(complexity))
			throw new Error('Invalid task complexity');
		sets.push('complexity=?');
		values.push(complexity);
	}

	let dependencies: string[] | undefined;
	if (body.dependencies !== undefined) {
		if (
			!Array.isArray(body.dependencies) ||
			body.dependencies.length > 100 ||
			body.dependencies.some((value: unknown) => typeof value !== 'string')
		) {
			throw new Error('dependencies must be an array of at most 100 task IDs');
		}
		dependencies = [...new Set<string>(body.dependencies.map((value: unknown) => requiredText(value, 'dependency id', 80)))];
		if (dependencies.includes(taskId)) throw new Error('Invalid dependency: a task cannot depend on itself');
		if (dependencies.length) {
			const cancelled = await db
				.prepare(`SELECT COUNT(*) AS count FROM tasks WHERE id IN (${dependencies.map(() => '?').join(',')}) AND cancelled_at IS NOT NULL`)
				.bind(...dependencies)
				.first<{ count: number }>();
			if (Number(cancelled?.count ?? 0) > 0) throw new Error('A prerequisite task is cancelled and cannot be used as a dependency');
		}
	}
	if (!sets.length && dependencies === undefined) throw new Error('Provide a task field to update');
	sets.push('updated_at=?');
	values.push(updatedAt);

	const statements: D1PreparedStatement[] = [
		db
			.prepare(
				`UPDATE tasks SET ${sets.join(',')} WHERE id=? AND status='open' AND ${guard.sql} AND NOT EXISTS (SELECT 1 FROM json_each(?) j JOIN tasks p ON p.id=j.value WHERE p.cancelled_at IS NOT NULL) RETURNING id`,
			)
			.bind(...values, taskId, ...guard.bindings, JSON.stringify(dependencies ?? [])),
	];
	if (dependencies !== undefined) {
		statements.push(
			db
				.prepare(
					`DELETE FROM task_dependencies WHERE task_id=? AND EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${guard.sql})`,
				)
				.bind(taskId, taskId, updatedAt, ...guard.bindings),
		);
		for (const dependency of dependencies)
			statements.push(
				db
					.prepare(
						`INSERT INTO task_dependencies (task_id,depends_on_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${guard.sql}) AND NOT EXISTS (SELECT 1 FROM tasks p WHERE p.id=? AND p.cancelled_at IS NOT NULL)`,
					)
					.bind(taskId, dependency, taskId, updatedAt, ...guard.bindings, dependency),
			);
	}
	const changedFields = Object.keys(fields)
		.filter((key) => body[key] !== undefined)
		.concat(
			body.priority !== undefined ? ['priority'] : [],
			body.complexity !== undefined ? ['complexity'] : [],
			dependencies !== undefined ? ['dependencies'] : [],
		);
	statements.push(
		db
			.prepare(
				`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
		SELECT ?,id,?,'task.updated',?,? FROM tasks WHERE id=? AND status='open' AND updated_at=? AND ${guard.sql}`,
			)
			.bind(eventId, actorId, JSON.stringify({ fields: changedFields }), updatedAt, taskId, updatedAt, ...guard.bindings),
	);
	if (discordDeliveryEnabled) statements.push(taskEventOutboxStatement(db, taskId, eventId));

	let result: D1Result[];
	try {
		result = await db.batch(statements);
	} catch (error) {
		const message = error instanceof Error ? error.message : '';
		if (/task dependency cycle|FOREIGN KEY constraint|UNIQUE constraint/i.test(message)) throw new Error('Invalid dependency graph');
		throw error;
	}
	return (result[0].meta.changes ?? 0) === 1;
}

export async function updateAdminContext(
	db: Database,
	input: { content: unknown; actorId: string; guard: CommitGuard; updatedAt: number; eventId: string },
) {
	const { content, actorId, guard, updatedAt, eventId } = input;
	if (typeof content !== 'string' || content.length > 20_000) throw new Error('content must be text up to 20000 characters');
	const result = await db.batch([
		db
			.prepare(
				`INSERT INTO project_context (id,content,updated_at,updated_by) SELECT 'default',?,?,? WHERE ${guard.sql}
			ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at,updated_by=excluded.updated_by
			WHERE project_context.content<>excluded.content AND ${guard.sql} RETURNING id`,
			)
			.bind(content, updatedAt, actorId, ...guard.bindings, ...guard.bindings),
		db
			.prepare(
				`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,NULL,?,'project_context.updated',?,? WHERE changes()=1`,
			)
			.bind(eventId, actorId, JSON.stringify({ language: 'en' }), updatedAt),
	]);
	return { updated: (result[0].meta.changes ?? 0) === 1, auditRecorded: (result[1].meta.changes ?? 0) === 1 };
}
