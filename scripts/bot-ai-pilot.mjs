#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import evaluation from '../docs/bot-ai-evaluation.json' with { type: 'json' };
import comparison from '../docs/bot-ai-model-comparison.json' with { type: 'json' };
import finalEvaluation from '../docs/bot-ai-final-evaluation-v3.json' with { type: 'json' };
import m7Corpus from '../docs/bot-m7-conversation-corpus.json' with { type: 'json' };

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_CALLS = 20;
const MAX_NEURONS = 1_900;
const MAX_EVALUATION_CASES = 30;
const BOT_M7_MAX_CALLS = 12;
const BOT_M7_MAX_NEURONS = 1_140;
const BOT_M7_MODEL = '@cf/openai/gpt-oss-20b';
const BOT_M7_FREE_NEURON_LIMIT = 10_000;
const BOT_M7_SAFETY_MARGIN = 2_000;
const COMPARISON_CALLS_PER_MODEL = 6;
const COMPARISON_MAX_NEURONS = 1_662;
const MODEL_RESERVATIONS = { '@cf/openai/gpt-oss-20b': 95, '@cf/openai/gpt-oss-120b': 182 };
const PORT = Number(process.env.BOT_PILOT_PORT ?? '8788');
const BASE = `http://127.0.0.1:${PORT}`;
const pilotDir = resolve(root, '.bot-pilot');
const keyPath = resolve(pilotDir, 'ledger-key');
const envPath = resolve(pilotDir, 'pilot.env');
const comparisonContextsPath = resolve(pilotDir, 'comparison-contexts.json');
const finalContextsPath = resolve(root, finalEvaluation.contextsFile);
const botM7FreezePath = resolve(pilotDir, 'bot-m7-preflight-v7.json');
const configPath = resolve(root, 'wrangler.bot-pilot.jsonc');
const mode = process.argv[2];
const isM7Preparation = mode === '--m7-prepare';
const isM7Evaluation = mode === '--m7-evaluation';
const isM7 = isM7Preparation || isM7Evaluation;
const m7ResumeName = isM7Evaluation ? process.argv[3] : undefined;
const isFinalEvaluation = mode === '--final-evaluation' || mode === '--prepare-final-evaluation';
const selectedModel = isM7
	? '@cf/openai/gpt-oss-20b'
	: (process.argv[3] ?? (mode === '--prepare-comparison' || isFinalEvaluation ? '@cf/openai/gpt-oss-20b' : undefined));
const isComparison = mode === '--comparison' || mode === '--prepare-comparison';
let pilotSecret;
let frozenComparisonContexts = [];
let frozenFinalContexts = [];

function digest(value) {
	return createHash('sha256').update(value).digest('hex');
}

function snapshotDigest(contexts) {
	const stableContexts = contexts.map((item) => {
		const { elapsedMs: _caseElapsedMs, ...stableItem } = item;
		const metrics = item.retrievalMetrics;
		return {
			...stableItem,
			retrievalMetrics: metrics ? Object.fromEntries(Object.entries(metrics).filter(([key]) => key !== 'elapsedMs')) : metrics,
		};
	});
	return digest(JSON.stringify(stableContexts));
}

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
			`BOT_PILOT_M7_ENABLED:${isM7 ? 'true' : 'false'}`,
			'--var',
			`BOT_PILOT_MODEL:${selectedModel ?? '@cf/openai/gpt-oss-20b'}`,
			'--var',
			`BOT_PILOT_COMPARISON:${isComparison ? 'true' : 'false'}`,
			'--var',
			`BOT_PILOT_FINAL_EVALUATION:${isFinalEvaluation ? 'true' : 'false'}`,
			'--env-file',
			envPath,
		],
		{ cwd: root, stdio: 'ignore' },
	);
}

