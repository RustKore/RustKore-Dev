import { expect, test } from "@playwright/test";

test("visitor dashboard, navigation, empty catalog, search, and view controls", async ({ page }) => {
	await page.goto("/");
	await expect(page.getByRole("heading", { level: 1 })).toContainText("Rebuilding OpenKore");
	await expect(page.locator("#metric-total")).toHaveText("0");
	await expect(page.locator("#account-label")).toHaveText("Public workspace");

	await page.getByRole("link", { name: "Roadmap", exact: true }).click();
	await expect(page).toHaveURL(/\/roadmap$/);
	await expect(page.getByRole("heading", { level: 1 })).toContainText("From first steps to full automation");
	await page.goto("/");

	await page.locator("#task-search").fill("no-such-acceptance-task");
	await expect(page.locator("#filter-note")).toContainText(/no matching|0 (?:loaded )?tasks|nenhuma|0 tarefas/i);

	await page.getByRole("button", { name: "Table", exact: true }).first().click();
	await expect(page.locator("#module-table-view")).toBeVisible();
	await page.getByRole("button", { name: "Map", exact: true }).first().click();
	await expect(page.locator("#module-map-view")).toBeVisible();

	await page.locator("#language-select").selectOption("pt-BR");
	await expect(page.locator("#task-search")).toHaveValue("no-such-acceptance-task");
	await expect(page.getByRole("heading", { level: 1 })).toContainText(/Reconstruindo.*OpenKore/);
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
