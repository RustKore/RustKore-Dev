// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscordClient, DiscordApiError, DiscordRequestUncertainError } from "../integrations/discord/client.ts";
import { apply, BRAND_COLOR, defaultRegistryPath, loadChannelConfig, loadContent, markerFor, footerFor, messageMatches, relocateRoles, renderEmbed, runReadOnly, validateContent } from "../integrations/discord/publish.ts";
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

async function setup() {
	const registryDir = await mkdtemp(join(tmpdir(), "rustkore-discord-test-"));
	registryDirs.push(registryDir);
	const registryPath = join(registryDir, "publications.json");
	vi.stubEnv("DISCORD_BOT_TOKEN", "test-secret-never-log");
	vi.stubEnv("DISCORD_APPLICATION_ID", BOT_ID);
	const config = await loadChannelConfig();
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
			const rows = [...messages.values()].filter((message) => message.channel_id === historyMatch[1]).reverse();
			return response(rows);
		}
		const singleMatch = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/);
		if (method === "GET" && singleMatch) {
			const message = messages.get(singleMatch[2]);
			return message && message.channel_id === singleMatch[1] ? response(message) : response({ message: "Unknown Message" }, 404);
		}
		if (method === "POST" && historyMatch) {
			const id = String(nextId++ + 1_000_000_000_000_000_000n);
			const message = { id, channel_id: historyMatch[1], author: { id: BOT_ID, bot: true }, embeds: body!.embeds, pinned: false, webhook_id: undefined };
			messages.set(id, message);
			return response(message, 200);
		}
		if (method === "DELETE" && singleMatch) {
			const message = messages.get(singleMatch[2]);
			if (!message || message.channel_id !== singleMatch[1]) return response({}, 404);
			messages.delete(singleMatch[2]);
			return response(undefined, 204);
		}
		if (method === "PATCH" && singleMatch) {
			const message = messages.get(singleMatch[2]);
			if (!message) return response({}, 404);
			message.embeds = body!.embeds as Record<string, unknown>[];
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
		const [content, config] = await Promise.all([loadContent(), loadChannelConfig()]);
		expect(content.map((entry) => entry.key)).toEqual(["rules", "community_roles", "welcome", "introductions", "project_status", "announcements"]);
		expect(Object.values(config.channels).every((channel) => typeof channel.id === "string")).toBe(true);
		expect(config.guildId).toBe("1578496950393639105");
		expect(validateContent(content, config)).toEqual([]);
		expect(renderEmbed(content[0]).color).toBe(BRAND_COLOR);
		expect(renderEmbed(content[0]).footer.text).toBe("RustKore · Community Rules");
		expect(new Set(content.map((entry) => footerFor(entry.key))).size).toBe(6);
		expect(content[1].channel).toBe("project-status");
		expect((renderEmbed(content[2]).fields?.[0].value ?? "")).toContain("<#1578604680479641600>");
	});

	it("rejects an unknown destination before making API writes", async () => {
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
		await expect(client.post("/channels/1/messages", { content: "x" })).rejects.toBeInstanceOf(DiscordRequestUncertainError);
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
				await expect(request).rejects.toBeInstanceOf(DiscordRequestUncertainError);
				expect(attempts).toBe(1);
			}
		}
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
	async function legacyRoles(env: Awaited<ReturnType<typeof setup>>) {
		const id = "2000000000000000003";
		const publication = (await loadContent()).find((item) => item.key === "community_roles")!;
		env.messages.set(id, { id, channel_id: env.config.channels.rules.id, author: { id: BOT_ID, bot: true }, embeds: [{ ...renderEmbed(publication), footer: { text: markerFor(publication.key) } }], pinned: true });
		const entry = { key: publication.key, guildId: env.config.guildId, channelId: env.config.channels.rules.id, messageId: id, botId: BOT_ID, contentHash: "0".repeat(64), marker: markerFor(publication.key), status: "published" };
		await writeFile(env.registryPath, JSON.stringify({ version: 1, entries: { community_roles: entry } }), { mode: 0o600 });
		return id;
	}
	it("migrates an old footer in place without changing the message ID", async () => {
		const env = await setup();
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		const id = [...env.messages.keys()][0];
		env.messages.get(id)!.embeds = [{ ...renderEmbed((await loadContent())[0]), footer: { text: markerFor("rules") } }];
		expect((await runReadOnly("plan", { fetcher: env.fetcher, registryPath: env.registryPath }))[0].action).toBe("UPDATE");
		await apply({ confirm: true, key: "rules", fetcher: env.fetcher, registryPath: env.registryPath });
		expect([...env.messages.keys()]).toEqual([id]);
		expect((await runReadOnly("verify", { fetcher: env.fetcher, registryPath: env.registryPath }))[0].action).toBe("UNCHANGED");
	});
	it("verifies the relocated roles pin before deleting the source and is repeatable", async () => {
		const env = await setup();
		const oldId = await legacyRoles(env);
		const opts = { fetcher: env.fetcher, registryPath: env.registryPath };
		await expect(relocateRoles({ ...opts, confirm: false })).rejects.toThrow("--confirm");
		await expect(apply({ ...opts, confirm: true })).rejects.toThrow("preflight failed");
		expect(env.calls.every((call) => call.method === "GET")).toBe(true);
		await relocateRoles({ ...opts, confirm: true });
		expect(env.messages.has(oldId)).toBe(false);
		const [replacement] = [...env.messages.values()];
		expect(replacement.channel_id).toBe(env.config.channels["project-status"].id);
		expect(replacement.pinned).toBe(true);
		const deletion = env.calls.findIndex((call) => call.method === "DELETE");
		const pin = env.calls.findIndex((call) => call.method === "PUT");
		expect(pin).toBeGreaterThanOrEqual(0);
		expect(deletion).toBeGreaterThan(pin);
		expect(env.calls.slice(pin + 1, deletion).some((call) => call.method === "GET" && call.path.endsWith(String(replacement.id)))).toBe(true);
		const writes = env.calls.filter((call) => call.method !== "GET").length;
		await relocateRoles({ ...opts, confirm: true });
		expect(env.calls.filter((call) => call.method !== "GET")).toHaveLength(writes);
	});
	it("reconciles a lost relocation POST response without another POST", async () => {
		const env = await setup();
		const oldId = await legacyRoles(env);
		const opts = { registryPath: env.registryPath, confirm: true };
		const uncertain: typeof fetch = async (input, init) => {
			const result = await env.fetcher(input, init);
			if (init?.method === "POST") throw new Error("lost response");
			return result;
		};
		await expect(relocateRoles({ ...opts, fetcher: uncertain })).rejects.toBeInstanceOf(DiscordRequestUncertainError);
		expect(env.messages.has(oldId)).toBe(true);
		expect(env.calls.filter((call) => call.method === "DELETE")).toHaveLength(0);
		await relocateRoles({ ...opts, fetcher: env.fetcher });
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(1);
		expect(env.messages.size).toBe(1);
	});
	it("keeps the original if destination pin fails and resumes without a duplicate", async () => {
		const env = await setup();
		const oldId = await legacyRoles(env);
		const opts = { registryPath: env.registryPath, confirm: true };
		const failPin: typeof fetch = async (input, init) => init?.method === "PUT" ? response({}, 403) : env.fetcher(input, init);
		await expect(relocateRoles({ ...opts, fetcher: failPin })).rejects.toMatchObject({ status: 403 });
		expect(env.messages.has(oldId)).toBe(true);
		await relocateRoles({ ...opts, fetcher: env.fetcher });
		expect(env.calls.filter((call) => call.method === "POST")).toHaveLength(1);
		expect(env.messages.size).toBe(1);
	});
	it("blocks ordinary publication when old roles exists without a registry", async () => {
		const env = await setup();
		await legacyRoles(env);
		await rm(env.registryPath);
		await expect(apply({ confirm: true, key: "community_roles", registryPath: env.registryPath, fetcher: env.fetcher })).rejects.toThrow("preflight failed");
		expect(env.calls.every((call) => call.method === "GET")).toBe(true);
	});

	it("creates, pins, verifies, registers, then leaves the second execution unchanged", async () => {
		const env = await setup();
		const first = await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		expect(first).toHaveLength(6);
		expect(first.every((row) => row.action === "CREATE")).toBe(true);
		expect(env.messages.size).toBe(6);
		expect([...env.messages.values()].filter((message) => message.pinned).length).toBe(5);
		for (const call of env.calls.filter((entry) => entry.method === "POST")) expect(call.body?.allowed_mentions).toEqual({ parse: [] });
		const registry = JSON.parse(await readFile(env.registryPath, "utf8"));
		expect(Object.keys(registry.entries)).toHaveLength(6);
		expect(Object.values(registry.entries).every((entry: { status: string; messageId: string; botId: string }) => entry.status === "published" && typeof entry.messageId === "string" && entry.botId === BOT_ID)).toBe(true);
		const posts = env.calls.filter((entry) => entry.method === "POST").length;
		const second = await apply({ confirm: true, fetcher: env.fetcher, registryPath: env.registryPath });
		expect(second.every((row) => row.action === "UNCHANGED")).toBe(true);
		expect(env.calls.filter((entry) => entry.method === "POST")).toHaveLength(posts);
		expect(env.calls.some((entry) => entry.method === "PATCH")).toBe(false);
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
		expect(rows.filter((row) => ["rules", "community_roles"].includes(row.key)).every((row) => row.action === "BLOCKED" && row.detail?.includes("missing"))).toBe(true);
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

	it("reconciles a lost POST response from its stable footer marker without making another POST", async () => {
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
