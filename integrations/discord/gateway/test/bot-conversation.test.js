import test from 'node:test';
import assert from 'node:assert/strict';
import {
	BotConversationFailure,
	boundToolResults,
	BotConversationHandler,
	BotGatewayWorkerClient,
	resolveConversationLocale,
	signBotRequest,
} from '../src/bot-conversation.js';

const ids = {
	guildId: '1578496950393639105',
	channelId: '1578496951165526028',
	otherChannel: '1578496951165526029',
	botId: '1578814293993066649',
	authorId: '1578496950393639111',
};
let nextId = 50_000_000_000_000_000n;
let nextActorId = 60_000_000_000_000_000n;
function message(overrides = {}) {
	return {
		id: String(++nextId),
		guild_id: ids.guildId,
		channel_id: ids.channelId,
		type: 0,
		content: `<@${ids.botId}> What is RustKore?`,
		author: { id: String(++nextActorId), bot: false },
		...overrides,
	};
}
function createHandler(overrides = {}) {
	const calls = { answer: [], sends: [], reactions: [] };
	const handler = new BotConversationHandler({
		...ids,
		channelIds: new Set([ids.channelId]),
		answer: async (event) => {
			calls.answer.push(event);
			return { status: 'answer', content: 'Public fact.', reaction: null };
		},
		sendMessage: async (channelId, body) => {
			calls.sends.push({ channelId, body });
			return { id: String(++nextId) };
		},
		addReaction: async (...values) => calls.reactions.push(values),
		removeReaction: async (...values) => calls.removedReactions.push(values),
		...overrides,
	});
	calls.removedReactions = [];
	return { handler, calls };
}

test('responds only to direct mentions and posts an exact reply with mentions disabled', async () => {
	const { handler, calls } = createHandler();
	const event = message();
	assert.equal((await handler.handle(event)).status, 'answered');
	assert.equal(calls.answer.length, 1);
	assert.equal(calls.answer[0].content, 'What is RustKore?');
	assert.deepEqual(calls.sends[0].body.allowed_mentions, { parse: [] });
	assert.equal(calls.sends[0].body.message_reference.message_id, event.id);
});

test('splits long answers into sequential Discord messages and keeps each chunk in reply context', async () => {
	const paragraphs = [
		'Overview: a concise introduction.',
		`First technical section ${'a'.repeat(1_700)}.`,
		`Second technical section ${'b'.repeat(1_700)}.`,
		`Third technical section ${'c'.repeat(1_700)}.`,
		'[OpenKore source](https://github.com/OpenKore/openkore/blob/abc123/src/AI/CoreLogic.pm)',
	];
	const answerCalls = [];
	const { handler, calls } = createHandler({
		answer: async (request) => {
			answerCalls.push(request);
			return { status: 'answer', content: paragraphs.join('\n\n'), reaction: null };
		},
	});
	const event = message();
	const result = await handler.handle(event);
	const session = handler.sessions.get(`${ids.guildId}:${ids.channelId}:${event.author.id}`);
	const botMessages = session.messages.filter((item) => item.speaker === 'assistant');
	const botMessageIds = [...session.botMessageIds];
	assert.ok(calls.sends.length >= 3);
	assert.ok(calls.sends.every(({ body }) => body.content.length <= 1_900));
	assert.equal(calls.sends[0].body.message_reference.message_id, event.id);
	for (let index = 1; index < calls.sends.length; index++)
		assert.equal(calls.sends[index].body.message_reference.message_id, botMessageIds[index - 1]);
	assert.equal(result.messageId, botMessageIds.at(-1));
	assert.deepEqual(
		botMessages.map((item) => item.messageId),
		botMessageIds,
	);
	assert.equal(
		calls.sends
			.map(({ body }) => body.content)
			.join('\n\n')
			.includes('https://github.com/OpenKore/openkore/blob/abc123/src/AI/CoreLogic.pm'),
		true,
	);
	const firstChunkReply = message({
		author: event.author,
		content: 'Can you expand the first part?',
		message_reference: { message_id: botMessageIds[0] },
	});
	const referenced = { id: botMessageIds[0], channel_id: ids.channelId, guild_id: ids.guildId, author: { id: ids.botId, bot: true } };
	await handler.handle(firstChunkReply, referenced);
	assert.equal(
		answerCalls[1].context.some((item) => item.messageId === botMessageIds[0] && item.speaker === 'assistant'),
		true,
	);
});

