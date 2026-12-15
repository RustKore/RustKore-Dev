// Isolated Wrangler D1 export/import. No remote configuration or credentials are used.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = mkdtempSync(join(tmpdir(), 'rk-d1-rehearsal-'));
const wrangler = resolve('node_modules/.bin/wrangler');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };
function run(database, args, json = false) {
  const result = spawnSync(wrangler, ['d1', ...args, '--local', '--config', join(root, database, 'wrangler.json')], {
    encoding: 'utf8', env, cwd: root, maxBuffer: 16 * 1024 * 1024
  });
  if (result.status !== 0) throw new Error('Local Wrangler failed: ' + args.slice(0, 3).join(' ') + '\n' + result.stderr.slice(-1200));
  return json ? JSON.parse(result.stdout) : result.stdout;
}
try {
  for (const database of ['source', 'restored']) {
    const dir = join(root, database);
    mkdirSync(dir);
    writeFileSync(join(dir, 'wrangler.json'), JSON.stringify({
      name: 'rk-local-rehearsal', compatibility_date: '2026-12-01',
      d1_databases: [{ binding: 'rustkore_db', database_name: 'rk-rehearsal',
        database_id: '00000000-0000-4000-8000-000000000001', migrations_dir: resolve('migrations') }]
    }));
  }
  run('source', ['migrations', 'apply', 'rk-rehearsal', '--force']);
  run('source', ['execute', 'rk-rehearsal', '--command',
    "INSERT INTO collaborators(id,name,created_at) VALUES('fixture-backup','Synthetic backup',1)"]);
  run('source', ['export', 'rk-rehearsal', '--output', join(root, 'backup.sql'), '-y']);
  run('restored', ['execute', 'rk-rehearsal', '--file', join(root, 'backup.sql'), '--yes']);
  const sql = "SELECT count(*) AS n FROM collaborators WHERE id='fixture-backup'; SELECT count(*) AS n FROM d1_migrations; SELECT count(*) AS n FROM sqlite_master WHERE type='trigger'; PRAGMA foreign_key_check;";
  const source = run('source', ['execute', 'rk-rehearsal', '--command', sql, '--json'], true);
  const restored = run('restored', ['execute', 'rk-rehearsal', '--command', sql, '--json'], true);
  const values = results => results.map(r => r.results);
  assert.deepEqual(values(restored), values(source));
  assert.equal(restored[0].results[0].n, 1);
  assert.equal(restored[3].results.length, 0);
  console.log('PASS local D1 export/import: synthetic row, migration count, trigger count and foreign keys match.');
} finally {
  rmSync(root, { recursive: true, force: true });
}
