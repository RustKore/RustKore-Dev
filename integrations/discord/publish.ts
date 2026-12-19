import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DiscordApiError, DiscordClient, DiscordRequestUncertainError } from "./client.ts";
import { correlationIconUrl, readEmbedCorrelation } from "./correlation.ts";
import channelConfigFile from "./channels.json" with { type: "json" };
import rules from "./content/rules.json" with { type: "json" };
import communityRoles from "./content/community-roles.json" with { type: "json" };
import welcome from "./content/welcome.json" with { type: "json" };
import introductions from "./content/introductions.json" with { type: "json" };
import projectStatus from "./content/project-status.json" with { type: "json" };
import announcements from "./content/announcements.json" with { type: "json" };

type Field = { name: string; value: string };
export type Publication = {
	key: string; channel: string; title: string; content?: string; description?: string; fields?: Field[]; closing?: string; pin: boolean;
};
type ChannelDefinition = { id: string; idEnv?: string; type: number };
type ChannelConfig = { guildId: string; applicationIdEnv: string; channels: Record<string, ChannelDefinition> };
type Embed = { title: string; description?: string; color: number; fields?: Field[]; footer: { text: string; icon_url?: string } };
type Message = { id: string; channel_id: string; author: { id: string; bot?: boolean }; webhook_id?: string; content?: string; embeds?: Array<Record<string, unknown>>; components?: Array<{ components?: Array<{ type?: number; style?: number; url?: string }> }>; pinned: boolean };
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

function friendlyFooter(key: string): string {
	const labels: Record<string,string> = { rules:"Community Rules", community_roles:"Community Roles", welcome:"Welcome", introductions:"Introductions", project_status:"About RustKore", announcements:"Community Updates" };
	return `RustKore · ${labels[key] ?? "Community"}`;
}

export function renderEmbed(publication: Publication, channels: Record<string, ChannelDefinition> = {}, channelId?: string, guildId = "1578496950393639105"): Embed {
	const resolveChannelLinks = (value: string) => value.replace(/\{\{channel:([a-z-]+)\}\}/g, (_match, name: string) => {
		const id = channels[name]?.id;
		return id ? `<#${id}>` : `#${name}`;
	});
	const description = [publication.description, publication.closing].filter(Boolean).map(resolveChannelLinks).join("\n\n");
	const embed: Embed = {
		title: publication.title,
		...(description ? { description } : {}),
		color: BRAND_COLOR,
		...(publication.fields?.length ? { fields: publication.fields.map((field) => ({ ...field, name: resolveChannelLinks(field.name), value: resolveChannelLinks(field.value) })) } : {}),
		footer: { text: friendlyFooter(publication.key) },
	};
	if (channelId) embed.footer.icon_url = correlationIconUrl({ kind: "publication", entityType: "official", entityId: publication.key, revision: publicationContentHash(publication.content ?? "", embed), sourceId: `${guildId}:${channelId}`, event: "published" });
	return embed;
}

function publicationCorrelation(message: Message): { key: string; revision: string; guildId: string; channelId: string } | null {
	const icon = readEmbedCorrelation(message.embeds as Array<{ footer?: { icon_url?: unknown } }> | undefined);
	if (icon.state === "valid") {
		const [guildId,channelId,extra]=icon.value.sourceId.split(":");
		return icon.value.kind === "publication" && icon.value.entityType === "official" && icon.value.event === "published" && extra === undefined && /^\d{17,20}$/.test(guildId??"") && /^\d{17,20}$/.test(channelId??"") ? { key: icon.value.entityId, revision: icon.value.revision, guildId, channelId } : null;
	}
	if (icon.state === "invalid") return null;
	const buttons=(message.components??[]).flatMap((row)=>row.components??[]).filter((component)=>component.type===2&&component.style===5&&typeof component.url==="string");
	if(buttons.length!==1)return null;
	try{
		const url=new URL(buttons[0].url!);
		const match=/^\/channels\/(\d{17,20})\/(\d{17,20})$/.exec(url.pathname);
		const key=url.searchParams.get("rk_publication"),revision=url.searchParams.get("rk_revision");
		if(url.origin!=="https://discord.com"||url.username||url.password||url.hash||!match||url.searchParams.get("rk_ref")!=="official"
			||url.searchParams.getAll("rk_ref").length!==1||url.searchParams.getAll("rk_publication").length!==1||url.searchParams.getAll("rk_revision").length!==1
			||!key||!revision||!/^[a-f0-9]{64}$/.test(revision))return null;
		return {key,revision,guildId:match[1],channelId:match[2]};
	}catch{return null;}
}

