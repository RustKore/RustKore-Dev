import { expect, test } from "@playwright/test";

const routes = ["/", "/roadmap", "/architecture"] as const;
const widths = [320, 390, 768, 1280, 1470] as const;

async function waitForPageData(page: import("@playwright/test").Page, route: string) {
	if (route === "/") {
		await expect(page.locator("#home-release-summary")).not.toHaveAttribute("aria-busy", "true");
		await expect(page.locator("#pipeline .progress-line")).toHaveAttribute("aria-valuenow", /\d+/);
	} else if (route === "/roadmap") {
		await expect(page.locator("body")).toHaveAttribute("data-load-state", "ready");
	} else {
		await expect(page.locator("body")).toHaveAttribute("data-architecture-load-state", "ready");
		await expect(page.locator("#diagram-viewport")).not.toHaveAttribute("aria-busy", "true");
	}
}

function maxLayoutShiftSession(entries: { value: number; time: number }[]) {
	let max = 0, sum = 0, start = 0, last = 0;
	for (const entry of entries) {
		if (!start || entry.time - last > 1000 || entry.time - start > 5000) { sum = 0; start = entry.time; }
		sum += entry.value;
		max = Math.max(max, sum);
		last = entry.time;
	}
	return max;
}

async function mockDashboard(context: import("@playwright/test").BrowserContext, delay = 0) {
	await context.route("**/api/dashboard", async route => {
		if (delay) await new Promise(resolve => setTimeout(resolve, delay));
		return route.fulfill({ json: {
			summary: { total: 12, integrated: 4, available: 5, blocked: 1, reserved: 1, inReview: 1, approved: 2, contributors: 3, activeAgents: 1 },
			modules: [], moduleDependencies: [], tasks: [], nextCursor: null, contributors: [], activeAgents: [],
			activeReservationsNextCursor: null, recentIntegrations: [], recentContributions: [],
			integrationHistory: { daily: [], monthly: [] }, recentActivity: [], lastUpdatedAt: 1797541385,
		} });
	});
}

test("page geometry stays within CLS budget across target widths and languages", async ({ browser }) => {
	test.setTimeout(120_000);
	for (const width of widths) {
		for (const locale of ["en", "pt-BR"]) {
			for (const route of routes) {
				const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 } });
				await context.addInitScript(localeValue => {
					localStorage.setItem("rustkore.locale", localeValue);
					window.__layoutShifts = [];
					(window as any).__initialFrames = [];
					let frame = 0;
					const sample = () => {
						if (frame++ >= 18) return;
						const rect = (selector: string) => { const box = document.querySelector(selector)?.getBoundingClientRect(); return box ? [box.top, box.height] : null; };
						(window as any).__initialFrames.push({ time: performance.now(), scrollY: window.scrollY, header: rect(".site-header"), taskHeading: rect("#tasks>.section-heading"), taskAside: rect("#tasks .section-aside-group"), taskToolbar: rect("#tasks .task-list-toolbar"), anchorOffset: getComputedStyle(document.documentElement).getPropertyValue("--site-header-anchor-offset") });
						requestAnimationFrame(sample);
					};
					requestAnimationFrame(sample);
					new PerformanceObserver(list => {
						for (const entry of list.getEntries()) {
							if (entry.entryType === "layout-shift" && !entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime, scrollY:window.scrollY, sources: (entry.sources || []).map(source => ({id:source.node?.id,className:typeof source.node?.className === "string" ? source.node.className : source.node?.tagName,previous:source.previousRect,current:source.currentRect})) });
						}
					}).observe({ type: "layout-shift", buffered: true });
				}, locale);
				const page = await context.newPage();
				await page.goto(route, { waitUntil: "domcontentloaded" });
				await waitForPageData(page, route);
				await page.evaluate(() => document.fonts.ready);
				await page.waitForTimeout(250);
				const result = await page.evaluate(() => {
					const shifts = window.__layoutShifts as { value: number; time: number }[];
					let maxSession = 0, session = 0, last = 0, start = 0;
					for (const entry of shifts) {
						if (!start || entry.time - last > 1000 || entry.time - start > 5000) { session = 0; start = entry.time; }
						session += entry.value; maxSession = Math.max(maxSession, session); last = entry.time;
					}
					const rect = (selector: string) => { const element = document.querySelector<HTMLElement>(selector); if (!element) return null; const box = element.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height, documentTop: box.top + window.scrollY }; };
					return { cls: maxSession, viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, scrollY: window.scrollY, roadmapHero: rect(".roadmap-hero"), milestones: rect("#milestones"), milestoneList: rect("#milestone-list") };
				});
				if (result.cls > 0.02) console.log("layout shift details", route, locale, width, JSON.stringify({ ...result, shifts: await page.evaluate(() => window.__layoutShifts), frames: await page.evaluate(() => (window as any).__initialFrames) }));
				expect(result.cls, `${route}, ${locale}, ${width}px`).toBeLessThanOrEqual(0.02);
				expect(result.document, `horizontal overflow: ${route}, ${locale}, ${width}px`).toBeLessThanOrEqual(result.viewport);
				await context.close();
			}
		}
	}
});

