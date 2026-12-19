// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscordClient, DiscordApiError, DiscordRequestUncertainError } from "../integrations/discord/client.ts";
import { apply, BRAND_COLOR, defaultRegistryPath, loadChannelConfig, loadContent, markerFor, messageMatches, publicationContentHash, renderEmbed, runReadOnly, transferCommunityRoles, validateContent } from "../integrations/discord/publish.ts";
import messageResponseFixture from "./fixtures/discord-message-response.json" with { type: "json" };

const BOT_ID = "1578496950393639105";
const REQUIRED_PERMISSIONS = ((1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 16n) | (1n << 51n)).toString();
const registryDirs: string[] = [];

afterEach(async () => {
	vi.unstubAllEnvs();
	for (const directory of registryDirs.splice(0)) await rm(directory, { recursive: true, force: true });
});

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function stableJson(value: any): string {
	if(Array.isArray(value))return `[${value.map(stableJson).join(",")}]`;
	if(value&&typeof value==="object")return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,child])=>`${JSON.stringify(key)}:${stableJson(child)}`).join(",")}}`;
	return JSON.stringify(value);
}

function moveCorrelationToChannel(message: any, guildId: string, channelId: string) {
	const button=message.components?.[0]?.components?.[0];
	if(button?.url){const url=new URL(button.url);url.pathname=`/channels/${guildId}/${channelId}`;button.url=url.toString();}
}

function attachLegacyPublicationButton(message: any, guildId: string, channelId: string, key: string, revision: string) {
	const url = new URL(`https://discord.com/channels/${guildId}/${channelId}`);
	url.searchParams.set("rk_ref", "official"); url.searchParams.set("rk_publication", key); url.searchParams.set("rk_revision", revision);
	message.components = [{ type: 1, components: [{ type: 2, style: 5, label: "Open in Discord", url: url.toString() }] }];
}

async function setup() {
	const registryDir = await mkdtemp(join(tmpdir(), "rustkore-discord-test-"));
	registryDirs.push(registryDir);
	const registryPath = join(registryDir, "publications.json");
	vi.stubEnv("DISCORD_BOT_TOKEN", "test-secret-never-log");
	vi.stubEnv("DISCORD_APPLICATION_ID", BOT_ID);
	vi.stubEnv("DISCORD_ROLES_CHANNEL_ID", "1571111111111111111");
	const config = await loadChannelConfig();
	config.channels.roles.id = process.env.DISCORD_ROLES_CHANNEL_ID!; // Isolate the legacy transfer fixture from the production alias.
	const channels = new Map(Object.entries(config.channels).map(([name, entry]) => [entry.id, { id: entry.id, guild_id: config.guildId, type: entry.type, permission_overwrites: [], name }]));
	const messages = new Map<string, Record<string, unknown>>();
	const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
	let nextId = 1n;
	const fetcher: typeof fetch = async (input, init = {}) => {
		const url = new URL(String(input));
		const path = url.pathname.replace("/api/v10", "");
		const method = init.method ?? "GET";
		const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
		calls.push({ method, path, ...(body ? { body } : {}) });
		if (url.hostname !== "discord.com") throw new Error("Unexpected host");
		if (method === "GET" && path === "/users/@me") return response({ id: BOT_ID, bot: true });
		if (method === "GET" && path === `/guilds/${config.guildId}`) return response({ id: config.guildId, owner_id: "111111111111111111" });
		if (method === "GET" && channels.has(path.split("/").at(-1)!)) return response(channels.get(path.split("/").at(-1)!)!);
		if (method === "GET" && path.includes("/permissions/member/")) return response({ permissions: REQUIRED_PERMISSIONS });
		const historyMatch = path.match(/^\/channels\/(\d+)\/messages$/);
		if (method === "GET" && historyMatch) {
			const before = url.searchParams.get("before");
			const limit = Number(url.searchParams.get("limit") ?? "50");
			const rows = [...messages.values()].filter((message) => message.channel_id === historyMatch[1] && (!before || BigInt(String(message.id)) < BigInt(before)))
				.sort((left, right) => BigInt(String(left.id)) > BigInt(String(right.id)) ? -1 : 1).slice(0, limit);
			return response(rows);
		}
		const singleMatch = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/);
		if (method === "GET" && singleMatch) {
			const message = messages.get(singleMatch[2]);
			return message ? response(message) : response({ message: "Unknown Message" }, 404);
		}
		if (method === "POST" && historyMatch) {
			const id = String(nextId++ + 1_000_000_000_000_000_000n);
			const message = { id, channel_id: historyMatch[1], author: { id: BOT_ID, bot: true }, content: String(body!.content ?? ""), embeds: body!.embeds, components: body!.components, pinned: false, webhook_id: undefined };
			messages.set(id, message);
			return response(message, 200);
		}
		if (method === "PATCH" && singleMatch) {
			const message = messages.get(singleMatch[2]);
			if (!message) return response({}, 404);
			message.content = String(body!.content ?? "");
			message.embeds = body!.embeds as Record<string, unknown>[];
			message.components = body!.components as Record<string, unknown>[];
			return response(message);
		}
		const pinMatch = path.match(/^\/channels\/(\d+)\/messages\/pins\/(\d+)$/);
		if (method === "PUT" && pinMatch) {
			const message = messages.get(pinMatch[2]);
			if (!message) return response({}, 404);
			message.pinned = true;
			return response(undefined, 204);
		}
		return response({ message: `Unexpected request ${method} ${path}` }, 500);
	};
	return { config, messages, calls, fetcher, registryPath };
}

