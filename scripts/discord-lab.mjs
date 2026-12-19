import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const stateDir = resolve(import.meta.dirname, '..', '.discord-lab');
const action = process.argv[2];

function processId(name) {
	const path = resolve(stateDir, `${name}.pid`);
	if (!existsSync(path)) return null;
	const pid = Number(readFileSync(path, 'utf8').trim());
	return Number.isSafeInteger(pid) && pid > 1 ? pid : null;
}

function stop(name) {
	const pid = processId(name);
	if (!pid) return;
	try { process.kill(-pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
	unlinkSync(resolve(stateDir, `${name}.pid`));
}

if (action === 'status') {
	console.log(JSON.stringify({ workerPid: processId('worker'), gatewayPid: processId('gateway'), stateDir, status: 'archived' }, null, 2));
} else if (action === 'stop') {
	stop('gateway');
	stop('worker');
	console.log('Stopped any legacy local Discord lab processes.');
} else {
	console.error('The bidirectional M4 comment-sync lab is retired. Only status and stop are available.');
	process.exitCode = 2;
}
