import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscordRequestUncertainError } from '../integrations/discord/client.ts';
import { reconcileArchitectureComponents, validateArchitectureComponentManifest } from './discord-architecture-components.mjs';
import { ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../integrations/discord/architecture-components.js';
import { correlationIconUrl } from '../integrations/discord/correlation.ts';

const guildId = '1578496950393639105';
const forumId = '1578604680479641600';
const botId = '1578814293993066649';
const decisions = Array.from({ length: 53 }, (_, index) => ({
	decisionId: `D${String(index + 1).padStart(2, '0')}`,
	recordId: `decision-${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111`,
	threadId: String(1580000000000000000n + BigInt(index)),
	starterMessageId: String(1580000000000001000n + BigInt(index)),
	discordTopicUrl: `https://discord.com/channels/${guildId}/${String(1580000000000000000n + BigInt(index))}`,
}));
const manifest = { version: 1, guildId, forumId, decisions };
const link = {
	id: 14,
	type: 2,
	style: 5,
	label: 'Architecture reference',
	url: 'https://rustkore.dev/architecture.html?view=decisions#question=D01',
};
const button = { type: 2, style: 2, label: '🇧🇷 Português', custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID };

function fixtureClient({ patchFailureAfterWriteAt = -1 } = {}) {
	const patches = [];
	const archiveStates = new Map(decisions.map((row) => [row.threadId, true]));
	const messages = new Map(
		decisions.map((row) => [
			row.starterMessageId,
			{
				id: row.starterMessageId,
				channel_id: row.threadId,
				author: { id: botId, bot: true },
				content: `official starter ${row.decisionId}`,
				embeds: [
					{
						title: row.decisionId,
						description: 'official copy',
						footer: {
							icon_url: correlationIconUrl({
								kind: 'snapshot',
								entityType: 'decision',
								entityId: row.decisionId,
								revision: '1',
								sourceId: '11111111-1111-4111-8111-111111111111',
								event: 'snapshot',
							}),
						},
					},
				],
				components: [{ id: 13, type: 1, components: [link] }],
			},
		]),
	);
	let patchIndex = 0;
	return {
		patches,
		messages,
		archiveStates,
		async get(route) {
			const starter = /^\/channels\/(\d{17,20})\/messages\/(\d{17,20})$/.exec(route);
			if (starter) return structuredClone(messages.get(starter[2]));
			const thread = /^\/channels\/(\d{17,20})$/.exec(route);
			if (thread)
				return {
					id: thread[1],
					guild_id: guildId,
					parent_id: forumId,
					type: 11,
					owner_id: botId,
					thread_metadata: { archived: archiveStates.get(thread[1]), locked: false },
				};
			throw new Error('unexpected_get');
		},
		async patch(route, body) {
			patches.push({ route, body: structuredClone(body) });
			const thread = /^\/channels\/(\d{17,20})$/.exec(route);
			if (thread) {
				archiveStates.set(thread[1], body.archived);
				return {
					id: thread[1],
					guild_id: guildId,
					parent_id: forumId,
					type: 11,
					owner_id: botId,
					thread_metadata: { archived: body.archived, locked: false },
				};
			}
			const id = route.split('/').at(-1);
			const threadId = route.split('/')[2];
			if (archiveStates.get(threadId)) throw new Error('cannot_edit_archived_thread');
			const current = messages.get(id);
			const components = structuredClone(body.components);
			components[0].components = components[0].components.map((component) => (component.id ? component : { ...component, id: 15 }));
			const discordSerializedComponents = components.map((row) =>
				Object.fromEntries(
					Object.entries({
						...row,
						components: row.components.map((component) => Object.fromEntries(Object.entries(component).reverse())),
					}).reverse(),
				),
			);
			messages.set(id, { ...current, components: discordSerializedComponents });
			if (patchIndex++ === patchFailureAfterWriteAt) throw new DiscordRequestUncertainError(route, undefined, 'network');
			return structuredClone(messages.get(id));
		},
	};
}

test('component manifest requires 53 unique public decision/thread/starter identities', () => {
	assert.equal(validateArchitectureComponentManifest(manifest, forumId).length, 53);
	const legacyUuidManifest = structuredClone(manifest);
	legacyUuidManifest.decisions[0].recordId = '00000001-1111-4111-8111-111111111111';
	assert.equal(validateArchitectureComponentManifest(legacyUuidManifest, forumId).length, 53);
	const legacyDecisionIdsManifest = structuredClone(manifest);
	for (const decisionId of ['D04', 'D06', 'D07', 'D14', 'D49', 'D50', 'D51', 'D52', 'D53', 'D54', 'D55', 'D56']) {
		const row = legacyDecisionIdsManifest.decisions.find((item) => item.decisionId === decisionId);
		if (row) row.recordId = decisionId;
	}
	assert.equal(validateArchitectureComponentManifest(legacyDecisionIdsManifest, forumId).length, 53);
	assert.throws(() => validateArchitectureComponentManifest({ ...manifest, decisions: decisions.slice(1) }, forumId), /invalid_manifest/);
	assert.throws(
		() => validateArchitectureComponentManifest({ ...manifest, decisions: [...decisions.slice(0, 52), decisions[0]] }, forumId),
		/duplicate_manifest_identity/,
	);
});

test('dry-run reads and validates all 53 links without patching; apply changes only components and verifies each response', async () => {
	const client = fixtureClient();
	const plan = await reconcileArchitectureComponents({ manifest, forumId, botId, client });
	assert.equal(plan.length, 53);
	assert.ok(plan.every((row) => row.state === 'planned'));
	assert.equal(client.patches.length, 0);

	const applied = await reconcileArchitectureComponents({ manifest, forumId, botId, client, apply: true });
	assert.equal(applied.filter((row) => row.state === 'updated').length, 53);
	assert.equal(client.patches.filter((patch) => patch.route.includes('/messages/')).length, 53);
	assert.equal(client.patches.filter((patch) => !patch.route.includes('/messages/')).length, 106);
	for (const patch of client.patches.filter((patch) => patch.route.includes('/messages/'))) {
		assert.deepEqual(Object.keys(patch.body), ['components']);
		assert.deepEqual(patch.body.components[0], { id: 13, type: 1, components: [link, button] });
		assert.deepEqual(client.messages.get(patch.route.split('/').at(-1)).components[0].components[1], { ...button, id: 15 });
	}
	for (const row of decisions) {
		const message = client.messages.get(row.starterMessageId);
		assert.equal(message.content, `official starter ${row.decisionId}`);
		assert.equal(message.embeds[0].title, row.decisionId);
		assert.equal(client.archiveStates.get(row.threadId), true);
	}
	const resumed = await reconcileArchitectureComponents({ manifest, forumId, botId, client, apply: true });
	assert.ok(resumed.every((row) => row.state === 'already_current'));
	assert.equal(client.patches.length, 159);
	assert.equal(client.patches.filter((patch) => patch.route.includes('/messages/')).length, 53);
});

test('ambiguous patch outcome is safely resumed by reading the existing button before retry', async () => {
	const client = fixtureClient({ patchFailureAfterWriteAt: 10 });
	await assert.rejects(reconcileArchitectureComponents({ manifest, forumId, botId, client, apply: true }), DiscordRequestUncertainError);
	assert.equal(client.patches.filter((patch) => patch.route.includes('/messages/')).length, 11);
	assert.ok(decisions.every((row) => client.archiveStates.get(row.threadId) === true));
	const resumed = await reconcileArchitectureComponents({ manifest, forumId, botId, client, apply: true });
	assert.ok(resumed.slice(0, 11).every((row) => row.state === 'already_current'));
	assert.equal(resumed.filter((row) => row.state === 'updated').length, 42);
	assert.equal(client.patches.length, 159);
	assert.equal(client.patches.filter((patch) => patch.route.includes('/messages/')).length, 53);
});

test('mismatched authorship, channel correlation, or unrecognized components blocks the entry without writing', async () => {
	const client = fixtureClient();
	const originalGet = client.get.bind(client);
	client.get = async (route) => {
		const response = await originalGet(route);
		if (route.endsWith(`/messages/${decisions[0].starterMessageId}`)) response.author.id = '1578814293993066650';
		return response;
	};
	await assert.rejects(
		reconcileArchitectureComponents({ manifest, forumId, botId, client, apply: true }),
		/association_or_author_mismatch:D01/,
	);
	assert.equal(client.patches.length, 0);
});
