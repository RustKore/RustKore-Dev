import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import channels from '../integrations/discord/channels.json' with { type: 'json' };
import { architecturePublicationComponents, ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../integrations/discord/architecture-components.js';
import { readEmbedCorrelation } from '../integrations/discord/correlation.ts';
import { DiscordClient } from '../integrations/discord/client.ts';

const snowflake = (value) => typeof value === 'string' && /^\d{17,20}$/.test(value);
const architectureRecordId = (value) =>
	typeof value === 'string' &&
	(/^(?:decision-)?[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) || /^D\d{2}$/.test(value));
const stable = (value) => {
	if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
	if (value && typeof value === 'object')
		return `{${Object.keys(value)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
			.join(',')}}`;
	return JSON.stringify(value);
};
const stableComponents = (value) =>
	stable(
		value.map((row) => {
			const { id: _rowId, ...rowValue } = row;
			return {
				...rowValue,
				components: row.components.map((component) => {
					const { id: _componentId, ...componentValue } = component;
					return componentValue;
				}),
			};
		}),
	);

export function validateArchitectureComponentManifest(value, forumId) {
	if (
		!value ||
		value.version !== 1 ||
		value.guildId !== channels.guildId ||
		value.forumId !== forumId ||
		!Array.isArray(value.decisions) ||
		value.decisions.length !== 53
	)
		throw new Error('invalid_manifest');
	const ids = new Set();
	const threads = new Set();
	const starters = new Set();
	for (const row of value.decisions) {
		if (
			!row ||
			!/^D\d{2}$/.test(row.decisionId) ||
			!architectureRecordId(row.recordId) ||
			!snowflake(row.threadId) ||
			!snowflake(row.starterMessageId) ||
			row.discordTopicUrl !== `https://discord.com/channels/${value.guildId}/${row.threadId}`
		)
			throw new Error('invalid_manifest');
		if (ids.has(row.decisionId) || threads.has(row.threadId) || starters.has(row.starterMessageId))
			throw new Error('duplicate_manifest_identity');
		ids.add(row.decisionId);
		threads.add(row.threadId);
		starters.add(row.starterMessageId);
	}
	return value.decisions;
}

function validateMessageAndThread(row, thread, message, forumId, botId) {
	validateThreadIdentity(row, thread, forumId, botId);
	if (
		message?.id !== row.starterMessageId ||
		message?.channel_id !== row.threadId ||
		message?.author?.id !== botId ||
		message?.webhook_id ||
		!Array.isArray(message?.components)
	)
		throw new Error(`association_or_author_mismatch:${row.decisionId}`);
	const correlation = readEmbedCorrelation(message.embeds);
	if (
		correlation.state !== 'valid' ||
		correlation.value.kind !== 'snapshot' ||
		correlation.value.entityType !== 'decision' ||
		(correlation.value.entityId !== row.decisionId && correlation.value.entityId !== row.recordId)
	)
		throw new Error(`starter_correlation_mismatch:${row.decisionId}`);
}

function validateThreadIdentity(row, thread, forumId, botId) {
	if (
		thread?.id !== row.threadId ||
		thread?.guild_id !== channels.guildId ||
		thread?.parent_id !== forumId ||
		thread?.type !== 11 ||
		thread?.owner_id !== botId ||
		thread?.thread_metadata?.locked === true
	)
		throw new Error(`association_or_author_mismatch:${row.decisionId}`);
}

async function setThreadArchiveState(row, client, forumId, botId, archived) {
	const route = `/channels/${row.threadId}`;
	try {
		const updated = await client.patch(route, { archived });
		validateThreadIdentity(row, updated, forumId, botId);
		if (updated.thread_metadata?.archived !== archived) throw new Error(`archive_state_not_restored:${row.decisionId}`);
		return updated;
	} catch (error) {
		const current = await client.get(route);
		validateThreadIdentity(row, current, forumId, botId);
		if (current.thread_metadata?.archived === archived) return current;
		throw error;
	}
}

export async function reconcileArchitectureComponents({ manifest, forumId, botId, client, apply = false, onResult = () => {} }) {
	if (!snowflake(forumId) || !snowflake(botId) || !client) throw new Error('invalid_configuration');
	const decisions = validateArchitectureComponentManifest(manifest, forumId);
	const results = [];
	for (const row of decisions) {
		const thread = await client.get(`/channels/${row.threadId}`);
		const message = await client.get(`/channels/${row.threadId}/messages/${row.starterMessageId}`);
		validateMessageAndThread(row, thread, message, forumId, botId);
		const desired = architecturePublicationComponents(message.components);
		if (stableComponents(message.components) === stableComponents(desired)) {
			const result = { decisionId: row.decisionId, state: 'already_current' };
			results.push(result);
			onResult(result);
			continue;
		}
		if (!apply) {
			const result = { decisionId: row.decisionId, state: 'planned' };
			results.push(result);
			onResult(result);
			continue;
		}
		let temporarilyUnarchived = false;
		let updated;
		try {
			if (thread.thread_metadata?.archived === true) {
				if (thread.thread_metadata.locked === true) throw new Error(`locked_thread:${row.decisionId}`);
				temporarilyUnarchived = true;
				try {
					await setThreadArchiveState(row, client, forumId, botId, false);
				} catch (error) {
					const current = await client.get(`/channels/${row.threadId}`);
					validateThreadIdentity(row, current, forumId, botId);
					throw error;
				}
			}
			updated = await client.patch(`/channels/${row.threadId}/messages/${row.starterMessageId}`, { components: desired });
			const currentThread = temporarilyUnarchived ? await client.get(`/channels/${row.threadId}`) : thread;
			validateMessageAndThread(row, currentThread, updated, forumId, botId);
			if (
				stableComponents(updated.components) !== stableComponents(desired) ||
				stable(updated.content) !== stable(message.content) ||
				stable(updated.embeds) !== stable(message.embeds)
			)
				throw new Error(`post_patch_verification_failed:${row.decisionId}`);
		} finally {
			if (temporarilyUnarchived) await setThreadArchiveState(row, client, forumId, botId, true);
		}
		const result = { decisionId: row.decisionId, state: 'updated' };
		results.push(result);
		onResult(result);
	}
	return results;
}

function argumentsOf(args) {
	const options = { manifestPath: null, apply: false, confirmed: false };
	for (let index = 0; index < args.length; index++) {
		if (args[index] === '--manifest' && args[index + 1]) options.manifestPath = args[++index];
		else if (args[index] === '--apply') options.apply = true;
		else if (args[index] === '--confirm') options.confirmed = true;
		else
			throw new Error(
				'usage: node scripts/discord-architecture-components.mjs --manifest <read-only-association-export.json> [--apply --confirm]',
			);
	}
	if (!options.manifestPath || options.apply !== options.confirmed)
		throw new Error(
			'usage: node scripts/discord-architecture-components.mjs --manifest <read-only-association-export.json> [--apply --confirm]',
		);
	return options;
}

async function main(args) {
	const options = argumentsOf(args);
	const forumId = process.env.DISCORD_DECISIONS_FORUM_CHANNEL_ID;
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!forumId || !token) throw new Error('DISCORD_DECISIONS_FORUM_CHANNEL_ID and DISCORD_BOT_TOKEN are required');
	const manifest = JSON.parse(await readFile(options.manifestPath, 'utf8'));
	validateArchitectureComponentManifest(manifest, forumId);
	const client = new DiscordClient({ token, maxRetries: 2, executionContext: 'architecture-component-reconciliation' });
	const bot = await client.get('/users/@me');
	if (!snowflake(bot?.id) || bot.bot !== true) throw new Error('invalid_bot_identity');
	const results = await reconcileArchitectureComponents({
		manifest,
		forumId,
		botId: bot.id,
		client,
		apply: options.apply,
		onResult: (result) => process.stdout.write(`${result.decisionId}\t${result.state}\n`),
	});
	const counts = Object.fromEntries(
		['updated', 'already_current', 'planned'].map((state) => [state, results.filter((result) => result.state === state).length]),
	);
	process.stdout.write(`${JSON.stringify({ total: results.length, ...counts })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error instanceof Error ? error.message : 'operation_failed'}\n`);
		process.exitCode = 1;
	});
}