describe("institutional content", () => {
	it("loads six English publications in order, uses string snowflakes, and respects embed limits", async () => {
		vi.stubEnv("DISCORD_ROLES_CHANNEL_ID", "1571111111111111111");
		const [content, config] = await Promise.all([loadContent(), loadChannelConfig()]);
		expect(content.map((entry) => entry.key)).toEqual(["rules", "community_roles", "welcome", "introductions", "project_status", "announcements"]);
		expect(Object.values(config.channels).every((channel) => typeof channel.id === "string")).toBe(true);
		expect(config.guildId).toBe("1578496950393639105");
		expect(validateContent(content, config)).toEqual([]);
		expect(renderEmbed(content[0]).color).toBe(BRAND_COLOR);
		expect(renderEmbed(content[0]).footer.text).toBe("RustKore · Community Rules");
		expect(renderEmbed(content[2], config.channels).fields).toEqual([
			{ name: "Rules", value: "<#1578557443049521184>" },
			{ name: "Project status", value: "<#1578604376610709534>" },
			{ name: "Announcements", value: "<#1578594107280859166>" },
		]);
		expect(renderEmbed(content[0]).title).toMatch(/^🤝 /);
		expect(renderEmbed(content[0]).description).toContain("**🤝 Be respectful**");
		expect(renderEmbed(content[0]).color).toBe(0xc67446);
		expect(content.every((publication) => !renderEmbed(publication, config.channels).footer.text.includes("rk:") && renderEmbed(publication, config.channels).footer.text.startsWith("RustKore · "))).toBe(true);
		expect(content[1].content).toBeUndefined();
		expect(renderEmbed(content[1], config.channels).fields).toBeUndefined();
		expect(renderEmbed(content[1], config.channels).description).toContain("**<@&1578558167413952512>**\nStewards project direction, infrastructure, security and official releases.");
		expect(renderEmbed(content[1], config.channels).description).toContain("**<@&1578565739718385724>**\nReviews technical work, integrates contributions and helps care for project quality.");
		expect(renderEmbed(content[1], config.channels).description).toContain("**<@&1578563782462931105>**\nRecognized for meaningful contributions. This role carries no authority or ongoing obligation.");
		expect([...JSON.stringify(content[1]).matchAll(/<@&(\d+)>/g)].map((match) => match[1])).toEqual(["1578558167413952512", "1578565739718385724", "1578563782462931105"]);
		expect(renderEmbed(content[1]).description).toContain("everyone may join discussions");
		expect(JSON.stringify(renderEmbed(content[2], config.channels))).not.toContain("https://github.com/RustKore/RustKore");
		expect(validateContent(content, config)).toEqual([]);
	});

	it("rejects an unknown destination before making API writes", async () => {
		vi.stubEnv("DISCORD_ROLES_CHANNEL_ID", "1571111111111111111");
		const [content, config] = await Promise.all([loadContent(), loadChannelConfig()]);
		expect(validateContent([{ ...content[0], channel: "forum-do-not-write" }], config)).toContain("Expected six publications; found 1");
		expect(validateContent(content.map((entry, i) => i ? entry : { ...entry, channel: "forum-do-not-write" }), config).join(" ")).toContain("destination is not allowlisted");
	});
});

