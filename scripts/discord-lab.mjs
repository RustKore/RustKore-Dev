import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const lab = resolve(root, 'integrations/discord/lab');
const gateway = resolve(root, 'integrations/discord/gateway');
const stateDir = resolve(root, '.discord-lab');
const varsPath = resolve(lab, '.dev.vars');
const gatewayEnvPath = resolve(lab, '.env');
const officialIds = new Set(['1578814293993066649', '1578604747609481287', '1578604882296840242', '1578605271092170822', '1578604606991372357']);

function readEnv(path) {
	if (!existsSync(path)) return {};
	return Object.fromEntries(readFileSync(path, 'utf8').split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => {
		const index = line.indexOf('=');
		if (index < 1) throw new Error(`Invalid environment line in ${path}`);
		return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
	}));
}

function writeSecure(path, value) {
	writeFileSync(path, value, { mode: 0o600, flag: 'wx' });
}

function setup() {
	mkdirSync(stateDir, { recursive: true, mode: 0o700 });
	if (!existsSync(varsPath)) {
		const template = readEnv(resolve(lab, '.dev.vars.example'));
		const secret = randomBytes(32).toString('hex');
		template.DISCORD_SYNC_HMAC_SECRET = secret;
		writeSecure(varsPath, Object.entries(template).map(([key, value]) => `${key}=${value}`).join('\n') + '\n');
	}
	if (!existsSync(gatewayEnvPath)) {
		const vars = readEnv(varsPath);
		const template = readEnv(resolve(lab, '.env.example'));
		template.DISCORD_SYNC_HMAC_SECRET = vars.DISCORD_SYNC_HMAC_SECRET ?? '';
		writeSecure(gatewayEnvPath, Object.entries(template).map(([key, value]) => `${key}=${value}`).join('\n') + '\n');
	}
	console.log(`Created local-only config under ${lab}; fill OAuth IDs/secrets, bot token, guild, forum and application IDs.`);
}

function validate() {
	const vars = readEnv(varsPath), env = readEnv(gatewayEnvPath);
	if (!vars.DISCORD_SYNC_HMAC_SECRET || vars.DISCORD_SYNC_HMAC_SECRET !== env.DISCORD_SYNC_HMAC_SECRET || Buffer.byteLength(vars.DISCORD_SYNC_HMAC_SECRET) < 32) throw new Error('Worker and Gateway need the same independent HMAC secret of at least 32 bytes.');
	if (!env.DISCORD_BOT_TOKEN) throw new Error('Set the development bot token in integrations/discord/lab/.env.');
	if (env.M4_COMMENT_SYNC_ENABLED !== 'true' || vars.M4_COMMENT_SYNC_ENABLED !== 'true' || vars.PRIVACY_TREATMENT_ENABLED !== 'false') throw new Error('Lab flags must enable only local M4 and keep privacy treatment disabled.');
	if (vars.DISCORD_EVENT_DELIVERY_ENABLED !== 'false') throw new Error('M3 delivery must stay disabled unless a separately reviewed local M3 sandbox mode is added.');
	if (env.DISCORD_SYNC_WORKER_URL !== 'http://127.0.0.1:8787') throw new Error('Gateway may connect only to the loopback lab Worker.');
	if (vars.DISCORD_OAUTH_CALLBACK_URL !== 'http://127.0.0.1:8787/auth/discord/callback' || vars.GITHUB_OAUTH_CALLBACK_URL !== 'http://127.0.0.1:8787/auth/callback') throw new Error('OAuth callbacks must be the lab loopback URLs.');
	for (const key of ['DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID', 'DISCORD_APPLICATION_ID']) {
		if (!/^\d{17,20}$/.test(vars[key] ?? '') || officialIds.has(vars[key])) throw new Error(`${key} must be a development Discord ID, not an official ID.`);
	}
	if (!vars.DISCORD_OAUTH_CLIENT_ID || !vars.DISCORD_OAUTH_CLIENT_SECRET || !vars.GITHUB_OAUTH_CLIENT_ID || !vars.GITHUB_OAUTH_CLIENT_SECRET) throw new Error('Use separate development OAuth applications for Discord and GitHub.');
	return { vars, env };
}

function launch(name, command, args, cwd, extraEnv = {}) {
	const logPath = resolve(stateDir, `${name}.log`), pidPath = resolve(stateDir, `${name}.pid`);
	if (existsSync(pidPath)) throw new Error(`${name} already has a PID file; run status/stop first.`);
	const fd = openSync(logPath, 'a', 0o600);
	const child = spawn(command, args, { cwd, env: { ...process.env, ...extraEnv }, detached: true, stdio: ['ignore', fd, fd] });
	closeSync(fd);
	child.on('error', () => {});
	child.unref();
	writeSecure(pidPath, `${child.pid}\n`);
	return child.pid;
}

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

async function waitForWorker() {
	for (let attempt = 0; attempt < 30; attempt++) {
		try { const response = await fetch('http://127.0.0.1:8787/health'); if (response.ok) return; } catch {}
		await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000));
	}
	throw new Error('Local Worker did not become healthy; inspect .discord-lab/worker.log.');
}

const action = process.argv[2];
if (action === 'setup') { setup(); }
else if (action === 'start') {
	const { env } = validate();
	mkdirSync(stateDir, { recursive: true, mode: 0o700 });
	const wrangler = ['wrangler', 'd1', 'migrations', 'apply', 'rustkore-discord-lab', '--local', '--config', 'integrations/discord/lab/wrangler.jsonc'];
	const migration = spawn('npx', wrangler, { cwd: root, stdio: 'inherit' });
	const migrationExit = await new Promise((resolveExit) => migration.on('exit', resolveExit));
	if (migrationExit !== 0) throw new Error('Local-only D1 migrations failed.');
	const workerPid = launch('worker', 'npx', ['wrangler', 'dev', '--local', '--test-scheduled', '--ip', '127.0.0.1', '--port', '8787', '--config', 'integrations/discord/lab/wrangler.jsonc'], root);
	try { await waitForWorker(); }
	catch (error) { stop('worker'); throw error; }
	const gatewayPid = launch('gateway', process.execPath, ['--env-file=../lab/.env', 'src/main.js'], gateway, { DISCORD_SYNC_WORKER_URL: 'http://127.0.0.1:8787', DISCORD_SYNC_STATE_PATH: `${stateDir}/gateway.sqlite` });
	console.log(`Local Worker PID ${workerPid}, Gateway PID ${gatewayPid}. Logs: ${stateDir}`);
	console.log('Run `npm run discord:lab -- scheduled` to invoke one local scheduled delivery cycle.');
}
else if (action === 'stop') { stop('gateway'); stop('worker'); console.log('Stopped local Discord lab processes.'); }
else if (action === 'status') { console.log(JSON.stringify({ workerPid: processId('worker'), gatewayPid: processId('gateway'), stateDir }, null, 2)); }
else if (action === 'scheduled') {
	if (!processId('worker')) throw new Error('Start the local lab first.');
	const response = await fetch('http://127.0.0.1:8787/cdn-cgi/local/scheduled?format=json');
	const result = await response.text();
	console.log(result);
	if (!response.ok) throw new Error(`Local scheduled invocation failed (${response.status}).`);
}
else { console.error('Usage: npm run discord:lab -- setup|start|scheduled|stop|status'); process.exitCode = 2; }