export function validateContent(publications: Publication[], config: ChannelConfig): string[] {
	const problems: string[] = [];
	if (!/^\d{17,20}$/.test(config.guildId)) problems.push("Configured guild ID must be a snowflake string");
	const channelIds = Object.values(config.channels).map((channel) => channel.id).filter(Boolean);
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
		if (!/^\d{17,20}$/.test(config.channels[publication.channel]?.id ?? "")) problems.push(`${publication.key}: destination channel ID is not configured`);
		const embed = renderEmbed(publication, config.channels, config.channels[publication.channel]?.id, config.guildId);
		const description = embed.description ?? "";
		if ((publication.content?.length ?? 0) > 2000) problems.push(`${publication.key}: message content exceeds 2000 characters`);
		if (!publication.title.trim() || publication.title.length > 256) problems.push(`${publication.key}: title must contain 1–256 characters`);
		if (description.length > 4096) problems.push(`${publication.key}: description exceeds 4096 characters`);
		if ((publication.fields?.length ?? 0) > 25) problems.push(`${publication.key}: more than 25 fields`);
		for (const field of publication.fields ?? []) {
			if (!field.name.trim() || field.name.length > 256) problems.push(`${publication.key}: field name must contain 1–256 characters`);
			if (!field.value.trim() || field.value.length > 1024) problems.push(`${publication.key}: field value must contain 1–1024 characters`);
		}
		const total = embed.title.length + description.length + (publication.fields ?? []).reduce((sum, f) => sum + f.name.length + f.value.length, 0) + embed.footer.text.length;
		if (total > 6000) problems.push(`${publication.key}: combined embed text exceeds 6000 characters`);
		const messageText = `${publication.content ?? ""}\n${description}\n${(publication.fields ?? []).map((f) => `${f.name}\n${f.value}`).join("\n")}`;
		const roleRefs = [...messageText.matchAll(/<@&(\d+)>/g)].map((match) => match[1]);
		const requiredRoleRefs = ["1578558167413952512", "1578565739718385724", "1578563782462931105"];
		const allowedRoleRefs = publication.key === "community_roles" ? new Set(requiredRoleRefs) : new Set<string>();
		if (publication.key === "community_roles" && stableJson(roleRefs) !== stableJson(requiredRoleRefs)) problems.push("community_roles: the Core Team, Maintainer and Contributor role mentions must each appear exactly once in the approved order");
		if (roleRefs.some((id) => !allowedRoleRefs.has(id)) || /@(everyone|here)|<@!?\d+>/i.test(messageText.replace(/<@&\d+>/g, ""))) problems.push(`${publication.key}: only the approved role references may appear, and notification mentions are not allowed`);
	}
	return problems;
}

export async function loadContent(): Promise<Publication[]> {
	return [rules, communityRoles, welcome, introductions, projectStatus, announcements] as Publication[];
}

