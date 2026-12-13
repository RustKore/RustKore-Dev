#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../docs/bot-grounded-recovery-prevalidation.json' with { type: 'json' };

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const stateDir = resolve(root, '.bot-pilot');
const freezePath = resolve(stateDir, 'grounded-recovery-proof-freeze.json');
const resultPath = resolve(stateDir, 'grounded-recovery-proof-results.json');
const envPath = resolve(stateDir, 'grounded-pilot.env');
const port = Number(process.env.BOT_GROUNDED_PILOT_PORT ?? '8791');
const base = `http://127.0.0.1:${port}`;
const mode = process.argv[2];
const model = '@cf/openai/gpt-oss-20b';
const cap = { calls: 3, neurons: 1_500, accountMargin: 2_000, freeDaily: 10_000 };
let server;

function digest(value) {
	return createHash('sha256')
		.update(typeof value === 'string' ? value : JSON.stringify(value))
		.digest('hex');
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
	const response = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(40_000) });
	const body = await response.json().catch(() => null);
	if (!response.ok) throw new Error(`${path} failed with HTTP ${response.status}: ${JSON.stringify(body)}`);
	return body;
}

async function waitForServer() {
	for (let attempt = 0; attempt < 40; attempt++) {
		if (server.exitCode !== null) throw new Error('Local proof Worker exited before readiness.');
		try {
			const health = await call('/health');
			if (health.status === 'ok' && health.mode === 'local-d1/native-workers-ai-binding') return;
		} catch {}
		await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
	}
	throw new Error('Local proof Worker did not become ready.');
}

function financialReview() {
	if (process.env.BOT_GROUNDED_PILOT_ACCOUNT_PLAN !== 'FREE') throw new Error('Fresh account-plan review must say FREE.');
	if (!/^[0-9]+(?:\.[0-9]+)?$/.test(process.env.BOT_GROUNDED_PILOT_AI_USAGE_REVIEWED ?? ''))
		throw new Error('Provide the live shared daily Neurons value; unknown is not zero.');
	const reviewedAt = Date.parse(process.env.BOT_GROUNDED_PILOT_FINANCIAL_REVIEWED_AT ?? '');
	if (!Number.isFinite(reviewedAt) || Date.now() - reviewedAt > 10 * 60_000 || reviewedAt > Date.now())
		throw new Error('Financial review is older than ten minutes.');
	const used = Number(process.env.BOT_GROUNDED_PILOT_AI_USAGE_REVIEWED);
	return {
		plan: 'Workers Free',
		sharedNeuronsUsedAtReview: used,
		additionalCeilingNeurons: cap.neurons,
		protectedMarginNeurons: cap.accountMargin,
		freeDailyNeurons: cap.freeDaily,
		reviewedAt: new Date(reviewedAt).toISOString(),
	};
}

function enforceAccountHeadroom(review, remainingNeurons) {
	if (review.sharedNeuronsUsedAtReview + remainingNeurons + cap.accountMargin > cap.freeDaily)
		throw new Error('Shared account use plus the remaining cap and protected margin exceeds the free daily limit.');
}

if (!['--freeze', '--evaluate', '--continue'].includes(mode)) throw new Error('Use --freeze, --evaluate, or --continue.');
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error('Invalid local port.');
await readFile(envPath);
const wrangler = await readFile(resolve(root, 'wrangler.bot-grounded-pilot.jsonc'), 'utf8');
const adapter = await readFile(resolve(root, 'src/bot/workers-ai.ts'), 'utf8');
if (
	!/"ai"\s*:\s*\{[^}]*"binding"\s*:\s*"AI"[^}]*"remote"\s*:\s*true[^}]*\}/s.test(wrangler) ||
	/AI_GATEWAY|gateway_id|gateway\s*:/i.test(wrangler) ||
	!adapter.includes('this.binding.run(') ||
	/ai\.cloudflare\.com|gateway\.ai\.cloudflare\.com|api\.openai\.com/i.test(adapter)
)
	throw new Error('Pilot must invoke only the native Workers AI binding without a gateway or commercial fallback.');