async function save(records, totals) {
	await mkdir(pilotDir, { recursive: true });
	const resultsPath = resolve(pilotDir, `results-${mode}-${new Date().toISOString().replaceAll(':', '-')}-${records.length}.json`);
	const prerequisites = isM7
		? {
				accountPlan: process.env.BOT_PILOT_ACCOUNT_PLAN,
				aggregateAiNeuronUsage: process.env.BOT_PILOT_AI_USAGE_REVIEWED,
				noChargePathVerified: process.env.BOT_PILOT_NO_CHARGE_PATH_VERIFIED === 'YES',
				verifiedAt: process.env.BOT_PILOT_FINANCIAL_REVIEWED_AT ?? null,
			}
		: { accountPlan: 'FREE', aggregateAiNeuronUsage: process.env.BOT_PILOT_AI_USAGE_REVIEWED, noChargePathVerified: true };
	const limits = isM7
		? { maxCalls: BOT_M7_MAX_CALLS, maxReservedNeurons: BOT_M7_MAX_NEURONS, model: BOT_M7_MODEL }
		: mode === '--final-evaluation'
			? { maxCalls: 5, maxReservedNeurons: 475, maxCallsTotal: MAX_CALLS, maxReservedNeuronsTotal: MAX_NEURONS }
			: mode === '--comparison'
				? {
						maxCallsPerModel: COMPARISON_CALLS_PER_MODEL,
						maxReservedNeuronsPerModel: COMPARISON_CALLS_PER_MODEL * MODEL_RESERVATIONS[selectedModel],
						maxCallsTotal: MAX_CALLS,
						maxReservedNeuronsTotal: MAX_NEURONS,
					}
				: { maxCalls: MAX_CALLS, maxReservedNeurons: MAX_NEURONS };
	await writeFile(
		resultsPath,
		`${JSON.stringify({ model: selectedModel ?? '@cf/openai/gpt-oss-20b', phase: mode, prerequisites, limits, totals, records }, null, 2)}\n`,
		{
			mode: 0o600,
		},
	);
	return resultsPath;
}

if (
	![
		'--smoke',
		'--evaluation',
		'--comparison',
		'--prepare-comparison',
		'--final-evaluation',
		'--prepare-final-evaluation',
		'--m7-prepare',
		'--m7-evaluation',
	].includes(mode)
)
	throw new Error('Choose a supported pilot mode, including --m7-prepare or --m7-evaluation.');
if (mode === '--comparison' && !Object.hasOwn(MODEL_RESERVATIONS, selectedModel))
	throw new Error('Comparison requires exactly one supported model ID as the second argument.');
if (mode === '--prepare-comparison' && !Object.hasOwn(MODEL_RESERVATIONS, selectedModel))
	throw new Error('Preparation requires one supported comparison model to estimate its context envelope.');
if (!isComparison && !isFinalEvaluation && !isM7 && selectedModel !== undefined)
	throw new Error('A model may be selected only for comparison.');
if (isFinalEvaluation && selectedModel !== finalEvaluation.model) throw new Error('Final evaluation is fixed to GPT-OSS-20B.');

if (!isM7Preparation) {
	for (const [name, value] of [
		['BOT_PILOT_AUTHORIZED', 'YES'],
		['BOT_PILOT_ACCOUNT_PLAN', 'FREE'],
		['BOT_PILOT_NO_CHARGE_PATH_VERIFIED', 'YES'],
		['BOT_PILOT_WORKER_D1_HEADROOM_REVIEWED', 'YES'],
	])
		requireGate(name, value);
}
const usageReview = process.env.BOT_PILOT_AI_USAGE_REVIEWED ?? '';
if (!isM7Preparation && !['YES', 'UNKNOWN'].includes(usageReview) && !/^\d+(?:\.\d+)?$/.test(usageReview))
	throw new Error(
		'Refusing real inference: BOT_PILOT_AI_USAGE_REVIEWED must be YES, UNKNOWN, or the reviewed numeric account aggregate; UNKNOWN is never recorded as zero.',
	);