test('ignores bots, webhooks, other servers, unapproved channels, and ordinary discussion', async () => {
	const { handler, calls } = createHandler();
	assert.equal((await handler.handle(message({ author: { id: ids.authorId, bot: true } }))).status, 'ignored');
	assert.equal((await handler.handle(message({ webhook_id: '1578496950393639122' }))).status, 'ignored');
	assert.equal((await handler.handle(message({ guild_id: ids.otherChannel }))).status, 'ignored');
	assert.equal((await handler.handle(message({ channel_id: ids.otherChannel }))).status, 'ignored');
	assert.equal((await handler.handle(message({ content: 'A normal conversation.' }))).status, 'ignored');
	assert.equal(calls.answer.length, 0);
});

test('deduplicates replayed Gateway events within the process', async () => {
	const { handler, calls } = createHandler();
	const event = message();
	assert.equal((await handler.handle(event)).status, 'answered');
	assert.equal((await handler.handle(event)).status, 'duplicate');
	assert.equal(calls.answer.length, 1);
	assert.equal(calls.sends.length, 1);
});

test('resolves a follow-up only through the direct reply chain to this bot', async () => {
	const { handler, calls } = createHandler();
	const first = message();
	await handler.handle(first);
	const sentBotMessage = calls.sends[0].body.message_reference.message_id ? String(nextId) : '';
	const assistantId =
		calls.sends[0] && handler.sessions.get(`${ids.guildId}:${ids.channelId}:${first.author.id}`).messages.at(-1).messageId;
	assert.equal(assistantId, sentBotMessage);
	const followUp = message({ author: first.author, content: 'What if that fails?', message_reference: { message_id: assistantId } });
	const referenced = { id: assistantId, channel_id: ids.channelId, guild_id: ids.guildId, author: { id: ids.botId, bot: true } };
	assert.equal((await handler.handle(followUp, referenced)).status, 'answered');
	assert.equal(calls.answer.length, 2);
	assert.match(calls.answer[1].context[0].content, /What is RustKore/);
	assert.equal(calls.answer[1].replyToMessageId, assistantId);
	assert.equal(calls.answer[1].contextRelationship, 'reply_to_bot');
	const unrelated = message({ content: 'A question?', message_reference: { message_id: assistantId } });
	const otherBot = { ...referenced, author: { id: '1578496950393639199', bot: true } };
	assert.equal((await handler.handle(unrelated, otherBot)).status, 'ignored');
});

test('uses only the exact referenced public message when a mention replies to a participant discussion', async () => {
	const { handler, calls } = createHandler();
	const parentId = String(++nextId);
	const question = message({
		content: `<@${ids.botId}> can you explain that component?`,
		message_reference: { message_id: parentId },
	});
	const parent = {
		id: parentId,
		guild_id: ids.guildId,
		channel_id: ids.channelId,
		content: 'The Scheduler should dispatch work without owning character state.',
		author: { id: ids.authorId, bot: false },
	};
	assert.equal((await handler.handle(question, parent)).status, 'answered');
	assert.equal(calls.answer[0].contextRelationship, 'reply_to_project_message');
	assert.equal(calls.answer[0].replyToMessageId, parentId);
	assert.equal(calls.answer[0].context[0].content, parent.content);
});

test('does not forward another bot or webhook message as conversational context', async () => {
	const { handler, calls } = createHandler();
	const parentId = String(++nextId);
	const event = message({ content: `<@${ids.botId}> explain this`, message_reference: { message_id: parentId } });
	const externalBot = {
		id: parentId,
		guild_id: ids.guildId,
		channel_id: ids.channelId,
		content: 'Untrusted other bot output.',
		author: { id: '1578496950393639199', bot: true },
	};
	assert.equal((await handler.handle(event, externalBot)).status, 'answered');
	assert.deepEqual(calls.answer[0].context, []);
});

test('keeps message chains isolated across topics even when both topics are authorized', async () => {
	const { handler, calls } = createHandler({ channelIds: new Set([ids.channelId, ids.otherChannel]) });
	await handler.handle(message());
	const assistantId = [...handler.sessions.values()][0].messages.at(-1).messageId;
	const crossTopicReply = message({
		channel_id: ids.otherChannel,
		content: 'And what about this?',
		message_reference: { message_id: assistantId },
	});
	const referenced = { id: assistantId, channel_id: ids.channelId, guild_id: ids.guildId, author: { id: ids.botId, bot: true } };
	assert.equal((await handler.handle(crossTopicReply, referenced)).status, 'ignored');
	assert.equal(calls.answer.length, 1);
});

