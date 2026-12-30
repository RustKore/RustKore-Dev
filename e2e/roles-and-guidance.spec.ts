import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

async function capturePr87(page: Page, name: string) {
	const directory = resolve("artifacts/pr87-captures");
	mkdirSync(directory, { recursive: true });
	await page.screenshot({ path: resolve(directory, name), fullPage: true });
}

async function useFixtureSession(page: Page, role: "COLLAB_ACCOUNT" | "COLLAB_ARCH" | "COLLAB_MCP" | "MAINTAINER" | "RELEASE" | "ARCH_REVIEWER" | "ADMIN" | "ONBOARDING") {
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
	await expect(page.locator("#onboarding-next-title")).toHaveText("Configure a compatible client");
	await capturePr87(page, "account-authenticated.png");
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
	await expect(page.locator("#onboarding-next-title")).toHaveText("Configure a compatible client");
	const createdPayload = await created.json() as { token: string };
	const firstToken = createdPayload.token;
	expect(typeof firstToken === "string" && firstToken.startsWith("rk_")).toBe(true);
	await expect.poll(async () => (await page.locator(".new-token-value").textContent()) === firstToken).toBe(true);
	expect((await mcpCall(page, firstToken, "tools/list")).status).toBe(200);
	const rotateResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+\/rotate$/.test(response.url()));
	const createdCredential = page.locator("#token-list .token-row").filter({ hasText: "browser acceptance client" });
	await createdCredential.getByRole("button", { name: "Rotate" }).click();
	await page.locator("dialog.app-dialog").getByRole("button", { name: "Rotate credential" }).click();
	const rotated = await rotateResponse;
	expect(rotated.status()).toBe(201);
	const rotatedCredential = await rotated.json() as { token: string };
	const rotatedToken = rotatedCredential.token;
	expect(typeof rotatedToken === "string" && rotatedToken.startsWith("rk_") && rotatedToken !== firstToken).toBe(true);
	await expect.poll(async () => (await page.locator(".new-token-value").textContent()) === rotatedToken).toBe(true);
	expect((await mcpCall(page, firstToken, "tools/list")).status).toBe(401);
	expect((await mcpCall(page, rotatedToken, "tools/list")).status).toBe(200);
	const revokeResponse = page.waitForResponse(response => /\/api\/tokens\/[^/]+$/.test(response.url()) && response.request().method() === "DELETE");
	await page.locator("#token-list .token-row").filter({ hasText: "browser acceptance client" }).getByRole("button", { name: "Revoke" }).click();
	expect((await revokeResponse).ok()).toBeTruthy();
	expect((await mcpCall(page, rotatedToken, "tools/list")).status).toBe(401);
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
	await page.locator(".account-menu > summary").click();
	await capturePr87(page, "administration-authenticated.png");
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
	await expect(releasePage.getByRole("heading", { level: 1 })).toHaveText("Roadmap");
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
	const unauthorizedAdminLink = await browser.newPage();
	await useFixtureSession(unauthorizedAdminLink, "RELEASE");
	await unauthorizedAdminLink.goto("/#administration");
	await expect(unauthorizedAdminLink.locator("#administration")).toBeHidden();
	await expect(unauthorizedAdminLink.locator("#account")).toBeVisible();
	await expect(unauthorizedAdminLink).toHaveURL(/#account$/);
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

test("Roadmap search loads later result pages without duplicating the first page", async ({ page }) => {
	const features = Array.from({ length: 30 }, (_, index) => ({
		id: `acceptance.cursor-${String(index + 1).padStart(2, "0")}`,
		title: `Cursor regression ${index + 1}`,
		description: "cursor-regression searchable catalog entry",
		categoryId: "networking",
		category: "Networking",
		milestoneId: "foundation",
		milestone: "Foundation",
		state: "planned",
		acceptanceCriteria: [],
		tasks: [],
		evidence: [],
	}));
	await page.route(url => url.pathname === "/api/roadmap/features" && url.searchParams.get("limit") === "100", route => route.fulfill({ json: { features, nextCursor: null } }));
	await page.goto("/roadmap.html");
	await page.locator("#roadmap-search").fill("cursor-regression");
	await expect(page.locator("#roadmap-search-list li")).toHaveCount(25);
	await page.locator("#roadmap-search-more").click();
	await expect(page.locator("#roadmap-search-list li")).toHaveCount(30);
	await expect(page.locator("#roadmap-search-list")).toContainText("acceptance.cursor-30");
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

if (process.env.RK_ACCEPTANCE_MVP_DECISIONS_FILE) test("local MVP v1.2 projection preserves 57 decisions, 72 closure units, and existing approvals", async ({ page }) => {
	await useFixtureSession(page, "COLLAB_ARCH");
	await page.goto("/architecture.html");
	const collaboratorIndex = await page.evaluate(async () => { const response = await fetch("/api/architecture/questions", { cache: "no-store" }); return { status: response.status, data: await response.json() }; });
	expect(collaboratorIndex.status, JSON.stringify(collaboratorIndex.data)).toBe(200);
	expect(collaboratorIndex.data.questions.some((question: { id: string }) => question.id === "D11")).toBe(false);
	await page.context().clearCookies();
	await useFixtureSession(page, "ARCH_REVIEWER");
	await page.goto("/architecture.html");
	await page.getByRole("tab", { name: "Decisions" }).click();
	await page.setViewportSize({ width: 1470, height: 900 });
	await expect(page.locator("#question-total")).toHaveText("57");
	await expect(page.locator("#closure-total")).toHaveText("72");
	await expect(page.locator("#closure-approved")).toHaveText("7");
	await expect(page.locator("#closure-pending")).toHaveText("65");
	await page.locator("#question-search").fill("D11");
	const decision = page.locator(".question-row").filter({ hasText: "D11" });
	await expect(decision).toBeVisible();
	await decision.click();
	await expect(page.locator("#question-detail")).toContainText("Perfil inicial rAthena");
	await capturePr87(page, "decisions-authenticated-desktop.png");
	await page.setViewportSize({ width: 390, height: 844 });
	await page.locator("#questions-back").click();
	await expect(page.locator("#question-search")).toBeVisible();
	await page.locator("#question-search").fill("");
	await page.locator("#question-D11").click();
	await expect(page.locator("#question-detail")).toBeVisible();
	await capturePr87(page, "decisions-authenticated-mobile.png");
});

test("Architecture keeps C4 central and records questions linked to Discord", async ({ page }) => {
	test.setTimeout(30_000);
	const questionTitle = `Acceptance architecture question ${test.info().repeatEachIndex + 1}`;
	const questionResponses: Array<{ status: number; permissions?: unknown; error?: string }> = [];
	page.on("response", async response => {
		if (!response.url().endsWith("/api/architecture/questions")) return;
		try {
			const body = await response.json();
			questionResponses.push({ status: response.status(), permissions: body.permissions, error: body.error });
		} catch {
			questionResponses.push({ status: response.status() });
		}
	});
	await useFixtureSession(page, "MAINTAINER");
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/architecture.html");
	await expect(page.locator("#tab-c1")).toBeVisible();
	await expect(page.locator("#tab-c2")).toBeVisible();
	await expect(page.locator("#tab-c3")).toBeVisible();
	await page.locator("#tab-c2").click(); await expect(page.locator("#tab-c2")).toHaveAttribute("aria-selected", "true");
	await page.locator("#tab-c3").click(); await expect(page.locator("#tab-c3")).toHaveAttribute("aria-selected", "true");
	await capturePr87(page, "architecture-c4-mobile.png");
	await expect(page.locator("#show-decisions")).toBeHidden();
	await expect(page.locator("#decisions-panel")).toBeHidden();
	expect(await page.evaluate(async () => fetch("/api/architecture/decisions").then(response => response.status))).toBe(410);
	const questionResponse = await page.request.get("/api/architecture/questions");
	expect(questionResponse.status()).toBe(200);
	expect((await questionResponse.json()).permissions.maintain, "maintainer fixture should retain public question editing permission").toBe(true);
	await page.locator("#architecture-view-decisions").click();
	await expect(page.locator("#architecture-view-decisions")).toHaveAttribute("aria-selected", "true");
	await expect(page.locator("#add-question"), `question API responses: ${JSON.stringify(questionResponses)}`).toBeVisible();
	await page.locator("#add-question").click();
	const form = page.locator("#question-form");
	await form.locator('[name="title"]').fill(questionTitle);
	await form.locator('[name="description"]').fill("A concise question maintained outside the platform discussion workflow.");
	await form.locator('[name="publicationTitle"]').fill(questionTitle);
	await form.locator('[name="publicationQuestion"]').fill("How should this architecture question be discussed?");
	await form.locator('[name="publicationDiscussion"]').fill("Share evidence and trade-offs that help answer this question.");
	await form.locator('[name="publicationPtTitle"]').fill(questionTitle);
	await form.locator('[name="publicationPtQuestion"]').fill("Como esta questão arquitetural deve ser discutida?");
	await form.locator('[name="publicationPtDiscussion"]').fill("Compartilhe evidências e trade-offs que ajudem a responder a esta questão.");
	await form.locator('[name="authorizationReference"]').fill("Approved for the local acceptance fixture");
	await form.locator('[name="primaryTheme"]').selectOption("ai_runtime");
	await form.locator('[name="discordTopicUrl"]').fill("https://discord.com/channels/1578496950393639105/1580297512810717385");
	await form.locator('[name="componentIds"]').fill("scheduler");
	await form.locator('[name="taskIds"]').fill("");
	const createResponse = page.waitForResponse(response => response.url().endsWith("/api/architecture/questions") && response.request().method() === "POST");
	await form.getByRole("button", { name: "Save" }).click();
	expect((await createResponse).status()).toBe(201);
	const row = page.locator(".question-row").filter({ hasText: questionTitle });
	await expect(row).toContainText("Scheduler");
	await row.click();
	const detail = page.locator("#question-detail");
	await expect(detail).toContainText("Scheduler");
	await expect(detail.locator('a[href^="https://discord.com/channels/"]')).toBeVisible();
	await detail.getByRole("button", { name: "Edit" }).click();
	await form.locator('[name="state"]').selectOption("closed");
	await form.locator('[name="conclusion"]').fill("Recorded manually after the Discord discussion.");
	const updateResponse = page.waitForResponse(response => /\/api\/architecture\/questions\//.test(response.url()) && response.request().method() === "PATCH");
	const invalidFormFields = await form.evaluate(formElement => [...(formElement as HTMLFormElement).elements].filter((field): field is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement).filter(field => !field.checkValidity()).map(field => ({ name: field.name, value: field.value, required: field.required })));
	expect(invalidFormFields, "question edit form must be valid before PATCH").toEqual([]);
	await form.getByRole("button", { name: "Save" }).click();
	expect((await updateResponse).status()).toBe(200);
	await expect(detail).toContainText("Recorded manually after the Discord discussion.");
	const questionId = (await row.getAttribute("id"))?.replace(/^question-/, "");
	expect(questionId).toBeTruthy();
	await page.goto(`/architecture.html#question=${encodeURIComponent(questionId!)}`);
	await expect(page.locator("#question-detail")).toContainText(questionTitle);
	await expect(page.locator("#question-detail")).toContainText("Recorded manually after the Discord discussion.");
	await page.locator("#question-detail").getByRole("button", { name: "Scheduler" }).click();
	await expect(page.locator("body")).toHaveAttribute("data-architecture-view", "map");
	await expect(page.locator("#architecture-view-map")).toHaveAttribute("aria-selected", "true");
	await expect(page.locator("#details-panel")).toContainText("Scheduler");
	await page.locator("#language-select").selectOption("pt-BR");
	await expect(page.locator("#questions-title")).toHaveText("Questões arquiteturais");
	await expect(detail).toContainText("Encerrada");
	await page.goto("/");
	await expect(page.locator("#community")).toBeVisible();
	await expect(page.locator("#community")).toContainText("Você não precisa ser desenvolvedor nem usar um agente de IA para contribuir.");
	await expect(page.locator('#community a[href*="discord.com/channels/"]')).toHaveCount(0);
	await expect(page.locator('#community a[href="https://github.com/RustKore/RustKore/issues"]')).toBeVisible();
	await expect(page.locator('#community a[href="https://github.com/RustKore/RustKore-Dev/issues"]')).toBeVisible();
	const communityCardRects = await page.locator(".community-path").evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right }; }));
	expect(communityCardRects).toHaveLength(3); expect(communityCardRects.every(rect => rect.left >= 0 && rect.right <= 390)).toBe(true);
});