test("Decisions question loading stays stable across viewport, locale, failure, and identity changes", async ({ browser }) => {
	const question = (id: string, title: string) => ({ id, title, description: "A public question used to check stable loading.", state: "open", discordTopicUrl: null, conclusion: null, revision: 1, updatedAt: 1, components: [], tasks: [], contracts: [], blockingTasks: [] });
	const modes = ["delayed", "failed", "session-change"] as const;
	for (const [widthIndex,width] of widths.entries()) {
		for (const [localeIndex,locale] of ["en", "pt-BR"].entries()) {
			const mode = width === 320 ? "failed" : modes[(widthIndex + localeIndex) % modes.length];
			let sessionChanged = false;
				const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1000 } });
				await context.addInitScript(localeValue => {
					localStorage.setItem("rustkore.locale", localeValue);
					(window as any).__questionShifts = [];
					(window as any).__questionPhases = [];
					(window as any).__questionInitialFrames = [];
					let frames = 0;
					const captureFrame = () => {
						if (!document.body) { requestAnimationFrame(captureFrame); return; }
						if (frames++ >= 6) return;
						const map = document.querySelector('#architecture-workspace'), questions = document.querySelector('.architecture-questions');
						const accessNote = document.querySelector('#decisions-access-note');
						const frameRect = (element: Element | null) => { const box = element?.getBoundingClientRect(); return box ? { top: box.top, height: box.height } : null; };
						(window as any).__questionInitialFrames.push({ time: performance.now(), scrollY: window.scrollY, view: document.body.dataset.architectureView, initialView: document.documentElement.dataset.architectureInitialView ?? null, intro: frameRect(document.querySelector('.architecture-heading')), tabs: frameRect(document.querySelector('.architecture-view-tabs')), section: frameRect(questions), mapDisplay: map ? getComputedStyle(map).display : null, questionsDisplay: questions ? getComputedStyle(questions).display : null, accessNoteDisplay: accessNote ? getComputedStyle(accessNote).display : null, accessNoteHidden: accessNote?.hasAttribute('hidden') ?? null });
						requestAnimationFrame(captureFrame);
					};
					requestAnimationFrame(captureFrame);
					new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.entryType === "layout-shift" && !entry.hadRecentInput) (window as any).__questionShifts.push({ value: entry.value, time: entry.startTime, scrollY: window.scrollY, sources: (entry.sources || []).map(source => ({ id: source.node?.id, className: typeof source.node?.className === "string" ? source.node.className : source.node?.tagName, text: source.node?.textContent?.trim().slice(0, 100), previous: source.previousRect, current: source.currentRect })) }); }).observe({ type: "layout-shift", buffered: true });
				}, locale);
				const publicRecord = question("question-stability", "Public question after loading");
				const privateRecord = question("question-stability", "Restricted signed-in question");
				await context.route("**/api/architecture/questions", async route => {
					if (mode === "failed") return route.fulfill({ status: 503, json: { error: "fixture failure" } });
					if (mode === "delayed") await new Promise(resolve => setTimeout(resolve, 150));
					if (mode === "session-change" && !sessionChanged) return route.fulfill({ json: { questions: [privateRecord], permissions: { maintain: true, review: true } } });
					if (mode === "session-change") await new Promise(resolve => setTimeout(resolve, 150));
					return route.fulfill({ json: { questions: [publicRecord], permissions: { maintain: false, review: false } } });
				});
				const page = await context.newPage();
				await page.goto(`/architecture.html?view=decisions#question=${publicRecord.id}`, { waitUntil: "domcontentloaded" });
				const capturePhase = async (name: string) => page.evaluate(name => {
					const rect = (selector: string) => { const node = document.querySelector<HTMLElement>(selector); if (!node) return null; const box = node.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height, display: getComputedStyle(node).display, text: node.innerText?.slice(0, 120) }; };
					(window as any).__questionPhases.push({ name, time: performance.now(), scrollY: window.scrollY, viewport: { width: innerWidth, height: innerHeight }, document: { height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth }, fontStatus: document.fonts.status, header: rect('.site-header'), architectureIntro: rect('.architecture-heading'), architectureActions: rect('.architecture-heading-actions'), viewTabs: rect('.architecture-view-tabs'), accessNote: rect('#decisions-access-note'), section: rect('.architecture-questions'), workspace: rect('#question-workspace'), status: rect('#question-results-status'), list: rect('#questions-list'), detail: rect('#question-detail'), error: rect('.question-load-error'), retry: rect('.question-load-error + button') });
				}, name);
				await capturePhase('domcontentloaded');
				await expect(page.locator(".architecture-questions")).toBeVisible();
				if (mode === "failed") {
					await expect(page.locator(".question-load-error")).toBeVisible();
				} else if (mode === "session-change") {
					await expect(page.locator("#question-detail h2")).toHaveText(privateRecord.title);
					sessionChanged = true;
					await page.evaluate(() => window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { session: null } })));
					await expect(page.getByText(privateRecord.title, { exact: true })).toHaveCount(0);
					await expect(page.locator("#question-detail h2")).toHaveText(publicRecord.title);
					await expect(page.locator("#add-question")).toBeHidden();
				} else {
					await expect(page.locator("#question-detail h2")).toHaveText(publicRecord.title);
				}
				await capturePhase(mode === 'failed' ? 'api-503-rendered' : 'questions-rendered');
				await page.evaluate(() => document.fonts.ready);
				await capturePhase('fonts-ready');
				await page.waitForTimeout(250);
				await capturePhase('settled');
				const geometry = await page.evaluate(() => { const entries = (window as any).__questionShifts as { value: number; time: number }[]; let cls = 0, session = 0, start = 0, last = 0; for (const entry of entries) { if (!start || entry.time - last > 1000 || entry.time - start > 5000) { session = 0; start = entry.time; } session += entry.value; cls = Math.max(cls, session); last = entry.time; } return { cls, viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, shifts: entries, phases: (window as any).__questionPhases, initialFrames: (window as any).__questionInitialFrames }; });
				if (mode === 'failed' && width === 320) console.log(`targeted 503 layout diagnostic (${locale})`, JSON.stringify(geometry));
				if (mode !== "session-change") expect(geometry.cls, `${mode}, ${locale}, ${width}px; layout diagnostics: ${JSON.stringify(geometry)}`).toBeLessThanOrEqual(0.02);
				expect(geometry.initialFrames.length, 'initial view should be sampled before layout settles').toBeGreaterThan(0);
				expect(geometry.initialFrames[0]?.initialView, `decision deeplink must be identified before first paint: ${JSON.stringify(geometry.initialFrames)}`).toBe('decisions');
				expect(geometry.initialFrames.every(frame => frame.mapDisplay !== 'grid' && frame.questionsDisplay !== 'none'), `decision links must keep the question view visible without painting the map: ${JSON.stringify(geometry.initialFrames)}`).toBe(true);
				expect(geometry.document, `horizontal overflow: ${mode}, ${locale}, ${width}px; layout diagnostics: ${JSON.stringify(geometry)}`).toBeLessThanOrEqual(geometry.viewport);
				await context.close();
		}
	}
});

