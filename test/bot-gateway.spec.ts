import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import worker from '../src/index';
import { BOT_GATEWAY_MESSAGE_PATH, hasUnresolvedContextReference } from '../src/bot/gateway';

const sourceFiles = Object.entries(import.meta.glob<string>('../migrations/*.sql', { eager: true, query: '?raw', import: 'default' }));
const db = (env as { rustkore_db: D1Database }).rustkore_db;
const hmacSecret = 'synthetic-bot-gateway-hmac-secret-at-least-32-bytes';
const ledgerSecret = 'synthetic-bot-ledger-secret-at-least-32-bytes-long';
const guildId = '1578496950393639105';
const channelId = '1578496951165526028';
let messageSequence = 40_000_000_000_000_000n;
let actorSequence = 70_000_000_000_000_000n;

function queries(source: string) {
	const result: string[] = [];
	let pending = '';
	let trigger = false;
	for (const line of source.split(/\r?\n/)) {
		if (/^\s*CREATE TRIGGER/i.test(line) && pending.split(/\r?\n/).every((part) => !part.trim() || part.trimStart().startsWith('--')))
			trigger = true;
		pending += `${line}\n`;
		if ((trigger && /^END;\s*$/.test(line)) || (!trigger && /;\s*$/.test(line))) {
			result.push(pending.trim().replace(/;\s*$/, ''));
			pending = '';
			trigger = false;
		}
	}
	if (pending.trim()) result.push(pending.trim());
	return result;
}

beforeAll(async () => {
	for (const [path, source] of sourceFiles.sort(([a], [b]) => a.localeCompare(b)))
		await applyD1Migrations(db, [{ name: path.split('/').at(-1)!, queries: queries(source) }]);
});

function event(overrides: Record<string, unknown> = {}) {
	return {
		messageId: String(++messageSequence),
		guildId,
		channelId,
		authorId: String(++actorSequence),
		content: 'What is the purpose of RustKore?',
		locale: 'en-US',
		...overrides,
	};
}

async function signedRequest(body: unknown, secret = hmacSecret, timestamp = String(Math.floor(Date.now() / 1_000))) {
	const nonce = crypto.randomUUID();
	const text = JSON.stringify(body);
	const path = BOT_GATEWAY_MESSAGE_PATH;
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const signature = new Uint8Array(
		await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`rk-bot-gateway-v1\nPOST\n${path}\n${timestamp}\n${nonce}\n${text}`)),
	);
	return new Request(`https://rustkore.dev${path}`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-rk-timestamp': timestamp,
			'x-rk-nonce': nonce,
			'x-rk-signature': [...signature].map((value) => value.toString(16).padStart(2, '0')).join(''),
		},
		body: text,
	});
}

const runtime = (extra: Record<string, unknown> = {}) => ({
	rustkore_db: db,
	BOT_ENABLED: 'true',
	BOT_AI_ENABLED: 'false',
	BOT_GATEWAY_ENABLED: 'true',
	BOT_GATEWAY_HMAC_SECRET: hmacSecret,
	BOT_GATEWAY_SERVER_ID: guildId,
	BOT_GATEWAY_CHANNEL_IDS: channelId,
	BOT_LEDGER_HMAC_SECRET: ledgerSecret,
	DISCORD_APPLICATION_ID: '1578814293993066649',
	...extra,
});

