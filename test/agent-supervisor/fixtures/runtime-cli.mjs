#!/usr/bin/env node
// Local process fixture for guardian regression tests. All paths are data.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.argv[2] === 'tool') {
	const tick = () => writeFileSync('tool-marker', `${process.pid}:${Date.now()}`);
	tick();
	setInterval(tick, 30);
} else if (readFileSync('mode', 'utf8') === 'background') {
	spawn(process.execPath, [fileURLToPath(import.meta.url), 'tool'], { stdio: 'ignore' }).unref();
	const poll = setInterval(() => {
		if (existsSync('tool-marker')) {
			clearInterval(poll);
			process.exit(0);
		}
	}, 20);
} else {
	console.log(JSON.stringify({ type: 'thread.started', thread_id: 'test' }));
	console.log(JSON.stringify({ type: 'turn.started' }));
	setInterval(() => {}, 1000);
}
