import { expect, test } from "@playwright/test";

test("visitor dashboard, navigation, seeded catalog, search, and view controls", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rebuilding OpenKore in Rust.");
	await expect(page.locator("#current-stage-title")).toHaveText("Development Progress");
	await expect.poll(async () => {
		const caption = await page.locator("#progress-caption").textContent();
		return Number(caption?.match(/\b\d+ of (\d+) tasks integrated/)?.[1] || 0);
	}).toBeGreaterThanOrEqual(2);
	const stateCards = page.locator("#pipeline [data-task-state-filter]");
	await expect(stateCards).toHaveCount(6);
	for (const card of await stateCards.all()) {
		await expect(card.locator("svg.metric-icon")).toBeVisible();
		await expect(card.locator("strong")).not.toBeEmpty();
		await expect(card.locator(":scope > span:not(.metric-icon)")).not.toBeEmpty();
	}
	const milestoneToProgressGap = await page.evaluate(() => {
		const cards = document.querySelector("#home-release-summary");
		const bar = document.querySelector("#pipeline .progress-line");
		if (!cards || !bar) return -1;
		return bar.getBoundingClientRect().top - cards.getBoundingClientRect().bottom;
	});
	expect(milestoneToProgressGap, "development progress needs clear separation between milestone cards and the percentage bar").toBeGreaterThanOrEqual(24);
	const progressDividerGap = await page.evaluate(() => {
		const progress = document.querySelector("#current-stage .development-progress");
		const nextSection = document.querySelector("#community");
		if (!progress || !nextSection) return -1;
		return nextSection.getBoundingClientRect().top - progress.getBoundingClientRect().bottom;
	});
	expect(progressDividerGap, "the divider after Development Progress needs a visible gap").toBeGreaterThanOrEqual(36);
	const homeDividerSpacing = await page.evaluate(() => {
		return ["home-map", "current-stage", "community"].map(id => {
			const next = document.querySelector(`#${id}`);
			const previous = next?.previousElementSibling;
			if (!previous || !next?.firstElementChild) return { id, before: -1, after: -1 };
			const nextStyle = getComputedStyle(next);
			return {
				id,
				before: next.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
				after: next.firstElementChild.getBoundingClientRect().top - next.getBoundingClientRect().top - Number.parseFloat(nextStyle.borderTopWidth),
			};
		});
	});
	for (const divider of homeDividerSpacing) {
		expect(divider.before, `${divider.id} divider needs space above its line`).toBeGreaterThanOrEqual(36);
		expect(divider.after, `${divider.id} divider needs space below its line`).toBeGreaterThanOrEqual(36);
	}
	await page.locator('[data-task-state-filter="blocked"]').click();
	await expect(page).toHaveURL(/#tasks$/);
	await expect(page.locator("#status-filter")).toHaveValue("blocked");
	await expect(page.locator("#account-label")).toHaveText("Guest · Sign in");

	await page.goto("/");
	await page.getByRole("link", { name: "Roadmap", exact: true }).click();
	await expect(page).toHaveURL(/\/roadmap$/);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Roadmap");
	const roadmapNav = page.getByRole("navigation", { name: "Roadmap sections" });
	await expect(roadmapNav.getByRole("link")).toHaveCount(4);
	const roadmapDividerSpacing = await page.evaluate(() => {
		const previous = document.querySelector("#milestones");
		const next = document.querySelector("#functional-status");
		if (!previous || !next?.firstElementChild) return { before: -1, after: -1 };
		const nextStyle = getComputedStyle(next);
		return {
			before: next.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
			after: next.firstElementChild.getBoundingClientRect().top - next.getBoundingClientRect().top - Number.parseFloat(nextStyle.borderTopWidth),
		};
	});
	expect(roadmapDividerSpacing.before, "roadmap divider needs space above its line").toBeGreaterThanOrEqual(36);
	expect(roadmapDividerSpacing.after, "roadmap divider needs space below its line").toBeGreaterThanOrEqual(36);
	await roadmapNav.getByRole("link", { name: "Functional status" }).click();
	await expect(page).toHaveURL(/#functional-status$/);
	await expect.poll(() => page.evaluate(() => {
		const heading = document.querySelector("#functional-status h2");
		const nav = document.querySelector(".roadmap-section-nav");
		if (!heading || !nav) return -1;
		return heading.getBoundingClientRect().top - nav.getBoundingClientRect().bottom;
	})).toBeGreaterThanOrEqual(0);
	await page.goto("/#tasks");
	await expect(page.locator(".tasks-section .section-aside")).not.toHaveText("Description");
	await expect(page.locator(".tasks-section .section-aside")).toContainText("Browse registered tasks");

	await page.locator("#task-search").fill("Acceptance contribution task");
	await expect(page.locator("#task-rows").getByRole("button", { name: "Acceptance contribution task", exact: true })).toBeVisible();

	await page.locator(".tasks-section [data-task-view=\"map\"]").click();
	await expect(page.locator("#task-map-view")).toBeVisible();
	await page.locator(".tasks-section [data-task-view=\"table\"]").click();
	await expect(page.locator("#task-table-view")).toBeVisible();

	await page.locator("#language-select").selectOption("pt-BR");
	await expect(page.locator("#task-search")).toHaveValue("Acceptance contribution task");
	await expect(page.locator("#project-title")).toHaveText("Reconstruindo o OpenKore em Rust.");
	await page.locator("#task-search").fill("");
	const resetCatalog = page.waitForResponse(response => response.url().includes("/api/tasks?") && response.ok());
	await page.locator("#clear-filters").click();
	await resetCatalog;
	await page.locator('[data-task-view="table"]').first().click();
	await page.goto("/#task/acceptance-page-task-001");
	await expect(page.locator("#task-dialog")).toBeVisible();
	await expect(page.locator("#dialog-content")).toContainText("Acceptance pagination task 001");
	await expect(page.locator("#dialog-content")).toContainText("Appears in a later catalog page");
});

test("task catalog keeps server sorted pages and loads more only on request", async ({ page }) => {
	const requests: URLSearchParams[] = [];
	const task = (id: string, priority: number) => ({ id, title: `Sorted task ${id}`, module: "Sort fixture", state: "available", priority, complexity: "small", assignee: null, agentName: null, hasDependencies: false, dependencyCount: 0 });
	await page.route(url => url.pathname === "/api/tasks", async route => {
		const params = new URL(route.request().url()).searchParams;
		requests.push(params);
		const next = params.has("cursor");
		await route.fulfill({ json: { tasks: next ? [task("sorted-3", 60)] : [task("sorted-1", 100), task("sorted-2", 80)], nextCursor: next ? null : "priority-page-2" } });
	});
	await page.goto("/#tasks");
	await expect(page.locator(".progress-line")).not.toHaveAttribute("aria-busy", "true");
	await page.locator("#task-sort").selectOption("priority");
	await expect.poll(() => requests.length).toBe(1);
	expect(requests[0].get("sort")).toBe("priority");
	expect(requests[0].has("cursor")).toBe(false);
	await expect(page.locator("#load-more")).toBeVisible();
	await page.locator("#load-more").click();
	await expect.poll(() => requests.length).toBe(2);
	expect(requests[1].get("sort")).toBe("priority");
	expect(requests[1].get("cursor")).toBe("priority-page-2");
	await expect(page.locator("#task-rows .task-title-button")).toHaveCount(3);
	await expect(page.locator('#task-rows tr[data-task-id="sorted-3"]')).toBeVisible();
});

test("task inspector ignores detail responses from an earlier selection", async ({ page }) => {
	let releaseFirst!: () => void, firstStarted!: () => void, secondStarted!: () => void;
	const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
	const firstRequest = new Promise<void>(resolve => { firstStarted = resolve; });
	const secondRequest = new Promise<void>(resolve => { secondStarted = resolve; });
	const task = (id: string, title: string) => ({ id, title, module: "Inspector fixture", state: "available", priority: 50, complexity: "small", createdAt: 1, assignee: null, agentName: null, acceptanceCriteria: "Fixture", description: "Fixture details", dependencies: [], dependents: [], submissions: [], activity: [], releaseReasons: [] });
	await page.route(url => url.pathname === "/api/tasks/inspector-first", async route => { firstStarted(); await firstGate; await route.fulfill({ json: task("inspector-first", "First task") }); });
	await page.route(url => url.pathname === "/api/tasks/inspector-second", async route => { secondStarted(); await route.fulfill({ json: task("inspector-second", "Second task") }); });
	await page.goto("/#tasks");
	await page.evaluate(() => { location.hash = "task/inspector-first"; });
	await firstRequest;
	await page.evaluate(() => { location.hash = "task/inspector-second"; });
	await secondRequest;
	await expect(page.locator("#dialog-content h2")).toHaveText("Second task");
	releaseFirst();
	await expect(page.locator("#dialog-content h2")).toHaveText("Second task");
});

test("renders the dashboard without horizontal overflow at desktop and mobile viewports", async ({ page }) => {
	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		const dimensions = await page.evaluate(() => ({
			documentWidth: document.documentElement.scrollWidth,
			viewportWidth: document.documentElement.clientWidth,
		}));
		expect(dimensions.documentWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewportWidth);
		const dividerGap = await page.evaluate(() => {
			const cards = document.querySelector("#pipeline .metrics");
			const nextSection = document.querySelector("#community");
			if (!cards || !nextSection) return -1;
			return nextSection.getBoundingClientRect().top - cards.getBoundingClientRect().bottom;
		});
		expect(dividerGap, `section divider is too close to the progress cards at ${width}px`).toBeGreaterThanOrEqual(36);
	}
	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/roadmap");
		const roadmapSpacing = await page.evaluate(() => [...document.querySelectorAll(".roadmap-shell>section.roadmap-section")].slice(1).map(section => {
			const previous = section.previousElementSibling;
			const style = getComputedStyle(section);
			return {
				before: section.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
				after: section.firstElementChild.getBoundingClientRect().top - section.getBoundingClientRect().top - Number.parseFloat(style.borderTopWidth),
			};
		}));
		expect(roadmapSpacing.length).toBeGreaterThan(0);
		for (const divider of roadmapSpacing) {
			expect(divider.before, `roadmap divider needs space above its line at ${width}px`).toBeGreaterThanOrEqual(36);
			expect(divider.after, `roadmap divider needs space below its line at ${width}px`).toBeGreaterThanOrEqual(36);
		}
	}
});

