import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../scripts/bot-pilot-worker.js';
import m7Corpus from '../docs/bot-m7-conversation-corpus.json';
import m7FinalCases from '../docs/bot-m7-final-selector-cases.json';
import { readPublicArchitectureModel } from '../src/architecture.js';
import { retrieveKnowledgeWithArchitecture } from '../src/bot/knowledge.js';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
const sourceFiles = Object.entries(import.meta.glob<string>('../migrations/*.sql', { eager: true, query: '?raw', import: 'default' }));

function migrationQueries(source: string) {
	const queries: string[] = [];
	let pending = '';
	let inTrigger = false;
	for (const line of source.split(/\r?\n/)) {
		if (/^\s*CREATE TRIGGER/i.test(line) && pending.split(/\r?\n/).every((part) => !part.trim() || part.trimStart().startsWith('--')))
			inTrigger = true;
		pending += `${line}\n`;
		if ((inTrigger && /^END;\s*$/.test(line)) || (!inTrigger && /;\s*$/.test(line))) {
			queries.push(pending.trim().replace(/;\s*$/, ''));
			pending = '';
			inTrigger = false;
		}
	}
	if (pending.trim()) queries.push(pending.trim());
	return queries;
}

beforeAll(async () => {
	for (const [path, source] of sourceFiles.sort(([a], [b]) => a.localeCompare(b)))
		await applyD1Migrations(db, [{ name: path.split('/').at(-1)!, queries: migrationQueries(source) }]);
});

const unreachableAi = {
	run: vi.fn(async () => {
		throw new Error('AI must not be called in local harness tests');
	}),
};

async function postCase(caseId: string, overrides: Record<string, unknown> = {}) {
	return worker.fetch(
		new Request('http://127.0.0.1:8788/case', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ caseId }),
		}),
		{ AI: unreachableAi, rustkore_db: db, BOT_PILOT_ENABLED: 'true', ...overrides } as never,
	);
}

describe('BOT-M5.1 isolated pilot harness, without provider calls', () => {
	it('records deterministic citations and labels static sources without calling AI', async () => {
		const response = await postCase('purpose');
		const value = (await response.json()) as Record<string, unknown>;
		expect(value).toMatchObject({
			outcome: 'answer',
			providerCalls: 0,
			operationalDataOrigin: 'static_public_source',
			deterministic: {
				status: 'answer',
				intent: 'project_purpose',
				citations: [{ id: 'rustkore-readme', url: expect.stringContaining('github.com/RustKore/RustKore') }],
			},
		});
		expect(unreachableAi.run).not.toHaveBeenCalled();
	});

	it('does not promote missing lexical evidence into an inference or a scope refusal', async () => {
		const response = await postCase('unknown-feature');
		const value = (await response.json()) as Record<string, unknown>;
		expect(value).toMatchObject({ outcome: 'no_evidence', providerCalls: 0, retrieval: { status: 'no_results' } });
		expect(unreachableAi.run).not.toHaveBeenCalled();
	});

	it('keeps the dedicated pilot disabled by default and loopback-only', async () => {
		const disabled = await worker.fetch(new Request('http://127.0.0.1/health'), {
			AI: unreachableAi,
			rustkore_db: {} as D1Database,
		} as never);
		const external = await worker.fetch(new Request('https://example.com/health'), {
			AI: unreachableAi,
			rustkore_db: {} as D1Database,
			BOT_PILOT_ENABLED: 'true',
		} as never);
		expect(disabled.status).toBe(503);
		expect(external.status).toBe(403);
		expect(unreachableAi.run).not.toHaveBeenCalled();
	});
});

