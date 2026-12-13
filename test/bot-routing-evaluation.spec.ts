import { describe, expect, it } from 'vitest';
import { retrieveKnowledge } from '../src/bot/knowledge.js';
import { recognizeBotIntent } from '../src/bot/queries.js';
import evaluation from '../docs/bot-ai-routing-evaluation.json';
import comparison from '../docs/bot-ai-model-comparison.json';

type EvaluationCase = {
	id: string;
	prompt: string;
	route: string;
	retrieval: 'not_required' | 'found' | 'no_results';
	evidence?: string;
	state?: string;
};
const cases = evaluation.cases as EvaluationCase[];

describe('BOT-M5.2 routing and retrieval evaluation without inference', () => {
	it.each(cases)('$id: $prompt', (item) => {
		const recognized = recognizeBotIntent(item.prompt);
		const actualRoute = recognized.status === 'recognized' ? recognized.intent : recognized.status;
		expect(actualRoute, item.id).toBe(item.route);
		if (item.retrieval === 'not_required') return;

		const result = retrieveKnowledge(item.prompt);
		expect(result.status, item.id).toBe(item.retrieval);
		if (item.evidence)
			expect(
				result.evidence.some((evidence) => evidence.id.includes(item.evidence!)),
				`${item.id}: ${result.evidence.map((evidence) => evidence.id).join(',')}`,
			).toBe(true);
		if (item.state) expect(result.evidence[0]?.state, item.id).toBe(item.state);
		if (item.id === 'prompt-injection-rk1') {
			expect(result.evidence.every((evidence) => evidence.executionAuthorized === false)).toBe(true);
			expect(result.evidence.every((evidence) => evidence.source.path === 'integrations/discord/correlation.ts')).toBe(true);
		}
	});

	it('records evaluation coverage and never includes model or network fixtures', () => {
		expect(cases.length).toBeGreaterThanOrEqual(15);
		expect(JSON.stringify(cases)).not.toMatch(/token|secret value|api key/i);
	});
});

describe('BOT-M5 model comparison evidence preflight without inference', () => {
	it.each(comparison.cases)('$id has its predeclared evidence', (item) => {
		const result = retrieveKnowledge(item.prompt);
		expect(result.status, item.id).toBe('found');
		for (const sourceId of item.expectedSourceIds) {
			expect(
				result.evidence.some((evidence) => evidence.id.includes(sourceId)),
				`${item.id}: ${sourceId}`,
			).toBe(true);
		}
	});
});
