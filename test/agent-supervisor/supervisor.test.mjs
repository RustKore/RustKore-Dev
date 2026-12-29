import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnState, launch, stopUnsettledRuntime } from '../../integrations/agent-supervisor/runtime.mjs';
import { LeaseSupervisor } from '../../integrations/agent-supervisor/supervisor.mjs';
import { McpClient, McpError } from '../../integrations/agent-supervisor/mcp.mjs';

test('only runtime lifecycle events establish activity', () => {
	const codex = new TurnState('codex');
	assert.equal(codex.accept({ type: 'item.completed', item: { text: 'turn.started' } }), 'starting');
	codex.accept({ type: 'thread.started', thread_id: 'thread' });
	assert.equal(codex.accept({ type: 'turn.started' }), 'active');
	assert.equal(codex.accept({ type: 'turn.completed' }), 'ended');
	assert.equal(codex.accept({ type: 'turn.started' }), 'ended');
	const claude = new TurnState('claude');
	assert.equal(claude.accept({ type: 'system', subtype: 'init', session_id: 's' }), 'starting');
	assert.equal(
		claude.accept({ type: 'system', subtype: 'hook_response', hook_name: 'UserPromptSubmit', outcome: 'success', session_id: 's' }),
		'active',
	);
	assert.equal(claude.accept({ type: 'system', subtype: 'hook_started', hook_name: 'Stop', session_id: 'other' }), 'active');
	assert.equal(claude.accept({ type: 'result' }), 'ended');
});

test('renewal follows server expiry and transient failures recover', async () => {
	let time = 100000,
		calls = 0,
		delay;
	const task = { id: 'task', leaseId: 'lease', leaseUntil: 300 };
	const client = {
		async call() {
			if (++calls === 1) throw new McpError('temporary', { retryAfter: 2 });
			return { id: 'task', leaseUntil: 400, renewed: true };
		},
	};
	const s = new LeaseSupervisor(client, task, 30, { now: () => time, random: () => 0.5 });
	s.active = true;
	s.schedule = (ms) => {
		delay = ms;
	};
	await s.tick();
	assert.equal(delay, 2000);
	time += delay;
	await s.tick();
	assert.equal(task.leaseUntil, 400);
	assert.equal(delay, 22500);
	await s.close();
});

test('definitive loss and deadline stop renewal', async () => {
	for (const mode of ['rejected', 'expired', 'stop']) {
		let lost = 0,
			calls = 0;
		const task = { id: 'task', leaseId: 'lease', leaseUntil: mode === 'expired' ? 105 : 300 };
		const s = new LeaseSupervisor(
			{
				async call() {
					calls++;
					if (mode === 'rejected') throw new McpError('invalid', { definitive: true });
					return { id: 'task', leaseUntil: 300, stopRequested: true };
				},
			},
			task,
			30,
			{ now: () => 100000, onLost: () => lost++ },
		);
		s.active = true;
		await s.tick();
		assert.equal(lost, 1);
		assert.equal(calls, mode === 'expired' ? 0 : 1);
		await s.tick();
		await s.close();
	}
});

test('retry cannot extend beyond the safety margin', async () => {
	let lost = false;
	const s = new LeaseSupervisor(
		{
			async call() {
				throw new McpError('busy', { retryAfter: 60 });
			},
		},
		{ id: 't', leaseId: 'l', leaseUntil: 150 },
		30,
		{
			now: () => 100000,
			onLost: () => {
				lost = true;
			},
		},
	);
	s.active = true;
	await s.tick();
	assert.equal(lost, true);
	await s.close();
});

test('a capped lease remains active until its expiry margin', async () => {
	let lost = false;
	const task = { id: 't', leaseId: 'l', leaseUntil: 300 };
	const supervisor = new LeaseSupervisor(
		{
			async call() {
				return { id: 't', leaseUntil: 400, maxLifetimeReached: true };
			},
		},
		task,
		30,
		{
			now: () => 100000,
			onLost: () => {
				lost = true;
			},
		},
	);
	supervisor.active = true;
	await supervisor.tick();
	assert.equal(lost, false);
	assert.equal(task.leaseUntil, 400);
	await supervisor.close();
});

test('MCP rejects insecure remote endpoints and maps unauthorized responses', async () => {
	assert.throws(() => new McpClient('http://example.org/mcp', 'secret'));
	const client = new McpClient('http://localhost/mcp', 'secret', { fetchImpl: async () => new Response('', { status: 401 }) });
	await assert.rejects(client.call('heartbeat'), (e) => e.definitive && !e.message.includes('secret'));
});

test('guardian terminates its child when the control channel closes', { skip: process.platform === 'win32', timeout: 10000 }, async () => {
	const { spawn } = await import('node:child_process');
	const { fileURLToPath } = await import('node:url');
	const { once } = await import('node:events');
	const guardian = spawn(process.execPath, [fileURLToPath(new URL('../../integrations/agent-supervisor/guardian.mjs', import.meta.url))], {
		stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
	});
	guardian.stderr.resume();
	guardian.stdin.end(
		JSON.stringify({
			executable: process.execPath,
			args: ['-e', "process.stdout.write('ready');setInterval(()=>{},1000)"],
			prompt: '',
		}) + '\n',
	);
	await once(guardian.stdout, 'data');
	const closed = once(guardian, 'exit');
	guardian.disconnect();
	const [code] = await closed;
	assert.equal(code, 1);
});

test(
	'normal runtime exit cleans up background tools with redirected stdio',
	{ skip: process.platform === 'win32', timeout: 10000 },
	async () => {
		const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises');
		const { tmpdir } = await import('node:os');
		const { join } = await import('node:path');
		const dir = await mkdtemp(join(tmpdir(), 'rk-guardian-'));
		const { fileURLToPath } = await import('node:url');
		const cli = fileURLToPath(new URL('./fixtures/runtime-cli.mjs', import.meta.url));
		const marker = join(dir, 'tool-marker');
		let runner;
		try {
			await writeFile(join(dir, 'mode'), 'background');
			runner = launch('codex', dir, '', () => {}, { executable: cli });
			assert.equal((await runner.done).code, 0);
			const stopped = await readFile(marker, 'utf8');
			await new Promise((r) => setTimeout(r, 250));
			assert.equal(await readFile(marker, 'utf8'), stopped);
		} finally {
			runner?.stop();
			try {
				process.kill(Number((await readFile(marker, 'utf8')).split(':')[0]), 'SIGKILL');
			} catch {}
			await rm(dir, { recursive: true, force: true });
		}
	},
);

test('exception cleanup waits for a live runtime before release', { skip: process.platform === 'win32', timeout: 10000 }, async () => {
	const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	const dir = await mkdtemp(join(tmpdir(), 'rk-exception-'));
	const { fileURLToPath } = await import('node:url');
	const cli = fileURLToPath(new URL('./fixtures/runtime-cli.mjs', import.meta.url));
	let runner;
	try {
		await writeFile(join(dir, 'mode'), 'live');
		let active;
		const ready = new Promise((r) => {
			active = r;
		});
		runner = launch(
			'codex',
			dir,
			'',
			(state) => {
				if (state === 'active') active();
			},
			{ executable: cli },
		);
		await ready;
		const failure = new Error('checkpoint write failed');
		await assert.rejects(async () => {
			try {
				throw failure;
			} finally {
				await stopUnsettledRuntime(runner, false);
			}
		}, failure);
		assert.equal((await runner.done).code, 1);
		assert.notEqual(runner.child.exitCode, null);
	} finally {
		runner?.stop();
		await rm(dir, { recursive: true, force: true });
	}
});
