import { chmodSync, readFileSync, writeFileSync } from 'node:fs';

export function readEnv(path) {
	return Object.fromEntries(readFileSync(path, 'utf8').split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => {
		const index = line.indexOf('=');
		if (index < 1) throw new Error(`Invalid environment line in ${path}`);
		return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
	}));
}

export function syncWorkerBotToken(workerVarsPath, gatewayEnvPath) {
	const vars = readEnv(workerVarsPath), env = readEnv(gatewayEnvPath);
	if (!env.DISCORD_BOT_TOKEN) throw new Error('Set the development bot token in integrations/discord/lab/.env.');
	if (vars.DISCORD_BOT_TOKEN && vars.DISCORD_BOT_TOKEN !== env.DISCORD_BOT_TOKEN) throw new Error('Worker and Gateway local bot tokens must match.');
	vars.DISCORD_BOT_TOKEN = env.DISCORD_BOT_TOKEN;
	writeFileSync(workerVarsPath, Object.entries(vars).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { mode: 0o600 });
	chmodSync(workerVarsPath, 0o600);
}
