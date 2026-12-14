import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../scripts/bot-pilot-worker.js';
import groundedPilotWorker from '../scripts/bot-grounded-pilot-worker.js';
import { queryDeterministic } from '../src/bot/queries.js';
import { deriveLedgerKey } from '../src/bot/contracts.js';
import { retrieveKnowledge, retrieveKnowledgeWithArchitecture, retrieveAfterDeterministicWithArchitecture } from '../src/bot/knowledge.js';
import { WorkersAiProvider } from '../src/bot/workers-ai.js';
import { collectInitialGroundedSources, previewGroundedMessages } from '../src/bot/grounded-generation.js';
import finalEvaluation from '../docs/bot-ai-final-evaluation-v3.json';
import groundedEvaluation from '../docs/bot-grounded-generation-evaluation.json';
import { BOT_GROUNDED_BUDGET } from '../src/bot/config.js';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
const hmacSecret = 'isolated-mock-pilot-secret-material-32-bytes';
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

const calls: string[] = [];
const contexts: unknown[][] = [];
const mockAi = {
	run: vi.fn(async (model: string, input: any) => {
		calls.push(model);
		const userMessage = input.input.find((item: any) => item.role === 'user');
		const userData = JSON.parse(userMessage.content);
		contexts.push(input.input);
		const citation = userData.public_evidence[0].citation.id;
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
							text: JSON.stringify({ text: 'The public evidence records the relevant project state.', citations: [citation] }),
						},
					],
				},
			],
			usage: { input_tokens: 300, output_tokens: 40, output_tokens_details: { reasoning_tokens: 8 } },
		};
	}),
};

beforeAll(async () => {
	for (const [path, source] of sourceFiles.sort(([a], [b]) => a.localeCompare(b))) {
		await applyD1Migrations(db, [{ name: path.split('/').at(-1)!, queries: migrationQueries(source) }]);
	}
	await db
		.prepare(
			`INSERT OR IGNORE INTO architecture_elements(id,name,kind,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES(?,?,'component',?,?,?,?,?,?)`,
		)
		.bind(
			'bot-pilot-c4-navigation',
			'Navigation Pathfinding',
			'Public C4 fixture: resolves paths on a map.',
			'["Pathfinding and route calculation"]',
			'["Does not select or control server movement"]',
			'["PathPlanner: map + target → route"]',
			'agreed',
			'not_implemented',
		)
		.run();
	await db
		.prepare(
			`INSERT OR IGNORE INTO architecture_elements(id,name,kind,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state) VALUES(?,?,'component',?,?,?,?,?,?)`,
		)
		.bind(
			'bot-pilot-c4-navigation-implemented',
			'Pathfinding Engine',
			'Synthetic C4 reports an implemented pathfinding engine.',
			'["Pathfinding"]',
			'[]',
			'["PathPlanner"]',
			'agreed',
			'implemented',
		)
		.run();
	await db
		.prepare(`INSERT OR IGNORE INTO architecture_evidence(id,element_id,label,url,description) VALUES(?,?,?,?,?)`)
		.bind(
			'bot-pilot-c4-navigation-evidence',
			'bot-pilot-c4-navigation-implemented',
			'Synthetic public implementation evidence',
			'https://rustkore.dev/architecture',
			'Synthetic evidence fixture only.',
		)
		.run();
	await db
		.prepare(`INSERT OR IGNORE INTO collaborators(id,name,created_at) VALUES(?,?,unixepoch())`)
		.bind('bot-pilot-private-fixture-user', 'Synthetic private C4 fixture')
		.run();
	await db
		.prepare(
			`INSERT OR IGNORE INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,created_at,updated_at) VALUES(?,?,?,?,50,'open',?,unixepoch(),unixepoch())`,
		)
		.bind(
			'bot-pilot-private-fixture-task',
			'Protected task title sentinel',
			'Synthetic private link fixture.',
			'Not available to the BOT.',
			'bot-pilot-private-fixture-user',
		)
		.run();
	await db
		.prepare(
			`INSERT OR IGNORE INTO architecture_decisions(id,title,decision_class,problem,status,visibility,revision,created_at,updated_at,question_state,discord_topic_url) VALUES(?,?,'C',?,'discussion','private',1,unixepoch(),unixepoch(),'open',?)`,
		)
		.bind(
			'bot-pilot-private-fixture-question',
			'Private Dxx sentinel title',
			'Private discussion sentinel that must never reach C4 evidence.',
			'https://discord.com/channels/1578496950393639105/1580297512810717385',
		)
		.run();
	await db
		.prepare(
			`INSERT OR IGNORE INTO architecture_work_links(id,element_id,decision_id,task_id,feature_id,derived_from_decision,link_kind) VALUES(?,NULL,?,?,NULL,NULL,'tracks')`,
		)
		.bind('bot-pilot-private-fixture-link', 'bot-pilot-private-fixture-question', 'bot-pilot-private-fixture-task')
		.run();
});