test("desktop header reservations fit at widths just above the tablet breakpoint", async ({ browser }) => {
	for (const width of [1101, 1150, 1199]) {
		for (const locale of ["en", "pt-BR"]) {
			for (const route of ["/", "/roadmap", "/architecture"]) {
				const page = await browser.newPage({ viewport: { width, height: 900 } });
				await page.addInitScript(localeValue => localStorage.setItem("rustkore.locale", localeValue), locale);
				await page.goto(route, { waitUntil: "domcontentloaded" });
				await expect(page.locator("#language-select")).toHaveValue(locale);
				await page.evaluate(() => document.fonts.ready);
				const geometry = await page.evaluate(() => ({
					viewport: document.documentElement.clientWidth,
					document: document.documentElement.scrollWidth,
					header: document.querySelector(".site-header")?.scrollWidth ?? 0,
					headerClient: document.querySelector(".site-header")?.clientWidth ?? 0,
				}));
				expect(geometry.header, `${route}, ${locale}, ${width}px header`).toBeLessThanOrEqual(geometry.headerClient);
				expect(geometry.document, `${route}, ${locale}, ${width}px document`).toBeLessThanOrEqual(geometry.viewport);
				await page.close();
			}
		}
	}
});

test("reserved page geometry stays stable while public APIs are delayed", async ({ browser }) => {
	for (const width of [390, 1280]) {
		for (const locale of ["en", "pt-BR"]) {
			for (const route of routes) {
				const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
				await mockDashboard(context, 450);
				await context.addInitScript(localeValue => {
					localStorage.setItem("rustkore.locale", localeValue);
					window.__layoutShifts = [];
					(window as any).__frames = [];
					let frame = 0;
					const sample = () => { if (frame++ < 24) { const rect = (selector: string) => { const r=document.querySelector(selector)?.getBoundingClientRect(); return r ? [r.top,r.height] : null; }; (window as any).__frames.push({time:performance.now(),header:rect(".site-header"),main:rect("main"),task:rect("#tasks"),heading:rect("#tasks>.section-heading"),toolbar:rect(".task-list-toolbar")}); requestAnimationFrame(sample); } };
					requestAnimationFrame(sample);
					new PerformanceObserver(list => {
						for (const entry of list.getEntries()) {
							if (entry.entryType === "layout-shift" && !entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime });
						}
					}).observe({ type: "layout-shift", buffered: true });
				}, locale);
				await context.route("**/api/roadmap*", async routeRequest => {
					await new Promise(resolve => setTimeout(resolve, 450));
					await routeRequest.continue();
				});
				await context.route("**/api/architecture/model", async routeRequest => {
					await new Promise(resolve => setTimeout(resolve, 450));
					await routeRequest.continue();
				});
				const page = await context.newPage();
				await page.goto(route, { waitUntil: "domcontentloaded" });
				await waitForPageData(page, route);
				await page.evaluate(() => document.fonts.ready);
				await page.waitForTimeout(100);
				const result = await page.evaluate(() => {
					const shifts = window.__layoutShifts as { value: number; time: number }[];
					let maxSession = 0, session = 0, last = 0, start = 0;
					for (const entry of shifts) {
						if (!start || entry.time - last > 1000 || entry.time - start > 5000) { session = 0; start = entry.time; }
						session += entry.value; maxSession = Math.max(maxSession, session); last = entry.time;
					}
					return { cls: maxSession, width: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth };
				});
				expect(result.cls, `delayed API: ${route}, ${locale}, ${width}px`).toBeLessThanOrEqual(0.02);
				expect(result.documentWidth, `horizontal overflow: ${route}, ${locale}, ${width}px`).toBeLessThanOrEqual(result.width);
				await context.close();
			}
		}
	}
});

test("session header remains neutral until the session request resolves", async ({ page }) => {
	let release!: () => void;
	const gate = new Promise<void>(resolve => { release = resolve; });
	await page.route("**/api/me", async route => {
		await gate;
		await route.fulfill({ json: { authenticated: true, githubLogin: "visual-fixture", capabilities: [], csrfToken: "fixture" } });
	});
	await page.goto("/architecture", { waitUntil: "domcontentloaded" });
	await expect(page.locator(".account-menu")).toHaveAttribute("aria-busy", "true");
	await expect(page.locator("#account-label")).toBeHidden();
	await expect(page.locator("#login-link")).toBeHidden();
	release();
	await expect(page.locator("#account-label")).toHaveText("@visual-fixture");
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#logout-button")).toBeVisible();
});

