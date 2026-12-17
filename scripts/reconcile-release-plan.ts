import { maintenanceBatch } from './maintenance-window';

export type ContractPlan = { decision: string; closure: string; version: string; reference: string };
export type RequirementPlan = { task: string; decision: string; closure: string; version: string };
export type DependencyPlan = { task: string; parent: string };

// Operator-only. All task IDs and contract references must be reviewed inputs.
// No task creation, lease mutation, approval, integration or deletion occurs here.
export async function reconcileReleasePlan(
  db: D1Database, actor: string, tasks: Record<string, string>,
  contracts: ContractPlan[], requirements: RequirementPlan[], dependencies: DependencyPlan[],
) {
  const taskIds = new Map<string, string>(), decisionIds = new Map<string, string>();
  const valid = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && s.length <= 1000;
  if (new Set(Object.values(tasks)).size !== Object.keys(tasks).length) throw new Error('Duplicate task binding');
  for (const [key, id] of Object.entries(tasks)) {
    if (!valid(id) || !(await db.prepare('SELECT id FROM tasks WHERE id=?').bind(id).first())) throw new Error('Unknown task ' + key);
    taskIds.set(key, id);
  }
  for (const c of contracts) {
    if (!/^D\d{2}$/.test(c.decision) || !valid(c.closure) || !valid(c.version) || !valid(c.reference)) throw new Error('Invalid contract');
    const row = await db.prepare('SELECT decision_id FROM decision_identity_associations WHERE canonical_id=?').bind(c.decision).first<{ decision_id: string }>();
    if (!row) throw new Error('Unmapped decision ' + c.decision);
    decisionIds.set(c.decision, row.decision_id);
  }
  const contractKey = (d: string, c: string, v: string) => JSON.stringify([d, c, v]);
  const contractKeys = new Set(contracts.map(c => contractKey(c.decision, c.closure, c.version)));
  if (contractKeys.size !== contracts.length) throw new Error('Duplicate contract');
  for (const r of requirements) {
    if (!taskIds.has(r.task) || !contractKeys.has(contractKey(r.decision, r.closure, r.version))) throw new Error('Unmapped requirement');
  }
  // Validate the entire proposed graph before writing. Existing graph cycles are
  // additionally rejected by the database trigger.
  const edges = new Map<string, string[]>();
  for (const edge of dependencies) {
    if (!taskIds.has(edge.task) || !taskIds.has(edge.parent) || edge.task === edge.parent) throw new Error('Unmapped dependency');
    edges.set(edge.task, [...(edges.get(edge.task) ?? []), edge.parent]);
  }
  const visiting = new Set<string>(), visited = new Set<string>();
  const visit = (key: string) => {
    if (visiting.has(key)) throw new Error('Dependency cycle');
    if (visited.has(key)) return;
    visiting.add(key); for (const parent of edges.get(key) ?? []) visit(parent);
    visiting.delete(key); visited.add(key);
  };
  for (const key of taskIds.keys()) visit(key);
  const open = async (id: string) => Boolean(await db.prepare(
    'SELECT 1 FROM tasks t WHERE id=? AND status=\'open\' AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id)'
  ).bind(id).first());
  const history = (kind: string, key: string, current: unknown) => db.prepare(
    "INSERT INTO release_requirement_history(id,entity_kind,entity_key,actor_id,previous_json,current_json,reason) SELECT ?,?,?,?,'null',?,? WHERE changes()=1"
  ).bind(crypto.randomUUID(), kind, key, actor, JSON.stringify(current), 'Reviewed baseline reconciliation');
  for (const c of contracts) {
    const id = decisionIds.get(c.decision)!;
    const old = await db.prepare('SELECT contract_ref FROM decision_contract_revisions WHERE decision_id=? AND closure_key=? AND contract_version=?')
      .bind(id, c.closure, c.version).first<{ contract_ref: string }>();
    if (old) {
      if (old.contract_ref !== c.reference) throw new Error('Conflicting contract reference');
      continue;
    }
    await maintenanceBatch(db, [
      db.prepare("INSERT INTO decision_contract_revisions(decision_id,closure_key,contract_version,state,contract_ref) VALUES(?,?,?,'pending',?)").bind(id, c.closure, c.version, c.reference),
      history('contract', contractKey(id, c.closure, c.version), { state: 'pending', reference: c.reference }),
    ]);
  }
  for (const r of requirements) {
    const task = taskIds.get(r.task)!, decision = decisionIds.get(r.decision)!;
    const old = await db.prepare('SELECT requirement_id FROM task_contract_requirements WHERE task_id=? AND decision_id=? AND closure_key=? AND contract_version=?')
      .bind(task, decision, r.closure, r.version).first();
    if (old) continue;
    if (!(await open(task))) throw new Error('Task is not open for new requirements');
    const id = crypto.randomUUID();
    await maintenanceBatch(db, [
      db.prepare('INSERT INTO task_contract_requirements(requirement_id,task_id,decision_id,closure_key,contract_version) VALUES(?,?,?,?,?)').bind(id, task, decision, r.closure, r.version),
      history('requirement', id, { task, decision, closure: r.closure, version: r.version }),
    ]);
  }
  for (const edge of dependencies) {
    const task = taskIds.get(edge.task)!, parent = taskIds.get(edge.parent)!;
    if (await db.prepare('SELECT 1 FROM task_dependencies WHERE task_id=? AND depends_on_id=?').bind(task, parent).first()) continue;
    if (!(await open(task))) throw new Error('Task is not open for new dependencies');
    await maintenanceBatch(db, [
      db.prepare('INSERT INTO task_dependencies(task_id,depends_on_id) VALUES(?,?)').bind(task, parent),
      db.prepare("INSERT INTO activity(id,task_id,actor_id,action,details_json,created_at) VALUES(?,?,?,'task.updated',?,unixepoch())")
        .bind(crypto.randomUUID(), task, actor, JSON.stringify({ dependencyAdded: parent, reason: 'Reviewed baseline reconciliation' })),
    ]);
  }
}

