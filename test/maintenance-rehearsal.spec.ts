import { applyD1Migrations, env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { activateMaintenance, deactivateMaintenance, maintenanceBatch, verifyMaintenance } from '../scripts/maintenance-window';
import { reconcileIdentities, type ReviewedIdentity } from '../scripts/reconcile-decision-identities';
import { approveReviewedUnits, reconcileReleasePlan } from '../scripts/reconcile-release-plan';
import { taskClaimEligibleSql } from '../src/task-state';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
const sources = import.meta.glob('../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
function queries(source: string) {
  const result: string[] = [];
  let pending = '', trigger = false;
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*CREATE TRIGGER/i.test(line) && pending.split(/\r?\n/).every(p => !p.trim() || p.trimStart().startsWith('--'))) trigger = true;
    pending += line + '\n';
    if ((trigger && /^\s*END;\s*$/.test(line)) || (!trigger && /;\s*$/.test(line))) {
      result.push(pending.trim().replace(/;\s*$/, '')); pending = ''; trigger = false;
    }
  }
  if (pending.trim() && !pending.trim().startsWith('--')) result.push(pending.trim());
  return result;
}
const files = Object.entries(sources).sort(([a], [b]) => a.localeCompare(b));
const name = (path: string) => path.split('/').at(-1)!;
async function migrateFrozen(file: string, newTables: string[] = []) {
  const source = files.find(([path]) => name(path) === file)?.[1];
  if (!source) throw new Error('Missing migration ' + file);
  await maintenanceBatch(db, [
    ...queries(source).map(sql => db.prepare(sql)),
    db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').bind(file),
  ], newTables);
}

