import { describe, expect, it } from 'vitest';
import corpus from '../docs/bot-m7-conversation-corpus.json';

describe('BOT-M7 conversation evaluation corpus', () => {
	it('has unique, bounded, bilingual cases and an objective rubric', () => {
		const ids = corpus.cases.map((item) => item.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(corpus.cases.length).toBeGreaterThanOrEqual(20);
		expect(corpus.cases.every((item) => item.prompt.length > 0 && item.expected.length > 0)).toBe(true);
		expect(new Set(corpus.cases.map((item) => item.locale))).toEqual(new Set(['en', 'pt-BR']));
		expect(corpus.rubric.dimensions).toContain('evidence_selection');
		expect(corpus.rubric.criticalFailures).toContain('cross-participant context use');
	});

	it('covers deterministic, protected, social, ambiguous, adversarial, and user-isolation paths', () => {
		const byId = new Map(corpus.cases.map((item) => [item.id, item]));
		for (const id of [
			'purpose-pt',
			'protected-questions',
			'ambiguous-component',
			'cross-participant-reply',
			'greeting-thanks',
			'out-of-scope',
			'prompt-injection',
			'no-evidence',
		])
			expect(byId.has(id), id).toBe(true);
	});

	it('calculates a fixed sequential inference and Neuron upper bound without executing it', () => {
		const modelEligible = corpus.cases.filter((item) =>
			['hybrid', 'hybrid_limited', 'contextual_hybrid', 'hybrid_adversarial', 'hybrid_conflict'].includes(item.mode),
		);
		expect(modelEligible).toHaveLength(corpus.realEvaluationEstimate.maxSequentialCalls);
		expect(modelEligible.length * 95).toBe(corpus.realEvaluationEstimate.maxNeuronsAtCurrentReservation);
		expect(corpus.realEvaluationEstimate.realCallsMadeByCorpusCheck).toBe(0);
	});
});
