// Local D1 load measurements. This does not test runtime activity.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { performance } from 'node:perf_hooks';
import { McpClient } from '../../integrations/agent-supervisor/mcp.mjs';
const exec = promisify(execFile);
const root = resolve(import.meta.dirname, '../..');
const temp = await mkdtemp(join(tmpdir(), 'rustkore-c04-load-'));
const config = join(temp, 'wrangler.json');
const persist = join(temp, 'state');
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const freePort = () =>
	new Promise((r) => {
		const server = createServer();
		server.listen(0, '127.0.0.1', () => {
			const port = server.address().port;
			server.close(() => r(port));
		});
	});
const port = await freePort(),
	inspector = await freePort();
const url = 'http://127.0.0.1:' + port;
await writeFile(
	config,
	JSON.stringify({
		name: 'rustkore-load-' + randomBytes(4).toString('hex'),
		main: join(root, 'test/agent-supervisor/load-worker.mjs'),
		compatibility_date: '2026-11-23',
		vars: { HEARTBEAT_INTERVAL_SECONDS: '30', LEASE_DURATION_SECONDS: '180' },
		d1_databases: [
			{
				binding: 'rustkore_db',
				database_name: 'rustkore-db',
				database_id: '11111111-1111-4111-8111-111111111111',
				migrations_dir: join(root, 'migrations'),
			},
		],
	}),
);
const options = ['--config', config, '--local', '--persist-to', persist];
const run = (...args) =>
	exec(process.execPath, [wrangler, ...args], {
		cwd: temp,
		maxBuffer: 20_000_000,
		env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
	});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
try {
	await run('d1', 'migrations', 'apply', 'rustkore-db', ...options);
	const tokens = [],
		sql = [];
	for (let i = 0; i < 161; i++) {
		const token = randomBytes(32).toString('hex');
		tokens.push(token);
		const hash = createHash('sha256').update(token).digest('hex');
		sql.push(`INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES('c${i}','Fixture',unixepoch(),${20000 + i},'fixture${i}');
INSERT INTO agents(id,collaborator_id,name,created_at) VALUES('a${i}','c${i}','Fixture',unixepoch());
INSERT INTO tokens(id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES('t${i}','${hash}','collaborator','collaborate','c${i}','a${i}',unixepoch());
INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES('task${i}','Load','Synthetic','Synthetic','c${i}',unixepoch(),unixepoch());`);
	}
	const seed = join(temp, 'seed.sql');
	await writeFile(seed, sql.join('\n'), { mode: 0o600 });
	await run('d1', 'execute', 'rustkore-db', ...options, '--file', seed);
	await rm(seed);
	server = spawn(
		process.execPath,
		[
			wrangler,
			'dev',
			'--config',
			config,
			'--local',
			'--persist-to',
			persist,
			'--ip',
			'127.0.0.1',
			'--port',
			String(port),
			'--inspector-port',
			String(inspector),
			'--show-interactive-dev-session=false',
		],
		{ cwd: temp, env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] },
	);
	server.stdout.resume();
	server.stderr.resume();
	for (let i = 0; ; i++) {
		try {
			if ((await fetch(url + '/__local_metrics')).ok) break;
		} catch {}
		if (i > 120 || server.exitCode !== null) throw new Error('Local Worker failed to start');
		await sleep(500);
	}
	const metrics = async () => (await fetch(url + '/__local_metrics')).json();
	const delta = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, b[k] - a[k]]));
	const clients = tokens.map((t) => new McpClient(url + '/mcp', t, { timeoutMs: 60000 }));
	const leases = [];
	let offset = 0;
	for (const count of [1, 10, 50, 100]) {
		const group = clients.slice(offset, offset + count);
		const before = await metrics(),
			start = performance.now();
		const claims = await Promise.all(group.map((c) => c.call('claim_task')));
		if (claims.some((c) => !c.task || c.alreadyReserved)) throw new Error('Claim failed');
		const elapsed = performance.now() - start;
		leases.push({ group, claims, count });
		await sleep(500);
		console.log(
			JSON.stringify({
				phase: 'claim',
				agents: count,
				requests: count,
				elapsedMs: Math.round(elapsed),
				d1: delta(before, await metrics()),
			}),
		);
		offset += count;
	}
	// The coordinator clamps the requested 180 seconds to its retry-safe minimum
	// of 235 seconds with a 30-second heartbeat. Cross its 117-second threshold.
	await sleep(145000);
	for (const { group, claims, count } of leases) {
		const before = await metrics(),
			start = performance.now();
		const beats = await Promise.all(
			group.map((c, i) => c.call('heartbeat', { taskId: claims[i].task.id, leaseId: claims[i].task.leaseId })),
		);
		if (beats.some((b) => !b.renewed)) throw new Error('Expected effective renewal');
		const elapsed = performance.now() - start;
		await sleep(500);
		console.log(
			JSON.stringify({
				phase: 'heartbeat',
				agents: count,
				requests: count,
				renewed: count,
				elapsedMs: Math.round(elapsed),
				d1: delta(before, await metrics()),
			}),
		);
	}
	for (const { group, claims } of leases)
		await Promise.all(group.map((c, i) => c.call('release_task', { taskId: claims[i].task.id, leaseId: claims[i].task.leaseId })));
} finally {
	server?.kill('SIGTERM');
	await rm(temp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
