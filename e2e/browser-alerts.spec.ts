import { expect, test } from "@playwright/test";

test("Chrome form identification and CSP on authenticated pages", async ({ page }) => {
	const session = process.env.RK_ACCEPTANCE_ADMIN_SESSION;
	const csrf = process.env.RK_ACCEPTANCE_ADMIN_CSRF;
	const base = process.env.RK_ACCEPTANCE_BASE_URL;
	expect(session && csrf && base, "local authenticated fixture is required").toBeTruthy();
	await page.context().addCookies([
		{ name: "rk_session", value: session!, url: base! },
		{ name: "rk_csrf", value: csrf!, url: base! },
	]);

	for (const path of ["/", "/roadmap.html", "/architecture.html", "/privacy", "/terms"]) {
		await page.goto(path);
		await expect.poll(() => page.evaluate(() => document.readyState)).toBe("complete");
		const problems = await page.evaluate(() => [...document.querySelectorAll("input, textarea, select")].flatMap(element => {
			const field = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
			const needsAutocomplete = field instanceof HTMLTextAreaElement ||
				(field instanceof HTMLInputElement && ["text", "email", "url", "search", "number", "password", "tel"].includes(field.type));
			if (!field.id && !field.name || needsAutocomplete && !field.hasAttribute("autocomplete")) {
				return [{ tag: field.tagName, type: field.type, id: field.id, name: field.name }];
			}
			return [];
		}));
		expect(problems, path).toEqual([]);
	}

});

test("CSP permits only the Cloudflare beacon script path", async ({ page }) => {
	const response = await page.goto("/architecture.html");
	const policy = response?.headers()["content-security-policy"] ?? "";
	const scriptSrc = policy.split(";").map(part => part.trim()).find(part => part.startsWith("script-src ")) ?? "";
	expect(scriptSrc).toBe("script-src 'self' https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/");
	expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
	await page.route("https://static.cloudflareinsights.com/**", route => route.fulfill({ contentType: "application/javascript", body: "window.rkBeaconFixture = true;" }));
	await page.evaluate(() => {
		const script = document.createElement("script");
		script.src = "https://static.cloudflareinsights.com/beacon.min.js/v1234567890";
		document.head.append(script);
	});
	await expect.poll(() => page.evaluate(() => (window as unknown as { rkBeaconFixture?: boolean }).rkBeaconFixture)).toBe(true);
});