describe("REST client safety", () => {
	it("does not expose tokens in error output and does not retry a potentially accepted POST", async () => {
		let attempts = 0;
		const fetcher: typeof fetch = async () => { attempts++; throw new Error("socket closed"); };
		const client = new DiscordClient({ token: "private-token", fetcher, maxRetries: 2, sleep: async () => undefined });
		await expect(client.post("/channels/1/messages", { content: "x" })).rejects.toMatchObject({ failure: "network" });
		expect(attempts).toBe(1);
		const invalid = new DiscordClient({ token: "private-token", fetcher: async () => response({}, 401) });
		const result = await invalid.get("/users/@me").catch((error: Error) => error.message);
		expect(result).not.toContain("private-token");
	});

	it("retries explicit 429 responses for POST, PATCH, and PUT only within the bounded policy", async () => {
		for (const method of ["POST", "PATCH", "PUT"] as const) {
			let attempts = 0;
			const waits: number[] = [];
			const client = new DiscordClient({
				token: "private-token",
				maxRetries: 2,
				sleep: async (ms) => { waits.push(ms); },
				fetcher: async () => ++attempts === 1 ? response({ retry_after: 0 }, 429, { "retry-after": "0" }) : response({ id: "ok" }, method === "PUT" ? 204 : 200),
			});
			if (method === "POST") await client.post("/channels/1/messages", { nonce: "stable", enforce_nonce: true });
			else if (method === "PATCH") await client.patch("/channels/1/messages/2", { content: "updated" });
			else await client.put("/channels/1/messages/pins/2");
			expect(attempts).toBe(2);
			expect(waits).toEqual([0]);
		}
	});

	it("classifies exhausted or unbounded write rate limits as definitive 429 rejections", async () => {
		let attempts = 0;
		const exhausted = new DiscordClient({ token: "x", maxRetries: 2, sleep: async () => undefined, fetcher: async () => { attempts++; return response({ retry_after: 0 }, 429, { "retry-after": "0" }); } });
		await expect(exhausted.post("/channels/1/messages", {})).rejects.toMatchObject({ status: 429 });
		expect(attempts).toBe(3);
		for (const headers of [{ "retry-after": "invalid" }, { "retry-after": "120.001" }]) {
			let boundedAttempts = 0;
			const bounded = new DiscordClient({ token: "x", maxRetries: 3, sleep: async () => undefined, fetcher: async () => { boundedAttempts++; return response({}, 429, headers); } });
			await expect(bounded.post("/channels/1/messages", {})).rejects.toMatchObject({ status: 429 });
			expect(boundedAttempts).toBe(1);
		}
	});

	it("does not retry writes with uncertain server or response failures", async () => {
		for (const failure of [response({}, 500), new Response("not-json")]) {
			for (const method of ["POST", "PATCH", "PUT"] as const) {
				let attempts = 0;
				const client = new DiscordClient({ token: "x", maxRetries: 3, sleep: async () => undefined, fetcher: async () => { attempts++; return failure.clone(); } });
				const request = method === "POST" ? client.post("/channels/1/messages", {}) : method === "PATCH" ? client.patch("/channels/1/messages/2", {}) : client.put("/channels/1/messages/pins/2");
				const error = await request.catch((value: unknown) => value);
				expect(error).toBeInstanceOf(DiscordRequestUncertainError);
				expect(error).toMatchObject(failure.status === 500 ? { status: 500, failure: "http_server" } : { failure: "invalid_json" });
				expect(attempts).toBe(1);
			}
		}
	});

	it("captures sanitized transport diagnostics for uncertain write failures", async () => {
		const failure = Object.assign(new TypeError("fetch failed https://discord.com/api/v10/private?token=secret"), {
			cause: Object.assign(new Error("socket closed"), { code: "ECONNRESET", cause: new Error("inner failure") }),
		});
		const client = new DiscordClient({ token: "private-token", executionContext: "worker-scheduled", fetcher: async () => { throw failure; } });
		const error = await client.patch("/channels/123/messages/456", {}).catch((value: unknown) => value) as DiscordRequestUncertainError;
		expect(error).toBeInstanceOf(DiscordRequestUncertainError);
		expect(error.diagnostic).toMatchObject({ method: "PATCH", responseReceived: false, signalAborted: false, executionContext: "worker-scheduled" });
		expect(error.diagnostic?.exceptions).toMatchObject([
			{ name: "TypeError", message: "fetch failed [url]" },
			{ name: "Error", message: "socket closed", code: "ECONNRESET" },
			{ name: "Error", message: "inner failure" },
		]);
		expect(JSON.stringify(error.diagnostic)).not.toContain("secret");
		expect(JSON.stringify(error.diagnostic)).not.toContain("private-token");
	});

	it("honors Retry-After for bounded GET retries", async () => {
		let attempts = 0;
		const waits: number[] = [];
		const client = new DiscordClient({ token: "private-token", maxRetries: 2, sleep: async (ms) => { waits.push(ms); }, fetcher: async () => ++attempts === 1 ? response({ retry_after: 0.25 }, 429, { "retry-after": "0.25" }) : response({ id: "ok" }) });
		expect(await client.get("/users/@me")).toEqual({ id: "ok" });
		expect(waits).toEqual([250]);
		expect(attempts).toBe(2);
		const forbidden = new DiscordClient({ token: "private-token", fetcher: async () => response({}, 403) });
		await expect(forbidden.get("/guilds/1")).rejects.toMatchObject({ status: 403 });
		let serverAttempts = 0;
		const serverRetry = new DiscordClient({ token: "private-token", maxRetries: 1, sleep: async () => undefined, fetcher: async () => ++serverAttempts === 1 ? response({}, 503) : response({ ok: true }) });
		expect(await serverRetry.get("/users/@me")).toEqual({ ok: true });
		expect(serverAttempts).toBe(2);
		const invalidJson = new DiscordClient({ token: "private-token", fetcher: async () => new Response("not-json") });
		await expect(invalidJson.get("/users/@me")).rejects.toThrow("invalid JSON");
	});

	it("preserves Discord resource error codes so message and channel 404s differ", async () => {
		for (const code of [10003, 10008]) {
			const client = new DiscordClient({ token: "x", fetcher: async () => Response.json({ message: "not found", code }, { status: 404 }) });
			const error = await client.delete("/channels/123/messages/456").catch((value: unknown) => value);
			expect(error).toBeInstanceOf(DiscordApiError);
			expect(error).toMatchObject({ status: 404, discordCode: code });
		}
	});

	it("validates Retry-After header/body fallbacks, bounds waits, and stops after finite retries", async () => {
		const waitFor = async (header: string | undefined, body: unknown) => {
			const waits: number[] = [];
			const client = new DiscordClient({ token: "private-token", maxRetries: 1, sleep: async (ms) => { waits.push(ms); }, fetcher: async () => response(body, 429, header === undefined ? {} : { "retry-after": header }) });
			return { client, waits };
		};
		const headerWins = await waitFor("0.5", { retry_after: 8 });
		const succeeds: typeof fetch = (() => { let calls = 0; return async () => ++calls === 1 ? response({ retry_after: 8 }, 429, { "retry-after": "0.5" }) : response({ ok: true }); })();
		const preferred = new DiscordClient({ token: "x", maxRetries: 1, sleep: async (ms) => { headerWins.waits.push(ms); }, fetcher: succeeds });
		expect(await preferred.get("/users/@me")).toEqual({ ok: true });
		expect(headerWins.waits).toEqual([500]);
		let fallbackAttempts = 0;
		const fallbackWaits: number[] = [];
		const invalidHeaderFallback = new DiscordClient({ token: "x", maxRetries: 1, sleep: async (ms) => { fallbackWaits.push(ms); }, fetcher: async () => ++fallbackAttempts === 1 ? response({ retry_after: 0.75 }, 429, { "retry-after": "invalid" }) : response({ ok: true }) });
		expect(await invalidHeaderFallback.get("/users/@me")).toEqual({ ok: true });
		expect(fallbackWaits).toEqual([750]);
		const bodyFallback = await waitFor(undefined, { retry_after: 0.25 });
		await expect(bodyFallback.client.get("/users/@me")).rejects.toMatchObject({ status: 429 });
		expect(bodyFallback.waits).toEqual([250]);
		for (const [header, body] of [["invalid", {}], [undefined, {}], ["121", {}], ["NaN", { retry_after: -1 }]] as const) {
			const invalid = await waitFor(header, body);
			await expect(invalid.client.get("/users/@me")).rejects.toMatchObject({ status: 429 });
			expect(invalid.waits).toEqual([]);
		}
		const maxWait = await waitFor("120", {});
		let maxAttempts = 0;
		const bounded = new DiscordClient({ token: "x", maxRetries: 1, sleep: async (ms) => { maxWait.waits.push(ms); }, fetcher: async () => { maxAttempts++; return response({}, 429, { "retry-after": "120" }); } });
		await expect(bounded.get("/users/@me")).rejects.toMatchObject({ status: 429 });
		expect(maxWait.waits).toEqual([120_000]);
		expect(maxAttempts).toBe(2);
	});
});

describe("Discord response normalization", () => {
	it("normalizes response-only metadata without masking institutional content changes", async () => {
		const message = messageResponseFixture;
		const expected = { title: "Institutional fixture", description: "A representative API response.", color: BRAND_COLOR, fields: [{ name: "Status", value: "Ready" }], footer: { text: "rk:official:fixture" } };
		expect(messageMatches(message, expected)).toBe(true);
		const responseWithMetadata = { ...message, embeds: [{ ...message.embeds[0], content_scan_version: 0 }] };
		// This is the API difference that failed the pre-fix recursive comparison.
		const sameContentWithDiscordInlineDefault = { ...expected, fields: [{ name: "Status", value: "Ready", inline: false }] };
		expect(responseWithMetadata.embeds[0]).not.toEqual(sameContentWithDiscordInlineDefault);
		expect(messageMatches(responseWithMetadata, expected)).toBe(true);
		expect(messageMatches({ ...message, embeds: [{ ...message.embeds[0], description: "Changed real content" }] }, expected)).toBe(false);
	});
});

