import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { terminateProcessTree } from "../../scripts/acceptance-results.mjs";

const root = process.cwd();
const baseUrl = "http://127.0.0.1:8787";
const stateDir = await mkdtemp(join(tmpdir(), "rustkore-discord-browser-"));
const session = `browser-session-${randomBytes(18).toString("hex")}`;
const csrf = `browser-csrf-${randomBytes(18).toString("hex")}`;
const observerSession = `browser-observer-session-${randomBytes(18).toString("hex")}`;
const observerCsrf = `browser-observer-csrf-${randomBytes(18).toString("hex")}`;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const run = (args, options = {}) => {
	const result = spawnSync("npx", ["wrangler", ...args], { cwd: root, encoding: "utf8", stdio: "pipe", ...options });
	if (result.status !== 0) throw new Error(`Wrangler command failed: ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
	return result.stdout;
};
const d1 = sql => JSON.parse(run(["d1", "execute", "rustkore-discord-browser-test", "--local", "--command", sql, "--json", "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir])).flatMap(item => item.results ?? []);
const startServer = async () => {
	const server = spawn("npx", ["wrangler", "dev", "--local", "--persist-to", stateDir, "--port", "8787", "--inspector-port", "0", "--show-interactive-dev-session=false", "-c", "wrangler.discord-browser.jsonc", "-c", "test/discord-browser/mock.wrangler.jsonc"], { cwd: root, detached: process.platform !== "win32", stdio: "ignore" });
	let ready = false;
	try {
		for (let attempt = 0; attempt < 90; attempt++) {
			if (server.exitCode !== null) throw new Error(`Local Wrangler exited early with code ${server.exitCode}`);
			try { if ((await fetch(`${baseUrl}/health`)).ok) { ready = true; break; } } catch {}
			await new Promise(resolve => setTimeout(resolve, 500));
		}
		assert(ready, "Local Discord browser Worker did not become ready");
		return server;
	} catch (error) { await terminateProcessTree(server.pid, process.platform); throw error; }
};
let server, browser;
try {
	run(["d1", "migrations", "apply", "rustkore-discord-browser-test", "--local", "--force", "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir]);
	const seedPath = join(stateDir, "seed.sql");
	await writeFile(seedPath, `INSERT INTO collaborators(id,name,github_user_id,github_login,created_at) VALUES ('browser-member','Browser Member',991122,'browser-member',unixepoch());\nINSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES ('${sha256(session)}','${sha256(csrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(observerSession)}','${sha256(observerCsrf)}','browser-member',unixepoch()+3600,unixepoch());\n`);
	run(["d1", "execute", "rustkore-discord-browser-test", "--local", "--file", seedPath, "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir]);
	server = await startServer();
	browser = await chromium.launch({ headless: true });
	const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
	await context.addCookies([
		{ name: "rk_session", value: session, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: csrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const page = await context.newPage();
	page.on("response", response => { if (response.url().includes("/api/me/discord") || response.url().includes("/auth/discord/callback")) console.log(`Browser flow ${response.status()} ${new URL(response.url()).pathname}`); });
	let nextAccount = "a", lastAuthorize;
	await context.route("https://discord.com/oauth2/authorize**", async route => {
		lastAuthorize = new URL(route.request().url());
		const callback = new URL("/auth/discord/callback", baseUrl);
		callback.searchParams.set("code", `account-${nextAccount}`);
		callback.searchParams.set("state", lastAuthorize.searchParams.get("state"));
		callback.searchParams.set("iss", "https://discord.com");
		await route.fulfill({ status: 302, headers: { location: callback.toString() } });
	});
	await page.goto(`${baseUrl}/#account`);
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#login-link").isVisible(), false, "fixture session should be authenticated");
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord is not connected.");
	assert.match(await page.locator('[data-i18n="account.discordAutoLinkNotice"]').innerText(), /linked automatically/i);
	assert.equal(await page.locator("#discord-confirm").count(), 0, "the manual confirmation control is removed");

	await page.locator("#discord-connect").click();
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.equal(lastAuthorize.searchParams.get("scope"), "identify");
	assert.equal(lastAuthorize.searchParams.get("code_challenge_method"), "S256");
	assert.equal(new URL(page.url()).searchParams.has("discord-flow"), false, "completed flow IDs are absent from the return URL");
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false, "successful callback clears its flow cookie");
	assert.deepEqual(d1("SELECT external_user_id,username,display_name FROM external_identities WHERE collaborator_id='browser-member'"), [{ external_user_id: "111111111111111111", username: "browser-user-a", display_name: "Browser User A" }]);
	assert.deepEqual(d1("SELECT action FROM account_identity_audit WHERE collaborator_id='browser-member' AND provider='discord'"), [{ action: "linked" }]);
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM discord_link_flows WHERE collaborator_id='browser-member' AND stage IN ('authorize','exchanging','confirm','consuming')"), [{ count: 0 }]);
	await page.reload();
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)", "refresh retains the automatically linked identity");

	// A second session for the same collaborator observes the linked state through the existing bounded status checks.
	const observerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await observerContext.addCookies([
		{ name: "rk_session", value: observerSession, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: observerCsrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const observerPage = await observerContext.newPage();
	await observerPage.clock.install();
	await observerPage.goto(`${baseUrl}/#account`);
	await observerPage.locator("#discord-account-status").waitFor();
	await observerPage.clock.fastForward(15000);
	await observerPage.waitForFunction(() => /Browser User A/.test(document.querySelector("#discord-account-status")?.textContent || ""));
	assert.equal(await observerPage.locator("#discord-disconnect").isVisible(), true);
	await observerContext.close();

	// Explicit unlink preserves the existing behavior; a subsequent OAuth authorization may link another identity.
	page.once("dialog", dialog => dialog.accept());
	await page.locator("#discord-disconnect").click();
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id='browser-member'"), [{ count: 0 }]);
	nextAccount = "b";
	await page.selectOption("#language-select", "pt-BR");
	assert.match(await page.locator('[data-i18n="account.discordAutoLinkNotice"]').innerText(), /vinculada automaticamente/i);
	await page.locator("#discord-connect").click();
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User B (@browser-user-b)");
	assert.deepEqual(d1("SELECT external_user_id,username FROM external_identities WHERE collaborator_id='browser-member'"), [{ external_user_id: "222222222222222222", username: "browser-user-b" }]);

	await page.setViewportSize({ width: 390, height: 844 });
	assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, "mobile Account page must not overflow horizontally");
	console.log("Discord Account browser acceptance passed: automatic linking, refresh, session sync, unlink and relink.");
} finally {
	if (browser) await browser.close();
	if (server?.pid) await terminateProcessTree(server.pid, process.platform);
	await new Promise(resolve => setTimeout(resolve, 300));
	await rm(stateDir, { recursive: true, force: true });
}
