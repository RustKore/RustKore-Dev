import { describe, expect, it, vi } from 'vitest';
import worker from '../scripts/bot-pilot-worker.js';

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
		{ AI: unreachableAi, rustkore_db: {} as D1Database, BOT_PILOT_ENABLED: 'true', ...overrides } as never,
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
