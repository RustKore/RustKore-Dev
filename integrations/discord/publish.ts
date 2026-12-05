import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DiscordApiError, DiscordClient, DiscordRequestUncertainError } from "./client.ts";
import channelConfigFile from "./channels.json" with { type: "json" };
import rules from "./content/rules.json" with { type: "json" };
import communityRoles from "./content/community-roles.json" with { type: "json" };
import welcome from "./content/welcome.json" with { type: "json" };
import introductions from "./content/introductions.json" with { type: "json" };
import projectStatus from "./content/project-status.json" with { type: "json" };
import announcements from "./content/announcements.json" with { type: "json" };

type Field = { name: string; value: string };
export type Publication = {
	key: string; channel: string; title: string; description?: string; fields?: Field[]; closing?: string; pin: boolean;
};
type ChannelDefinition = { id: string; type: number };
type ChannelConfig = { guildId: string; applicationIdEnv: string; channels: Record<string, ChannelDefinition> };
type Embed = { title: string; description?: string; color: number; fields?: Field[]; footer: { text: string } };
type Message = { id: string; channel_id: string; author: { id: string; bot?: boolean }; webhook_id?: string; embeds?: Array<Record<string, unknown>>; pinned: boolean };
type RegistryEntry = { key: string; guildId: string; channelId: string; messageId: string; botId: string; contentHash: string; marker: string; status: "published" | "pending" };
type Registry = { version: 1; entries: Record<string, RegistryEntry> };

export const BRAND_COLOR = 0xc67446;
export const PUBLICATION_ORDER = ["rules", "community_roles", "welcome", "introductions", "project_status", "announcements"] as const;
export const EMBED_MARKER_PREFIX = "rk:official:";
const PERMISSIONS = Object.freeze({
	VIEW_CHANNEL: 1n << 10n,
	SEND_MESSAGES: 1n << 11n,
	EMBED_LINKS: 1n << 14n,
	READ_MESSAGE_HISTORY: 1n << 16n,
	PIN_MESSAGES: 1n << 51n,
});
const REQUIRED_BASE = ["VIEW_CHANNEL", "READ_MESSAGE_HISTORY"] as const;
const REQUIRED_WRITE = ["SEND_MESSAGES", "EMBED_LINKS"] as const;
const MAX_HISTORY_SCAN = 5_000;

function stableJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
	return JSON.stringify(value);
}

export function markerFor(key: string): string { return `${EMBED_MARKER_PREFIX}${key}`; }

export function renderEmbed(publication: Publication): Embed {
	const description = [publication.description, publication.closing].filter(Boolean).join("\n\n");
	return {
		title: publication.title,
		...(description ? { description } : {}),
		color: BRAND_COLOR,
		...(publication.fields?.length ? { fields: publication.fields } : {}),
		footer: { text: markerFor(publication.key) },
	};
}

