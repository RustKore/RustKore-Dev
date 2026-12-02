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

function loadShell(pathname: string, hash = "") {
  const anchors = ["/#overview", "/roadmap.html", "/architecture.html", "/#tasks", "/#pipeline", "/#contributors", "/#get-started"].map((href) => new Anchor(href));
  const header = { querySelectorAll: () => anchors };
  const nodes = new Map<string, any>([
    [".site-header", header], ["#login-link", { hidden: false }], ["#account-nav", { hidden: true }], ["#admin-nav", { hidden: true }],
    ["#logout-button", { hidden: true, addEventListener() {} }], ["#account-label", { textContent: "" }], [".account-menu", { open: true }]
  ]);
  const document = { querySelector: (selector: string) => nodes.get(selector) ?? null };
  const window: any = { RustKoreUI: { getSession: async () => null }, RustKoreI18n: { t: () => "Public workspace", bindSelect() {} }, addEventListener() {} };
  const location = { pathname, hash, assign() {} };
  new Function("window", "document", "location", shellSource)(window, document, location);
  return anchors;
}

describe("shared site navigation", () => {
  it.each([
    ["/", "#overview", "/#overview"],
    ["/roadmap", "", "/roadmap.html"],
    ["/roadmap.html", "", "/roadmap.html"],
    ["/architecture", "", "/architecture.html"],
    ["/architecture.html", "", "/architecture.html"],
  ])("marks %s%s as the current navigation item", (path, hash, expectedHref) => {
    const links = loadShell(path, hash);
    expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual([expectedHref]);
  });
});
