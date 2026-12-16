import { describe, expect, it } from "vitest";
import shellSource from "../public/site-shell.js?raw";

class Anchor {
  attributes = new Map<string, string>();
  classes = new Set<string>();
  classList = { add: (value: string) => this.classes.add(value), remove: (value: string) => this.classes.delete(value) };
  constructor(private href: string) { this.attributes.set("href", href); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  get hash() { return this.href.includes("#") ? this.href.slice(this.href.indexOf("#")) : ""; }
}

function loadShell(pathname: string, hash = "", session: any = null, status = session ? "ready" : "visitor") {
  const anchors = ["/#overview", "/roadmap.html", "/architecture.html", "/#tasks", "/#community"].map((href) => new Anchor(href));
	let headerHeight = 66.2;
	let resize: (() => void) | null = null;
	let observedHeader: unknown = null;
	let domReady: (() => void) | null = null;
	const header = { querySelectorAll: () => anchors, getBoundingClientRect: () => ({ height: headerHeight }) };
  const summary = { title: "", attributes: new Map<string, string>(), setAttribute(name: string, value: string) { this.attributes.set(name, value); }, removeAttribute(name: string) { this.attributes.delete(name); } };
  const nodes = new Map<string, any>([
    [".site-header", header], ["#login-link", { hidden: false }], ["#account-nav", { hidden: true }], ["#admin-nav", { hidden: true }],
    ["#logout-button", { hidden: true, addEventListener() {} }], ["#account-label", { textContent: "" }], [".account-menu-compact", { textContent: "Account" }], [".account-menu", { open: true, querySelector: () => summary }]
  ]);
	const rootStyles = new Map<string, string>();
	const document = { documentElement: { style: { setProperty: (key: string, value: string) => rootStyles.set(key, value) } }, querySelector: (selector: string) => nodes.get(selector) ?? null, addEventListener: (type: string, listener: () => void) => { if (type === "DOMContentLoaded") domReady = listener; } };
	const events: any[] = [];
	const window: any = { RustKoreUI: { getSessionContext: async () => ({ status, session: status === "ready" ? session : null }) }, RustKoreI18n: { t: () => "Public workspace", bindSelect() {} }, addEventListener() {}, dispatchEvent: (event: any) => events.push(event) };
  const location = { pathname, hash, assign() {} };
	class TestCustomEvent { constructor(public type: string, public init: any) {} get detail() { return this.init.detail; } }
	const priorResizeObserver = (globalThis as any).ResizeObserver;
	(globalThis as any).ResizeObserver = class {
		constructor(callback: () => void) { resize = callback; }
		observe(target: unknown) { observedHeader = target; }
	};
	try { new Function("window", "document", "location", "CustomEvent", shellSource)(window, document, location, TestCustomEvent); }
	finally {
		if (priorResizeObserver === undefined) delete (globalThis as any).ResizeObserver;
		else (globalThis as any).ResizeObserver = priorResizeObserver;
	}
  return { anchors, rootStyles, events, get observedHeader() { return observedHeader; }, resize: () => resize?.(), domReady: () => domReady?.(), accountLabel: nodes.get("#account-label"), accountSummary: summary, adminNav: nodes.get("#admin-nav"), setHeaderHeight: (height: number) => { headerHeight = height; } };
}

describe("shared site navigation", () => {
  it.each([
    ["/", "#overview", "/#overview"],
    ["/roadmap", "", "/roadmap.html"],
    ["/roadmap.html", "", "/roadmap.html"],
    ["/architecture", "", "/architecture.html"],
    ["/architecture.html", "", "/architecture.html"],
  ])("marks %s%s as the current navigation item", (path, hash, expectedHref) => {
		const { anchors: links } = loadShell(path, hash);
    expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual([expectedHref]);
  });

	it.each([
			["collaborator", ["collaborate"], true],
		["release manager", ["release"], true],
		["maintainer", ["maintain"], false],
		["administrator", ["admin"], false],
	])("shows Administration only to authorized %s sessions", async (_role, capabilities, hidden) => {
		const shell = loadShell("/", "", { authenticated: true, githubLogin: "fixture", capabilities });
		await Promise.resolve();
		await Promise.resolve();
		expect(shell.adminNav.hidden).toBe(hidden);
		expect(shell.accountSummary.title).toBe("@fixture");
		expect(shell.accountSummary.attributes.get("aria-label")).toBe("@fixture");
	});

	it("tracks the sticky header height for fragment navigation as responsive rows change", () => {
		const shell = loadShell("/");
		expect(shell.rootStyles.get("--site-header-anchor-offset")).toBe("67px");
		expect(shell.observedHeader).toBeDefined();
		shell.setHeaderHeight(168.4);
		shell.resize();
		expect(shell.rootStyles.get("--site-header-anchor-offset")).toBe("169px");
	});

	it("publishes the shared session to contextual guidance on secondary pages", async () => {
		const session = { authenticated: true, githubLogin: "contributor", personal: { activeCredentials: 1 } };
		const shell = loadShell("/architecture.html", "", session);
		await Promise.resolve();
		await Promise.resolve();
		expect(shell.events.some((event) => event.type === "rustkore:accountcontextchange" && event.detail.status === "ready" && event.detail.session === session)).toBe(true);
	});

	it("restores the authenticated account label after static translations", async () => {
		const session = { authenticated: true, githubLogin: "contributor", personal: { activeCredentials: 1 } };
		const shell = loadShell("/architecture.html", "", session);
		await Promise.resolve();
		await Promise.resolve();
		shell.accountLabel.textContent = "Public workspace";
		shell.domReady();
		expect(shell.accountLabel.textContent).toBe("@contributor");
		expect(shell.accountSummary.title).toBe("@contributor");
		expect(shell.accountSummary.attributes.get("aria-label")).toBe("@contributor");
	});

	it.each(["visitor", "unavailable"]) ("preserves the %s session state for contextual guidance", async (status) => {
		const shell = loadShell("/architecture.html", "", null, status);
		await Promise.resolve();
		await Promise.resolve();
		expect(shell.events.some((event) => event.type === "rustkore:accountcontextchange" && event.detail.status === status && event.detail.session === null)).toBe(true);
	});

});
