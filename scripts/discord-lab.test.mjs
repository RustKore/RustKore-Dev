import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

for (const action of ['setup', 'start', 'scheduled']) {
	test(`retired M4 lab refuses ${action}`, () => {
		const result = spawnSync(process.execPath, ['scripts/discord-lab.mjs', action], { encoding: 'utf8' });
		assert.equal(result.status, 2);
		assert.match(result.stderr, /M4 comment-sync lab is retired/);
	});
}
