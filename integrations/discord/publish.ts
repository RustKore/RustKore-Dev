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
type RegistryEntry = { key: string; guildId: string; channelId: string; messageId: string; botId: string; contentHash: string; marker: string; status: "published" | "pending"; relocationPending?: true };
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

const FOOTERS: Record<string, string> = {
	rules: "RustKore · Community Rules",
	community_roles: "RustKore · Community Roles",
	welcome: "RustKore · Welcome",
	introductions: "RustKore · Introductions",
	project_status: "RustKore · About the Project",
	announcements: "RustKore · Announcements",
};
export function footerFor(key: string): string {
	const footer = FOOTERS[key];
	if (!footer) throw new Error("Unknown institutional publication key");
	return footer;
}
function matchesFooter(value: unknown, key: string): boolean {
	return value === markerFor(key) || value === footerFor(key);
}
export function renderEmbed(publication: Publication): Embed {
	const description = [publication.description, publication.closing].filter(Boolean).join("\n\n");
	return {
		title: publication.title,
		...(description ? { description } : {}),
		color: BRAND_COLOR,
		...(publication.fields?.length ? { fields: publication.fields } : {}),
		footer: { text: footerFor(publication.key) },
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

const RESPONSE_ONLY_EMBED_KEYS = new Set(["type", "proxy_url", "proxy_icon_url", "height", "width", "content_scan_version"]);

function normalizeEmbedValue(value: unknown, field = false): unknown {
	if (Array.isArray(value)) {
		if (value.length === 0) return undefined;
		return value.map((item) => normalizeEmbedValue(item, field));
	}
	if (value && typeof value === "object") {
		const normalized: Record<string, unknown> = {};
		for (const [key, child] of Object.entries(value)) {
			if (RESPONSE_ONLY_EMBED_KEYS.has(key) || child === undefined) continue;
			if (key === "fields" && Array.isArray(child) && child.length === 0) continue;
			if (key === "inline" && field) normalized.inline = child === true;
			else {
				const result = normalizeEmbedValue(child, key === "fields");
				if (result !== undefined) normalized[key] = result;
			}
		}
		if (field && !("inline" in normalized)) normalized.inline = false;
		return normalized;
	}
	return value;
}

export function projectEmbed(embed: Record<string, unknown>): unknown {
	return normalizeEmbedValue(embed);
}

export function messageMatches(message: Message, embed: Embed): boolean {
	return Boolean(message.embeds?.length === 1 && stableJson(projectEmbed(message.embeds[0])) === stableJson(projectEmbed(embed)));
}

type MessageIssue = "message_id" | "channel_id" | "webhook" | "author" | "marker" | "content" | "pin";
type MessageAssessment = { ok: true } | { ok: false; issue: MessageIssue; detail: string };

function markerFromMessage(message: Message): string | undefined {
	if (message.embeds?.length !== 1) return undefined;
	return (message.embeds[0].footer as { text?: string } | undefined)?.text;
}

function assessMessage(message: Message, expectedId: string, expectedChannelId: string, botId: string, publication: Publication, embed: Embed): MessageAssessment {
	if (message.id !== expectedId) return { ok: false, issue: "message_id", detail: "Message ID returned by Discord differs from the registered ID" };
	if (message.channel_id !== expectedChannelId) return { ok: false, issue: "channel_id", detail: "Message is in a different channel than the configured destination" };
	if (message.webhook_id) return { ok: false, issue: "webhook", detail: "Message was authored by a webhook" };
	if (message.author?.id !== botId) return { ok: false, issue: "author", detail: "Message was authored by a different user or bot" };
	if (!matchesFooter(markerFromMessage(message), publication.key)) return { ok: false, issue: "marker", detail: `Institutional marker does not match ${publication.key}` };
	if (!publication.pin && message.pinned) return { ok: false, issue: "pin", detail: "Message is pinned but this publication is configured not to pin; unpin manually if desired" };
	if (!messageMatches(message, embed)) return { ok: false, issue: "content", detail: "Message Embed content differs from the configured publication" };
	if (publication.pin && !message.pinned) return { ok: false, issue: "pin", detail: "Message is not pinned but this publication requires a pin" };
	return { ok: true };
}

function validRegistryEntry(entry: RegistryEntry, config: ChannelConfig, botId: string, key: string, channelName: string): boolean {
	return entry.key === key && entry.guildId === config.guildId && entry.channelId === config.channels[channelName]?.id && entry.botId === botId && entry.marker === markerFor(key) && (!entry.messageId || /^\d{17,20}$/.test(entry.messageId));
}

async function getMessage(client: DiscordClient, channelId: string, messageId: string): Promise<Message | null> {
	try { return await client.get<Message>(`/channels/${channelId}/messages/${messageId}`); }
	catch (error) { if (error instanceof DiscordApiError && error.status === 404) return null; throw error; }
}

async function scanForMarker(client: DiscordClient, channelId: string, key: string): Promise<{ messages: Message[]; complete: boolean }> {
	const matches: Message[] = [];
	let before: string | undefined;
	let count = 0;
	while (count < MAX_HISTORY_SCAN) {
		const limit = Math.min(100, MAX_HISTORY_SCAN - count);
		const query = new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) });
		const page = await client.get<Message[]>(`/channels/${channelId}/messages?${query}`);
		if (!Array.isArray(page)) throw new Error(`Invalid history response for channel ${channelId}`);
		for (const message of page) {
			if (message.embeds?.some((embed) => matchesFooter((embed.footer as { text?: string } | undefined)?.text, key))) matches.push(message);
		}
		count += page.length;
		if (page.length < limit) return { messages: matches, complete: true };
		before = page.at(-1)?.id;
		if (!before) throw new Error(`Invalid history pagination for channel ${channelId}`);
	}
	return { messages: matches, complete: false };
}

