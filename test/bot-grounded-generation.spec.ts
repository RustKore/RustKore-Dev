import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import botLedgerMigration from '../migrations/0041_bot_request_ledger.sql?raw';
import botActorIndexMigration from '../migrations/0042_bot_request_actor_day_index.sql?raw';
import botCompletedUsageMigration from '../migrations/0043_bot_ledger_completed_usage_unknown.sql?raw';
import glmCompleteChatCompletion from './fixtures/glm-4.7-flash-complete.chat-completion.json';
import glmTruncatedChatCompletion from './fixtures/glm-4.7-flash-truncated.chat-completion.json';
import { BotBudgetLedger } from '../src/bot/budget';
import { BOT_GROUNDED_BUDGET, maximumInferenceNeurons } from '../src/bot/config';
import { normalizeRequest } from '../src/bot/contracts';
import {
	createGroundedToolExecutor,
	collectInitialGroundedSources,
	foundationalKnowledgeSources,
	runGroundedConversation,
	groundedInferenceTimeoutMs,
	GROUNDED_DISCORD_DELIVERY_RESERVE_MS,
	GROUNDED_LEDGER_SETTLEMENT_RESERVE_MS,
	GROUNDED_RUNTIME_SAFETY_MARGIN_MS,
	type GroundedProvider,
	type GroundedSource,
} from '../src/bot/grounded-generation';
import { WorkersAiProvider, WorkersAiProviderError, type WorkersAiTextInput } from '../src/bot/workers-ai';
import sourceCatalog from '../src/bot/public-source-catalog.json';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
const migrationQueries = (sql: string) =>
	sql
		.split(';')
		.map((query) => query.trim())
		.filter(Boolean);
let idCounter = BigInt(Date.now()) * 10_000n;
const nextId = () => String(++idCounter);

beforeAll(async () => {
	await applyD1Migrations(db, [
		{ name: '0041_bot_request_ledger.sql', queries: migrationQueries(botLedgerMigration) },
		{ name: '0042_bot_request_actor_day_index.sql', queries: migrationQueries(botActorIndexMigration) },
		{ name: '0043_bot_ledger_completed_usage_unknown.sql', queries: migrationQueries(botCompletedUsageMigration) },
	]);
});

async function request(text: string, locale = 'pt-BR') {
	const context = {
		visibility: 'public_project' as const,
		serverId: '12345678901234567',
		channelId: '22345678901234567',
		conversationId: '22345678901234567',
		relationship: 'new_message' as const,
		references: [],
	};
	const validated = await normalizeRequest(
		{
			requestId: nextId(),
			transport: 'discord_http',
			serverId: context.serverId,
			channelId: context.channelId,
			actorId: nextId(),
			actorKind: 'human',
			text,
			locale,
			addressed: true,
		},
		context,
		'test-secret-that-is-longer-than-thirty-two-bytes',
	);
	if (!validated.ok) throw new Error(validated.error);
	return validated.value;
}

function source(id: string, text: string, state = 'planned'): GroundedSource {
	return {
		id,
		text,
		state,
		provenance: {
			repository: 'rustkore',
			path: 'docs/feature-roadmap.json',
			title: `Public source ${id}`,
			revision: '4019e9d0a7292fc669bf8a56d9996291ed05e117',
			url: 'https://github.com/RustKore/RustKore/blob/4019e9d0a7292fc669bf8a56d9996291ed05e117/docs/feature-roadmap.json',
			type: 'roadmap',
		},
		limitations: ['Roadmap intent does not establish implementation or production availability.'],
		freshness: 'pinned',
	};
}

function simulatedProvider(outputs: string[], seen?: WorkersAiTextInput[]) {
	let call = 0;
	return {
		provider: {
			completeText: async (input) => {
				seen?.push(input);
				return { text: outputs[call++], usage: { inputTokens: 700, outputTokens: 180, reasoningTokens: 60 } };
			},
		} satisfies GroundedProvider,
		calls: () => call,
	};
}

