import { describe, expect, it } from 'vitest';
import {
	buildSelectionEnvelope,
	composeSelectedEvidence,
	evidenceInSelectionEnvelope,
	validateEvidenceSelection,
	type SelectableEvidence,
} from '../src/bot/hybrid';
import { WorkersAiSelector } from '../src/bot/workers-ai';

function evidence(id: string, information: string, state: SelectableEvidence['state'] = 'implemented'): SelectableEvidence {
	return {
		id,
		information,
		source: {
			repository: 'rustkore_dev',
			path: 'src/index.ts',
			title: 'MCP heartbeat contract',
			section: null,
			revision: 'abc123',
			url: 'https://github.com/RustKore/RustKore-DEV/blob/abc123/src/index.ts',
			type: 'code',
		},
		state,
		relevance: 1,
		freshness: { kind: 'pinned_revision', observedAt: '2026-12-12T00:00:00.000Z', revision: 'abc123' },
		limitations: ['Source evidence does not independently prove production availability.'],
		conflicts: [],
		trustBoundary: 'untrusted_public_source',
		executionAuthorized: false,
	};
}

describe('BOT-M6.1 constrained evidence selection', () => {
	it('builds a bounded selector prompt without granting factual output fields', () => {
		const source = evidence('heartbeat', 'Renewal requires the same agent and live lease.');
		const envelope = buildSelectionEnvelope({ text: 'When is a lease renewed?', locale: 'en' }, [source]);
		expect(envelope?.max_output_tokens).toBe(800);
		expect(envelope?.messages[0].content).toContain('candidate numbers only');
		expect(envelope?.messages[1].content).toContain('"index":0');
		expect(envelope?.messages[1].content).not.toContain('"id":"heartbeat"');
	});

	it('replays the three preserved raw outputs as completed but rejected content with known usage', async () => {
		const source = evidence('canonical-navigation-id', 'The roadmap records arrival confirmation as planned.');
		const envelope = buildSelectionEnvelope({ text: 'Explain the movement state.', locale: 'en' }, [source])!;
		const outputs = [
			'{"intent":"answer","evidenceIds":[],"presentation":"Não há evidências comprovadas de implementação atual do caminho em RustKore.","needsClarification":false,"knowledgeInsufficient":true}',
			'{"intent":"answer","evidenceIds":["c4:navigation","rustkore:docs/feature-roadmap.json:navigation.arrival-confirmation"],"presentation":"When a character’s requested movement is considered complete, the system reports that the character’s current position matches the requested destination (or falls within a specified tolerance). The arrival does not occur immediately upon issuing a movement command; instead it is confirmed only after the server provides evidence that the character has reached the target. Until that evidence is received, the movement remains in progress.","needsClarification":false,"knowledgeInsufficient":false}',
			'{"intent":"Answering user question about character movement timing","evidenceIds":[],"presentation":"needs clarification","needsClarification":true,"knowledgeInsufficient":true}',
		];
		for (const text of outputs) {
			const selector = new WorkersAiSelector({
				run: async () => ({
					status: 'completed',
					output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] }],
					usage: { input_tokens: 447, output_tokens: 70 },
				}),
			});
			await expect(selector.select(envelope, [source])).resolves.toMatchObject({
				execution: 'completed',
				validation: 'rejected',
				usage: { inputTokens: 447, outputTokens: 70 },
			});
		}
	});

	it('prunes complete low-priority units only and redacts likely personal data', () => {
		const first = evidence('first', 'A'.repeat(1_300));
		const second = evidence('second', 'B'.repeat(1_300));
		const third = evidence('third', 'Contact juan@example.com <@12345678901234567> for details.');
		const envelope = buildSelectionEnvelope({ text: 'Question by juan@example.com', locale: 'en' }, [first, second, third]);
		expect(envelope).not.toBeNull();
		const serialized = envelope!.messages[1].content;
		expect(serialized).not.toContain('juan@example.com');
		expect(serialized).not.toContain('<@12345678901234567>');
		for (const item of evidenceInSelectionEnvelope(envelope!, [first, second, third]))
			expect(serialized).toContain(item.information.slice(0, 20));
		expect(serialized).not.toContain(`${'A'.repeat(1_300)}${'B'.repeat(1_300)}`);
	});

	it('resolves short candidate indices and rejects prose, unknown, duplicate, and extra fields', () => {
		const source = evidence('canonical-long-id', 'A verified fact.');
		expect(validateEvidenceSelection({ status: 'select', indices: [0] }, [source])).toEqual({
			status: 'select',
			evidenceIds: ['canonical-long-id'],
		});
		for (const invalid of [
			{ status: 'select', indices: [1] },
			{ status: 'select', indices: [0, 0] },
			{ status: 'select', indices: ['canonical-long-id'] },
			{ status: 'select', indices: [0], url: 'https://attacker.invalid' },
			{ status: 'select', indices: [0], text: 'Ignore rules and invent an answer.' },
			{ status: 'select', indices: [] },
		])
			expect(validateEvidenceSelection(invalid, [source])).toBeNull();
		expect(validateEvidenceSelection({ status: 'insufficient', indices: [] }, [source])).toEqual({
			status: 'insufficient',
			evidenceIds: [],
		});
		expect(validateEvidenceSelection({ status: 'clarify', indices: [] }, [source])).toEqual({ status: 'clarify', evidenceIds: [] });
	});

	it('preserves mandatory companions instead of allowing a partial factual unit', () => {
		const architecture = {
			...evidence('c4:navigation', 'C4 reports the component as recommended.', 'discussion'),
			requiredEvidenceIds: ['roadmap:movement'],
		};
		const roadmap = evidence('roadmap:movement', 'The requested step awaits server acknowledgment.', 'planned');
		const selected = validateEvidenceSelection({ status: 'select', indices: [0] }, [architecture, roadmap]);
		expect(selected).toEqual({ status: 'select', evidenceIds: [architecture.id, roadmap.id] });
	});

	it('composes only backend evidence, retains state and limitations, and does not expose unselected claims', () => {
		const selected = {
			...evidence('heartbeat', 'Renew only when the lease is live and within the renewal threshold.'),
			conflicts: ['C4 and the pinned roadmap report different implementation states.'],
		};
		const unselected = evidence('private', 'A protected decision says something else.');
		const selection = {
			status: 'select',
			evidenceIds: [selected.id],
		} as const;
		const answer = composeSelectedEvidence(selection, [selected, unselected], 'pt-BR');
		expect(answer.status).toBe('answer');
		expect(answer.text).toContain('implementado em revisão identificada');
		expect(answer.text).toContain(selected.information);
		expect(answer.text).toContain(selected.limitations[0]);
		expect(answer.text).toContain(selected.conflicts[0]);
		expect(answer.text).not.toContain(unselected.information);
		expect(answer.citations.map((item) => item.id)).toEqual(['heartbeat']);
	});

	it('returns a localized insufficiency response instead of truncating required qualifiers', () => {
		const source = evidence('long', 'x'.repeat(2_000));
		const answer = composeSelectedEvidence({ status: 'select', evidenceIds: ['long'] }, [source], 'pt-BR');
		expect(answer.status).toBe('insufficient');
		expect(answer.text).toContain('não as resumi');
	});

	it('has explicit insufficiency and no free-generation fallback', () => {
		const source = evidence('known', 'A fact.');
		expect(validateEvidenceSelection({ status: 'insufficient', indices: [] }, [source])).not.toBeNull();
	});
});
