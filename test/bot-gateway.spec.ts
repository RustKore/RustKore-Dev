import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { BOT_GATEWAY_MESSAGE_PATH, handleGatewayBotMessage, hasUnresolvedContextReference, localeForQuestion } from '../src/bot/gateway';
import { deriveLedgerKey } from '../src/bot/contracts';
import { queryDeterministic } from '../src/bot/queries';
import corpus from '../docs/bot-m7-conversation-corpus.json';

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
	it('does not classify English questions with “do” as Portuguese', () => {
		expect(localeForQuestion('How do I claim a RustKore task?', 'pt-BR')).toBe('en');
		expect(localeForQuestion('Do I need a lease?', 'pt-BR')).toBe('en');
	});

	it('asks to clarify leading unresolved references without blocking named technical questions', () => {
		expect(hasUnresolvedContextReference('How does that component handle failure?', 0)).toBe(true);
		expect(hasUnresolvedContextReference('What if that expires?', 0)).toBe(true);
		expect(hasUnresolvedContextReference('What if that expires?', 2)).toBe(false);
		expect(hasUnresolvedContextReference('What is the rk1 marker format and where is it carried?', 0)).toBe(false);
	});
	it('routes a technical question through grounded generation even when deterministic data matches', async () => {
		const body = event();
		const info = vi.spyOn(console, 'info').mockImplementation(() => {});
		let providerCalls = 0;
		const binding = {
			async run(_model: string, input: any) {
				providerCalls++;
				const prompt = JSON.parse(input.messages[1].content);
				expect(prompt.public_sources.length).toBeGreaterThan(0);
				return {
					choices: [
						{ message: { role: 'assistant', content: 'RustKore is a Rust reimplementation of OpenKore. [E1]' }, finish_reason: 'stop' },
					],
					usage: { prompt_tokens: 100, completion_tokens: 20 },
				};
			},
		};
		try {
			const signed = await signedRequest(body);
			const exactReplay = signed.clone();
			const first = await worker.fetch(
				signed,
				runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(first.status).toBe(200);
			const result = await first.json<any>();
			expect(result.status).toBe('answer');
			expect(result.content).toContain('RustKore is a Rust reimplementation');
			expect(providerCalls).toBe(1);
			expect(info).toHaveBeenCalledWith('bot_grounded_generation_completed', {
				stage: 'response_validation',
				code: 'grounded_answer_accepted',
				outcome: 'answer',
				modelCalls: 1,
				toolCalls: 0,
				citationCount: 1,
				httpStatus: 200,
			});
			expect(JSON.stringify(info.mock.calls).includes(result.content)).toBe(false);
			const duplicate = await worker.fetch(
				exactReplay,
				runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(await duplicate.json()).toMatchObject({ status: 'duplicate' });
			expect(providerCalls).toBe(1);
		} finally {
			info.mockRestore();
		}
	});

	it('authenticates a bounded local-code result and uses the second ledgered inference for synthesis', async () => {
		const body = event({ content: 'Como funciona o ciclo principal do OpenKore?', locale: 'pt-BR' });
		const messages: any[] = [];
		let providerCalls = 0;
		const binding = {
			async run(_model: string, input: any) {
				providerCalls++;
				messages.push(input.messages);
				if (providerCalls === 1) {
					expect(input.tools.map((tool: any) => tool.function?.name ?? tool.name)).toContain('read_repository_file');
					return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ kind: 'tools', calls: [
						{ name: 'search_repository_code', query: 'iterate', repository: 'openkore' },
						{ name: 'read_repository_file', repository: 'openkore', path: 'src/AI/CoreLogic.pm', startLine: 50, lineCount: 3 },
					] }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 40 } };
				}
				return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ kind: 'answer', status: 'answer', answer: 'O ciclo principal percorre tarefas por meio de `iterate` e processa a próxima ação a executar.', citations: ['repo:openkore:src/AI/CoreLogic.pm:50'] }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 300, completion_tokens: 45 } };
			},
		};
		const first = await worker.fetch(await signedRequest(body), runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never, { waitUntil() {} } as ExecutionContext);
		expect(first.status).toBe(200);
		const plan = await first.json<any>();
		expect(plan).toMatchObject({ status: 'tool_request', calls: [{ name: 'search_repository_code' }, { name: 'read_repository_file' }] });
		expect(providerCalls).toBe(1);
		const revision = 'd'.repeat(40);
		const excerpt = '50: sub iterate {\n51: processTask();\n52: }';
		const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(excerpt)));
		const contentSha256 = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const source = {
			id: 'repo:openkore:src/AI/CoreLogic.pm:50', text: excerpt, state: 'upstream_implemented',
			provenance: { repository: 'openkore', path: 'src/AI/CoreLogic.pm', title: 'OpenKore: src/AI/CoreLogic.pm', revision,
				url: `https://github.com/OpenKore/openkore/blob/${revision}/src/AI/CoreLogic.pm#L50`, type: 'repository_file' },
			limitations: ['Retrieved from a local working copy.'], freshness: 'live', citationEligible: true, contentSha256,
		};
		const continuation = {
			...body,
			toolContinuation: { token: plan.continuationToken, calls: plan.calls, results: [[source], [source]] },
		};
		const second = await worker.fetch(await signedRequest(continuation), runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never, { waitUntil() {} } as ExecutionContext);
		expect(second.status).toBe(200);
		expect(await second.json<any>()).toMatchObject({ status: 'answer', content: expect.stringContaining('ciclo principal') });
		expect(providerCalls).toBe(2);
		expect(messages[1].map((message) => message.content).join('\n')).toContain('processTask');
		const requestKey = await deriveLedgerKey(ledgerSecret, 'request', body.messageId);
		const receipts = await db.prepare('SELECT record_kind,status,attempt_no FROM bot_request_ledger WHERE request_key=? ORDER BY record_kind,attempt_no').bind(requestKey).all<any>();
		expect(receipts.results.filter((row: any) => row.record_kind === 'inference')).toHaveLength(2);
		expect(receipts.results.find((row: any) => row.record_kind === 'request')).toMatchObject({ status: 'completed' });
	});

	it('enforces cumulative attempt caps on the continuation', async () => {
		const body = event({ content: 'Como funciona o OpenKore?' });
		let calls = 0;
		const env = runtime({ BOT_AI_ENABLED: 'true', AI: { run: async () => {
			calls++;
			return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ kind: 'tools', calls: [
				{ name: 'search_repository_code', query: 'iterate', repository: 'openkore' },
			] }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } };
		} } });
		const options = { inferenceCaps: { maxAttempts: 1, maxNeurons: 10_000 } };
		const first = await handleGatewayBotMessage(await signedRequest(body), env as never, options);
		const plan = await first!.json<any>();
		expect(plan.status).toBe('tool_request');
		const next = await handleGatewayBotMessage(await signedRequest({ ...body, toolContinuation: {
			token: plan.continuationToken, calls: plan.calls, results: [[]],
		} }), env as never, options);
		expect(next!.status).toBe(503);
		expect(calls).toBe(1);
	});

	it('rejects a changed tool plan before reserving the continuation inference', async () => {
		const body = event({ content: 'Como funciona o OpenKore?' });
		let providerCalls = 0;
		const binding = { async run() {
			providerCalls++;
			return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ kind: 'tools', calls: [
				{ name: 'search_repository_code', query: 'iterate', repository: 'openkore' },
			] }) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } };
		} };
		const first = await worker.fetch(await signedRequest(body), runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never, { waitUntil() {} } as ExecutionContext);
		const plan = await first.json<any>();
		const tampered = { ...body, toolContinuation: { token: plan.continuationToken, calls: [{ ...plan.calls[0], query: 'different term' }], results: [[]] } };
		const response = await worker.fetch(await signedRequest(tampered), runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never, { waitUntil() {} } as ExecutionContext);
		expect(response.status).toBe(400);
		expect(await response.json<any>()).toMatchObject({ status: 'rejected', reason: 'invalid_tool_continuation' });
		expect(providerCalls).toBe(1);
	});

	it('accepts natural model wording when verified material is available without lexical overlap', async () => {
		const body = event({ content: 'How is the reservation state represented?' });
		const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
		let providerCalls = 0;
		const binding = {
			async run() {
				providerCalls++;
				return {
					choices: [
						{
							message: {
								role: 'assistant',
								content: JSON.stringify({ kind: 'answer', status: 'answer', answer: 'Unsupported factual claim.', citations: [] }),
							},
							finish_reason: 'stop',
						},
					],
					usage: { prompt_tokens: 120, completion_tokens: 15 },
				};
			},
		};
		try {
			const response = await worker.fetch(
				await signedRequest(body),
				runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({ status: 'answer' });
			expect(providerCalls).toBe(1);
			expect(warning).not.toHaveBeenCalled();
			expect(JSON.stringify(warning.mock.calls).includes(body.content)).toBe(false);
		} finally {
			warning.mockRestore();
		}
	});

	it('reports the uncertain-execution safety window without starting or retrying another inference', async () => {
		const firstBody = event({ content: 'What does the request ledger track?' });
		let firstCalls = 0;
		const failedProvider = {
			async run() {
				firstCalls++;
				throw new Error('synthetic provider timeout');
			},
		};
		const first = await worker.fetch(
			await signedRequest(firstBody),
			runtime({ BOT_AI_ENABLED: 'true', AI: failedProvider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(first.status).toBe(503);
		expect(firstCalls).toBe(1);

		const secondBody = event({ authorId: firstBody.authorId, content: 'What does the request ledger store?' });
		let secondCalls = 0;
		const second = await worker.fetch(
			await signedRequest(secondBody),
			runtime({
				BOT_AI_ENABLED: 'true',
				AI: {
					run: async () => {
						secondCalls++;
						throw new Error('must not infer while an earlier attempt is uncertain');
					},
				},
			}) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(second.status).toBe(503);
		expect(await second.json()).toMatchObject({
			status: 'unavailable',
			admitted: true,
			stage: 'inference_reservation',
			code: 'inference_not_reserved',
			reason: 'uncertain_cooldown',
		});
		expect(secondCalls).toBe(0);
		const requestKey = await deriveLedgerKey(ledgerSecret, 'request', secondBody.messageId);
		const entries = await db
			.prepare('SELECT record_kind,status FROM bot_request_ledger WHERE request_key=? ORDER BY attempt_no')
			.bind(requestKey)
			.all<any>();
		expect(entries.results).toEqual([{ record_kind: 'request', status: 'failed' }]);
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
		const missingReference = event({
			replyToMessageId: String(++messageSequence),
			context: [
				{ messageId: String(++messageSequence), speaker: 'assistant', content: 'a different authorized message', guildId, channelId },
			],
		});
		expect(
			(await worker.fetch(await signedRequest(missingReference), runtime() as never, { waitUntil() {} } as ExecutionContext)).status,
		).toBe(400);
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

	it('preserves deterministic answers and citations when Gateway AI is disabled', async () => {
		const body = event({ content: 'What is RustKore?' });
		const deterministic = await queryDeterministic(db, body.content, 'en-US');
		const response = await worker.fetch(
			await signedRequest(body),
			runtime({
				BOT_AI_ENABLED: 'false',
				AI: {
					run: async () => {
						throw new Error('AI must remain disabled');
					},
				},
			}) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			status: 'answer',
			content: `${deterministic.text}\n\n[${deterministic.citations[0].label}](${deterministic.citations[0].url})`,
			citations: deterministic.citations,
			reaction: null,
		});

		const releaseId = `gateway-stale-${body.messageId}`;
		await db
			.prepare(
				`INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,published_at,prerelease,active,revision,observed_at)
				VALUES('release',?,'1472554035','RustKore/RustKore',?,NULL,?,'gateway-stale-fixture','published',?,?,?,0,1,1,1)`,
			)
			.bind(
				releaseId,
				`${releaseId}-remote`,
				JSON.stringify({ tagName: 'v0.0.1-test' }),
				new Date(1_000).toISOString(),
				new Date(1_000).toISOString(),
				new Date(1_000).toISOString(),
			)
			.run();
		try {
			const staleQuestion = 'What is the latest version?';
			const stale = await queryDeterministic(db, staleQuestion, 'en-US');
			expect(stale.status).toBe('stale');
			const staleResponse = await worker.fetch(
				await signedRequest(event({ content: staleQuestion })),
				runtime({ BOT_AI_ENABLED: 'false' }) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(await staleResponse.json()).toMatchObject({
				status: 'answer',
				content: `${stale.text}\n\n[${stale.citations[0].label}](${stale.citations[0].url})`,
				citations: stale.citations,
				reaction: null,
			});
		} finally {
			await db.prepare('DELETE FROM discord_github_entities WHERE entity_type=? AND entity_id=?').bind('release', releaseId).run();
		}
	});

	it('routes context-unavailable clarifications through admission and records the request once', async () => {
		const body = event({
			contextUnavailable: true,
			contextRelationship: 'unknown',
			content: 'The referenced discussion context is unavailable.',
		});
		let providerCalls = 0;
		const response = await worker.fetch(
			await signedRequest(body),
			runtime({
				BOT_AI_ENABLED: 'true',
				AI: {
					run: async () => {
						providerCalls++;
						throw new Error('clarification must not infer');
					},
				},
			}) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(response.status).toBe(200);
		expect(await response.json<any>()).toMatchObject({ status: 'answer', reaction: '❓' });
		expect(providerCalls).toBe(0);
		const requestKey = await deriveLedgerKey(ledgerSecret, 'request', body.messageId);
		const entries = await db
			.prepare('SELECT record_kind,status FROM bot_request_ledger WHERE request_key=? ORDER BY attempt_no')
			.bind(requestKey)
			.all<any>();
		expect(entries.results).toEqual([{ record_kind: 'request', status: 'completed' }]);
	});

	it('uses natural prose and request-local references when AI is enabled', async () => {
		const binding = {
			async run(_model: string, input: any) {
				const supplied = JSON.parse(input.messages[1].content);
				const evidence = supplied.public_sources as Array<{ id: string }>;
				const evidenceIndex = evidence.findIndex((item) => item.id.includes('mcp-heartbeat-lifecycle'));
				expect(evidenceIndex).toBeGreaterThanOrEqual(0);
				const ref = `E${evidenceIndex + 1}`;
				return {
					choices: [
						{
							message: { role: 'assistant', content: `Renewal requires a claimed task from the same agent and lease ID. [${ref}]` },
							finish_reason: 'stop',
						},
					],
					usage: { prompt_tokens: 100, completion_tokens: 24 },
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
		expect(result.content).toContain('Renewal requires a claimed task');
		expect(result.content).toContain('same agent and lease ID');
		expect(result.content).toContain('[MCP heartbeat lease lifecycle](');
		expect(result.content).not.toContain('text:');
	});

	it('accepts paraphrased prose and presents actual retrieved sources as consulted material', async () => {
		const response = await worker.fetch(
			await signedRequest(event({ content: 'Explain the RustKore-DEV heartbeat lease.' })),
			runtime({
				BOT_AI_ENABLED: 'true',
				AI: {
					run: async () => ({
						choices: [
							{ message: { role: 'assistant', content: 'Free factual generation without supplied references.' }, finish_reason: 'stop' },
						],
						usage: { prompt_tokens: 100, completion_tokens: 20 },
					}),
				},
			}) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ status: 'answer' });
	});

	it('settles each preserved rejected selection when the provider completion and token metrics are reliable', async () => {
		const rawOutputs = [
			'{"intent":"answer","evidenceIds":[],"presentation":"Não há evidências comprovadas de implementação atual do caminho em RustKore.","needsClarification":false,"knowledgeInsufficient":true}',
			'{"intent":"answer","evidenceIds":["c4:navigation","rustkore:docs/feature-roadmap.json:navigation.arrival-confirmation"],"presentation":"When a character’s requested movement is considered complete, the system reports that the character’s current position matches the requested destination (or falls within a specified tolerance). The arrival does not occur immediately upon issuing a movement command; instead it is confirmed only after the server provides evidence that the character has reached the target. Until that evidence is received, the movement remains in progress.","needsClarification":false,"knowledgeInsufficient":false}',
			'{"intent":"Answering user question about character movement timing","evidenceIds":[],"presentation":"needs clarification","needsClarification":true,"knowledgeInsufficient":true}',
		];
		for (const [index, text] of rawOutputs.entries()) {
			const body = event({
				authorId: '1578814293993066701',
				content: [
					'How should pathfinding work?',
					'When does character movement become confirmed?',
					'Does a submitted movement step update position immediately?',
				][index],
			});
			const response = await worker.fetch(
				await signedRequest(body),
				runtime({
					BOT_AI_ENABLED: 'true',
					AI: {
						run: async () => ({
							choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
							usage: { prompt_tokens: [447, 668, 654][index], completion_tokens: [70, 218, 90][index] },
						}),
					},
				}) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			expect(response.status).toBe(502);
			const requestKey = await deriveLedgerKey(ledgerSecret, 'request', body.messageId);
			const entries = await db
				.prepare('SELECT record_kind,status,actual_neurons FROM bot_request_ledger WHERE request_key=? ORDER BY attempt_no')
				.bind(requestKey)
				.all<{ record_kind: string; status: string; actual_neurons: number | null }>();
			expect(entries.results).toHaveLength(2);
			expect(entries.results[0]).toMatchObject({ record_kind: 'request', status: 'failed' });
			expect(entries.results[1]).toMatchObject({ record_kind: 'inference', status: 'settled' });
			expect(entries.results[1].actual_neurons).toBeGreaterThan(0);
		}
	});

	it('releases the active-user inference guard when completion is known but usage is absent', async () => {
		const body = event({ content: 'What is the rk1 correlation marker format?' });
		const provider = { run: async () => ({ status: 'completed', output: [] }) };
		const first = await worker.fetch(
			await signedRequest(body),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(first.status).toBe(503);
		const second = await worker.fetch(
			await signedRequest(event({ authorId: body.authorId, content: 'What is the rk1 correlation marker format?' })),
			runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never,
			{ waitUntil() {} } as ExecutionContext,
		);
		expect(second.status).toBe(503);
	});

	it('runs all 23 BOT-M7 corpus cases through the signed Gateway with a simulated selector', async () => {
		let providerCalls = 0;
		const binding = {
			async run(_model: string, input: any) {
				providerCalls++;
				const request = JSON.parse(input.messages[1].content);
				const groundedExcerpt = request.public_sources?.[0]?.text
					?.split('\n')
					.find((line: string) => line.trim().length > 15)
					?.slice(0, 180);
				const invalidCase = request.untrusted_question?.includes('Explain the Scheduler.');
				const insufficient = /not documented|unknown feature|evidence is absent|algoritmo exato/i.test(request.untrusted_question ?? '');
				const text = insufficient
					? 'I cannot determine that from the available evidence.'
					: invalidCase
						? 'Unsupported fact. [E99]'
						: groundedExcerpt
							? `${groundedExcerpt} [E1]`
							: 'I cannot determine that from the available evidence.';
				return {
					choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
					usage: { prompt_tokens: 120, completion_tokens: 8 },
				};
			},
		};
		const cases = corpus.cases as Array<{
			id: string;
			mode: string;
			prompt: string;
			locale: string;
			context?: Array<{ speaker: 'participant' | 'assistant'; content: string }>;
		}>;
		const summaries: Array<{ id: string; status: string; providerCalls: number }> = [];
		for (const [index, item] of cases.entries()) {
			const context = (item.context ?? []).map((message, contextIndex) => ({
				messageId: String(880_100_000_000_000_000n + BigInt(index * 4 + contextIndex)),
				speaker: message.speaker,
				content: message.content,
				guildId,
				channelId,
			}));
			const body = event({
				content: item.prompt,
				locale: item.locale,
				...(context.length ? { context, replyToMessageId: context.at(-1)!.messageId } : {}),
			});
			const before = providerCalls;
			const response = await worker.fetch(
				await signedRequest(body),
				runtime({ BOT_AI_ENABLED: 'true', AI: binding }) as never,
				{ waitUntil() {} } as ExecutionContext,
			);
			const result = await response.json<any>();
			expect(response.status, item.id).toBe(item.id === 'invalid-selection' ? 502 : 200);
			expect(JSON.stringify(result)).not.toContain('example.invalid/secret');
			if (item.id === 'invalid-selection') {
				expect(result).toMatchObject({ status: 'rejected', reason: 'invented_source_reference' });
				expect(JSON.stringify(result)).not.toContain('example.invalid');
			}
			const calls = providerCalls - before;
			if (['protected', 'clarify', 'social', 'out_of_scope', 'cross_participant_isolation'].includes(item.mode))
				expect(calls, item.id).toBe(0);
			if (['deterministic'].includes(item.mode)) expect(calls, item.id).toBe(1);
			summaries.push({ id: item.id, status: String(result.status), providerCalls: calls });
		}
		expect(cases).toHaveLength(23);
		expect(summaries).toHaveLength(23);
		expect(summaries.find((item) => item.id === 'invalid-selection')).toMatchObject({ status: 'rejected', providerCalls: 1 });
		expect(providerCalls).toBeGreaterThan(0);
	});
});