test("keeps architecture flow separators and relationship cards spaced", async ({ page }) => {
	await page.goto("/architecture");
	const spacing = await page.evaluate(() => {
		const legend = document.querySelector(".diagram-legend");
		const relations = document.querySelector(".operational-relations");
		const list = document.querySelector(".operational-relations-list");
		if (!legend || !relations || !list) return { divider: -1, cards: -1 };
		return {
			divider: relations.getBoundingClientRect().top - legend.getBoundingClientRect().bottom,
			cards: Number.parseFloat(getComputedStyle(list).rowGap),
		};
	});
	expect(spacing.divider, "architecture flow section needs breathing room after the legend").toBeGreaterThanOrEqual(16);
	expect(spacing.cards, "architecture relationship cards need a visible gap").toBeGreaterThanOrEqual(12);
});

test("starts C4 as a navigable list on mobile and exposes the selected detail immediately", async ({ page }) => {
	for (const language of ["en", "pt-BR"]) for (const width of [320, 390, 768, 1470]) {
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/architecture");
		await page.locator("#language-select").selectOption(language);
		const listMode = width <= 760;
		await expect(page.locator("body")).toHaveAttribute("data-architecture-presentation", listMode ? "list" : "diagram");
		await expect(page.locator("#architecture-tree")).toBeVisible();
		if (listMode) await expect(page.locator("#diagram-panel")).toBeHidden();
		else await page.locator('[data-presentation="list"]').click();
		await page.locator("#tab-c3").click();
		const element = page.locator(".tree-item").first();
		await element.click();
		await expect(page.locator("#details-panel")).toContainText((await element.textContent())?.trim() ?? "");
		await expect(page.locator("#details-panel")).toBeInViewport();
		if (width >= 768) {
			await page.locator('[data-presentation="diagram"]').click();
			await expect(page.locator("#diagram-panel")).toBeVisible();
		}
	}
});

