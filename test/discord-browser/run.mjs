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
const recoverySession = `browser-recovery-session-${randomBytes(18).toString("hex")}`;
const recoveryCsrf = `browser-recovery-csrf-${randomBytes(18).toString("hex")}`;
const unavailableSession = `browser-session-${randomBytes(18).toString("hex")}`;
const unavailableCsrf = `browser-csrf-${randomBytes(18).toString("hex")}`;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const run = (args, options = {}) => {
	const result = spawnSync("npx", ["wrangler", ...args], { cwd: root, encoding: "utf8", stdio: "pipe", ...options });
	if (result.status !== 0) throw new Error(`Wrangler command failed: ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
	return result.stdout;
};
const d1 = sql => JSON.parse(run(["d1", "execute", "rustkore-discord-browser-test", "--local", "--command", sql, "--json", "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir])).flatMap(item => item.results ?? []);
const startServer = async (config, port, withDiscordMock) => {
	const args = ["wrangler", "dev", "--local", "--persist-to", stateDir, "--port", String(port), "--inspector-port", "0", "--show-interactive-dev-session=false", "-c", config];
	if (withDiscordMock) args.push("-c", "test/discord-browser/mock.wrangler.jsonc");
	const server = spawn("npx", args, { cwd: root, detached: process.platform !== "win32", stdio: "ignore" });
	const url = `http://127.0.0.1:${port}`;
	let ready = false;
	try {
		for (let attempt = 0; attempt < 90; attempt++) {
			if (server.exitCode !== null) throw new Error(`Local Wrangler exited early with code ${server.exitCode}`);
			try { const response = await fetch(`${url}/health`); if (response.ok) { ready = true; break; } } catch {}
			await new Promise(resolve => setTimeout(resolve, 500));
		}
		assert(ready, `Local Worker on port ${port} did not become ready`);
		return server;
	} catch (error) {
		await terminateProcessTree(server.pid, process.platform);
		throw error;
	}
};
const stopServer = async server => {
	if (server?.pid) await terminateProcessTree(server.pid, process.platform);
};
let server, browser;
try {
	run(["d1", "migrations", "apply", "rustkore-discord-browser-test", "--local", "--force", "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir]);
	const seedPath = join(stateDir, "seed.sql");
	await writeFile(seedPath, `INSERT INTO collaborators(id,name,github_user_id,github_login,created_at) VALUES ('browser-member','Browser Member',991122,'browser-member',unixepoch()),('browser-recovery-member','Browser Recovery Member',991123,'browser-recovery-member',unixepoch());\nINSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES ('${sha256(session)}','${sha256(csrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(unavailableSession)}','${sha256(unavailableCsrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(recoverySession)}','${sha256(recoveryCsrf)}','browser-recovery-member',unixepoch()+3600,unixepoch());\n`);
	run(["d1", "execute", "rustkore-discord-browser-test", "--local", "--file", seedPath, "--config", "wrangler.discord-browser.jsonc", "--persist-to", stateDir]);
	server = await startServer("wrangler.discord-browser.jsonc", 8787, true);
	browser = await chromium.launch({ headless: true });
	const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
	await context.addCookies([
		{ name: "rk_session", value: session, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: csrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const page = await context.newPage();
	page.on("response", response => { if (response.url().includes("/api/me/discord") || response.url().includes("/auth/discord/callback")) console.log(`Browser flow ${response.status()} ${new URL(response.url()).pathname}`); });
	let nextAccount = "a";
	let lastAuthorize;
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
	assert.equal(await page.locator("#login-link").isVisible(), false, "fixture session should be recognized as an authenticated collaborator");
	assert.equal(await page.locator("#admin-nav").isVisible(), false, "common collaborator must not see administration navigation");
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord is not connected.");

	// Browser cookie storage enforces Path here; the page can read pending state only if the flow cookie is sent to /api/me.
	await page.locator("#discord-connect").click();
	try { await page.locator("#discord-confirm").waitFor({ state: "visible", timeout: 8000 }); }
	catch { throw new Error(`Pending Discord flow did not render; notice: ${await page.locator("#notice").innerText().catch(() => "none")}; current URL: ${page.url()}`); }
	const pendingText = await page.locator("#discord-pending-label").innerText();
	assert.match(pendingText, /Browser User A \(@browser-user-a\)/);
	assert(new URL(page.url()).searchParams.has("discord-flow"), "pending page reload identity must remain addressable by its opaque flow ID");
	assert.match(lastAuthorize.searchParams.get("scope"), /^identify$/);
	assert.equal(lastAuthorize.searchParams.get("code_challenge_method"), "S256");
	const pendingCookies = await context.cookies(baseUrl);
	const flowCookie = pendingCookies.find(item => item.name.startsWith("rk_discord_flow_"));
	assert(flowCookie, "flow cookie must remain in browser until confirmation");
	assert.equal(flowCookie.path, "/", "flow cookie must reach both callback and Account endpoints");
	assert.equal(flowCookie.httpOnly, true);
	assert.equal(flowCookie.sameSite, "Lax");
	assert(flowCookie.expires > Date.now() / 1000 && flowCookie.expires <= Date.now() / 1000 + 610, "cookie deadline must remain bounded by the 600-second flow");
	assert.match(new URL(page.url()).pathname, /^\/$/);
	assert.equal(new URL(page.url()).hash, "#account");
	await page.reload();
	await page.locator("#discord-confirm").waitFor({ state: "visible" });
	await page.locator("#discord-confirm").click();
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.equal(new URL(page.url()).searchParams.has("discord-flow"), false, "completed flow ID must be removed from the page URL");
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false, "confirmation must expire the exact flow cookie");
	const rowsAfterConfirm = d1("SELECT external_user_id,username,display_name FROM external_identities WHERE collaborator_id='browser-member'");
	assert.deepEqual(rowsAfterConfirm, [{ external_user_id: "111111111111111111", username: "browser-user-a", display_name: "Browser User A" }]);

	// Disconnect is a real Account button and a persisted Worker/D1 transition.
	page.once("dialog", dialog => dialog.accept());
	await page.locator("#discord-disconnect").click();
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id='browser-member'"), [{ count: 0 }]);

	// Cancel removes its own cookie and does not create an identity.
	nextAccount = "b";
	await page.locator("#discord-connect").click();
	await page.locator("#discord-confirm").waitFor({ state: "visible" });
	assert.match(await page.locator("#discord-pending-label").innerText(), /Browser User B \(@browser-user-b\)/);
	await page.selectOption("#language-select", "pt-BR");
	assert.match(await page.locator("#discord-pending-label").innerText(), /Browser User B \(@browser-user-b\)/);
	assert.equal(await page.locator("#discord-confirm").innerText(), "Confirmar esta conta Discord");
	await page.locator("#discord-cancel").click();
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false);
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id='browser-member'"), [{ count: 0 }]);

	// A second tab recovers the same session-bound flow and cannot start another authorization.
	await page.selectOption("#language-select", "en");
	nextAccount = "a";
	await page.locator("#discord-connect").click();
	await page.locator("#discord-confirm").waitFor({ state: "visible" });
	const firstTab = page;
	const secondTab = await context.newPage();
	await secondTab.goto(`${baseUrl}/#account`);
	await secondTab.locator("#discord-confirm").waitFor({ state: "visible" });
	assert.match(await secondTab.locator("#discord-pending-label").innerText(), /Browser User A \(@browser-user-a\)/);
	assert.equal(await secondTab.locator("#discord-connect").isVisible(), false, "a second tab must not start a replacement authorization");
	assert.equal(lastAuthorize.searchParams.get("scope"), "identify", "the second tab must reuse the existing OAuth flow");
	await secondTab.locator("#discord-confirm").click();
	await secondTab.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await secondTab.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.deepEqual(d1("SELECT external_user_id,username FROM external_identities WHERE collaborator_id='browser-member'"), [{ external_user_id: "111111111111111111", username: "browser-user-a" }]);
	secondTab.once("dialog", dialog => dialog.accept());
	await secondTab.locator("#discord-disconnect").click();
	await secondTab.locator("#discord-connect").waitFor({ state: "visible" });

	// Responsive layout and web logout remain usable in the real browser.
	await secondTab.setViewportSize({ width: 390, height: 844 });
	assert((await secondTab.evaluate(() => document.documentElement.scrollWidth)) <= 390, "mobile Account page must not overflow horizontally");
	await secondTab.locator(".account-menu > summary").click();
	await secondTab.locator("#logout-button").click();
	await secondTab.waitForFunction(() => document.querySelector("#login-link")?.hidden === false);
	await secondTab.locator(".account-menu > summary").click();
	await secondTab.locator("#login-link").waitFor({ state: "visible" });
	assert.equal(await secondTab.locator("#login-link").getAttribute("href"), "/auth/github");
	assert.equal((await context.cookies(baseUrl)).some(item => item.name === "rk_session"), false, "web logout must clear only the web session");
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false, "web logout must also clear this session's pending flow cookies");

	// A duplicate callback during exchange stays recoverable if the URL parameter is lost,
	// the original operation completes, and the first refreshed session requests fail temporarily.
	const recoveryFlowId = randomBytes(24).toString("base64url"), recoveryState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(recoveryState)}','${recoveryFlowId}','exchanging','browser-recovery-member','${sha256(recoverySession)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	const recoveryContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
	await recoveryContext.addCookies([
		{ name: "rk_session", value: recoverySession, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: recoveryCsrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: `rk_discord_flow_${recoveryFlowId}`, value: recoveryState, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const recoveryPage = await recoveryContext.newPage();
	let failedSessionRequests = 0;
	await recoveryPage.route("**/api/me*", async route => {
		if (failedSessionRequests > 0) {
			failedSessionRequests--;
			await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "temporary fixture failure" }) });
			return;
		}
		await route.continue();
	});
	const firstSessionResponse = recoveryPage.waitForResponse(response => new URL(response.url()).pathname === "/api/me");
	const duplicateCallback = new URL("/auth/discord/callback", baseUrl);
	duplicateCallback.searchParams.set("code", "duplicate-callback");
	duplicateCallback.searchParams.set("state", recoveryState);
	duplicateCallback.searchParams.set("iss", "https://discord.com");
	await recoveryPage.goto(duplicateCallback.toString());
	const initialSession = await firstSessionResponse;
	assert.equal(initialSession.status(), 200);
	assert.deepEqual((await initialSession.json()).discordLinkProcessing, { flowId: recoveryFlowId, stage: "exchanging" });
	await recoveryPage.locator("#discord-pending").waitFor({ state: "visible" });
	assert.match(await recoveryPage.locator("#discord-account-status").innerText(), /Discord linking is underway/i);
	assert.equal(await recoveryPage.locator("#discord-confirm").isVisible(), false);
	assert.equal(await recoveryPage.locator("#discord-connect").isVisible(), false);
	assert.match(new URL(recoveryPage.url()).search, new RegExp(`discord-flow=${recoveryFlowId}`));
	await d1(`UPDATE discord_link_flows SET stage='confirm',code_verifier=NULL,external_user_id='112222222222222222',username='recovered-user',display_name='Recovered User',avatar_hash=NULL WHERE flow_id='${recoveryFlowId}' AND stage='exchanging'`);
	await recoveryPage.evaluate(() => {
		const url = new URL(location.href); url.searchParams.delete("discord-flow"); history.replaceState(null, "", url.toString());
	});
	failedSessionRequests = 2;
	await recoveryPage.reload();
	await recoveryPage.locator("#discord-confirm").waitFor({ state: "visible" });
	assert.equal(failedSessionRequests, 0, "temporary session request failures are retried while the flow is recoverable");
	assert.match(await recoveryPage.locator("#discord-pending-label").innerText(), /Recovered User \(@recovered-user\)/);
	assert.equal(new URL(recoveryPage.url()).searchParams.has("discord-flow"), false, "the flow is recovered from the session cookie after the URL ID is lost");
	await recoveryPage.locator("#discord-confirm").click();
	await recoveryPage.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await recoveryPage.locator("#discord-account-status").innerText(), "Discord · Recovered User (@recovered-user)");
	assert.deepEqual(d1("SELECT external_user_id,username FROM external_identities WHERE collaborator_id='browser-recovery-member'"), [{ external_user_id: "112222222222222222", username: "recovered-user" }]);
	await recoveryContext.close();
	await stopServer(server);
	server = null;
	server = await startServer("wrangler.discord-browser-unavailable.jsonc", 8788, false);
	const unavailableContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
	await unavailableContext.addCookies([
		{ name: "rk_session", value: unavailableSession, url: "http://127.0.0.1:8788", httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: unavailableCsrf, url: "http://127.0.0.1:8788", httpOnly: true, sameSite: "Lax" },
	]);
	const unavailablePage = await unavailableContext.newPage();
	await unavailablePage.goto("http://127.0.0.1:8788/#account");
	await unavailablePage.locator("#discord-connect").waitFor({ state: "visible" });
	assert.equal(await unavailablePage.locator("#discord-connect").isDisabled(), true);
	assert.equal(await unavailablePage.locator("#discord-account-status").innerText(), "Discord linking is not configured yet.");
	await unavailableContext.close();
	console.log("Discord Account browser acceptance passed with fixture-backed GitHub session and controlled Discord OAuth.");
} finally {
	if (browser) await browser.close();
	await stopServer(server);
	await new Promise(resolve => setTimeout(resolve, 300));
	await rm(stateDir, { recursive: true, force: true });
}
