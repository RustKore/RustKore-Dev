import { expect, test } from "@playwright/test";

test("visitor dashboard, navigation, seeded catalog, search, and view controls", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("An independent Rust implementation of OpenKore.");
	await expect.poll(async () => Number(await page.locator("#metric-total").textContent())).toBeGreaterThanOrEqual(2);
	await expect(page.locator("#account-label")).toHaveText("Guest · Sign in");

	await page.getByRole("link", { name: "Roadmap", exact: true }).click();
	await expect(page).toHaveURL(/\/roadmap$/);
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Roadmap");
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
