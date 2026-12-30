import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import indexHtml from "../public/index.html?raw";
import roadmapHtml from "../public/roadmap.html?raw";
import architectureHtml from "../public/architecture.html?raw";
import appScript from "../public/app.js?raw";
import roadmapScript from "../public/roadmap.js?raw";
import siteShellScript from "../public/site-shell.js?raw";
import guidanceScript from "../public/guidance.js?raw";

describe("shared control indicators", () => {
	it("sends Roadmap mutations with the Worker's CSRF header", () => {
		expect(roadmapScript).toContain('csrfHeader: "x-csrf-token"');
		expect(roadmapScript).not.toContain("x-rustkore-csrf");
	});

	it("refreshes the selected Roadmap feature after unlinking a task", () => {
		expect(roadmapScript).toMatch(/await refresh\(\); await refreshFeatureDetails\(feature\);/);
		expect(roadmapScript).toMatch(/async function refreshFeatureDetails\(feature\)[\s\S]*?renderTable\(\);\n\}/);
	});

	it("refreshes the selected Roadmap feature after state, evidence, and link submissions", () => {
		expect(roadmapScript).toMatch(/ui\.clearFormState\(form\); form\.reset\(\); delete form\.dataset\.uiFormStateKey; await ui\.preserveFormState\(async \(\) => \{ await refresh\(\); await refreshFeatureDetails\(feature\); \}\); notice\(message\);/);
	});

	it("bypasses cached Roadmap GET responses when reloading state after mutations", () => {
		expect(roadmapScript).toContain('request(`/api/roadmap/features?${params}`, { cache: "no-store" })');
		expect(roadmapScript).toContain('request(`/api/roadmap${scenario === "demo" ? "?scenario=demo" : ""}`, { cache: "no-store" })');
	});

	it("shows the Roadmap change history only to maintainers", () => {
		expect(roadmapScript).toContain('$("#roadmap-admin").hidden = !canMaintain;');
	});

	it("keeps the task form reference across the asynchronous create request", () => {
		const handler = appScript.match(/\$\("#task-form"\)\.addEventListener\("submit", async event => \{[\s\S]*?\n\}\);/)?.[0] ?? "";
		const postRequest = handler.split('await api("/api/admin/tasks"')[1] ?? "";
		expect(handler).toContain("const formElement = event.currentTarget");
		expect(postRequest).toContain("formElement.reset()");
		expect(postRequest).not.toContain("event.currentTarget");
	});

	it("bypasses cached dashboard and task responses when refreshing after task mutations", () => {
		expect(appScript).toContain('api(`/api/tasks?${query}`, { cache: "no-store" })');
		expect(appScript).toContain('api("/api/dashboard", force ? { cache: "no-store" } : {})');
	});

	it("appends the next Administration reservation page instead of replacing the first page", () => {
		expect(appScript).toContain("reservationMore.onclick=()=>{if(reservations.nextCursor)loadAdminReservations(reservations.nextCursor,true);}");
	});

	it("restores dynamic overview metrics after static translations apply", () => {
		expect(appScript).toMatch(/document\.addEventListener\("DOMContentLoaded",\s*\(\) => \{ if \(dashboard\) updateMetrics\(dashboard\); \}\);/);
	});

	it("restores the authenticated account label after static translations apply", () => {
		expect(siteShellScript).toMatch(/document\.addEventListener\("DOMContentLoaded",\s*\(\) => \{\s*if \(accountSession && label\)\s*\{\s*setAccountLabel\(`@\$\{accountSession\.githubLogin\}`\);\s*\}\s*\}\);/);
		expect(siteShellScript).toContain('if (typeof summary.setAttribute === "function") summary.setAttribute("aria-label", value)');
	});

	it("keeps the full account label accessible beside the compact mobile label", () => {
		for (const html of [indexHtml, roadmapHtml, architectureHtml]) {
			expect(html).toContain('id="account-label" data-i18n="nav.publicWorkspace"');
			expect(html).toContain('class="account-menu-compact" aria-hidden="true" data-i18n="nav.accountMenuCompact"');
		}
		expect(siteShellScript).toContain('if (typeof summary.setAttribute === "function") summary.setAttribute("aria-label", value)');
	});

	it("keeps the account menu width fixed across authentication labels and responsive sizes", async () => {
		const [stylesResponse, controlsResponse] = await Promise.all([
			(env as any).ASSETS.fetch(new Request("https://rustkore.test/styles.css")),
			(env as any).ASSETS.fetch(new Request("https://rustkore.test/controls.css")),
		]);
		const [stylesSource, controlsSource] = await Promise.all([stylesResponse.text(), controlsResponse.text()]);
		expect(stylesSource).toMatch(/\.account-menu > summary\s*\{[^}]*width:\s*176px/);
		expect(stylesSource).toMatch(/@media \(min-width: 901px\) and \(max-width: 1199px\) \{[^}]*\}[^]*?\.account-menu > summary\s*\{\s*width:\s*150px;/);
		expect(stylesSource).toMatch(/@media \(max-width: 900px\) \{[^}]*\}[^]*?\.account-menu > summary\s*\{\s*width:\s*150px;/);
		expect(stylesSource).toMatch(/@media \(max-width: 420px\) \{[^}]*\}[^]*?\.account-menu > summary\s*\{\s*width:\s*126px;/);
		expect(controlsSource).toContain("#account-label{min-width:0;overflow:hidden;overflow-wrap:normal;text-overflow:ellipsis;white-space:nowrap}");
	});

	it("keeps Guidance available and retryable when its topic catalog fails to load", () => {
		expect(guidanceScript).toContain('catalogLoadPromise = import("/guidance/catalog.mjs")');
		expect(guidanceScript).toContain('dataset.guidanceCatalogRetry = "true"');
		expect(guidanceScript).toContain("Help topics are temporarily unavailable. Try again or reload the page.");
		expect(guidanceScript).toContain("Os assuntos de ajuda estão temporariamente indisponíveis. Tente novamente ou recarregue a página.");
	});

	it("moves the header navigation to a second row at tablet desktop widths", () => {
		return (env as any).ASSETS.fetch(new Request("https://rustkore.test/styles.css")).then(async (response: Response) => {
			const styles = await response.text();
			expect(response.status).toBe(200);
			expect(styles).toMatch(/@media\s*\(min-width:\s*901px\)\s*and\s*\(max-width:\s*1199px\)\s*\{[\s\S]*?\.site-header\s*\{[^}]*flex-wrap:\s*wrap[\s\S]*?\.site-header nav\s*\{[^}]*order:\s*3/);
		});
	});

	it.each([
		["Overview", indexHtml],
		["Roadmap", roadmapHtml],
		["Architecture", architectureHtml],
	])("loads shared chevron rules on %s", (_page, html) => {
		expect(html).toContain('href="/controls.css"');
		expect(html).toContain('class="language-icon"');
	});

	it.each([
		["Overview", indexHtml],
		["Roadmap", roadmapHtml],
		["Architecture", architectureHtml],
	])("keeps the language icon visible and its label accessible on %s", (_page, html) => {
		expect(html).toContain('class="language-icon" aria-hidden="true"');
		expect(html).not.toContain('class="sr-only" data-i18n="language.label"');
		expect(html).toContain('aria-label="Language" data-i18n-aria-label="language.label"');
	});

	it("keeps repository names and descriptions as distinct footer elements", () => {
		for (const html of [indexHtml, roadmapHtml, architectureHtml]) {
			expect(html).toMatch(/<strong>RustKore<\/strong><span data-i18n="footer\.software">/);
			expect(html).toMatch(/<strong>RustKore-DEV<\/strong><span data-i18n="footer\.platform">/);
		}
	});

	it("gives repository names and descriptions a separate layout in the MCP card", () => {
		expect(indexHtml).toContain('<div class="repo-links"><a href="https://github.com/RustKore/RustKore"');
		expect(indexHtml).toContain('<strong>RustKore</strong><span data-i18n="footer.software">');
		expect(indexHtml).toContain('<strong>RustKore-DEV</strong><span data-i18n="footer.platform">');
	});

	it("keeps the decision count separate from the button label", () => {
		expect(architectureHtml).toMatch(/class="button button-quiet decisions-toggle"[^>]*><span data-i18n="architecture\.openDecisions">Architectural decisions<\/span> <span id="decision-total">/);
	});

	it("keeps irreversible privacy treatment unavailable in the interface unless the plan explicitly enables it", () => {
		expect(appScript).toContain('currentPlan?.treatmentExecutionEnabled!==true');
		expect(appScript).toContain('t("privacy.treatmentDisabled")');
		expect(appScript).toMatch(/if\(!currentPlan\?\.readyForApproval\|\|currentPlan\?\.treatmentExecutionEnabled!==true\)return/);
	});

});