export async function loadChannelConfig(): Promise<ChannelConfig> {
	const source = channelConfigFile as ChannelConfig;
	return { ...source, channels: Object.fromEntries(Object.entries(source.channels).map(([name, channel]) => [name, {
		...channel,
		id: (channel.idEnv ? process.env[channel.idEnv] : undefined) ?? channel.id ?? "",
	}])) };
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
		if (!definition.id) continue; // Prepared navigation links may reference a channel not created yet.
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
		const pinRequired = name === "rules" || name === "roles" || name === "general" || name === "introductions" || name === "project-status";
		const needs = writes && writeChannels.has(name) ? [...REQUIRED_BASE, ...REQUIRED_WRITE, ...(pinRequired ? ["PIN_MESSAGES"] : [])] : [...REQUIRED_BASE];
		const missing = needs.filter((permission) => (permissions & PERMISSIONS[permission as keyof typeof PERMISSIONS]) === 0n);
		if (missing.length) throw new Error(`${name} (${definition.id}) lacks effective Discord permissions: ${missing.join(", ")}`);
	}
	return { botId: bot.id };
}

export function publicationContentHash(content: string, embed: Embed): string {
	const projected = projectEmbed(embed) as Record<string, unknown>;
	const footer = projected.footer as Record<string, unknown> | undefined;
	if (footer?.icon_url) {
		const normalizedFooter = { ...footer };
		delete normalizedFooter.icon_url;
		projected.footer = normalizedFooter;
	}
	return createHash("sha256").update(stableJson({ content, embed: projected })).digest("hex");
}

function publicationBodyFingerprint(content: string, embed: Embed): string {
	const projected = projectEmbed(embed) as Record<string, unknown>;
	delete projected.footer;
	return createHash("sha256").update(stableJson({ content, embed: projected })).digest("hex");
}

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

function registeredMessageHashes(message: Message): Set<string> | null {
	if (message.embeds?.length !== 1) return null;
	const projected = projectEmbed(message.embeds[0]) as Embed & { fields?: Array<Field & { inline?: boolean }> };
	const fields = projected.fields?.map(({ inline, ...field }) => ({ ...field, ...(inline ? { inline: true } : {}) }));
	const canonical = { ...projected, ...(fields?.length ? { fields } : {}) };
	return new Set([
		createHash("sha256").update(stableJson(canonical)).digest("hex"),
		publicationContentHash(message.content ?? "", canonical),
	]);
}

function correlationRevisionMatches(correlation: ReturnType<typeof publicationCorrelation>, message: Message): boolean {
	return Boolean(correlation && registeredMessageHashes(message)?.has(correlation.revision));
}

export function messageMatches(message: Message, embed: Embed, content = ""): boolean {
	return Boolean((message.content ?? "") === content && message.embeds?.length === 1 && stableJson(projectEmbed(message.embeds[0])) === stableJson(projectEmbed(embed)));
}

type MessageIssue = "message_id" | "channel_id" | "webhook" | "author" | "marker" | "content" | "pin";
type MessageAssessment = { ok: true } | { ok: false; issue: MessageIssue; detail: string };

function markerFromMessage(message: Message): string | undefined {
	if (message.embeds?.length !== 1) return undefined;
	return (message.embeds[0].footer as { text?: string } | undefined)?.text;
}

