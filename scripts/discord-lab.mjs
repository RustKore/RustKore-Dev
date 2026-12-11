import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { readEnv, syncWorkerBotToken } from './discord-lab-config.mjs';

const root = resolve(import.meta.dirname, '..');
const lab = resolve(root, 'integrations/discord/lab');
const gateway = resolve(root, 'integrations/discord/gateway');
const stateDir = resolve(root, '.discord-lab');
const varsPath = resolve(lab, '.dev.vars');
const gatewayEnvPath = resolve(lab, '.env');
const officialIds = new Set(['1578814293993066649', '1578604747609481287', '1578604882296840242', '1578605271092170822', '1578604606991372357']);

function writeSecure(path, value) {
	writeFileSync(path, value, { mode: 0o600, flag: 'wx' });
}

function persistConfig(path, config) {
	writeFileSync(path, Object.entries(config).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { mode: 0o600 });
}

async function setup() {
	mkdirSync(stateDir, { recursive: true, mode: 0o700 });
	const vars = existsSync(varsPath) ? readEnv(varsPath) : {};
	for (const [key,value] of Object.entries(readEnv(resolve(lab,'.dev.vars.example')))) if (!(key in vars)) vars[key]=value;
	if (!vars.DISCORD_SYNC_HMAC_SECRET) vars.DISCORD_SYNC_HMAC_SECRET=randomBytes(32).toString('hex');
	vars.M4_ARCHITECTURE_COMMANDS_ENABLED='true';
	vars.DISCORD_EVENT_DELIVERY_ENABLED='true';
	const gatewayVars = existsSync(gatewayEnvPath) ? readEnv(gatewayEnvPath) : {};
	for (const [key,value] of Object.entries(readEnv(resolve(lab,'.env.example')))) if (!(key in gatewayVars)) gatewayVars[key]=value;
	gatewayVars.M4_ARCHITECTURE_COMMANDS_ENABLED='true';
	gatewayVars.DISCORD_SYNC_HMAC_SECRET=vars.DISCORD_SYNC_HMAC_SECRET;
	if (vars.DISCORD_APPLICATION_ID) gatewayVars.DISCORD_APPLICATION_ID=vars.DISCORD_APPLICATION_ID;
	if (vars.DISCORD_BOT_TOKEN) gatewayVars.DISCORD_BOT_TOKEN=vars.DISCORD_BOT_TOKEN;
	if (vars.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID && gatewayVars.DISCORD_BOT_TOKEN) {
		const response=await fetch(`https://discord.com/api/v10/channels/${vars.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID}`,{headers:{authorization:`Bot ${gatewayVars.DISCORD_BOT_TOKEN}`,accept:'application/json'}});
		if (!response.ok) throw new Error('Could not verify the configured private test forum with the existing bot.');
		const channel=await response.json();
		if (channel.id!==vars.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID || !/^\d{17,20}$/.test(channel.guild_id??'')) throw new Error('The configured test destination is not a Discord channel in a guild.');
		for (const key of ['DISCORD_GUILD_ID','M4_ARCHITECTURE_GUILD_ID']) if (vars[key] && vars[key]!==channel.guild_id) throw new Error(`Configured ${key} does not match the private test forum.`);
		vars.DISCORD_GUILD_ID=channel.guild_id; vars.M4_ARCHITECTURE_GUILD_ID=channel.guild_id; gatewayVars.M4_ARCHITECTURE_GUILD_ID=channel.guild_id;
	}
	persistConfig(varsPath,vars); persistConfig(gatewayEnvPath,gatewayVars);
	console.log(`Updated local-only lab configuration under ${lab}; the existing bot, HMAC key, application ID, and guild were reused without printing values.`);
}

function validate() {
	syncWorkerBotToken(varsPath, gatewayEnvPath);
	const vars = readEnv(varsPath), env = readEnv(gatewayEnvPath);
	if (!vars.DISCORD_SYNC_HMAC_SECRET || vars.DISCORD_SYNC_HMAC_SECRET !== env.DISCORD_SYNC_HMAC_SECRET || Buffer.byteLength(vars.DISCORD_SYNC_HMAC_SECRET) < 32) throw new Error('Worker and Gateway need the same independent HMAC secret of at least 32 bytes.');
	if (env.M4_COMMENT_SYNC_ENABLED !== 'true' || vars.M4_COMMENT_SYNC_ENABLED !== 'true' || env.M4_ARCHITECTURE_COMMANDS_ENABLED !== 'true' || vars.M4_ARCHITECTURE_COMMANDS_ENABLED !== 'true' || vars.PRIVACY_TREATMENT_ENABLED !== 'false') throw new Error('The local lab must enable M4 only, while privacy treatment remains disabled.');
	if (vars.DISCORD_EVENT_DELIVERY_ENABLED !== 'true') throw new Error('The isolated local lab must enable M3 so public proposals create topics through the normal outbox.');
	if (env.DISCORD_SYNC_WORKER_URL !== 'http://127.0.0.1:8787') throw new Error('Gateway may connect only to the loopback lab Worker.');
	if (vars.DISCORD_OAUTH_CALLBACK_URL !== 'http://127.0.0.1:8787/auth/discord/callback' || vars.GITHUB_OAUTH_CALLBACK_URL !== 'http://127.0.0.1:8787/auth/callback') throw new Error('OAuth callbacks must be the lab loopback URLs.');
	if (!/^\d{17,20}$/.test(vars.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID ?? '') || officialIds.has(vars.DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID))
		throw new Error('DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID must identify a non-production test destination.');
	if (!/^\d{17,20}$/.test(vars.DISCORD_APPLICATION_ID ?? '')) throw new Error('DISCORD_APPLICATION_ID must identify the configured bot application.');
	if (!/^\d{17,20}$/.test(vars.M4_ARCHITECTURE_GUILD_ID ?? '') || vars.M4_ARCHITECTURE_GUILD_ID !== vars.DISCORD_GUILD_ID || env.M4_ARCHITECTURE_GUILD_ID !== vars.M4_ARCHITECTURE_GUILD_ID) throw new Error('The Worker and Gateway must use the guild verified from the configured private forum.');
	for (const key of ['DISCORD_TASKS_FORUM_CHANNEL_ID','DISCORD_ISSUES_FORUM_CHANNEL_ID','DISCORD_RELEASES_CHANNEL_ID']) if (vars[key]) throw new Error(`${key} is outside the M4.3 test scope; the lab accepts only the private discussions forum.`);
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
if (action === 'setup') { await setup(); }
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
