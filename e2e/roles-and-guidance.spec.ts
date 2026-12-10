import { expect, test, type Page } from "@playwright/test";

async function useFixtureSession(page: Page, role: "COLLAB_ACCOUNT" | "COLLAB_ARCH" | "COLLAB_MCP" | "MAINTAINER" | "RELEASE" | "ARCH_REVIEWER" | "ADMIN") {
	const prefix = role === "ARCH_REVIEWER" ? "ARCH_REVIEWER" : role;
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

test("simulated GitHub OAuth creates a common collaborator session and an MCP credential usable by the Worker", async ({ page }) => {
	let observedState = "";
	await page.route("**/auth/github", async route => {
		const response = await route.fetch({ maxRedirects: 0 });
		expect(response.status()).toBe(302);
		const authorize = new URL(response.headers()["location"]);
		expect(authorize.hostname).toBe("github.com");
		expect(authorize.pathname).toBe("/login/oauth/authorize");
		observedState = authorize.searchParams.get("state") ?? "";
		expect(observedState).toMatch(/^[A-Za-z0-9_-]{32,}$/);
		expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
		expect(authorize.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const callback = new URL(authorize.searchParams.get("redirect_uri")!);
		callback.searchParams.set("code", "playwright-fixture-code");
		callback.searchParams.set("state", observedState);
		await route.fulfill({ response, headers: { ...response.headers(), location: callback.toString() } });
	});
	await page.goto("/");
	const login = page.waitForResponse(response => response.url().endsWith("/auth/github") && response.request().method() === "GET");
	await page.locator(".account-menu > summary").click();
	await page.locator("#login-link").click();
	expect((await login).status()).toBe(302);
	await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
	await page.goto("/#account");
	await expect.poll(async () => page.evaluate(async () => (await fetch("/api/me", { cache: "no-store" })).json())).toMatchObject({
		authenticated: true, githubLogin: "acceptance-collaborator", isAdmin: false, capabilities: ["collaborate"], teams: [],
	});
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#admin-nav")).toBeHidden();
	await expect(page.locator("#account-label")).toContainText("acceptance-collaborator");
	const adminAttempt = await page.evaluate(async () => fetch("/api/admin/tasks", { cache: "no-store" }).then(response => response.status));
	expect(adminAttempt).toBe(403);
	await page.locator('#token-form [name="name"]').fill("oauth Codex acceptance");
	await page.locator('#token-form [name="scope"]').selectOption("collaborate");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/tokens") && response.request().method() === "POST");
	await page.getByRole("button", { name: "Create credential" }).click();
	expect((await createResponse).status()).toBe(201);
	await expect(page.locator("#new-token")).toBeVisible();
	const credential = (await page.locator(".new-token-value").textContent())!;
	expect(credential).toMatch(/^rk_/);
	const tools = await mcpCall(page, credential, "tools/list");
	expect(tools.status).toBe(200);
	expect(tools.body.result.tools.map((tool: { name: string }) => tool.name)).toContain("claim_task");
});

test("collaborator issues, rotates, revokes a scoped credential and logs out", async ({ page }) => {
	await useFixtureSession(page, "COLLAB_ACCOUNT");
	await page.goto("/#account");
	await expect(page.locator("#account")).toBeVisible();
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#account-label")).toContainText("acceptance-collaborator");
	await expect(page.locator("#admin-nav")).toBeHidden();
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
	const rotateResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+\/rotate$/.test(response.url()));
	const createdCredential = page.locator("#token-list .token-row").filter({ hasText: "browser acceptance client" });
	await createdCredential.getByRole("button", { name: "Rotate" }).click();
	await page.locator("dialog.app-dialog").getByRole("button", { name: "Rotate credential" }).click();
	expect((await rotateResponse).ok()).toBeTruthy();
	const rotatedToken = await page.locator(".new-token-value").textContent();
	expect(rotatedToken).toMatch(/^rk_/);
	expect(rotatedToken).not.toBe(firstToken);
	const revokeResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+$/.test(response.url()) && response.request().method() === "DELETE");
	await page.locator("#token-list .token-row").filter({ hasText: "browser acceptance client" }).getByRole("button", { name: "Revoke" }).click();
	expect((await revokeResponse).ok()).toBeTruthy();
	await expect(page.locator("#token-revoked-list")).toContainText("browser acceptance client");
	const logoutResponse = page.waitForResponse(response => response.url().endsWith("/api/logout"));
	await page.locator("#logout-button").click();
	expect((await logoutResponse).ok()).toBeTruthy();
	await expect(page.locator("#account-label")).toHaveText("Guest · Sign in");
});