export function validateContent(publications: Publication[], config: ChannelConfig): string[] {
	const problems: string[] = [];
	if (!/^\d{17,20}$/.test(config.guildId)) problems.push("Configured guild ID must be a snowflake string");
	const channelIds = Object.values(config.channels).map((channel) => channel.id);
	if (channelIds.some((id) => typeof id !== "string" || !/^\d{17,20}$/.test(id))) problems.push("Every configured channel ID must be a snowflake string");
	if (new Set(channelIds).size !== channelIds.length) problems.push("Configured channel IDs must be unique");
	if (!/^[A-Z][A-Z0-9_]+$/.test(config.applicationIdEnv)) problems.push("Application ID environment variable name is invalid");
	if (publications.length !== 6) problems.push(`Expected six publications; found ${publications.length}`);
	if (stableJson(publications.map((p) => p.key)) !== stableJson(PUBLICATION_ORDER)) problems.push("Publication keys or order differ from the institutional sequence");
	const seen = new Set<string>();
	for (const publication of publications) {
		if (seen.has(publication.key)) problems.push(`${publication.key}: duplicate publication key`);
		seen.add(publication.key);
		if (!config.channels[publication.channel]) problems.push(`${publication.key}: destination is not allowlisted`);
		const embed = renderEmbed(publication);
		const description = embed.description ?? "";
		if (!publication.title.trim() || publication.title.length > 256) problems.push(`${publication.key}: title must contain 1–256 characters`);
		if (description.length > 4096) problems.push(`${publication.key}: description exceeds 4096 characters`);
		if ((publication.fields?.length ?? 0) > 25) problems.push(`${publication.key}: more than 25 fields`);
		for (const field of publication.fields ?? []) {
			if (!field.name.trim() || field.name.length > 256) problems.push(`${publication.key}: field name must contain 1–256 characters`);
			if (!field.value.trim() || field.value.length > 1024) problems.push(`${publication.key}: field value must contain 1–1024 characters`);
		}
		const total = embed.title.length + description.length + (publication.fields ?? []).reduce((sum, f) => sum + f.name.length + f.value.length, 0) + embed.footer.text.length;
		if (total > 6000) problems.push(`${publication.key}: combined embed text exceeds 6000 characters`);
		if (/@(everyone|here)|<@&\d+>|<@!?\d+>/i.test(description + (publication.fields ?? []).map((f) => `${f.name}\n${f.value}`).join("\n"))) problems.push(`${publication.key}: notification mentions are not allowed`);
	}
	return problems;
}

export async function loadContent(): Promise<Publication[]> {
	return [rules, communityRoles, welcome, introductions, projectStatus, announcements] as Publication[];
}

export async function loadChannelConfig(): Promise<ChannelConfig> {
	return channelConfigFile as ChannelConfig;
}

export function defaultRegistryPath(env = process.env): string {
	return resolve(env.RUSTKORE_DISCORD_REGISTRY ?? join(homedir(), ".rustkore", "discord", "publications.json"));
}

async function loadRegistry(path: string): Promise<Registry> {
	try {
		const parsed = JSON.parse(await readFile(path, "utf8")) as Registry;
		if (parsed?.version !== 1 || !parsed.entries || typeof parsed.entries !== "object") throw new Error("Invalid registry schema");
		return parsed;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, entries: {} };
		throw new Error(`Publication registry is invalid at ${path}; repair it before continuing`);
	}
}

async function saveRegistry(path: string, registry: Registry): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
	const handle = await open(temp, "wx", 0o600);
	try {
		await handle.writeFile(`${JSON.stringify(registry, null, 2)}\n`, "utf8");
		await handle.sync();
	} finally { await handle.close(); }
	await rename(temp, path);
}

async function withLock<T>(registryPath: string, operation: () => Promise<T>): Promise<T> {
	const lockPath = `${registryPath}.lock`;
	await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 });
	let lock;
	try { lock = await open(lockPath, "wx", 0o600); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`Another publisher process holds ${lockPath}; check for a running process before removing a stale lock`);
		throw error;
	}
	try { await lock.writeFile(`${process.pid}\n`); await lock.sync(); return await operation(); }
	finally { await lock.close(); await rm(lockPath, { force: true }); }
}

function toBigInt(value: unknown, label: string): bigint {
	if (typeof value !== "string" || !/^\d+$/.test(value)) throw new Error(`Discord returned invalid ${label}`);
	return BigInt(value);
}

type Inspection = { botId: string };