export type PlanRow = { key: string; channel: string; action: "CREATE" | "UPDATE" | "UNCHANGED" | "PIN" | "UNPUBLISHED" | "BLOCKED"; detail?: string };

function planFromMessage(message: Message, expectedId: string, channelId: string, botId: string, publication: Publication): PlanRow {
	const assessment = assessMessage(message, expectedId, channelId, botId, publication, renderEmbed(publication));
	if (assessment.ok) return { key: publication.key, channel: publication.channel, action: "UNCHANGED" };
	if (assessment.issue === "content") return { key: publication.key, channel: publication.channel, action: "UPDATE", detail: assessment.detail };
	if (assessment.issue === "pin" && publication.pin) return { key: publication.key, channel: publication.channel, action: "PIN", detail: assessment.detail };
	return { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: assessment.detail };
}

async function inspectPublication(client: DiscordClient, config: ChannelConfig, inspection: Inspection, registry: Registry, publication: Publication, recover: boolean): Promise<{ row: PlanRow; message?: Message; embed: Embed; hash: string }> {
	const channel = config.channels[publication.channel];
	const embed = renderEmbed(publication);
	const hash = contentHash(embed);
	const entry = registry.entries[publication.key];
	if (publication.key === "community_roles") {
		const old = await scanForMarker(client, config.channels.rules.id, publication.key);
		if (!old.complete || old.messages.length || entry?.channelId === config.channels.rules.id)
			return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Legacy roles destination: review and run relocate-roles --confirm" }, embed, hash };
	}
	if (entry) {
		if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }, embed, hash };
		const existing = entry.messageId ? await getMessage(client, channel.id, entry.messageId) : null;
		if (!existing) {
			if (!recover && entry.status !== "pending") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
			const scan = await scanForMarker(client, channel.id, publication.key);
			if (!scan.complete) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "History scan limit reached; cannot safely recover" }, embed, hash };
			if (scan.messages.length > 1) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple messages carry this publication marker" }, embed, hash };
			if (scan.messages.length === 1) {
				const candidate = scan.messages[0];
				const row = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, publication);
				if (row.action === "BLOCKED") return { row: { ...row, detail: `Recovery candidate: ${row.detail}` }, message: candidate, embed, hash };
				return { row: { ...row, detail: "Unique recovery candidate found" }, message: candidate, embed, hash };
			}
			if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
			return { row: { key: publication.key, channel: publication.channel, action: "CREATE", detail: "Explicit recovery authorized" }, embed, hash };
		}
		const row = planFromMessage(existing, entry.messageId, channel.id, inspection.botId, publication);
		if (row.action === "BLOCKED" && row.detail?.includes("marker")) {
			if (recover) {
				const scan = await scanForMarker(client, channel.id, publication.key);
				if (!scan.complete || scan.messages.length !== 1) return { row: { ...row, detail: scan.messages.length > 1 ? "Multiple messages carry this publication marker" : "Registered marker mismatch; recovery requires one unique matching message" }, embed, hash };
				const candidate = scan.messages[0];
				const candidateRow = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, publication);
				if (candidateRow.action === "BLOCKED") return { row: { ...candidateRow, detail: `Recovery candidate: ${candidateRow.detail}` }, message: candidate, embed, hash };
				return { row: { ...candidateRow, detail: "Explicit recovery adopted the unique matching candidate" }, message: candidate, embed, hash };
			}
			return { row, message: existing, embed, hash };
		}
		return { row, ...(row.action === "BLOCKED" ? {} : { message: existing }), embed, hash };
	}
	const scan = await scanForMarker(client, channel.id, publication.key);
	if (!scan.complete) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "History scan reached 5000 messages; absence is not established" }, embed, hash };
	if (scan.messages.length > 1) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple messages carry this publication marker" }, embed, hash };
	if (scan.messages.length === 1) {
		if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Unregistered message already uses this publication marker; inspect and use --recover explicitly" }, message: scan.messages[0], embed, hash };
		const candidate = scan.messages[0];
		const row = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, publication);
		if (row.action === "BLOCKED") return { row: { ...row, detail: `Recovery candidate: ${row.detail}` }, message: candidate, embed, hash };
		return { row: { ...row, detail: "Explicit recovery adopted the unique candidate" }, message: candidate, embed, hash };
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
		if (publication.key === "community_roles" && mode !== "plan") {
			const old = await scanForMarker(client, config.channels.rules.id, publication.key);
			if (!old.complete || old.messages.length || entry?.channelId === config.channels.rules.id) {
				rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Legacy roles destination: review and run relocate-roles --confirm" });
				continue;
			}
		}
		if (mode === "verify") {
			if (!entry) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "No publication is registered" }); continue; }
			if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }); continue; }
			if (!entry.messageId) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Publication is pending reconciliation; no Message ID is registered" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			if (!message) rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing" });
			else {
				const row = planFromMessage(message, entry.messageId, entry.channelId, inspection.botId, publication);
				rows.push({ ...row, ...(row.action === "UNCHANGED" ? { detail: `message ${entry.messageId}` } : {}) });
			}
		} else if (mode === "check") {
			if (!entry) { rows.push({ key: publication.key, channel: publication.channel, action: "UNPUBLISHED", detail: "No publication is registered yet" }); continue; }
			if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }); continue; }
			if (!entry.messageId) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Publication is pending reconciliation; no Message ID is registered" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			if (!message) rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing" });
			else rows.push(planFromMessage(message, entry.messageId, entry.channelId, inspection.botId, publication));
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
				const previousEntry = registry.entries[publication.key];
				registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: "", botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "pending" };
				await saveRegistry(registryPath, registry);
				try {
					message = await client.post<Message>(`/channels/${channel.id}/messages`, { embeds: [item.embed], allowed_mentions: { parse: [] }, nonce, enforce_nonce: true });
				} catch (error) {
					if (error instanceof DiscordRequestUncertainError) throw new Error(`${publication.key}: POST outcome is uncertain; run check/plan to reconcile before retrying`);
					if (error instanceof DiscordApiError && error.status >= 400 && error.status < 500) {
						if (previousEntry) registry.entries[publication.key] = previousEntry;
						else delete registry.entries[publication.key];
						await saveRegistry(registryPath, registry);
					}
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
			if (!verified || !assessMessage(verified, message!.id, channel.id, inspection.botId, publication, item.embed).ok) throw new Error(`${publication.key}: post-write verification failed`);
			registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: verified.id, botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "published" };
			await saveRegistry(registryPath, registry);
		}
		return rows;
	});
}

