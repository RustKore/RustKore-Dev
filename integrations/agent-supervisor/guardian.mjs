// The control pipe closes on supervisor death. The guardian then terminates the
// runtime tree. It never holds credentials or issues heartbeats.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';

let agent,
	stopping = false,
	finished = false,
	cleanup;
const exec = promisify(execFile);
const signal = (pid, name) => {
	try {
		process.kill(pid, name);
	} catch {}
};
async function terminateTree(rootExited = false) {
	if (!agent?.pid) {
		return;
	}
	if (process.platform === 'win32') {
		if (!rootExited) await exec('taskkill', ['/PID', String(agent.pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
		return;
	}
	// CLI tool runners can create separate process groups. Freeze the root before
	// taking a process-tree snapshot, then terminate descendants before the root.
	if (!rootExited) signal(agent.pid, 'SIGSTOP');
	const descendants = [];
	try {
		const { stdout } = await exec('/bin/ps', ['-axo', 'pid=,ppid='], { timeout: 2000, maxBuffer: 4_000_000 });
		const children = new Map();
		for (const line of stdout.split('\n')) {
			const [pid, parent] = line.trim().split(/\s+/).map(Number);
			if (pid > 1 && parent > 0) children.set(parent, [...(children.get(parent) || []), pid]);
		}
		const visit = (pid) => {
			for (const child of children.get(pid) || []) {
				visit(child);
				descendants.push(child);
			}
		};
		visit(agent.pid);
	} catch {
		/* The root process group is still terminated below. */
	}
	for (const pid of descendants) signal(pid, 'SIGTERM');
	signal(-agent.pid, 'SIGTERM');
	if (!rootExited) signal(agent.pid, 'SIGCONT');
	// The root may have exited while ordinary children still occupy its group.
	// Avoid delaying normal exits when the group and all descendants are gone.
	try {
		process.kill(-agent.pid, 0);
	} catch {
		if (!descendants.length) return;
	}
	// Keep the guardian alive until detached tool processes have been terminated.
	await new Promise((resolve) => setTimeout(resolve, 1000));
	for (const pid of descendants) signal(pid, 'SIGKILL');
	signal(-agent.pid, 'SIGKILL');
}
function stop() {
	if (finished) return;
	if (!agent?.pid) process.exit(1);
	stopping = true;
	cleanup ??= terminateTree();
}
process.on('disconnect', stop);
process.on('message', (message) => {
	if (message?.type === 'stop') void stop();
});
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.stdout.on('error', stop);
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.once('line', (line) => {
	let config;
	try {
		config = JSON.parse(line);
	} catch {
		process.exit(1);
	}
	agent = spawn(config.executable, config.args, {
		detached: process.platform !== 'win32',
		stdio: ['pipe', 'pipe', 'pipe'],
		windowsHide: true,
	});
	agent.stdin.on('error', () => {});
	agent.stdin.end(config.prompt);
	agent.stdout.pipe(process.stdout, { end: false });
	agent.stderr.resume();
	agent.once('error', () => {
		finished = true;
		process.exitCode = 1;
		if (process.connected) process.disconnect();
	});
	agent.once('exit', () => {
		// `exit` precedes `close`, which can wait on inherited stdio. Always
		// clean the process group before the guardian reports completion.
		cleanup ??= terminateTree(true);
	});
	agent.once('close', async (code) => {
		await (cleanup ??= terminateTree(true));
		finished = true;
		process.exitCode = stopping ? 1 : (code ?? 1);
		if (process.connected) process.disconnect();
		input.close();
	});
});