async function inspectEnvironment(client: DiscordClient, config: ChannelConfig, writes: boolean, writeChannels = new Set(Object.keys(config.channels))): Promise<Inspection> {
	const expectedApplicationId = process.env[config.applicationIdEnv];
	if (!expectedApplicationId || !/^\d{17,20}$/.test(expectedApplicationId)) throw new Error(`${config.applicationIdEnv} must be configured as a Discord snowflake string`);
	const bot = await client.get<{ id: string; bot?: boolean }>("/users/@me");
	if (bot.id !== expectedApplicationId || bot.bot !== true) throw new Error(`Authenticated bot identity does not match ${config.applicationIdEnv}`);
	const guild = await client.get<Record<string, unknown>>(`/guilds/${config.guildId}`);
	if (guild.id !== config.guildId) throw new Error("Discord returned a different guild than configured");
	for (const [name, definition] of Object.entries(config.channels)) {
		const channel = await client.get<Record<string, unknown>>(`/channels/${definition.id}`);
		if (channel.id !== definition.id || channel.guild_id !== config.guildId) throw new Error(`${name} channel does not belong to the configured guild`);
		if (channel.type !== definition.type) throw new Error(`${name} channel has type ${String(channel.type)}; expected ${definition.type}`);
		const allowlisted = Object.values(config.channels).some((candidate) => candidate.id === channel.id);
		if (!allowlisted) throw new Error(`${name} channel is outside the publication allowlist`);
		let permissionResponse: { permissions: string };
		try { permissionResponse = await client.get<{ permissions: string }>(`/channels/${definition.id}/permissions/member/${bot.id}`); }
		catch (error) {
			if (error instanceof DiscordApiError && error.status === 403) throw new Error(`${name} (${definition.id}) effective permissions could not be checked; verify VIEW_CHANNEL access for the bot`);
			throw error;
		}
		const permissions = toBigInt(permissionResponse.permissions, `${name} effective permissions`);
		const pinRequired = name === "rules" || name === "general" || name === "introductions" || name === "project-status";
		const needs = writes && writeChannels.has(name) ? [...REQUIRED_BASE, ...REQUIRED_WRITE, ...(pinRequired ? ["PIN_MESSAGES"] : [])] : [...REQUIRED_BASE];
		const missing = needs.filter((permission) => (permissions & PERMISSIONS[permission as keyof typeof PERMISSIONS]) === 0n);
		if (missing.length) throw new Error(`${name} (${definition.id}) lacks effective Discord permissions: ${missing.join(", ")}`);
	}
	return { botId: bot.id };
}

function contentHash(embed: Embed): string { return createHash("sha256").update(stableJson(embed)).digest("hex"); }

function projectEmbed(embed: Record<string, unknown>): unknown {
	return {
		title: embed.title,
		...(typeof embed.description === "string" ? { description: embed.description } : {}),
		color: embed.color,
		...(Array.isArray(embed.fields) && embed.fields.length ? { fields: embed.fields.map((f) => ({ name: (f as Field).name, value: (f as Field).value, ...(typeof (f as { inline?: unknown }).inline === "boolean" ? { inline: (f as { inline: boolean }).inline } : {}) })) } : {}),
		footer: { text: (embed.footer as { text?: string } | undefined)?.text },
	};
}

function messageMatches(message: Message, embed: Embed): boolean {
	return Boolean(message.embeds?.length === 1 && stableJson(projectEmbed(message.embeds[0])) === stableJson(embed));
}

function validRegistryEntry(entry: RegistryEntry, config: ChannelConfig, botId: string, key: string, channelName: string): boolean {
	return entry.key === key && entry.guildId === config.guildId && entry.channelId === config.channels[channelName]?.id && entry.botId === botId && entry.marker === markerFor(key) && (!entry.messageId || /^\d{17,20}$/.test(entry.messageId));
}

async function getMessage(client: DiscordClient, channelId: string, messageId: string): Promise<Message | null> {
	try { return await client.get<Message>(`/channels/${channelId}/messages/${messageId}`); }
	catch (error) { if (error instanceof DiscordApiError && error.status === 404) return null; throw error; }
}