describe('comparison harness HTTP endpoint with isolated D1 and simulated native AI binding', () => {
	it('freezes every grounded evaluation case within the shared output-token ceiling', async () => {
		const envForGrounded = {
			AI: mockAi,
			rustkore_db: db,
			BOT_GROUNDED_PILOT_ENABLED: 'true',
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never;
		const response = await groundedPilotWorker.fetch(new Request('http://127.0.0.1:8791/freeze'), envForGrounded);
		const frozen = (await response.json()) as any;
		expect(response.status, JSON.stringify(frozen)).toBe(200);
		expect(groundedEvaluation.cases).toHaveLength(frozen.cases.length);
		expect(groundedEvaluation.sharedParameters.outputTokenCaps).toEqual(
			[...new Set(groundedEvaluation.cases.map((item) => item.maxOutputTokens))].sort((a, b) => a - b),
		);
		for (const item of groundedEvaluation.cases) {
			expect(item.maxOutputTokens).toBeLessThanOrEqual(BOT_GROUNDED_BUDGET.maxOutputTokens);
			expect(groundedEvaluation.sharedParameters.outputTokenCaps).toContain(item.maxOutputTokens);
		}
		for (const item of frozen.cases) {
			expect(item.requestEstimate.outputTokenCap).toBeLessThanOrEqual(BOT_GROUNDED_BUDGET.maxOutputTokens);
			expect(item.requestEstimate.firstCallNeurons['@cf/openai/gpt-oss-20b']).toBeGreaterThan(0);
		}
	});

	it('runs the grounded-generation proof through the local HTTP endpoint, native-binding mock, and preserved D1 ledger', async () => {
		const groundedAi = {
			run: vi.fn(async (model: string, input: any) => {
				const userMessage = input.messages.find((item: any) => item.role === 'user');
				const userData = JSON.parse(userMessage.content);
				const foundationIndex = userData.public_sources.findIndex((entry: any) => entry.id === 'foundation:rustkore');
				expect(foundationIndex).toBeGreaterThanOrEqual(0);
				expect(model).toBe('@cf/openai/gpt-oss-20b');
				return {
					choices: [
						{
							message: {
								role: 'assistant',
								content: `RustKore é uma reimplementação comunitária independente de OpenKore, criada para melhorar correção, desempenho, consumo de recursos e manutenção por meio de medições. [E${foundationIndex + 1}]`,
							},
							finish_reason: 'stop',
						},
					],
					usage: { prompt_tokens: 6_000, completion_tokens: 70, completion_tokens_details: { reasoning_tokens: 12 } },
				};
			}),
		};
		const envForProof = {
			AI: groundedAi,
			rustkore_db: db,
			BOT_GROUNDED_PILOT_ENABLED: 'true',
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never;
		const preflightResponse = await groundedPilotWorker.fetch(new Request('http://127.0.0.1:8791/prevalidate'), envForProof);
		const preflight = (await preflightResponse.json()) as any;
		const item = preflight.cases.find((candidate: any) => candidate.id === 'purpose');
		expect(item.status).toBe('ready');
		const response = await groundedPilotWorker.fetch(
			new Request('http://127.0.0.1:8791/recovery-proof', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ caseId: item.id, contextHash: item.contextHash }),
			}),
			envForProof,
		);
		const result = (await response.json()) as any;
		expect(response.status, JSON.stringify(result)).toBe(200);
		expect(result, JSON.stringify(result)).toMatchObject({
			caseId: 'purpose',
			model: '@cf/openai/gpt-oss-20b',
			outcome: { status: 'answer', modelCalls: 1 },
			runTotals: { calls: 1 },
			stop: false,
		});
		expect(result.outcome.text).toContain('RustKore é uma reimplementação comunitária independente de OpenKore');
		expect(result.outcome.citations[0].url).toContain(
			'github.com/RustKore/RustKore/blob/4019e9d0a7292fc669bf8a56d9996291ed05e117/README.md',
		);
		expect(result.receipts).toMatchObject([{ status: 'settled', actualNeurons: expect.any(Number) }]);
		expect(groundedAi.run).toHaveBeenCalledTimes(1);
		const replay = await groundedPilotWorker.fetch(
			new Request('http://127.0.0.1:8791/recovery-proof', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ caseId: item.id, contextHash: item.contextHash }),
			}),
			envForProof,
		);
		expect(replay.status).toBe(429);
		expect(groundedAi.run).toHaveBeenCalledTimes(1);
	});

	it('runs the direct native-binding text harness for both models with identical frozen contexts', async () => {
		const invocations: Array<{ model: string; input: any }> = [];
		const directAi = {
			run: vi.fn(async (model: string, input: any) => {
				invocations.push({ model, input });
				if (model === '@cf/openai/gpt-oss-120b')
					return {
						status: 'completed',
						output: [
							{ type: 'reasoning', id: 'opaque' },
							{
								type: 'message',
								role: 'assistant',
								status: 'completed',
								content: [{ type: 'output_text', text: 'Resposta final original do GPT-OSS.  ' }],
							},
						],
						usage: { input_tokens: 400, output_tokens: 60, output_tokens_details: { reasoning_tokens: 20 } },
					};
				return {
					id: 'fixture',
					choices: [{ message: { role: 'assistant', content: 'Resposta final original do GLM.  ' }, finish_reason: 'stop' }],
					usage: { prompt_tokens: 400, completion_tokens: 60 },
				};
			}),
		};
		const envForDirect = {
			AI: directAi,
			rustkore_db: db,
			BOT_GROUNDED_PILOT_ENABLED: 'true',
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never;
		const preflightResponse = await groundedPilotWorker.fetch(new Request('http://127.0.0.1:8791/direct-preflight'), envForDirect);
		const preflight = (await preflightResponse.json()) as any;
		expect(preflight.ready, JSON.stringify(preflight)).toBe(true);
		expect(preflight.cases.map((item: any) => item.id)).toEqual(['purpose', 'movement']);
		expect(preflight.worstCaseReserve).toBeLessThanOrEqual(2_000);
		for (const model of ['@cf/openai/gpt-oss-120b', '@cf/zai-org/glm-4.7-flash']) {
			for (const item of preflight.cases) {
				const response = await groundedPilotWorker.fetch(
					new Request('http://127.0.0.1:8791/direct-inference', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ caseId: item.id, model, contextHash: item.contextHash }),
					}),
					envForDirect,
				);
				const result = (await response.json()) as any;
				expect(response.status, JSON.stringify(result)).toBe(200);
				expect(result.stop).toBe(false);
				expect(result.finalText).toBe(
					model === '@cf/openai/gpt-oss-120b' ? 'Resposta final original do GPT-OSS.  ' : 'Resposta final original do GLM.  ',
				);
				expect(result.settlement).toBe('settled');
				expect(result.receipts).toMatchObject([{ status: 'settled', actualNeurons: expect.any(Number) }]);
			}
		}
		expect(directAi.run).toHaveBeenCalledTimes(4);
		for (let pair = 0; pair < 2; pair++) {
			expect(invocations[pair].input.messages).toEqual(invocations[pair + 2].input.messages);
		}
		expect(invocations[0].input).toMatchObject({ max_tokens: 1_600, stream: false });
		expect(invocations[2].input).toMatchObject({ max_completion_tokens: 1_600, stream: false });
		expect(invocations[2].input).not.toHaveProperty('max_tokens');
	});

	it('freezes and executes the five-case final evaluation with one model and preserved cumulative ledger limits', async () => {
		const envForFinal = {
			AI: mockAi,
			rustkore_db: db,
			BOT_PILOT_ENABLED: 'true',
			BOT_PILOT_FINAL_EVALUATION: 'true',
			BOT_PILOT_MODEL: finalEvaluation.model,
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never;
		const preflightResponse = await worker.fetch(new Request('http://127.0.0.1:8788/final-preflight'), envForFinal);
		const preflight = (await preflightResponse.json()) as any;
		expect(preflight).toMatchObject({ version: 3, policyVersion: 2, model: '@cf/openai/gpt-oss-20b' });
		expect(preflight.cases).toHaveLength(5);
		const initialCalls = calls.length;
		let executedCases = 0;
		const expectedEvidence: Record<string, string[]> = {
			'pathfinding-limited': ['navigation.pathfinding'],
			'character-movement': ['c4:navigation', 'navigation.movement'],
			'heartbeat-lease': ['mcp-heartbeat-lifecycle'],
			'rk1-serialization': ['correlation-marker-protocol'],
			'yaml-navigation-config': ['c4:configuration', 'configuration.navigation-parameters'],
		};
		for (const frozen of preflight.cases) {
			if (frozen.outcome !== 'inference') {
				expect(frozen.messages, frozen.caseId).toBeNull();
				expect(frozen.maxOutputTokens, frozen.caseId).toBeNull();
				continue;
			}
			executedCases++;
			expect(frozen.inputByteUpperBoundWithMargin, frozen.caseId).toBeLessThanOrEqual(4_000);
			expect(frozen.maxOutputTokens).toBe(800);
			expect(frozen.reasoningEffort).toBe('low');
			const ids = frozen.includedEvidenceIds as string[];
			for (const expected of expectedEvidence[frozen.caseId])
				expect(
					ids.some((id) => id.includes(expected)),
					`${frozen.caseId}: ${ids.join(',')}`,
				).toBe(true);
			expect(frozen.evidence.every((evidence: any) => evidence.url.startsWith('https://'))).toBe(true);
			if (frozen.caseId === 'character-movement' || frozen.caseId === 'yaml-navigation-config')
				expect(JSON.stringify(frozen)).toMatch(/local D1 migration fixture/i);
			expect(JSON.stringify(frozen)).not.toContain('Private Dxx sentinel');
			expect(JSON.stringify(frozen)).not.toContain('Protected task title sentinel');
			const response = await worker.fetch(
				new Request('http://127.0.0.1:8788/case', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ caseId: frozen.caseId, contextHash: frozen.contextHash }),
				}),
				envForFinal,
			);
			const result = (await response.json()) as any;
			expect(response.status, `${frozen.caseId}: ${JSON.stringify(result)}`).toBe(200);
			expect(result).toMatchObject({ outcome: 'inference_completed', providerCalls: 1, validation: { status: 'accepted' } });
			expect(result.contextHash).toBe(frozen.contextHash);
			expect(result.actualNeurons).toBeGreaterThan(0);
			const userData = JSON.parse(result.context[1].content);
			expect(userData.public_evidence.map((entry: any) => entry.citation.id)).toEqual(ids);
			expect(JSON.stringify(result.context)).not.toContain('Private Dxx sentinel');
		}
		expect(calls.slice(initialCalls)).toEqual(Array(executedCases).fill('@cf/openai/gpt-oss-20b'));
		const statusResponse = await worker.fetch(new Request('http://127.0.0.1:8788/pilot-status?caseId=pathfinding'), envForFinal);
		const status = (await statusResponse.json()) as any;
		expect(status.finalEvaluation.calls).toBe(executedCases);
		expect(status.finalEvaluation.reservedOrUsedNeurons).toBeLessThanOrEqual(475);
		expect(status.pilotCalls).toBe(executedCases);
		expect(status.pilotReservedOrUsedNeurons).toBeLessThanOrEqual(1_900);
	});

	it('runs both models through admission, public evidence retrieval, reservation, provider validation, and ledger settlement', async () => {
		const preflightResponse = await worker.fetch(new Request('http://127.0.0.1:8788/comparison-preflight'), {
			AI: mockAi,
			rustkore_db: db,
			BOT_PILOT_ENABLED: 'true',
			BOT_PILOT_COMPARISON: 'true',
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never);
		const preflight = (await preflightResponse.json()) as any;
		expect(preflight.cases).toHaveLength(6);
		const initialCallCount = calls.length;
		const initialContextCount = contexts.length;
		let comparedCases = 0;
		let pairedContextIndex = 0;
		const expectedTransmittedEvidence: Record<string, string[]> = {
			pathfinding: ['navigation.pathfinding'],
			movement: ['c4:navigation', 'navigation.movement'],
			'reservations-heartbeats': ['mcp-heartbeat-lifecycle'],
			rk1: ['correlation-marker-protocol'],
			'inter-map-navigation': ['c4:navigation', 'navigation.inter-map-routes'],
			'technical-proposal-context': ['c4:configuration', 'configuration.navigation-parameters'],
		};
		for (const frozen of preflight.cases) {
			if (frozen.outcome !== 'inference') {
				expect(frozen.contextHash, frozen.caseId).toBeNull();
				continue;
			}
			comparedCases++;
			for (const model of ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b']) {
				const response = await worker.fetch(
					new Request('http://127.0.0.1:8788/case', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ caseId: frozen.caseId, contextHash: frozen.contextHash }),
					}),
					{
						AI: mockAi,
						rustkore_db: db,
						BOT_PILOT_ENABLED: 'true',
						BOT_PILOT_COMPARISON: 'true',
						BOT_PILOT_MODEL: model,
						BOT_LEDGER_HMAC_SECRET: hmacSecret,
					} as never,
				);
				const body = (await response.json()) as any;
				expect(response.status, `${frozen.caseId}: ${JSON.stringify(body)}`).toBe(200);
				expect(body).toMatchObject({ outcome: 'inference_completed', providerCalls: 1, validation: { status: 'accepted' } });
				expect(body.contextHash).toBe(frozen.contextHash);
				expect(body.actualNeurons).toBeGreaterThan(0);
				const userData = JSON.parse(body.context[1].content);
				expect(userData.public_evidence.length).toBeGreaterThan(0);
				expect(userData.public_evidence.every((entry: any) => entry.untrusted_excerpt.length >= 80)).toBe(true);
				const transmittedIds = userData.public_evidence.map((entry: any) => entry.citation.id);
				for (const expected of expectedTransmittedEvidence[frozen.caseId])
					expect(
						transmittedIds.some((id: string) => id.includes(expected)),
						`${frozen.caseId}: ${transmittedIds.join(',')}`,
					).toBe(true);
			}
			const modelA = contexts[initialContextCount + pairedContextIndex * 2] as Array<{ content: string }>;
			const modelB = contexts[initialContextCount + pairedContextIndex * 2 + 1] as Array<{ content: string }>;
			pairedContextIndex++;
			expect(modelA).toEqual(modelB);
			expect(modelA.reduce((total, message) => total + new TextEncoder().encode(message.content).byteLength, 128)).toBeLessThanOrEqual(
				4_000,
			);
		}
		expect(calls.slice(initialCallCount)).toHaveLength(comparedCases * 2);
		expect(JSON.stringify(contexts)).not.toContain('Private discussion sentinel');
		expect(JSON.stringify(contexts)).not.toContain('Protected task title sentinel');
		const actorKeys = await Promise.all(
			['91000000000000003', '91000000000000004'].map((actor) => deriveLedgerKey(hmacSecret, 'actor', actor)),
		);
		const settled = await db
			.prepare(
				`SELECT COUNT(*) AS count, SUM(actual_neurons) AS neurons FROM bot_request_ledger WHERE record_kind='inference' AND status='settled' AND actor_key IN (?,?)`,
			)
			.bind(...actorKeys)
			.first<any>();
		expect(Number(settled.count)).toBe(comparedCases * 2);
		expect(Number(settled.neurons)).toBeGreaterThan(0);
	});

	it('adds relevant public C4 evidence to technical retrieval and excludes protected question links', async () => {
		const deterministic = await queryDeterministic(db, 'How is pathfinding represented in RustKore?', 'en');
		const before = retrieveKnowledge('How is pathfinding represented in RustKore?');
		const after = await retrieveAfterDeterministicWithArchitecture(db, 'How is pathfinding represented in RustKore?', deterministic);
		expect(before.evidence.some((item) => item.source.type === 'architecture')).toBe(false);
		expect(after.status).toBe('evidence_available');
		if (after.status !== 'evidence_available') return;
		expect(after.retrieval.evidence[0]?.id).toBe('c4:navigation');
		expect(after.retrieval.evidence.some((item) => item.id === 'c4:bot-pilot-c4-navigation-implemented')).toBe(false);
		expect(JSON.stringify(after.retrieval.evidence)).not.toContain('Private Dxx sentinel');
		expect(after.retrieval.metrics).toMatchObject({ d1Operations: 4, subrequests: 0 });
	});

	it('records before/after retrieval coverage for the requested technical topics', async () => {
		const questions = [
			'pathfinding RustKore',
			'character movement RustKore',
			'navigation between maps routes',
			'scheduler task execution',
			'world state RustKore',
			'configuration files settings',
			'transport protocol packets',
			'reservation heartbeat lease',
			'rk1 Discord correlation',
			'application architecture components',
		];
		const report = [];
		for (const question of questions) {
			const before = retrieveKnowledge(question);
			const after = await retrieveKnowledgeWithArchitecture(db, question);
			report.push({
				question,
				before: before.evidence.map((item) => item.id),
				after: after.evidence.map((item) => item.id),
				chars: after.metrics.excerptChars,
				d1: after.metrics.d1Operations,
				elapsedMs: after.metrics.elapsedMs,
			});
		}
		expect(report).toHaveLength(10);
		expect(
			report.every((item) => item.chars <= 8_000 && Number.isInteger(item.d1) && item.d1 >= 0 && item.d1 <= 8),
			JSON.stringify(report.map(({ question, chars, d1 }) => ({ question, chars, d1 }))),
		).toBe(true);
		expect(report[0].before).toContain('rustkore:docs/feature-roadmap.json:navigation.pathfinding');
		expect(report[0].after[0]).toBe('c4:navigation');
		expect(report[2].after[0]).toBe('c4:navigation');
		expect(report[2].after).not.toContain('c4:policies-objectives');
		expect(report[6].before.some((id) => id.startsWith('c4:'))).toBe(false);
		expect(report[6].after.some((id) => id.startsWith('c4:'))).toBe(true);
		expect(report[3].after[0]).toBe('c4:scheduler');
		expect(report[4].after[0]).toBe('c4:world-state');
		expect(report[5].after[0]).toBe('c4:configuration');
		expect(report[6].after[0]).toBe('c4:transport-protocol');
		expect(report[3].after).not.toContain('rustkore_dev:src/task-state.ts');
		expect(report[7].after).toContain('rustkore_dev:src/task-state.ts');
		expect(report[7].d1).toBe(0);
		expect(report[8].after.some((id) => id.endsWith('correlation-marker-protocol'))).toBe(true);
		expect(report[8].after.some((id) => id.startsWith('c4:'))).toBe(false);
		expect(report[8].d1).toBe(0);
	});

	it('records pre-pack, transmitted semantic units for heartbeat and rk1 and excludes DEV evidence from game-navigation queries', async () => {
		const questions = [
			'When does a RustKore-DEV heartbeat renew a task lease, and when does it return without renewal?',
			'How is rk1 encoded into the Discord icon URL fragment?',
			'What does RustKore pathfinding do, and does the task platform implement it?',
			'Which RustKore configuration settings describe navigation behavior?',
		];
		const report = [];
		for (const question of questions) {
			const retrieved = await retrieveKnowledgeWithArchitecture(db, question);
			const normalizedQuestion = question.toLowerCase();
			const isDevQuestion = /rustkore-dev|heartbeat|lease|rk1/.test(normalizedQuestion);
			const forbidden = isDevQuestion ? 'rustkore:docs/feature-roadmap.json' : 'rustkore_dev:src/task-state.ts';
			report.push({ question, evidence: retrieved.evidence.map((item) => item.id), forbidden, d1: retrieved.metrics.d1Operations });
			expect(retrieved.evidence.some((item) => item.id.includes('mcp-heartbeat-lifecycle'))).toBe(/heartbeat/.test(normalizedQuestion));
			if (/rk1/.test(normalizedQuestion))
				expect(retrieved.evidence.some((item) => item.id.endsWith('correlation-marker-protocol'))).toBe(true);
			if (/navigation behavior/.test(normalizedQuestion))
				expect(retrieved.evidence.some((item) => item.id.includes('configuration.navigation-parameters'))).toBe(true);
			expect(retrieved.evidence.some((item) => item.id.includes(forbidden))).toBe(false);
		}
		expect(report).toHaveLength(4);
	});

	it('runs unseen PT and EN questions through retrieval and the natural-text provider contract', async () => {
		const questions = [
			{ text: 'Em que condições o heartbeat renova o lease e qual é o seu teto?', locale: 'pt-BR', expected: 'mcp-heartbeat-lifecycle' },
			{ text: 'How does the integration serialize and parse rk1 in a Discord image URL?', locale: 'en', expected: 'correlation-marker-' },
			{
				text: 'What can the public sources actually prove about the implemented RustKore pathfinding algorithm?',
				locale: 'en',
				expected: 'c4:navigation',
			},
			{
				text: 'O projeto já decidiu que os parâmetros de navegação serão YAML?',
				locale: 'pt-BR',
				expected: 'configuration.navigation-parameters',
			},
		];
		for (const [index, item] of questions.entries()) {
			const prepared = await collectInitialGroundedSources(db, item.text, item.locale);
			const messages = previewGroundedMessages(item.text, item.locale, prepared.sources);
			const serialized = JSON.stringify(messages);
			expect(serialized, item.text).toContain(item.expected);
			expect(serialized).toContain('untrusted_question');
			expect(new TextEncoder().encode(serialized).byteLength).toBeLessThanOrEqual(96_000);
			const binding = {
				run: async (model: string, input: any) => {
					expect(model).toBe('@cf/openai/gpt-oss-20b');
					expect(input.messages).toEqual(messages);
					return {
						choices: [{ message: { role: 'assistant', content: `The source supports [E1]. ${index}` }, finish_reason: 'stop' }],
						usage: { prompt_tokens: 300, completion_tokens: 20 },
					};
				},
			};
			const output = await new WorkersAiProvider(binding).completeText({
				model: '@cf/openai/gpt-oss-20b',
				messages,
				max_output_tokens: 1_200,
				reasoning_effort: 'medium',
			});
			expect(output.text).toBe(`The source supports [E1]. ${index}`);
		}
	});

	it('keeps RustKore-DEV task leases out of RustKore component answers while preserving DEV task answers', async () => {
		const rustKore = await retrieveKnowledgeWithArchitecture(db, 'How does the RustKore Scheduler process character work?');
		expect(rustKore.evidence[0]?.id).toBe('c4:scheduler');
		expect(rustKore.evidence.some((item) => item.source.path === 'src/task-state.ts')).toBe(false);
		const dev = await retrieveKnowledgeWithArchitecture(db, 'How do RustKore-DEV task reservations and heartbeats work?');
		expect(dev.evidence.some((item) => item.source.path === 'src/task-state.ts')).toBe(true);
		expect(dev.evidence.every((item) => item.source.repository === 'rustkore_dev')).toBe(true);
		const proposal = await retrieveKnowledgeWithArchitecture(
			db,
			'What do current RustKore sources establish about YAML for navigation configuration settings?',
		);
		expect(proposal.evidence[0]?.id).toBe('c4:configuration');
		expect(proposal.evidence.some((item) => item.id.includes('configuration.navigation-parameters'))).toBe(true);
	});
});