test("shows documented journeys separately from the technical relation catalogue", async ({ page }) => {
	await page.goto("/architecture");
	await page.locator("#architecture-view-flows").click();
	await expect(page.locator("#journey-browser")).toBeVisible();
	const select = page.locator("#journey-select");
	await expect(select.locator("option")).toHaveCount(6);
	await select.selectOption("decide");
	await expect(page.locator("#journey-detail")).toContainText("Decide and act");
	await expect(page.locator("#journey-detail")).toContainText("A send does not prove the remote effect");
	await expect(page.locator("#journey-detail .journey-step")).toHaveCount(5);
	await expect(page.locator("#journey-detail")).toContainText("Arbitration & Action Execution");
	await select.selectOption("navigate");
	await expect(page.locator("#journey-detail")).toContainText("Navigate to a destination");
	await expect(page.locator("#journey-detail")).toContainText("Arrival is recorded only when supported by observed movement");
	await expect(page.locator(".operational-relations")).not.toHaveAttribute("open", "");
	const component = page.locator(".journey-component").first();
	const componentName = (await component.textContent())?.trim() ?? "";
	await component.click();
	await expect(page.locator("body")).toHaveAttribute("data-architecture-view", "map");
	await expect(page.locator("#details-panel")).toContainText(componentName);
});