describe('experimental evidence-grounded generation', () => {
	it('returns verified-repository tools to the Gateway and resumes on exactly the second inference', async () => {
		const req = await request('Como funciona o ciclo principal do OpenKore?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const code = source('repo:openkore:src/AI/CoreLogic.pm:50', '50: sub iterate {\n51:   processTask();\n52: }', 'upstream_implemented');
		code.provenance = {
			repository: 'openkore', path: 'src/AI/CoreLogic.pm', title: 'OpenKore: src/AI/CoreLogic.pm',
			revision: 'd'.repeat(40), url: `https://github.com/OpenKore/openkore/blob/${'d'.repeat(40)}/src/AI/CoreLogic.pm#L50`, type: 'repository_file_excerpt',
		};
		const seen: WorkersAiTextInput[] = [];
		let providerCall = 0;
		const provider: GroundedProvider = { completeText: async (input) => {
			seen.push(input);
			providerCall++;
			return providerCall === 1
				? { text: '', toolCalls: [{ name: 'search_repository_code', arguments: { query: 'iterate', repository: 'openkore' } }], usage: { inputTokens: 700, outputTokens: 160 } }
				: { text: JSON.stringify({ kind: 'answer', status: 'answer', answer: 'O ciclo principal percorre as tarefas por `iterate`.', citations: [code.id] }), usage: { inputTokens: 900, outputTokens: 120 } };
		} };
		const planned = await runGroundedConversation(
			{ request: req, initialSources: [], provider, ledger, model: '@cf/zai-org/glm-4.7-flash', deferRepositoryTools: true },
			async () => [],
		);
		expect(planned).toMatchObject({ status: 'tool_request', modelCalls: 1, calls: [{ name: 'search_repository_code', repository: 'openkore', query: 'iterate' }] });
		expect((await ledger.snapshot()).reservedNeurons).toBe(0);
		const continued = await runGroundedConversation(
			{ request: req, initialSources: [], provider, ledger, model: '@cf/zai-org/glm-4.7-flash', externalToolResults: [code], externalToolCallCount: 1 },
			async () => [],
		);
		expect(continued).toMatchObject({ status: 'answer', modelCalls: 1, toolCalls: 1 });
		expect(continued.status === 'answer' && continued.text).toContain('ciclo principal');
		expect(providerCall).toBe(2);
		expect(seen[0].tools?.map((tool) => tool.name)).toContain('search_repository_code');
		expect(seen[1].messages.map((message) => message.content).join('\n')).toContain('processTask');
		expect((await ledger.snapshot()).usedNeurons).toBeGreaterThan(0);
	});

	it('keeps read evidence ahead of duplicate discovery metadata and the evidence cap', async () => {
		const req = await request('Explique a rotina.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const code = source('repo:openkore:src/AI/CoreLogic.pm:1', '1: sub actualRoutine', 'upstream_implemented');
		code.provenance = {
			...code.provenance,
			repository: 'openkore',
			path: 'src/AI/CoreLogic.pm',
			revision: 'd'.repeat(40),
			url: `https://github.com/OpenKore/openkore/blob/${'d'.repeat(40)}/src/AI/CoreLogic.pm#L1`,
		};
		const discovery = { ...code, text: 'File path: src/AI/CoreLogic.pm', citationEligible: false };
		const metadata = Array.from({ length: 20 }, (_, index) => ({
			...discovery,
			id: `discovery-${index}`,
		}));
		const seen: WorkersAiTextInput[] = [];
		const provider: GroundedProvider = {
			completeText: async (input) => {
				seen.push(input);
				return {
					text: JSON.stringify({ kind: 'answer', status: 'answer', answer: 'A rotina é actualRoutine.', citations: [code.id] }),
					usage: { inputTokens: 700, outputTokens: 120 },
				};
			},
		};
		const planning = await runGroundedConversation(
			{
				request: req,
				initialSources: [],
				provider: {
					completeText: async () => ({
						text: '',
						toolCalls: [{ name: 'read_repository_file', arguments: { repository: 'openkore', path: 'src/AI/CoreLogic.pm' } }],
						usage: { inputTokens: 700, outputTokens: 120 },
					}),
				},
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
				deferRepositoryTools: true,
			},
			async () => [],
		);
		expect(planning.status).toBe('tool_request');
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
				externalToolResults: [{ ...code, text: '1: sub actualRoutine' }, discovery, ...metadata, { ...code, text: '1: sub actualRoutine { processAction() }' }],
				externalToolCallCount: 2,
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'answer' });
		expect(seen[0].messages.map((message) => message.content).join('\n')).toContain('processAction()');
	});

	it('fits evidence to the complete synthesis prompt', async () => {
		const req = await request('Explique a rotina.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const planning = await runGroundedConversation({
			request: req, initialSources: [], ledger, model: '@cf/zai-org/glm-4.7-flash', deferRepositoryTools: true,
			provider: { completeText: async () => ({ text: '', toolCalls: [{ name: 'search_repository_code', arguments: { query: 'routine' } }], usage: { inputTokens: 700, outputTokens: 120 } }) },
		}, async () => []);
		expect(planning.status).toBe('tool_request');
		const seen: WorkersAiTextInput[] = [];
		const provider: GroundedProvider = { completeText: async (input) => {
			seen.push(input);
			return { text: JSON.stringify({ kind: 'answer', status: 'answer', answer: 'A rotina processa ações.', citations: ['source-0'] }), usage: { inputTokens: 700, outputTokens: 120 } };
		} };
		const evidence = Array.from({ length: 6 }, (_, index) => source(`source-${index}`, 'ação '.repeat(3_600)));
		const result = await runGroundedConversation({ request: req, initialSources: [], externalToolResults: evidence, provider, ledger, model: '@cf/zai-org/glm-4.7-flash' }, async () => []);
		expect(result.status).toBe('answer');
		expect(new TextEncoder().encode(seen[0].messages.map((message) => message.content).join('\n')).byteLength + 512).toBeLessThanOrEqual(96_000);
	});

	it('stops HTTP repository retrieval when the shared tool deadline expires', async () => {
		let calls = 0;
		const fetcher: typeof fetch = async () => { calls++; return new Response(); };
		const execute = createGroundedToolExecutor(db, 'pt-BR', fetcher);
		const results = await execute({ name: 'search_repository_code', repository: 'openkore', query: 'iterate' }, { deadlineAt: performance.now() - 1 });
		expect(results).toEqual([]);
		expect(calls).toBe(0);
	});

	it('reads public pinned code for HTTP interactions without the Gateway', async () => {
		const sha = 'a'.repeat(40);
		const urls: string[] = [];
		const fetcher: typeof fetch = async (input) => {
			const url = String(input);
			urls.push(url);
			if (url.endsWith('/repos/OpenKore/openkore')) return Response.json({ private: false, visibility: 'public', full_name: 'OpenKore/openkore', default_branch: 'master' });
			if (url.endsWith('/commits/master')) return Response.json({ sha });
			if (url.includes('/git/trees/')) return Response.json({ tree: [{ path: 'src/AI.pm', type: 'blob', mode: '100644' }] });
			if (new URL(url).hostname === 'raw.githubusercontent.com') return new Response('sub iterate { return 1; }');
			throw new Error('Unexpected URL');
		};
		const execute = createGroundedToolExecutor(db, 'pt-BR', fetcher);
		const found = await execute({ name: 'search_repository_code', repository: 'openkore', query: 'iterate' });
		expect(found[0].text).toContain('sub iterate');
		const discovered = await execute({ name: 'find_repository_files', repository: 'openkore', query: 'AI.pm' });
		expect(discovered.some((item) => item.citationEligible && item.text.includes('sub iterate'))).toBe(true);
		const read = await execute({ name: 'read_repository_file', repository: 'openkore', path: 'src/AI.pm' });
		expect(read[0].provenance.revision).toBe(sha);
		expect(urls.some((url) => { const parsed = new URL(url); return parsed.hostname === 'raw.githubusercontent.com' && parsed.pathname === `/OpenKore/openkore/${sha}/src/AI.pm`; })).toBe(true);
		await expect(execute({ name: 'read_repository_file', repository: 'openkore', path: '../private.rs' })).rejects.toThrow();
	});

	it('ships pinned discovery metadata for three repositories without embedding source text', () => {
		expect(sourceCatalog.schemaVersion).toBe(3);
		expect(sourceCatalog.lookup.symbolExact.iterate.length).toBeGreaterThan(0);
		const stride = sourceCatalog.indexStride;
		const iterateRepositories = new Set(
			sourceCatalog.lookup.symbolExact.iterate.map((id) => sourceCatalog.files[Math.floor(id / stride)].repository),
		);
		expect(iterateRepositories).toEqual(new Set(['openkore']));
		const heartbeatRepositories = new Set(
			sourceCatalog.lookup.symbolExact.heartbeat.map((id) => sourceCatalog.files[Math.floor(id / stride)].repository),
		);
		expect(heartbeatRepositories).toContain('rustkore_dev');
		const projectNameRepositories = new Set(
			sourceCatalog.lookup.symbolExact.rustkore.map((id) => sourceCatalog.files[Math.floor(id / stride)].repository),
		);
		expect(projectNameRepositories).toContain('rustkore');
		expect(sourceCatalog.generatedFrom.openkore.sha).toBe('d5594be8a106666ab7b507390011df57cb357638');
		expect(
			sourceCatalog.files.some(
				(file) =>
					file.repository === 'openkore' && file.path === 'src/AI/CoreLogic.pm' && file.symbols.some((symbol) => symbol.name === 'iterate'),
			),
		).toBe(true);
		expect(
			sourceCatalog.files.some(
				(file) =>
					file.repository === 'rustkore_dev' &&
					file.path === 'src/index.ts' &&
					file.symbols.some((symbol) => symbol.name.includes('heartbeat')),
			),
		).toBe(true);
		expect(sourceCatalog.files.some((file) => file.repository === 'rustkore' && file.path === 'README.md')).toBe(true);
		expect(sourceCatalog.files.every((file) => !Object.hasOwn(file, 'content') && !Object.hasOwn(file, 'text'))).toBe(true);
		expect(sourceCatalog.files.every((file) => new Set(file.symbols.map((symbol) => symbol.name)).size === file.symbols.length)).toBe(true);
	});

	it('discovers and reads a schema-v3 catalog symbol before final synthesis within two model calls', async () => {
		const req = await request('Como funciona o símbolo iterate do OpenKore?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const catalog = structuredClone(sourceCatalog);
		const file = catalog.files.find((item) => item.repository === 'openkore' && item.path === 'src/AI/CoreLogic.pm')!;
		const symbol = file.symbols.find((item) => item.name === 'iterate')!;
		const sourceText = 'sub iterate {\n\treturn processWipeOldActors();\n}\n';
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourceText));
		file.sizeBytes = new TextEncoder().encode(sourceText).byteLength;
		file.sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		symbol.start = 0;
		symbol.end = sourceText.length;
		symbol.lineStart = 1;
		symbol.lineEnd = 3;
		const providerInputs: WorkersAiTextInput[] = [];
		const mock = simulatedProvider(
			[
				JSON.stringify({
					kind: 'tools',
					calls: [{ name: 'search_project_knowledge', query: 'AI::CoreLogic iterate', repository: 'openkore' }],
				}),
				JSON.stringify({
					kind: 'answer',
					status: 'answer',
					answer: 'O ciclo iterate chama etapas como processWipeOldActors.',
					citations: [`source:openkore:src/AI/CoreLogic.pm:iterate:${file.revision}`],
				}),
			],
			providerInputs,
		);
		const fetched: string[] = [];
		const executeTool = createGroundedToolExecutor(
			db,
			'pt-BR',
			async (input) => {
				fetched.push(String(input));
				return new Response(sourceText, { headers: { 'content-length': String(new TextEncoder().encode(sourceText).byteLength) } });
			},
			catalog,
		);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [], provider: mock.provider, ledger, model: '@cf/zai-org/glm-4.7-flash' },
			executeTool,
		);
		expect(result).toMatchObject({ status: 'answer', modelCalls: 2, toolCalls: 1 });
		expect(mock.calls()).toBe(2);
		expect(fetched).toContain(`https://raw.githubusercontent.com/OpenKore/openkore/${file.revision}/src/AI/CoreLogic.pm`);
		const finalSynthesisInput = providerInputs[1].messages.map((message) => message.content).join('\n');
		expect(finalSynthesisInput).toContain('sub iterate {');
		expect(finalSynthesisInput).toContain('processWipeOldActors');
		expect(result.citations.map((item) => item.id)).toContain(`source:openkore:src/AI/CoreLogic.pm:iterate:${file.revision}`);
	});

	it('reads the requested occurrence when a file has repeated symbol names', async () => {
		const catalog = structuredClone(sourceCatalog);
		const file = catalog.files.find((item) => item.repository === 'openkore' && item.path === 'src/Utils.pm')!;
		const symbols = file.symbols.filter((item) => item.name.startsWith('getClientDist@'));
		expect(symbols).toHaveLength(2);
		const sourceText = "sub getClientDist { return 'first'; }\nsub getClientDist { return 'second'; }\n";
		const secondStart = sourceText.indexOf('sub getClientDist', sourceText.indexOf('sub getClientDist') + 1);
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourceText));
		file.sizeBytes = new TextEncoder().encode(sourceText).byteLength;
		file.sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		for (const symbol of symbols) {
			symbol.start = symbol.name === symbols[0].name ? 0 : secondStart;
			symbol.end = sourceText.indexOf('\n', symbol.start);
		}
		const executor = createGroundedToolExecutor(
			db,
			'pt-BR',
			async () => new Response(sourceText, { headers: { 'content-length': String(file.sizeBytes) } }),
			catalog,
		);
		const result = await executor({
			name: 'read_public_repository_source',
			repository: 'openkore',
			path: 'src/Utils.pm',
			symbol: symbols[1].name,
		});
		expect(result).toHaveLength(1);
		expect(result[0].id).toContain(symbols[1].name);
		expect(result[0].text).toContain("sub getClientDist { return 'second'; }");
		expect(result[0].text).not.toContain("sub getClientDist { return 'first'; }");
	});

	it('keeps the two RustKore institutional foundations available and adds OpenKore upstream evidence', () => {
		const sources = foundationalKnowledgeSources();
		const rustkore = sources.find((item) => item.provenance.repository === 'rustkore')!;
		const platform = sources.find((item) => item.provenance.repository === 'rustkore_dev')!;
		const openkore = sources.find((item) => item.provenance.repository === 'openkore')!;
		expect(sources).toHaveLength(3);
		expect(rustkore.text).toContain('independent, community-driven Rust reimplementation of [OpenKore]');
		expect(rustkore.text).toContain('coordination service is [RustKore]');
		expect(platform.text).toContain('This repository contains the RustKore collaboration platform');
		expect(platform.provenance.revision).toBe('7152fef190dc0bc80c9bef142bfe5027bcb06631');
		expect(openkore.text).toContain('custom client and intelligent automated assistant for Ragnarok Online');
		expect(openkore.provenance).toMatchObject({
			repository: 'openkore',
			path: 'README.md',
			revision: 'd5594be8a106666ab7b507390011df57cb357638',
		});
		const scoped = foundationalKnowledgeSources('What is OpenKore?');
		expect(scoped).toHaveLength(1);
		expect(scoped[0].provenance.repository).toBe('openkore');
	});

	it('accepts natural prose without JSON or citation markers when relevant evidence was recovered', async () => {
		const req = await request('What is OpenKore?', 'en');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const sourceText =
			'OpenKore is a custom client and intelligent automated assistant for Ragnarok Online, free, open source, and cross-platform.';
		const answer = simulatedProvider(['OpenKore is a free, cross-platform custom client and automated assistant for Ragnarok Online.']);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('openkore-readme', sourceText, 'implemented')],
				provider: answer.provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'answer', modelCalls: 1 });
		if (result.status !== 'answer') return;
		expect(result.text).toContain('OpenKore is a free, cross-platform custom client');
		expect(result.text).toContain('Sources consulted:');
		expect(result.citations.map((citation) => citation.id)).toEqual(['openkore-readme']);
	});

	it('accepts citation-free insufficient and clarification states but still rejects uncited facts', async () => {
		const req = await request('Which movement algorithm is implemented?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const uncertain = simulatedProvider([
			JSON.stringify({ kind: 'answer', status: 'insufficient', answer: 'O roadmap define requisitos, mas não determina o algoritmo.' }),
		]);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [], provider: uncertain.provider, ledger, model: '@cf/openai/gpt-oss-20b' },
			async () => [],
		);
		expect(result).toMatchObject({
			status: 'insufficient',
			text: 'O roadmap define requisitos, mas não determina o algoritmo.',
			citations: [],
		});

		const next = await request('Which algorithm does Navigation use?');
		await ledger.beginInteractionRequest(next.requestKey, next.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const factual = simulatedProvider([JSON.stringify({ kind: 'answer', status: 'answer', answer: 'Navigation uses A*.', citations: [] })]);
		const rejected = await runGroundedConversation(
			{
				request: next,
				initialSources: [source('navigation', 'Roadmap requirements only.')],
				provider: factual.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(rejected).toMatchObject({ status: 'answer' });

		const portuguese = await request('O que é o OpenKore?', 'pt');
		await ledger.beginInteractionRequest(portuguese.requestKey, portuguese.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const portugueseAnswer = simulatedProvider(['OpenKore é um cliente personalizado e um assistente automatizado para Ragnarok Online.']);
		const localized = await runGroundedConversation(
			{
				request: portuguese,
				initialSources: [source('openkore-readme', 'OpenKore is a custom client and intelligent automated assistant for Ragnarok Online.')],
				provider: portugueseAnswer.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(localized).toMatchObject({ status: 'answer' });

		const conciseQuestion = await request('O que é OpenKore?', 'pt');
		await ledger.beginInteractionRequest(conciseQuestion.requestKey, conciseQuestion.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const conciseAnswer = simulatedProvider(['OpenKore é gratuito e de código aberto.']);
		const concise = await runGroundedConversation(
			{
				request: conciseQuestion,
				initialSources: [source('openkore-readme', 'OpenKore is free and open source.')],
				provider: conciseAnswer.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(concise).toMatchObject({ status: 'answer' });

		const platformQuestion = await request('What operating systems does OpenKore support?', 'en');
		await ledger.beginInteractionRequest(platformQuestion.requestKey, platformQuestion.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const platformAnswer = simulatedProvider(['OpenKore is cross-platform. It runs on Linux. [E1]']);
		const platformAnswerResult = await runGroundedConversation(
			{
				request: platformQuestion,
				initialSources: [source('openkore-platforms', 'OpenKore is cross-platform; the README lists Linux, Windows and macOS.')],
				provider: platformAnswer.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(platformAnswerResult).toMatchObject({ status: 'answer' });
	});

	it('accepts natural and cross-language paraphrases while validating reference identity', async () => {
		const sourceText = 'OpenKore is a custom client and intelligent automated assistant for Ragnarok Online.';
		const req = await request('What is OpenKore?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const unsupportedClause = simulatedProvider([
			JSON.stringify({
				kind: 'answer',
				status: 'answer',
				answer: 'OpenKore is a custom client. It is written in C++.',
				citations: ['openkore'],
			}),
		]);
		const unsupported = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('openkore', sourceText)],
				provider: unsupportedClause.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(unsupported).toMatchObject({ status: 'answer' });

		const unmarkedRequest = await request('What is OpenKore?');
		await ledger.beginInteractionRequest(unmarkedRequest.requestKey, unmarkedRequest.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const unmarkedFalseClaim = simulatedProvider(['OpenKore is a paid, proprietary client for Ragnarok Online.']);
		const unsupportedUnmarked = await runGroundedConversation(
			{
				request: unmarkedRequest,
				initialSources: [source('openkore', 'OpenKore is a free and open-source custom client for Ragnarok Online.')],
				provider: unmarkedFalseClaim.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(unsupportedUnmarked).toMatchObject({ status: 'answer' });

		for (const { locale, text } of [
			{ locale: 'en', text: 'OpenKore is free, not paid or proprietary.' },
			{ locale: 'pt-BR', text: 'OpenKore é gratuito, não é pago nem proprietário.' },
		]) {
			const negativeRequest = await request('What is OpenKore?', locale);
			await ledger.beginInteractionRequest(negativeRequest.requestKey, negativeRequest.actorKey, {
				dailyRequests: 5_000,
				dailyRequestsPerActor: 500,
			});
			const negativeAnswer = simulatedProvider([text]);
			const negativeResult = await runGroundedConversation(
				{
					request: negativeRequest,
					initialSources: [source('openkore', 'OpenKore is a free and open-source custom client for Ragnarok Online.')],
					provider: negativeAnswer.provider,
					ledger,
					model: '@cf/openai/gpt-oss-20b',
				},
				async () => [],
			);
			expect(negativeResult, `${locale}: ${text}`).toMatchObject({ status: 'answer' });
		}

		const next = await request('What is OpenKore?');
		await ledger.beginInteractionRequest(next.requestKey, next.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const wrongCitation = simulatedProvider([
			JSON.stringify({
				kind: 'answer',
				status: 'answer',
				answer: 'OpenKore is a custom client.',
				citations: ['worker-heartbeat'],
			}),
		]);
		const irrelevant = await runGroundedConversation(
			{
				request: next,
				initialSources: [
					source('openkore', sourceText),
					source('worker-heartbeat', 'Worker heartbeat telemetry reports CPU and runtime health.'),
				],
				provider: wrongCitation.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(irrelevant).toMatchObject({ status: 'answer' });
	});

	it('allows technical identifiers and validates supplied source limitations', async () => {
		const req = await request('Explain the C4 architecture.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const technical = simulatedProvider(['The architecture uses (C4) to describe components and their relationships. [E1]']);
		const acceptedIdentifier = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('c4-architecture', 'The architecture uses the C4 model to describe components and relationships.')],
				provider: technical.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(acceptedIdentifier).toMatchObject({ status: 'answer' });

		const next = await request('What does this source prove about runtime availability?');
		await ledger.beginInteractionRequest(next.requestKey, next.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const excerpt = source('source-iterate', 'sub iterate { return processWipeOldActors(); }', 'implemented');
		excerpt.limitations = [
			'Public source at the pinned repository revision; this does not establish production deployment or runtime availability.',
		];
		const qualified = simulatedProvider([
			JSON.stringify({
				kind: 'answer',
				status: 'answer',
				answer: 'The iterate subroutine calls processWipeOldActors. This does not establish production deployment or runtime availability.',
				citations: ['E1'],
			}),
		]);
		const acceptedLimitation = await runGroundedConversation(
			{
				request: next,
				initialSources: [excerpt],
				provider: qualified.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(acceptedLimitation).toMatchObject({ status: 'answer' });
	});

	it('maps short natural-text references only to the institutional sources actually supplied', async () => {
		const req = await request('O que é o RustKore e por que estamos desenvolvendo esse projeto?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const sources = foundationalKnowledgeSources();
		const rustKoreReference = sources.findIndex((item) => item.id === 'foundation:rustkore') + 1;
		const devReference = sources.findIndex((item) => item.id === 'foundation:rustkore_dev') + 1;
		const prose = simulatedProvider([
			`RustKore é uma reimplementação comunitária de OpenKore [E${rustKoreReference}]. A plataforma RustKore-DEV coordena contribuições, mas não é o software [E${devReference}].`,
		]);
		const result = await runGroundedConversation(
			{ request: req, initialSources: foundationalKnowledgeSources(), provider: prose.provider, ledger, model: '@cf/openai/gpt-oss-20b' },
			async () => [],
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer' });
		if (result.status !== 'answer') return;
		expect(result.text).toContain('RustKore é uma reimplementação comunitária de OpenKore.');
		expect(result.citations.map((citation) => citation.id)).toEqual(['foundation:rustkore', 'foundation:rustkore_dev']);
	});

	it('rejects the real completed GLM fixture when it contains an invented reference', async () => {
		const req = await request('O que é o RustKore e como ele difere da plataforma RustKore-DEV?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const provider = new WorkersAiProvider({
			async run() {
				return glmCompleteChatCompletion;
			},
		});
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [
					source('institutional-dev', 'RustKore-DEV is the collaboration platform, separate from the software repository.'),
					source('institutional-rustkore', 'Independent community-driven Rust reimplementation of OpenKore.'),
				],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'rejected', reason: 'invented_source_reference', modelCalls: 1 });
	});

	it('rejects parenthesized and unknown E references without publishing the answer', async () => {
		const req = await request('Explain this public source.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const answer = simulatedProvider(['The public component has a documented role (F12), with details at [E1] and [E99].']);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('component', 'The component has the stated role.')],
				provider: answer.provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'rejected', reason: 'invented_source_reference' });
	});

	it('settles actual usage from the raw truncated GLM Chat Completion fixture but never presents it as complete', async () => {
		const req = await request('Explique o RustKore e a plataforma RustKore-DEV.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const provider = new WorkersAiProvider({
			async run() {
				return glmTruncatedChatCompletion;
			},
		});
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('institutional', 'Public foundational sources are supplied for this question.')],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result).toMatchObject({
			status: 'rejected',
			reason: 'provider_output_truncated',
			modelCalls: 1,
			providerDiagnostic: {
				responseFormat: 'chat_completions',
				choiceCount: 1,
				responseStatus: 'completed',
				finishReason: 'length',
				validationReason: 'provider_output_truncated',
				usage: { inputTokens: 1_539, outputTokens: 1_500 },
			},
		});
		expect(result.text).not.toContain('não existem clientes funcionais ainda');
		expect(await ledger.snapshot()).toMatchObject({ reservedNeurons: 0 });
		expect((await ledger.snapshot()).usedNeurons).toBeGreaterThan(0);
	});

	it('maps technical short references to the supplied source and rejects unsupported prose', async () => {
		const req = await request('How does the heartbeat renew a reservation?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const heartbeat = {
			...source(
				'mcp-heartbeat-code',
				'A matching reservation claim is renewed conditionally while its lease remains valid and deadlines permit it.',
			),
			provenance: {
				repository: 'rustkore_dev' as const,
				path: 'src/index.ts',
				title: 'MCP heartbeat lease lifecycle',
				revision: '7152fef190dc0bc80c9bef142bfe5027bcb06631',
				url: 'https://github.com/RustKore/RustKore-DEV/blob/7152fef190dc0bc80c9bef142bfe5027bcb06631/src/index.ts',
				type: 'source',
			},
		};
		const prose = simulatedProvider([
			'A reserva só é renovada se o lease correspondente ainda estiver válido e cumprir os limites de renovação [E1].',
		]);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [heartbeat], provider: prose.provider, ledger, model: '@cf/openai/gpt-oss-20b' },
			async () => [],
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer' });
		if (result.status === 'answer') expect(result.citations.map((citation) => citation.id)).toEqual(['mcp-heartbeat-code']);

		const ambiguousReq = await request('What does Navigation do?');
		await ledger.beginInteractionRequest(ambiguousReq.requestKey, ambiguousReq.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const ambiguous = simulatedProvider(['Navigation handles routing and movement.']);
		const rejected = await runGroundedConversation(
			{
				request: ambiguousReq,
				initialSources: [source('c4:navigation', 'C4 component.'), source('roadmap:navigation', 'Roadmap requirements.')],
				provider: ambiguous.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(rejected).toMatchObject({ status: 'answer' });
	});

	it('preserves diagnostics and settles completed provider usage when decoding fails', async () => {
		const req = await request('Explain the platform integration.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const diagnostic = {
			validationReason: 'invalid_provider_response',
			responseStatus: 'completed',
			finalText: 'Safe extracted final text',
			outputItemTypes: ['reasoning', 'message'],
			usage: { inputTokens: 35, outputTokens: 12, reasoningTokens: 4 },
		};
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('integration', 'Public platform source')],
				provider: {
					completeText: async () => {
						throw new WorkersAiProviderError({ code: 'invalid_provider_response', kind: 'uncertain' }, diagnostic);
					},
				},
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(result).toMatchObject({
			status: 'rejected',
			reason: 'invalid_provider_response',
			providerDiagnostic: diagnostic,
			modelCalls: 1,
		});
		expect(await ledger.snapshot()).toMatchObject({ reservedNeurons: 0 });
		expect((await ledger.snapshot()).usedNeurons).toBeGreaterThan(0);
	});

	it('reads only pinned catalog symbols and returns complete provenance', async () => {
		const text = 'export function taskClaimEligibleSql() { return "public fixture"; }';
		const bytes = new TextEncoder().encode(`${text}\n`);
		const digest = await crypto.subtle.digest('SHA-256', bytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const fixtureCatalog = {
			schemaVersion: 1,
			generatedFrom: {},
			files: [
				{
					repository: 'rustkore_dev',
					path: 'src/task-state.ts',
					revision: 'a'.repeat(40),
					sizeBytes: bytes.byteLength,
					readable: true,
					sha256,
					url: `https://github.com/RustKore/RustKore-Dev/blob/${'a'.repeat(40)}/src/task-state.ts`,
					symbols: [{ name: 'taskClaimEligibleSql', kind: 'function', start: 0, end: text.length }],
				},
			],
		} as typeof sourceCatalog;
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				expect(String(input)).toContain(`/RustKore-Dev/${'a'.repeat(40)}/src/task-state.ts`);
				return new Response(bytes);
			},
			fixtureCatalog,
		);
		const read = await executor({
			name: 'read_public_repository_source',
			repository: 'rustkore_dev',
			path: 'src/task-state.ts',
			symbol: 'taskClaimEligibleSql',
		});
		expect(read[0]).toMatchObject({
			provenance: { repository: 'rustkore_dev', path: 'src/task-state.ts', revision: 'a'.repeat(40) },
			freshness: 'pinned',
		});
		expect(read[0].text).toContain('public fixture');
		await expect(
			executor({ name: 'read_public_repository_source', repository: 'rustkore_dev', path: '../.env', symbol: 'TOKEN' }),
		).rejects.toThrow('not in the pinned allowlist');
		expect(JSON.stringify(sourceCatalog.files)).not.toContain('docs/architecture/');
	});

	it('reads a bounded OpenKore excerpt only from its pinned allowlisted repository', async () => {
		const text = 'package AI::CoreLogic;\nsub iterate { return 1; }';
		const bytes = new TextEncoder().encode(text);
		const digest = await crypto.subtle.digest('SHA-256', bytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const revision = 'c'.repeat(40);
		const fixtureCatalog = {
			schemaVersion: 2,
			generatedFrom: {},
			files: [
				{
					repository: 'openkore',
					path: 'src/AI/CoreLogic.pm',
					revision,
					state: 'upstream_implemented',
					type: 'code',
					language: 'perl',
					readable: true,
					sizeBytes: bytes.byteLength,
					sha256,
					url: `https://github.com/OpenKore/openkore/blob/${revision}/src/AI/CoreLogic.pm`,
					searchTerms: ['src', 'ai', 'corelogic', 'perl'],
					symbols: [
						{
							name: 'iterate',
							kind: 'subroutine',
							start: text.indexOf('sub iterate'),
							end: text.length,
							lineStart: 2,
							lineEnd: 2,
							searchTerms: ['iterate', 'subroutine'],
						},
					],
					references: [],
					referenceTerms: [],
				},
			],
		} as typeof sourceCatalog;
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				expect(String(input)).toContain(`/OpenKore/openkore/${revision}/src/AI/CoreLogic.pm`);
				return new Response(bytes);
			},
			fixtureCatalog,
		);
		const read = await executor({
			name: 'read_public_repository_source',
			repository: 'openkore',
			path: 'src/AI/CoreLogic.pm',
			symbol: 'iterate',
		});
		expect(read[0]).toMatchObject({
			text: expect.stringContaining('sub iterate'),
			state: 'upstream_implemented',
			provenance: { repository: 'openkore', path: 'src/AI/CoreLogic.pm', revision },
		});
	});

	it('recovers initial OpenKore code before inference and shares the four-read cap with later tools', async () => {
		const sourceText = 'package AI::CoreLogic;\nsub iterate { return processWipeOldActors(); }\n';
		const bytes = new TextEncoder().encode(sourceText);
		const digest = await crypto.subtle.digest('SHA-256', bytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const revision = 'd'.repeat(40);
		const fixtureCatalog = {
			schemaVersion: 2,
			generatedFrom: { openkore: { sha: revision } },
			files: [
				{
					repository: 'openkore',
					path: 'src/AI/CoreLogic.pm',
					revision,
					state: 'upstream_implemented',
					type: 'code',
					language: 'perl',
					readable: true,
					sizeBytes: bytes.byteLength,
					sha256,
					url: `https://github.com/OpenKore/openkore/blob/${revision}/src/AI/CoreLogic.pm`,
					searchTerms: ['ai', 'corelogic', 'iterate'],
					symbols: [
						{
							name: 'iterate',
							kind: 'subroutine',
							start: sourceText.indexOf('sub iterate'),
							end: sourceText.length - 1,
							lineStart: 2,
							lineEnd: 2,
							searchTerms: ['iterate', 'ai'],
						},
					],
					references: [],
					referenceTerms: [],
				},
			],
		} as typeof sourceCatalog;
		const fetched: string[] = [];
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				fetched.push(String(input));
				return new Response(bytes);
			},
			fixtureCatalog,
		);
		const overview = await collectInitialGroundedSources(db, 'What is OpenKore?', 'en', undefined, executor);
		expect(overview.sources.some((item) => item.id === 'foundation:openkore')).toBe(true);
		expect(overview.sources.some((item) => item.id === 'foundation:rustkore' || item.id === 'foundation:rustkore_dev')).toBe(false);
		expect(fetched).toHaveLength(0);
		const prepared = await collectInitialGroundedSources(db, 'Where is iterate implemented in OpenKore?', 'en', undefined, executor);
		expect(fetched).toHaveLength(1);
		expect(prepared.sources.some((item) => item.id.startsWith('source:openkore:src/AI/CoreLogic.pm:iterate:'))).toBe(true);
		expect(prepared.sources.some((item) => item.text.includes('processWipeOldActors'))).toBe(true);
		for (let index = 0; index < 3; index++)
			await executor({ name: 'read_public_repository_source', repository: 'openkore', path: 'src/AI/CoreLogic.pm', symbol: 'iterate' });
		await expect(
			executor({ name: 'read_public_repository_source', repository: 'openkore', path: 'src/AI/CoreLogic.pm', symbol: 'iterate' }),
		).rejects.toThrow('Public source read limit reached');
	});

	it('finds real catalog symbols from conversational and translated phrasings', async () => {
		const executor = createGroundedToolExecutor(db, 'en', async () => new Response('unneeded'), sourceCatalog);
		const cases = [
			{ query: 'What does XSTools provide?', path: 'src/XSTools.pm' },
			{ query: 'Qual o papel de lockMap?', path: 'control/config.txt' },
			{ query: 'How are pos and pos_to different?', path: 'src/Utils.pm' },
		];
		for (const { query, path } of cases) {
			const discovered = await executor.searchInitial!(query, false);
			expect(
				discovered.some((item) => item.citationEligible === false && item.provenance.path === path),
				query,
			).toBe(true);
		}
	});

	it('does not publish a factual answer when no verified source was supplied', async () => {
		const req = await request('What is this system?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const provider = simulatedProvider(['It coordinates every production subsystem.']);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [], provider: provider.provider, ledger, model: '@cf/openai/gpt-oss-20b' },
			async () => [],
		);
		expect(result).toMatchObject({ status: 'rejected', reason: 'answer_without_verified_source' });
	});

	it('discovers relevant modules in all three repositories in one investigation without exposing raw source catalog contents', async () => {
		const revision = 'd'.repeat(40);
		const candidates = [
			{
				repository: 'rustkore',
				path: 'src/main.rs',
				owner: 'RustKore/RustKore',
				body: 'pub fn iterate() { rustkore(); }',
				language: 'rust',
			},
			{
				repository: 'rustkore_dev',
				path: 'src/task-state.ts',
				owner: 'RustKore/RustKore-Dev',
				body: 'function iterate() { heartbeat(); }',
				language: 'typescript',
			},
			{
				repository: 'openkore',
				path: 'src/AI/CoreLogic.pm',
				owner: 'OpenKore/openkore',
				body: 'sub iterate { process(); }',
				language: 'perl',
			},
		];
		const files = await Promise.all(
			candidates.map(async (candidate) => {
				const bytes = new TextEncoder().encode(candidate.body);
				const digest = await crypto.subtle.digest('SHA-256', bytes);
				const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
				return {
					repository: candidate.repository,
					owner: candidate.owner,
					path: candidate.path,
					revision,
					state: candidate.repository === 'openkore' ? 'upstream_implemented' : 'implemented',
					type: 'code',
					language: candidate.language,
					readable: true,
					sizeBytes: bytes.byteLength,
					sha256,
					url: `https://github.com/${candidate.owner}/blob/${revision}/${candidate.path}`,
					searchTerms: candidate.path.split(/[/.]+/),
					symbols: [
						{
							name: 'iterate',
							kind: 'function',
							start: 0,
							end: candidate.body.length,
							lineStart: 1,
							lineEnd: 1,
							searchTerms: ['iterate', 'function'],
						},
					],
					references: [],
					referenceTerms: [],
					body: candidate.body,
				};
			}),
		);
		const fixtureCatalog = {
			schemaVersion: 2,
			generatedFrom: {},
			files: files.map(({ body: _body, owner: _owner, ...file }) => file),
		} as typeof sourceCatalog;
		const fetchedUrls: string[] = [];
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				fetchedUrls.push(String(input));
				const source = files.find((candidate) => String(input).includes(`/${candidate.owner}/${revision}/${candidate.path}`));
				if (!source) throw new Error(`Unexpected source endpoint: ${String(input)}`);
				return new Response(source.body);
			},
			fixtureCatalog,
		);
		const results = await executor({ name: 'search_project_knowledge', query: 'iterate' });
		expect(fetchedUrls).toHaveLength(3);
		expect(results.filter((source) => source.id.startsWith('source:'))).toHaveLength(3);
		expect(results.some((source) => source.provenance.repository === 'openkore')).toBe(true);
		expect(JSON.stringify(fixtureCatalog).includes('sub iterate')).toBe(false);
	});

	it('search returns pinned code discovered by the catalog before final synthesis', async () => {
		const text = 'export function taskClaimEligibleSql() { return "discovered source bytes"; }';
		const bytes = new TextEncoder().encode(`${text}\n`);
		const digest = await crypto.subtle.digest('SHA-256', bytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const fixtureCatalog = {
			schemaVersion: 1,
			generatedFrom: {},
			files: [
				{
					repository: 'rustkore_dev',
					path: 'src/task-state.ts',
					revision: 'b'.repeat(40),
					state: 'implemented',
					type: 'code',
					sizeBytes: bytes.byteLength,
					readable: true,
					sha256,
					url: `https://github.com/RustKore/RustKore-Dev/blob/${'b'.repeat(40)}/src/task-state.ts`,
					symbols: [{ name: 'taskClaimEligibleSql', kind: 'function', start: 0, end: text.length }],
				},
			],
		} as typeof sourceCatalog;
		const executor = createGroundedToolExecutor(db, 'en', async () => new Response(bytes), fixtureCatalog);
		const results = await executor({
			name: 'search_project_knowledge',
			query: 'taskClaimEligibleSql',
			repository: 'rustkore_dev',
		});
		expect(results.some((item) => item.id.startsWith('source:rustkore_dev:src/task-state.ts:taskClaimEligibleSql:'))).toBe(true);
		expect(results.some((item) => item.text.includes('discovered source bytes'))).toBe(true);
		expect(results.some((item) => item.id.startsWith('catalog:'))).toBe(true);
	});

	it('reads discovered Markdown headings without truncating colons in the symbol name', async () => {
		const text = '# Phase 0: foundational work\nThis heading is available from the pinned public source.';
		const bytes = new TextEncoder().encode(`${text}\n`);
		const digest = await crypto.subtle.digest('SHA-256', bytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const revision = 'c'.repeat(40);
		const fixtureCatalog = {
			schemaVersion: 1,
			generatedFrom: {},
			files: [
				{
					repository: 'rustkore',
					path: 'docs/roadmap.md',
					revision,
					state: 'planned',
					type: 'documentation',
					sizeBytes: bytes.byteLength,
					readable: true,
					sha256,
					url: `https://github.com/RustKore/RustKore/blob/${revision}/docs/roadmap.md`,
					symbols: [{ name: 'Phase 0: foundational work', kind: 'heading', start: 0, end: text.length }],
				},
			],
		} as typeof sourceCatalog;
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				expect(String(input)).toContain(`raw.githubusercontent.com/RustKore/RustKore/${revision}/docs/roadmap.md`);
				return new Response(bytes);
			},
			fixtureCatalog,
		);
		const results = await executor({ name: 'search_project_knowledge', query: 'Phase 0 foundational work', repository: 'rustkore' });
		expect(
			results.find((item) => item.id.startsWith(`source:rustkore:docs/roadmap.md:Phase 0: foundational work:${revision}`)),
		).toMatchObject({
			text: expect.stringContaining(text),
			provenance: { repository: 'rustkore', path: 'docs/roadmap.md', revision, title: 'RustKore: docs/roadmap.md' },
		});
	});

	it('passes discovered code into the final synthesis within the existing two-call limit', async () => {
		const req = await request('Explain how taskClaimEligibleSql handles a reservation.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const codeText = 'export function taskClaimEligibleSql() { return "the discovered pinned implementation"; }';
		const codeBytes = new TextEncoder().encode(`${codeText}\n`);
		const digest = await crypto.subtle.digest('SHA-256', codeBytes);
		const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
		const fixtureCatalog = {
			schemaVersion: 1,
			generatedFrom: {},
			files: [
				{
					repository: 'rustkore_dev',
					path: 'src/task-state.ts',
					revision: 'c'.repeat(40),
					state: 'implemented',
					type: 'code',
					sizeBytes: codeBytes.byteLength,
					readable: true,
					sha256,
					url: `https://github.com/RustKore/RustKore-Dev/blob/${'c'.repeat(40)}/src/task-state.ts`,
					symbols: [{ name: 'taskClaimEligibleSql', kind: 'function', start: 0, end: codeText.length }],
				},
			],
		} as typeof sourceCatalog;
		const providerInputs: WorkersAiTextInput[] = [];
		let providerCalls = 0;
		const provider: GroundedProvider = {
			async completeText(input) {
				providerInputs.push(input);
				providerCalls++;
				return providerCalls === 1
					? {
							text: '',
							usage: { inputTokens: 80, outputTokens: 12 },
							toolCalls: [{ name: 'search_project_knowledge', arguments: { query: 'taskClaimEligibleSql' } }],
						}
					: {
							text: JSON.stringify({
								kind: 'answer',
								status: 'answer',
								answer: 'The taskClaimEligibleSql function returns the discovered pinned implementation. [E1]',
								citations: ['E1'],
							}),
							usage: { inputTokens: 120, outputTokens: 32 },
						};
			},
		};
		const executor = createGroundedToolExecutor(db, 'en', async () => new Response(codeBytes), fixtureCatalog);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('initial', 'The public project source catalog exposes a source symbol.')],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			executor,
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer', modelCalls: 2, toolCalls: 1 });
		expect(providerInputs[1].messages[1].content).toContain('the discovered pinned implementation');
		expect(providerCalls).toBe(2);
	});

	it('uses the model to synthesize even when prior deterministic data is available', async () => {
		const req = await request('Por que o RustKore existe?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		expect(await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 })).toBe(
			'created',
		);
		const mock = simulatedProvider([
			JSON.stringify({
				kind: 'answer',
				status: 'answer',
				answer: 'RustKore reimplementa o OpenKore em Rust como projeto comunitário, com objetivos próprios de manutenção e arquitetura.',
				citations: ['project-purpose'],
			}),
		]);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [
					source('project-purpose', 'The RustKore project is an independent community reimplementation of OpenKore in Rust.', 'defined'),
				],
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'answer', modelCalls: 1, toolCalls: 0 });
		expect(result.text).toContain('RustKore reimplementa o OpenKore');
		expect(result.text).toContain('https://github.com/RustKore/RustKore/blob/');
		expect(mock.calls()).toBe(1);
		expect((await ledger.snapshot()).usedNeurons).toBeGreaterThan(0);
	});

	it('preserves complete evidence units and redacts personal data before provider submission', async () => {
		const req = await request('Explique este contrato e não envie para alice@example.com: <@12345678901234567>.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const providerInputs: WorkersAiTextInput[] = [];
		const mock = simulatedProvider(
			[JSON.stringify({ kind: 'answer', status: 'answer', answer: 'O contrato define o comportamento.', citations: ['full-unit'] })],
			providerInputs,
		);
		const completeEvidence = `${'x'.repeat(6_000)}\nO contrato define o comportamento. The final required qualifier is preserved.`;
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('full-unit', completeEvidence, 'defined')],
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		const submitted = providerInputs[0].messages.map((message) => message.content).join('\n');
		expect(result.status).toBe('answer');
		expect(submitted).toContain('The final required qualifier is preserved.');
		expect(submitted).toContain('[email]');
		expect(submitted).toContain('[Discord mention]');
		expect(submitted).not.toContain('alice@example.com');
		expect(submitted).not.toContain('12345678901234567');
	});

	it('allows bounded multiple read-only lookups followed by a natural answer', async () => {
		const req = await request('Quantos workers estão com reservas e como uma reserva é renovada?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const mock = simulatedProvider([
			JSON.stringify({
				kind: 'tools',
				calls: [
					{ name: 'read_public_project_data', query: 'Quantos workers possuem reservas ativas?' },
					{ name: 'search_project_knowledge', query: 'How does the MCP heartbeat renew a task reservation?', repository: 'rustkore_dev' },
				],
			}),
			JSON.stringify({
				kind: 'answer',
				status: 'answer',
				answer:
					'Há 2 reservas ativas entre 2 workers distintos. O heartbeat renova o lease quando o mesmo agente mantém a reserva válida, com os prazos no futuro.',
				citations: ['heartbeat', 'reservations'],
			}),
		]);
		const returned = [
			source('reservations', '{"activeReservations":2,"distinctWorkers":2}', 'implemented'),
			source(
				'heartbeat',
				'Renewal requires claimed task state, same agent and lease ID, both deadlines still in the future, threshold reached, and remaining maximum lease lifetime.',
				'implemented',
			),
		];
		const calls: string[] = [];
		const result = await runGroundedConversation(
			{ request: req, initialSources: [], provider: mock.provider, ledger, model: '@cf/openai/gpt-oss-120b' },
			async (call) => {
				calls.push(call.name);
				return returned.filter((item) => (call.name === 'read_public_project_data' ? item.id === 'reservations' : item.id === 'heartbeat'));
			},
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer', modelCalls: 2, toolCalls: 2 });
		expect(calls).toEqual(['read_public_project_data', 'search_project_knowledge']);
		expect(result.text).toContain('o mesmo agente mantém a reserva válida');
		expect(result.citations.map((item) => item.id)).toEqual(['heartbeat', 'reservations']);
		expect(mock.calls()).toBe(2);
		expect((await ledger.snapshot()).reservedNeurons).toBe(0);
		expect((await ledger.snapshot()).usedNeurons).toBeGreaterThan(0);
	});

	it('allows six complementary bounded searches without exceeding two model calls', async () => {
		const req = await request('Explain how alpha, bravo, charlie, delta, echo, and foxtrot modules relate.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const revision = 'e'.repeat(40);
		const groups = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
		const files = await Promise.all(
			groups.flatMap((group) =>
				Array.from({ length: 4 }, (_, index) => ({ group, index })).map(async ({ group, index }) => {
					const path = `src/${group}/${group}-module-${index + 1}.ts`;
					const symbol = `${group}Module${index + 1}`;
					const body = `export function ${symbol}() { return '${group} verified source ${index + 1}'; }`;
					const bytes = new TextEncoder().encode(`${body}\n`);
					const digest = await crypto.subtle.digest('SHA-256', bytes);
					const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
					return {
						repository: 'rustkore_dev',
						path,
						symbol,
						body,
						bytes,
						file: {
							repository: 'rustkore_dev',
							path,
							revision,
							state: 'implemented',
							type: 'code',
							language: 'typescript',
							readable: true,
							sizeBytes: bytes.byteLength,
							sha256,
							url: `https://github.com/RustKore/RustKore-Dev/blob/${revision}/${path}`,
							searchTerms: [group, 'module'],
							symbols: [
								{
									name: symbol,
									kind: 'function',
									start: 0,
									end: body.length,
									lineStart: 1,
									lineEnd: 1,
									searchTerms: [group, 'module'],
								},
							],
							references: [],
							referenceTerms: [],
						},
					};
				}),
			),
		);
		const fixtureCatalog = {
			schemaVersion: 2,
			generatedFrom: {},
			files: files.map(({ file }) => file),
		} as typeof sourceCatalog;
		const providerInputs: WorkersAiTextInput[] = [];
		const provider: GroundedProvider = {
			async completeText(input) {
				providerInputs.push(input);
				if (providerInputs.length === 1)
					return {
						text: '',
						usage: { inputTokens: 80, outputTokens: 12 },
						toolCalls: groups.map((query) => ({
							name: 'search_project_knowledge',
							arguments: { query, repository: 'rustkore_dev' },
						})),
					};
				const finalContext = JSON.parse(input.messages[1].content) as {
					public_sources: Array<{ reference: string; id: string; citationEligible?: boolean }>;
				};
				const verifiedSources = finalContext.public_sources.filter((item) => item.id.startsWith('source:'));
				return {
					text: JSON.stringify({
						kind: 'answer',
						status: 'answer',
						answer: 'Os trechos identificam funções dos módulos alpha, bravo, charlie e delta. [E1]',
						citations: verifiedSources.map((item) => item.id),
					}),
					usage: { inputTokens: 120, outputTokens: 32 },
				};
			},
		};
		const executor = createGroundedToolExecutor(
			db,
			'en',
			async (input) => {
				const file = files.find((candidate) => String(input).endsWith(`/${candidate.path}`));
				return file ? new Response(file.bytes) : new Response(null, { status: 404 });
			},
			fixtureCatalog,
		);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [], provider, ledger, model: '@cf/zai-org/glm-4.7-flash' },
			executor,
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer', modelCalls: 2, toolCalls: 6 });
		expect(providerInputs).toHaveLength(2);
		const finalContext = JSON.parse(providerInputs[1].messages[1].content) as {
			public_sources: Array<{ id: string; text: string; citationEligible?: boolean }>;
		};
		const retainedVerified = finalContext.public_sources.filter((item) => item.id.startsWith('source:'));
		expect(retainedVerified).toHaveLength(4);
		for (const file of files.filter((candidate) => candidate.path.startsWith('src/alpha/')))
			expect(retainedVerified.some((item) => item.text.includes(file.body))).toBe(true);
	});

	it('decodes six native GLM tool calls without exceeding the configured request and inference limits', async () => {
		const req = await request('What is OpenKore?', 'en');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		let calls = 0;
		const provider = new WorkersAiProvider({
			async run() {
				calls++;
				const usage = { prompt_tokens: 80, completion_tokens: 20 };
				if (calls === 1)
					return {
						choices: [
							{
								message: {
									role: 'assistant',
									content: null,
									tool_calls: Array.from({ length: 6 }, (_, index) => ({
										id: `call-${index}`,
										type: 'function',
										function: { name: 'search_project_knowledge', arguments: JSON.stringify({ query: `OpenKore module ${index}` }) },
									})),
								},
								finish_reason: 'tool_calls',
							},
						],
						usage,
					};
				return {
					choices: [
						{
							message: {
								role: 'assistant',
								content: JSON.stringify({
									kind: 'answer',
									status: 'answer',
									answer: 'OpenKore is a custom client for Ragnarok Online.',
									citations: ['openkore'],
								}),
							},
							finish_reason: 'stop',
						},
					],
					usage,
				};
			},
		});
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [
					source(
						'openkore',
						'The official OpenKore README describes a custom client and automated assistant for Ragnarok Online.',
						'implemented',
					),
				],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result).toMatchObject({ status: 'answer', modelCalls: 2, toolCalls: 6 });
		expect(calls).toBe(2);
		expect(BOT_GROUNDED_BUDGET.maxModelCallsPerRequest).toBe(2);
		expect(BOT_GROUNDED_BUDGET.maxToolCallsPerRequest).toBe(6);
	});

	it('rejects arbitrary tools and excessive tool counts while reporting unverified references', async () => {
		const req = await request('Explain the project architecture.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const mock = simulatedProvider([JSON.stringify({ kind: 'tools', calls: [{ name: 'run_sql', query: 'SELECT * FROM secrets' }] })]);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('c4', 'Public C4 component model for project architecture.')],
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => {
				throw new Error('must not execute invalid tool');
			},
		);
		expect(result).toMatchObject({ status: 'rejected', reason: 'unauthorized_tool', modelCalls: 1, toolCalls: 0 });
		const newRequest = await request('Explain the project architecture.');
		await ledger.beginInteractionRequest(newRequest.requestKey, newRequest.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const invalidCitation = simulatedProvider([
			JSON.stringify({ kind: 'answer', status: 'answer', answer: 'A claim.', citations: ['not-sent-to-model'] }),
		]);
		const rejected = await runGroundedConversation(
			{
				request: newRequest,
				initialSources: [source('c4', 'Public C4 component model')],
				provider: invalidCitation.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(rejected).toMatchObject({ status: 'rejected', reason: 'invented_source_reference' });
		const naturalRequest = await request('Explain the project architecture.');
		await ledger.beginInteractionRequest(naturalRequest.requestKey, naturalRequest.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const naturalUnknown = simulatedProvider(['The architecture establishes this behavior. [E99]']);
		const marked = await runGroundedConversation(
			{
				request: naturalRequest,
				initialSources: [source('c4', 'Public C4 component model')],
				provider: naturalUnknown.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(marked).toMatchObject({ status: 'rejected', reason: 'invented_source_reference' });
		const longRequest = await request('Explain the whole architecture in detail.');
		await ledger.beginInteractionRequest(longRequest.requestKey, longRequest.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const longResponse = simulatedProvider([`${'The public architecture model describes component boundaries. '.repeat(100)} [E1]`]);
		const shortened = await runGroundedConversation(
			{
				request: longRequest,
				initialSources: [source('architecture', 'The public architecture model describes component boundaries.')],
				provider: longResponse.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(shortened.status).toBe('answer');
		expect(shortened.text.length).toBeLessThanOrEqual(1_900);
		expect(shortened.text).toContain('The public architecture model');
		expect(shortened.text).toContain('resposta resumida');
		const urlRequest = await request('Where is the component documented?');
		await ledger.beginInteractionRequest(urlRequest.requestKey, urlRequest.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const inventedUrl = simulatedProvider([
			JSON.stringify({ kind: 'answer', status: 'answer', answer: 'See https://example.invalid/docs.', citations: ['c4'] }),
		]);
		const urlRejected = await runGroundedConversation(
			{
				request: urlRequest,
				initialSources: [source('c4', 'Public C4 component model')],
				provider: inventedUrl.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(urlRejected).toMatchObject({ status: 'answer' });
		expect(urlRejected.text).not.toContain('example.invalid');
	});

	it('keeps the main answer when an authorized citation cannot fit in a Discord message', async () => {
		const req = await request('What does this module do?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const evidence = source('long-source', 'The public module source describes how it manages the module lifecycle.');
		evidence.provenance.url = `https://github.com/RustKore/RustKore/blob/${'a'.repeat(40)}/docs/${'x'.repeat(1_800)}`;
		const model = simulatedProvider([
			JSON.stringify({ kind: 'answer', status: 'answer', answer: 'It manages the module lifecycle.', citations: ['long-source'] }),
		]);
		const result = await runGroundedConversation(
			{ request: req, initialSources: [evidence], provider: model.provider, ledger, model: '@cf/zai-org/glm-4.7-flash' },
			async () => [],
		);
		expect(result, JSON.stringify(result)).toMatchObject({ status: 'answer' });
		expect(result.text).toContain('It manages the module lifecycle.');
		expect(result.text.length).toBeLessThanOrEqual(1_900);
	});

	it('allows long requested explanations on the Gateway while keeping the normal single-message limit', async () => {
		const req = await request('Explain the complete pathfinding flow in detail.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const answer = `First, the planner reads the current field and destination. ${'It evaluates reachable neighboring nodes and records the selected path. '.repeat(45)}[E1]`;
		const model = simulatedProvider([answer]);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [
					source(
						'evidence',
						'The pathfinding flow reads the current field and destination, then evaluates reachable neighboring nodes to record the selected route.',
					),
				],
				provider: model.provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
				maxReplyChars: BOT_GROUNDED_BUDGET.maxGatewayReplyChars,
			},
			async () => [],
		);
		expect(result.status).toBe('answer');
		expect(result.text.length).toBeGreaterThan(BOT_GROUNDED_BUDGET.maxReplyChars / 2);
		expect(result.text.length).toBeLessThanOrEqual(BOT_GROUNDED_BUDGET.maxGatewayReplyChars);
		expect(result.text).toContain('First, the planner reads the current field and destination.');
	});

	it('uses the model for scope interpretation instead of a phrase list, but keeps simple social turns local', async () => {
		const req = await request('What is the RustKore project purpose?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const mock = simulatedProvider([
			JSON.stringify({ kind: 'answer', status: 'answer', answer: 'RustKore is a community project.', citations: ['purpose'] }),
			JSON.stringify({ kind: 'answer', status: 'out_of_scope', answer: 'outside project scope', citations: [] }),
		]);
		const answered = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('purpose', 'Independent community project')],
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(answered.modelCalls).toBe(1);
		const externalReq = await request('What is the weather in Lisbon?');
		await ledger.beginInteractionRequest(externalReq.requestKey, externalReq.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const external = await runGroundedConversation(
			{
				request: externalReq,
				initialSources: [],
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(external).toMatchObject({ status: 'out_of_scope', modelCalls: 1 });
		expect(mock.calls()).toBe(2);
		const greeting = await runGroundedConversation(
			{ request: { ...req, text: 'Thanks!' }, initialSources: [], provider: mock.provider, ledger, model: '@cf/openai/gpt-oss-20b' },
			async () => [],
		);
		expect(greeting).toMatchObject({ status: 'social', modelCalls: 0 });
		expect(mock.calls()).toBe(2);
	});

	it('rejects context from another user, channel, or conversation before inference', async () => {
		const req = await request('And how does it expire?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		expect(await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 })).toBe(
			'created',
		);
		const mock = simulatedProvider([JSON.stringify({ kind: 'answer', status: 'answer', answer: 'An answer.', citations: ['heartbeat'] })]);
		const rejected = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('heartbeat', 'A lease expires at its deadline.')],
				context: {
					serverId: req.context.serverId,
					channelId: req.context.channelId,
					conversationId: req.context.conversationId,
					actorKey: `${req.actorKey}-other-user`,
					snippets: [{ relationship: 'reply', text: 'It means a task reservation lease.' }],
				},
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-20b',
			},
			async () => [],
		);
		expect(rejected).toMatchObject({ status: 'rejected', reason: 'context_isolation_failed', modelCalls: 0 });
		expect(mock.calls()).toBe(0);
	});

	it('keeps the explicitly referenced message and newest context, and rejects a missing required reference', async () => {
		const baseRequest = await request('And what does this imply for movement?');
		const snippets = Array.from({ length: 8 }, (_, index) => ({
			messageId: String(720_000_000_000_000_000n + BigInt(index)),
			relationship: index % 2 ? 'assistant_reply' : 'participant_context',
			text: `context-${index} ${'x'.repeat(1_990)}`,
		}));
		const reference = snippets[1];
		const req = {
			...baseRequest,
			context: {
				...baseRequest.context,
				relationship: 'reply_to_bot' as const,
				references: [
					{
						id: reference.messageId,
						kind: 'discord_correlation' as const,
						label: 'Direct message reference',
						url: `https://discord.com/channels/${baseRequest.context.serverId}/${baseRequest.context.channelId}/${reference.messageId}`,
					},
				],
			},
		};
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const providerInputs: WorkersAiTextInput[] = [];
		const mock = simulatedProvider(
			[
				JSON.stringify({
					kind: 'answer',
					status: 'answer',
					answer: 'Movement arrival is confirmed only after server observation. [E1]',
					citations: ['E1'],
				}),
			],
			providerInputs,
		);
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('movement', 'Movement arrival is confirmed only after server observation.')],
				context: {
					serverId: req.context.serverId,
					channelId: req.context.channelId,
					conversationId: req.context.conversationId,
					actorKey: req.actorKey,
					snippets,
				},
				provider: mock.provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(result.status).toBe('answer');
		const authorizedContext = JSON.parse(providerInputs[0].messages[1].content).authorized_context as Array<{ text: string }>;
		expect(authorizedContext).toHaveLength(6);
		expect(authorizedContext.map((item) => item.text)).toEqual([
			snippets[1].text,
			snippets[3].text,
			snippets[4].text,
			snippets[5].text,
			snippets[6].text,
			snippets[7].text,
		]);
		expect(authorizedContext.reduce((size, item) => size + new TextEncoder().encode(item.text).byteLength, 0)).toBeLessThanOrEqual(12_000);

		const missingReferenceRequest = await request('And what does this imply for movement?');
		const missingReq = {
			...missingReferenceRequest,
			context: {
				...missingReferenceRequest.context,
				relationship: 'reply_to_bot' as const,
				references: req.context.references,
			},
		};
		const missingLedger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await missingLedger.beginInteractionRequest(missingReq.requestKey, missingReq.actorKey, {
			dailyRequests: 5_000,
			dailyRequestsPerActor: 500,
		});
		const neverCalled = simulatedProvider([]);
		const missing = await runGroundedConversation(
			{
				request: missingReq,
				initialSources: [source('movement', 'Movement arrival is confirmed only after server observation.')],
				context: {
					serverId: missingReq.context.serverId,
					channelId: missingReq.context.channelId,
					conversationId: missingReq.context.conversationId,
					actorKey: missingReq.actorKey,
					snippets: [{ messageId: String(799_999_999_999_999_999n), relationship: 'assistant_reply', text: 'wrong parent' }],
				},
				provider: neverCalled.provider,
				ledger: missingLedger,
				model: '@cf/zai-org/glm-4.7-flash',
			},
			async () => [],
		);
		expect(missing).toMatchObject({ status: 'rejected', reason: 'context_isolation_failed', modelCalls: 0 });
		expect(neverCalled.calls()).toBe(0);
	});

	it('uses the GLM grounded context budget while retaining explicit per-model spend caps', () => {
		expect(BOT_GROUNDED_BUDGET).toMatchObject({
			modelId: '@cf/zai-org/glm-4.7-flash',
			maxInputTokens: 96_000,
			maxOutputTokens: 1_700,
			maxModelCallsPerRequest: 2,
			maxToolCallsPerRequest: 6,
			reasoningEffort: 'low',
		});
		expect(maximumInferenceNeurons(96_000, 1_700, '@cf/zai-org/glm-4.7-flash', BOT_GROUNDED_BUDGET)).toBe(590);
		expect(maximumInferenceNeurons(96_000, 1_700, '@cf/zai-org/glm-4.7-flash', BOT_GROUNDED_BUDGET) * 2).toBeLessThan(8_000);
	});

	it('does not reserve a tool continuation when the deferred execution window is nearly exhausted', async () => {
		const req = await request('How does the scheduler handle leases?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		let calls = 0;
		const provider: GroundedProvider = {
			async completeText() {
				calls++;
				return {
					text: '',
					usage: { inputTokens: 50, outputTokens: 5 },
					toolCalls: [{ name: 'search_project_knowledge', arguments: { query: 'lease lifecycle' } }],
				};
			},
		};
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('lease-source', 'The public source describes the lease lifecycle.')],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
				executionDeadlineAt: performance.now() + 10_000,
			},
			async () => [source('lease-source', 'The public source describes the lease lifecycle.')],
		);
		const receipts = await db
			.prepare("SELECT COUNT(*) AS count FROM bot_request_ledger WHERE request_key=? AND record_kind='inference'")
			.bind(req.requestKey)
			.first<{ count: number }>();
		expect(result).toMatchObject({ status: 'insufficient', modelCalls: 1, toolCalls: 0 });
		expect(result.citations).toHaveLength(1);
		expect(calls).toBe(1);
		expect(receipts?.count).toBe(1);
	});

	it('recalculates the inference window after D1 reservation and preserves explicit phase margins', () => {
		const now = 10_000;
		const tail = GROUNDED_LEDGER_SETTLEMENT_RESERVE_MS + GROUNDED_DISCORD_DELIVERY_RESERVE_MS + GROUNDED_RUNTIME_SAFETY_MARGIN_MS;
		expect(groundedInferenceTimeoutMs(now + 29_500, now)).toBe(26_000);
		expect(groundedInferenceTimeoutMs(now + 29_500, now + 200)).toBe(25_800);
		expect(groundedInferenceTimeoutMs(now + tail + 3_999, now)).toBe(3_999);
	});

	it('releases a reservation if D1 work consumes the last safe inference margin', async () => {
		const req = await request('Explain the public source.');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const reserve = ledger.reserveInference.bind(ledger);
		ledger.reserveInference = async (...args: Parameters<BotBudgetLedger['reserveInference']>) => {
			await new Promise((resolve) => setTimeout(resolve, 150));
			return reserve(...args);
		};
		let calls = 0;
		const provider: GroundedProvider = {
			async completeText() {
				calls++;
				return { text: 'The answer [E1].', usage: { inputTokens: 20, outputTokens: 5 } };
			},
		};
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: [source('public', 'Public evidence.')],
				provider,
				ledger,
				model: '@cf/zai-org/glm-4.7-flash',
				executionDeadlineAt: performance.now() + 7_550,
			},
			async () => [],
		);
		const receipt = await db
			.prepare("SELECT status FROM bot_request_ledger WHERE request_key=? AND attempt_no=1 AND record_kind='inference'")
			.bind(req.requestKey)
			.first<{ status: string }>();
		expect(result).toMatchObject({ status: 'insufficient', modelCalls: 0 });
		expect(calls).toBe(0);
		expect(receipt?.status).toBe('released');
	});

	it('reserves each actual serialized context and the case output cap, and sends the frozen reasoning level', async () => {
		const req = await request('Como a arquitetura descreve a movimentação?');
		const ledger = new BotBudgetLedger(db, () => new Date('2500-12-13T00:00:00Z'));
		await ledger.beginInteractionRequest(req.requestKey, req.actorKey, { dailyRequests: 5_000, dailyRequestsPerActor: 500 });
		const seen: WorkersAiTextInput[] = [];
		const mock = simulatedProvider(
			[
				JSON.stringify({
					kind: 'answer',
					status: 'answer',
					answer: 'A posição só é confirmada após observação do servidor.',
					citations: ['movement'],
				}),
			],
			seen,
		);
		const sources = [source('movement', 'A posição só é confirmada após observação do servidor.')];
		const result = await runGroundedConversation(
			{
				request: req,
				initialSources: sources,
				provider: mock.provider,
				ledger,
				model: '@cf/openai/gpt-oss-120b',
				maxOutputTokens: 1_700,
				reasoningEffort: 'high',
			},
			async () => [],
		);
		const serializedBytes = seen[0].messages.reduce((sum, message) => sum + new TextEncoder().encode(message.content).byteLength, 0);
		const expectedReservation = maximumInferenceNeurons(serializedBytes + 512, 1_700, '@cf/openai/gpt-oss-120b', BOT_GROUNDED_BUDGET);
		const receipt = await db
			.prepare('SELECT estimated_neurons AS estimate FROM bot_request_ledger WHERE request_key=? AND attempt_no=1')
			.bind(req.requestKey)
			.first<{ estimate: number }>();
		expect(result.status).toBe('answer');
		expect(seen[0]).toMatchObject({ max_output_tokens: 1_700, reasoning_effort: 'high' });
		expect(receipt?.estimate).toBe(expectedReservation);
	});

	it('reuses public knowledge and query functions without exposing protected architecture records', async () => {
		const tools = createGroundedToolExecutor(db, 'en');
		const purpose = await tools({ name: 'read_public_project_data', query: 'What is the purpose of RustKore?' });
		expect(purpose.length).toBeGreaterThan(0);
		expect(purpose.every((item) => item.provenance.repository === 'rustkore')).toBe(true);
		const protectedQuestion = await tools({ name: 'read_public_project_data', query: 'What did D04 conclude?' });
		expect(JSON.stringify(protectedQuestion).toLowerCase()).not.toContain('conclusion');
		expect(JSON.stringify(protectedQuestion).toLowerCase()).toContain('authenticated');
	});
});
