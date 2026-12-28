/** Administrative cancellation of an open task: keeps the row and history, and refuses any task with live or shared work. */
export class TaskCancellationError extends Error {
	constructor(readonly status: number, message: string) {
		super(message);
	}
}

export async function cancelTask(
	db: D1Database,
	input: { taskId: string; reason: unknown; actorId: string; guard: { sql: string; bindings: unknown[] }; ts: number; eventId: string },
) {
	const reason = typeof input.reason === "string" ? input.reason.trim() : "";
	if (!reason) throw new TaskCancellationError(400, "A justification is required to cancel a task");
	if (reason.length > 500) throw new TaskCancellationError(400, "The justification must be 500 characters or fewer");
	const task = await db.prepare("SELECT id,status,cancelled_at AS cancelledAt FROM tasks WHERE id=?").bind(input.taskId).first<any>();
	if (!task) throw new TaskCancellationError(404, "Task not found");
	if (task.cancelledAt) throw new TaskCancellationError(409, "Task is already cancelled");
	if (task.status !== "open") throw new TaskCancellationError(409, "Only open tasks can be cancelled. Wait for the reservation or review to finish first");
	const dependents = await db.prepare("SELECT COUNT(*) AS count FROM task_dependencies WHERE depends_on_id=?").bind(input.taskId).first<any>();
	if (Number(dependents?.count ?? 0) > 0) throw new TaskCancellationError(409, "Other tasks depend on this one. Remove those dependencies before cancelling");
	// The conditional writes repeat every rule, so a claim, submission or dependency that lands after the checks above still blocks the cancel.
	const results = await db.batch([
		db.prepare(`UPDATE tasks SET cancelled_at=?,cancelled_by=?,cancel_reason=?,updated_at=? WHERE id=? AND status='open' AND cancelled_at IS NULL
			AND NOT EXISTS (SELECT 1 FROM integrations i WHERE i.task_id=tasks.id)
			AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.task_id=tasks.id AND s.status='pending')
			AND NOT EXISTS (SELECT 1 FROM task_dependencies d WHERE d.depends_on_id=tasks.id)
			AND ${input.guard.sql}`)
			.bind(input.ts, input.actorId, reason, input.ts, input.taskId, ...input.guard.bindings),
		db.prepare(`INSERT INTO activity (id,task_id,actor_id,action,details_json,created_at)
			SELECT ?,id,?,'task.cancelled',?,? FROM tasks WHERE id=? AND cancelled_at=? AND cancelled_by=?`)
			.bind(input.eventId, input.actorId, JSON.stringify({ reason }), input.ts, input.taskId, input.ts, input.actorId),
	]);
	if ((results[0].meta.changes ?? 0) !== 1) throw new TaskCancellationError(409, "The task changed or your authorization changed before cancellation was committed. Reload and try again");
	return { taskId: input.taskId, status: "cancelled", cancelledAt: input.ts };
}
