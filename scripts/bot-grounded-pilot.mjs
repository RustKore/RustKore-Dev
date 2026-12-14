#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../docs/bot-grounded-generation-evaluation.json' with { type: 'json' };

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const stateDir = resolve(root, '.bot-pilot');
const freezePath = resolve(stateDir, 'grounded-evaluation-freeze.json');
const resultsPath = resolve(stateDir, 'grounded-evaluation-real-results.json');
const envPath = resolve(stateDir, 'grounded-pilot.env');
const port = Number(process.env.BOT_GROUNDED_PILOT_PORT ?? '8791');
const base = `http://127.0.0.1:${port}`;
const mode = process.argv[2];
const models = manifest.models;
let server;

function digest(value) {
	return createHash('sha256')
		.update(typeof value === 'string' ? value : JSON.stringify(value))
		.digest('hex');
}

function run(command, args, options = {}) {
	return new Promise((resolvePromise, reject) => {
		const child = spawn(command, args, { cwd: root, stdio: 'ignore', ...options });
		child.once('error', reject);
		child.once('exit', (code) => (code === 0 ? resolvePromise(undefined) : reject(new Error(`${command} failed with exit ${code}`))));
	});
}

function startServer() {
	return spawn(
		'npx',
		[
			'wrangler',
			'dev',
			'--config',
			'wrangler.bot-grounded-pilot.jsonc',
			'--ip',
			'127.0.0.1',
			'--port',
			String(port),
			'--persist-to',
			'.wrangler/bot-grounded-pilot',
			'--var',
			'BOT_GROUNDED_PILOT_ENABLED:true',
			'--env-file',
			'.bot-pilot/grounded-pilot.env',
		],
		{ cwd: root, stdio: 'ignore' },
	);
}

async function call(path, init) {
	const response = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
	const body = await response.json().catch(() => null);
	if (!response.ok) throw new Error(`${path} failed with HTTP ${response.status}: ${JSON.stringify(body)}`);
	return body;
}

async function waitForServer() {
	for (let attempt = 0; attempt < 40; attempt++) {
		if (server.exitCode !== null) throw new Error('Local pilot Worker exited before readiness.');
		try {
			const health = await call('/health');
			if (health.status === 'ok' && health.mode === 'local-d1/native-workers-ai-binding') return;
		} catch {}
		await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
	}
	throw new Error('Local pilot Worker did not become ready.');
}

function checkFinancialReview() {
	if (process.env.BOT_GROUNDED_PILOT_ACCOUNT_PLAN !== 'FREE') throw new Error('Fresh read-only plan check must say FREE.');
	if (!/^[0-9]+(?:\.[0-9]+)?$/.test(process.env.BOT_GROUNDED_PILOT_AI_USAGE_REVIEWED ?? ''))
		throw new Error('Provide the freshly reviewed aggregate Neurons value; UNKNOWN is not zero.');
	const reviewedAt = Date.parse(process.env.BOT_GROUNDED_PILOT_FINANCIAL_REVIEWED_AT ?? '');
	if (!Number.isFinite(reviewedAt) || Date.now() - reviewedAt > 10 * 60_000 || reviewedAt > Date.now())
		throw new Error('Financial review must be refreshed within ten minutes before inference.');
	const usage = Number(process.env.BOT_GROUNDED_PILOT_AI_USAGE_REVIEWED);
	const freeLimit = 10_000;
	const margin = 2_000;
	if (usage + manifest.limits.maxReservedNeurons + margin > freeLimit)
		throw new Error('Aggregate usage plus the full evaluation cap and protected margin exceeds Workers Free allowance.');
	return {
		plan: 'Workers Free',
		usageNeuronsAtReview: usage,
		maxEvaluationReserve: manifest.limits.maxReservedNeurons,
		protectedMargin: margin,
		dailyAllowance: freeLimit,
	};
}

if (!['--freeze', '--evaluate', '--resume'].includes(mode)) throw new Error('Use --freeze, --evaluate, or --resume.');
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error('Invalid local port.');
await readFile(envPath);

