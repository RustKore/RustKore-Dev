import { describe, expect, it } from 'vitest';
import pack from '../integrations/discord/architecture-editorial-review-pack.json' with { type: 'json' };
import channels from '../integrations/discord/channels.json' with { type: 'json' };
import { architecturePublicationComponents, ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../integrations/discord/architecture-components.js';
import { correlationIconUrl } from '../integrations/discord/correlation.ts';
import { sha256Json } from '../integrations/discord/architecture-publication-approval.js';
import { decisionEmbed } from '../src/discord-events.ts';
import { reconcileArchitectureEmbeds } from '../scripts/discord-architecture-embeds.mjs';

const guildId = channels.guildId;
const forumId = '1578604680479641600';
const botId = '1578814293993066649';
const rows = pack.entries.map((entry, index) => {
	const threadId = entry.discordUrl.split('/').at(-1);
	const recordId = entry.recordUrl.match(/#question=(.+)$/)?.[1];
	const officialRevision = 2;
	return {
		decisionId: entry.canonicalId,
		recordId,
		threadId,
		starterMessageId: threadId,
		discordTopicUrl: `https://discord.com/channels/${guildId}/${threadId}`,
		officialRevision,
		copySourceRevision: officialRevision,
		copySourceSha256: 'a'.repeat(64),
		copyContentSha256: '',
		approvalState: 'approved',
		visibility: 'public',
		guildId,
		forumId,
		archiveState: index % 2 === 0 ? true : false,
		questionState: 'open',
		state: 'discussion',
	};
});
for (const row of rows) {
	const entry = pack.entries.find((item) => item.canonicalId === row.decisionId);
	row.copyContentSha256 = await sha256Json(entry.discordCopy);
}
const manifest = { version: 1, guildId, forumId, rows };
const portuguese = { type: 2, style: 2, label: '🇧🇷 Português', custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID };

function embedFor(row, entry, iconUrl) {
	const copy = entry.discordCopy;
	const snapshot = {
		id: row.recordId,
		publicId: row.decisionId,
		title: copy.title,
		problem: copy.question,
		discussion: copy.discussion,
		decisionClass: 'C',
		state: 'discussion',
		questionState: 'open',
		conclusion: copy.conclusion || null,
		alternatives: copy.alternatives.map((title, index) => ({ id: `${index}`, title, advantages: [], disadvantages: [], tradeoffs: [] })),
	};
	return decisionEmbed(
		snapshot,
		{ entityType: 'decision', entityId: row.recordId },
		{
			content: { ...copy, problem: copy.question, alternatives: copy.alternatives.map((title, index) => ({ id: `${index}`, title })) },
			footerIconUrl: iconUrl,
			rejectTruncation: true,
		},
	);
}

function fixtureClient({ representation = 'legacy', conflictAt = -1 } = {}) {
	const patches = [];
	const messages = new Map();
	const archiveStates = new Map();
	for (const [index, row] of rows.entries()) {
		const entry = pack.entries.find((item) => item.canonicalId === row.decisionId);
		const footerIcon = correlationIconUrl({
			kind: 'snapshot',
			entityType: 'decision',
			entityId: row.recordId,
			revision: '2',
			sourceId: 'cc385f76-e2aa-458f-8206-3057c78b1710',
			event: 'snapshot',
		});
		const expected = embedFor(row, entry, footerIcon);
		const legacyDescription =
			representation === 'legacy' && row.decisionId === 'D07' ? expected.description.replaceAll('A\\*', 'A*') : expected.description;
		const components = architecturePublicationComponents([
			{ type: 1, components: [{ type: 2, style: 5, label: 'Architecture reference', url: entry.recordUrl }, portuguese] },
		]);
		archiveStates.set(row.threadId, row.archiveState);
		messages.set(row.starterMessageId, {
			id: row.starterMessageId,
			channel_id: row.threadId,
			author: { id: botId, bot: true },
			content: '',
			embeds: [
				{
					...expected,
					type: 'rich',
					description: legacyDescription,
				},
			],
			components: structuredClone(components),
		});
		if (index === conflictAt) messages.get(row.starterMessageId).content = 'moderator edit';
	}
	return {
		patches,
		threadPatches: [],
		messages,
		archiveStates,
		getCalls: 0,
		async get(route) {
			this.getCalls++;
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
			const thread = /^\/channels\/(\d{17,20})$/.exec(route);
			if (thread) {
				this.threadPatches.push({ route, body: structuredClone(body) });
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
			const starter = /^\/channels\/(\d{17,20})\/messages\/(\d{17,20})$/.exec(route);
			if (!starter) throw new Error('unexpected_patch');
			if (archiveStates.get(starter[1])) throw new Error('cannot_edit_archived_thread');
			patches.push({ route, body: structuredClone(body) });
			const message = messages.get(starter[2]);
			message.embeds = body.embeds.map((embed) => ({ ...structuredClone(embed), type: 'rich' }));
			return structuredClone(message);
		},
	};
}

describe('Discord architecture embed reconciliation', () => {
	it('dry-run validates all 53 real pack entries and proposes only Markdown representation changes', async () => {
		const client = fixtureClient({ representation: 'legacy' });
		const result = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client });
		expect(result.total).toBe(53);
		expect(result.planned).toBe(1);
		expect(result.alreadyCurrent).toBe(52);
		expect(result.conflicts).toBe(0);
		expect(result.updated).toBe(0);
		expect(client.patches).toHaveLength(0);
		expect(result.results.filter((item) => item.state === 'planned').map((item) => item.decisionId)).toEqual(['D07']);
	});

	it('current embeds are idempotent and archived states are not changed', async () => {
		const client = fixtureClient({ representation: 'current' });
		const result = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client });
		expect(result.alreadyCurrent).toBe(53);
		expect(result.planned).toBe(0);
		expect(result.conflicts).toBe(0);
		expect(client.patches).toHaveLength(0);
		for (const row of rows) expect(client.archiveStates.get(row.threadId)).toBe(row.archiveState);
		const d07 = client.messages.get(rows.find((row) => row.decisionId === 'D07').starterMessageId).embeds[0].description;
		expect(d07).toContain('**Conventional A\\***');
		expect(d07).not.toContain('**Conventional A***');
	});

	it('apply changes only embeds and preserves content, components, associations, and archive state', async () => {
		const client = fixtureClient({ representation: 'legacy' });
		const before = new Map(
			[...client.messages].map(([id, message]) => [id, { content: message.content, components: structuredClone(message.components) }]),
		);
		const result = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client, apply: true });
		expect(result.updated).toBe(1);
		expect(result.conflicts).toBe(0);
		expect(client.patches).toHaveLength(1);
		expect(client.threadPatches).toEqual([
			{ route: `/channels/${rows[6].threadId}`, body: { archived: false } },
			{ route: `/channels/${rows[6].threadId}`, body: { archived: true } },
		]);
		for (const patch of client.patches) expect(Object.keys(patch.body)).toEqual(['embeds']);
		for (const row of rows) {
			const message = client.messages.get(row.starterMessageId);
			expect(message.content).toBe(before.get(row.starterMessageId).content);
			expect(message.components).toEqual(before.get(row.starterMessageId).components);
			expect(client.archiveStates.get(row.threadId)).toBe(row.archiveState);
		}
		const second = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client, apply: true });
		expect(second.alreadyCurrent).toBe(53);
		expect(second.updated).toBe(0);
		expect(client.patches).toHaveLength(1);
	});

	it('a REST identity or content conflict blocks the entire apply before the first write', async () => {
		const client = fixtureClient({ representation: 'legacy', conflictAt: 6 });
		const result = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client, apply: true });
		expect(result.conflicts).toBe(1);
		expect(result.updated).toBe(0);
		expect(client.patches).toHaveLength(0);
		expect(result.results[6].decisionId).toBe(rows[6].decisionId);
	});

	it('author, correlation, component, and approved-copy mismatches fail closed', async () => {
		const d07 = rows.find((row) => row.decisionId === 'D07');
		for (const mutate of [
			(message) => {
				message.author.id = '1578814293993066650';
			},
			(message) => {
				message.embeds[0].footer.icon_url =
					'https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png#rk1.snapshot.decision.D06.2.cc385f76-e2aa-458f-8206-3057c78b1710.snapshot';
			},
			(message) => {
				message.components[0].components[0].url = 'https://rustkore.dev/architecture.html#question=wrong';
			},
		]) {
			const client = fixtureClient({ representation: 'legacy' });
			mutate(client.messages.get(d07.starterMessageId));
			const result = await reconcileArchitectureEmbeds({ manifest, forumId, botId, client, apply: true });
			expect(result.conflicts).toBe(1);
			expect(result.updated).toBe(0);
			expect(client.patches).toHaveLength(0);
		}

		const client = fixtureClient({ representation: 'legacy' });
		const staleManifest = structuredClone(manifest);
		staleManifest.rows[6].copyContentSha256 = '0'.repeat(64);
		await expect(reconcileArchitectureEmbeds({ manifest: staleManifest, forumId, botId, client, apply: true })).rejects.toThrow(
			'approved_copy_hash_mismatch',
		);
		expect(client.getCalls).toBe(0);
		expect(client.patches).toHaveLength(0);
	});
});