describe("publisher operations", () => {
	it("blocks a corrupt-correlation publication found with no local registry entry", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const message = env.messages.get(registry.entries.rules.messageId)!;
		await rm(env.registryPath, { force: true });
		(message.embeds![0].footer as any).text = "Corrupted footer identity";
		(message.embeds![0].footer as any).icon_url = "https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png#rk1.broken";
		const plan = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(plan.find((row) => row.key === "rules")).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("correlation") });
	});

	it("finds a stale legacy publication by its valid Link Button when footer and content changed", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), message = env.messages.get(registry.entries.rules.messageId)!;
		const oldContent = "Previously published companion text";
		const oldEmbed = structuredClone(message.embeds![0]) as any;
		oldEmbed.description = "A stale version of the published rules.";
		oldEmbed.footer = { text: "An older institutional footer" };
		message.content = oldContent;
		message.embeds = [oldEmbed];
		attachLegacyPublicationButton(message, env.config.guildId, env.config.channels.rules.id, "rules", publicationContentHash(oldContent, oldEmbed));
		await rm(env.registryPath, { force: true });
		const postsBeforePlan = env.calls.filter((call) => call.method === "POST").length;

		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("potential publication") });
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(postsBeforePlan);
	});

	it("blocks a missing registry target when history contains multiple possible recoveries", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), originalId = registry.entries.rules.messageId;
		const original = env.messages.get(originalId)!;
		env.messages.delete(originalId);
		const duplicate = (id: string) => ({ ...structuredClone(original), id });
		env.messages.set("1571111111111111111", duplicate("1571111111111111111"));
		env.messages.set("1571111111111111112", duplicate("1571111111111111112"));
		registry.entries.rules.messageId = "1571111111111111113";
		await writeFile(env.registryPath, JSON.stringify(registry), { mode: 0o600 });
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("Multiple potential") });
	});

	it("does not let a conflicting new correlation override a matching legacy marker", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), message = env.messages.get(registry.entries.rules.messageId)!;
		await rm(env.registryPath, { force: true });
		(message.embeds![0].footer as any).text = markerFor("rules");
		const url = new URL((message.embeds![0].footer as any).icon_url);
		url.hash = "rk1.publication.official.welcome." + "a".repeat(64) + ".1578496950393639105%3A1578496950393639105.published";
		(message.embeds![0].footer as any).icon_url = url.toString();
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("correlation") });
	});

	it("blocks duplicate publication candidates instead of creating another message", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), original = env.messages.get(registry.entries.rules.messageId)!;
		await rm(env.registryPath, { force: true });
		const duplicate = { ...structuredClone(original), id: "1571111111111111114" };
		env.messages.set(duplicate.id, duplicate);
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("Multiple potential") });
	});

	it("blocks a valid-looking correlation whose revision does not match the fetched message", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), message = env.messages.get(registry.entries.rules.messageId)!;
		await rm(env.registryPath, { force: true });
		const url = new URL((message.embeds![0].footer as any).icon_url);
		const fields = url.hash.slice(1).split("."); fields[4] = "a".repeat(64); url.hash = fields.join(".");
		(message.embeds![0].footer as any).icon_url = url.toString();
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("correlation") });
	});

	it("ignores unrelated third-party embeds with arbitrary footer icons", async () => {
		const env = await setup();
		env.messages.set("1571111111111111115", { id: "1571111111111111115", channel_id: env.config.channels.rules.id, author: { id: "1571111111111111116" }, content: "Unrelated", embeds: [{ title: "Unrelated", footer: { text: "A third-party footer", icon_url: "https://example.org/icon.png#unrelated" } }], components: [], pinned: false });
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "CREATE" });
	});

	it("recovers a unique legacy marker in place after local registry loss", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), id = registry.entries.rules.messageId, message = env.messages.get(id)!;
		const legacyEmbed = { title: "🤝 Community rules", description: "Previously published rules.", color: BRAND_COLOR, footer: { text: markerFor("rules") } };
		message.embeds = [legacyEmbed]; message.components = [];
		await rm(env.registryPath, { force: true });
		const readOnly = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((row) => row.key === "rules");
		expect(readOnly).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("unregistered") });
		const recovered = await apply({ confirm: true, recover: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(recovered.find((row) => row.key === "rules")?.action).toBe("UPDATE");
		expect(env.messages.size).toBe(1);
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.messageId).toBe(id);
		expect(env.messages.get(id)?.embeds?.[0]?.footer).toMatchObject({ text: "RustKore · Community Rules" });
	});

	it("blocks when the bounded history scan reaches its limit without proving absence", async () => {
		const env = await setup();
		for (let index = 0; index < 5_000; index++) {
			const id = String(1_571_000_000_000_000_000n + BigInt(index));
			env.messages.set(id, { id, channel_id: env.config.channels.rules.id, author: { id: "1571111111111111116" }, content: "Unrelated history item", embeds: [], components: [], pinned: false });
		}
		const row = (await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("History scan limit reached") });
	});

	it("blocks a history service failure instead of treating it as proof of absence", async () => {
		const env = await setup();
		const failingHistory: typeof fetch = async (input, init) => new URL(String(input)).pathname.endsWith("/messages") && !new URL(String(input)).pathname.match(/\/messages\/\d+$/)
			? response({ message: "history unavailable" }, 503)
			: env.fetcher(input, init);
		const row = (await runReadOnly("plan", { fetcher: failingHistory, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("HTTP 503") });
	});

	it("binds institutional correlation to both message content and embed revision while accepting the legacy embed-only hash", async () => {
		const env=await setup(),publications=await loadContent(),publication=publications.find((item)=>item.key==="community_roles")!,embed=renderEmbed(publication,env.config.channels,env.config.channels.roles.id);
		expect(publicationContentHash(publication.content??"",embed)).not.toBe(publicationContentHash(`${publication.content??""} `,embed));
		await apply({confirm:true,fetcher:env.fetcher,registryPath:env.registryPath});
		const registry=JSON.parse(await readFile(env.registryPath,"utf8")),message=env.messages.get(registry.entries.community_roles.messageId)!;
		const expected=publicationContentHash(publication.content??"",embed),currentUrl=new URL((message.embeds![0].footer as any).icon_url);
		expect(currentUrl.hash).toContain(expected);
		currentUrl.hash=`rk1.publication.official.community_roles.0.${env.config.channels.roles.id}.published`;(message.embeds![0].footer as any).icon_url=currentUrl.toString();
		expect((await runReadOnly("plan",{fetcher:env.fetcher,registryPath:env.registryPath})).find((row)=>row.key==="community_roles")).toMatchObject({action:"BLOCKED",detail:expect.stringContaining("correlation")});
		const wrongEventUrl=new URL((message.embeds![0].footer as any).icon_url),wrongEventParts=wrongEventUrl.hash.slice(1).split(".");wrongEventParts[4]=expected;wrongEventParts[6]="edited";wrongEventUrl.hash=wrongEventParts.join(".");(message.embeds![0].footer as any).icon_url=wrongEventUrl.toString();
		expect((await runReadOnly("plan",{fetcher:env.fetcher,registryPath:env.registryPath})).find((row)=>row.key==="community_roles")).toMatchObject({action:"BLOCKED",detail:expect.stringContaining("correlation")});
		(message.embeds![0].footer as any).icon_url=undefined;
		const legacyHash=createHash("sha256").update(stableJson(renderEmbed(publication,env.config.channels))).digest("hex");
		attachLegacyPublicationButton(message,env.config.guildId,env.config.channels.roles.id,"community_roles",legacyHash);
		expect((await runReadOnly("plan",{fetcher:env.fetcher,registryPath:env.registryPath})).find((row)=>row.key==="community_roles")?.action).toBe("UPDATE");
	});

	it("creates, pins, verifies, registers, then leaves the second execution unchanged", async () => {
		const env = await setup();
		const first = await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		expect(first).toHaveLength(6);
		expect(first.every((row) => row.action === "CREATE")).toBe(true);
		expect(env.messages.size).toBe(6);
		expect([...env.messages.values()].filter((message) => message.pinned).length).toBe(5);
		for (const call of env.calls.filter((entry) => entry.method === "POST")) expect(call.body?.allowed_mentions).toEqual({ parse: [] });
		const rolePost = env.calls.find((entry) => entry.method === "POST" && entry.path.endsWith(`/channels/${env.config.channels.roles.id}/messages`));
		expect(rolePost?.body?.content).toBe("");
		expect(rolePost?.body?.embeds).toHaveLength(1);
		const rolesEmbed = (rolePost?.body?.embeds as any[])[0];
		expect(rolesEmbed.color).toBe(BRAND_COLOR);
		expect(rolesEmbed.fields ?? []).toEqual([]);
		expect(rolesEmbed.description.match(/\*\*<@&(\d+)>\*\*/g)).toEqual(["**<@&1578558167413952512>**", "**<@&1578565739718385724>**", "**<@&1578563782462931105>**"]);
		expect(rolesEmbed.description).not.toContain("**Core Team**");
		expect(rolePost?.body?.components).toEqual([]);
		expect(rolePost?.body?.allowed_mentions).toEqual({ parse: [] });
		const rulesPost = env.calls.find((entry) => entry.method === "POST" && entry.path.endsWith(`/channels/${env.config.channels.rules.id}/messages`));
		expect(rulesPost?.body?.components).toEqual([]);
		const icon = new URL(((rulesPost?.body?.embeds as any[])[0].footer.icon_url));
		expect(icon.origin + icon.pathname).toBe("https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png");
		expect(icon.hash).toContain("rk1.publication.official.rules.");
		expect([...env.messages.values()].every((message) => message.embeds?.[0]?.footer && !String((message.embeds[0].footer as { text: string }).text).includes("rk:"))).toBe(true);
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(Object.keys(registry.entries)).toHaveLength(6);
		expect(Object.values(registry.entries).every((entry: { status: string; messageId: string; botId: string }) => entry.status === "published" && typeof entry.messageId === "string" && entry.botId === BOT_ID)).toBe(true);
		const posts = env.calls.filter((entry) => entry.method === "POST").length;
		const second = await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		expect(second.every((row) => row.action === "UNCHANGED")).toBe(true);
		expect(env.calls.filter((entry) => entry.method === "POST")).toHaveLength(posts);
		expect(env.calls.some((entry) => entry.method === "PATCH")).toBe(false);
	});

	it("transfers community_roles only after validating the old post, verifies the new post, updates the registry, and retains the old post", async () => {
		const env = await setup();
		await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const rolesMessage = env.messages.get(registry.entries.community_roles.messageId)!;
		const rolesPublication=(await loadContent()).find((item)=>item.key==="community_roles")!;
		const legacyHash=createHash("sha256").update(stableJson(renderEmbed(rolesPublication,env.config.channels))).digest("hex");
		registry.entries.community_roles.contentHash=legacyHash; // Legacy registry hash covered only the embed.
		rolesMessage.channel_id = env.config.channels.rules.id;
		moveCorrelationToChannel(rolesMessage,env.config.guildId,env.config.channels.rules.id);
		rolesMessage.content = ""; // The registered pre-transfer message is embed-only.
		(rolesMessage.embeds![0].footer as any).icon_url=undefined;
		attachLegacyPublicationButton(rolesMessage,env.config.guildId,env.config.channels.rules.id,"community_roles",legacyHash);
		registry.entries.community_roles.channelId = env.config.channels.rules.id;
		await writeFile(env.registryPath, `${JSON.stringify(registry)}\n`);
		const blocked = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(blocked.find((row) => row.key === "community_roles")).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("explicit transfer") });
		await expect(apply({ confirm: true, key: "community_roles", recover: "community_roles", fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("preflight failed");
		await expect(transferCommunityRoles({ confirm: false, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("explicit --confirm");
		const result = await transferCommunityRoles({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const updated = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(updated.entries.community_roles.channelId).toBe(env.config.channels.roles.id);
		expect(updated.entries.community_roles.messageId).toBe(result.newMessageId);
		expect(env.messages.get(result.oldMessageId)).toBe(rolesMessage);
		expect(rolesMessage.channel_id).toBe(env.config.channels.rules.id);
		expect(env.messages.get(result.newMessageId)?.channel_id).toBe(env.config.channels.roles.id);
		expect(env.calls.some((call) => call.method === "DELETE")).toBe(false);
	});

	it("resumes transfer after Discord accepted the new post but the response was lost before pinning", async () => {
		const env = await setup();
		await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const oldMessage = env.messages.get(registry.entries.community_roles.messageId)!;
		const rolesPublication=(await loadContent()).find((item)=>item.key==="community_roles")!;
		const legacyHash=createHash("sha256").update(stableJson(renderEmbed(rolesPublication,env.config.channels))).digest("hex");
		registry.entries.community_roles.contentHash=legacyHash;
		oldMessage.channel_id = env.config.channels.rules.id;
		moveCorrelationToChannel(oldMessage,env.config.guildId,env.config.channels.rules.id);
		oldMessage.content = "";
		(oldMessage.embeds![0].footer as any).icon_url=undefined;
		attachLegacyPublicationButton(oldMessage,env.config.guildId,env.config.channels.rules.id,"community_roles",legacyHash);
		registry.entries.community_roles.channelId = env.config.channels.rules.id;
		await writeFile(env.registryPath, `${JSON.stringify(registry)}\n`);
		let lostPostResponse = false;
		const acceptThenLoseResponse: typeof fetch = async (input, init = {}) => {
			const result = await env.fetcher(input, init);
			const url = new URL(String(input));
			if (!lostPostResponse && init.method === "POST" && url.pathname.endsWith(`/channels/${env.config.channels.roles.id}/messages`)) {
				lostPostResponse = true;
				throw new TypeError("connection closed after accepted POST");
			}
			return result;
		};
		await expect(transferCommunityRoles({ confirm: true, fetcher: acceptThenLoseResponse, registryPath: env.registryPath })).rejects.toBeInstanceOf(DiscordRequestUncertainError);
		const candidate = [...env.messages.values()].find((message) => message.channel_id === env.config.channels.roles.id && !message.pinned && message.embeds?.some((embed) => (embed.footer as { text?: string })?.text === "RustKore · Community Roles"))!;
		expect(candidate).toBeDefined();
		const postCount = env.calls.filter((call) => call.method === "POST" && call.path.endsWith(`/channels/${env.config.channels.roles.id}/messages`)).length;
		const resumed = await transferCommunityRoles({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const updated = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(resumed.newMessageId).toBe(candidate.id);
		expect(env.messages.get(candidate.id)?.pinned).toBe(true);
		expect(updated.entries.community_roles.messageId).toBe(candidate.id);
		expect(env.calls.filter((call) => call.method === "POST" && call.path.endsWith(`/channels/${env.config.channels.roles.id}/messages`))).toHaveLength(postCount);
	});

	it("blocks community_roles transfer when the registered original message is missing", async () => {
		const env = await setup();
		await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const entry = registry.entries.community_roles;
		const original = env.messages.get(entry.messageId)!;
		original.channel_id = env.config.channels.rules.id;
		moveCorrelationToChannel(original,env.config.guildId,env.config.channels.rules.id);
		entry.channelId = env.config.channels.rules.id;
		await writeFile(env.registryPath, `${JSON.stringify(registry)}\n`);
		env.messages.delete(entry.messageId);
		await expect(transferCommunityRoles({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("original pinned #rules message");
	});

	it("blocks community_roles transfer when the registered original content has changed", async () => {
		const env = await setup();
		await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const entry = registry.entries.community_roles, original = env.messages.get(entry.messageId)!;
		original.channel_id = env.config.channels.rules.id;
		moveCorrelationToChannel(original,env.config.guildId,env.config.channels.rules.id);
		entry.channelId = env.config.channels.rules.id;
		(original.embeds as Array<{ title: string }>)[0].title = "Manually altered";
		await writeFile(env.registryPath, `${JSON.stringify(registry)}\n`);
		const postCount = env.calls.filter((call) => call.method === "POST").length;
		await expect(transferCommunityRoles({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("original pinned #rules message");
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(postCount);
	});

	it("retries a rate-limited create without duplicating it or losing its nonce", async () => {
		const env = await setup();
		let attempts = 0;
		const requestBodies: string[] = [];
		const rateLimitedOnce: typeof fetch = async (input, init) => {
			if (init?.method === "POST") {
				attempts++;
				requestBodies.push(String(init.body));
				if (attempts === 1) return response({ retry_after: 0 }, 429, { "retry-after": "0" });
			}
			return env.fetcher(input, init);
		};
		const rows = await apply({ confirm: true, key: "rules", fetcher: rateLimitedOnce, registryPath: env.registryPath });
		expect(rows[0].action).toBe("CREATE");
		expect(attempts).toBe(2);
		expect(requestBodies).toHaveLength(2);
		expect(requestBodies[0]).toBe(requestBodies[1]);
		expect(env.messages.size).toBe(1);
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(registry.entries.rules.status).toBe("published");
		expect(registry.entries.rules.messageId).toBe([...env.messages.keys()][0]);
		const createBody = env.calls.find((call) => call.method === "POST")?.body;
		expect(createBody?.nonce).toEqual(expect.any(String));
		expect(createBody?.enforce_nonce).toBe(true);
	});

	it("retries a rate-limited content edit without changing its registered Message ID", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules as { messageId: string };
		const publication = (await loadContent())[0];
		const originalTitle = publication.title;
		let attempts = 0;
		const rateLimitedOnce: typeof fetch = async (input, init) => {
			if (init?.method === "PATCH" && ++attempts === 1) return response({ retry_after: 0 }, 429, { "retry-after": "0" });
			return env.fetcher(input, init);
		};
		try {
			publication.title = originalTitle + " Rate limited update";
			const rows = await apply({ confirm: true, key: "rules", fetcher: rateLimitedOnce, registryPath: env.registryPath });
			expect(rows[0].action).toBe("UPDATE");
			expect(attempts).toBe(2);
			expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.messageId).toBe(entry.messageId);
		} finally { publication.title = originalTitle; }
	});

	it("retries a rate-limited pin request and keeps the same message", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules as { messageId: string };
		env.messages.get(entry.messageId)!.pinned = false;
		let attempts = 0;
		const rateLimitedOnce: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			if (init?.method === "PUT" && url.pathname.endsWith("/pins/" + entry.messageId) && ++attempts === 1) return response({ retry_after: 0 }, 429, { "retry-after": "0" });
			return env.fetcher(input, init);
		};
		const rows = await apply({ confirm: true, key: "rules", fetcher: rateLimitedOnce, registryPath: env.registryPath });
		expect(rows[0].action).toBe("PIN");
		expect(attempts).toBe(2);
		expect(env.messages.size).toBe(1);
		expect(env.messages.get(entry.messageId)?.pinned).toBe(true);
	});

	it("leaves an existing pinned message unchanged when Discord adds content_scan_version", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const entry = registry.entries.rules as { messageId: string };
		const message = env.messages.get(entry.messageId)!;
		const responseMessage = message as { embeds: Array<Record<string, unknown>>; pinned: boolean };
		responseMessage.embeds[0].content_scan_version = 0;
		((responseMessage.embeds[0].footer as Record<string, unknown>)).proxy_icon_url = "https://cdn.discordapp.com/icons/normalized.png";
		expect(responseMessage.pinned).toBe(true);
		env.calls.length = 0;
		const rows = await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(rows[0].action).toBe("UNCHANGED");
		expect(env.calls.some((call) => ["POST", "PATCH", "PUT"].includes(call.method))).toBe(false);
	});

	it("requires confirmation and dry-run performs no writes", async () => {
		const env = await setup();
		await expect(apply({ confirm: false, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("--confirm");
		const rows = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(rows.every((row) => row.action === "CREATE")).toBe(true);
		expect(env.calls.every((call) => call.method === "GET")).toBe(true);
	});

	it("treats pending empty IDs as blocked without issuing an empty-ID message request", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		registry.entries.rules.messageId = "";
		registry.entries.rules.status = "pending";
		await writeFile(env.registryPath, JSON.stringify(registry), { mode: 0o600 });
		env.calls.length = 0;
		const rows = await runReadOnly("verify", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(rows.find((row) => row.key === "rules")).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("pending reconciliation") });
		expect(env.calls.some((call) => call.path.endsWith("/messages/") || call.path.includes("/messages/undefined"))).toBe(false);
	});

	it("reports missing, authorship, and content divergences separately", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules as { messageId: string };
		const message = env.messages.get(entry.messageId)!;
		message.author = { id: "111111111111111111", bot: false };
		let row = (await runReadOnly("check", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("different user or bot") });
		message.author = { id: BOT_ID, bot: true };
		message.embeds = [{ ...message.embeds![0], title: "Changed title" }];
		const changedUrl=new URL((message.embeds![0].footer as any).icon_url),changedRevision=publicationContentHash("",message.embeds[0] as any),changedParts=changedUrl.hash.slice(1).split(".");changedParts[4]=changedRevision;changedUrl.hash=changedParts.join(".");(message.embeds![0].footer as any).icon_url=changedUrl.toString();
		row = (await runReadOnly("check", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "UPDATE", detail: expect.stringContaining("content differs") });
		env.messages.delete(entry.messageId);
		row = (await runReadOnly("check", { fetcher: env.fetcher, registryPath: env.registryPath })).find((candidate) => candidate.key === "rules");
		expect(row).toMatchObject({ action: "BLOCKED", detail: "Registered message is missing" });
	});

	it("updates changed content in place while preserving the registered Message ID", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules as { messageId: string };
		const publication = (await loadContent())[0];
		const originalTitle = publication.title;
		try {
			publication.title = `${originalTitle} Updated`;
			const rows = await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
			expect(rows[0].action).toBe("UPDATE");
			expect(env.calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
			expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.messageId).toBe(entry.messageId);
		} finally { publication.title = originalTitle; }
	});

	it("recovers a previously published layout and edits the same message with its stable marker", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8")), id = registry.entries.rules.messageId as string;
		env.messages.get(id)!.embeds = [{ title: "Community rules", description: "The previously published institutional layout.", color: BRAND_COLOR, footer: { text: markerFor("rules") } }];
		const plan = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(plan.find((row) => row.key === "rules")?.action).toBe("UPDATE");
		const result = await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(result[0].action).toBe("UPDATE");
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.messageId).toBe(id);
		expect(env.messages.size).toBe(1);
		expect(env.messages.get(id)?.embeds?.[0]).toMatchObject({ title: "🤝 Community rules", footer: { text: "RustKore · Community Rules" }, color: BRAND_COLOR });
	});

	it("blocks swapped registry IDs between publications in different channels", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		await apply({ confirm: true, key: "community_roles", fetcher: env.fetcher, registryPath: env.registryPath });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const rulesId = registry.entries.rules.messageId;
		registry.entries.rules.messageId = registry.entries.community_roles.messageId;
		registry.entries.community_roles.messageId = rulesId;
		await writeFile(env.registryPath, JSON.stringify(registry), { mode: 0o600 });
		env.calls.length = 0;
		const rows = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(rows.filter((row) => ["rules", "community_roles"].includes(row.key)).every((row) => row.action === "BLOCKED" && row.detail?.includes("different channel"))).toBe(true);
		await expect(apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("preflight failed");
		expect(env.calls.some((call) => ["PATCH", "PUT", "POST"].includes(call.method))).toBe(false);
	});

	it("reports pin:false messages that are pinned without trying to unpin", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "announcements", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.announcements as { messageId: string };
		env.messages.get(entry.messageId)!.pinned = true;
		const rows = await runReadOnly("verify", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(rows.find((row) => row.key === "announcements")).toMatchObject({ action: "BLOCKED", detail: expect.stringContaining("configured not to pin") });
		expect(env.calls.some((call) => call.method === "DELETE")).toBe(false);
	});

	it("blocks identity and permission mismatches before any write", async () => {
		const env = await setup();
		vi.stubEnv("DISCORD_APPLICATION_ID", "1578496950393639106");
		await expect(apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("does not match");
		expect(env.calls.some((call) => ["POST", "PATCH", "PUT"].includes(call.method))).toBe(false);
		const env2 = await setup();
		const badPermissions: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname.includes("/permissions/member/")) return response({ permissions: "1024" });
			return env2.fetcher(input, init);
		};
		await expect(apply({ confirm: true, fetcher: badPermissions, registryPath: env2.registryPath })).rejects.toThrow("SEND_MESSAGES");
	});

	it("refuses a foreign-authored registered message and requires explicit recovery if it is missing", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const entry = JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules as { messageId: string };
		const message = env.messages.get(entry.messageId)!;
		message.author = { id: "111111111111111111", bot: false };
		const beforeWrites = env.calls.filter((call) => ["POST", "PATCH", "PUT"].includes(call.method)).length;
		await expect(apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("preflight failed");
		expect(env.calls.filter((call) => ["POST", "PATCH", "PUT"].includes(call.method))).toHaveLength(beforeWrites);
		message.author = { id: BOT_ID, bot: true };
		env.messages.delete(entry.messageId);
		await expect(apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("preflight failed");
		const result = await apply({ confirm: true, recover: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(result[0].action).toBe("CREATE");
		expect(env.messages.size).toBe(1);
	});

	it("blocks a channel that belongs to another guild", async () => {
		const env = await setup();
		const wrongGuild: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			if (url.pathname.endsWith("/1578557443049521184")) return response({ id: "1578557443049521184", guild_id: "1578496950393639106", type: 0, permission_overwrites: [] });
			return env.fetcher(input, init);
		};
		await expect(apply({ confirm: true, fetcher: wrongGuild, registryPath: env.registryPath })).rejects.toThrow("does not belong to the configured guild");
		expect(env.calls.some((call) => ["POST", "PATCH", "PUT"].includes(call.method))).toBe(false);
	});

	it("blocks ambiguous marker candidates and preserves registry state on a partial failure", async () => {
		const env = await setup();
		const rulesChannel = env.config.channels.rules.id;
		for (const id of ["2000000000000000001", "2000000000000000002"]) env.messages.set(id, { id, channel_id: rulesChannel, author: { id: BOT_ID, bot: true }, embeds: [{ footer: { text: markerFor("rules") } }], pinned: false });
		const plan = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(plan.find((row) => row.key === "rules")?.action).toBe("BLOCKED");
		env.messages.clear();
		env.calls.length = 0;
		const failSecondPost: typeof fetch = async (input, init) => {
			if (init?.method === "POST" && env.calls.filter((call) => call.method === "POST").length === 1) return response({}, 403);
			return env.fetcher(input, init);
		};
		await expect(apply({ confirm: true, fetcher: failSecondPost, registryPath: env.registryPath })).rejects.toMatchObject({ status: 403 });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(registry.entries.rules.status).toBe("published");
		expect(registry.entries.community_roles).toBeUndefined();
	});

	it("stops before API writes when the persistent registry is malformed", async () => {
		const env = await setup();
		await import("node:fs/promises").then(({ writeFile }) => writeFile(env.registryPath, "{broken", { mode: 0o600 }));
		await expect(apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("registry is invalid");
		expect(env.calls.some((call) => ["POST", "PATCH", "PUT"].includes(call.method))).toBe(false);
	});

	it("reconciles a lost POST response from the persisted Link Button URL without making another POST", async () => {
		const env = await setup();
		let loseFirstCreate = true;
		const uncertainFetcher: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			const result = await env.fetcher(input, init);
			if (init?.method === "POST" && loseFirstCreate) {
				loseFirstCreate = false;
				throw new Error("response dropped after server accepted request");
			}
			return result;
		};
		await expect(apply({ confirm: true, key: "rules", fetcher: uncertainFetcher, registryPath: env.registryPath })).rejects.toThrow("outcome is uncertain");
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.status).toBe("pending");
		const before = env.calls.filter((call) => call.method === "POST").length;
		const plan = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(plan[0].action).toBe("PIN");
		const recovered = await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(recovered[0].action).toBe("PIN");
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(before);
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules.status).toBe("published");
	});

	it("clears a definitely rejected first create so an ordinary apply can retry without recovery", async () => {
		const env = await setup();
		let rejectedAttempts = 0;
		const rejectByRateLimit: typeof fetch = async (input, init) => {
			if (init?.method === "POST") {
				rejectedAttempts++;
				return response({ retry_after: 0 }, 429, { "retry-after": "0" });
			}
			return env.fetcher(input, init);
		};
		await expect(apply({ confirm: true, key: "rules", fetcher: rejectByRateLimit, registryPath: env.registryPath })).rejects.toMatchObject({ status: 429 });
		expect(rejectedAttempts).toBe(3);
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules).toBeUndefined();
		expect(env.messages.size).toBe(0);
		const plan = await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath });
		expect(plan[0].action).toBe("CREATE");
		const retry = await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(retry[0].action).toBe("CREATE");
		expect(env.messages.size).toBe(1);
	});

	it("restores the prior registry entry after a definitive rejected recovery create", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const originalRegistry = JSON.parse(await readFile(env.registryPath, "utf8"));
		const originalEntry = originalRegistry.entries.rules;
		env.messages.delete(originalEntry.messageId);
		let attempts = 0;
		const rejectByRateLimit: typeof fetch = async (input, init) => {
			if (init?.method === "POST") { attempts++; return response({ retry_after: 0 }, 429, { "retry-after": "0" }); }
			return env.fetcher(input, init);
		};
		await expect(apply({ confirm: true, recover: "rules", fetcher: rejectByRateLimit, registryPath: env.registryPath })).rejects.toMatchObject({ status: 429 });
		expect(attempts).toBe(3);
		expect(JSON.parse(await readFile(env.registryPath, "utf8")).entries.rules).toEqual(originalEntry);
		expect(env.messages.size).toBe(0);
		const recovered = await apply({ confirm: true, recover: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect(recovered[0].action).toBe("CREATE");
		expect(env.messages.size).toBe(1);
	});

	it("prevents overlapping apply processes from entering Discord writes", async () => {
		const env = await setup();
		let release!: () => void;
		let entered!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const started = new Promise<void>((resolve) => { entered = resolve; });
		let firstGet = true;
		const gatedFetcher: typeof fetch = async (input, init) => {
			if (firstGet && init?.method === "GET") { firstGet = false; entered(); await gate; }
			return env.fetcher(input, init);
		};
		const first = apply({ confirm: true, fetcher: gatedFetcher, registryPath: env.registryPath });
		await started;
		await expect(apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("Another publisher process");
		release();
		await first;
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(6);
	});

	it("requires credentials only for API operations", async () => {
		const env = await setup();
		vi.stubEnv("DISCORD_BOT_TOKEN", "");
		await expect(apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath })).rejects.toThrow("DISCORD_BOT_TOKEN");
		expect(env.calls).toHaveLength(0);
	});

	it("keeps the local default registry outside the repository", () => {
		expect(defaultRegistryPath()).toContain(".rustkore/discord/publications.json");
	});
});