try {
	server = startServer();
	await waitForServer();
	const status = await call('/status');
	if (
		status.providerLimited ||
		status.uncertainOrActive !== 0 ||
		(mode !== '--resume' && (status.calls !== 0 || status.reservedOrUsedNeurons !== 0))
	)
		throw new Error('This evaluation ledger has uncertainty, provider limits, or prior receipts; do not restart it.');
	if (status.dailyLedger.providerLimited || status.dailyLedger.availableNeurons < manifest.limits.maxReservedNeurons)
		throw new Error('Preserved UTC-day ledger has insufficient available Neurons for the authorized ceiling.');

	if (mode === '--freeze') {
		checkFinancialReview();
		try {
			await readFile(freezePath);
			throw new Error('A freeze already exists; never overwrite or regenerate it after review.');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		try {
			await readFile(resultsPath);
			throw new Error('Evaluation results already exist; refuse a second run.');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		const retrieved = await call('/freeze');
		if (retrieved.cases?.length !== manifest.cases.length) throw new Error('Retrieval did not return all six frozen cases.');
		const sourceIndex = await readFile(resolve(root, 'src/bot/knowledge-index.json'), 'utf8');
		const c4 = JSON.parse(await readFile(resolve(stateDir, 'grounded-public-c4-snapshot.json'), 'utf8'));
		const snapshot = {
			version: manifest.version,
			createdAt: new Date().toISOString(),
			manifestSha256: digest(manifest),
			knowledgeIndexSha256: digest(sourceIndex),
			c4PublicSnapshotSha256: c4.sha256,
			policySha256: digest(await readFile(resolve(root, 'src/bot/policy.ts'), 'utf8')),
			ledgerBaseline: status,
			retrievalSnapshot: retrieved,
			models,
			frozen: true,
		};
		snapshot.sha256 = digest(snapshot);
		await writeFile(freezePath, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		process.stdout.write(
			`${JSON.stringify({ freezePath: '.bot-pilot/grounded-evaluation-freeze.json', sha256: snapshot.sha256, sourceCounts: snapshot.retrievalSnapshot.cases.map((item) => ({ id: item.id, status: item.retrieval.status, count: item.retrieval.sources.length, chars: item.retrieval.metrics.excerptChars, estimatedFirstCallNeurons: item.requestEstimate.firstCallNeurons })), dailyLedgerAvailable: status.dailyLedger.availableNeurons }, null, 2)}\n`,
		);
	} else {
		const financialReview = checkFinancialReview();
		const freeze = JSON.parse(await readFile(freezePath, 'utf8'));
		if (
			freeze.manifestSha256 !== digest(manifest) ||
			freeze.knowledgeIndexSha256 !== digest(await readFile(resolve(root, 'src/bot/knowledge-index.json'), 'utf8'))
		)
			throw new Error('Frozen manifest or knowledge index changed after preflight.');
		const c4 = JSON.parse(await readFile(resolve(stateDir, 'grounded-public-c4-snapshot.json'), 'utf8'));
		if (
			freeze.c4PublicSnapshotSha256 !== c4.sha256 ||
			freeze.policySha256 !== digest(await readFile(resolve(root, 'src/bot/policy.ts'), 'utf8'))
		)
			throw new Error('Frozen C4 snapshot or policy changed after preflight.');
		let results;
		if (mode === '--resume') {
			results = JSON.parse(await readFile(resultsPath, 'utf8'));
			if (results.freezeSha256 !== freeze.sha256 || !Array.isArray(results.records))
				throw new Error('Existing results do not match the frozen evaluation; preserve them and stop.');
		} else {
			try {
				await readFile(resultsPath);
				throw new Error('A results file already exists; refuse to rerun or duplicate requests.');
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
			}
			results = {
				startedAt: new Date().toISOString(),
				freezeSha256: freeze.sha256,
				financialReview,
				models,
				maxCalls: manifest.limits.maxCalls,
				maxReservedNeurons: manifest.limits.maxReservedNeurons,
				records: [],
			};
			await writeFile(resultsPath, `${JSON.stringify(results, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		}
		for (const item of freeze.retrievalSnapshot.cases) {
			for (const model of models) {
				const previous = results.records.filter((record) => record.caseId === item.id && record.model === model);
				if (previous.some((record) => Array.isArray(record.providerCalls) && record.providerCalls.length > 0)) continue;
				if (
					previous.length > 0 &&
					!previous.every(
						(record) =>
							typeof record.transportFailure === 'string' &&
							record.transportFailure.includes('Admission failed: duplicate') &&
							(!record.providerCalls || record.providerCalls.length === 0),
					)
				)
					throw new Error('A prior attempt for this pair is not a proven pre-provider duplicate; do not retry it.');
				const runStatus = await call('/status');
				if (
					runStatus.providerLimited ||
					runStatus.uncertainOrActive !== 0 ||
					runStatus.calls >= manifest.limits.maxCalls ||
					runStatus.reservedOrUsedNeurons >= manifest.limits.maxReservedNeurons ||
					runStatus.dailyLedger.availableNeurons <= 0
				)
					throw new Error('Ledger has uncertainty, provider limit, or reached a hard ceiling; stop without retry.');
				const casePayload = {
					caseId: item.id,
					model,
					question: item.question,
					locale: item.locale,
					reasoningEffort: item.reasoningEffort,
					maxOutputTokens: item.maxOutputTokens,
					sources: item.retrieval.sources,
				};
				casePayload.contextHash = digest({
					caseId: casePayload.caseId,
					question: casePayload.question,
					locale: casePayload.locale,
					reasoningEffort: casePayload.reasoningEffort,
					maxOutputTokens: casePayload.maxOutputTokens,
					sources: casePayload.sources,
				});
				const startedAt = new Date().toISOString();
				let result;
				try {
					result = await call('/run', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(casePayload),
					});
				} catch (error) {
					results.records.push({
						caseId: item.id,
						model,
						startedAt,
						transportFailure: error instanceof Error ? error.message : 'unknown',
						stop: true,
					});
					await writeFile(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
					throw new Error('Local request outcome uncertain; preserve ledger and stop without retry.');
				}
				const record = {
					caseId: item.id,
					model,
					startedAt,
					question: item.question,
					locale: item.locale,
					baseEvidence: item.retrieval.sources,
					retrieval: item.retrieval,
					...result,
				};
				results.records.push(record);
				results.updatedAt = new Date().toISOString();
				await writeFile(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
				if (result.stop) throw new Error('Provider, ledger, or hard-ceiling stop condition reached. Results were preserved.');
			}
		}
		results.completedAt = new Date().toISOString();
		const finalStatus = await call('/status');
		results.finalLedger = finalStatus;
		await writeFile(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
		process.stdout.write(
			`${JSON.stringify({ resultsPath: '.bot-pilot/grounded-evaluation-real-results.json', records: results.records.length, providerCalls: results.records.reduce((sum, record) => sum + (record.providerCalls?.length ?? 0), 0), finalLedger: finalStatus }, null, 2)}\n`,
		);
	}
} finally {
	if (server && server.exitCode === null) {
		server.kill('SIGTERM');
		await new Promise((resolvePromise) => server.once('exit', resolvePromise));
	}
}