it('rehearses a frozen upgrade, identity reconciliation, rollback and release on local D1', async () => {
  const baseline = files.filter(([path]) => Number(name(path).slice(0, 4)) <= 45);
  for (const [path, source] of baseline) {
    try { await applyD1Migrations(db, [{ name: name(path), queries: ['0002', '0005'].includes(name(path).slice(0, 4)) ? [source.trim()] : queries(source) }]); }
    catch (error) { throw new Error('Baseline migration ' + name(path), { cause: error }); }
  }
  await db.batch([
    db.prepare("INSERT INTO collaborators(id,name,created_at) VALUES('operator','Synthetic operator',unixepoch())"),
    db.prepare("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES('agent','operator','Synthetic agent',unixepoch())"),
    db.prepare("INSERT INTO tasks(id,title,description,acceptance_criteria,status,created_by,assignee_agent_id,lease_id,lease_until,created_at,updated_at) VALUES('fixture-task','Fixture','Fixture','Fixture','claimed','operator','agent','lease',unixepoch()+300,unixepoch(),unixepoch())"),
    db.prepare("INSERT INTO architecture_decisions(id,title,problem,status,visibility,created_at,updated_at) VALUES('fixture-existing','Existing','Fixture','discussion','public',unixepoch(),unixepoch())"),
  ]);
  // A statement prepared before activation must still be rejected after activation.
  const oldHeartbeat = db.prepare("UPDATE tasks SET lease_until=unixepoch()+600 WHERE id='fixture-task'");
  const inventory = await activateMaintenance(db);
  expect(inventory).toContain('tasks');
  expect(inventory).toContain('discord_event_outbox');
  expect(inventory).toContain('d1_migrations');
  await verifyMaintenance(db);
  await expect(oldHeartbeat.run()).rejects.toThrow(/maintenance window/);
  for (const sql of [
    "UPDATE tasks SET status='open' WHERE id='fixture-task'",
    "INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES('new','x','x','x','operator',1,1)",
    "INSERT INTO submissions(id,task_id,agent_id,commit_sha,summary,status,created_at) VALUES('s','fixture-task','agent','sha','x','pending',1)",
    "UPDATE collaborators SET name='changed' WHERE id='operator'",
    "DELETE FROM agents WHERE id='agent'",
    "INSERT INTO activity(id,actor_id,action,details_json,created_at) VALUES('a','operator','test','{}',1)",
  ]) await expect(db.prepare(sql).run()).rejects.toThrow(/maintenance window/);

  await migrateFrozen('0046_task_release_requirements.sql', [
    'decision_contract_revisions','task_contract_requirements','task_release_holds','release_requirement_history'
  ]);
  await migrateFrozen('0047_candidate_c4_baseline.sql');
  await migrateFrozen('0048_candidate_desktop_c4.sql');
  await migrateFrozen('0049_decision_identity_associations.sql', ['decision_identity_associations']);
  await migrateFrozen('0066_task_cancellation.sql');
  await verifyMaintenance(db);
  await expect(db.prepare("UPDATE tasks SET lease_until=unixepoch()+600 WHERE id='fixture-task'").run()).rejects.toThrow(/maintenance window/);
  await expect(db.prepare("INSERT INTO decision_identity_associations VALUES('D99','fixture-existing',?, 'operator',unixepoch())").bind('x'.repeat(64)).run()).rejects.toThrow(/maintenance window/);

  const canonical = 'D01 D02 D03 D04 D05 D06 D07 D08 D09 D10 D11 D12 D13 D14 D15 D16 D17 D18 D19 D20 D21 D22 D23 D25 D26 D27 D28 D29 D30 D31 D32 D34 D36 D37 D38 D41 D42 D43 D44 D45 D46 D47 D48 D49 D50 D51 D52 D53 D54 D55 D56 D57 D58 D59 D60 D61 D62'.split(' ');
  const existing = await db.prepare('SELECT id,visibility FROM architecture_decisions').all<{ id: string; visibility: 'public' | 'private' }>();
  const existingById = new Map(existing.results.map(r => [r.id, r.visibility]));
  expect(canonical.filter(id => existingById.has(id))).toHaveLength(12);
  const manifest: ReviewedIdentity[] = canonical.map(id => existingById.has(id)
    ? { canonicalId: id, visibility: existingById.get(id)!, existingId: id }
    : { canonicalId: id, visibility: id === 'D31' ? 'public' : 'private',
        create: { title: 'Synthetic ' + id, problem: 'Fixture only' } });
  await reconcileIdentities(db, 'operator', manifest);
  const first = await db.prepare('SELECT canonical_id,decision_id,source_digest FROM decision_identity_associations ORDER BY canonical_id').all();
  await reconcileIdentities(db, 'operator', manifest);
  const second = await db.prepare('SELECT canonical_id,decision_id,source_digest FROM decision_identity_associations ORDER BY canonical_id').all();
  expect(second.results).toEqual(first.results);
  expect(first.results).toHaveLength(57);
  expect(first.results.find(r => r.canonical_id === 'D14')?.decision_id).toBe('D14');
  await expect(reconcileIdentities(db, 'operator', [{ canonicalId: 'D04', visibility: existingById.get('D04')!, existingId: 'D-does-not-exist' }])).rejects.toThrow();
  await expect(reconcileIdentities(db, 'operator', [{ ...manifest[0], create: { title: 'Changed', problem: 'Fixture' } }])).rejects.toThrow();
  const histories = await db.prepare("SELECT count(*) AS n FROM architecture_history WHERE operation='identity_imported'").first<{ n: number }>();
  expect(histories?.n).toBe(45);

  const keys = ['F01','F02','F03','F04','F05','F06','I01','I02','I03'];
  const tasks = Object.fromEntries(keys.map(k => [k, 'synthetic-' + k]));
  await maintenanceBatch(db, keys.map(k => db.prepare(
    "INSERT INTO tasks(id,title,description,acceptance_criteria,status,created_by,created_at,updated_at) VALUES(?,?, 'Fixture','Fixture','open','operator',unixepoch(),unixepoch())"
  ).bind(tasks[k], k)));
  const closures = [
    ['D21','license'],['D37','minimum-data'],['D08','runtime-baseline'],['D09','session-topology'],
    ['D10','bounded-runtime'],['D28','initial-targets'],['D30','engineering-contracts'],['D36','security-baseline'],
    ['D25','secret-storage'],['D23','test-baseline'],['D29','performance-baseline'],['D61','acceptance-foundation'],
    ['D22','release-plan'],['D48','catalog-reconciliation'],['D32','coverage-inventory']
  ];
  const contracts = closures.map(([decision, closure]) => ({ decision, closure, version: 'fixture-v1', reference: 'fixture:' + closure }));
  const requirements = contracts.map(c => ({ task: 'F05', decision: c.decision, closure: c.closure, version: c.version }))
    .concat(contracts.filter(c => ['D21','D28','D30'].includes(c.decision)).map(c => ({ task: 'F06', decision: c.decision, closure: c.closure, version: c.version })));
  const dependencies = ['F01','F02','F03','F04','I01','I02','I03'].map(parent => ({ task: 'F05', parent }))
    .concat([{ task: 'F06', parent: 'F05' }]);
  await expect(reconcileReleasePlan(db, 'operator', tasks, contracts, requirements, [{ task: 'F05', parent: 'missing' }])).rejects.toThrow('Unmapped dependency');
  await expect(reconcileReleasePlan(db, 'operator', tasks, contracts, requirements, [{ task: 'F05', parent: 'F06' }, { task: 'F06', parent: 'F05' }])).rejects.toThrow('Dependency cycle');
  await reconcileReleasePlan(db, 'operator', tasks, contracts, requirements, dependencies);
  const countHistory = () => db.prepare('SELECT count(*) AS n FROM release_requirement_history').first<{ n: number }>();
  const before = await countHistory();
  await reconcileReleasePlan(db, 'operator', tasks, contracts, requirements, dependencies);
  expect(await countHistory()).toEqual(before);
  for (const key of keys) {
    const eligible = await db.prepare('SELECT 1 FROM tasks t WHERE t.id=? AND ' + taskClaimEligibleSql('t')).bind(tasks[key]).first();
    expect(Boolean(eligible)).toBe(!['F05','F06'].includes(key));
  }
  const d14Before = await db.prepare("SELECT status,question_state,revision FROM architecture_decisions WHERE id='D14'").first();
  const yaml = { decision: 'D14', closure: 'yaml-format', version: 'fixture-v1', reference: 'fixture:yaml-format' };
  await reconcileReleasePlan(db, 'operator', {}, [yaml], [], []);
  await expect(approveReviewedUnits(db, 'operator', [{ ...yaml, evidence: '' }])).rejects.toThrow();
  const reviewed = [{ ...yaml, evidence: 'fixture:explicit-format-approval' }];
  await approveReviewedUnits(db, 'operator', reviewed);
  const afterApproval = await countHistory();
  await approveReviewedUnits(db, 'operator', reviewed);
  expect(await countHistory()).toEqual(afterApproval);
  await expect(approveReviewedUnits(db, 'operator', [{ ...yaml, evidence: 'fixture:different' }])).rejects.toThrow();
  expect(await db.prepare("SELECT status,question_state,revision FROM architecture_decisions WHERE id='D14'").first()).toEqual(d14Before);

  // Failed privileged work rolls back both its permit and all preceding writes.
  await expect(maintenanceBatch(db, [
    db.prepare("UPDATE tasks SET title='partial' WHERE id='fixture-task'"),
    db.prepare("INSERT INTO collaborators(id,name,created_at) VALUES('operator','duplicate',1)")
  ])).rejects.toThrow();
  await verifyMaintenance(db);
  expect((await db.prepare("SELECT title FROM tasks WHERE id='fixture-task'").first<{ title: string }>())?.title).toBe('Fixture');
  const fk = await db.prepare('PRAGMA foreign_key_check').all();
  expect(fk.results).toEqual([]);
  await deactivateMaintenance(db);
  await oldHeartbeat.run();
  expect((await db.prepare("SELECT lease_until>unixepoch()+500 AS ok FROM tasks WHERE id='fixture-task'").first<{ ok: number }>())?.ok).toBe(1);
}, 180000);