function assessMessage(message: Message, expectedId: string, expectedChannelId: string, botId: string, config: ChannelConfig, publication: Publication, embed: Embed, checkPin = true): MessageAssessment {
	if (message.id !== expectedId) return { ok: false, issue: "message_id", detail: "Message ID returned by Discord differs from the registered ID" };
	if (message.channel_id !== expectedChannelId) return { ok: false, issue: "channel_id", detail: "Message is in a different channel than the configured destination" };
	if (message.webhook_id) return { ok: false, issue: "webhook", detail: "Message was authored by a webhook" };
	if (message.author?.id !== botId) return { ok: false, issue: "author", detail: "Message was authored by a different user or bot" };
	const footer=markerFromMessage(message),icon=readEmbedCorrelation(message.embeds as Array<{footer?:{icon_url?:unknown}}>|undefined),legacy=icon.state==="absent"&&footer===markerFor(publication.key);
	const correlation=publicationCorrelation(message);
	const correlated=correlation?.key===publication.key&&correlation.guildId===config.guildId&&correlation.channelId===expectedChannelId&&correlationRevisionMatches(correlation,message);
	if (icon.state === "invalid" || icon.state === "valid" && !correlated) return { ok: false, issue: "marker", detail: "Discord footer correlation is invalid or conflicts with this publication" };
	if (!legacy && footer!==friendlyFooter(publication.key) && !correlated) return { ok: false, issue: "marker", detail: `Institutional marker does not match ${publication.key}` };
	if (footer===friendlyFooter(publication.key) && !correlated) return { ok: false, issue: "marker", detail: `Institutional correlation does not match ${publication.key}` };
	if (checkPin && !publication.pin && message.pinned) return { ok: false, issue: "pin", detail: "Message is pinned but this publication is configured not to pin; unpin manually if desired" };
	if (!messageMatches(message, embed, publication.content ?? "")) return { ok: false, issue: "content", detail: "Message content differs from the configured publication" };
	if (checkPin && publication.pin && !message.pinned) return { ok: false, issue: "pin", detail: "Message is not pinned but this publication requires a pin" };
	return { ok: true };
}

function validRegistryEntry(entry: RegistryEntry, config: ChannelConfig, botId: string, key: string, channelName: string): boolean {
	return entry.key === key && entry.guildId === config.guildId && entry.channelId === config.channels[channelName]?.id && entry.botId === botId && entry.marker === markerFor(key) && (!entry.messageId || /^\d{17,20}$/.test(entry.messageId));
}

async function getMessage(client: DiscordClient, channelId: string, messageId: string): Promise<Message | null> {
	try { return await client.get<Message>(`/channels/${channelId}/messages/${messageId}`); }
	catch (error) { if (error instanceof DiscordApiError && error.status === 404) return null; throw error; }
}

type PublicationHistoryScan =
	| { state: "incomplete"; candidates: Message[]; detail: string }
	| { state: "absent"; candidates: [] }
	| { state: "unique"; candidates: [Message] }
	| { state: "ambiguous"; candidates: Message[] };

function publicationHistoryCandidate(message: Message, botId: string, guildId: string, channelId: string, publication: Publication, expectedEmbed: Embed): boolean {
	if (message.channel_id !== channelId) return false;
	const footer = markerFromMessage(message);
	if (footer === markerFor(publication.key) || footer === friendlyFooter(publication.key)) return true;
	const icon = readEmbedCorrelation(message.embeds as Array<{ footer?: { icon_url?: unknown } }> | undefined);
	if (icon.state === "valid" && icon.value.entityId === publication.key) return true;
	if (icon.state === "absent") {
		const legacy = publicationCorrelation(message);
		if (legacy?.key === publication.key && legacy.guildId === guildId && legacy.channelId === channelId) return true;
	}
	if (icon.state === "invalid" && message.embeds?.some((embed) => {
		const raw = (embed.footer as { icon_url?: unknown } | undefined)?.icon_url;
		if (typeof raw !== "string") return false;
		try {
			const url = new URL(raw);
			if (url.origin !== "https://rustkore.dev" || url.pathname !== "/brand/correlation/v1/rustkorefill-64.png") return false;
			const [version, , , rawEntity] = url.hash.slice(1).split(".");
			return version === "rk1" && decodeURIComponent(rawEntity ?? "") === publication.key;
		} catch { return false; }
	})) return true;
	// A matching bot-authored payload is a recovery candidate even when its footer is damaged.
	// Ignore footer metadata only for candidate discovery; final adoption still checks the full content and correlation.
	return message.author?.id === botId && !message.webhook_id && message.content === (publication.content ?? "")
		&& message.embeds?.length === 1 && publicationBodyFingerprint(message.content ?? "", message.embeds[0] as Embed) === publicationBodyFingerprint(publication.content ?? "", expectedEmbed);
}