test("account menu exposes an accessible retry after session lookup fails", async ({ page }) => {
	let sessionRequests = 0;
	await page.route("**/api/me", route => {
		sessionRequests += 1;
		if (sessionRequests === 1) return route.abort("failed");
		return route.fulfill({ json: { authenticated: true, githubLogin: "recovered-member", capabilities: [], csrfToken: "fixture" } });
	});
	await page.goto("/roadmap");
	const menu = page.locator(".account-menu");
	await expect(menu).toHaveAttribute("data-session-state", "unavailable");
	await expect(page.locator("#account-label")).toHaveText("Account unavailable");
	await page.locator(".account-menu > summary").click();
	await expect(page.locator("#account-session-error")).toBeVisible();
	await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
	await page.getByRole("button", { name: "Retry" }).click();
	await expect(menu).toHaveAttribute("data-session-state", "ready");
	await expect(page.locator("#account-label")).toHaveText("@recovered-member");
	await expect(page.locator("#account-nav")).toBeVisible();
	expect(sessionRequests).toBe(2);
});

test("Architecture session retry restores the CSRF credential for editing", async ({ page }) => {
	const sessionToken = process.env.RK_ACCEPTANCE_MAINTAINER_SESSION;
	const csrfToken = process.env.RK_ACCEPTANCE_MAINTAINER_CSRF;
	if (!sessionToken || !csrfToken) test.skip(true, "Acceptance maintainer fixture is required");
	await page.context().addCookies([{ name: "rk_session", value: sessionToken, url: process.env.RK_ACCEPTANCE_BASE_URL! }]);
	let sessionRequests = 0, postedCsrf = "", logoutCsrf = "";
	let releaseModel!: () => void, delayedModelPending = true;
	const modelGate = new Promise<void>(resolve => { releaseModel = resolve; });
	await page.route("**/api/architecture/model", async route => {
		if (delayedModelPending) { delayedModelPending = false; await modelGate; }
		return route.continue();
	});
	await page.route("**/api/me", route => {
		sessionRequests += 1;
		if (sessionRequests === 1) return route.abort("failed");
		return route.fulfill({ json: { authenticated: true, githubLogin: "fixture-maintainer", collaboratorId: "fixture-maintainer", capabilities: ["maintain"], csrfToken } });
	});
	await page.route("**/api/architecture/elements", route => {
		if (route.request().method() !== "POST") return route.continue();
		postedCsrf = route.request().headers()["x-csrf-token"] || "";
		return route.fulfill({ json: { id: "recovered-session-element" } });
	});
	await page.route("**/api/logout", route => {
		logoutCsrf = route.request().headers()["x-csrf-token"] || "";
		return route.fulfill({ status: 204, body: "" });
	});
	await page.goto("/architecture");
	const menu = page.locator(".account-menu");
	await expect(menu).toHaveAttribute("data-session-state", "unavailable");
	await expect(page.locator("#new-element")).toBeHidden();
	await page.locator(".account-menu > summary").click();
	await page.getByRole("button", { name: "Retry" }).click();
	await expect(menu).toHaveAttribute("data-session-state", "ready");
	releaseModel();
	await expect(page.locator("#architecture-tree .tree-item").first()).toBeVisible();
	await expect(page.locator("#new-element")).toBeVisible();
	await page.locator(".account-menu > summary").click();
	await page.locator("#new-element").click();
	await page.locator('#element-form [name="name"]').fill("Recovery fixture component");
	await page.locator('#element-form [name="description"]').fill("Verifies recovered architecture credentials.");
	await page.locator('#element-form [type="submit"]').click();
	await expect.poll(() => postedCsrf).toBe(csrfToken);
	await page.locator(".account-menu > summary").click();
	await page.locator("#logout-button").click();
	await expect.poll(() => logoutCsrf).toBe(csrfToken);
});

test("Architecture keeps mutation controls hidden until delayed session credentials arrive", async ({ page }) => {
	const sessionToken = process.env.RK_ACCEPTANCE_MAINTAINER_SESSION;
	const csrfToken = process.env.RK_ACCEPTANCE_MAINTAINER_CSRF;
	if (!sessionToken || !csrfToken) test.skip(true, "Acceptance maintainer fixture is required");
	await page.context().addCookies([{ name: "rk_session", value: sessionToken, url: process.env.RK_ACCEPTANCE_BASE_URL! }]);
	let release!: () => void;
	const sessionGate = new Promise<void>(resolve => { release = resolve; });
	await page.route("**/api/me", async route => {
		await sessionGate;
		return route.fulfill({ json: { authenticated: true, githubLogin: "fixture-maintainer", collaboratorId: "fixture-maintainer", capabilities: ["maintain"], csrfToken } });
	});
	await page.goto("/architecture");
	await expect(page.locator("#architecture-tree .tree-item").first()).toBeVisible();
	await expect(page.locator(".account-menu")).toHaveAttribute("aria-busy", "true");
	await expect(page.locator("#new-element")).toBeHidden();
	release();
	await expect(page.locator("#new-element")).toBeVisible();
	await expect(page.locator("#new-relationship")).toBeVisible();
});