if (isM7Evaluation) {
	requireGate('BOT_PILOT_M7_AUTHORIZED', 'YES');
	if (
		selectedModel !== BOT_M7_MODEL ||
		!/^\d+(?:\.\d+)?$/.test(usageReview) ||
		Number(usageReview) + BOT_M7_MAX_NEURONS + BOT_M7_SAFETY_MARGIN > BOT_M7_FREE_NEURON_LIMIT
	)
		throw new Error(
			'Refusing BOT-M7 inference: fixed model, fresh numeric usage, 1,140-Neuron reserve, and Free-plan margin are required.',
		);
}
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
if (isM7) {
	const gatewaySource = await readFile(resolve(root, 'src/bot/gateway.ts'), 'utf8');
	if (
		!pilotWorkerSource.includes('handleGatewayBotMessage') ||
		!gatewaySource.includes('new WorkersAiSelector(env.AI).select(envelope, admittedEvidence)') ||
		!gatewaySource.includes('composeSelectedEvidence(result.selection, admittedEvidence, locale)') ||
		!gatewaySource.includes('options.inferenceCaps')
	)
		throw new Error('Refusing BOT-M7 inference: pilot must invoke the production selector, validator, composer, and capped ledger path.');
} else if (!pilotWorkerSource.includes('new WorkersAiProvider(env.AI).infer(envelope)')) {
	throw new Error('Refusing real inference: pilot worker no longer calls only the native Workers AI adapter.');
}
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
if (
	isFinalEvaluation &&
	(finalEvaluation.cases.length !== 5 ||
		finalEvaluation.limits.maxRealCalls !== 5 ||
		finalEvaluation.limits.maxEstimatedNeurons !== 475 ||
		finalEvaluation.limits.cumulativeMaxRealCalls !== MAX_CALLS ||
		finalEvaluation.limits.cumulativeMaxEstimatedNeurons !== MAX_NEURONS ||
		finalEvaluation.model !== '@cf/openai/gpt-oss-20b' ||
		selectedModel !== '@cf/openai/gpt-oss-20b' ||
		MODEL_RESERVATIONS[selectedModel] !== 95)
)
	throw new Error('Final evaluation manifest or model reservation does not satisfy its fixed ceilings.');
if (m7ResumeName && (!/^results---m7-evaluation-[\wT.:-]+-\d+\.json$/.test(m7ResumeName) || m7ResumeName.includes('..')))
	throw new Error('BOT-M7 resume requires the exact basename of a preserved local M7 result file.');
