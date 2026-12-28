import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import migration from '../migrations/0046_task_release_requirements.sql?raw';
import { mutateReleaseRequirement } from '../src/admin-release.js';
import { readTaskReleaseReasons } from '../src/task-release.js';
import { taskClaimEligibleSql, taskDashboardStateSql } from '../src/task-state.js';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
const guard = { sql: '1=1', bindings: [] };
const mutate = (body: Record<string, unknown>, admin = true) =>
  mutateReleaseRequirement(db, { reason: 'Synthetic test review', ...body }, 'reviewer', guard, admin);
const contract = { decisionId: 'D01', closureKey: 'scope', contractVersion: 'v1' };
async function eligible(id: string) {
  return Boolean(await db.prepare('SELECT 1 FROM tasks t WHERE t.id=? AND ' + taskClaimEligibleSql('t')).bind(id).first());
}

beforeAll(async () => {
  await db.batch([
    db.prepare('CREATE TABLE collaborators(id TEXT PRIMARY KEY)'),
    db.prepare('CREATE TABLE architecture_decisions(id TEXT PRIMARY KEY,visibility TEXT NOT NULL,question_state TEXT)'),
    db.prepare('CREATE TABLE tasks(id TEXT PRIMARY KEY,status TEXT NOT NULL,lease_until INTEGER)'),
    db.prepare('CREATE TABLE task_dependencies(task_id TEXT,depends_on_id TEXT)'),
    db.prepare('CREATE TABLE integrations(task_id TEXT)'),
    db.prepare("INSERT INTO collaborators VALUES('reviewer')"),
    db.prepare("INSERT INTO architecture_decisions VALUES('D01','public','closed'),('private-id','private','open')"),
    db.prepare("INSERT INTO tasks VALUES('work','open',NULL),('research','open',NULL),('hidden','open',NULL),('dependent','open',NULL)"),
    db.prepare("INSERT INTO task_dependencies VALUES('dependent','work')"),
  ]);
  const queries = migration.split(';').map(s => s.trim()).filter(Boolean);
  await applyD1Migrations(db, [{ name: '0046_task_release_requirements.sql', queries }]);
  await applyD1Migrations(db, [{ name: '0066_task_cancellation.sql', queries: ['ALTER TABLE tasks ADD COLUMN cancelled_at INTEGER', 'ALTER TABLE tasks ADD COLUMN cancelled_by TEXT', 'ALTER TABLE tasks ADD COLUMN cancel_reason TEXT'] }]);
});

describe('scoped release requirements on local D1', () => {
  it('does not block independent research or infer approval from a closed question', async () => {
    expect(await eligible('work')).toBe(true);
    expect(await mutate({ action: 'add_requirement', taskId: 'work', ...contract })).toMatchObject({ changed: true });
    expect(await eligible('work')).toBe(false);
    expect(await eligible('research')).toBe(true);
    expect(await eligible('dependent')).toBe(false);
    expect(await readTaskReleaseReasons(db, 'work')).toMatchObject([{ type: 'architecture_decision', decisionId: 'D01', closureKey: 'scope' }]);
  });
  it('requires a reviewed exact version and preserves revision history on revocation', async () => {
    await expect(mutate({ action: 'create_contract', ...contract, contractRef: 'docs/contract' }, false)).rejects.toThrow();
    await mutate({ action: 'create_contract', ...contract, contractRef: 'docs/contract' });
    expect(await eligible('work')).toBe(false);
    await mutate({ action: 'review_contract', ...contract, state: 'approved', expectedRevision: 1, evidenceRef: 'review:1' });
    expect(await eligible('work')).toBe(true);
    expect(await mutate({ action: 'review_contract', ...contract, state: 'revoked', expectedRevision: 1 })).toMatchObject({ changed: false });
    await mutate({ action: 'review_contract', ...contract, state: 'revoked', expectedRevision: 2 });
    expect(await eligible('work')).toBe(false);
    const history = await db.prepare("SELECT COUNT(*) AS n FROM release_requirement_history WHERE entity_kind='contract'").first<{n:number}>();
    expect(history?.n).toBe(3);
  });
  it('keeps informational and private holds separate from public details', async () => {
    const base = { action: 'create_hold', taskId: 'research', kind: 'environment', title: 'Private fixture', actionToResolve: 'Check fixture', ownerRole: 'maintainer' };
    await mutate({ ...base, severity: 'informational' });
    expect(await eligible('research')).toBe(true);
    const hold = await mutate({ ...base, severity: 'hard' });
    expect(await eligible('research')).toBe(false);
    expect(JSON.stringify(await readTaskReleaseReasons(db, 'research'))).not.toContain('Private fixture');
    await mutate({ action: 'resolve_hold', holdId: hold.key, expectedRevision: 1, evidenceRef: 'fixture:verified' });
    expect(await eligible('research')).toBe(true);
  });
  it('manages holds across active states and rejects changes after integration', async () => {
    const base = { action: 'create_hold', kind: 'operational', severity: 'hard', title: 'Fixture', actionToResolve: 'Review', ownerRole: 'maintainer' };
    for (const status of ['claimed', 'submitted', 'accepted']) {
      await db.prepare("INSERT INTO tasks(id,status,lease_until) VALUES(?,?,unixepoch()+300)").bind('state-' + status, status).run();
      const hold = await mutate({ ...base, taskId: 'state-' + status });
      expect(hold.changed).toBe(true);
      await db.prepare('INSERT INTO integrations VALUES(?)').bind('state-' + status).run();
      expect(await mutate({ ...base, taskId: 'state-' + status })).toMatchObject({ changed: false });
      expect(await mutate({ action: 'resolve_hold', holdId: hold.key, expectedRevision: 1, evidenceRef: 'fixture:review' })).toMatchObject({ changed: false });
    }
  });
  it('redacts private decisions and prevents claiming blocked work atomically', async () => {
    await mutate({ action: 'add_requirement', taskId: 'hidden', decisionId: 'private-id', closureKey: 'secret', contractVersion: 'v1' });
    const reasons = JSON.stringify(await readTaskReleaseReasons(db, 'hidden'));
    expect(reasons).not.toMatch(/private-id|secret/);
    const result = await db.prepare("UPDATE tasks SET status='claimed' WHERE id='work' AND " + taskClaimEligibleSql('tasks') + ' RETURNING id').all();
    expect(result.results).toHaveLength(0);
    const state = await db.prepare('SELECT ' + taskDashboardStateSql('t') + " AS state FROM tasks t WHERE id='work'").first<{state:string}>();
    expect(state?.state).toBe('blocked');
  });
});