async function scanForMarker(client: DiscordClient, channelId: string, marker: string): Promise<{ messages: Message[]; complete: boolean }> {
	const matches: Message[] = [];
	let before: string | undefined;
	let count = 0;
	while (count < MAX_HISTORY_SCAN) {
		const limit = Math.min(100, MAX_HISTORY_SCAN - count);
		const query = new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) });
		const page = await client.get<Message[]>(`/channels/${channelId}/messages?${query}`);
		if (!Array.isArray(page)) throw new Error(`Invalid history response for channel ${channelId}`);
		for (const message of page) {
			if (message.embeds?.some((embed) => (embed.footer as { text?: string } | undefined)?.text === marker)) matches.push(message);
		}
		count += page.length;
		if (page.length < limit) return { messages: matches, complete: true };
		before = page.at(-1)?.id;
		if (!before) throw new Error(`Invalid history pagination for channel ${channelId}`);
	}
	return { messages: matches, complete: false };
}

export type PlanRow = { key: string; channel: string; action: "CREATE" | "UPDATE" | "UNCHANGED" | "PIN" | "BLOCKED"; detail?: string };

async function inspectPublication(client: DiscordClient, config: ChannelConfig, inspection: Inspection, registry: Registry, publication: Publication, recover: boolean): Promise<{ row: PlanRow; message?: Message; embed: Embed; hash: string }> {
	const channel = config.channels[publication.channel];
	const embed = renderEmbed(publication);
	const hash = contentHash(embed);
	const entry = registry.entries[publication.key];
	if (entry) {
		if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }, embed, hash };
		const existing = entry.messageId ? await getMessage(client, channel.id, entry.messageId) : null;
		if (!existing) {
			if (!recover && entry.status !== "pending") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
			const scan = await scanForMarker(client, channel.id, markerFor(publication.key));
			if (!scan.complete) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "History scan limit reached; cannot safely recover" }, embed, hash };
			if (scan.messages.length > 1) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple messages carry this publication marker" }, embed, hash };
			if (scan.messages.length === 1) {
				const candidate = scan.messages[0];
				if (candidate.author.id !== inspection.botId || candidate.webhook_id) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Recovery candidate was not authored by this bot" }, embed, hash };
				return { row: { key: publication.key, channel: publication.channel, action: messageMatches(candidate, embed) ? (publication.pin && !candidate.pinned ? "PIN" : "UNCHANGED") : "UPDATE", detail: "Unique recovery candidate found" }, message: candidate, embed, hash };
			}
			if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
			return { row: { key: publication.key, channel: publication.channel, action: "CREATE", detail: "Explicit recovery authorized" }, embed, hash };
		}
		if (existing.author.id !== inspection.botId || existing.webhook_id || existing.channel_id !== channel.id) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is not owned by this bot in the configured channel" }, embed, hash };
		if (!messageMatches(existing, embed)) return { row: { key: publication.key, channel: publication.channel, action: "UPDATE", detail: "Registered content differs" }, message: existing, embed, hash };
		if (publication.pin && !existing.pinned) return { row: { key: publication.key, channel: publication.channel, action: "PIN" }, message: existing, embed, hash };
		return { row: { key: publication.key, channel: publication.channel, action: "UNCHANGED" }, message: existing, embed, hash };
	}
	const scan = await scanForMarker(client, channel.id, markerFor(publication.key));
	if (!scan.complete) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "History scan reached 5000 messages; absence is not established" }, embed, hash };
	if (scan.messages.length > 1) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple messages carry this publication marker" }, embed, hash };
	if (scan.messages.length === 1) {
		if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Unregistered message already uses this publication marker; inspect and use --recover explicitly" }, message: scan.messages[0], embed, hash };
		const candidate = scan.messages[0];
		if (candidate.author.id !== inspection.botId || candidate.webhook_id) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Recovery candidate was not authored by this bot" }, message: candidate, embed, hash };
		return { row: { key: publication.key, channel: publication.channel, action: messageMatches(candidate, embed) ? (publication.pin && !candidate.pinned ? "PIN" : "UNCHANGED") : "UPDATE", detail: "Explicit recovery adopted the unique candidate" }, message: candidate, embed, hash };
	}
	return { row: { key: publication.key, channel: publication.channel, action: "CREATE" }, embed, hash };
}