test("maintainer creates a task while release manager keeps maintainer controls hidden", async ({ page, browser }) => {
	await useFixtureSession(page, "MAINTAINER");
	await page.goto("/");
	await expect.poll(async () => page.evaluate(async () => (await fetch("/api/me")).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-maintainer", capabilities: expect.arrayContaining(["maintain"]) });
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#admin-nav")).toBeVisible();
	await page.locator("#admin-nav").click();
	await expect(page.locator("#administration")).toBeVisible();
	await page.locator("#admin-tab-reservations").click();
	const reservationRow = page.locator("#admin-reservation-list .reservation-admin-row").filter({ hasText: "Acceptance active reservation" });
	await expect(reservationRow).toContainText("acceptance-collaborator");
	const reservedBefore = await page.evaluate(async () => (await fetch("/api/dashboard", { cache: "no-store" })).json());
	expect(reservedBefore.summary.reserved).toBeGreaterThanOrEqual(1);
	const releaseReservation = page.waitForResponse(response => response.url().endsWith("/api/admin/reservations/acceptance-task-reserved/release") && response.request().method() === "POST");
	await reservationRow.getByRole("button", { name: "Release" }).click();
	const releaseDialog = page.locator("dialog.app-dialog");
	await releaseDialog.getByLabel("Reason").fill("Release the deterministic admin reservation fixture.");
	await releaseDialog.getByRole("button", { name: "Release", exact: true }).click();
	expect((await releaseReservation).ok()).toBeTruthy();
	await expect(reservationRow).toHaveCount(0);
	const taskAfterRelease = await page.evaluate(async () => (await fetch("/api/tasks/acceptance-task-reserved")).json());
	expect(taskAfterRelease.state).toBe("available");
	const reservedAfter = await page.evaluate(async () => (await fetch("/api/dashboard", { cache: "no-store" })).json());
	expect(reservedAfter.summary.reserved).toBe(reservedBefore.summary.reserved - 1);
	await page.locator("#admin-tab-tasks").click();
	const form = page.locator("#task-form");
	await form.locator('[name="title"]').fill("Browser created acceptance task");
	await form.locator('[name="module"]').fill("Acceptance");
	await form.locator('[name="priority"]').fill("42");
	await form.locator('[name="description"]').fill("Created through the rendered maintainer form.");
	await form.locator('[name="acceptanceCriteria"]').fill("The public task catalog displays this task.");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/admin/tasks") && response.request().method() === "POST");
	await form.getByRole("button", { name: "Create task" }).click();
	const createdResponse = await createResponse;
	const createResult = await createdResponse.json();
	expect(createdResponse.ok()).toBeTruthy();
	const createdTaskId = createResult.taskId ?? createResult.id;
	const createdTask = await page.evaluate(async id => (await fetch(`/api/tasks/${encodeURIComponent(id)}`, { cache: "no-store" })).json(), createdTaskId);
	expect(createdTask.title).toBe("Browser created acceptance task");

	const releasePage = await browser.newPage();
	await useFixtureSession(releasePage, "RELEASE");
	await releasePage.goto("/roadmap.html");
	await expect.poll(async () => releasePage.evaluate(async () => (await fetch("/api/me")).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-release" });
	const releaseMe = await releasePage.evaluate(async () => (await fetch("/api/me")).json());
	expect(releaseMe.capabilities).not.toContain("maintain");
	await expect(releasePage.getByRole("heading", { level: 1 })).toContainText("From first steps");
	await releasePage.locator(".account-menu > summary").click();
	await expect(releasePage.locator("#admin-nav")).toBeHidden();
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
	const administratorPage = await browser.newPage();
	await useFixtureSession(administratorPage, "ADMIN");
	await administratorPage.goto("/");
	await expect.poll(async () => administratorPage.evaluate(async () => (await fetch("/api/me", { cache: "no-store" })).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-administrator", capabilities: expect.arrayContaining(["collaborate", "review", "maintain", "release", "admin"]) });
	await administratorPage.locator(".account-menu > summary").click();
	await expect(administratorPage.locator("#admin-nav")).toBeVisible();
	await administratorPage.locator("#admin-nav").click();
	await expect(administratorPage.locator("#administration")).toBeVisible();
	expect(await administratorPage.evaluate(async () => (await fetch("/api/admin/submissions", { cache: "no-store" })).status)).toBe(200);
	await administratorPage.locator("#admin-tab-collaborators").click();
	const privacyRow=administratorPage.locator("#admin-collaborators .collaborator-admin-row").first();await expect(privacyRow).toBeVisible();
	await privacyRow.getByRole("button",{name:"Privacy workflow"}).click();
	const privacyDialog=administratorPage.locator("#privacy-dialog");await expect(privacyDialog).toBeVisible();
	const inventoryButton=privacyDialog.getByRole("button",{name:"Build inventory"});await expect(inventoryButton).toBeDisabled();
	await privacyDialog.getByLabel("Non-identifying case reference").fill("UI-CASE-12345");
	await privacyDialog.getByRole("checkbox").check();await expect(inventoryButton).toBeEnabled();
	const inventoryResponse=administratorPage.waitForResponse(response=>response.url().includes("/privacy/inventory")&&response.request().method()==="GET");
	await inventoryButton.click();expect((await inventoryResponse).ok()).toBeTruthy();await expect(privacyDialog.locator(".privacy-output")).toContainText("rustkore.privacy-inventory.v2");
	const offset=privacyDialog.locator('[aria-label="Page offset"]'),category=privacyDialog.locator('select[name="category"]'),exportButton=privacyDialog.getByRole("button",{name:"Download export candidate"}),inventoryUrls:string[]=[],exportUrls:string[]=[];
	await administratorPage.route("**/privacy/inventory**",async route=>{inventoryUrls.push(route.request().url());await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({schema:"rustkore.privacy-inventory.v2",coverage:{requiredCategories:["profile"],inventoryComplete:false,contentComplete:true},categories:[{category:"profile",nextOffset:25,records:[]}]})});});
	await administratorPage.route("**/privacy/export**",async route=>{exportUrls.push(route.request().url());await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({schema:"rustkore.privacy-export.v1",readyForDelivery:false,coverage:{complete:false}})});});
	await offset.fill("50");await category.selectOption("profile");await expect(offset).toHaveValue("0");
	const firstPage=administratorPage.waitForResponse(response=>response.url().includes("/privacy/inventory")&&response.request().method()==="GET");await inventoryButton.click();expect((await firstPage).ok()).toBeTruthy();await expect(offset).toHaveValue("0");
	const firstExport=administratorPage.waitForRequest(request=>request.url().includes("/privacy/export")&&request.method()==="GET");await exportButton.click();await firstExport;expect(new URL(exportUrls.at(-1)!).searchParams.get("offset")).toBeNull();expect(new URL(exportUrls.at(-1)!).searchParams.get("category")).toBe("profile");
	await offset.fill("25");const nextPage=administratorPage.waitForResponse(response=>response.url().includes("/privacy/inventory")&&response.request().method()==="GET");await inventoryButton.click();expect((await nextPage).ok()).toBeTruthy();await expect(offset).toHaveValue("25");
	const nextExport=administratorPage.waitForRequest(request=>request.url().includes("/privacy/export")&&request.method()==="GET");await exportButton.click();await nextExport;expect(new URL(exportUrls.at(-1)!).searchParams.get("offset")).toBe("25");expect(new URL(inventoryUrls.at(-1)!).searchParams.get("offset")).toBe("25");
	await administratorPage.locator("#privacy-dialog-close").click();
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

test("Roadmap preserves the latest search entered while initialization APIs are pending", async ({ page }) => {
	let releaseSession!: () => void, releaseRoadmap!: () => void;
	let sessionStarted!: () => void, roadmapStarted!: () => void;
	const sessionGate = new Promise<void>((resolve) => { releaseSession = resolve; });
	const roadmapGate = new Promise<void>((resolve) => { releaseRoadmap = resolve; });
	const sessionRequest = new Promise<void>((resolve) => { sessionStarted = resolve; });
	const roadmapRequest = new Promise<void>((resolve) => { roadmapStarted = resolve; });
	let firstCatalogPages = 0;
	await page.clock.install();
	await page.addInitScript(() => {
		const original = Element.prototype.replaceChildren;
		Object.defineProperty(window, "__roadmapSearchRenderCount", { value: 0, writable: true });
		Element.prototype.replaceChildren = function (...nodes) {
			if (this.id === "roadmap-search-list") {
				const target = window as unknown as { __roadmapSearchRenderCount: number };
				target.__roadmapSearchRenderCount += 1;
			}
			return original.apply(this, nodes);
		};
	});
	await page.route((url) => url.pathname === "/api/me", async (route) => {
		sessionStarted();
		await sessionGate;
		await route.continue();
	});
	await page.route((url) => url.pathname === "/api/roadmap", async (route) => {
		roadmapStarted();
		await roadmapGate;
		await route.continue();
	});
	page.on("request", (request) => {
		const url = new URL(request.url());
		if (url.pathname === "/api/roadmap/features" && url.searchParams.get("limit") === "100" && !url.searchParams.has("cursor")) firstCatalogPages += 1;
	});

	await page.goto("/roadmap.html");
	await sessionRequest;
	const search = page.locator("#roadmap-search");
	await search.fill("cred");
	await page.clock.fastForward(250);
	releaseSession();
	await roadmapRequest;
	await search.fill("credential");
	await page.clock.fastForward(250);
	releaseRoadmap();

	await expect(page.locator("#roadmap-search-status")).toContainText(/matching|result/i);
	await expect(page.locator("#roadmap-search-list li").first()).toBeVisible();
	expect(firstCatalogPages).toBe(1);
	expect(await page.evaluate(() => (window as unknown as { __roadmapSearchRenderCount: number }).__roadmapSearchRenderCount)).toBe(1);
});

test("Architecture proposal moves from private draft through independent approval, application, history, and linked task", async ({ page }) => {
	test.setTimeout(30_000);
	await useFixtureSession(page, "COLLAB_ARCH");
	await page.goto("/architecture.html");
	await page.locator("#new-decision").click();
	const form = page.locator("#decision-form");
	await form.locator('[name="title"]').fill("Acceptance architecture lifecycle");
	await form.locator('[name="problem"]').fill("Which isolated contract should the deterministic test fixture use?");
	await form.locator('[name="motivation"]').fill("Exercise a persisted private draft from the rendered UI.");
	await form.locator('[name="recommendation"]').fill("Keep the fixture local to the acceptance run.");
	const firstAlternative = form.locator('[name="alternativeTitle"]').first();
	await firstAlternative.fill("Disposable fixture draft");
	await form.locator('[name="alternativeAdvantages"]').first().fill("No external services");
	await form.locator("#add-decision-alternative").click();
	await form.locator('[name="alternativeTitle"]').nth(1).fill("Persisted local fixture");
	await firstAlternative.fill("Edited local fixture");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/architecture/decisions") && response.request().method() === "POST");
	await form.getByRole("button", { name: "Save private draft" }).click();
	const created = await createResponse;
	expect(created.status()).toBe(201);
	const decisionId = (await created.json()).id as string;
	await expect(page.locator("#decision-detail")).toContainText("Acceptance architecture lifecycle");
	const privateDetail = await page.evaluate(async id => (await fetch(`/api/architecture/decisions/${encodeURIComponent(id)}`)).json(), decisionId);
	expect(privateDetail.decision.visibility).toBe("private");
	expect(privateDetail.decision.alternatives.map((item: { name: string }) => item.name)).toEqual(["Edited local fixture", "Persisted local fixture"]);
	const editAction = page.locator("#decision-detail details.decision-action").filter({ has: page.locator("form input") }).first();
	await editAction.locator("summary").click();
	await editAction.locator("form input").first().fill("Acceptance architecture lifecycle edited");
	const editResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}`) && response.request().method() === "PATCH");
	await editAction.getByRole("button", { name: "Save private changes" }).click();
	expect((await editResponse).ok()).toBeTruthy();
	const publishAction = page.locator("#decision-detail details.decision-action").filter({ hasText: "Edit private draft" });
	await publishAction.locator("summary").click();
	await page.route(`**/api/architecture/decisions/${decisionId}`, async route => {
		if (route.request().method() !== "GET") return route.continue();
		const response = await route.fetch();
		const payload = await response.json();
		payload.commentSyncEnabled = true;
		await route.fulfill({ response, body: JSON.stringify(payload) });
	});
	page.once("dialog", dialog => dialog.accept());
	const publishResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}`) && response.request().method() === "PATCH");
	await publishAction.getByRole("button", { name: "Publish proposal" }).click();
	expect((await publishResponse).ok()).toBeTruthy();
	await expect(page.locator("#decision-detail .field-help")).toContainText("Link your Discord identity in Account");
	await page.unroute(`**/api/architecture/decisions/${decisionId}`);
	const alternativeAction = page.locator("#decision-detail details.decision-action").filter({ has: page.locator('form input[name="title"]') });
	await alternativeAction.locator("summary").click();
	await alternativeAction.locator('input[name="title"]').fill("Reviewer requested bounded alternative");
	const alternativeResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}/alternatives`) && response.request().method() === "POST");
	await alternativeAction.getByRole("button", { name: "Add alternative" }).click();
	expect((await alternativeResponse).status()).toBe(201);
	const commentAction = page.locator("#decision-detail details.decision-action").filter({ has: page.locator('form textarea[name="body"]') });
	await commentAction.locator("summary").click();
	await commentAction.locator('textarea[name="body"]').fill("The bounded local fixture meets the public contract.");
	const commentResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}/comments`) && response.request().method() === "POST");
	await commentAction.getByRole("button").click();
	expect((await commentResponse).ok()).toBeTruthy();

	await page.context().clearCookies();
	await useFixtureSession(page, "ARCH_REVIEWER");
	await page.goto("/architecture.html", { waitUntil: "domcontentloaded" });
	await expect.poll(async () => page.evaluate(async () => (await fetch("/api/me", { cache: "no-store" })).json())).toMatchObject({ authenticated: true, githubLogin: "acceptance-architecture-reviewer", capabilities: expect.arrayContaining(["maintain"]) });
	await page.locator("#show-decisions").evaluate((element: HTMLElement) => element.click());
	await expect(page.locator("#decision-list")).toContainText("Acceptance architecture lifecycle edited");
	await page.locator("#decision-list").getByRole("button").filter({ hasText: "Acceptance architecture lifecycle edited" }).evaluate((element: HTMLElement) => element.click());
	await expect(page.locator("#decision-detail")).toContainText("The bounded local fixture meets the public contract.");
	const approveAction = page.locator("#decision-detail details.decision-action").filter({ has: page.locator('select[name="alternativeId"]') });
	await approveAction.locator("summary").filter({ hasText: /approve reviewed proposal/i }).click();
	await approveAction.locator('textarea[name="conclusion"]').fill("Approved after independent review of the rendered proposal.");
	await approveAction.locator("details.advanced-change-editor > summary").click();
	await approveAction.locator('textarea[name="changes"]').fill(JSON.stringify({ elements: [{ op: "add", element: { id: "acceptance-architecture-element", name: "Acceptance architecture element", type: "component", parentId: "cli-container", description: "Persisted by rendered acceptance." } }], relationships: [{ op: "add", relationship: { id: "acceptance-architecture-relationship", sourceId: "scheduler", targetId: "acceptance-architecture-element", kind: "structural", purpose: "Acceptance task relationship", meaning: "Scheduler coordinates the acceptance element." } }] }));
	const approval = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}/approve`) && response.request().method() === "POST");
	await approveAction.getByRole("button", { name: /approve/i }).click({ timeout: 5000 });
	expect((await approval).ok()).toBeTruthy();
	const applyResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}/apply`) && response.request().method() === "POST");
	await page.getByRole("button", { name: "Apply approved changes" }).click();
	expect((await applyResponse).ok()).toBeTruthy();
	const model = await page.evaluate(async () => (await fetch("/api/architecture/model", { cache: "no-store" })).json());
	expect(model.elements.some((item: { id: string }) => item.id === "acceptance-architecture-element")).toBe(true);
	expect(model.relationships.some((item: { id: string }) => item.id === "acceptance-architecture-relationship")).toBe(true);
	const createTaskAction = page.locator("#decision-detail details.decision-action").filter({ has: page.locator('form input[name="title"]') }).last();
	await createTaskAction.locator("summary").click();
	const taskResponse = page.waitForResponse(response => response.url().endsWith(`/api/architecture/decisions/${decisionId}/task`) && response.request().method() === "POST");
	await createTaskAction.getByRole("button", { name: /create task/i }).click();
	expect((await taskResponse).status()).toBe(201);
	const finalDetail = await page.evaluate(async id => (await fetch(`/api/architecture/decisions/${encodeURIComponent(id)}`)).json(), decisionId);
	expect(finalDetail.decision.appliedAt).toBeTruthy();
	expect(finalDetail.decision.tasks).toHaveLength(1);
	const history = await page.evaluate(async id => (await fetch(`/api/architecture/decisions/${encodeURIComponent(id)}/history`)).json(), decisionId);
	expect(history.history.map((item: { operation: string }) => item.operation)).toEqual(expect.arrayContaining(["created_private_draft", "alternative_added", "approved"]));
	expect(finalDetail.decision.appliedAt).toBeTruthy();
	await page.context().clearCookies();
	await page.goto("/architecture.html");
	const publicDecisions = await page.evaluate(async () => (await fetch("/api/architecture/decisions")).json());
	expect(JSON.stringify(publicDecisions)).toContain("Acceptance architecture lifecycle edited");
});

