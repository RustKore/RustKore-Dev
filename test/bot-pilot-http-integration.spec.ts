import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../scripts/bot-pilot-worker.js';
import { queryDeterministic } from '../src/bot/queries.js';
import { deriveLedgerKey } from '../src/bot/contracts.js';
import { retrieveKnowledge, retrieveKnowledgeWithArchitecture, retrieveAfterDeterministicWithArchitecture } from '../src/bot/knowledge.js';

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
	it('runs both models through admission, public evidence retrieval, reservation, provider validation, and ledger settlement', async () => {
		const preflightResponse = await worker.fetch(new Request('http://127.0.0.1:8788/comparison-preflight'), {
			AI: mockAi,
			rustkore_db: db,
			BOT_PILOT_ENABLED: 'true',
			BOT_PILOT_COMPARISON: 'true',
			BOT_LEDGER_HMAC_SECRET: hmacSecret,
		} as never);
		const preflight = (await preflightResponse.json()) as any;
		const frozen = preflight.cases.find((item: any) => item.caseId === 'pathfinding');
		for (const model of ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b']) {
			const response = await worker.fetch(
				new Request('http://127.0.0.1:8788/case', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ caseId: 'pathfinding', contextHash: frozen.contextHash }),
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
			expect(response.status, JSON.stringify(body)).toBe(200);
			expect(body).toMatchObject({ outcome: 'inference_completed', providerCalls: 1, validation: { status: 'accepted' } });
			expect(body.evidence.map((item: any) => item.id)).toEqual(['rustkore:docs/feature-roadmap.json:navigation.pathfinding']);
			expect(body.contextHash).toBe(frozen.contextHash);
			expect(body.actualNeurons).toBeGreaterThan(0);
		}
		expect(calls).toEqual(['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b']);
		expect(contexts[0]).toEqual(contexts[1]);
		const contextMessages = contexts[0] as Array<{ content: string }>;
		expect(
			contextMessages.reduce((total, message) => total + new TextEncoder().encode(message.content).byteLength, 128),
		).toBeLessThanOrEqual(4_000);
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
		expect(Number(settled.count)).toBe(2);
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
		expect(report.every((item) => item.chars <= 4_000 && [0, 4].includes(item.d1))).toBe(true);
		expect(report[0].before).toContain('rustkore:docs/feature-roadmap.json:navigation.pathfinding');
		expect(report[0].after[0]).toBe('c4:navigation');
		expect(report[2].after[0]).toBe('c4:navigation');
		expect(report[2].after).not.toContain('c4:policies-objectives');
		expect(report[6].before).toHaveLength(0);
		expect(report[6].after.some((id) => id.startsWith('c4:'))).toBe(true);
		expect(report[3].after[0]).toBe('c4:scheduler');
		expect(report[4].after[0]).toBe('c4:world-state');
		expect(report[5].after[0]).toBe('c4:configuration');
		expect(report[6].after[0]).toBe('c4:transport-protocol');
		expect(report[3].after).not.toContain('rustkore_dev:src/task-state.ts');
		expect(report[7].after).toContain('rustkore_dev:src/task-state.ts');
		expect(report[7].d1).toBe(0);
		expect(report[8].after).toContain('rustkore_dev:integrations/discord/correlation.ts');
		expect(report[8].after.some((id) => id.startsWith('c4:'))).toBe(false);
		expect(report[8].d1).toBe(0);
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
		expect(proposal.evidence.some((item) => item.id === 'c4:navigation')).toBe(true);
	});
});
