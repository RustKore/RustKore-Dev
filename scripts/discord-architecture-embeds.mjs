import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import channels from '../integrations/discord/channels.json' with { type: 'json' };
import reviewPack from '../integrations/discord/architecture-editorial-review-pack.json' with { type: 'json' };
import { architecturePublicationComponents, ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../integrations/discord/architecture-components.js';
import { sha256Json } from '../integrations/discord/architecture-publication-approval.js';
import { readEmbedCorrelation } from '../integrations/discord/correlation.ts';
import { DiscordClient } from '../integrations/discord/client.ts';
import { decisionEmbed } from '../src/discord-events.ts';

const snowflake = (value) => typeof value === 'string' && /^\d{17,20}$/.test(value);
const sha256 = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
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
const withoutDescription = (embed) => {
	const { description: _description, ...rest } = embed;
	if (rest.type === 'rich') delete rest.type;
	if (rest.footer && typeof rest.footer === 'object') {
		const { proxy_icon_url: _proxyIconUrl, ...footer } = rest.footer;
		rest.footer = footer;
	}
	return rest;
};
function decodedMarkdownSource(value) {
	const special = new Set(['\\', '`', '*', '_', '{', '}', '[', ']', '(', ')', '#', '+', '-', '.', '!', '|', '>', '~']);
	let result = '';
	for (let index = 0; index < value.length; index++) {
		if (value[index] === '\\' && special.has(value[index + 1] ?? '')) {
			result += value[++index];
		} else result += value[index];
	}
	return result;
}

export function validateArchitectureEmbedManifest(value, pack = reviewPack, expectedForumId = value?.forumId) {
	if (
		!value ||
		value.version !== 1 ||
		value.guildId !== channels.guildId ||
		value.forumId !== expectedForumId ||
		!snowflake(expectedForumId) ||
		!Array.isArray(value.rows) ||
		value.rows.length !== 53
	)
		throw new Error('invalid_manifest');
	if (!Array.isArray(pack?.entries) || pack.entries.length !== 53) throw new Error('invalid_review_pack');
	const entries = new Map(pack.entries.map((entry) => [entry.canonicalId, entry]));
	const ids = new Set(),
		records = new Set(),
		threads = new Set(),
		starters = new Set();
	for (const row of value.rows) {
		const entry = entries.get(row?.decisionId);
		if (
			!entry ||
			typeof row.recordId !== 'string' ||
			(!/^(?:decision-)?[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.recordId) &&
				!/^D\d{2}$/.test(row.recordId)) ||
			!/^D\d{2}$/.test(row.decisionId) ||
			!snowflake(row.threadId) ||
			!snowflake(row.starterMessageId) ||
			row.guildId !== value.guildId ||
			row.forumId !== value.forumId ||
			row.visibility !== 'public' ||
			row.approvalState !== 'approved' ||
			row.officialRevision !== row.copySourceRevision ||
			!Number.isSafeInteger(row.officialRevision) ||
			row.officialRevision < 1 ||
			!sha256(row.copySourceSha256) ||
			!sha256(row.copyContentSha256) ||
			row.recordId !== entry.recordUrl.match(/#question=(.+)$/)?.[1] ||
			entry.discordUrl !== `https://discord.com/channels/${value.guildId}/${row.threadId}` ||
			row.discordTopicUrl !== `https://discord.com/channels/${value.guildId}/${row.threadId}`
		)
			throw new Error(`invalid_or_stale_manifest:${row?.decisionId ?? 'unknown'}`);
		if (ids.has(row.decisionId) || records.has(row.recordId) || threads.has(row.threadId) || starters.has(row.starterMessageId))
			throw new Error('duplicate_manifest_identity');
		ids.add(row.decisionId);
		records.add(row.recordId);
		threads.add(row.threadId);
		starters.add(row.starterMessageId);
	}
	return value.rows;
}

function expectedEmbed(row, entry, existingEmbed) {
	const copy = entry.discordCopy;
	// State text is deliberately only a comparison baseline; the decoded-description
	// guard below rejects any non-Markdown difference before a message can be patched.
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
		alternatives: copy.alternatives.map((title, index) => ({
			id: `${row.decisionId}-alternative-${index + 1}`,
			title,
			advantages: [],
			disadvantages: [],
			tradeoffs: [],
		})),
	};
	return decisionEmbed(
		snapshot,
		{ entityType: 'decision', entityId: row.recordId },
		{
			content: {
				title: copy.title,
				problem: copy.question,
				discussion: copy.discussion,
				conclusion: copy.conclusion || null,
				alternatives: copy.alternatives.map((title, index) => ({ id: `${index}`, title })),
			},
			footerIconUrl: existingEmbed?.footer?.icon_url ?? null,
			rejectTruncation: true,
		},
	);
}

function validateComponents(row, entry, components) {
	if (!Array.isArray(components)) throw new Error(`components_missing:${row.decisionId}`);
	const normalized = architecturePublicationComponents(components);
	if (stableComponents(normalized) !== stableComponents(components)) throw new Error(`components_not_current:${row.decisionId}`);
	const flat = components.flatMap((component) => component.components ?? []);
	const links = flat.filter((component) => component.type === 2 && component.style === 5);
	const portuguese = flat.filter((component) => component.custom_id === ARCHITECTURE_PORTUGUESE_BUTTON_ID);
	if (links.length !== 1 || links[0].label !== 'Architecture reference' || links[0].url !== entry.recordUrl || portuguese.length !== 1)
		throw new Error(`component_identity_mismatch:${row.decisionId}`);
}

async function inspectOne(row, entry, { forumId, botId, client }) {
	const thread = await client.get(`/channels/${row.threadId}`);
	if (
		thread?.id !== row.threadId ||
		thread?.guild_id !== channels.guildId ||
		thread?.parent_id !== forumId ||
		thread?.type !== 11 ||
		thread?.owner_id !== botId ||
		thread?.thread_metadata?.locked === true
	)
		throw new Error(`thread_identity_mismatch:${row.decisionId}`);
	const message = await client.get(`/channels/${row.threadId}/messages/${row.starterMessageId}`);
	if (message?.id !== row.starterMessageId || message?.channel_id !== row.threadId || message?.author?.id !== botId || message?.webhook_id)
		throw new Error(`starter_identity_mismatch:${row.decisionId}`);
	if (message.content !== '') throw new Error(`starter_content_mismatch:${row.decisionId}`);
	const correlation = readEmbedCorrelation(message.embeds);
	if (
		correlation.state !== 'valid' ||
		correlation.value.kind !== 'snapshot' ||
		correlation.value.entityType !== 'decision' ||
		(correlation.value.entityId !== row.decisionId && correlation.value.entityId !== row.recordId) ||
		correlation.value.revision !== String(row.officialRevision)
	)
		throw new Error(`starter_correlation_mismatch:${row.decisionId}`);
	validateComponents(row, entry, message.components);
	if (!Array.isArray(message.embeds) || message.embeds.length !== 1) throw new Error(`embed_count_mismatch:${row.decisionId}`);
	const expected = expectedEmbed(row, entry, message.embeds[0]);
	const current = message.embeds[0];
	if (stable(withoutDescription(current)) !== stable(withoutDescription(expected)))
		throw new Error(`non_markdown_embed_difference:${row.decisionId}`);
	if (decodedMarkdownSource(String(current.description ?? '')) !== decodedMarkdownSource(expected.description))
		throw new Error(`embed_content_difference:${row.decisionId}`);
	return { thread, message, expected, state: current.description === expected.description ? 'already_current' : 'planned' };
}

async function verifyThreadArchiveState(row, { forumId, client }, archived, locked) {
	const thread = await client.get(`/channels/${row.threadId}`);
	if (
		thread?.id !== row.threadId ||
		thread?.guild_id !== channels.guildId ||
		thread?.parent_id !== forumId ||
		thread?.thread_metadata?.archived !== archived ||
		thread?.thread_metadata?.locked !== locked
	)
		throw new Error(`archive_state_changed:${row.decisionId}`);
	return thread;
}

export async function reconcileArchitectureEmbeds({
	manifest,
	pack = reviewPack,
	forumId,
	botId,
	client,
	apply = false,
	onResult = () => {},
}) {
	if (!snowflake(forumId) || !snowflake(botId) || !client || forumId !== manifest?.forumId) throw new Error('invalid_configuration');
	const rows = validateArchitectureEmbedManifest(manifest, pack);
	const entries = new Map(pack.entries.map((entry) => [entry.canonicalId, entry]));
	for (const row of rows) {
		const entry = entries.get(row.decisionId);
		if ((await sha256Json(entry.discordCopy)) !== row.copyContentSha256) throw new Error(`approved_copy_hash_mismatch:${row.decisionId}`);
	}
	const inspected = [];
	for (const row of rows) {
		try {
			const item = await inspectOne(row, entries.get(row.decisionId), { forumId, botId, client });
			const result = {
				decisionId: row.decisionId,
				threadId: row.threadId,
				starterMessageId: row.starterMessageId,
				state: item.state,
				change: item.state === 'planned' ? 'markdown_description_only' : null,
				archived: item.thread.thread_metadata?.archived === true,
				sourceRevision: row.officialRevision,
				sourceSha256: row.copySourceSha256,
				copyContentSha256: row.copyContentSha256,
				currentDescriptionSha256: await sha256Json(item.message.embeds[0].description ?? ''),
				expectedDescriptionSha256: await sha256Json(item.expected.description),
				originalContent: item.message.content,
				componentsSha256: await sha256Json(item.message.components),
			};
			inspected.push({ row, ...item, result });
		} catch (error) {
			const code = error instanceof Error ? error.message : 'inspection_failed';
			const result = { decisionId: row.decisionId, threadId: row.threadId, state: 'conflict', code };
			inspected.push({ row, result, error: code });
		}
	}
	if (apply && inspected.some((item) => item.error)) {
		for (const item of inspected) onResult(item.result);
		return {
			total: inspected.length,
			planned: inspected.filter((item) => item.result.state === 'planned').length,
			alreadyCurrent: inspected.filter((item) => item.result.state === 'already_current').length,
			conflicts: inspected.filter((item) => item.error).length,
			updated: 0,
			results: inspected.map((item) => item.result),
		};
	}
	if (!apply) {
		for (const item of inspected) onResult(item.result);
		return {
			total: inspected.length,
			planned: inspected.filter((item) => item.result.state === 'planned').length,
			alreadyCurrent: inspected.filter((item) => item.result.state === 'already_current').length,
			conflicts: inspected.filter((item) => item.error).length,
			updated: 0,
			results: inspected.map((item) => item.result),
		};
	}
	let updated = 0;
	for (const item of inspected) {
		if (item.result.state === 'already_current') {
			onResult(item.result);
			continue;
		}
		const entry = entries.get(item.row.decisionId);
		let operationError = null;
		let restorationError = null;
		let archiveTransitionAttempted = false;
		let initialLocked = false;
		try {
			const current = await inspectOne(item.row, entry, { forumId, botId, client });
			initialLocked = current.thread.thread_metadata?.locked === true;
			if (
				current.thread.thread_metadata?.archived !== item.result.archived ||
				current.message.content !== item.result.originalContent ||
				(await sha256Json(current.message.components)) !== item.result.componentsSha256
			)
				throw new Error(`message_changed_after_preflight:${item.row.decisionId}`);
			if (current.state === 'already_current') {
				item.result = { ...item.result, state: 'already_current' };
				onResult(item.result);
				continue;
			}
			if (item.result.archived) {
				archiveTransitionAttempted = true;
				await client.patch(`/channels/${item.row.threadId}`, { archived: false });
				await verifyThreadArchiveState(item.row, { forumId, client }, false, current.thread.thread_metadata?.locked === true);
			}
			const patched = await client.patch(`/channels/${item.row.threadId}/messages/${item.row.starterMessageId}`, {
				embeds: [current.expected],
			});
			if (
				patched?.content !== item.result.originalContent ||
				stableComponents(patched?.components ?? []) !== stableComponents(current.message.components) ||
				patched?.id !== item.row.starterMessageId ||
				patched?.author?.id !== botId ||
				stable(withoutDescription(patched?.embeds?.[0] ?? {})) !== stable(withoutDescription(current.expected)) ||
				patched?.embeds?.[0]?.description !== current.expected.description
			)
				throw new Error(`post_patch_verification_failed:${item.row.decisionId}`);
			if (!item.result.archived) await verifyThreadArchiveState(item.row, { forumId, client }, false, initialLocked);
		} catch (error) {
			operationError = error instanceof Error ? error.message : 'update_failed';
		} finally {
			if (archiveTransitionAttempted) {
				try {
					const latestThread = await client.get(`/channels/${item.row.threadId}`);
					if (latestThread?.thread_metadata?.archived !== item.result.archived) {
						await client.patch(`/channels/${item.row.threadId}`, { archived: item.result.archived });
					}
					await verifyThreadArchiveState(item.row, { forumId, client }, item.result.archived, initialLocked);
				} catch (error) {
					try {
						await verifyThreadArchiveState(item.row, { forumId, client }, item.result.archived, initialLocked);
					} catch {
						restorationError = error instanceof Error ? error.message : 'archive_restore_failed';
					}
				}
			}
		}
		if (restorationError || operationError) {
			item.result = {
				...item.result,
				state: 'conflict',
				code: restorationError ? `archive_restore_failed:${restorationError}` : operationError,
			};
			onResult(item.result);
			break;
		}
		item.result = { ...item.result, state: 'updated' };
		updated++;
		onResult(item.result);
	}
	return {
		total: inspected.length,
		planned: inspected.filter((item) => item.result.state === 'planned').length,
		alreadyCurrent: inspected.filter((item) => item.result.state === 'already_current').length,
		conflicts: inspected.filter((item) => item.result.state === 'conflict').length,
		updated,
		results: inspected.map((item) => item.result),
	};
}

function parseArgs(args) {
	const options = { manifestPath: null, apply: false, confirmed: false };
	for (let index = 0; index < args.length; index++) {
		if (args[index] === '--manifest' && args[index + 1]) options.manifestPath = args[++index];
		else if (args[index] === '--apply') options.apply = true;
		else if (args[index] === '--confirm') options.confirmed = true;
		else throw new Error('usage: npm run discord:architecture-embeds -- --manifest <protected-manifest.json> [--apply --confirm]');
	}
	if (!options.manifestPath || options.apply !== options.confirmed)
		throw new Error('usage: npm run discord:architecture-embeds -- --manifest <protected-manifest.json> [--apply --confirm]');
	return options;
}

async function main(args) {
	const options = parseArgs(args);
	const forumId = process.env.DISCORD_DECISIONS_FORUM_CHANNEL_ID;
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!forumId || !token)
		throw new Error('DISCORD_DECISIONS_FORUM_CHANNEL_ID and DISCORD_BOT_TOKEN are required; no Discord request was sent');
	const file = await open(options.manifestPath, constants.O_RDONLY | constants.O_NOFOLLOW);
	let manifest;
	try {
		const stat = await file.stat();
		if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new Error('manifest_must_be_a_private_regular_file');
		manifest = JSON.parse(await file.readFile('utf8'));
	} finally {
		await file.close();
	}
	validateArchitectureEmbedManifest(manifest, reviewPack, forumId);
	const client = new DiscordClient({ token, maxRetries: 2, executionContext: 'architecture-embed-reconciliation' });
	const bot = await client.get('/users/@me');
	if (!snowflake(bot?.id) || bot.bot !== true) throw new Error('invalid_bot_identity');
	const summary = await reconcileArchitectureEmbeds({
		manifest,
		forumId,
		botId: bot.id,
		client,
		apply: options.apply,
		onResult: (result) => process.stdout.write(`${JSON.stringify(result)}\n`),
	});
	process.stdout.write(`${JSON.stringify({ ...summary, results: undefined })}\n`);
	if (summary.conflicts) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main(process.argv.slice(2)).catch((error) => {
		process.stderr.write(`${error instanceof Error ? error.message : 'operation_failed'}\n`);
		process.exitCode = 1;
	});
