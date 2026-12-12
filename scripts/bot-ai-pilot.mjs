#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import evaluation from '../docs/bot-ai-evaluation.json' with { type: 'json' };

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_CALLS = 20;
const MAX_NEURONS = 1_900;
const PORT = Number(process.env.BOT_PILOT_PORT ?? '8788');
const BASE = `http://127.0.0.1:${PORT}`;
const resultsPath = resolve(root, '.bot-pilot', `results-${new Date().toISOString().replaceAll(':', '-')}.json`);

function requireGate(name, expected) {
	if (process.env[name] !== expected)
		throw new Error(`Refusing real inference: set ${name}=${expected} only after reviewing the pilot prerequisites.`);
}

function run(command, args, options = {}) {
	return new Promise((resolvePromise, reject) => {
		const child = spawn(command, args, { cwd: root, stdio: 'ignore', ...options });
		child.once('error', reject);
		child.once('exit', (code) => (code === 0 ? resolvePromise(undefined) : reject(new Error(`${command} failed with exit ${code}`))));
	});
}

function spawnServer() {
	return spawn(
		'npx',
		[
			'wrangler',
			'dev',
			'--config',
			'wrangler.bot-pilot.jsonc',
			'--ip',
			'127.0.0.1',
			'--port',
			String(PORT),
			'--persist-to',
			'.wrangler/bot-pilot',
			'--var',
			'BOT_PILOT_ENABLED:true',
		],
		{ cwd: root, stdio: 'ignore' },
	);
}

async function save(records, totals) {
	await mkdir(resolve(root, '.bot-pilot'), { recursive: true });
	await writeFile(
		resultsPath,
		`${JSON.stringify({ model: '@cf/openai/gpt-oss-20b', limits: { maxCalls: MAX_CALLS, maxReservedNeurons: MAX_NEURONS }, totals, records }, null, 2)}\n`,
		{
			mode: 0o600,
		},
	);
	return resultsPath;
}

for (const [name, value] of [
	['BOT_PILOT_AUTHORIZED', 'YES'],
	['BOT_PILOT_ACCOUNT_PLAN', 'FREE'],
	['BOT_PILOT_AI_USAGE_REVIEWED', 'YES'],
	['BOT_PILOT_WORKER_D1_HEADROOM_REVIEWED', 'YES'],
])
	requireGate(name, value);

if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65_535) throw new Error('BOT_PILOT_PORT must be a valid unprivileged port.');
if (
	evaluation.cases.length > MAX_CALLS ||
	evaluation.limits.maxRealCalls !== MAX_CALLS ||
	evaluation.limits.maxReservedNeurons !== MAX_NEURONS
)
	throw new Error('Evaluation set exceeds the code-enforced pilot ceilings.');

// This applies migrations only to the disposable local D1 binding in the dedicated pilot config.
await run('npx', [
	'wrangler',
	'd1',
	'migrations',
	'apply',
	'rustkore-bot-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-pilot',
]);

const server = spawnServer();
const records = [];
const totals = { inferenceCalls: 0, inferenceAvoided: 0, estimatedNeurons: 0, actualNeurons: 0, uncertainReservations: 0 };
const started = Date.now();
let resultsPath;
try {
	let ready = false;
	while (Date.now() - started < 30_000) {
		if (server.exitCode !== null) throw new Error('Local pilot Worker failed to start; no case was submitted.');
		try {
			const health = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1_000) });
			if (health.ok && (await health.json()).status === 'ok') {
				ready = true;
				break;
			}
		} catch {
			// Startup poll only; this is not a provider request and has no retry side effect.
		}
		await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
	}
	if (!ready) throw new Error('Local pilot Worker did not become ready within 30 seconds.');

	for (const item of evaluation.cases) {
		if (totals.inferenceCalls >= MAX_CALLS || totals.estimatedNeurons + 95 > MAX_NEURONS) break;
		let response;
		try {
			response = await fetch(`${BASE}/case`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ caseId: item.id }),
				signal: AbortSignal.timeout(25_000),
			});
		} catch (error) {
			records.push({
				caseId: item.id,
				expected: item.expected,
				outcome: 'uncertain_transport',
				error: error instanceof Error ? error.name : 'unknown',
			});
			totals.inferenceCalls++;
			totals.estimatedNeurons += 95;
			totals.uncertainReservations++;
			resultsPath = await save(records, totals);
			throw new Error(`Pilot stopped at ${item.id}; the provider result may be uncertain. No retry was attempted. Results: ${resultsPath}`);
		}
		const result = await response.json().catch(() => ({ error: 'malformed pilot response', stop: true }));
		records.push({ caseId: item.id, prompt: item.prompt, expected: item.expected, ...result });
		if (result.providerCalls === 1) {
			totals.inferenceCalls++;
			totals.estimatedNeurons += Number(result.estimatedNeurons ?? 95);
			totals.actualNeurons += Number(result.actualNeurons ?? 0);
		}
		if (result.uncertain === true) totals.uncertainReservations++;
		if (result.providerCalls !== 1) {
			totals.inferenceAvoided++;
		}
		resultsPath = await save(records, totals);
		if (
			!response.ok ||
			result.stop === true ||
			(result.outcome === 'inference_completed' &&
				(!Number.isSafeInteger(result.actualNeurons) ||
					result.actualNeurons > 95 ||
					totals.inferenceCalls > MAX_CALLS ||
					totals.estimatedNeurons > MAX_NEURONS ||
					totals.actualNeurons > MAX_NEURONS))
		) {
			throw new Error(`Pilot stopped on ${item.id}. Do not retry; review the local result file: ${resultsPath}`);
		}
	}
	process.stdout.write(
		`Pilot completed without exceeding code ceilings. Calls=${totals.inferenceCalls}; estimated=${totals.estimatedNeurons}; actual=${totals.actualNeurons}; file=${resultsPath}\n`,
	);
} finally {
	server.kill('SIGTERM');
}
