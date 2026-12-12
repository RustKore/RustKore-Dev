#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import evaluation from '../docs/bot-ai-evaluation.json' with { type: 'json' };
import comparison from '../docs/bot-ai-model-comparison.json' with { type: 'json' };

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_CALLS = 20;
const MAX_NEURONS = 1_900;
const MAX_EVALUATION_CASES = 30;
const COMPARISON_CALLS_PER_MODEL = 6;
const COMPARISON_MAX_NEURONS = 1_662;
const MODEL_RESERVATIONS = { '@cf/openai/gpt-oss-20b': 95, '@cf/openai/gpt-oss-120b': 182 };
const PORT = Number(process.env.BOT_PILOT_PORT ?? '8788');
const BASE = `http://127.0.0.1:${PORT}`;
const pilotDir = resolve(root, '.bot-pilot');
const keyPath = resolve(pilotDir, 'ledger-key');
const envPath = resolve(pilotDir, 'pilot.env');
const comparisonContextsPath = resolve(pilotDir, 'comparison-contexts.json');
const configPath = resolve(root, 'wrangler.bot-pilot.jsonc');
const mode = process.argv[2];
const selectedModel = process.argv[3] ?? (mode === '--prepare-comparison' ? '@cf/openai/gpt-oss-20b' : undefined);
const isComparison = mode === '--comparison' || mode === '--prepare-comparison';
let pilotSecret;
let frozenComparisonContexts = [];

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
			'--var',
			`BOT_PILOT_MODEL:${selectedModel ?? '@cf/openai/gpt-oss-20b'}`,
			'--var',
			`BOT_PILOT_COMPARISON:${isComparison ? 'true' : 'false'}`,
			'--env-file',
			envPath,
		],
		{ cwd: root, stdio: 'ignore' },
	);
}

async function save(records, totals) {
	await mkdir(pilotDir, { recursive: true });
	const resultsPath = resolve(pilotDir, `results-${mode}-${new Date().toISOString().replaceAll(':', '-')}-${records.length}.json`);
	await writeFile(
		resultsPath,
		`${JSON.stringify({ model: selectedModel ?? '@cf/openai/gpt-oss-20b', phase: mode, prerequisites: { accountPlan: 'FREE', aggregateAiNeuronUsage: process.env.BOT_PILOT_AI_USAGE_REVIEWED, noChargePathVerified: true }, limits: mode === '--comparison' ? { maxCallsPerModel: COMPARISON_CALLS_PER_MODEL, maxReservedNeuronsPerModel: COMPARISON_CALLS_PER_MODEL * MODEL_RESERVATIONS[selectedModel], maxCallsTotal: MAX_CALLS, maxReservedNeuronsTotal: MAX_NEURONS } : { maxCalls: MAX_CALLS, maxReservedNeurons: MAX_NEURONS }, totals, records }, null, 2)}\n`,
		{
			mode: 0o600,
		},
	);
	return resultsPath;
}

if (!['--smoke', '--evaluation', '--comparison', '--prepare-comparison'].includes(mode))
	throw new Error('Choose --smoke, --evaluation, --comparison, or --prepare-comparison.');
if (mode === '--comparison' && !Object.hasOwn(MODEL_RESERVATIONS, selectedModel))
	throw new Error('Comparison requires exactly one supported model ID as the second argument.');
if (mode === '--prepare-comparison' && !Object.hasOwn(MODEL_RESERVATIONS, selectedModel))
	throw new Error('Preparation requires one supported comparison model to estimate its context envelope.');
if (!isComparison && selectedModel !== undefined) throw new Error('A model may be selected only for comparison.');

for (const [name, value] of [
	['BOT_PILOT_AUTHORIZED', 'YES'],
	['BOT_PILOT_ACCOUNT_PLAN', 'FREE'],
	['BOT_PILOT_NO_CHARGE_PATH_VERIFIED', 'YES'],
	['BOT_PILOT_WORKER_D1_HEADROOM_REVIEWED', 'YES'],
])
	requireGate(name, value);
const usageReview = process.env.BOT_PILOT_AI_USAGE_REVIEWED ?? '';
if (!['YES', 'UNKNOWN'].includes(usageReview) && !/^\d+(?:\.\d+)?$/.test(usageReview))
	throw new Error(
		'Refusing real inference: BOT_PILOT_AI_USAGE_REVIEWED must be YES, UNKNOWN, or the reviewed numeric account aggregate; UNKNOWN is never recorded as zero.',
	);