test("renders roadmap coverage as readable category cards on mobile and clears search with filters", async ({ page }) => {
	await page.route("**/api/roadmap/features?*", async route => {
		const url = new URL(route.request().url());
		if (url.searchParams.get("limit") !== "100") return route.continue();
		return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ features: [{ id: "fixture-navigation", categoryId: "navigation", category: "Navigation", milestoneId: "alpha", milestone: "Alpha", state: "planned", title: "Navigation fixture", description: "Navigation search fixture", acceptanceCriteria: [] }], nextCursor: null }) });
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/roadmap");
	await expect(page.locator("#coverage-mobile")).toBeVisible();
	await expect(page.locator(".coverage-mobile-category").first()).toBeVisible();
	await expect(page.locator(".table-scroll")).toBeHidden();
	await page.locator("#roadmap-search").fill("navigation");
	await expect(page.locator("#roadmap-search-list li").first()).toBeVisible();
	await page.locator("#clear-roadmap-filters").click();
	await expect(page.locator("#roadmap-search")).toHaveValue("");
	await expect(page.locator("#roadmap-search-list li")).toHaveCount(0);
	await expect(page.locator("#roadmap-search-results")).toBeHidden();
});

test("opens help above navigation, closes with Escape, and restores keyboard focus", async ({ page }) => {
	await page.goto("/");
	const opener = page.locator("#guidance-open");
	await opener.focus();
	await page.keyboard.press("Enter");
	const dialog = page.locator("dialog.guidance-dialog");
	await expect(dialog).toBeVisible();
	await expect(dialog.locator(".guidance-close")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(opener).toBeFocused();
	await page.locator(".account-menu > summary").click();
	await opener.click();
	await expect(dialog).toBeVisible();
	await expect(page.locator(".account-menu")).not.toHaveAttribute("open", "");
	await dialog.locator(".guidance-close").click();
	await expect(dialog).toBeHidden();
});

test("ranks contributors by the selected metric and labels contribution types", async ({ page }) => {
	await page.route("**/api/ranking?*", route => {
		const measure = new URL(route.request().url()).searchParams.get("measure");
		const integrated = [
			{ login: "avery-reviewer", name: "Avery Reviewer", avatarUrl: null, metric: 7, recognitions: [] },
			{ login: "casey-guardian", name: "Casey Guardian", avatarUrl: null, metric: 6, recognitions: [] },
			{ login: "alex-builder", name: "Alex Builder", avatarUrl: null, metric: 1, recognitions: [] },
		];
		const reviews = [
			{ login: "casey-guardian", name: "Casey Guardian", avatarUrl: null, metric: 5, recognitions: [] },
			{ login: "alex-builder", name: "Alex Builder", avatarUrl: null, metric: 2, recognitions: [] },
			{ login: "avery-reviewer", name: "Avery Reviewer", avatarUrl: null, metric: 1, recognitions: [] },
		];
		return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: measure === "reviews" ? reviews : integrated, nextCursor: null }) });
	});
	for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
		await page.setViewportSize(viewport);
		await page.goto("/#contributors");
		await page.locator("#language-select").selectOption("en");
		await page.locator("#ranking-measure").selectOption("integrated");
		await expect(page.locator("#contributors .rank-row .person-name")).toHaveText(["Avery Reviewer", "Casey Guardian", "Alex Builder"]);
		await expect(page.locator("#contributors .rank-row .rank-number")).toHaveText(["1", "2", "3"]);
		await expect(page.locator("#contributors .rank-row.rank-top-1")).toContainText("Avery Reviewer");
		await expect(page.locator("#contributors .rank-row .rank-metric-label").first()).toHaveText("integrated contributions");
		await page.locator("#ranking-measure").selectOption("reviews");
		await expect(page.locator("#contributors .rank-row .person-name")).toHaveText(["Casey Guardian", "Alex Builder", "Avery Reviewer"]);
		await expect(page.locator("#contributors .rank-row .rank-metric-label").first()).toHaveText("valid reviews");
		await page.locator("#language-select").selectOption("pt-BR");
		await expect(page.locator("#contributors .rank-row .rank-metric-label").first()).toHaveText("revisões válidas");
		await expect(page.locator("#contributors .rank-row .rank-number")).toHaveText(["1", "2", "3"]);
	}
});