test("Roadmap rebuilds release controls after account session recovery", async ({ page }) => {
	const sessionToken = process.env.RK_ACCEPTANCE_RELEASE_SESSION;
	const csrfToken = process.env.RK_ACCEPTANCE_RELEASE_CSRF;
	if (!sessionToken || !csrfToken) test.skip(true, "Acceptance release fixture is required");
	await page.context().addCookies([{ name: "rk_session", value: sessionToken, url: process.env.RK_ACCEPTANCE_BASE_URL! }]);
	let sessionRequests = 0;
	await page.route("**/api/me", route => {
		sessionRequests += 1;
		if (sessionRequests === 1) return route.abort("failed");
		return route.fulfill({ json: { authenticated: true, githubLogin: "fixture-release", capabilities: ["release"], csrfToken } });
	});
	await page.goto("/roadmap");
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "ready");
	await expect(page.locator("#acceptance-list .acceptance-edit")).toHaveCount(0);
	await page.locator(".account-menu > summary").click();
	await page.getByRole("button", { name: "Retry" }).click();
	await expect(page.locator(".account-menu")).toHaveAttribute("data-session-state", "ready");
	await expect(page.locator("#acceptance-list .acceptance-edit").first()).toBeVisible();
});

test("Roadmap API failures clear skeletons and expose an error at desktop and mobile widths", async ({ browser }) => {
	for (const width of [320, 1280]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		await page.route("**/api/roadmap*", route => route.abort("failed"));
		await page.goto("/roadmap?scenario=demo");
		await expect(page.locator("body")).toHaveAttribute("data-load-state", "error");
		await expect(page.locator("#roadmap-load-error")).toBeVisible();
				await expect(page.locator("#roadmap-load-error-message")).toContainText("Roadmap could not be loaded");
				await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
		await expect(page.locator(".roadmap-counts")).not.toHaveAttribute("aria-busy", "true");
		await expect(page.locator("#capability-count")).toBeEmpty();
		await expect(page.locator("[data-loading-slot]")).toHaveCount(0);
		await expect(page.locator(".milestone-skeleton,.coverage-skeleton,.acceptance-skeleton,.donut-skeleton,.flow-skeleton")).toHaveCount(0);
		await expect(page.locator("#coverage-mobile i")).toHaveCount(0);
		await expect(page.locator("#coverage-body")).not.toHaveAttribute("aria-hidden", "true");
		await expect(page.locator("#coverage-mobile")).not.toHaveAttribute("aria-hidden", "true");
		await page.close();
	}
});

test("Roadmap retry restores searchable and filterable controls after a failed request", async ({ page }) => {
	let requests = 0;
	await page.route("**/api/roadmap*", async route => {
		requests += 1;
		if (requests === 1) return route.abort("failed");
		return route.continue();
	});
	await page.goto("/roadmap");
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "error");
	const search = page.locator("#roadmap-search");
	await search.fill("navigation");
	await page.locator("#filter-state").selectOption("developing");
	const retry = page.getByRole("button", { name: "Retry" });
	await retry.focus();
	await retry.press("Enter");
	await expect(page.locator("#roadmap-load-error")).toHaveAttribute("aria-busy", "true");
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "ready");
	await expect.poll(() => page.locator("#filter-category option").count(), { timeout: 15_000 }).toBeGreaterThan(1);
	await expect(search).toHaveValue("navigation");
	await expect(page.locator("#filter-state")).toHaveValue("developing");
	await expect(page.locator("#roadmap-search-status")).not.toBeEmpty();
	await expect(page.locator("#roadmap-search-more")).toBeAttached();
	await page.locator("#clear-roadmap-filters").click();
	await expect(search).toHaveValue("");
	await expect(page.locator("#filter-state")).toHaveValue("");
	await expect(page.locator("#roadmap-search-results")).toBeHidden();
});

test("Roadmap retry opens the feature requested by the original deep link", async ({ page }) => {
	let roadmapRequests = 0;
	let category: { id: string; name: string } | undefined;
	let milestone: { id: string; name: string } | undefined;
	const featureId = "test.deep-link-recovery";
	await page.route(url => new URL(url).pathname === "/api/roadmap", async route => {
		if (++roadmapRequests === 1) return route.abort("failed");
		const response = await route.fetch(), data = await response.json();
		category = data.categories?.[0]; milestone = data.milestones?.[0];
		return route.fulfill({ response, body: JSON.stringify(data) });
	});
	await page.route(url => new URL(url).pathname === "/api/roadmap/features", route => {
		return route.fulfill({ json: { features: [{ id: featureId, scenario: "actual", categoryId: category?.id, category: category?.name, milestoneId: milestone?.id, milestone: milestone?.name, title: "Retry deep-link fixture", description: "Local acceptance fixture for a recovered feature fragment.", acceptanceCriteria: [], state: "planned", required: false, verifiedBy: null, tasks: [], evidence: [] }], nextCursor: null } });
	});
	await page.goto(`/roadmap#feature/${featureId}`);
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "error");
	await page.getByRole("button", { name: "Retry" }).click();
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "ready");
	await expect(page.locator(`[data-feature-id="${featureId}"]`)).toBeVisible();
});

test("initial fragment stabilization runs under the production script CSP", async ({ page }) => {
	await page.addInitScript(() => {
		(window as any).__sawInitialFragment = false;
		new MutationObserver(() => {
			if (document.documentElement?.hasAttribute("data-initial-fragment")) (window as any).__sawInitialFragment = true;
		}).observe(document, { attributes: true, childList: true, subtree: true });
	});
	let loadedFragmentScript = false;
	await page.route("**/*", async route => {
		if (new URL(route.request().url()).pathname !== "/") return route.continue();
		const response = await route.fetch();
		await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": "script-src 'self'" } });
	});
	page.on("request", request => { if (new URL(request.url()).pathname === "/initial-fragment.js") loadedFragmentScript = true; });
	await page.goto("/#tasks");
	await expect.poll(() => loadedFragmentScript).toBe(true);
	await expect.poll(() => page.evaluate(() => (window as any).__sawInitialFragment)).toBe(true);
	await expect(page.locator("html")).not.toHaveAttribute("data-initial-fragment", "true");
});