if (mode === '--evaluation') requireGate('BOT_PILOT_SMOKE_REVIEWED', 'YES');
if (mode === '--smoke' && process.env.BOT_PILOT_SMOKE_REVIEWED)
	throw new Error('Run --smoke before reviewing it; smoke acceptance is only valid for --evaluation.');

if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65_535) throw new Error('BOT_PILOT_PORT must be a valid unprivileged port.');
const pilotConfig = await readFile(configPath, 'utf8');
if (
	!/"ai"\s*:\s*\{\s*"binding"\s*:\s*"AI"\s*,\s*"remote"\s*:\s*true\s*\}/s.test(pilotConfig) ||
	/"gateway"\s*:|AI_GATEWAY|OPENAI_API_KEY|api\.openai\.com/i.test(pilotConfig)
)
	throw new Error(
		'Refusing real inference: pilot config must use only the direct native AI binding, without a gateway or commercial-provider route.',
	);
const pilotWorkerSource = await readFile(resolve(root, 'scripts/bot-pilot-worker.ts'), 'utf8');
if (!pilotWorkerSource.includes('new WorkersAiProvider(env.AI).infer(envelope)'))
	throw new Error('Refusing real inference: pilot worker no longer calls only the native Workers AI adapter.');
if (
	evaluation.cases.length > MAX_EVALUATION_CASES ||
	evaluation.limits.maxRealCalls !== MAX_CALLS ||
	evaluation.limits.maxReservedNeurons !== MAX_NEURONS
)
	throw new Error('Evaluation set exceeds the code-enforced pilot ceilings.');
if (isComparison) {
	const usage = Number(usageReview);
	if (
		comparison.cases.length !== COMPARISON_CALLS_PER_MODEL ||
		comparison.limits.maxCallsTotal !== 12 ||
		comparison.limits.maxReservedNeurons !== COMPARISON_MAX_NEURONS ||
		!Number.isFinite(usage) ||
		usage < 0 ||
		usage >= 10_000
	)
		throw new Error('Comparison manifest or reviewed aggregate does not satisfy the fixed safe ceilings.');
}

await mkdir(pilotDir, { recursive: true });
if (mode === '--smoke') {
	try {
		pilotSecret = (await readFile(keyPath, 'utf8')).trim();
	} catch (error) {
		if (error?.code !== 'ENOENT') throw error;
		pilotSecret = randomBytes(32).toString('hex');
		await writeFile(keyPath, `${pilotSecret}\n`, { flag: 'wx', mode: 0o600 });
	}
	if (!/^[0-9a-f]{64}$/.test(pilotSecret)) throw new Error('The local pilot ledger key is invalid; stop and review local pilot state.');
} else {
	pilotSecret = (await readFile(keyPath, 'utf8')).trim();
	if (!/^[0-9a-f]{64}$/.test(pilotSecret)) throw new Error('The local pilot ledger key is invalid; stop and review local pilot state.');
}
await writeFile(envPath, `BOT_LEDGER_HMAC_SECRET=${pilotSecret}\n`, { mode: 0o600 });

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
await run('npx', [
	'wrangler',
	'd1',
	'execute',
	'rustkore-bot-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-pilot',
	'--file',
	'scripts/bot-pilot-seed.sql',
]);