export async function preview(): Promise<void> {
	const publications = await loadContent();
	for (const publication of publications) console.log(JSON.stringify({ key: publication.key, destination: publication.channel, title: publication.title, embed: renderEmbed(publication), pin: publication.pin }, null, 2));
}

export async function validate(): Promise<void> {
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const problems = validateContent(publications, config);
	if (problems.length) throw new Error(problems.join("\n"));
	console.log(`VALID: ${publications.length} institutional publications; all configured IDs are strings and embed limits are respected.`);
}

export async function runReadOnly(mode: "check" | "plan" | "verify", options: { fetcher?: typeof fetch; registryPath?: string } = {}): Promise<PlanRow[]> {
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const problems = validateContent(publications, config);
	if (problems.length) throw new Error(problems.join("\n"));
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new TypeError("DISCORD_BOT_TOKEN is required for this operation");
	const client = new DiscordClient({ token, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
	const inspection = await inspectEnvironment(client, config, mode === "plan");
	const registryPath = options.registryPath ?? defaultRegistryPath();
	const registry = await loadRegistry(registryPath);
	const rows: PlanRow[] = [];
	for (const publication of publications) {
		const entry = registry.entries[publication.key];
		if (mode === "verify") {
			if (!entry) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "No publication is registered" }); continue; }
			if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			rows.push({ key: publication.key, channel: publication.channel, action: message && message.author.id === inspection.botId && !message.webhook_id && message.channel_id === entry.channelId && messageMatches(message, renderEmbed(publication)) && (!publication.pin || message.pinned) ? "UNCHANGED" : "BLOCKED", detail: message ? `message ${entry.messageId}` : "registered message missing or differs" });
		} else if (mode === "check") {
			if (!entry) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "No publication is registered" }); continue; }
			if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			const owned = message && message.author.id === inspection.botId && !message.webhook_id && message.channel_id === entry.channelId;
			const verified = owned && messageMatches(message, renderEmbed(publication)) && (!publication.pin || message.pinned);
			rows.push({ key: publication.key, channel: publication.channel, action: verified ? "UNCHANGED" : "BLOCKED", detail: !message ? "registered message missing" : !owned ? "authorship or channel differs" : "content or pin state differs" });
		} else {
			rows.push((await inspectPublication(client, config, inspection, registry, publication, false)).row);
		}
	}
	for (const row of rows) console.log(`${row.action.padEnd(9)} ${row.key} -> ${row.channel}${row.detail ? ` · ${row.detail}` : ""}`);
	return rows;
}

