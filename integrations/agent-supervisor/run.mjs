#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { mkdir, readFile, writeFile, rename, rm, stat, realpath } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import { McpClient, McpError } from './mcp.mjs';
import { LeaseSupervisor } from './supervisor.mjs';
import { launch, stopUnsettledRuntime } from './runtime.mjs';

const usage =
	'Usage: node run.mjs --provider codex|claude [--cwd DIR] [--state-dir DIR] [--expect-task ID] [--resume CHECKPOINT] [--submit]';
const log = (event, fields = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }));
async function atomicWrite(path, value) {
	const temp = path + '.' + randomUUID();
	await writeFile(temp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
	await rename(temp, path);
}
async function main() {
	const { values } = parseArgs({
		options: {
			provider: { type: 'string' },
			cwd: { type: 'string' },
			'state-dir': { type: 'string' },
			'expect-task': { type: 'string' },
			resume: { type: 'string' },
			submit: { type: 'boolean', default: false },
			'claude-settings': { type: 'string' },
		},
	});
	if (!['codex', 'claude'].includes(values.provider)) throw new Error(usage);
	const client = new McpClient(process.env.RUSTKORE_MCP_URL || '', process.env.RUSTKORE_MCP_TOKEN);
	const claudeSettings = values['claude-settings'] ? JSON.parse(await readFile(resolve(values['claude-settings']), 'utf8')) : {};
	const cwd = await realpath(resolve(values.cwd || process.cwd()));
	let root = resolve(values['state-dir'] || join(cwd, '.rustkore-agent'));
	await mkdir(root, { recursive: true, mode: 0o700 });
	root = await realpath(root);
	if ((await stat(root)).mode & 0o077 && process.platform !== 'win32') throw new Error('State directory must be private (chmod 700)');
	let task,
		interval,
		checkpoint,
		lock,
		acquired = false,
		owned = false,
		runner,
		supervisor,
		timer,
		startup,
		started = false,
		runtimeSettled = false,
		interrupted = false,
		lost = false,
		releaseOnStop = false,
		submitted = false,
		uncertain = false;
	const stop = () => {
		interrupted = true;
		runner?.stop();
	};
	const onSignal = () => stop();
	process.on('SIGINT', onSignal);
	process.on('SIGTERM', onSignal);
	try {
		if (values.resume) {
			checkpoint = resolve(values.resume);
			const saved = JSON.parse(await readFile(checkpoint, 'utf8'));
			if (
				!saved.task?.id ||
				!saved.task.leaseId ||
				saved.host !== hostname() ||
				saved.cwd !== cwd ||
				saved.provider !== values.provider ||
				(values['expect-task'] && values['expect-task'] !== saved.task.id)
			)
				throw new Error('Invalid or foreign checkpoint');
			task = saved.task;
			interval = saved.interval;
			lock = checkpoint + '.lock';
			// Never remove another execution's lock automatically. After a crash an operator
			// must verify both recorded processes have stopped before removing the lock.
			await mkdir(lock, { mode: 0o700 });
			acquired = true;
			await atomicWrite(join(lock, 'owner.json'), { host: hostname(), pid: process.pid });
			// Never resurrect an expired lease. This checks exact ownership at the server.
			const check = await client.call('heartbeat', { taskId: task.id, leaseId: task.leaseId });
			if (
				check.stopRequested ||
				check.id !== task.id ||
				!Number.isFinite(check.leaseUntil) ||
				check.leaseUntil * 1000 <= Date.now() + 10000
			)
				throw new Error('Lease cannot be resumed');
			task.leaseUntil = check.leaseUntil;
			owned = true;
		} else {
			const claim = await client.call('claim_task');
			if (!claim.task) throw new Error('No eligible task: ' + (claim.reason || 'unavailable'));
			if (claim.alreadyReserved) throw new Error('Reservation already exists; use an authorized checkpoint to resume');
			task = claim.task;
			interval = task.heartbeatIntervalSeconds;
			owned = true;
			if (values['expect-task'] && values['expect-task'] !== task.id) throw new Error('Claimed task differs from expected task');
			checkpoint = join(root, task.id.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' + randomUUID() + '.json');
			lock = checkpoint + '.lock';
		}
		if (task.stopRequested) throw new Error('Server requested checkpoint and release');
		if (interrupted) throw new Error('Execution interrupted');
		if (!Number.isFinite(interval) || interval <= 0 || task.leaseUntil * 1000 <= Date.now() + 10000)
			throw new Error('Invalid or expiring lease');
		if (!acquired) {
			await mkdir(lock, { mode: 0o700 });
			acquired = true;
			await atomicWrite(join(lock, 'owner.json'), { host: hostname(), pid: process.pid });
		}
		await atomicWrite(checkpoint, { task, interval, host: hostname(), provider: values.provider, cwd });
		const resultPath = checkpoint + '.submission.json';
		const schemaPath = values.submit && values.provider === 'codex' ? checkpoint + '.schema.json' : undefined;
		if (schemaPath)
			await atomicWrite(schemaPath, {
				type: 'object',
				properties: { commitSha: { type: 'string' }, pullRequestUrl: { type: 'string' }, summary: { type: 'string' } },
				required: ['commitSha', 'pullRequestUrl', 'summary'],
				additionalProperties: false,
			});
		const prompt = [
			'Work on the already reserved RustKore task below. Do not claim or heartbeat. The local supervisor owns the reservation.',
			'Respect repository instructions and permissions. Preserve local work. Do not merge or deploy.',
			values.submit
				? 'If a valid authorized PR is ready, return the structured result with commitSha, pullRequestUrl and summary. The supervisor will submit it. Use empty strings if no PR is ready.'
				: 'Do not publish a PR. Finish with a local checkpoint of your work.',
			JSON.stringify({
				id: task.id,
				title: task.title,
				description: task.description,
				acceptanceCriteria: task.acceptanceCriteria,
				releaseReasons: task.releaseReasons,
			}),
		].join('\n\n');
		supervisor = new LeaseSupervisor(client, task, interval, {
			log,
			onLost: (reason) => {
				lost = true;
				releaseOnStop = ['server requested stop', 'maximum lifetime reached'].includes(reason);
				runner?.stop();
			},
		});
		runner = launch(
			values.provider,
			cwd,
			prompt,
			(state) => {
				log('runtime_state', { state });
				if (state === 'active') {
					started = true;
					clearTimeout(startup);
					supervisor.start();
				}
				if (state === 'ended') {
					supervisor.active = false;
					clearTimeout(supervisor.timer);
					clearTimeout(supervisor.watchdog);
				}
			},
			{ claudeSettings, structuredSubmission: values.submit, schemaPath },
		);
		await atomicWrite(join(lock, 'owner.json'), { host: hostname(), pid: process.pid, childPid: runner.child.pid });
		// No lifecycle event means no renewal. Bound startup and total execution independently of lease limits.
		timer = setTimeout(
			() => {
				interrupted = true;
				runner.stop();
			},
			Math.max(1, Math.min(86400000, task.leaseMaxUntil * 1000 - Date.now())),
		);
		startup = setTimeout(() => {
			if (!started && !lost) {
				interrupted = true;
				runner.stop();
			}
		}, 90000);
		const outcome = await runner.done;
		runtimeSettled = true;
		clearTimeout(startup);
		clearTimeout(timer);
		clearTimeout(startup);
		await supervisor.close();
		log('runtime_exit', { code: outcome.code, state: outcome.state });
		if (lost || interrupted || outcome.code !== 0 || !outcome.succeeded) throw new Error('Execution stopped; local work preserved');
		if (values.submit) {
			const submission = outcome.output;
			if (!submission) throw new Error('Missing structured submission');
			if (
				!/^[a-f0-9]{40}$/i.test(submission.commitSha) ||
				!/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+\/?$/i.test(submission.pullRequestUrl) ||
				typeof submission.summary !== 'string' ||
				!submission.summary.trim()
			)
				throw new Error('Invalid submission file');
			await atomicWrite(resultPath, submission);
			uncertain = true;
			try {
				await client.call('submit_task', {
					taskId: task.id,
					leaseId: task.leaseId,
					commitSha: submission.commitSha,
					pullRequestUrl: submission.pullRequestUrl,
					summary: submission.summary,
				});
			} catch (error) {
				if (error instanceof McpError && error.definitive) uncertain = false;
				throw error;
			}
			submitted = true;
			uncertain = false;
			log('submitted');
		}
	} finally {
		clearTimeout(timer);
		clearTimeout(startup);
		// A failure after launch (for example a checkpoint write failure) must
		// never release ownership while the runtime can still modify the worktree.
		await stopUnsettledRuntime(runner, runtimeSettled);
		await supervisor?.close();
		if (owned && !submitted && (!lost || releaseOnStop) && !uncertain) {
			try {
				await client.call('release_task', { taskId: task.id, leaseId: task.leaseId });
				log('released');
			} catch {
				log('release_unconfirmed');
			}
		}
		if (acquired) await rm(lock, { recursive: true, force: true });
		process.off('SIGINT', onSignal);
		process.off('SIGTERM', onSignal);
		if (checkpoint) log('checkpoint', { path: checkpoint });
	}
}
main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
