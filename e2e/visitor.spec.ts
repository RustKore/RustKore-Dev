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

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.route("**/api/ranking?*", route => route.fulfill({
		status: 200,
		contentType: "application/json",
		body: JSON.stringify({
			items: [
				{ login: "alex-builder", name: "Alex Builder", avatarUrl: null, metric: 1, recognitions: [{ code: "builder" }] },
				{ login: "avery-reviewer", name: "Avery Reviewer", avatarUrl: null, metric: 7, recognitions: [{ code: "reviewer" }] },
				{ login: "casey-guardian", name: "Casey Guardian", avatarUrl: null, metric: 6, recognitions: [{ code: "guardian" }] },
			],
			nextCursor: null,
		}),
	}));
	await page.goto("/#contributors");
	await page.locator("#language-select").selectOption("en");
	await expect(page.locator("#contributors .rank-row.rank-top-3")).toBeVisible();
	const communityColumns = await page.locator("#contributors .community-grid").evaluate(grid => {
		const [ranking, reservations] = [...grid.children].map(child => child.getBoundingClientRect());
		return { ranking: ranking.width, reservations: reservations.width };
	});
	expect(communityColumns.ranking, "the contributor ranking should get substantially more horizontal space").toBeGreaterThan(communityColumns.reservations * 2);
	const topThree = await page.locator("#contributors .rank-row.rank-top-1, #contributors .rank-row.rank-top-2, #contributors .rank-row.rank-top-3").evaluateAll(rows => rows.map(row => {
		const number = row.querySelector<HTMLElement>(".rank-number")!.getBoundingClientRect();
		const avatar = row.querySelector<HTMLElement>(".avatar")!.getBoundingClientRect();
		return {
			rankWidth: number.width,
			rankHeight: number.height,
			rankCenterY: number.top + number.height / 2,
			avatarWidth: avatar.width,
			avatarHeight: avatar.height,
			avatarCenterY: avatar.top + avatar.height / 2,
			color: getComputedStyle(row).borderLeftColor,
			metricLabel: row.querySelector<HTMLElement>(".rank-metric-label")?.textContent?.trim(),
			personDirection: getComputedStyle(row.querySelector<HTMLElement>(".person-info")!).flexDirection,
			personInfo: row.querySelector<HTMLElement>(".person-info")?.getBoundingClientRect().toJSON(),
			name: row.querySelector<HTMLElement>(".person-name")?.getBoundingClientRect().toJSON(),
			handle: row.querySelector<HTMLElement>(".person-handle")?.getBoundingClientRect().toJSON(),
			award: row.querySelector<HTMLElement>(".rank-award")?.getBoundingClientRect().toJSON(),
		};
	}));
	expect(topThree).toHaveLength(3);
	for (const item of topThree) {
		expect(Math.abs(item.rankWidth - item.rankHeight), "ranking positions should remain circular").toBeLessThanOrEqual(0.5);
		expect(Math.abs(item.avatarWidth - item.avatarHeight), "contributor initials should remain circular").toBeLessThanOrEqual(0.5);
		expect(Math.abs(item.rankCenterY - item.avatarCenterY), "ranking numbers should align vertically with avatars").toBeLessThanOrEqual(0.5);
	}
	expect(new Set(topThree.map(item => item.color)).size, "top three positions should keep distinct medal colors").toBe(3);
	for (const item of topThree) {
		expect(item.personDirection).toBe("row");
		expect(item.metricLabel, "ranking totals should explain what the number counts").toMatch(/integrated contribution|contribuiç(?:ão|ões) integrada/i);
		for (const part of [item.name, item.handle]) {
			expect(part, "name and handle should both be shown").toBeDefined();
			expect(Math.abs((part?.y ?? 0) - (item.personInfo?.y ?? 0)), "identity and role should share one row").toBeLessThanOrEqual(5);
		}
		if (item.award) expect(Math.abs(item.award.y - (item.personInfo?.y ?? 0)), "recognition should sit beside the identity").toBeLessThanOrEqual(5);
	}
	await page.locator("#ranking-measure").selectOption("reviews");
	await expect(page.locator(".rank-metric-label").first()).toHaveText("valid review");
	await page.locator("#language-select").selectOption("pt-BR");
	await expect(page.locator(".rank-metric-label").first()).toHaveText("revisão válida");
});