test("Roadmap values populated from loading slots are exposed to assistive technology", async ({ page }) => {
	await page.goto("/roadmap");
	await expect(page.locator("body")).toHaveAttribute("data-load-state", "ready");
	for (const selector of ["#capability-count", "#category-count", "#milestone-count", "#alpha-readiness", "#coverage-body", "#coverage-mobile", "#acceptance-list"]) {
		await expect(page.locator(selector)).not.toHaveAttribute("aria-hidden", "true");
	}
	await expect(page.locator("#capability-count")).not.toBeEmpty();
	await expect(page.locator("[data-loading-slot]")).toHaveCount(0);
});

test("C4 opens in a stable list and keeps the diagram as an interactive alternative", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/architecture");
	await expect(page.locator('[data-presentation="list"]')).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("#architecture-tree .tree-item").first()).toBeVisible();
	await page.locator('[data-presentation="diagram"]').click();
	await expect(page.locator('[data-presentation="diagram"]')).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("#diagram-content svg")).toBeVisible();
	await page.locator('[data-presentation="list"]').click();
	await expect(page.locator('[data-presentation="list"]')).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("#architecture-tree .tree-item").first()).toBeVisible();
});

test("C4 defaults to the diagram on desktop and the list on narrow screens", async ({ browser }) => {
	for (const width of [390, 1280]) {
		const page = await browser.newPage({ viewport: { width, height: 900 } });
		await page.goto("/architecture");
		const expected = width <= 760 ? "list" : "diagram";
		await expect(page.locator(`[data-presentation="${expected}"]`)).toHaveAttribute("aria-pressed", "true");
		await page.close();
	}
});

test("Architecture view keyboard navigation stays on tabs and preserves search arrows", async ({ page }) => {
	await page.goto("/architecture");
	const tabs = page.locator(".architecture-view-tabs [role=tab]");
	await expect(tabs).toHaveCount(3);
	await page.locator("#architecture-view-flows").focus();
	await page.keyboard.press("ArrowRight");
	await expect(page.locator("#architecture-view-decisions")).toHaveAttribute("aria-selected", "true");
	await page.locator("#architecture-view-map").click();
	const search = page.locator("#architecture-search");
	await search.fill("scheduler");
	await search.focus();
	await page.keyboard.press("ArrowLeft");
	await expect(page.locator("#architecture-view-map")).toHaveAttribute("aria-selected", "true");
	await expect(search).toBeFocused();
});

test("architecture question rows grow with content and only the final row rounds the bottom edge", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.route("**/api/me", route => route.fulfill({ json: { authenticated: true, githubLogin: "visual-fixture", capabilities: ["collaborate"], csrfToken: "fixture" } }));
	await page.route("**/api/architecture/questions", route => route.fulfill({ json: {
		permissions: { maintain: false },
		questions: Array.from({ length: 7 }, (_, index) => ({
			id: `decision-${index + 1}`,
			title: `Long architecture question ${index + 1}: ${"content that must wrap instead of being clipped ".repeat(3)}`,
			state: "open",
			description: "Fixture question",
			components: [],
			blockingTasks: index < 2 ? [{ id: `task-${index}`, title: "Fixture task" }] : [],
			contracts: [],
		}))
	} }));
	await page.goto("/architecture");
	await page.locator('[data-architecture-view="decisions"]').click();
	const rows = page.locator(".questions-list > .question-row");
	await expect(rows).toHaveCount(7);
	const geometry = await rows.evaluateAll(items => items.map(item => {
		const row = item.getBoundingClientRect();
		const children = [...item.children].map(child => child.getBoundingClientRect());
		const style = getComputedStyle(item);
		return { top: row.top, bottom: row.bottom, children, radiusTopLeft: style.borderTopLeftRadius, radiusTopRight: style.borderTopRightRadius, radiusBottomLeft: style.borderBottomLeftRadius, radiusBottomRight: style.borderBottomRightRadius };
	}));
	for (let index = 0; index < geometry.length; index += 1) {
		const row = geometry[index];
		expect(row.children.every(child => child.top >= row.top && child.bottom <= row.bottom), `row ${index + 1} clips its content`).toBe(true);
		if (index > 0) expect(row.top).toBeGreaterThanOrEqual(geometry[index - 1].bottom - 1);
		expect(row.radiusTopLeft).toBe("0px");
		expect(row.radiusTopRight).toBe("0px");
		if (index < geometry.length - 1) {
			expect(row.radiusBottomLeft).toBe("0px");
			expect(row.radiusBottomRight).toBe("0px");
		}
	}
	expect(geometry.at(-1)?.radiusBottomLeft).not.toBe("0px");
	expect(geometry.at(-1)?.radiusBottomRight).not.toBe("0px");
});