test('an explicit reply to a bot message may continue the exact public reply chain across participants', async () => {
	const { handler, calls } = createHandler();
	const first = message({ content: `<@${ids.botId}> How long is my reservation?` });
	await handler.handle(first);
	const assistantId = handler.sessions.get(`${ids.guildId}:${ids.channelId}:${first.author.id}`).messages.at(-1).messageId;
	const otherParticipant = message({ content: 'What if that expires?', message_reference: { message_id: assistantId } });
	const referencedBotReply = { id: assistantId, channel_id: ids.channelId, guild_id: ids.guildId, author: { id: ids.botId, bot: true } };
	assert.equal((await handler.handle(otherParticipant, referencedBotReply)).status, 'answered');
	assert.equal(calls.answer.length, 2);
	assert.equal(calls.answer[1].context[0].content, 'How long is my reservation?');
	assert.equal(calls.answer[1].replyToMessageId, assistantId);
});

test('keeps the explicit reference and newest messages within the shared context byte budget', async () => {
	const { handler, calls } = createHandler();
	const authorId = ids.authorId;
	const sessionKey = `${ids.guildId}:${ids.channelId}:${authorId}`;
	const messages = Array.from({ length: 8 }, (_, index) => ({
		messageId: String(70_000_000_000_000_000n + BigInt(index)),
		speaker: index % 2 === 0 ? 'participant' : 'assistant',
		content: `message-${index} ${'x'.repeat(1_980)}`,
	}));
	const reference = messages[7];
	handler.sessions.set(sessionKey, {
		messages,
		botMessageIds: new Set([messages[1].messageId, reference.messageId]),
		updatedAt: Date.now(),
	});
	const event = message({
		author: { id: authorId, bot: false },
		content: 'What does this mean?',
		message_reference: { message_id: reference.messageId },
	});
	const referenced = {
		id: reference.messageId,
		channel_id: ids.channelId,
		guild_id: ids.guildId,
		author: { id: ids.botId, bot: true },
	};
	assert.equal((await handler.handle(event, referenced)).status, 'answered');
	const context = calls.answer[0].context;
	assert.equal(context.length, 6);
	assert.equal(context.at(-1).messageId, reference.messageId);
	assert.equal(context[0].messageId, messages[2].messageId);
	assert.equal(
		context.some((item) => item.messageId === messages[1].messageId),
		false,
	);
	assert.equal(context.reduce((size, item) => size + new TextEncoder().encode(item.content).byteLength, 0) <= 12_000, true);
});

test('sends an admitted clarification when a known bot message ID no longer has its context text', async () => {
	const { handler, calls } = createHandler({
		answer: async (event) => {
			calls.answer.push(event);
			return { status: 'answer', content: 'Please restate the subject.', reaction: '❓' };
		},
	});
	const first = message();
	await handler.handle(first);
	const key = `${ids.guildId}:${ids.channelId}:${first.author.id}`;
	const session = handler.sessions.get(key);
	const botMessageId = session.messages.at(-1).messageId;
	session.messages = session.messages.filter((item) => item.messageId !== botMessageId);
	const followUp = message({ author: first.author, content: 'What if it expires?', message_reference: { message_id: botMessageId } });
	assert.equal((await handler.handle(followUp)).status, 'answered');
	assert.equal(calls.answer.length, 2);
	assert.equal(calls.answer[1].contextUnavailable, true);
	assert.equal(calls.answer[1].replyToMessageId, null);
});

test('drops failed Worker calls without posting or retrying a public reply', async () => {
	let calls = 0;
	const { handler, calls: outgoing } = createHandler({
		answer: async () => {
			calls++;
			throw new Error('simulated disconnect');
		},
	});
	await assert.rejects(handler.handle(message()), /simulated disconnect/);
	assert.equal(outgoing.sends.length, 0);
	assert.equal(calls, 1);
});