const server = spawnServer();
const records = [];
const totals = {
	inferenceCalls: 0,
	inferenceAvoided: 0,
	deterministicAnswers: 0,
	socialReplies: 0,
	offScopeReplies: 0,
	noEvidence: 0,
	protectedSkips: 0,
	providerFailures: 0,
	validationRejected: 0,
	uncertainReservations: 0,
	estimatedNeurons: 0,
	actualNeurons: 0,
	totalLatencyMs: 0,
	inferenceLatencyMs: 0,
};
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
	if (isComparison) {
		const status = await fetch(`${BASE}/pilot-status?caseId=pathfinding`).then((response) => response.json());
		const selectedCalls = selectedModel === '@cf/openai/gpt-oss-20b' ? status.comparison.gptOss20bCalls : status.comparison.gptOss120bCalls;
		const estimate = MODEL_RESERVATIONS[selectedModel];
		if (
			status.pilotCalls + COMPARISON_CALLS_PER_MODEL > MAX_CALLS ||
			status.pilotReservedOrUsedNeurons + COMPARISON_CALLS_PER_MODEL * estimate > MAX_NEURONS ||
			status.comparison.calls + COMPARISON_CALLS_PER_MODEL > 12 ||
			status.comparison.reservedOrUsedNeurons + COMPARISON_CALLS_PER_MODEL * estimate > COMPARISON_MAX_NEURONS ||
			selectedCalls > 0
		)
			throw new Error('Preserved cumulative or model-specific ceiling prevents this run. No inference was sent.');
		const preflight = await fetch(`${BASE}/comparison-preflight`).then((response) => response.json());
		if (
			preflight.cases?.length !== comparison.cases.length ||
			preflight.cases.some(
				(item, index) =>
					item.outcome !== 'inference' ||
					item.caseId !== comparison.cases[index].id ||
					!comparison.cases[index].expectedSourceIds.every((id) => item.evidence.some((evidence) => evidence.id.includes(id))) ||
					!item.contextHash ||
					item.inputConservativeTokenUpperBound > 4_000 ||
					item.maxOutputTokens !== 800 ||
					item.reasoningEffort !== 'low',
			)
		)
			throw new Error('Paired questions lack eligible, relevant evidence. No model calls were sent.');
		frozenComparisonContexts = preflight.cases.map(
			({
				caseId,
				outcome,
				evidenceMode,
				evidence,
				contextHash,
				messages,
				maxOutputTokens,
				reasoningEffort,
				inputBytes,
				inputConservativeTokenUpperBound,
			}) => ({
				caseId,
				outcome,
				evidenceMode,
				evidence,
				contextHash,
				messages,
				maxOutputTokens,
				reasoningEffort,
				inputBytes,
				inputConservativeTokenUpperBound,
			}),
		);
		try {
			const existing = JSON.parse(await readFile(comparisonContextsPath, 'utf8'));
			if (JSON.stringify(existing) !== JSON.stringify(frozenComparisonContexts))
				throw new Error('Frozen comparison contexts changed. Preserve the existing freeze and do not send any inference.');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
			await writeFile(comparisonContextsPath, `${JSON.stringify(frozenComparisonContexts, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		}
		if (mode === '--prepare-comparison') {
			process.stdout.write(`${JSON.stringify({ contexts: frozenComparisonContexts, contextsFile: comparisonContextsPath }, null, 2)}\n`);
			server.kill('SIGTERM');
			process.exit(0);
		}
	} else if (mode === '--smoke') {
		const status = await fetch(`${BASE}/pilot-status?caseId=pathfinding`).then((response) => response.json());
		if (status.exists) throw new Error('Pathfinding smoke case already exists in the local ledger. No inference was sent.');
		if (status.pilotCalls >= MAX_CALLS || status.pilotReservedOrUsedNeurons + 95 > MAX_NEURONS)
			throw new Error('Preserved cumulative pilot ceiling leaves no room for the smoke reservation. No inference was sent.');
	} else {
		const status = await fetch(`${BASE}/pilot-status?caseId=pathfinding`).then((response) => response.json());
		if (!status.smokeCompleted)
			throw new Error('A completed pathfinding smoke call is required before evaluation. No evaluation case was sent.');
		if (status.pilotCalls >= MAX_CALLS || status.pilotReservedOrUsedNeurons + 95 > MAX_NEURONS)
			throw new Error('Preserved cumulative pilot ceiling leaves no room for an evaluation reservation. No inference was sent.');
	}

	const cases =
		mode === '--comparison'
			? comparison.cases
			: mode === '--smoke'
				? evaluation.cases.filter((item) => item.id === 'pathfinding')
				: evaluation.cases.filter((item) => item.id !== 'pathfinding');
	if (cases.length !== (mode === '--comparison' ? COMPARISON_CALLS_PER_MODEL : mode === '--smoke' ? 1 : evaluation.cases.length - 1))
		throw new Error('The fixed pilot case set does not match the expected phase.');
	for (const item of cases) {
		const estimate = mode === '--comparison' ? MODEL_RESERVATIONS[selectedModel] : 95;
		if (
			totals.inferenceCalls >= (mode === '--comparison' ? COMPARISON_CALLS_PER_MODEL : MAX_CALLS) ||
			totals.estimatedNeurons + estimate > (mode === '--comparison' ? COMPARISON_CALLS_PER_MODEL * estimate : MAX_NEURONS)
		)
			break;
		let response;
		try {
			response = await fetch(`${BASE}/case`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					caseId: item.id,
					...(mode === '--comparison'
						? { contextHash: frozenComparisonContexts.find((entry) => entry.caseId === item.id)?.contextHash }
						: {}),
				}),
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
			totals.estimatedNeurons += estimate;
			totals.uncertainReservations++;
			resultsPath = await save(records, totals);
			throw new Error(`Pilot stopped at ${item.id}; the provider result may be uncertain. No retry was attempted. Results: ${resultsPath}`);
		}
		const result = await response.json().catch(() => ({ error: 'malformed pilot response', stop: true }));
		records.push({
			caseId: item.id,
			prompt: item.prompt,
			expected: item.expected ?? item.expectedFacts,
			expectedSourceIds: item.expectedSourceIds ?? item.sources,
			unsupportedConclusions: item.unsupportedConclusions,
			...result,
		});
		if (result.providerCalls === 1) {
			totals.inferenceCalls++;
			totals.estimatedNeurons += Number(result.estimatedNeurons ?? 95);
			totals.actualNeurons += Number(result.actualNeurons ?? 0);
			totals.inferenceLatencyMs += Number(result.inferenceMs ?? 0);
			if (result.outcome === 'inference_rejected' || result.outcome === 'answer_rejected') totals.providerFailures++;
			if (result.validation?.status === 'rejected') totals.validationRejected++;
		}
		if (result.uncertain === true || result.budgetSettlement === 'uncertain') totals.uncertainReservations++;
		if (result.providerCalls === 0) {
			totals.inferenceAvoided++;
			if (result.outcome === 'answer') totals.deterministicAnswers++;
			if (result.outcome === 'social') totals.socialReplies++;
			if (result.outcome === 'out_of_scope') totals.offScopeReplies++;
			if (result.outcome === 'no_evidence') totals.noEvidence++;
			if (result.outcome === 'protected_skip' || result.outcome === 'unavailable') totals.protectedSkips++;
		}
		totals.totalLatencyMs += Number(result.totalMs ?? 0);
		resultsPath = await save(records, totals);
		const qualityRejectionSettled =
			mode === '--comparison' &&
			result.providerCalls === 1 &&
			result.validation?.status === 'rejected' &&
			result.budgetSettlement === 'settled' &&
			(result.error === 'invalid_model_answer' || result.outcome === 'answer_rejected');
		if (
			(!response.ok && !qualityRejectionSettled) ||
			(result.stop === true && !qualityRejectionSettled) ||
			(result.outcome === 'inference_completed' &&
				(!Number.isSafeInteger(result.actualNeurons) ||
					result.actualNeurons > estimate ||
					totals.inferenceCalls > MAX_CALLS ||
					(mode === '--comparison'
						? totals.estimatedNeurons > COMPARISON_CALLS_PER_MODEL * estimate ||
							totals.actualNeurons > COMPARISON_CALLS_PER_MODEL * estimate
						: totals.estimatedNeurons > MAX_NEURONS || totals.actualNeurons > MAX_NEURONS)))
		) {
			throw new Error(`Pilot stopped on ${item.id}. Do not retry; review the local result file: ${resultsPath}`);
		}
	}
	if (mode === '--smoke' && totals.inferenceCalls !== 1)
		throw new Error(
			`Contract smoke must complete exactly one real inference before evaluation; observed ${totals.inferenceCalls}. Review ${resultsPath ?? 'the local pilot state'}.`,
		);
	if (mode === '--comparison' && totals.inferenceCalls !== COMPARISON_CALLS_PER_MODEL)
		throw new Error(
			`Comparison model did not produce six inference attempts; observed ${totals.inferenceCalls}. Review ${resultsPath ?? 'local pilot state'}.`,
		);
	process.stdout.write(
		`Pilot phase completed without exceeding code ceilings. Phase=${mode}; calls=${totals.inferenceCalls}; estimated=${totals.estimatedNeurons}; actual=${totals.actualNeurons}; aggregateAIUsage=${process.env.BOT_PILOT_AI_USAGE_REVIEWED}; file=${resultsPath}\n`,
	);
} finally {
	server.kill('SIGTERM');
}
