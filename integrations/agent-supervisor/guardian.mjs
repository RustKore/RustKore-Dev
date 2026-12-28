// The control pipe closes on supervisor death. The guardian then terminates the
// runtime tree. It never holds credentials or issues heartbeats.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';

let agent,
	stopping = false,
	finished = false;
const exec = promisify(execFile);
const signal = (pid, name) => {
	try {
		process.kill(pid, name);
	} catch {}
};
async function stop() {
	if (stopping || finished) return;
	stopping = true;
	if (!agent?.pid) {
		process.exitCode = 1;
		process.exit();
	}
	if (process.platform === 'win32') {
		await exec('taskkill', ['/PID', String(agent.pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
		return;
	}
	// CLI tool runners can create separate process groups. Freeze the root before
	// taking a process-tree snapshot, then terminate descendants before the root.
	signal(agent.pid, 'SIGSTOP');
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
	signal(agent.pid, 'SIGCONT');
	// Keep the guardian alive until detached tool processes have been terminated.
	await new Promise((resolve) => setTimeout(resolve, 1000));
	for (const pid of descendants) signal(pid, 'SIGKILL');
	signal(-agent.pid, 'SIGKILL');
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
	agent.once('close', (code) => {
		finished = true;
		process.exitCode = stopping ? 1 : (code ?? 1);
		if (process.connected) process.disconnect();
		input.close();
	});
});