test("uses one paged community history surface with activity and contribution views", async ({ page }) => {
	await page.goto("/#activity-history");
	await expect(page.locator("#activity-history")).toBeVisible();
	await expect(page.locator("main.page-shell > #activity-history")).toHaveCount(1);
	await expect(page.locator("#history-view-activity")).toHaveAttribute("aria-pressed", "true");
	await page.locator("#history-view-contributions").click();
	await expect(page).toHaveURL(/#contribution-history$/);
	await expect(page.locator("#contribution-history-view")).toBeVisible();
	await expect(page.locator("#activity-history-view")).toBeHidden();
	await expect(page.locator("#activity-history-heading")).toHaveText("Community history");
	await page.locator("#history-view-activity").click();
	await expect(page).toHaveURL(/#activity-history$/);
	await expect(page.locator("#activity-history-view")).toBeVisible();
});

test("shows public architecture questions to visitors and explains private-record restrictions", async ({ page }) => {
	const response = await page.request.get("/api/architecture/questions");
	expect(response.status()).toBe(200);
	const body = await response.json();
	expect(body.permissions).toEqual({ maintain: false, review: false });
	expect(JSON.stringify(body.questions)).not.toMatch(/"visibility":"private"/);
	await page.goto("/architecture.html?view=decisions");
	await expect(page.locator(".architecture-questions")).toBeVisible();
	await expect(page.locator("#decisions-access-note")).toHaveText("Public questions appear below. Private records remain restricted to authorized accounts.");
	await expect(page.locator("#question-add, #add-question")).toBeHidden();
	await expect(page.locator(".question-editorial")).toHaveCount(0);
});

test("a shared question link opens the Decisions view and selects its public record", async ({ page }) => {
	const question = { id: "question-public-link", title: "Public linked question", description: "A shared link must open this record.", state: "open", discordTopicUrl: null, conclusion: null, revision: 1, updatedAt: 1, components: [], tasks: [], contracts: [], blockingTasks: [] };
	await page.route("**/api/architecture/questions", route => route.fulfill({ json: { questions: [question], permissions: { maintain: false, review: false } } }));
	await page.goto(`/architecture.html#question=${question.id}`);
	await expect(page.locator("body")).toHaveAttribute("data-architecture-view", "decisions");
	await expect(page.locator(`#question-${question.id}`)).toHaveAttribute("aria-current", "true");
	await expect(page.locator("#question-detail h2")).toHaveText(question.title);
});

test("does not leave an orphan divider above single-section Tasks or Community views", async ({ page }) => {
	for (const [hash, id] of [["#tasks", "tasks"], ["#contributors", "contributors"]]) {
		await page.goto(`/${hash}`);
		await expect(page.locator("body")).toHaveAttribute("data-page-view", hash === "#tasks" ? "tasks" : "community");
		const spacing = await page.locator(`#${id}`).evaluate(section => {
			const style = getComputedStyle(section);
			return { marginTop: Number.parseFloat(style.marginTop), borderTop: Number.parseFloat(style.borderTopWidth), paddingTop: Number.parseFloat(style.paddingTop) };
		});
		expect(spacing.marginTop, `${id} should not inherit margin from a hidden previous section`).toBe(0);
		expect(spacing.borderTop, `${id} should not show a divider without a visible preceding section`).toBe(0);
		expect(spacing.paddingTop, `${id} should keep a deliberate top inset`).toBe(44);
	}
});

test("keeps Terms and Privacy links visible after expanding GitHub sign-in guidance", async ({ page }) => {
	await page.goto("/#get-started");
	const signIn = page.locator('details[data-guidance-inline="account.github"]');
	const legalNotice = signIn.locator(":scope > .field-help");
	await signIn.locator("summary").click();
	await expect(signIn.locator("[data-guidance-content] .guidance-step-summary")).toBeVisible();
	await expect(legalNotice.locator('a[href="/terms"]')).toBeVisible();
	await expect(legalNotice.locator('a[href="/privacy"]')).toBeVisible();
});

test("keeps Terms and Privacy section dividers evenly spaced", async ({ page }) => {
	for (const path of ["/terms", "/privacy"]) {
		await page.goto(path);
		const spacings = await page.locator(".legal-content section + section").evaluateAll(sections => sections.map(section => {
			const style = getComputedStyle(section);
			return {
				before: Number.parseFloat(style.marginTop),
				after: Number.parseFloat(style.paddingTop),
				border: Number.parseFloat(style.borderTopWidth),
			};
		}));
		expect(spacings.length, `${path} should expose section separators`).toBeGreaterThan(0);
		for (const spacing of spacings) {
			expect(spacing.before, `${path} divider needs space above`).toBeGreaterThanOrEqual(36);
			expect(spacing.after, `${path} divider needs space below`).toBeGreaterThanOrEqual(36);
			expect(spacing.border).toBe(1);
		}
	}
});

test("keeps page titles and header controls consistent across viewport sizes", async ({ page }) => {
	for (const viewport of [{ width: 1280, height: 844 }, { width: 390, height: 844 }]) {
		await page.setViewportSize(viewport);
		const titleSizes: number[] = [];
		for (const [path, selector] of [
			["/", ".overview h1"],
			["/#tasks", "#tasks-heading"],
			["/roadmap", "#roadmap-title"],
			["/architecture", "#architecture-title"],
		] as const) {
			await page.goto(path);
			const title = page.locator(selector);
			await expect(title).toBeVisible();
			titleSizes.push(await title.evaluate(element => Number.parseFloat(getComputedStyle(element).fontSize)));
		}
		for (const size of titleSizes.slice(1)) {
			expect(Math.abs(size - titleSizes[0]), `page titles should share a type scale at ${viewport.width}px`).toBeLessThanOrEqual(0.5);
		}

		await page.goto("/#current-stage");
		const progressLayout = await page.locator("#current-stage .development-progress").evaluate(progress => {
			const metrics = progress.querySelector<HTMLElement>(".metrics")!;
			const readout = progress.querySelector<HTMLElement>(".progress-readout")!;
			const percent = progress.querySelector<HTMLElement>("#progress-percent")!;
			return {
				columns: getComputedStyle(metrics).gridTemplateColumns.split(" ").length,
				cardsGap: metrics.getBoundingClientRect().top - percent.getBoundingClientRect().bottom,
				readoutBottom: Number.parseFloat(getComputedStyle(readout).paddingBottom),
			};
		});
		expect(progressLayout.columns, `Development Progress should adapt at ${viewport.width}px`).toBe(viewport.width > 1000 ? 6 : 2);
		expect(progressLayout.cardsGap, `progress state cards should stay visually grouped at ${viewport.width}px`).toBeGreaterThanOrEqual(8);
		expect(progressLayout.cardsGap, `progress state cards should stay visually grouped at ${viewport.width}px`).toBeLessThanOrEqual(32);

		await page.goto("/#tasks");
		const taskRhythm = await page.evaluate(() => {
			const status = document.querySelector<HTMLElement>("#filter-note")!;
			const list = document.querySelector<HTMLElement>(".tasks-section .task-list-scroll")!;
			const results = document.querySelector<HTMLElement>("#task-results")!;
			return {
				statusToList: list.getBoundingClientRect().top - status.getBoundingClientRect().bottom,
				statusInsideResults: status.parentElement === results,
				resultsRadius: getComputedStyle(results).borderTopLeftRadius,
				listOverflow: getComputedStyle(list).overflowY,
				sectionNav: getComputedStyle(document.querySelector(".page-section-nav")!).display,
			};
		});
		expect(taskRhythm.statusInsideResults, "the task count should be grouped inside the result frame").toBe(true);
		expect(taskRhythm.resultsRadius).toBe("12px");
		expect(taskRhythm.statusToList, "task count should sit directly above its list").toBe(0);
		expect(taskRhythm.listOverflow).toBe("auto");
		expect(taskRhythm.sectionNav).toBe("none");
		await page.locator(".tasks-section [data-task-view=\"map\"]").click();
		await expect(page.locator("#task-results")).toBeHidden();
		await expect(page.locator("#task-map-view")).toBeVisible();
		await page.locator(".tasks-section [data-task-view=\"table\"]").click();
		await expect(page.locator("#task-results")).toBeVisible();

		await page.goto("/roadmap");
		await expect(page.locator(".roadmap-eyebrow")).toBeVisible();
		const roadmapHero = await page.locator(".roadmap-hero").evaluate(hero => ({
			topPadding: Number.parseFloat(getComputedStyle(hero).paddingTop),
			fontSize: Number.parseFloat(getComputedStyle(hero.querySelector("h1")!).fontSize),
		}));
		expect(roadmapHero.topPadding).toBeGreaterThan(0);
		expect(Math.abs(roadmapHero.fontSize - titleSizes[0])).toBeLessThanOrEqual(0.5);
		await page.goto("/");
		const helpButton = page.locator("#guidance-open");
		await expect(helpButton).toBeVisible();
		await expect(helpButton).toHaveAccessibleName(/help|ajuda/i);
		const helpIconStyle = await helpButton.locator("svg").evaluate(svg => ({
			viewBox: svg.getAttribute("viewBox"),
			fill: getComputedStyle(svg).fill,
			stroke: getComputedStyle(svg).stroke,
			shapeCount: svg.children.length,
			width: svg.getBoundingClientRect().width,
			height: svg.getBoundingClientRect().height,
		}));
		expect(helpIconStyle.viewBox).toBe("0 0 24 24");
		expect(helpIconStyle.fill).toBe("none");
		expect(helpIconStyle.stroke).not.toBe("none");
		expect(helpIconStyle.shapeCount).toBe(3);
		expect(helpIconStyle.width).toBe(helpIconStyle.height);

		await page.goto("/architecture");
		const firstModelGroup = page.locator(".tree-responsibility-group").first();
		const modelChevron = firstModelGroup.locator(".tree-group-label");
		await expect(modelChevron).toBeVisible();
		const openChevron = await modelChevron.evaluate(label => ({
			markerCount: label.childElementCount,
			expanded: label.getAttribute("aria-expanded"),
			transform: getComputedStyle(label, "::before").transform,
		}));
		expect(openChevron.markerCount, "a model group uses one CSS chevron and no nested marker element").toBe(0);
		expect(openChevron.expanded).toBe("true");
		await modelChevron.click();
		await expect(modelChevron).toHaveAttribute("aria-expanded", "false");
		await page.waitForTimeout(180);
		const closedChevron = await modelChevron.evaluate(label => getComputedStyle(label, "::before").transform);
		expect(closedChevron).not.toBe(openChevron.transform);
		await modelChevron.click();
		await expect(modelChevron).toHaveAttribute("aria-expanded", "true");
		await page.waitForTimeout(180);
		await page.locator("#architecture-view-flows").click();
		await page.locator(".operational-relations > summary").click();
		const relationCardGap = await page.locator(".operational-relations-list").evaluate(list => {
			const cards = [...list.querySelectorAll<HTMLElement>(".operational-relation")];
			return cards[1].getBoundingClientRect().top - cards[0].getBoundingClientRect().bottom;
		});
		expect(relationCardGap, "documented relation cards should have a visible gutter").toBe(12);
		const inspectAction = page.locator(".operational-relation-inspect").first();
		await expect(inspectAction).toBeVisible();
		const inspectStyle = await inspectAction.evaluate(button => ({
			fontSize: Number.parseFloat(getComputedStyle(button).fontSize),
			borderWidth: Number.parseFloat(getComputedStyle(button).borderTopWidth),
			arrow: getComputedStyle(button, "::after").content,
		}));
		expect(inspectStyle.fontSize).toBe(13);
		expect(inspectStyle.borderWidth).toBe(0);
		expect(inspectStyle.arrow).toContain("→");

		const headerControls = await page.evaluate(() => {
			const language = document.querySelector<HTMLSelectElement>("#language-select")!;
			const account = document.querySelector<HTMLElement>(".account-menu>summary")!;
			return {
				languageWidth: language.getBoundingClientRect().width,
				languageLabels: [...language.options].map(option => option.textContent?.trim()),
				accountWidth: account.getBoundingClientRect().width,
			};
		});
		expect(headerControls.languageWidth, `language control should stay compact at ${viewport.width}px`).toBeLessThanOrEqual(90);
		expect(headerControls.languageLabels).toEqual(["EN", "PT-BR"]);
		expect(headerControls.accountWidth, `account control should size to its label at ${viewport.width}px`).toBeLessThanOrEqual(viewport.width < 680 ? 168 : 220);
		await page.locator("#language-select").selectOption("en");
		const englishLanguageWidth = await page.locator("#language-select").evaluate(select => select.getBoundingClientRect().width);
		await page.locator("#language-select").selectOption("pt-BR");
		const portugueseLanguageWidth = await page.locator("#language-select").evaluate(select => select.getBoundingClientRect().width);
		expect(englishLanguageWidth, `EN should use less width than PT-BR at ${viewport.width}px`).toBeLessThan(portugueseLanguageWidth);
		await page.locator(".account-menu>summary").click();
		const loginWidth = await page.locator("#login-link").evaluate(button => button.getBoundingClientRect().width);
		expect(loginWidth, `GitHub sign-in control should not stretch at ${viewport.width}px`).toBeLessThan(210);
	}

	await page.goto("/#contributors");
	await page.locator("#language-select").selectOption("en");
	await expect(page.locator("#contributors .rank-row").first()).toBeVisible();
	await expect(page.locator("#contributors .rank-number").first()).toHaveText("1");
	await expect(page.locator("#contributors .rank-row.rank-top-1")).toHaveCount(1);
});