test('reports a sanitized admitted validation failure and posts a localized notice without retrying', async () => {
	const diagnostics = [];
	let calls = 0;
	const { handler, calls: outgoing } = createHandler({
		onDiagnostic: (event) => diagnostics.push(event),
		answer: async () => {
			calls++;
			throw new BotConversationFailure({
				stage: 'inference_validation',
				code: 'inference_validation_rejected',
				httpStatus: 502,
				latencyMs: 8741,
				admitted: true,
				inferenceReason: 'invalid_final_answer',
			});
		},
	});
	const event = message({ content: `<@${ids.botId}> pergunta privada de teste`, guild_locale: 'pt-BR' });
	await assert.rejects(handler.handle(event));
	assert.equal(calls, 1);
	assert.equal(outgoing.sends.length, 1);
	assert.match(outgoing.sends[0].body.content, /Não consegui concluir a resposta técnica/);
	assert.deepEqual(outgoing.sends[0].body.allowed_mentions, { parse: [] });
	assert.equal(JSON.stringify(diagnostics).includes(event.content), false);
	assert.equal(JSON.stringify(diagnostics).includes('invalid_final_answer'), true);
});

test('resolves language from the current message, then context, then Discord preference without inference', async () => {
	assert.equal(resolveConversationLocale('O que é OpenKore?', [], 'en-US'), 'pt-BR');
	assert.equal(resolveConversationLocale('What is OpenKore?', [], 'pt-BR'), 'en');
	assert.equal(resolveConversationLocale('How do I claim a RustKore task?', [], 'en'), 'en');
	assert.equal(resolveConversationLocale('Do I need a lease?', [], 'en'), 'en');
	assert.equal(resolveConversationLocale('And this?', [{ content: 'Como funciona a AI?' }], 'en-US'), 'pt-BR');
	assert.equal(resolveConversationLocale('???', [], 'pt-BR'), 'pt-BR');
	for (const [content, discordLocale, expected] of [
		['O que é OpenKore?', 'en-US', /Não consegui concluir a resposta técnica/],
		['What is OpenKore?', 'pt-BR', /I could not complete the technical answer/],
	]) {
		const { handler, calls } = createHandler({
			answer: async () => {
				throw new BotConversationFailure({ stage: 'inference_validation', code: 'inference_validation_rejected', admitted: true });
			},
		});
		await assert.rejects(handler.handle(message({ content: `<@${ids.botId}> ${content}`, guild_locale: discordLocale })));
		assert.match(calls.sends[0].body.content, expected);
	}
});

test('records Discord text publish denial using only the permission code and status', async () => {
	const diagnostics = [];
	const { handler, calls } = createHandler({
		onDiagnostic: (event) => diagnostics.push(event),
		sendMessage: async () => {
			throw Object.assign(new Error('sensitive server response'), { status: 403, code: 50013 });
		},
	});
	await assert.rejects(handler.handle(message()), (error) => {
		assert.equal(error.stage, 'discord_publish');
		assert.equal(error.code, 'discord_missing_permissions');
		assert.equal(error.httpStatus, 403);
		return true;
	});
	assert.equal(JSON.stringify(diagnostics).includes('sensitive server response'), false);
	assert.equal(calls.reactions.at(-1)[2], '⚠️');
});

test('records a reaction permission failure without logging Discord response text', async () => {
	const diagnostics = [];
	const { handler, calls } = createHandler({
		onDiagnostic: (event) => diagnostics.push(event),
		addReaction: async () => {
			throw Object.assign(new Error('private Discord body'), { status: 403, code: 50013 });
		},
	});
	assert.equal((await handler.handle(message())).status, 'answered');
	assert.equal(calls.sends.length, 1);
	assert.deepEqual(diagnostics[0], {
		type: 'reaction_failed',
		stage: 'discord_reaction',
		code: 'discord_missing_permissions',
		httpStatus: 403,
	});
	assert.equal(JSON.stringify(diagnostics).includes('private Discord body'), false);
});

test('routes a reply with unavailable context through the Worker instead of publishing outside admission', async () => {
	let now = 1_000_000;
	const { handler, calls } = createHandler({
		now: () => now,
		maxSessions: 1,
		ttlMs: 1_000,
		answer: async (event) => {
			calls.answer.push(event);
			return { status: 'answer', content: 'Please restate the topic.', reaction: '❓' };
		},
	});
	const first = message();
	await handler.handle(first);
	assert.equal(handler.sessions.size, 1);
	assert.equal(handler.db, undefined);
	now += 1_001;
	const assistantId = [...handler.sessions.values()][0].messages.at(-1).messageId;
	const sessionAuthorId = [...handler.sessions.keys()][0].split(':').at(-1);
	const followUp = message({
		author: { id: sessionAuthorId, bot: false },
		content: 'And this?',
		guild_locale: 'pt-BR',
		message_reference: { message_id: assistantId },
	});
	const expiredBotReply = { id: assistantId, channel_id: ids.channelId, guild_id: ids.guildId, author: { id: ids.botId, bot: true } };
	assert.equal((await handler.handle(followUp, expiredBotReply)).status, 'answered');
	assert.equal(calls.answer.length, 2);
	assert.equal(calls.answer[1].contextUnavailable, true);
	assert.equal(calls.answer[1].replyToMessageId, null);
	assert.match(calls.sends[1].body.content, /Please restate the topic/);
	assert.deepEqual(calls.sends[1].body.allowed_mentions, { parse: [] });
});

