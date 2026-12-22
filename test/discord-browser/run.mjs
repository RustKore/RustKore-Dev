import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { terminateProcessTree } from "../../scripts/acceptance-results.mjs";

// The site asks for confirmation in its own dialog, not with a native browser dialog.
async function acceptAppDialog(page) {
	const dialog = page.locator("dialog.app-dialog");
	await dialog.waitFor({ state: "visible" });
	await dialog.getByRole("button", { name: /^(Connect Discord|Disconnect Discord)$/ }).click();
}

const root = process.cwd();
const baseUrl = "http://127.0.0.1:8787";
const stateDir = await mkdtemp(join(tmpdir(), "rustkore-discord-browser-"));
const session = `browser-session-${randomBytes(18).toString("hex")}`;
const csrf = `browser-csrf-${randomBytes(18).toString("hex")}`;
const observerSession = `browser-observer-session-${randomBytes(18).toString("hex")}`;
const observerCsrf = `browser-observer-csrf-${randomBytes(18).toString("hex")}`;
const recoverySession = `browser-recovery-session-${randomBytes(18).toString("hex")}`;
const recoveryCsrf = `browser-recovery-csrf-${randomBytes(18).toString("hex")}`;
const unavailableSession = `browser-session-${randomBytes(18).toString("hex")}`;
const unavailableCsrf = `browser-csrf-${randomBytes(18).toString("hex")}`;
const sha256 = value => createHash("sha256").update(value).digest("hex");
const run = (args, options = {}) => {
	const result = spawnSync("npx", ["wrangler", ...args], { cwd: root, encoding: "utf8", stdio: "pipe", maxBuffer: 8 * 1024 * 1024, ...options });
	if (result.status !== 0) throw new Error(`Wrangler command failed: ${args.join(" ")}\n${result.error?.message ?? ""}\n${result.stdout}\n${result.stderr}`);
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
	await writeFile(seedPath, `INSERT INTO collaborators(id,name,github_user_id,github_login,created_at) VALUES ('browser-member','Browser Member',991122,'browser-member',unixepoch()),('browser-recovery-member','Browser Recovery Member',991123,'browser-recovery-member',unixepoch());\nINSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES ('${sha256(session)}','${sha256(csrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(observerSession)}','${sha256(observerCsrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(unavailableSession)}','${sha256(unavailableCsrf)}','browser-member',unixepoch()+3600,unixepoch()),('${sha256(recoverySession)}','${sha256(recoveryCsrf)}','browser-recovery-member',unixepoch()+3600,unixepoch());\n`);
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

	// Lose the initial authorization response after D1 creates its flow, so the browser never receives the matching cookie.
	const dropFirstAuthorizationResponse = async route => {
		const response = await route.fetch();
		assert.equal(response.status(), 200);
		const issuedFlowCookie = response.headers()["set-cookie"]?.split(";")[0]?.split("=")[0];
		assert.match(issuedFlowCookie || "", /^rk_discord_flow_/);
		await context.clearCookies({ name: issuedFlowCookie });
		await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "synthetic lost authorization response" }) });
	};
	await page.route("**/api/me/discord/link", dropFirstAuthorizationResponse);
	await page.locator("#discord-connect").click();
	try { await page.waitForFunction(() => document.querySelector("#discord-connect")?.textContent?.includes("Restart")); }
	catch { throw new Error(`Lost OAuth response did not expose recovery: status=${await page.locator("#discord-account-status").innerText()}, notice=${await page.locator("#notice").innerText()}, cookies=${JSON.stringify((await context.cookies(baseUrl)).map(item => item.name))}, rows=${JSON.stringify(d1("SELECT stage,session_hash FROM discord_link_flows WHERE collaborator_id='browser-member'"))}`); }
	assert.match(await page.locator("#discord-account-status").innerText(), /browser flow cookie is missing/i);
	await page.unroute("**/api/me/discord/link", dropFirstAuthorizationResponse);
	await page.locator("#discord-connect").click();
	await acceptAppDialog(page);
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.match(lastAuthorize.searchParams.get("scope"), /^identify$/);
	assert.equal(lastAuthorize.searchParams.get("code_challenge_method"), "S256");
	assert.match(new URL(page.url()).pathname, /^\/$/);
	assert.equal(new URL(page.url()).hash, "#account");
	assert.equal(new URL(page.url()).searchParams.has("discord-flow"), false, "completed flow ID must be removed from the page URL");
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false, "successful callback expires the flow cookie");
	const rowsAfterCallback = d1("SELECT external_user_id,username,display_name FROM external_identities WHERE collaborator_id='browser-member'");
	assert.deepEqual(rowsAfterCallback, [{ external_user_id: "111111111111111111", username: "browser-user-a", display_name: "Browser User A" }]);

	// A stale generic callback failure is reconciled against the authenticated /api/me identity.
	await page.goto(`${baseUrl}/?discord-link=failed#account`);
	await page.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await page.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.notEqual(await page.locator("#notice").innerText(), "Discord account connected.", "the UI reports the persisted account state without claiming the failed callback succeeded");

	// Disconnect is a real Account button and a persisted Worker/D1 transition.
	await page.locator("#discord-disconnect").click();
	await acceptAppDialog(page);
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id='browser-member'"), [{ count: 0 }]);

	// An authorization can still be explicitly cancelled before Discord completes it.
	const cancelFlowId = randomBytes(24).toString("base64url"), cancelState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(cancelState)}','${cancelFlowId}','authorize','browser-member','${sha256(session)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	await context.addCookies([{ name: `rk_discord_flow_${cancelFlowId}`, value: cancelState, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
	await page.reload();
	await page.locator("#discord-cancel").waitFor({ state: "visible" });
	await page.selectOption("#language-select", "pt-BR");
	await page.locator("#discord-cancel").click();
	await page.locator("#discord-connect").waitFor({ state: "visible" });
	assert.equal((await context.cookies(baseUrl)).some(item => item.name.startsWith("rk_discord_flow_")), false);
	assert.deepEqual(d1("SELECT COUNT(*) AS count FROM external_identities WHERE collaborator_id='browser-member'"), [{ count: 0 }]);

	// A second tab recovers the same session-bound flow and cannot start another authorization.
	await page.selectOption("#language-select", "en");
	nextAccount = "a";
	const tabFlowId = randomBytes(24).toString("base64url"), tabState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(tabState)}','${tabFlowId}','authorize','browser-member','${sha256(session)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	await context.addCookies([{ name: `rk_discord_flow_${tabFlowId}`, value: tabState, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
	await page.reload();
	const secondTab = await context.newPage();
	await secondTab.goto(`${baseUrl}/#account`);
	await secondTab.locator("#discord-continue").waitFor({ state: "visible" });
	assert.equal(await secondTab.locator("#discord-connect").isVisible(), false, "a second tab must not start a replacement authorization");
	await secondTab.locator("#discord-continue").click();
	await secondTab.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(await secondTab.locator("#discord-account-status").innerText(), "Discord · Browser User A (@browser-user-a)");
	assert.deepEqual(d1("SELECT external_user_id,username FROM external_identities WHERE collaborator_id='browser-member'"), [{ external_user_id: "111111111111111111", username: "browser-user-a" }]);
	await secondTab.locator("#discord-disconnect").click();
	await acceptAppDialog(secondTab);
	await secondTab.locator("#discord-connect").waitFor({ state: "visible" });

	// A cookie-matched authorize flow can resume, while a second session cannot recover its URL or identity.
	const resumeFlowId = randomBytes(24).toString("base64url"), resumeState = randomBytes(32).toString("base64url"), resumeVerifier = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(resumeState)}','${resumeFlowId}','authorize','browser-member','${sha256(session)}','${baseUrl}','${resumeVerifier}',unixepoch()+600,unixepoch())`);
	await context.addCookies([{ name: `rk_discord_flow_${resumeFlowId}`, value: resumeState, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
	await secondTab.goto(`${baseUrl}/?discord-flow=${resumeFlowId}#account`);
	await secondTab.locator("#discord-continue").waitFor({ state: "visible" });

	// A distinct authenticated session tracks busy/cancel/complete/expiry without receiving pending identity data.
	const observerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await observerContext.addCookies([
		{ name: "rk_session", value: observerSession, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: observerCsrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const observerPage = await observerContext.newPage();
	await observerPage.clock.install();
	await observerPage.goto(`${baseUrl}/#account`);
	await observerPage.waitForFunction(() => /active in another session/i.test(document.querySelector("#discord-account-status")?.textContent || ""));
	assert.equal(await observerPage.locator("#discord-connect").isVisible(), false);
	assert.equal(await observerPage.locator("#discord-cancel").isVisible(), false, "another session cannot cancel the active flow");
	const isolatedState = await observerPage.evaluate(async ({ flowId, csrfToken }) => {
		const me = await fetch(`/api/me?discordFlow=${encodeURIComponent(flowId)}`).then(response => response.json());
		const confirm = await fetch("/api/me/discord/confirm", { method: "POST", headers: { "content-type": "application/json", "x-csrf-token": csrfToken }, body: JSON.stringify({ flowId }) });
		return { pending: me.discordLinkPending, processing: me.discordLinkProcessing, authorizationUrl: me.discordLinkAuthorizationUrl, otherSessionBusy: me.discordLinkOtherSessionBusy, confirmStatus: confirm.status };
	}, { flowId: resumeFlowId, csrfToken: observerCsrf });
	assert.deepEqual(isolatedState, { pending: undefined, processing: null, authorizationUrl: null, otherSessionBusy: true, confirmStatus: 404 });
	await secondTab.locator("#discord-cancel").click();
	await observerPage.locator("#discord-connect").waitFor({ state: "visible" });
	assert.equal(await observerPage.locator("#discord-account-status").innerText(), "Discord is not connected.", "cancelled flow state clears in the other session without reload");

	nextAccount = "b";
	const completeFlowId = randomBytes(24).toString("base64url"), completeState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(completeState)}','${completeFlowId}','authorize','browser-member','${sha256(session)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	await context.addCookies([{ name: `rk_discord_flow_${completeFlowId}`, value: completeState, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
	await secondTab.reload();
	await secondTab.locator("#discord-continue").waitFor({ state: "visible" });
	await observerPage.clock.fastForward(15000);
	await observerPage.locator("#discord-refresh").waitFor({ state: "visible" });
	await observerPage.waitForFunction(() => /active in another session/i.test(document.querySelector("#discord-account-status")?.textContent || ""));
	await secondTab.locator("#discord-continue").click();
	await observerPage.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.match(await observerPage.locator("#discord-account-status").innerText(), /Browser User B/);
	await secondTab.locator("#discord-disconnect").click();
	await acceptAppDialog(secondTab);
	await observerPage.locator("#discord-connect").waitFor({ state: "visible" });

	nextAccount = "expire-sync";
	const expiredSyncFlow = randomBytes(24).toString("base64url"), expiredSyncState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(expiredSyncState)}','${expiredSyncFlow}','authorize','browser-member','${sha256(session)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	await context.addCookies([{ name: `rk_discord_flow_${expiredSyncFlow}`, value: expiredSyncState, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
	await secondTab.reload();
	await secondTab.locator("#discord-continue").waitFor({ state: "visible" });
	await observerPage.clock.fastForward(15000);
	await observerPage.locator("#discord-refresh").waitFor({ state: "visible" });
	await observerPage.waitForFunction(() => /active in another session/i.test(document.querySelector("#discord-account-status")?.textContent || ""));
	await d1(`UPDATE discord_link_flows SET expires_at=unixepoch()-1 WHERE flow_id='${expiredSyncFlow}'`);
	await observerPage.locator("#discord-connect").waitFor({ state: "visible" });
	await secondTab.locator("#discord-connect").waitFor({ state: "visible" });
	await observerContext.close();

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
	await recoveryPage.waitForFunction(() => /Discord authorization is underway/i.test(document.querySelector("#discord-account-status")?.textContent || ""));
	assert.match(await recoveryPage.locator("#discord-account-status").innerText(), /Discord authorization is underway/i);
	assert.equal(await recoveryPage.locator("#discord-connect").isVisible(), false);
	assert.match(new URL(recoveryPage.url()).search, new RegExp(`discord-flow=${recoveryFlowId}`));
	await d1(`INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES ('browser-recovery-member','discord','112222222222222222','recovered-user','Recovered User',NULL,unixepoch(),unixepoch()); INSERT INTO account_identity_audit(id,collaborator_id,provider,action,created_at) VALUES ('browser-recovered-link','browser-recovery-member','discord','linked',unixepoch()); DELETE FROM discord_link_flows WHERE flow_id='${recoveryFlowId}'`);
	await recoveryPage.evaluate(() => {
		const url = new URL(location.href); url.searchParams.delete("discord-flow"); history.replaceState(null, "", url.toString());
	});
	failedSessionRequests = 2;
	await recoveryPage.reload();
	await recoveryPage.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.equal(failedSessionRequests, 0, "temporary session request failures are retried while the flow is recoverable");
	assert.match(await recoveryPage.locator("#discord-account-status").innerText(), /Recovered User \(@recovered-user\)/);
	assert.equal(new URL(recoveryPage.url()).searchParams.has("discord-flow"), false, "the flow is recovered from the session cookie after the URL ID is lost");
	assert.equal(await recoveryPage.locator("#discord-account-status").innerText(), "Discord · Recovered User (@recovered-user)");
	assert.deepEqual(d1("SELECT external_user_id,username FROM external_identities WHERE collaborator_id='browser-recovery-member'"), [{ external_user_id: "112222222222222222", username: "recovered-user" }]);
	await recoveryContext.close();

	// Bounded active-flow polling stops with an explicit manual check; checking never starts OAuth.
	const pollFlowId = randomBytes(24).toString("base64url"), pollState = randomBytes(32).toString("base64url");
	await d1(`INSERT INTO discord_link_flows(state_hash,flow_id,stage,collaborator_id,session_hash,origin,code_verifier,expires_at,created_at) VALUES ('${sha256(pollState)}','${pollFlowId}','exchanging','browser-member','${sha256(observerSession)}','${baseUrl}','synthetic-verifier',unixepoch()+600,unixepoch())`);
	const pollContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
	await pollContext.addCookies([
		{ name: "rk_session", value: observerSession, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: "rk_csrf", value: observerCsrf, url: baseUrl, httpOnly: true, sameSite: "Lax" },
		{ name: `rk_discord_flow_${pollFlowId}`, value: pollState, url: baseUrl, httpOnly: true, sameSite: "Lax" },
	]);
	const pollPage = await pollContext.newPage();
	await pollPage.clock.install();
	let pollMeRequests = 0, pollStartRequests = 0;
	pollPage.on("request", request => {
		const url = new URL(request.url());
		if (url.pathname === "/api/me") pollMeRequests++;
		if (url.pathname === "/api/me/discord/link") pollStartRequests++;
	});
	await pollPage.goto(`${baseUrl}/#account`);
	await pollPage.waitForFunction(() => /Discord authorization is underway/i.test(document.querySelector("#discord-account-status")?.textContent || ""));
	for (const delay of [500, 1000, 2000, 3000, 5000, 8000, 12000]) {
		const before = pollMeRequests;
		const checked = pollPage.waitForResponse(response => new URL(response.url()).pathname === "/api/me");
		await pollPage.clock.fastForward(delay);
		await checked;
		assert.equal(pollMeRequests, before + 1, "each bounded polling interval makes one session-state query");
	}
	assert.equal(await pollPage.locator("#discord-cancel").isVisible(), true, "the owner retains cancellation while bounded polling is active");
	await d1(`INSERT INTO external_identities(collaborator_id,provider,external_user_id,username,display_name,avatar_hash,linked_at,updated_at) VALUES ('browser-member','discord','133333333333333333','late-recovery','Late Recovery',NULL,unixepoch(),unixepoch()); INSERT INTO account_identity_audit(id,collaborator_id,provider,action,created_at) VALUES ('browser-late-link','browser-member','discord','linked',unixepoch()); DELETE FROM discord_link_flows WHERE flow_id='${pollFlowId}'`);
	await pollPage.locator("#discord-refresh").click();
	await pollPage.locator("#discord-disconnect").waitFor({ state: "visible" });
	assert.match(await pollPage.locator("#discord-account-status").innerText(), /Late Recovery \(@late-recovery\)/);
	assert.equal(pollStartRequests, 0, "manual status checking must not initiate another OAuth flow");
	assert(pollMeRequests >= 9, "manual status check runs after the bounded active-flow polling window");
	await pollPage.locator("#discord-disconnect").click();
	await acceptAppDialog(pollPage);
	await pollPage.locator("#discord-connect").waitFor({ state: "visible" });
	await pollContext.close();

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
	await unavailablePage.locator("#discord-account-status").waitFor();
	const unavailableMe = await unavailablePage.evaluate(() => fetch("/api/me", { cache: "no-store" }).then(response => response.json()));
	assert.equal(unavailableMe.authenticated, true, "the unavailable-config fixture still uses an authenticated local session");
	assert.equal(unavailableMe.discordAccount, null, "the unavailable-config fixture has no previously linked identity");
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