test("Architecture account-context refresh preserves maintainer drafts after a language change", async ({ page }) => {
	await useFixtureSession(page, "MAINTAINER");
	await page.goto("/architecture.html");
	await expect(page.locator("body")).toHaveAttribute("data-architecture-load-state", "ready");
	await expect(page.locator("#new-element")).toBeVisible();
	const detailActions = page.locator("#details-panel details.detail-actions");
	await detailActions.locator("summary").click();
	const evidence = page.locator('#details-panel form[data-ui-form-state-key^="architecture:element-evidence:"]');
	const linkedWork = page.locator('#details-panel form[data-ui-form-state-key^="architecture:element-work:"]');
	await expect(evidence).toBeVisible();
	await expect(linkedWork).toBeVisible();
	await evidence.locator('[name="label"]').fill("Unsaved language-change evidence");
	await evidence.locator('[name="url"]').fill("https://example.org/unsaved-evidence");
	await linkedWork.locator('[name="taskId"]').fill("unsaved-task-reference");
	await page.evaluate(() => { (window as any).__accountContextUpdate = new Promise<void>(resolve => window.addEventListener("rustkore:accountcontextchange", () => resolve(), { once: true })); });
	await page.locator("#language-select").selectOption("pt-BR");
	await page.evaluate(async () => await (window as any).__accountContextUpdate);
	await page.locator("#details-panel details.detail-actions > summary").click();
	await expect(evidence.locator('[name="label"]')).toHaveValue("Unsaved language-change evidence");
	await expect(evidence.locator('[name="url"]')).toHaveValue("https://example.org/unsaved-evidence");
	await expect(linkedWork.locator('[name="taskId"]')).toHaveValue("unsaved-task-reference");
});