// Explicit one-time migration. Retain the source registry until the destination
// has been verified and the original message is confirmed absent.
export async function relocateRoles(options: { confirm: boolean; fetcher?: typeof fetch; registryPath?: string }): Promise<void> {
	if (!options.confirm) throw new Error("Relocation requires --confirm");
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const problems = validateContent(publications, config);
	if (problems.length) throw new Error(problems.join("\n"));
	const publication = publications.find((item) => item.key === "community_roles")!;
	if (publication.channel !== "project-status") throw new Error("Unexpected roles destination");
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new TypeError("DISCORD_BOT_TOKEN is required for this operation");
	const client = new DiscordClient({ token, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
	const registryPath = options.registryPath ?? defaultRegistryPath();
	await withLock(registryPath, async () => {
		const inspection = await inspectEnvironment(client, config, true, new Set(["project-status"]));
		const registry = await loadRegistry(registryPath);
		const entry = registry.entries.community_roles;
		const source = config.channels.rules.id;
		const target = config.channels["project-status"].id;
		const embed = renderEmbed(publication);
		const hash = contentHash(embed);
		const old = await scanForMarker(client, source, publication.key);
		const next = await scanForMarker(client, target, publication.key);
		if (!old.complete || !next.complete || old.messages.length > 1 || next.messages.length > 1) throw new Error("Ambiguous or incomplete relocation history; no writes made");
		if (entry && validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) {
			if (old.messages.length || next.messages.length !== 1 || next.messages[0].id !== entry.messageId || !assessMessage(next.messages[0], entry.messageId, target, inspection.botId, publication, embed).ok) throw new Error("Registered destination is not fully verified; inspect before proceeding");
			console.log("Community Roles already relocated");
			return;
		}
		if (!entry || !validRegistryEntry(entry, config, inspection.botId, publication.key, "rules") || entry.status !== "published" || !entry.messageId) throw new Error("Original registered Community Roles message is required; restore the original registry");
		const sourceId = entry.messageId;
		function assertOwned(message: Message, id: string, channel: string): void {
			if (message.id !== id || message.channel_id !== channel || message.author?.id !== inspection.botId || message.webhook_id || !matchesFooter(markerFromMessage(message), publication.key)) throw new Error("Relocation message identity mismatch");
		}
		const original = await getMessage(client, source, sourceId);
		if (original) {
			assertOwned(original, sourceId, source);
			if (old.messages.length !== 1 || old.messages[0].id !== sourceId) throw new Error("Original message not uniquely found");
		} else if (old.messages.length || !entry.relocationPending || next.messages.length !== 1) throw new Error("Original message missing; cannot establish relocation history");
		let replacement: Message | undefined = next.messages[0];
		if (!replacement) {
			if (entry.relocationPending) throw new Error("Prior create outcome is uncertain and no replacement was found; stop for manual reconciliation");
			registry.entries.community_roles = { ...entry, relocationPending: true };
			await saveRegistry(registryPath, registry);
			const nonce = createHash("sha256").update("relocate:" + sourceId + ":" + hash).digest("hex").slice(0, 25);
			try {
				replacement = await client.post<Message>("/channels/" + target + "/messages", { embeds: [embed], allowed_mentions: { parse: [] }, nonce, enforce_nonce: true });
			} catch (error) {
				if (error instanceof DiscordApiError && error.status >= 400 && error.status < 500) {
					registry.entries.community_roles = entry;
					await saveRegistry(registryPath, registry);
				}
				throw error;
			}
		} else if (!entry.relocationPending) throw new Error("Unregistered destination candidate exists; inspect before relocation");
		if (!replacement?.id || !/^\d{17,20}$/.test(replacement.id)) throw new Error("Invalid relocation response; registry remains pending");
		assertOwned(replacement, replacement.id, target);
		const replacementId = replacement.id;
		const candidate = await getMessage(client, target, replacementId);
		if (!candidate) throw new Error("Replacement not found; original retained");
		assertOwned(candidate, replacementId, target);
		if (!messageMatches(candidate, embed)) throw new Error("Replacement content differs; original retained");
		if (!candidate.pinned) await client.put("/channels/" + target + "/messages/pins/" + replacementId);
		const verified = await getMessage(client, target, replacementId);
		if (!verified || !assessMessage(verified, replacementId, target, inspection.botId, publication, embed).ok) throw new Error("Replacement verification failed; original retained");
		const current = await getMessage(client, source, sourceId);
		if (current) {
			assertOwned(current, sourceId, source);
			await client.delete("/channels/" + source + "/messages/" + sourceId);
		}
		if (await getMessage(client, source, sourceId)) throw new Error("Original still exists; registry remains pending");
		registry.entries.community_roles = { key: publication.key, guildId: config.guildId, channelId: target, messageId: replacementId, botId: inspection.botId, contentHash: hash, marker: markerFor(publication.key), status: "published" };
		await saveRegistry(registryPath, registry);
		console.log("Community Roles relocated and verified");
	});
}

function parseArgs(argv: string[]): { command: string; key?: string; recover?: string; confirm: boolean } {
	const [command = "help", ...args] = argv;
	const options = { command, confirm: false } as { command: string; key?: string; recover?: string; confirm: boolean };
	if (!new Set(["preview", "validate", "check", "plan", "apply", "verify", "relocate-roles"]).has(command)) throw new Error("Commands: preview | validate | check | plan | apply --confirm [--key KEY] [--recover KEY] | verify | relocate-roles --confirm");
	if (command === "relocate-roles" && (args.length !== 1 || args[0] !== "--confirm")) throw new Error("Relocation requires exactly --confirm");
	if (command !== "apply" && command !== "relocate-roles" && args.length) throw new Error(`Command ${command} does not accept options`);
	const seen = new Set<string>();
	for (let i = 0; i < args.length; i++) {
		if (seen.has(args[i])) throw new Error(`Duplicate option: ${args[i]}`);
		seen.add(args[i]);
		if (args[i] === "--key" && args[i + 1] && !args[i + 1].startsWith("--")) options.key = args[++i];
		else if (args[i] === "--recover" && args[i + 1] && !args[i + 1].startsWith("--")) options.recover = args[++i];
		else if (args[i] === "--confirm") options.confirm = true;
		else throw new Error(`Unknown or incomplete option: ${args[i]}`);
	}
	return options;
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
	const options = parseArgs(argv);
	if (options.command === "preview") await preview();
	else if (options.command === "validate") await validate();
	else if (["check", "plan", "verify"].includes(options.command)) {
		const rows = await runReadOnly(options.command as "check" | "plan" | "verify");
		if (options.command === "plan" && rows.some((row) => row.action === "BLOCKED")) throw new Error("Plan contains blocked publications; no writes were made");
		if (options.command === "check" && rows.some((row) => row.action === "BLOCKED")) throw new Error("Check found invalid publication state; review the diagnostics above");
		if (options.command === "verify" && (rows.length !== PUBLICATION_ORDER.length || rows.some((row) => row.action !== "UNCHANGED"))) throw new Error("Verification failed; every expected publication must be present and match");
	}
	else if (options.command === "apply") await apply(options);
	else if (options.command === "relocate-roles") await relocateRoles(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error: unknown) => {
		if (error instanceof DiscordApiError) console.error(`${error.name}: HTTP ${error.status} at ${error.route}`);
		else console.error(error instanceof Error ? error.message : "Discord publisher failed");
		process.exitCode = 1;
	});
}
