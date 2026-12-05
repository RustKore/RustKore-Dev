import { expect, test, type Page } from "@playwright/test";

async function useFixtureSession(page: Page, role: "COLLAB_ACCOUNT" | "COLLAB_ARCH" | "COLLAB_MCP" | "MAINTAINER" | "RELEASE") {
	const prefix = role;
	const session = process.env[`RK_ACCEPTANCE_${prefix}_SESSION`];
	const csrf = process.env[`RK_ACCEPTANCE_${prefix}_CSRF`];
	expect(session, `missing local ${role} fixture session`).toBeTruthy();
	expect(csrf, `missing local ${role} fixture CSRF value`).toBeTruthy();
	await page.context().addCookies([
		{ name: "rk_session", value: session!, url: process.env.RK_ACCEPTANCE_BASE_URL! },
		{ name: "rk_csrf", value: csrf!, url: process.env.RK_ACCEPTANCE_BASE_URL! },
	]);
}

async function mcpCall(page: Page, token: string, method: string, params: Record<string, unknown> = {}, id = 1) {
	return page.evaluate(async ({ token, method, params, id }) => {
		const response = await fetch("/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-11-25" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
		return { status: response.status, body: await response.json() };
	}, { token, method, params, id });
}

test("collaborator issues, rotates, revokes a scoped credential and logs out", async ({ page }) => {
	await useFixtureSession(page, "COLLAB_ACCOUNT");
	await page.goto("/#account");
	await expect(page.locator("#account")).toBeVisible();
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#account-label")).toContainText("acceptance-collaborator");
	await expect.poll(async () => page.evaluate(async () => (await fetch("/api/me")).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-collaborator" });
	await page.locator('#token-form [name="name"]').fill("browser acceptance client");
	await page.locator('#token-form [name="scope"]').selectOption("collaborate");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/tokens") && response.request().method() === "POST");
	await page.getByRole("button", { name: "Create credential" }).click();
	const created = await createResponse;
	expect(created.ok()).toBeTruthy();
	await expect(page.locator("#new-token")).toBeVisible();
	const firstToken = await page.locator(".new-token-value").textContent();
	expect(firstToken).toMatch(/^rk_/);
	await page.once("dialog", dialog => dialog.accept());
	const rotateResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+\/rotate$/.test(response.url()));
	await page.locator("#token-list").getByRole("button", { name: "Rotate" }).click();
	expect((await rotateResponse).ok()).toBeTruthy();
	const rotatedToken = await page.locator(".new-token-value").textContent();
	expect(rotatedToken).toMatch(/^rk_/);
	expect(rotatedToken).not.toBe(firstToken);
	const revokeResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+$/.test(response.url()) && response.request().method() === "DELETE");
	await page.locator("#token-list").getByRole("button", { name: "Revoke" }).click();
	expect((await revokeResponse).ok()).toBeTruthy();
	await expect(page.locator("#token-revoked-list")).toContainText("browser acceptance client");
	const logoutResponse = page.waitForResponse(response => response.url().endsWith("/api/logout"));
	await page.locator("#logout-button").click();
	expect((await logoutResponse).ok()).toBeTruthy();
	await expect(page.locator("#account-label")).toHaveText("Public workspace");
});

test("maintainer creates a task while release manager keeps maintainer controls hidden", async ({ page, browser }) => {
	await useFixtureSession(page, "MAINTAINER");
	await page.goto("/");
	await expect.poll(async () => page.evaluate(async () => (await fetch("/api/me")).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-maintainer", capabilities: expect.arrayContaining(["maintain"]) });
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#admin-nav")).toBeVisible();
	await page.locator("#admin-nav").click();
	await expect(page.locator("#administration")).toBeVisible();
	const form = page.locator("#task-form");
	await form.locator('[name="title"]').fill("Browser created acceptance task");
	await form.locator('[name="module"]').fill("Acceptance");
	await form.locator('[name="priority"]').fill("42");
	await form.locator('[name="description"]').fill("Created through the rendered maintainer form.");
	await form.locator('[name="acceptanceCriteria"]').fill("The public task catalog displays this task.");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/admin/tasks") && response.request().method() === "POST");
	await form.getByRole("button", { name: "Create task" }).click();
	expect((await createResponse).ok()).toBeTruthy();
	await expect(page.getByText("Browser created acceptance task").first()).toBeVisible();

	const releasePage = await browser.newPage();
	await useFixtureSession(releasePage, "RELEASE");
	await releasePage.goto("/roadmap.html");
	await expect.poll(async () => releasePage.evaluate(async () => (await fetch("/api/me")).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-release" });
	const releaseMe = await releasePage.evaluate(async () => (await fetch("/api/me")).json());
	expect(releaseMe.capabilities).not.toContain("maintain");
	await expect(releasePage.getByRole("heading", { level: 1 })).toContainText("From first steps");
	await releasePage.locator(".account-menu > summary").click();
	await expect(releasePage.locator("#admin-nav")).toBeVisible();
	await expect(releasePage.locator("#administration")).toBeHidden();
	const deniedAdminRead = await releasePage.evaluate(async () => (await fetch("/api/admin/submissions")).status);
	expect(deniedAdminRead).toBe(403);
	await expect(releasePage.locator("#roadmap-admin")).toBeHidden();
	await expect(releasePage.locator("#acceptance-list li").first()).toBeVisible();
	await releasePage.locator("#acceptance-list .acceptance-edit").first().click();
	await releasePage.locator("#acceptance-editor-state").selectOption("testing");
	await releasePage.locator("#acceptance-editor-reason").fill("Acceptance fixture checks release state persistence.");
	const releaseEdit = releasePage.waitForResponse(response => /\/api\/admin\/roadmap\/acceptance\//.test(response.url()) && response.request().method() === "PATCH");
	await releasePage.locator("#acceptance-editor-save").click();
	expect((await releaseEdit).ok()).toBeTruthy();
	await expect(releasePage.locator("#acceptance-editor")).toBeHidden();
});

test("Roadmap search and Architecture C1/C2/C3 navigation retain real catalog data", async ({ page }) => {
	await page.goto("/roadmap.html");
	await page.locator("#roadmap-search").fill("credential");
	await expect(page.locator("#roadmap-search-status")).toContainText(/matching|result/i);
	await expect(page.locator("#roadmap-search-list li").first()).toBeVisible();
	await page.goto("/architecture.html");
	await expect(page.locator("#diagram-content svg")).toBeVisible();
	for (const level of ["c2", "c3", "c1"]) {
		await page.locator(`#tab-${level}`).click();
		await expect(page.locator(`#tab-${level}`)).toHaveAttribute("aria-selected", "true");
		await expect(page.locator("#diagram-content svg")).toBeVisible();
	}
	await page.locator("#diagram-viewport").focus();
	await page.keyboard.press("/");
	await expect(page.locator("#architecture-search")).toBeFocused();
	await page.locator("#architecture-search").fill("RustKore");
	await expect(page.locator("#search-results")).toBeVisible();
});

test("collaborator creates a private Architecture proposal and visitors cannot discover it", async ({ page }) => {
	await useFixtureSession(page, "COLLAB_ARCH");
	await page.goto("/architecture.html");
	await expect(page.locator("#account-label")).toContainText("acceptance-collaborator");
	await page.locator("#new-decision").click();
	const form = page.locator("#decision-form");
	await form.locator('[name="title"]').fill("Acceptance private proposal");
	await form.locator('[name="problem"]').fill("Which isolated contract should the deterministic test fixture use?");
	await form.locator('[name="motivation"]').fill("Exercise a persisted private draft from the rendered UI.");
	await form.locator('[name="recommendation"]').fill("Keep the fixture local to the acceptance run.");
	await form.locator('[name="alternativeTitle"]').fill("Local disposable fixture");
	const responsePromise = page.waitForResponse(response => response.url().endsWith("/api/architecture/decisions") && response.request().method() === "POST");
	await form.getByRole("button", { name: "Save private draft" }).click();
	const response = await responsePromise;
	expect(response.ok()).toBeTruthy();
	expect(await response.json()).toMatchObject({ visibility: "private" });
	await expect(page.locator("#decision-detail")).toContainText("Acceptance private proposal");
	await page.context().clearCookies();
	await page.goto("/architecture.html");
	const publicDecisions = await page.evaluate(async () => (await fetch("/api/architecture/decisions")).json());
	expect(JSON.stringify(publicDecisions)).not.toContain("Acceptance private proposal");
});

test("deterministic MCP contribution is independently reviewed, integrated, and visible in public history", async ({ page }) => {
	await useFixtureSession(page, "COLLAB_MCP");
	await page.goto("/#account");
	await page.locator('#token-form [name="name"]').fill("acceptance MCP client");
	const createTokenResponse = page.waitForResponse(response => response.url().endsWith("/api/tokens") && response.request().method() === "POST");
	await page.locator('#token-form [name="scope"]').selectOption("collaborate");
	await page.locator('#token-form button[type="submit"]').click();
	expect((await createTokenResponse).ok()).toBeTruthy();
	const collaboratorToken = (await page.locator(".new-token-value").textContent())!;
	const initialized = await mcpCall(page, collaboratorToken, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "acceptance-deterministic-client", version: "1" } }, 1);
	expect(initialized.status).toBe(200);
	const tools = await mcpCall(page, collaboratorToken, "tools/list", {}, 2);
	expect(tools.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(expect.arrayContaining(["get_project_context", "claim_task", "submit_task", "release_task"]));
	const context = await mcpCall(page, collaboratorToken, "tools/call", { name: "get_project_context", arguments: {} }, 3);
	expect(context.body.result.isError).not.toBe(true);
	const claim = await mcpCall(page, collaboratorToken, "tools/call", { name: "claim_task", arguments: {} }, 4);
	const task = claim.body.result.structuredContent.task;
	expect(task.title).toBe("Acceptance prerequisite task");
	expect(task.leaseId).toBeTruthy();
	const commitSha = "a".repeat(40), pullRequestUrl = "https://github.com/RustKore/RustKore/pull/1001";
	const submission = await mcpCall(page, collaboratorToken, "tools/call", { name: "submit_task", arguments: { taskId: task.id, leaseId: task.leaseId, commitSha, pullRequestUrl, summary: "Deterministic end-to-end contribution." } }, 5);
	expect(submission.body.result.isError).not.toBe(true);
	expect(submission.body.result.structuredContent.status).toBe("pending");
	const submissionId = submission.body.result.structuredContent.submissionId;
	expect(submissionId).toBeTruthy();

	await page.context().clearCookies();
	await useFixtureSession(page, "MAINTAINER");
	await page.goto("/roadmap.html");
	await page.goto("/#account");
	await page.locator('#token-form [name="name"]').fill("acceptance maintainer reviewer");
	await page.locator('#token-form [name="scope"]').selectOption("maintain");
	const createMaintainerToken = page.waitForResponse(response => response.url().endsWith("/api/tokens") && response.request().method() === "POST");
	await page.locator('#token-form button[type="submit"]').click();
	const maintainerTokenResponse = await createMaintainerToken;
	const maintainerTokenResult = await maintainerTokenResponse.json();
	expect(maintainerTokenResponse.status(), JSON.stringify(maintainerTokenResult)).toBe(201);
	const maintainerToken = (await page.locator(".new-token-value").textContent())!;
	const review = await mcpCall(page, maintainerToken, "tools/call", { name: "review_task", arguments: { submissionId, decision: "accepted", comment: "Independent deterministic acceptance review." } }, 6);
	expect(review.body.result.isError).not.toBe(true);
	expect(review.body.result.structuredContent.decision).toBe("accepted");

	await page.goto("/");
	await page.locator(".account-menu > summary").click();
	await page.locator("#admin-nav").click();
	await page.locator("#admin-tab-submissions").click();
	await expect(page.locator("#submission-list")).toContainText("Acceptance prerequisite task");
	const integrateResponse = page.waitForResponse(response => /\/api\/admin\/submissions\/[^/]+\/integrate$/.test(response.url()) && response.request().method() === "POST");
	await page.locator("#submission-list").getByRole("button", { name: /verify integration/i }).click();
	expect((await integrateResponse).ok()).toBeTruthy();
	const dashboard = await page.evaluate(async () => (await fetch("/api/dashboard", { cache: "no-store" })).json());
	expect(dashboard.summary.integrated).toBe(1);
	const history = await mcpCall(page, collaboratorToken, "tools/call", { name: "get_activity", arguments: { taskId: "acceptance-task-prerequisite", limit: 20 } }, 7);
	expect(history.body.result.structuredContent.activities.map((item: { action: string }) => item.action)).toContain("task.integrated");
	await expect(page.locator("#history-list")).toContainText("Acceptance prerequisite task");
});

test("Guidance opens, searches topics, and loads a topic from Architecture", async ({ page }) => {
	await page.goto("/architecture.html");
	await page.locator(".architecture-heading-actions [data-guidance-open='architecture.c4']").click();
	const guidance = page.locator("dialog.guidance-dialog");
	await expect(guidance).toBeVisible();
	await guidance.locator(".guidance-search").fill("task");
	await expect(guidance.locator(".guidance-result-list li").first()).toBeVisible();
	await guidance.locator(".guidance-result-button").first().click();
	await expect(guidance.locator(".guidance-topic-view")).toBeVisible();
	await expect(guidance.locator(".guidance-topic-view")).toContainText(/C1|C2|C3|context|container/i);
});

test("Guidance recovers after its topic resource temporarily fails", async ({ page }) => {
	await page.route("**/guidance/domains/architecture.mjs", route => route.fulfill({ status: 503, contentType: "text/plain", body: "temporary fixture outage" }));
	await page.goto("/architecture.html");
	await page.locator(".architecture-heading-actions [data-guidance-open='architecture.c4']").click();
	const guidance = page.locator("dialog.guidance-dialog");
	await expect(guidance.getByRole("alert")).toBeVisible();
	await page.unroute("**/guidance/domains/architecture.mjs");
	await guidance.locator("button[data-guidance-retry]").click();
	await expect(guidance.locator(".guidance-topic-view")).toContainText(/C1|C2|C3|context|container/i);
});
