import { describe, expect, it } from "vitest";
import indexHtml from "../public/index.html?raw";
import roadmapHtml from "../public/roadmap.html?raw";
import architectureHtml from "../public/architecture.html?raw";
import roadmapScript from "../public/roadmap.js?raw";

describe("shared control indicators", () => {
	it("sends Roadmap mutations with the Worker's CSRF header", () => {
		expect(roadmapScript).toContain('csrfHeader: "x-csrf-token"');
		expect(roadmapScript).not.toContain("x-rustkore-csrf");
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

});