// Only explicitly reviewed baseline units may be approved. This never closes a
// decision or approves adjacent units. Existing differing reviews require review.
export async function approveReviewedUnits(db: D1Database, actor: string, units: (ContractPlan & { evidence: string })[]) {
  for (const unit of units) {
    if (!unit.evidence.trim() || unit.evidence.length > 1000) throw new Error('Explicit review evidence required');
    const row = await db.prepare(`SELECT c.decision_id,c.state,c.revision,c.evidence_ref,c.contract_ref
      FROM decision_contract_revisions c JOIN decision_identity_associations a ON a.decision_id=c.decision_id
      WHERE a.canonical_id=? AND c.closure_key=? AND c.contract_version=?`)
      .bind(unit.decision, unit.closure, unit.version).first<{
        decision_id: string; state: string; revision: number; evidence_ref: string | null; contract_ref: string
      }>();
    if (!row || row.contract_ref !== unit.reference) throw new Error('Missing or conflicting contract');
    if (row.state === 'approved' && row.evidence_ref === unit.evidence) continue;
    if (row.state !== 'pending') throw new Error('Existing review requires independent reconciliation');
    await maintenanceBatch(db, [
      db.prepare(`UPDATE decision_contract_revisions SET state='approved',evidence_ref=?,reviewed_by=?,reviewed_at=unixepoch(),revision=revision+1
        WHERE decision_id=? AND closure_key=? AND contract_version=? AND revision=? AND state='pending'`)
        .bind(unit.evidence, actor, row.decision_id, unit.closure, unit.version, row.revision),
      db.prepare(`INSERT INTO release_requirement_history(id,entity_kind,entity_key,actor_id,previous_json,current_json,reason)
        SELECT ?,'contract',?,?,?, ?,? WHERE changes()=1`)
        .bind(crypto.randomUUID(), JSON.stringify([row.decision_id, unit.closure, unit.version]), actor,
          JSON.stringify({ state: 'pending', revision: row.revision }),
          JSON.stringify({ state: 'approved', evidence: unit.evidence, revision: row.revision + 1 }),
          'Explicitly reviewed baseline unit'),
    ]);
  }
}