function classifyPublicationHistory(candidates: Message[], complete: boolean, detail: string): PublicationHistoryScan {
	if (!complete) return { state: "incomplete", candidates, detail };
	if (candidates.length === 0) return { state: "absent", candidates: [] };
	if (candidates.length === 1) return { state: "unique", candidates: [candidates[0]] };
	return { state: "ambiguous", candidates };
}

async function scanForPublication(client: DiscordClient, guildId: string, channelId: string, botId: string, publication: Publication, expectedEmbed: Embed): Promise<PublicationHistoryScan> {
	const candidates: Message[] = [];
	let before: string | undefined;
	let count = 0;
	while (count < MAX_HISTORY_SCAN) {
		const limit = Math.min(100, MAX_HISTORY_SCAN - count);
		const query = new URLSearchParams({ limit: String(limit), ...(before ? { before } : {}) });
		let page: Message[];
		try {
			page = await client.get<Message[]>(`/channels/${channelId}/messages?${query}`);
		} catch (error) {
			const status = error instanceof DiscordApiError ? ` (HTTP ${error.status})` : "";
			return classifyPublicationHistory(candidates, false, `History request failed${status}; absence cannot be established`);
		}
		if (!Array.isArray(page)) return classifyPublicationHistory(candidates, false, "History response was invalid; absence cannot be established");
		for (const message of page) {
			if (publicationHistoryCandidate(message, botId, guildId, channelId, publication, expectedEmbed)) candidates.push(message);
		}
		count += page.length;
		if (page.length < limit) return classifyPublicationHistory(candidates, true, "");
		before = page.at(-1)?.id;
		if (!before || !/^\d{17,20}$/.test(before)) return classifyPublicationHistory(candidates, false, "History pagination was invalid; absence cannot be established");
	}
	return classifyPublicationHistory(candidates, false, "History scan limit reached; absence cannot be established");
}

export type PlanRow = { key: string; channel: string; action: "CREATE" | "UPDATE" | "UNCHANGED" | "PIN" | "UNPUBLISHED" | "BLOCKED"; detail?: string };

function planFromMessage(message: Message, expectedId: string, channelId: string, botId: string, config: ChannelConfig, publication: Publication): PlanRow {
	const assessment = assessMessage(message, expectedId, channelId, botId, config, publication, renderEmbed(publication, config.channels, channelId, config.guildId));
	if (assessment.ok) return { key: publication.key, channel: publication.channel, action: "UNCHANGED" };
	if (assessment.issue === "content") return { key: publication.key, channel: publication.channel, action: "UPDATE", detail: assessment.detail };
	if (assessment.issue === "pin" && publication.pin) return { key: publication.key, channel: publication.channel, action: "PIN", detail: assessment.detail };
	return { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: assessment.detail };
}