test("task, community, onboarding, account and administration views keep stable page geometry", async ({ browser }) => {
	test.setTimeout(120_000);
	const failures: string[] = [];
	const publicViews = [
		{ hash: "#tasks", selector: "#tasks" },
		{ hash: "#contributors", selector: "#contributors" },
		{ hash: "#get-started", selector: "#get-started" },
	] as const;
	const privateViews = [
		{ hash: "#account", selector: "#account", capabilities: ["collaborate"] },
		{ hash: "#administration", selector: "#administration", capabilities: ["admin"] },
	] as const;
	for (const width of [390, 1280]) {
		for (const locale of ["en", "pt-BR"]) {
			for (const view of publicViews) {
				const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
				await mockDashboard(context);
				await context.addInitScript(localeValue => {
					localStorage.setItem("rustkore.locale", localeValue);
					window.__layoutShifts = [];
					(window as any).__frames = [];
					let frame = 0;
					const sample = () => { if (frame++ < 18) { const rect = (selector: string) => { const r=document.querySelector(selector)?.getBoundingClientRect(); return r ? [r.top,r.height] : null; }; (window as any).__frames.push({time:performance.now(),heading:rect("#contributors>.section-heading"),summary:rect("#contributors .community-summary"),grid:rect("#contributors .community-grid"),activeHeading:rect("#contributors .community-grid>.community-panel:nth-child(2)>.panel-heading"),activeNote:rect("#contributors .community-grid>.community-panel:nth-child(2)>.panel-note"),activeList:rect("#active-agents"),history:rect("#contributors .activity-grid")}); requestAnimationFrame(sample); } };
					requestAnimationFrame(sample);
				new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.entryType === "layout-shift" && !entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime, sources: (entry.sources || []).map(source => ({ id:source.node?.id, className:typeof source.node?.className === "string" ? source.node.className : source.node?.tagName, text:source.node?.textContent?.trim().slice(0,80), previous:source.previousRect, current:source.currentRect })) }); }).observe({ type: "layout-shift", buffered: true });
				}, locale);
				const page = await context.newPage();
				await page.goto(`/${view.hash}`, { waitUntil: "domcontentloaded" });
				await expect(page.locator("body")).toHaveAttribute("data-page-view", view.hash === "#tasks" ? "tasks" : view.hash === "#contributors" ? "community" : "onboarding");
				await expect(page.locator(view.selector)).toBeVisible();
				await expect(page.locator(".progress-line")).not.toHaveAttribute("aria-busy", "true");
				await page.evaluate(() => document.fonts.ready);
				await page.waitForTimeout(100);
				const metrics = await page.evaluate(() => ({ shifts: window.__layoutShifts as { value: number; time: number }[], width: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth }));
				const result = { ...metrics, cls: maxLayoutShiftSession(metrics.shifts) };
				if (result.cls > 0.02) failures.push(`${view.hash}, ${locale}, ${width}px CLS ${result.cls}; layout shifts: ${JSON.stringify(metrics.shifts)}; frames: ${JSON.stringify(await page.evaluate(() => (window as any).__frames))}`);
				if (result.documentWidth > result.width) failures.push(`${view.hash}, ${locale}, ${width}px horizontal overflow ${result.documentWidth}/${result.width}`);
				await context.close();
			}
			for (const view of privateViews) {
				const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
				await mockDashboard(context);
				await context.addInitScript(({ localeValue, viewHash }) => {
					localStorage.setItem("rustkore.locale", localeValue);
					window.__layoutShifts = [];
					(window as any).__privateFrames = [];
					let frame = 0;
					const sample = () => { if (frame++ < 40) { const rect = (selector: string) => { const r=document.querySelector(selector)?.getBoundingClientRect(); return r ? [r.top,r.height] : null; }; (window as any).__privateFrames.push({time:performance.now(),header:rect(".site-header"),main:rect("main"),section:rect(viewHash === "#account" ? "#account" : "#administration"),adminBlock:rect("#administration .admin-block"),taskForm:rect("#task-form"),dependencyResults:rect("#task-form .dependency-results"),taskPanelHidden:document.querySelector("#admin-panel-tasks")?.hidden,adminHidden:document.querySelector("#administration")?.hidden,taskCatalog:rect("#roadmap-catalog-metadata"), accountDetails:rect("#token-list")}); requestAnimationFrame(sample); } };
					requestAnimationFrame(sample);
					new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.entryType === "layout-shift" && !entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime, sources: (entry.sources || []).map(source => ({id:source.node?.id,className:typeof source.node?.className === "string" ? source.node.className : source.node?.tagName,text:source.node?.textContent?.trim().slice(0,80),previous:source.previousRect,current:source.currentRect})) }); }).observe({ type: "layout-shift", buffered: true });
				}, { localeValue: locale, viewHash: view.hash });
				let releaseSession!: () => void;
				const sessionGate = new Promise<void>(resolve => { releaseSession = resolve; });
				await context.route("**/api/me", async route => {
					await sessionGate;
					return route.fulfill({ json: { authenticated: true, githubLogin: "visual-fixture", capabilities: view.capabilities, csrfToken: "fixture", personal: {} } });
				});
				await context.route("**/api/tokens", route => route.fulfill({ json: { tokens: [] } }));
				await context.route("**/api/admin/**", route => {
					const path = new URL(route.request().url()).pathname;
					const json = path.endsWith("/submissions") ? { submissions: [] }
						: path.endsWith("/collaborators") ? { collaborators: [] }
						: path.endsWith("/reservations") ? { reservations: [], nextCursor: null }
						: path.endsWith("/roadmap/catalog") ? { catalogVersion: null, sourceRevision: null, importedAt: null, totalRequirements: 0 }
						: path.endsWith("/context") ? { content: "" } : {};
					return route.fulfill({ json });
				});
				const page = await context.newPage();
				await page.goto(`/${view.hash}`, { waitUntil: "domcontentloaded" });
				await expect(page.locator(".account-menu")).toHaveAttribute("aria-busy", "true");
				await page.waitForTimeout(300);
				releaseSession();
				await expect(page.locator(".account-menu")).not.toHaveAttribute("aria-busy", "true");
				await expect(page.locator(view.selector)).toBeVisible();
				if (view.hash === "#account") await expect(page.locator("#token-list > li").first()).toBeVisible();
				else await expect(page.locator("#roadmap-catalog-metadata > .catalog-meta-row")).toHaveCount(4);
				await page.evaluate(() => document.fonts.ready);
				await page.waitForTimeout(100);
				const metrics = await page.evaluate(() => ({ shifts: window.__layoutShifts as { value: number; time: number }[], width: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth }));
				const result = { ...metrics, cls: maxLayoutShiftSession(metrics.shifts) };
				if (result.cls > 0.02) failures.push(`${view.hash}, ${locale}, ${width}px CLS ${result.cls}; layout shifts: ${JSON.stringify(metrics.shifts)}; frames: ${JSON.stringify(await page.evaluate(() => (window as any).__privateFrames))}`);
				if (result.documentWidth > result.width) failures.push(`${view.hash}, ${locale}, ${width}px horizontal overflow ${result.documentWidth}/${result.width}`);
				await context.close();
			}
		}
	}
	expect(failures, "All public/private locale and viewport combinations must stay within CLS and overflow budgets").toEqual([]);
});

