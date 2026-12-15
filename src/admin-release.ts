type Guard = { sql: string; bindings: unknown[] };

function field(value: unknown, name: string, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Error('Invalid ' + name);
  return value.trim();
}
function choice<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  if (!allowed.includes(value as T)) throw new Error('Invalid ' + name);
  return value as T;
}
function revision(value: unknown) {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error('A positive expectedRevision is required');
  return Number(value);
}

/** Called only after the existing web capability and CSRF checks. Mutations and history share a D1 batch. */
export async function mutateReleaseRequirement(
  db: D1Database, body: Record<string, unknown>, actor: string, guard: Guard, contractAdmin: boolean,
) {
  const action = choice(body.action, ['create_contract','review_contract','add_requirement','remove_requirement','create_hold','resolve_hold'] as const, 'action');
  if ((action === 'create_contract' || action === 'review_contract') && !contractAdmin) throw new Error('Contract administration requires admin capability');
  const reason = field(body.reason, 'reason', 1000);
  let mutation: D1PreparedStatement;
  let key: string;
  let kind: 'contract' | 'requirement' | 'hold';
  let previous: unknown = null;
  let current: unknown;
  const id = crypto.randomUUID();
  if (action === 'create_contract' || action === 'review_contract') {
    kind = 'contract';
    const decision = field(body.decisionId, 'decisionId', 80);
    const closure = field(body.closureKey, 'closureKey', 100);
    const version = field(body.contractVersion, 'contractVersion', 100);
    key = JSON.stringify([decision, closure, version]);
    if (action === 'create_contract') {
      const ref = field(body.contractRef, 'contractRef', 1000);
      current = { decision, closure, version, ref, state: 'pending' };
      mutation = db.prepare('INSERT INTO decision_contract_revisions(decision_id,closure_key,contract_version,state,contract_ref) SELECT id,?,?,\'pending\',? FROM architecture_decisions WHERE id=? AND ' + guard.sql + ' RETURNING revision')
        .bind(closure, version, ref, decision, ...guard.bindings);
    } else {
      const expected = revision(body.expectedRevision);
      const state = choice(body.state, ['pending','approved','revoked'] as const, 'state');
      const evidence = state === 'approved' ? field(body.evidenceRef, 'evidenceRef', 1000) : null;
      previous = await db.prepare('SELECT * FROM decision_contract_revisions WHERE decision_id=? AND closure_key=? AND contract_version=?').bind(decision, closure, version).first();
      current = { state, evidence, reviewedBy: actor, revision: expected + 1 };
      mutation = db.prepare('UPDATE decision_contract_revisions SET state=?,evidence_ref=?,reviewed_by=?,reviewed_at=unixepoch(),revision=revision+1 WHERE decision_id=? AND closure_key=? AND contract_version=? AND revision=? AND ' + guard.sql + ' RETURNING revision')
        .bind(state, evidence, actor, decision, closure, version, expected, ...guard.bindings);
    }
  } else if (action === 'add_requirement') {
    kind = 'requirement'; key = id;
    const task = field(body.taskId, 'taskId', 80), decision = field(body.decisionId, 'decisionId', 80);
    const closure = field(body.closureKey, 'closureKey', 100), version = field(body.contractVersion, 'contractVersion', 100);
    current = { task, decision, closure, version };
    mutation = db.prepare('INSERT INTO task_contract_requirements(requirement_id,task_id,decision_id,closure_key,contract_version) SELECT ?,t.id,d.id,?,? FROM tasks t JOIN architecture_decisions d ON d.id=? WHERE t.id=? AND t.status=\'open\' AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) AND ' + guard.sql + ' RETURNING requirement_id')
      .bind(id, closure, version, decision, task, ...guard.bindings);
  } else if (action === 'remove_requirement') {
    kind = 'requirement'; key = field(body.requirementId, 'requirementId', 80);
    previous = await db.prepare('SELECT * FROM task_contract_requirements WHERE requirement_id=?').bind(key).first();
    current = { removed: true };
    mutation = db.prepare('DELETE FROM task_contract_requirements WHERE requirement_id=? AND EXISTS(SELECT 1 FROM tasks t WHERE t.id=task_contract_requirements.task_id AND t.status=\'open\') AND ' + guard.sql + ' RETURNING requirement_id')
      .bind(key, ...guard.bindings);
  } else if (action === 'create_hold') {
    kind = 'hold'; key = id;
    const task = field(body.taskId, 'taskId', 80);
    const type = choice(body.kind, ['license_data','environment','verification','operational'] as const, 'kind');
    const severity = choice(body.severity, ['hard','informational'] as const, 'severity');
    const visibility = choice(body.visibility ?? 'private', ['private','public'] as const, 'visibility');
    const title = field(body.title, 'title', 200), resolution = field(body.actionToResolve, 'actionToResolve', 1000), owner = field(body.ownerRole, 'ownerRole', 100);
    current = { task, type, severity, visibility, title, resolution, owner, state: 'active' };
    mutation = db.prepare('INSERT INTO task_release_holds(id,task_id,kind,severity,visibility,title,resolution_action,owner_role,state,updated_by) SELECT ?,t.id,?,?,?,?,?,?,\'active\',? FROM tasks t WHERE t.id=? AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) AND ' + guard.sql + ' RETURNING id')
      .bind(id, type, severity, visibility, title, resolution, owner, actor, task, ...guard.bindings);
  } else {
    kind = 'hold'; key = field(body.holdId, 'holdId', 80);
    const expected = revision(body.expectedRevision), evidence = field(body.evidenceRef, 'evidenceRef', 1000);
    previous = await db.prepare('SELECT * FROM task_release_holds WHERE id=?').bind(key).first();
    current = { state: 'resolved', evidence, revision: expected + 1 };
    mutation = db.prepare('UPDATE task_release_holds SET state=\'resolved\',evidence_ref=?,updated_by=?,updated_at=unixepoch(),revision=revision+1 WHERE id=? AND revision=? AND state=\'active\' AND NOT EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=task_release_holds.task_id) AND ' + guard.sql + ' RETURNING id')
      .bind(evidence, actor, key, expected, ...guard.bindings);
  }
  const result = await db.batch([
    mutation,
    db.prepare('INSERT INTO release_requirement_history(id,entity_kind,entity_key,actor_id,previous_json,current_json,reason) SELECT ?,?,?,?,?,?,? WHERE changes()=1')
      .bind(crypto.randomUUID(), kind, key, actor, JSON.stringify(previous), JSON.stringify(current), reason),
  ]);
  if (!result[0].results.length) return { changed: false, key };
  return { changed: true, key };
}