async function inspectPublication(client: DiscordClient, config: ChannelConfig, inspection: Inspection, registry: Registry, publication: Publication, recover: boolean): Promise<{ row: PlanRow; message?: Message; embed: Embed; hash: string }> {
	const channel = config.channels[publication.channel];
	const embed = renderEmbed(publication, config.channels, channel.id, config.guildId);
	const hash = publicationContentHash(publication.content ?? "",embed);
	const entry = registry.entries[publication.key];
	if (entry) {
		if (publication.key === "community_roles" && entry.channelId !== channel.id) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Community roles are still registered in #rules; use the explicit transfer command, not generic recovery" }, embed, hash };
		if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }, embed, hash };
		const existing = entry.messageId ? await getMessage(client, channel.id, entry.messageId) : null;
		if (!existing) {
			const scan = await scanForPublication(client,config.guildId,channel.id,inspection.botId,publication,embed);
			if (scan.state === "incomplete") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: scan.detail }, embed, hash };
			if (scan.state === "ambiguous") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple potential publication messages were found; inspect history manually" }, embed, hash };
			if (scan.state === "unique") {
				const candidate = scan.candidates[0];
				const row = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, config, publication);
				if (row.action === "BLOCKED") return { row: { ...row, detail: `Recovery candidate: ${row.detail}` }, message: candidate, embed, hash };
				if (!recover && entry.status !== "pending") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
				return { row: { ...row, detail: "Unique recovery candidate found" }, message: candidate, embed, hash };
			}
			if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing; explicit --recover is required" }, embed, hash };
			return { row: { key: publication.key, channel: publication.channel, action: "CREATE", detail: "Explicit recovery authorized" }, embed, hash };
		}
		const row = planFromMessage(existing, entry.messageId, channel.id, inspection.botId, config, publication);
		if (row.action === "BLOCKED" && row.detail?.includes("marker")) {
			if (recover) {
				const scan = await scanForPublication(client,config.guildId,channel.id,inspection.botId,publication,embed);
				if (scan.state !== "unique") return { row: { ...row, detail: scan.state === "incomplete" ? scan.detail : scan.state === "ambiguous" ? "Multiple potential publication messages were found; inspect history manually" : "Registered marker mismatch; recovery requires one unique matching message" }, embed, hash };
				const candidate = scan.candidates[0];
				const candidateRow = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, config, publication);
				if (candidateRow.action === "BLOCKED") return { row: { ...candidateRow, detail: `Recovery candidate: ${candidateRow.detail}` }, message: candidate, embed, hash };
				return { row: { ...candidateRow, detail: "Explicit recovery adopted the unique matching candidate" }, message: candidate, embed, hash };
			}
			return { row, message: existing, embed, hash };
		}
		return { row, ...(row.action === "BLOCKED" ? {} : { message: existing }), embed, hash };
	}
	const scan = await scanForPublication(client,config.guildId,channel.id,inspection.botId,publication,embed);
	if (scan.state === "incomplete") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: scan.detail }, embed, hash };
	if (scan.state === "ambiguous") return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Multiple potential publication messages were found; inspect history manually" }, embed, hash };
	if (scan.state === "unique") {
		const candidate = scan.candidates[0];
		const row = planFromMessage(candidate, candidate.id, channel.id, inspection.botId, config, publication);
		if (row.action === "BLOCKED") return { row: { ...row, detail: `Recovery candidate: ${row.detail}` }, message: candidate, embed, hash };
		if (!recover) return { row: { key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "An unregistered potential publication message exists; inspect it and use --recover explicitly" }, message: candidate, embed, hash };
		return { row: { ...row, detail: "Explicit recovery adopted the unique candidate" }, message: candidate, embed, hash };
	}
	return { row: { key: publication.key, channel: publication.channel, action: "CREATE" }, embed, hash };
}