test("maintainer imports roadmap catalog and persists requirement state, evidence, and task association", async ({ page }) => {
	test.setTimeout(45_000);
	await useFixtureSession(page, "MAINTAINER");
	await page.goto("/");
	await page.locator(".account-menu > summary").click();
	await page.locator("#admin-nav").click();
	await page.locator("#admin-tab-settings").click();
	const file = page.locator("#roadmap-catalog-file");
	await file.setInputFiles("test/fixtures/feature-roadmap-import.json");
	const validImport = page.waitForResponse(response => response.url().endsWith("/api/admin/roadmap/import") && response.request().method() === "POST");
	await page.locator("#catalog-import-button").click();
	expect((await validImport).ok()).toBeTruthy();
	await expect(page.locator("#catalog-import-status")).toContainText(/current|imported/i);
	await file.setInputFiles({ name: "incompatible-catalog.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ schemaVersion: 999, catalogVersion: "incompatible" })) });
	const invalidImport = page.waitForResponse(response => response.url().endsWith("/api/admin/roadmap/import") && response.request().method() === "POST");
	await page.locator("#catalog-import-button").click();
	expect((await invalidImport).status()).toBeGreaterThanOrEqual(400);
	await expect(page.locator("#catalog-import-status")).toContainText(/check the highlighted fields/i);

	await page.goto("/roadmap.html");
	await expect.poll(async () => page.evaluate(async () => {
		const data = await (await fetch("/api/roadmap/features?category=networking&milestone=foundation&q=testing.roadmap-import", { cache: "no-store" })).json();
		return data.features.some((item: { id: string }) => item.id === "testing.roadmap-import");
	})).toBe(true);
	await page.locator("#roadmap-search").fill("testing.roadmap-import");
	const featureLink = page.locator("#roadmap-search-list a").filter({ hasText: "testing.roadmap-import" });
	await expect(featureLink).toBeVisible();
	await featureLink.click();
	const feature = page.locator('[id="feature-testing.roadmap-import"]');
	await expect(feature.locator(".feature-admin-controls")).toBeVisible();
	const stateForm = feature.locator(".feature-state-form");
	await stateForm.locator('[name="state"]').selectOption("testing");
	await stateForm.locator('[name="reason"]').fill("Browser acceptance verifies saved requirement state.");
	const stateResponse = page.waitForResponse(response => response.url().endsWith("/api/admin/roadmap/features/testing.roadmap-import") && response.request().method() === "PATCH");
	await stateForm.getByRole("button").click();
	expect((await stateResponse).ok()).toBeTruthy();
	await expect(stateForm).not.toHaveAttribute("aria-busy", "true");
	await expect(page.locator("#roadmap-notice")).toContainText(/updated/i);
	const evidenceForm = feature.locator(".feature-evidence-form");
	await evidenceForm.locator('[name="url"]').fill("https://example.com/acceptance-evidence");
	await expect(evidenceForm.locator('[name="url"]')).toHaveValue("https://example.com/acceptance-evidence");
	await evidenceForm.locator('[name="label"]').fill("Rendered acceptance evidence");
	await expect(evidenceForm.locator('[name="label"]')).toHaveValue("Rendered acceptance evidence");
	await evidenceForm.locator('[name="description"]').fill("Synthetic evidence link created through the Roadmap UI.");
	await expect(evidenceForm.locator('[name="description"]')).toHaveValue("Synthetic evidence link created through the Roadmap UI.");
	const invalidEvidenceFields = await evidenceForm.evaluate((form: HTMLFormElement) => [...form.elements].filter((field): field is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement).filter(field => !field.checkValidity()).map(field => ({ name: field.name, value: field.value, validationMessage: field.validationMessage })));
	expect(invalidEvidenceFields).toEqual([]);
	const evidenceResponse = page.waitForResponse(response => response.url().includes("/api/admin/roadmap/features/testing.roadmap-import/evidence") && response.request().method() === "POST");
	await evidenceForm.getByRole("button").click();
	expect((await evidenceResponse).ok()).toBeTruthy();
	await expect(evidenceForm).not.toHaveAttribute("aria-busy", "true");
	await expect(page.locator("#roadmap-notice")).toContainText(/evidence added/i);
	const taskForm = feature.locator(".feature-task-form");
	await taskForm.locator('[name="taskId"]').fill("acceptance-task-main");
	const linkResponse = page.waitForResponse(response => response.url().endsWith("/api/admin/roadmap/features/testing.roadmap-import/tasks") && response.request().method() === "POST");
	await taskForm.getByRole("button").click();
	expect((await linkResponse).ok()).toBeTruthy();
	await expect(taskForm).not.toHaveAttribute("aria-busy", "true");
	await expect(page.locator("#roadmap-notice")).toContainText(/task linked/i);
	await page.reload();
	const persisted = await page.evaluate(async () => (await fetch("/api/roadmap/features?category=networking&milestone=foundation&q=testing.roadmap-import", { cache: "no-store" })).json());
	const saved = persisted.features.find((item: { id: string }) => item.id === "testing.roadmap-import");
	expect(saved.state).toBe("testing");
	expect(saved.evidence.some((item: { label: string }) => item.label === "Rendered acceptance evidence")).toBe(true);
	expect(saved.tasks.some((item: { id: string }) => item.id === "acceptance-task-main")).toBe(true);
	await expect(page.locator('[id="feature-testing.roadmap-import"]')).toContainText("Rendered acceptance evidence");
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
	expect(submission.body.result.isError, JSON.stringify(submission.body.result)).not.toBe(true);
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
	await page.getByRole("link", { name: /view contribution history/i }).click();
	await expect(page).toHaveURL(/#contribution-history$/);
	await expect(page.locator("#contribution-page-list")).toContainText("Acceptance prerequisite task");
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
