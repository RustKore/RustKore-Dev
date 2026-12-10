import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { syncWorkerBotToken } from './discord-lab-config.mjs';

test('lab startup shares only the existing bot token with the local Worker at owner-only permissions', () => {
	const directory = mkdtempSync(join(tmpdir(), 'rk-discord-lab-'));
	const workerVarsPath = join(directory, '.dev.vars'), gatewayEnvPath = join(directory, '.env');
	try {
		writeFileSync(workerVarsPath, 'M4_COMMENT_SYNC_ENABLED=true\nGITHUB_OAUTH_CLIENT_SECRET=\n');
		writeFileSync(gatewayEnvPath, 'DISCORD_BOT_TOKEN=local-test-token\n');
		syncWorkerBotToken(workerVarsPath, gatewayEnvPath);
		const vars = readFileSync(workerVarsPath, 'utf8');
		assert.match(vars, /DISCORD_BOT_TOKEN=local-test-token/);
		assert.match(vars, /GITHUB_OAUTH_CLIENT_SECRET=\n/);
		assert.equal(statSync(workerVarsPath).mode & 0o777, 0o600);
	} finally { rmSync(directory, { recursive: true, force: true }); }
});

test('lab startup rejects conflicting local Worker and Gateway bot tokens', () => {
	const directory = mkdtempSync(join(tmpdir(), 'rk-discord-lab-'));
	const workerVarsPath = join(directory, '.dev.vars'), gatewayEnvPath = join(directory, '.env');
	try {
		writeFileSync(workerVarsPath, 'DISCORD_BOT_TOKEN=old-local-token\n');
		writeFileSync(gatewayEnvPath, 'DISCORD_BOT_TOKEN=current-local-token\n');
		assert.throws(() => syncWorkerBotToken(workerVarsPath, gatewayEnvPath), /must match/);
	} finally { rmSync(directory, { recursive: true, force: true }); }
});