export async function preview(): Promise<void> {
	const publications = await loadContent();
	const config = await loadChannelConfig();
	for (const publication of publications) {
		const channel=config.channels[publication.channel],embed=renderEmbed(publication,config.channels,channel?.id,config.guildId);
		console.log(JSON.stringify({ key: publication.key, destination: publication.channel, content: publication.content, embed, components: [], pin: publication.pin }, null, 2));
	}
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
			if (!entry.messageId) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Publication is pending reconciliation; no Message ID is registered" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			if (!message) rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing" });
			else {
				const row = planFromMessage(message, entry.messageId, entry.channelId, inspection.botId, config, publication);
				rows.push({ ...row, ...(row.action === "UNCHANGED" ? { detail: `message ${entry.messageId}` } : {}) });
			}
		} else if (mode === "check") {
			if (!entry) { rows.push({ key: publication.key, channel: publication.channel, action: "UNPUBLISHED", detail: "No publication is registered yet" }); continue; }
			if (!validRegistryEntry(entry, config, inspection.botId, publication.key, publication.channel)) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registry identity or destination differs from configuration" }); continue; }
			if (!entry.messageId) { rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Publication is pending reconciliation; no Message ID is registered" }); continue; }
			const message = await getMessage(client, entry.channelId, entry.messageId);
			if (!message) rows.push({ key: publication.key, channel: publication.channel, action: "BLOCKED", detail: "Registered message is missing" });
			else rows.push(planFromMessage(message, entry.messageId, entry.channelId, inspection.botId, config, publication));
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
				message = await client.post<Message>(`/channels/${channel.id}/messages`, { content: publication.content ?? "", embeds: [item.embed], components: [], allowed_mentions: { parse: [] }, nonce, enforce_nonce: true });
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
				await client.patch<Message>(`/channels/${channel.id}/messages/${message.id}`, { content: publication.content ?? "", embeds: [item.embed], components: [], allowed_mentions: { parse: [] } });
				registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: message.id, botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "published" };
				await saveRegistry(registryPath, registry);
			}
			if (message && publication.pin && !message.pinned) await client.put(`/channels/${channel.id}/messages/pins/${message.id}`);
			const verified = message ? await getMessage(client, channel.id, message.id) : null;
			if (!verified || !assessMessage(verified, message!.id, channel.id, inspection.botId, config, publication, item.embed).ok) throw new Error(`${publication.key}: post-write verification failed`);
			registry.entries[publication.key] = { key: publication.key, guildId: config.guildId, channelId: channel.id, messageId: verified.id, botId: inspection.botId, contentHash: item.hash, marker: markerFor(publication.key), status: "published" };
			await saveRegistry(registryPath, registry);
		}
		return rows;
	});
}