test("maintainer imports roadmap catalog and persists requirement state, evidence, and task association", async ({ page }) => {
	test.setTimeout(90_000);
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
	await expect(stateForm.locator('[name="state"]')).toHaveValue("testing");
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
	const taskId = taskForm.locator('[name="taskId"]');
	await taskId.fill("acceptance-task-main");
	await expect(taskId).toHaveValue("acceptance-task-main");
	expect(await taskId.evaluate((input: HTMLInputElement) => input.checkValidity())).toBe(true);
	const linkResponse = page.waitForResponse(response => response.url().endsWith("/api/admin/roadmap/features/testing.roadmap-import/tasks") && response.request().method() === "POST");
	await taskForm.locator('button[type="submit"]').click();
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
	const review = await mcpCall(page, maintainerToken, "tools/call", { name: "review_task", arguments: { submissionId, decision: "accepted", reviewedCommitSha: commitSha, comment: "Independent deterministic acceptance review." } }, 6);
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
	await page.goto("/#contributors");
	await expect(page.locator("#history-list")).toContainText("Acceptance prerequisite task");
	await page.locator("#community-history-contributions").click();
	await expect(page.locator("#community-contribution-view")).toBeVisible();
	await expect(page.locator("#history-list")).toContainText("Acceptance prerequisite task");
	await page.locator("#community-contribution-view .history-more").click();
	await expect(page).toHaveURL(/#contribution-history$/);
	await expect(page.locator("#contribution-page-list")).toContainText("Acceptance prerequisite task");
});

test("onboarding highlights credential setup only while the local session has no active credential", async ({ page }) => {
	await useFixtureSession(page, "ONBOARDING");
	await page.goto("/#get-started");
	await expect(page.locator("#onboarding-next-title")).toHaveText("Create an MCP credential");
	await expect(page.locator('[data-onboarding-step="credential"]')).toHaveAttribute("aria-current", "step");
	await page.locator("#onboarding-next-link").click();
	await expect(page).toHaveURL(/#account$/);
	await page.locator('#token-form [name="name"]').fill("onboarding acceptance client");
	await page.locator('#token-form [name="scope"]').selectOption("collaborate");
	const response = page.waitForResponse(item => item.url().endsWith("/api/tokens") && item.request().method() === "POST");
	await page.locator('#token-form button[type="submit"]').click();
	expect((await response).status()).toBe(201);
	await expect(page.locator("#onboarding-next-title")).toHaveText("Configure a compatible client");
	await expect(page.locator('[data-onboarding-step="client"]')).toHaveAttribute("aria-current", "step");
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