test("small-screen header controls never overlap and the account view stays stable", async ({ browser }) => {
	test.setTimeout(120_000);
	for (const width of [320, 375, 390, 430, 470, 500]) {
		for (const locale of ["en", "pt-BR"]) {
			const context = await browser.newContext({ viewport: { width, height: 800 } });
			await context.addInitScript(localeValue => {
				localStorage.setItem("rustkore.locale", localeValue);
				window.__layoutShifts = [];
				new PerformanceObserver(list => {
					for (const entry of list.getEntries() as any[]) if (!entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime });
				}).observe({ type: "layout-shift", buffered: true });
			}, locale);
			const page = await context.newPage();
			await page.goto("/#account", { waitUntil: "load" });
			await expect(page.locator("#account")).toBeHidden();
			await page.waitForTimeout(250);
			const boxes = await Promise.all(["#language-select", ".account-menu > summary", "#guidance-open"].map(selector => page.locator(selector).boundingBox()));
			expect(boxes[0]!.x + boxes[0]!.width, `${locale} ${width}px language/account`).toBeLessThanOrEqual(boxes[1]!.x);
			expect(boxes[1]!.x + boxes[1]!.width, `${locale} ${width}px account/help`).toBeLessThanOrEqual(boxes[2]!.x);
			expect(boxes[2]!.width).toBeGreaterThanOrEqual(24);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
			expect(maxLayoutShiftSession(await page.evaluate(() => window.__layoutShifts)), `${locale} ${width}px CLS`).toBeLessThanOrEqual(0.02);
			await context.close();
		}
	}
});

test("layout standard holds for tasks and the signed-out account view, including slow and failed sessions", async ({ browser }) => {
	test.setTimeout(240_000);
	for (const width of widths) {
		for (const locale of ["en", "pt-BR"]) {
			for (const [hash, session] of [["#tasks", "visitor"], ["#account", "visitor"], ["#account", "delayed"], ["#account", "failed"]] as const) {
				const label = `${hash} ${session} ${locale} ${width}px`;
				const context = await browser.newContext({ viewport: { width, height: 844 } });
				await context.addInitScript(localeValue => {
					localStorage.setItem("rustkore.locale", localeValue);
					window.__layoutShifts = [];
					new PerformanceObserver(list => {
						for (const entry of list.getEntries() as any[]) if (!entry.hadRecentInput) window.__layoutShifts.push({ value: entry.value, time: entry.startTime });
					}).observe({ type: "layout-shift", buffered: true });
				}, locale);
				const page = await context.newPage();
				if (session !== "visitor") await page.route("**/api/me", async route => {
					if (session === "failed") return route.fulfill({ status: 503, json: { error: "unavailable" } });
					await new Promise(resolve => setTimeout(resolve, 600));
					return route.fulfill({ json: { authenticated: false } });
				});
				await page.goto(`/${hash}`, { waitUntil: "load" });
				await expect(page.locator(".account-menu")).not.toHaveAttribute("aria-busy", "true");
				if (hash === "#account") await expect(page.locator("#account-guest"))[session === "failed" ? "toBeHidden" : "toBeVisible"]();
				else await expect(page.locator("#task-rows tr").first()).toBeVisible();
				await page.waitForTimeout(250);
				const geometry = await page.evaluate(() => {
					const left = (selector: string) => Math.round(document.querySelector(selector)!.getBoundingClientRect().left);
					const row = document.querySelector("#task-rows tr")?.getBoundingClientRect();
					const cell = document.querySelector("#task-rows td:nth-child(2)")?.getBoundingClientRect();
					return { document: document.documentElement.scrollWidth, brand: left(".site-header .brand"), main: left("main.page-shell"), cellShare: row?.width && cell ? cell.width / row.width : null };
				});
				expect(geometry.document, label).toBeLessThanOrEqual(width);
				expect(geometry.brand, `${label} header and content share one edge`).toBe(geometry.main);
				if (hash === "#tasks" && width <= 760) expect(geometry.cellShare!, `${label} stacked task cells use the row`).toBeGreaterThan(0.8);
				expect(maxLayoutShiftSession(await page.evaluate(() => window.__layoutShifts)), `${label} CLS`).toBeLessThanOrEqual(0.02);
				await context.close();
			}
		}
	}
});