export async function transferCommunityRoles(options: { confirm: boolean; fetcher?: typeof fetch; registryPath?: string }): Promise<{ oldMessageId: string; newMessageId: string }> {
	if (!options.confirm) throw new Error("Transfer requires the explicit --confirm flag");
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const problems = validateContent(publications, config);
	if (problems.length) throw new Error(problems.join("\n"));
	const publication = publications.find((candidate) => candidate.key === "community_roles")!;
	const oldChannel = config.channels.rules, newChannel = config.channels.roles;
	if (oldChannel.id === newChannel.id) throw new Error("Community roles already use the existing #roles channel; no transfer is required");
	const embed = renderEmbed(publication, config.channels, newChannel.id, config.guildId), hash = publicationContentHash(publication.content ?? "",embed);
	const token = process.env.DISCORD_BOT_TOKEN;
	if (!token) throw new TypeError("DISCORD_BOT_TOKEN is required for this operation");
	const client = new DiscordClient({ token, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
	const registryPath = options.registryPath ?? defaultRegistryPath();
	return withLock(registryPath, async () => {
		const inspection = await inspectEnvironment(client, config, true, new Set(["roles"]));
		const registry = await loadRegistry(registryPath), entry = registry.entries.community_roles;
		if (!entry || entry.status !== "published" || entry.key !== "community_roles" || entry.guildId !== config.guildId
			|| entry.channelId !== oldChannel.id || entry.botId !== inspection.botId || entry.marker !== markerFor("community_roles")
			|| !/^\d{17,20}$/.test(entry.messageId)) throw new Error("Community roles registry does not point to the expected published #rules message; stop and inspect it manually");
		const oldMessage = await getMessage(client, oldChannel.id, entry.messageId);
		const oldFooter=oldMessage?markerFromMessage(oldMessage):undefined,oldCorrelation=oldMessage?publicationCorrelation(oldMessage):null;
		const oldPublicationIdentity=oldFooter===markerFor("community_roles")||oldFooter===friendlyFooter("community_roles")&&oldCorrelation?.key==="community_roles"&&oldCorrelation.guildId===config.guildId&&oldCorrelation.channelId===oldChannel.id&&correlationRevisionMatches(oldCorrelation,oldMessage!);
		if (!oldMessage || oldMessage.id !== entry.messageId || oldMessage.channel_id !== oldChannel.id || oldMessage.author?.id !== inspection.botId
			|| oldMessage.webhook_id || !["",publication.content??""].includes(oldMessage.content??"") || !oldPublicationIdentity || !oldMessage.pinned || !registeredMessageHashes(oldMessage)?.has(entry.contentHash)) {
			throw new Error("The original pinned #rules message failed identity/marker validation; no changes were made");
		}
		const scan = await scanForPublication(client,config.guildId,newChannel.id,inspection.botId,publication,embed);
		if (scan.state === "incomplete" || scan.state === "ambiguous") throw new Error("The #roles history scan was incomplete or found ambiguous publication candidates; no changes were made");
		let newMessage: Message | undefined;
		if (scan.state === "unique") {
			newMessage = scan.candidates[0];
			if (!assessMessage(newMessage, newMessage.id, newChannel.id, inspection.botId, config, publication, embed, false).ok) throw new Error("A #roles message with this correlation exists but does not match the approved content; no changes were made");
		} else {
			const nonce = createHash("sha256").update(`transfer:${publication.key}:${hash}`).digest("hex").slice(0, 25);
			newMessage = await client.post<Message>(`/channels/${newChannel.id}/messages`, { content: publication.content ?? "", embeds: [embed], components: [], allowed_mentions: { parse: [] }, nonce, enforce_nonce: true });
			if (!newMessage?.id || newMessage.channel_id !== newChannel.id || newMessage.author?.id !== inspection.botId || newMessage.webhook_id) throw new Error("New #roles message failed identity validation; registry still points to #rules");
		}
		if (publication.pin && !newMessage!.pinned) await client.put(`/channels/${newChannel.id}/messages/pins/${newMessage!.id}`);
		const verified = await getMessage(client, newChannel.id, newMessage!.id);
		if (!verified || !assessMessage(verified, newMessage!.id, newChannel.id, inspection.botId, config, publication, embed).ok) throw new Error("New #roles message failed post-write verification; registry still points to #rules");
		newMessage = verified;
		registry.entries.community_roles = { key: "community_roles", guildId: config.guildId, channelId: newChannel.id, messageId: newMessage.id, botId: inspection.botId, contentHash: hash, marker: markerFor("community_roles"), status: "published" };
		await saveRegistry(registryPath, registry);
		console.log(`TRANSFERRED community_roles: ${oldChannel.id}/${oldMessage.id} -> ${newChannel.id}/${newMessage.id}; old message retained for reviewed redirect and unpin`);
		return { oldMessageId: oldMessage.id, newMessageId: newMessage.id };
	});
}

function parseArgs(argv: string[]): { command: string; key?: string; recover?: string; confirm: boolean } {
	const [command = "help", ...args] = argv;
	const options = { command, confirm: false } as { command: string; key?: string; recover?: string; confirm: boolean };
	if (!new Set(["preview", "validate", "check", "plan", "apply", "transfer", "verify"]).has(command)) throw new Error("Commands: preview | validate | check | plan | apply --confirm [--key KEY] [--recover KEY] | transfer --confirm | verify");
	if (command !== "apply" && command !== "transfer" && args.length) throw new Error(`Command ${command} does not accept options`);
	const seen = new Set<string>();
	for (let i = 0; i < args.length; i++) {
		if (seen.has(args[i])) throw new Error(`Duplicate option: ${args[i]}`);
		seen.add(args[i]);
		if (command === "transfer" && args[i] !== "--confirm") throw new Error("transfer accepts only --confirm");
		else if (args[i] === "--key" && args[i + 1] && !args[i + 1].startsWith("--")) options.key = args[++i];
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
	else if (options.command === "transfer") await transferCommunityRoles(options);
	else if (options.command === "apply") await apply(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error: unknown) => {
		if (error instanceof DiscordApiError) console.error(`${error.name}: HTTP ${error.status} at ${error.route}`);
		else console.error(error instanceof Error ? error.message : "Discord publisher failed");
		process.exitCode = 1;
	});
}