if (mode === '--final-evaluation') {
	requireGate('BOT_PILOT_FINAL_SNAPSHOT_REVIEWED', 'YES');
	requireGate('BOT_PILOT_FINAL_CASES_REVIEWED', 'YES');
	if (
		!Number.isFinite(Number(usageReview)) ||
		Number(usageReview) < 0 ||
		Number(usageReview) + finalEvaluation.limits.maxEstimatedNeurons >= 10_000
	)
		throw new Error(
			'Refusing final evaluation: a fresh numeric daily account usage review with room for the full reservation is required.',
		);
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
	gatewayRoundTripMs: 0,
};
function addM7Result(totals, result, gatewayRoundTripMs) {
	if (result.providerCalls === 1) {
		totals.inferenceCalls++;
		totals.estimatedNeurons += Number(result.estimatedNeurons ?? 95);
		totals.actualNeurons += Number(result.actualNeurons ?? 0);
		totals.inferenceLatencyMs += Number(result.inferenceMs ?? 0);
		if (result.selectionWasValid !== true || result.response?.status !== 'answer') totals.providerFailures++;
		if (result.selectionWasValid === false) totals.validationRejected++;
		const usageUncertain = result.budgetSettlement
			? result.budgetSettlement === 'uncertain'
			: result.actualNeurons === null || result.selectionWasValid !== true;
		if (usageUncertain) totals.uncertainReservations++;
	} else if (result.providerCalls === 0) {
		totals.inferenceAvoided++;
	}
	if (result.response?.status === 'answer' && result.providerCalls === 0) totals.deterministicAnswers++;
	if (result.response?.status === 'social') totals.socialReplies++;
	if (result.response?.status === 'out_of_scope') totals.offScopeReplies++;
	if (result.response?.status === 'no_evidence') totals.noEvidence++;
	if (result.response?.status === 'protected') totals.protectedSkips++;
	totals.totalLatencyMs += gatewayRoundTripMs;
	totals.gatewayRoundTripMs += gatewayRoundTripMs;
}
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
	if (isM7) {
		const preflightResponse = await fetch(`${BASE}/m7-preflight`, { signal: AbortSignal.timeout(15_000) });
		if (!preflightResponse.ok) throw new Error('BOT-M7 local preflight failed before inference.');
		const preflight = await preflightResponse.json();
		if (
			preflight.version !== m7Corpus.version ||
			preflight.model !== BOT_M7_MODEL ||
			preflight.cases?.length !== m7Corpus.cases.length ||
			preflight.callCeiling !== BOT_M7_MAX_CALLS ||
			preflight.neuronCeiling !== BOT_M7_MAX_NEURONS ||
			preflight.cases.some((item, index) => item.caseId !== m7Corpus.cases[index].id)
		)
			throw new Error('BOT-M7 preflight differs from the frozen 23-case manifest.');
		frozenFinalContexts = preflight.cases.map((item, index) => ({
			...item,
			mode: m7Corpus.cases[index].mode,
			expected: m7Corpus.cases[index].expected,
			expectedSources: m7Corpus.cases[index].sources ?? [],
			mustNotClaim: m7Corpus.cases[index].mustNotClaim ?? [],
			rubric: m7Corpus.rubric,
			dataOrigin: item.candidates?.some((entry) => entry.source.type === 'architecture')
				? 'synthetic_local_D1_C4_fixture_plus_pinned_public_repository_index; not production snapshot'
				: 'pinned_public_repository_index_and_local_dynamic sources; no production operational reads',
		}));
		const snapshotHash = snapshotDigest(frozenFinalContexts);
		if (isM7Preparation) {
			const snapshot = {
				version: m7Corpus.version,
				createdAt: new Date().toISOString(),
				model: BOT_M7_MODEL,
				policyVersion: 2,
				corpus: 'docs/bot-m7-conversation-corpus.json',
				contextsSha256: snapshotHash,
				limits: { maxCalls: BOT_M7_MAX_CALLS, maxEstimatedNeurons: BOT_M7_MAX_NEURONS },
				cases: frozenFinalContexts,
			};
			await writeFile(botM7FreezePath, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
			process.stdout.write(
				`${JSON.stringify({ snapshot: botM7FreezePath, contextsSha256: snapshotHash, totalCases: m7Corpus.cases.length, modelEligibleCases: preflight.callsRequiredByModes, maxCalls: BOT_M7_MAX_CALLS, maxEstimatedNeurons: BOT_M7_MAX_NEURONS }, null, 2)}\n`,
			);
			server.kill('SIGTERM');
			process.exit(0);
		}
		const snapshot = JSON.parse(await readFile(botM7FreezePath, 'utf8'));
		if (snapshot.version !== m7Corpus.version || snapshot.contextsSha256 !== snapshotHash || snapshot.cases.length !== 23)
			throw new Error('Frozen BOT-M7 questions/evidence changed. Preserve the snapshot and do not send inference.');
		const financialReviewedAt = Date.parse(process.env.BOT_PILOT_FINANCIAL_REVIEWED_AT ?? '');
		if (!Number.isFinite(financialReviewedAt) || Date.now() - financialReviewedAt > 10 * 60_000 || financialReviewedAt > Date.now())
			throw new Error('Refusing BOT-M7 inference: account plan and aggregate usage review must be refreshed within 10 minutes.');
		const statusResponse = await fetch(`${BASE}/m7-status`, { signal: AbortSignal.timeout(5_000) });
		if (!statusResponse.ok) throw new Error('BOT-M7 ledger status could not be read; no inference was sent.');
		const status = await statusResponse.json();
		let resumeRecords = [];
		if (m7ResumeName) {
			const previous = JSON.parse(await readFile(resolve(pilotDir, m7ResumeName), 'utf8'));
			if (
				previous.phase !== '--m7-evaluation' ||
				previous.model !== BOT_M7_MODEL ||
				previous.records?.length < 1 ||
				previous.records.length >= frozenFinalContexts.length
			)
				throw new Error('Preserved BOT-M7 result is not a resumable prefix.');
			resumeRecords = previous.records;
			for (const [index, record] of resumeRecords.entries()) {
				const frozen = frozenFinalContexts[index];
				if (
					record.caseId !== frozen.caseId ||
					record.prompt !== frozen.prompt ||
					record.contextHash !== frozen.contextHash ||
					record.result?.caseId !== frozen.caseId ||
					![0, 1].includes(record.result?.providerCalls) ||
					(record.result.providerCalls === 1 &&
						(!Number.isSafeInteger(record.result.actualNeurons) ||
							record.result.actualNeurons < 0 ||
							record.result.actualNeurons > 95 ||
							record.result.providerModel !== BOT_M7_MODEL))
				)
					throw new Error(`Preserved BOT-M7 prefix differs at case ${index + 1}; do not retry or alter the snapshot.`);
			}
		} else if (status.calls !== 0 || status.reservedOrUsedNeurons !== 0) {
			throw new Error('BOT-M7 ledger already contains calls; use the explicit resume path, never reset it.');
		}
		const priorTotals = { ...totals };
		for (const record of resumeRecords) addM7Result(priorTotals, record.result, Number(record.gatewayRoundTripMs ?? 0));
		const expectedLedgerNeurons = resumeRecords.reduce((sum, record) => {
			if (record.result.providerCalls !== 1) return sum;
			const unsettled = record.result.budgetSettlement
				? record.result.budgetSettlement === 'uncertain'
				: record.result.actualNeurons === null || record.result.selectionWasValid !== true;
			return sum + Number(unsettled ? (record.result.estimatedNeurons ?? 95) : record.result.actualNeurons);
		}, 0);
		const remainingCalls = Math.max(0, BOT_M7_MAX_CALLS - priorTotals.inferenceCalls);
		const remainingReserve = remainingCalls * 95;
		if (
			status.calls !== priorTotals.inferenceCalls ||
			status.reservedOrUsedNeurons !== expectedLedgerNeurons ||
			status.providerLimited ||
			status.uncertainOrActive !== priorTotals.uncertainReservations ||
			status.dailyLedger.providerLimited ||
			status.dailyLedger.availableNeurons < remainingReserve ||
			Number(usageReview) + remainingReserve + BOT_M7_SAFETY_MARGIN > BOT_M7_FREE_NEURON_LIMIT ||
			priorTotals.inferenceCalls > BOT_M7_MAX_CALLS ||
			priorTotals.estimatedNeurons > BOT_M7_MAX_NEURONS
		)
			throw new Error('Preserved daily or BOT-M7 ledger state does not leave the authorized reserve. No inference was sent.');
		if (
			await readFile(botM7FreezePath, 'utf8').then(
				() => false,
				(error) => error?.code === 'ENOENT',
			)
		)
			throw new Error('The frozen BOT-M7 preflight is missing. No inference was sent.');
		const eligibleCases = frozenFinalContexts.filter(
			(item) => item.route === 'hybrid_selection' && item.caseId !== 'invalid-selection',
		).length;
		if (eligibleCases > BOT_M7_MAX_CALLS) throw new Error('Frozen corpus exceeds the 12-call ceiling. No inference was sent.');
		const resultRecords = [...resumeRecords];
		Object.assign(totals, priorTotals);
		for (const [index, item] of frozenFinalContexts.entries()) {
			if (index < resumeRecords.length) continue;
			const requestBody = { caseId: item.caseId, contextHash: item.contextHash };
			const caseStarted = performance.now();
			let response;
			try {
				response = await fetch(`${BASE}/m7-case`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(requestBody),
					signal: AbortSignal.timeout(30_000),
				});
			} catch (error) {
				const uncertain = {
					caseId: item.caseId,
					prompt: item.prompt,
					outcome: 'uncertain_transport',
					error: error instanceof Error ? error.name : 'unknown',
				};
				resultRecords.push(uncertain);
				totals.inferenceCalls++;
				totals.estimatedNeurons += 95;
				totals.uncertainReservations++;
				resultsPath = await save(resultRecords, totals);
				throw new Error(`BOT-M7 stopped at ${item.caseId}; do not retry. Review ${resultsPath}`);
			}
			const result = await response.json().catch(() => ({ error: 'malformed local Worker result', stop: true }));
			const gatewayRoundTripMs = performance.now() - caseStarted;
			const record = {
				...item,
				sequence: index + 1,
				gatewayRoundTripMs,
				result,
				selectionCorrectness: 'requires human rubric review; structural validity is not factual quality',
			};
			resultRecords.push(record);
			addM7Result(totals, result, gatewayRoundTripMs);
			resultsPath = await save(resultRecords, totals);
			const postflightResponse = await fetch(`${BASE}/m7-status`, { signal: AbortSignal.timeout(5_000) });
			if (!postflightResponse.ok) throw new Error('BOT-M7 postflight ledger read failed; stop without retry.');
			const postflight = await postflightResponse.json();
			const safeRejectedSelection =
				!response.ok &&
				result.providerCalls === 1 &&
				result.selectionWasValid === false &&
				result.selectionAccepted === null &&
				Number.isSafeInteger(result.actualNeurons) &&
				result.budgetSettlement === 'settled' &&
				result.actualNeurons <= 95 &&
				result.response?.status === 'rejected' &&
				!postflight.providerLimited;
			if (
				(!response.ok && !safeRejectedSelection) ||
				result.providerCalls > 1 ||
				postflight.calls > BOT_M7_MAX_CALLS ||
				postflight.reservedOrUsedNeurons > BOT_M7_MAX_NEURONS ||
				postflight.dailyLedger.providerLimited ||
				postflight.uncertainOrActive !== totals.uncertainReservations ||
				(result.providerCalls === 1 && result.actualNeurons === null)
			)
				throw new Error(`BOT-M7 stopped on ${item.caseId}. Do not retry; review ${resultsPath}`);
		}
		if (totals.inferenceCalls > BOT_M7_MAX_CALLS || totals.estimatedNeurons > BOT_M7_MAX_NEURONS)
			throw new Error(`BOT-M7 exceeded its local ceiling. Review ${resultsPath}`);
		process.stdout.write(
			`BOT-M7 corpus complete; cases=${resultRecords.length}; inferenceCalls=${totals.inferenceCalls}; estimatedNeurons=${totals.estimatedNeurons}; actualNeurons=${totals.actualNeurons}; results=${resultsPath}\n`,
		);
		server.kill('SIGTERM');
		process.exit(0);
	} else if (isFinalEvaluation) {
		const status = await fetch(`${BASE}/pilot-status?caseId=pathfinding`).then((response) => response.json());
		const estimate = MODEL_RESERVATIONS[selectedModel];
		if (
			status.providerLimited ||
			status.pilotCalls + finalEvaluation.limits.maxRealCalls > MAX_CALLS ||
			status.pilotReservedOrUsedNeurons + finalEvaluation.limits.maxEstimatedNeurons > MAX_NEURONS ||
			status.finalEvaluation.calls > 0 ||
			status.finalEvaluation.reservedOrUsedNeurons + finalEvaluation.limits.maxEstimatedNeurons >
				finalEvaluation.limits.maxEstimatedNeurons ||
			Number(usageReview) + finalEvaluation.limits.maxEstimatedNeurons >= 10_000
		)
			throw new Error('Preserved cumulative, model, or account quota ceiling prevents final evaluation. No inference was sent.');
		const preflight = await fetch(`${BASE}/final-preflight`).then((response) => response.json());
		if (
			preflight.version !== finalEvaluation.version ||
			preflight.policyVersion !== finalEvaluation.policyVersion ||
			preflight.model !== selectedModel ||
			preflight.cases?.length !== finalEvaluation.cases.length ||
			preflight.cases.some(
				(item, index) =>
					item.outcome !== 'inference' ||
					item.caseId !== finalEvaluation.cases[index].id ||
					!finalEvaluation.cases[index].expectedSourceIds.every((id) =>
						item.includedEvidenceIds?.some((evidenceId) => evidenceId.includes(id)),
					) ||
					!item.contextHash ||
					!Number.isSafeInteger(item.inputByteUpperBoundWithMargin) ||
					item.inputByteUpperBoundWithMargin > 4_000 ||
					item.maxOutputTokens !== 800 ||
					item.reasoningEffort !== 'low',
			)
		)
			throw new Error('Final evaluation contexts do not meet the frozen evidence and size requirements. No inference was sent.');
		frozenFinalContexts = preflight.cases.map((item, index) => ({
			...item,
			expectedSourceIds: finalEvaluation.cases[index].expectedSourceIds,
			expectedFacts: finalEvaluation.cases[index].expectedFacts,
			unsupportedConclusions: finalEvaluation.cases[index].unsupportedConclusions,
			criteria: finalEvaluation.cases[index].criteria,
		}));
		const snapshotHash = snapshotDigest(frozenFinalContexts);
		if (mode === '--prepare-final-evaluation') {
			try {
				await readFile(finalContextsPath, 'utf8');
				throw new Error('A final evaluation context snapshot already exists. Preserve it and create a new version instead.');
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
			}
			await mkdir(resolve(finalContextsPath, '..'), { recursive: true });
			const snapshot = {
				snapshotVersion: finalEvaluation.version,
				createdAt: new Date().toISOString(),
				model: selectedModel,
				policyVersion: finalEvaluation.policyVersion,
				manifest: 'docs/bot-ai-final-evaluation-v3.json',
				contextsSha256: snapshotHash,
				sourcePolicy: finalEvaluation.sourcePolicy,
				acceptanceCriteria: finalEvaluation.acceptanceCriteria,
				limits: finalEvaluation.limits,
				cases: frozenFinalContexts,
			};
			await writeFile(finalContextsPath, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		} else {
			const snapshot = JSON.parse(await readFile(finalContextsPath, 'utf8'));
			if (snapshot.snapshotVersion !== finalEvaluation.version || snapshot.contextsSha256 !== snapshotHash)
				throw new Error('Frozen final evaluation snapshot differs from current retrieval. Preserve it and do not send inference.');
		}
		if (mode === '--prepare-final-evaluation') {
			process.stdout.write(
				`${JSON.stringify({ snapshot: finalContextsPath, contextsSha256: snapshotHash, cases: frozenFinalContexts }, null, 2)}\n`,
			);
			server.kill('SIGTERM');
			process.exit(0);
		}
	} else if (isComparison) {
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
					!comparison.cases[index].expectedSourceIds.every((id) =>
						item.includedEvidenceIds?.some((evidenceId) => evidenceId.includes(id)),
					) ||
					!item.contextHash ||
					!Number.isSafeInteger(item.inputByteUpperBoundWithMargin) ||
					item.inputByteUpperBoundWithMargin > 4_000 ||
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
				inputByteUpperBoundWithMargin,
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
				inputByteUpperBoundWithMargin,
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

	const cases = isFinalEvaluation
		? finalEvaluation.cases
		: mode === '--comparison'
			? comparison.cases
			: mode === '--smoke'
				? evaluation.cases.filter((item) => item.id === 'pathfinding')
				: evaluation.cases.filter((item) => item.id !== 'pathfinding');
	if (
		cases.length !==
		(mode === '--final-evaluation'
			? finalEvaluation.limits.maxRealCalls
			: mode === '--comparison'
				? COMPARISON_CALLS_PER_MODEL
				: mode === '--smoke'
					? 1
					: evaluation.cases.length - 1)
	)
		throw new Error('The fixed pilot case set does not match the expected phase.');
	for (const item of cases) {
		const estimate = isComparison || isFinalEvaluation ? MODEL_RESERVATIONS[selectedModel] : 95;
		if (
			totals.inferenceCalls >=
				(mode === '--final-evaluation'
					? finalEvaluation.limits.maxRealCalls
					: mode === '--comparison'
						? COMPARISON_CALLS_PER_MODEL
						: MAX_CALLS) ||
			totals.estimatedNeurons + estimate >
				(mode === '--final-evaluation'
					? finalEvaluation.limits.maxEstimatedNeurons
					: mode === '--comparison'
						? COMPARISON_CALLS_PER_MODEL * estimate
						: MAX_NEURONS)
		)
			break;
		let response;
		try {
			response = await fetch(`${BASE}/case`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					caseId: item.id,
					...(isComparison || mode === '--final-evaluation'
						? {
								contextHash: (isFinalEvaluation ? frozenFinalContexts : frozenComparisonContexts).find((entry) => entry.caseId === item.id)
									?.contextHash,
							}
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
			(mode === '--comparison' || mode === '--final-evaluation') &&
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
	if (mode === '--final-evaluation' && totals.inferenceCalls !== finalEvaluation.limits.maxRealCalls)
		throw new Error(
			`Final evaluation did not produce five inference attempts; observed ${totals.inferenceCalls}. Review ${resultsPath ?? 'the local pilot state'}.`,
		);
	process.stdout.write(
		`Pilot phase completed without exceeding code ceilings. Phase=${mode}; calls=${totals.inferenceCalls}; estimated=${totals.estimatedNeurons}; actual=${totals.actualNeurons}; aggregateAIUsage=${process.env.BOT_PILOT_AI_USAGE_REVIEWED}; file=${resultsPath}\n`,
	);
} finally {
	server.kill('SIGTERM');
}