export async function apply(options: { key?: string; recover?: string; confirm: boolean; fetcher?: typeof fetch; registryPath?: string }): Promise<PlanRow[]> {
	if (!options.confirm) throw new Error("Apply requires the explicit --confirm flag");
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const problems = validateContent(publications, config);
	if (problems.length) throw new Error(problems.join("\n"));
	if (options.key && !PUBLICATION_ORDER.includes(options.key as typeof PUBLICATION_ORDER[number])) throw new Error("--key must be one of the six stable publication keys");
	if (options.recover && !PUBLICATION_ORDER.includes(options.recover as typeof PUBLICATION_ORDER[number])) throw new Error("--recover must be one of the six stable publication keys");
	if (options.key && options.recover && options.key !== options.recover) throw new Error("--key and --recover must identify the same publication");
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new TypeError("DISCORD_BOT_TOKEN is required for this operation");
	const client = new DiscordClient({ token, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
	const registryPath = options.registryPath ?? defaultRegistryPath();
	return withLock(registryPath, async () => {
		const selected = publications.filter((publication) => (!options.key || publication.key === options.key) && (!options.recover || publication.key === options.recover));
		if (selected.length === 0) throw new Error("No publication selected");
		const inspection = await inspectEnvironment(client, config, true, new Set(selected.map((publication) => publication.channel)));
		const registry = await loadRegistry(registryPath);
		const prepared = [];
		for (const publication of selected) prepared.push(await inspectPublication(client, config, inspection, registry, publication, publication.key === options.recover));
		const rows = prepared.map((item) => item.row);
		if (rows.some((row) => row.action === "BLOCKED")) {
			for (const row of rows) console.log(`${row.action.padEnd(9)} ${row.key} -> ${row.channel}${row.detail ? ` · ${row.detail}` : ""}`);
			throw new Error("Apply preflight failed; no server writes were made");
		}
		for (const item of prepared) console.log(`${item.row.action.padEnd(9)} ${item.row.key} -> ${item.row.channel}`);
		for (const item of prepared) {
			const publication = selected.find((candidate) => candidate.key === item.row.key)!;
			const channel = config.channels[publication.channel];
			let message = item.message;
			if (item.row.action === "CREATE") {
				const nonce = createHash("sha256").update(`${publication.key}:${item.hash}`).digest("hex").slice(0, 25);
				registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: "", botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "pending" };
				await saveRegistry(registryPath, registry);
				try {
					message = await client.post<Message>(`/channels/${channel.id}/messages`, { embeds: [item.embed], allowed_mentions: { parse: [] }, nonce, enforce_nonce: true });
				} catch (error) {
					if (error instanceof DiscordRequestUncertainError) throw new Error(`${publication.key}: POST outcome is uncertain; run check/plan to reconcile before retrying`);
					throw error;
				}
				if (!message?.id || message.channel_id !== channel.id || message.author?.id !== inspection.botId || message.webhook_id) throw new Error(`${publication.key}: Discord create response failed identity verification; registry remains pending`);
				registry.entries[publication.key] = { ...registry.entries[publication.key], messageId: message.id, status: "published" };
				await saveRegistry(registryPath, registry);
			} else if (item.row.action === "UPDATE") {
				if (!message || message.author.id !== inspection.botId || message.webhook_id) throw new Error(`${publication.key}: refusing to edit a message not owned by this bot`);
				await client.patch<Message>(`/channels/${channel.id}/messages/${message.id}`, { embeds: [item.embed], allowed_mentions: { parse: [] } });
				registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: message.id, botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "published" };
				await saveRegistry(registryPath, registry);
			}
			if (message && publication.pin && !message.pinned) await client.put(`/channels/${channel.id}/messages/pins/${message.id}`);
			const verified = message ? await getMessage(client, channel.id, message.id) : null;
			if (!verified || verified.author.id !== inspection.botId || verified.webhook_id || !messageMatches(verified, item.embed) || (publication.pin && !verified.pinned)) throw new Error(`${publication.key}: post-write verification failed`);
			registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: verified.id, botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "published" };
			await saveRegistry(registryPath, registry);
		}
		return rows;
	});
}

function parseArgs(argv: string[]): { command: string; key?: string; recover?: string; confirm: boolean } {
	const [command = "help", ...args] = argv;
	const options = { command, confirm: false } as { command: string; key?: string; recover?: string; confirm: boolean };
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--key" && args[i + 1]) options.key = args[++i];
		else if (args[i] === "--recover" && args[i + 1]) options.recover = args[++i];
		else if (args[i] === "--confirm") options.confirm = true;
		else throw new Error(`Unknown or incomplete option: ${args[i]}`);
	}
	return options;
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
	const options = parseArgs(argv);
	if (options.command === "preview") await preview();
	else if (options.command === "validate") await validate();
	else if (["check", "plan", "verify"].includes(options.command)) await runReadOnly(options.command as "check" | "plan" | "verify");
	else if (options.command === "apply") await apply(options);
	else throw new Error("Commands: preview | validate | check | plan | apply --confirm [--key KEY] [--recover KEY] | verify");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error: unknown) => {
		if (error instanceof DiscordApiError) console.error(`${error.name}: HTTP ${error.status} at ${error.route}`);
		else console.error(error instanceof Error ? error.message : "Discord publisher failed");
		process.exitCode = 1;
	});
}
