import { expect, test } from "@playwright/test";

test("visitor dashboard, navigation, seeded catalog, search, and view controls", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("An independent Rust implementation of OpenKore.");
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

	await page.locator("#task-search").fill("Acceptance contribution task");
	await expect(page.locator("#task-rows").getByRole("button", { name: "Acceptance contribution task", exact: true })).toBeVisible();

	await page.locator('[data-task-view="map"]').click();
	await expect(page.locator("#task-map-view")).toBeVisible();
	await page.locator('[data-task-view="table"]').click();
	await expect(page.locator("#task-table-view")).toBeVisible();

	await page.locator("#language-select").selectOption("pt-BR");
	await expect(page.locator("#task-search")).toHaveValue("Acceptance contribution task");
	await expect(page.locator("#project-title")).toHaveText("Uma implementação independente do OpenKore em Rust.");
	await page.locator("#task-search").fill("");
	const resetCatalog = page.waitForResponse(response => response.url().includes("/api/tasks?") && response.ok());
	await page.locator("#clear-filters").click();
	await resetCatalog;
	await page.locator('[data-task-view="table"]').first().click();
	await expect(page.locator("#load-more")).toBeVisible();
	const firstPageCount = await page.locator("#task-rows tr").count();
	const nextPage = page.waitForResponse(response => response.url().includes("/api/tasks?") && new URL(response.url()).searchParams.has("cursor"), { timeout: 5_000 });
	await page.locator("#load-more").click({ timeout: 5_000 });
	expect((await nextPage).status()).toBe(200);
	expect(await page.locator("#task-rows tr").count()).toBeGreaterThan(firstPageCount);
	await expect(page.locator('#task-rows tr[data-task-id="acceptance-page-task-101"]')).toBeVisible();
	await page.goto("/#task/acceptance-page-task-001");
	await expect(page.locator("#task-dialog")).toBeVisible();
	await expect(page.locator("#dialog-content")).toContainText("Acceptance pagination task 001");
	await expect(page.locator("#dialog-content")).toContainText("Appears in a later catalog page");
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

test("centers contributor rank numbers and keeps the first-place avatar circular", async ({ page }) => {
	for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
		await page.setViewportSize(viewport);
		await page.goto("/#contributors");
		const firstRank = page.locator("#contributors .rank-list .rank-row").first();
		await expect(firstRank.locator(".rank-number")).toBeVisible();
		const geometry = await firstRank.evaluate(row => {
			const rank = row.querySelector(".rank-number");
			const avatar = row.querySelector(".avatar");
			if (!rank || !avatar) return null;
			const rankBox = rank.getBoundingClientRect();
			const avatarBox = avatar.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(rank);
			const numberBox = range.getBoundingClientRect();
			return {
				rankWidth: rankBox.width,
				rankHeight: rankBox.height,
				numberCenterOffset: Math.abs(numberBox.top + numberBox.height / 2 - (rankBox.top + rankBox.height / 2)),
				avatarWidth: avatarBox.width,
				avatarHeight: avatarBox.height,
				avatarRadius: getComputedStyle(avatar).borderRadius,
				place: rank.textContent?.trim(),
			};
		});
		expect(geometry, `rank geometry should exist at ${viewport.width}px`).not.toBeNull();
		expect(Math.abs((geometry?.rankWidth ?? 0) - (geometry?.rankHeight ?? 0)), `rank badge should stay circular at ${viewport.width}px`).toBeLessThanOrEqual(1);
		expect(geometry?.numberCenterOffset, `rank number should stay vertically centered at ${viewport.width}px`).toBeLessThanOrEqual(3);
		expect(Math.abs((geometry?.avatarWidth ?? 0) - (geometry?.avatarHeight ?? 0)), `avatar should stay circular at ${viewport.width}px`).toBeLessThanOrEqual(1);
		expect(geometry?.avatarRadius).toBe("50%");
		expect(geometry?.place).toBe("1");
	}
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