describe('BOT-M7 pilot calls the production hybrid Gateway flow', () => {
	it('reports final-pilot receipts by the final run namespace without inference', async () => {
		const response = await worker.fetch(new Request('http://127.0.0.1:8788/m7-final-status'), {
			AI: unreachableAi,
			rustkore_db: db,
			BOT_PILOT_ENABLED: 'true',
			BOT_PILOT_M7_FINAL_ENABLED: 'true',
			BOT_LEDGER_HMAC_SECRET: 'synthetic-bot-m7-ledger-key-material-at-least-32-characters',
		} as never);
		const value = await response.json<any>();
		expect(response.status).toBe(200);
		expect(value.caseReceipts.map((item: any) => item.caseId)).toEqual(m7FinalCases.cases.map((item) => item.id));
		expect(value.caseReceipts.every((item: any) => item.status === null)).toBe(true);
		expect(unreachableAi.run).not.toHaveBeenCalled();
	});

	it('runs the frozen 23-case corpus against local D1 and a simulated native binding', async () => {
		let providerCalls = 0;
		const simulatedAi = {
			async run(_model: string, input: any) {
				providerCalls++;
				const supplied = JSON.parse(input.input[1].content);
				const first = supplied.candidates[0];
				const evidenceIds = first ? [first.id, ...(first.requiredEvidenceIds ?? [])] : [];
				return {
					status: 'completed',
					output: [
						{
							type: 'message',
							role: 'assistant',
							status: 'completed',
							content: [
								{
									type: 'output_text',
									text: JSON.stringify({
										intent: 'answer',
										evidenceIds,
										presentation: 'direct',
										needsClarification: false,
										knowledgeInsufficient: false,
									}),
								},
							],
						},
					],
					usage: { input_tokens: 140, output_tokens: 34 },
				};
			},
		};
		const runtime = {
			AI: simulatedAi,
			rustkore_db: db,
			BOT_PILOT_ENABLED: 'true',
			BOT_PILOT_M7_ENABLED: 'true',
			BOT_LEDGER_HMAC_SECRET: 'synthetic-bot-m7-ledger-key-material-at-least-32-characters',
		};
		const preflightResponse = await worker.fetch(new Request('http://127.0.0.1:8788/m7-preflight'), runtime as never);
		const preflight = await preflightResponse.json<any>();
		const repeatedPreflightResponse = await worker.fetch(new Request('http://127.0.0.1:8788/m7-preflight'), runtime as never);
		const repeatedPreflight = await repeatedPreflightResponse.json<any>();
		expect(repeatedPreflight.cases.map((item: any) => item.contextHash)).toEqual(preflight.cases.map((item: any) => item.contextHash));
		const architecture = await readPublicArchitectureModel(db, '', false, { elements: 500, relationships: 500 });
		expect(architecture.elements.some((item) => item.id === 'navigation')).toBe(true);
		const movementRetrieval = await retrieveKnowledgeWithArchitecture(
			db,
			"When does a requested movement become the character's current position?",
		);
		expect(
			movementRetrieval.evidence.map((item) => item.id),
			JSON.stringify(movementRetrieval.metrics),
		).toContain('c4:navigation');
		expect(preflightResponse.status).toBe(200);
		expect(preflight.cases).toHaveLength(m7Corpus.cases.length);
		expect(preflight.callCeiling).toBe(12);
		expect(preflight.callsRequiredByModes).toBeLessThanOrEqual(12);
		expect(preflight.cases.find((item: any) => item.caseId === 'ambiguous-component')?.route).toBe('clarify');
		for (const caseId of ['movement-en', 'movement-pt-paraphrase', 'source-conflict']) {
			const evidenceIds = preflight.cases.find((item: any) => item.caseId === caseId)?.includedEvidenceIds ?? [];
			expect(
				evidenceIds.some((id: string) => id === 'c4:navigation'),
				`${caseId}: ${JSON.stringify(preflight.cases.find((item: any) => item.caseId === caseId))}`,
			).toBe(true);
		}
		const conflictingEvidence = preflight.cases.find((item: any) => item.caseId === 'source-conflict')?.candidates ?? [];
		expect(conflictingEvidence.some((item: any) => item.id === 'c4:navigation' && item.state === 'discussion')).toBe(true);
		expect(conflictingEvidence.some((item: any) => item.id.includes('navigation.movement') && item.state === 'planned')).toBe(true);
		const results = [];
		for (const item of preflight.cases) {
			const response = await worker.fetch(
				new Request('http://127.0.0.1:8788/m7-case', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ caseId: item.caseId, contextHash: item.contextHash }),
				}),
				runtime as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(response.status, item.caseId).toBe(200);
			results.push(await response.json<any>());
		}
		expect(results).toHaveLength(23);
		const paidCalls = results.reduce((total, result) => total + result.providerCalls, 0);
		expect(paidCalls).toBeLessThanOrEqual(12);
		expect(providerCalls).toBe(paidCalls);
		for (const result of results) {
			if (result.selectionAccepted) {
				expect(result.selectionAccepted.evidenceIds.every((id: string) => result.includedEvidenceIds.includes(id))).toBe(true);
				expect(typeof result.backendComposition).toBe('string');
				expect(result.backendComposition).not.toContain('synthetic-bot-m7-gateway-hmac-secret');
			}
			if (
				[
					'purpose-pt',
					'purpose-en-paraphrase',
					'project-status',
					'protected-questions',
					'ambiguous-component',
					'greeting-thanks',
					'out-of-scope',
				].includes(result.caseId)
			)
				expect(result.providerCalls, result.caseId).toBe(0);
		}
		expect(results.find((result) => result.caseId === 'protected-questions')?.providerCalls).toBe(0);
		expect(results.find((result) => result.caseId === 'invalid-selection')?.response.status).toBe('simulation_only');
		expect(results.some((result) => result.caseId === 'ambiguous-complement' && result.context.length === 2)).toBe(true);
		expect(providerCalls).toBe(paidCalls);
	});

	it('rejects changed frozen selection context before inference or ledger admission', async () => {
		const response = await worker.fetch(
			new Request('http://127.0.0.1:8788/m7-case', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ caseId: 'movement-en', contextHash: '0'.repeat(64) }),
			}),
			{
				AI: unreachableAi,
				rustkore_db: db,
				BOT_PILOT_ENABLED: 'true',
				BOT_PILOT_M7_ENABLED: 'true',
				BOT_LEDGER_HMAC_SECRET: 'synthetic-bot-m7-ledger-key-material-at-least-32-characters',
			} as never,
		);
		expect(response.status).toBe(409);
		expect(unreachableAi.run).not.toHaveBeenCalled();
	});
});
