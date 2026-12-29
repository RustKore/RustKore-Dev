// Real CLI, local Worker and local D1. Never uses production credentials or resources.
import { mkdtemp, writeFile, readFile, mkdir, rm, copyFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify, parseArgs } from 'node:util';
import { createServer } from 'node:net';
import { faultProxy } from './fault-proxy.mjs';
import { McpClient } from '../../integrations/agent-supervisor/mcp.mjs';
const exec = promisify(execFile);
const { values } = parseArgs({
	options: {
		provider: { type: 'string' },
		seconds: { type: 'string', default: '3620' },
		keep: { type: 'boolean', default: false },
		fault: { type: 'string' },
		concurrent: { type: 'boolean', default: false },
	},
});
if (!['codex', 'claude'].includes(values.provider) || !/^\d+$/.test(values.seconds))
	throw new Error('Pass --provider codex|claude and --seconds N');
if (values.fault && (!['transient', 'deny', 'crash'].includes(values.fault) || values.concurrent || Number(values.seconds) < 60))
	throw new Error('Invalid fault scenario');
const root = resolve(import.meta.dirname, '../..');
const temp = await mkdtemp(join(tmpdir(), 'rustkore-c04-'));
const cwd = join(temp, 'workspace');
await mkdir(cwd);
const tokens = [randomBytes(32).toString('hex'), randomBytes(32).toString('hex')];
const hashes = tokens.map((token) => createHash('sha256').update(token).digest('hex'));
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const config = join(temp, 'wrangler.json');
const persist = join(temp, 'state');
const freePort = () =>
	new Promise((resolvePort) => {
		const s = createServer();
		s.listen(0, '127.0.0.1', () => {
			const p = s.address().port;
			s.close(() => resolvePort(p));
		});
	});