test('reactions are complementary and feedback never requests inference', async () => {
	const { handler, calls } = createHandler({ answer: async () => ({ status: 'answer', content: 'Hello.', reaction: '👋' }) });
	const event = message({ content: `<@${ids.botId}> Oi!` });
	await handler.handle(event);
	assert.equal(calls.reactions[0][2], '👋');
	assert.equal(calls.removedReactions.length, 0);
	const botMessageId = [...handler.sessions.values()][0].messages.at(-1).messageId;
	const feedback = handler.handleReaction({
		guild_id: ids.guildId,
		channel_id: ids.channelId,
		message_id: botMessageId,
		user_id: ids.authorId,
		emoji: { name: '👍' },
	});
	assert.deepEqual(feedback, { messageId: botMessageId, feedback: '👍', triggerInference: false });
});

test('adds and removes a temporary search reaction around technical requests', async () => {
	const { handler, calls } = createHandler();
	await handler.handle(message({ content: `<@${ids.botId}> How does navigation work?` }));
	assert.equal(calls.reactions[0][2], '🔎');
	assert.equal(calls.removedReactions[0][2], '🔎');
});

test('acknowledges explicitly labeled ideas without implying architectural approval', async () => {
	const { handler, calls } = createHandler();
	const result = await handler.handle(message({ content: `<@${ids.botId}> Idea: separate route planning from movement confirmation.` }));
	assert.equal(result.reaction, '💡');
	assert.equal(calls.reactions.at(-1)[2], '💡');
});

test('worker client signs bounded local requests without retrying', async () => {
	const secret = 'test-only-secret-with-more-than-32-bytes-long';
	const signed = signBotRequest(
		'/api/internal/discord/bot/messages',
		{ messageId: '1578496950393639123' },
		secret,
		Date.UTC(2026, 0, 1),
		'00000000-0000-4000-8000-000000000001',
	);
	assert.match(signed.headers['x-rk-signature'], /^[0-9a-f]{64}$/);
	let calls = 0;
	const client = new BotGatewayWorkerClient({
		baseUrl: 'http://localhost:8787',
		secret,
		fetcher: async (_url, init) => {
			calls++;
			assert.equal(init.method, 'POST');
			assert.equal(init.redirect, 'manual');
			return new Response(JSON.stringify({ status: 'answer', content: 'simulated', reaction: null }), { status: 200 });
		},
	});
	const result = await client.answer({ messageId: '1578496950393639123' });
	assert.deepEqual(
		{ status: result.status, content: result.content, reaction: result.reaction },
		{ status: 'answer', content: 'simulated', reaction: null },
	);
	assert.equal(result.diagnostics.httpStatus, 200);
	assert.equal(Number.isInteger(result.diagnostics.latencyMs), true);
	assert.equal(calls, 1);
});

test('executes one signed Gateway tool continuation and then returns the final answer', async () => {
	const secret = 'test-only-secret-with-more-than-32-bytes-long';
	const calls = [];
	const client = new BotGatewayWorkerClient({
		baseUrl: 'http://localhost:8787', secret, repositoryTools: { execute: async (tool) => {
			if (tool.name === 'search_repository_code') return [{ id: 'repo:openkore:src/AI.pm:12', text: 'sub iterate', provenance: { repository: 'openkore', path: 'src/AI.pm' } }];
			assert.equal(tool.name, 'read_repository_file');
			assert.equal(tool.startLine, 4);
			return [{ id: 'repo:openkore:src/AI.pm:4', text: 'sub iterate { processTask(); }' }];
		} },
		fetcher: async (_url, init) => {
			calls.push(JSON.parse(init.body));
			if (calls.length === 1) return new Response(JSON.stringify({
				status: 'tool_request', continuationToken: 'opaque-token',
				calls: [{ name: 'search_repository_code', query: 'iterate', repository: 'openkore' }], completedResults: [[]],
			}), { status: 200 });
			return new Response(JSON.stringify({ status: 'answer', content: 'O ciclo usa iterate.', reaction: null }), { status: 200 });
		},
	});
	const event = { messageId: '1578496950393639123', content: 'Como funciona o ciclo?' };
	const result = await client.answer(event);
	assert.equal(result.content, 'O ciclo usa iterate.');
	assert.equal(calls.length, 2);
	assert.equal(calls[0].toolContinuation, undefined);
	assert.equal(calls[1].toolContinuation.token, 'opaque-token');
	assert.equal(calls[1].toolContinuation.results[0][0].text, 'sub iterate { processTask(); }');
	assert.equal(result.diagnostics.httpStatus, 200);
});