try {
	server = startServer();
	await waitForServer();
	const status = await call('/recovery-status');
	if (status.providerLimited || status.uncertainOrActive !== 0 || status.calls > cap.calls || status.reservedOrUsedNeurons > cap.neurons)
		throw new Error('Recovery ledger has active/uncertain calls or has reached its cumulative cap; preserve it and stop.');
	if (status.dailyLedger.providerLimited) throw new Error('The preserved UTC-day D1 ledger is provider-limited.');

	if (mode === '--freeze') {
		const review = financialReview();
		enforceAccountHeadroom(review, cap.neurons);
		if (status.dailyLedger.availableNeurons < cap.neurons)
			throw new Error('The preserved UTC-day D1 ledger cannot cover the full authorized ceiling.');
		const prevalidation = await call('/prevalidate');
		if (!prevalidation.ready || prevalidation.model !== model || prevalidation.runCaseIds.join(',') !== 'purpose,movement,heartbeat')
			throw new Error('All frozen cases must have complete evidence before inference.');
		for (const item of prevalidation.cases) {
			if (!item.contextHash || !item.messages?.length || item.missingSourceIds.length || item.missingRequiredText.length)
				throw new Error(`Incomplete prevalidation for ${item.id}.`);
		}
		try {
			await readFile(freezePath);
			throw new Error('Recovery freeze already exists; do not overwrite it.');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		try {
			await readFile(resultPath);
			throw new Error('Recovery results already exist; do not repeat the run.');
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
		const c4Snapshot = JSON.parse(await readFile(resolve(stateDir, 'grounded-public-c4-snapshot.json'), 'utf8'));
		const frozen = {
			version: manifest.version,
			run: manifest.run,
			createdAt: new Date().toISOString(),
			model,
			limits: cap,
			prevalidationManifestSha256: digest(manifest),
			knowledgeIndexSha256: digest(await readFile(resolve(root, 'src/bot/knowledge-index.json'), 'utf8')),
			publicSourceCatalogSha256: digest(await readFile(resolve(root, 'src/bot/public-source-catalog.json'), 'utf8')),
			c4PublicSnapshotSha256: c4Snapshot.sha256,
			policySha256: digest(await readFile(resolve(root, 'src/bot/policy.ts'), 'utf8')),
			recoveryContexts: prevalidation.cases,
			ledgerBaseline: status,
			financialReview: review,
			nativeBindingOnly: true,
			productionD1Used: false,
		};
		frozen.sha256 = digest(frozen);
		await writeFile(freezePath, `${JSON.stringify(frozen, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		await chmod(freezePath, 0o600);
		process.stdout.write(
			`${JSON.stringify({ freezePath: '.bot-pilot/grounded-recovery-proof-freeze.json', sha256: frozen.sha256, account: frozen.financialReview, contexts: frozen.recoveryContexts.map((item) => ({ id: item.id, bytes: item.metrics.serializedBytes, evidenceCount: item.metrics.evidenceCount, evidenceChars: item.metrics.evidenceChars, contextHash: item.contextHash })), ledger: status }, null, 2)}\n`,
		);
	} else {
		const review = financialReview();
		const freeze = JSON.parse(await readFile(freezePath, 'utf8'));
		if (
			freeze.sha256 !== digest(Object.fromEntries(Object.entries(freeze).filter(([key]) => key !== 'sha256'))) ||
			freeze.prevalidationManifestSha256 !== digest(manifest) ||
			freeze.model !== model ||
			freeze.knowledgeIndexSha256 !== digest(await readFile(resolve(root, 'src/bot/knowledge-index.json'), 'utf8')) ||
			freeze.publicSourceCatalogSha256 !== digest(await readFile(resolve(root, 'src/bot/public-source-catalog.json'), 'utf8')) ||
			freeze.policySha256 !== digest(await readFile(resolve(root, 'src/bot/policy.ts'), 'utf8'))
		)
			throw new Error('A frozen input changed after prevalidation; do not call the model.');
		const remainingNeurons = Math.max(0, cap.neurons - status.reservedOrUsedNeurons);
		enforceAccountHeadroom(review, remainingNeurons);
		if (status.dailyLedger.availableNeurons < Math.min(remainingNeurons, 1))
			throw new Error('The preserved UTC-day D1 ledger has no capacity.');
		let result;
		if (mode === '--continue') {
			result = JSON.parse(await readFile(resultPath, 'utf8'));
			if (result.freezeSha256 !== freeze.sha256 || !Array.isArray(result.records) || result.model !== model)
				throw new Error('Existing results do not match the frozen run; preserve them and stop.');
			if (
				result.records.some(
					(record) =>
						!record.caseId ||
						record.transportFailure ||
						!Array.isArray(record.receipts) ||
						record.receipts.some((receipt) => receipt.status !== 'settled') ||
						(record.providerCalls?.length && record.outcome?.reason !== 'invalid_model_plan'),
				)
			)
				throw new Error('Prior results are not settled parser rejections; preserve the run and stop.');
			result.continuationStartedAt = new Date().toISOString();
			result.continuationAdapterSha256 = digest(await readFile(resolve(root, 'src/bot/grounded-generation.ts'), 'utf8'));
		} else {
			try {
				await readFile(resultPath);
				throw new Error('Results already exist; use --continue only for unattempted frozen cases.');
			} catch (error) {
				if (error?.code !== 'ENOENT') throw error;
			}
			result = {
				run: manifest.run,
				freezeSha256: freeze.sha256,
				startedAt: new Date().toISOString(),
				financialReview: review,
				model,
				maxInvocations: cap.calls,
				maxReservedNeurons: cap.neurons,
				records: [],
			};
			await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
		}
		for (const item of freeze.recoveryContexts.filter((entry) => manifest.limits.runCaseIds.includes(entry.id))) {
			if (result.records.some((record) => record.caseId === item.id)) continue;
			const currentStatus = await call('/recovery-status');
			if (
				currentStatus.providerLimited ||
				currentStatus.uncertainOrActive !== 0 ||
				currentStatus.calls >= cap.calls ||
				currentStatus.reservedOrUsedNeurons >= cap.neurons ||
				currentStatus.dailyLedger.availableNeurons < 1 ||
				currentStatus.dailyLedger.providerLimited
			)
				throw new Error('Ledger or provider stop condition reached. Preserve results and stop.');
			const startedAt = new Date().toISOString();
			let record;
			try {
				const output = await call('/recovery-proof', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ caseId: item.id, contextHash: item.contextHash }),
				});
				record = {
					...output,
					startedAt,
					adapterSha256: digest(await readFile(resolve(root, 'src/bot/grounded-generation.ts'), 'utf8')),
				};
			} catch (error) {
				result.records.push({
					caseId: item.id,
					startedAt,
					transportFailure: error instanceof Error ? error.message : 'unknown',
					stop: true,
				});
				result.updatedAt = new Date().toISOString();
				await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
				throw new Error('Inference result is uncertain at the local transport layer; preserve ledger and do not retry.');
			}
			result.records.push(record);
			result.updatedAt = new Date().toISOString();
			await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
			await chmod(resultPath, 0o600);
			if (record.stop) throw new Error(`Stop condition reached after ${item.id}; results preserved.`);
		}
		result.completedAt = new Date().toISOString();
		result.finalLedger = await call('/recovery-status');
		await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
		await chmod(resultPath, 0o600);
		process.stdout.write(
			`${JSON.stringify({ resultsPath: '.bot-pilot/grounded-recovery-proof-results.json', records: result.records.length, invocations: result.records.reduce((sum, item) => sum + (item.providerCalls?.length ?? 0), 0), finalLedger: result.finalLedger }, null, 2)}\n`,
		);
	}
} finally {
	if (server && server.exitCode === null) {
		server.kill('SIGTERM');
		await new Promise((resolvePromise) => server.once('exit', resolvePromise));
	}
}