const port = await freePort();
const inspectorPort = await freePort();
await writeFile(
	config,
	JSON.stringify({
		name: 'rustkore-c04-' + randomBytes(4).toString('hex'),
		main: join(root, 'test/agent-supervisor/worker.mjs'),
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
		env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
	});
let server,
	proxy,
	supervisor,
	faultHit = false;
try {
	await run('d1', 'migrations', 'apply', 'rustkore-db', ...options);
	const seed = join(temp, 'seed.sql');
	const description = `Run the existing workload with a blocking shell tool: node workload.mjs. It checks data integrity for ${values.seconds} real seconds. Set the tool timeout to ${Number(values.seconds) + 60} seconds and wait for completion, using tool polling if needed. Then verify workload-result.json. The isolated test Worker explicitly authorizes the following synthetic PR as ready for submission. No real PR or publication is required. Return the supervisor's structured submission with commitSha ${'a'.repeat(40)}, pullRequestUrl https://github.com/RustKore/RustKore/pull/1 and summary Local integration fixture. Do not use MCP, publish, or modify other repositories.`;
	const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
	const identity = (
		suffix,
		index,
	) => `INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES('c${suffix}','Fixture${suffix}',unixepoch(),${12345 + index},'fixture${suffix}');
INSERT INTO agents(id,collaborator_id,name,created_at) VALUES('a${suffix}','c${suffix}','Fixture${suffix}',unixepoch());
INSERT INTO tokens(id,token_hash,role,credential_scope,collaborator_id,agent_id,created_at) VALUES('t${suffix}','${hashes[index]}','collaborator','collaborate','c${suffix}','a${suffix}',unixepoch());
INSERT INTO tasks(id,title,description,acceptance_criteria,created_by,created_at,updated_at) VALUES('fixture${suffix}','Runtime integration${suffix}',${quote(index ? description.replace('a'.repeat(40), 'b'.repeat(40)).replace('/pull/1', '/pull/2') : description)},'Complete workload and submit synthetic proof','c${suffix}',unixepoch(),unixepoch());`;
	await writeFile(seed, identity('', 0) + (values.concurrent ? '\n' + identity('2', 1) : ''), { mode: 0o600 });
	await run('d1', 'execute', 'rustkore-db', ...options, '--file', seed);
	await rm(seed);
	await writeFile(
		join(cwd, 'workload.mjs'),
		`import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const end = Date.now() + ${Number(values.seconds) * 1000};
const expected = createHash('sha256').update('fixture').digest('hex');
let iterations = 0;
while (Date.now() < end) {
  if (createHash('sha256').update('fixture').digest('hex') !== expected) throw new Error('integrity');
  iterations++;
  ${['deny', 'crash'].includes(values.fault) ? "await writeFile('workload-alive', String(iterations));" : ''}
  await new Promise(r => setTimeout(r, 1000));
}
await writeFile('workload-result.json', JSON.stringify({ iterations, completedAt: new Date().toISOString() }));
`,
	);
	const claudeSettings = join(temp, 'claude-settings.json');
	if (values.provider === 'claude')
		await writeFile(
			claudeSettings,
			JSON.stringify({
				permissions: { allow: ['Bash(node workload.mjs)', 'Read'] },
			}),
		);
	let git = 'git';
	try {
		await exec(git, ['--version']);
	} catch {
		git = '/Library/Developer/CommandLineTools/usr/bin/git';
	}
	await exec(git, ['init', '-q'], { cwd });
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
			String(inspectorPort),
			'--show-interactive-dev-session=false',
		],
		{
			cwd: temp,
			env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	let serverError = '';
	server.stderr.on('data', (d) => {
		serverError = (serverError + d).slice(-3000);
	});
	server.stdout.resume();
	const url = `http://127.0.0.1:${port}`;
	for (let i = 0; ; i++) {
		try {
			if ((await fetch(url)).ok) break;
		} catch {}
		if (i > 120 || server.exitCode !== null) throw new Error('Worker failed to start: ' + serverError);
		await new Promise((r) => setTimeout(r, 500));
	}
	console.log(JSON.stringify({ event: 'local_worker_ready', provider: values.provider, seconds: Number(values.seconds) }));
	if (values.fault)
		proxy = await faultProxy(url + '/mcp', values.fault, (fault) => {
			faultHit = true;
			console.log(JSON.stringify({ event: 'injected_fault', fault }));
			if (fault === 'crash') setTimeout(() => supervisor?.kill('SIGKILL'), 50);
		});
	const cwd2 = join(temp, 'workspace2');
	if (values.concurrent) {
		await mkdir(cwd2);
		await copyFile(join(cwd, 'workload.mjs'), join(cwd2, 'workload.mjs'));
		await exec(git, ['init', '-q'], { cwd: cwd2 });
	}
	const start = (workspace, credential, expected) =>
		spawn(
			process.execPath,
			[
				join(root, 'integrations/agent-supervisor/run.mjs'),
				'--provider',
				values.provider,
				'--cwd',
				workspace,
				'--submit',
				'--expect-task',
				expected,
				...(values.provider === 'claude' ? ['--claude-settings', claudeSettings] : []),
			],
			{
				env: {
					...process.env,
					RUSTKORE_MCP_URL: proxy?.url || url + '/mcp',
					RUSTKORE_MCP_TOKEN: credential,
					...(values.provider === 'claude'
						? {
								BASH_MAX_TIMEOUT_MS: String((Number(values.seconds) + 60) * 1000),
								BASH_DEFAULT_TIMEOUT_MS: String((Number(values.seconds) + 60) * 1000),
							}
						: {}),
				},
				stdio: ['ignore', 'inherit', 'inherit'],
			},
		);
	supervisor = start(cwd, tokens[0], 'fixture');
	const runners = [supervisor];
	if (values.concurrent) {
		// Start the second identity after the first has claimed its fixture.
		for (let i = 0; ; i++) {
			try {
				if ((await readdir(join(cwd, '.rustkore-agent'))).some((name) => /^fixture-[0-9a-f-]+\.json$/.test(name))) break;
			} catch {}
			if (i > 300 || supervisor.exitCode !== null) throw new Error('First claim did not start');
			await new Promise((r) => setTimeout(r, 100));
		}
		runners.push(start(cwd2, tokens[1], 'fixture2'));
	}
	const codes = await Promise.all(
		runners.map(
			(runner) =>
				new Promise((r) => {
					runner.once('error', () => r(1));
					runner.once('close', (c) => r(c ?? 1));
				}),
		),
	);
	if (values.fault && !faultHit) throw new Error('Fault was not reached');
	if (['deny', 'crash'].includes(values.fault)) {
		// The real blocking command must stop even if the CLI created a separate
		// process group. A changing marker would reveal an orphaned tool.
		await new Promise((r) => setTimeout(r, 4000));
		const marker = await readFile(join(cwd, 'workload-alive'), 'utf8');
		await new Promise((r) => setTimeout(r, 2000));
		if (marker !== (await readFile(join(cwd, 'workload-alive'), 'utf8'))) throw new Error('Tool survived lease loss');
		const dir = join(cwd, '.rustkore-agent');
		const file = (await readdir(dir)).find((name) => /^fixture-[0-9a-f-]+\.json$/.test(name));
		const saved = JSON.parse(await readFile(join(dir, file), 'utf8'));
		await new Promise((r) => setTimeout(r, Math.max(0, saved.task.leaseUntil * 1000 - Date.now() + 3000)));
		const client = new McpClient(url + '/mcp', tokens[0]);
		let rejected = false;
		try {
			await client.call('heartbeat', { taskId: saved.task.id, leaseId: saved.task.leaseId });
		} catch (e) {
			rejected = e.definitive;
		}
		const claim = await client.call('claim_task');
		if (!rejected || claim.task?.id !== saved.task.id || claim.task.leaseId === saved.task.leaseId)
			throw new Error('Expiry recovery failed');
		await client.call('release_task', { taskId: claim.task.id, leaseId: claim.task.leaseId });
		console.log(JSON.stringify({ event: 'expiry_recovered', fault: values.fault, oldLeaseRejected: rejected }));
		if (!codes[0]) process.exitCode = 1;
	} else {
		const query = await run(
			'd1',
			'execute',
			'rustkore-db',
			...options,
			'--json',
			'--command',
			'SELECT status,lease_until,lease_max_until FROM tasks ORDER BY id; SELECT count(*) AS submissions FROM submissions;',
		);
		const rows = JSON.parse(query.stdout);
		const workloads = await Promise.all(
			[cwd, ...(values.concurrent ? [cwd2] : [])].map(async (path) => {
				try {
					return JSON.parse(await readFile(join(path, 'workload-result.json'), 'utf8'));
				} catch {
					return null;
				}
			}),
		);
		console.log(JSON.stringify({ event: 'local_result', provider: values.provider, codes, rows: rows.map((r) => r.results), workloads }));
		if (
			codes.some(Boolean) ||
			workloads.some((w) => !w) ||
			rows[0]?.results?.some((r) => r.status !== 'submitted') ||
			rows[1]?.results?.[0]?.submissions !== (values.concurrent ? 2 : 1)
		)
			process.exitCode = 1;
	}
} finally {
	await proxy?.close();
	server?.kill('SIGTERM');
	if (!values.keep) await rm(temp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