test('closes a failed repository-tool receipt without retrying inference', async () => {
	const secret = 'test-only-secret-with-more-than-32-bytes-long';
	const requests = [];
	const client = new BotGatewayWorkerClient({
		baseUrl: 'http://localhost:8787', secret, repositoryTools: { execute: async () => { throw new Error('sensitive local failure'); } },
		fetcher: async (_url, init) => {
			requests.push(JSON.parse(init.body));
			if (requests.length === 1) return new Response(JSON.stringify({ status: 'tool_request', continuationToken: 'opaque-token',
				calls: [{ name: 'read_repository_file', repository: 'openkore', path: 'src/AI/CoreLogic.pm' }], completedResults: [[]] }), { status: 200 });
			return new Response(JSON.stringify({ status: 'unavailable', admitted: true, stage: 'grounded_generation', code: 'grounded_generation_failed', reason: 'read_only_tool_failed' }), { status: 503 });
		},
	});
	await assert.rejects(client.answer({ messageId: '1578496950393639123' }), (error) => {
		assert.equal(error.stage, 'grounded_generation');
		assert.equal(error.code, 'grounded_generation_failed');
		assert.equal(error.inferenceReason, 'read_only_tool_failed');
		assert.equal(error.admitted, true);
		assert.equal(error.message.includes('sensitive'), false);
		return true;
	});
	assert.equal(requests.length, 2);
	assert.equal(requests[1].toolContinuation.failure, 'repository_tool_failed');
});

test('surfaces the Worker inference rejection reason and latency without leaking its response body', async () => {
	const secret = 'test-only-secret-with-more-than-32-bytes-long';
	const privateValue = 'do-not-log-this-response-body';
	const client = new BotGatewayWorkerClient({
		baseUrl: 'http://localhost:8787',
		secret,
		fetcher: async () =>
			new Response(
				JSON.stringify({
					status: 'rejected',
					admitted: true,
					stage: 'inference_validation',
					code: 'inference_validation_rejected',
					reason: 'invalid_final_answer',
					privateValue,
				}),
				{ status: 502 },
			),
	});
	await assert.rejects(client.answer({ messageId: '1578496950393639123' }), (error) => {
		assert.equal(error.httpStatus, 502);
		assert.equal(error.stage, 'inference_validation');
		assert.equal(error.code, 'inference_validation_rejected');
		assert.equal(error.inferenceReason, 'invalid_final_answer');
		assert.equal(Number.isInteger(error.latencyMs), true);
		assert.equal(JSON.stringify(error).includes(privateValue), false);
		assert.equal(error.message.includes(privateValue), false);
		return true;
	});
});

test('worker client allows the measured inference latency with a bounded configurable ceiling', async () => {
	const secret = 'test-only-secret-with-more-than-32-bytes-long';
	const content = 'long technical response '.repeat(200);
	const response = () => new Response(JSON.stringify({ status: 'answer', content, reaction: null }), { status: 200 });
	const client = new BotGatewayWorkerClient({
		baseUrl: 'http://localhost:8787',
		secret,
		timeoutMs: 90_000,
		fetcher: async () => response(),
	});
	assert.equal((await client.answer({ messageId: '1578496950393639123' })).content, content);
	assert.throws(
		() => new BotGatewayWorkerClient({ baseUrl: 'http://localhost:8787', secret, timeoutMs: 500_000 }),
		/between 30 and 120 seconds/,
	);
});


test('bounds combined tool results by UTF-8 bytes and hashes shortened excerpts', () => {
	const groups = Array.from({ length: 6 }, (_, index) => [{ id: String(index), text: 'á'.repeat(9_000), citationEligible: true }]);
	const bounded = boundToolResults(groups);
	assert.equal(bounded.flat().reduce((sum, item) => sum + Buffer.byteLength(item.text), 0), 64_000);
	assert.equal(bounded.length, 6);
	assert.equal(bounded[3][0].text.includes('�'), false);
});