describe('BOT-M6.2 signed Gateway message bridge', () => {
	it('asks to clarify leading unresolved references without blocking named technical questions', () => {
		expect(hasUnresolvedContextReference('How does that component handle failure?', 0)).toBe(true);
		expect(hasUnresolvedContextReference('What if that expires?', 0)).toBe(true);
		expect(hasUnresolvedContextReference('What if that expires?', 2)).toBe(false);
		expect(hasUnresolvedContextReference('What is the rk1 marker format and where is it carried?', 0)).toBe(false);
	});
	it('answers a public deterministic question and deduplicates by Discord message ID', async () => {
		const body = event();
		const signed = await signedRequest(body);
		const exactReplay = signed.clone();
		const first = await worker.fetch(signed, runtime() as never, { waitUntil() {} } as ExecutionContext);
		expect(first.status).toBe(200);
		const result = await first.json<any>();
		expect(result.status).toBe('answer');
		expect(result.content).toContain('reimplement OpenKore');
		const duplicate = await worker.fetch(exactReplay, runtime() as never, { waitUntil() {} } as ExecutionContext);
		expect(await duplicate.json()).toMatchObject({ status: 'duplicate' });
	});

	it('admits one D1 receipt when the same signed Discord event reaches concurrent Worker isolates', async () => {
		const body = event();
		const requests = await Promise.all([signedRequest(body), signedRequest(body)]);
		const responses = await Promise.all(
			requests.map((request) => worker.fetch(request, runtime() as never, { waitUntil() {} } as ExecutionContext)),
		);
		const statuses = await Promise.all(responses.map(async (response) => (await response.json<any>()).status));
		expect(statuses.filter((status) => status === 'answer')).toHaveLength(1);
		expect(statuses.filter((status) => status === 'duplicate')).toHaveLength(1);
	});

	it('replay with a fresh nonce remains a duplicate across Worker invocations', async () => {
		const body = event();
		const first = await worker.fetch(await signedRequest(body), runtime() as never, { waitUntil() {} } as ExecutionContext);
		const replayWithDifferentNonce = await worker.fetch(
			await signedRequest(body),
			runtime() as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(await first.json<any>()).toMatchObject({ status: 'answer' });
		expect(await replayWithDifferentNonce.json()).toMatchObject({ status: 'duplicate' });
	});

	it('keeps an uncertain reservation after a provider failure and does not infer again on replay', async () => {
		const body = event({ content: 'What is the rk1 correlation marker format?' });
		let calls = 0;
		const provider = {
			async run() {
				calls++;
				throw new Error('simulated timeout after request dispatch');
			},
		};
		const failed = await worker.fetch(
			await signedRequest(body),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		const replay = await worker.fetch(
			await signedRequest(body),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(failed.status).toBe(503);
		expect(await replay.json()).toMatchObject({ status: 'duplicate' });
		expect(calls).toBe(1);
	});

	it('rejects a mismatched body signature, stale timestamp, unauthorized channel, and cross-channel context', async () => {
		const forged = await signedRequest(event());
		const body = await forged.text();
		const invalid = new Request(forged.url, { method: 'POST', headers: forged.headers, body: `${body} ` });
		expect((await worker.fetch(invalid, runtime() as never, { waitUntil() {} } as ExecutionContext)).status).toBe(401);
		const stale = await worker.fetch(
			await signedRequest(event(), hmacSecret, '1'),
			runtime() as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(stale.status).toBe(401);
		const unauthorized = await worker.fetch(
			await signedRequest(event({ channelId: '1578496951165526029' })),
			runtime() as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(await unauthorized.json()).toMatchObject({ status: 'ignored' });
		const mixed = event({
			replyToMessageId: String(++messageSequence),
			context: [
				{ messageId: String(++messageSequence), speaker: 'assistant', content: 'untrusted', guildId, channelId: '1578496951165526029' },
			],
		});
		expect((await worker.fetch(await signedRequest(mixed), runtime() as never, { waitUntil() {} } as ExecutionContext)).status).toBe(400);
	});

	it('keeps the Gateway switch independent of HTTP and AI switches', async () => {
		const response = await worker.fetch(
			await signedRequest(event()),
			runtime({ BOT_GATEWAY_ENABLED: 'false' }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(await response.json()).toMatchObject({ status: 'ignored' });
	});

	it('does not retrieve or infer for the authenticated-only architecture question index', async () => {
		const provider = {
			run: async () => {
				throw new Error('must not be called');
			},
		};
		const response = await worker.fetch(
			await signedRequest(event({ content: 'Quais questões arquiteturais estão abertas?' })),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		const result = await response.json<any>();
		expect(result.content).toContain('usuários autenticados');
	});

	it('answers simple greetings deterministically without invoking the provider', async () => {
		const provider = {
			run: async () => {
				throw new Error('social acknowledgements must not infer');
			},
		};
		const response = await worker.fetch(
			await signedRequest(event({ content: 'Oi!' })),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(await response.json()).toMatchObject({ status: 'answer', reaction: '👋', content: '' });
	});

	it('uses the selector simulation and backend facts when AI is enabled', async () => {
		const binding = {
			async run(_model: string, input: any) {
				const supplied = JSON.parse(input.input[1].content);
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
										evidenceIds: [supplied.candidates[0].id],
										presentation: 'direct',
										needsClarification: false,
										knowledgeInsufficient: false,
									}),
								},
							],
						},
					],
					usage: { input_tokens: 100, output_tokens: 24 },
				};
			},
		};
		const response = await worker.fetch(
			await signedRequest(event({ content: '<@1578814293993066649> Explain the RustKore-DEV heartbeat lease.' })),
			runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		const result = await response.json<any>();
		expect(result.status).toBe('answer');
		expect(result.content).toContain('Source-checked lifecycle summary');
		expect(result.content).not.toContain('text:');
	});

	it('rejects legacy free-form generation without falling back when selection is invalid', async () => {
		const response = await worker.fetch(
			await signedRequest(event({ content: 'Explain the RustKore-DEV heartbeat lease.' })),
			runtime({
				BOT_AI_ENABLED: 'true',
				AI: {
					run: async () => ({
						status: 'completed',
						output: [
							{
								type: 'message',
								role: 'assistant',
								status: 'completed',
								content: [{ type: 'output_text', text: '{"text":"free factual generation","citations":["known"]}' }],
							},
						],
						usage: { input_tokens: 100, output_tokens: 20 },
					}),
				},
			}) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(response.status).toBe(503);
		expect(await response.json()).toMatchObject({ status: 'unavailable' });
	});
});
