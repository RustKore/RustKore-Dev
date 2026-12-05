import { afterEach, describe, expect, it, vi } from "vitest";
import uiSource from "../public/ui-common.js?raw";

class TestNode {
	tagName = "DIV";
  className = "";
  dataset: Record<string, string> = {};
  textContent = "";
  attributes = new Map<string, string>();
  children: TestNode[] = [];
	required = false;
	disabled = false;
	checked = false;
	selected = false;
	multiple = false;
	hidden = false;
  append(...nodes: TestNode[]) { this.children.push(...nodes); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
	removeAttribute(name: string) { this.attributes.delete(name); }
}

function loadUi() {
  const document = { createElement: () => new TestNode(), createElementNS: () => new TestNode(), querySelector: () => null };
  const window: Record<string, unknown> = {};
  new Function("window", "document", "Node", uiSource)(window, document, TestNode);
  return { ui: window.RustKoreUI as any, window };
}

afterEach(() => vi.unstubAllGlobals());

describe("shared UI helpers", () => {
	it("builds the MCP endpoint from the active site origin", () => {
		const { ui } = loadUi();
		expect(ui.mcpEndpoint("http://localhost:8787")).toBe("http://localhost:8787/mcp");
		expect(ui.mcpEndpoint("https://rustkore.dev")).toBe("https://rustkore.dev/mcp");
	});

  it("creates text and SVG nodes safely and ignores inline event attributes", () => {
    const { ui } = loadUi();
    const child = ui.el("span", {}, "child");
    const text = ui.el("div", { class: "safe", onclick: "alert(1)", title: "label" }, "<img src=x>", child);
    expect(text.className).toBe("safe");
    expect(text.textContent).toBe("<img src=x>");
    expect(text.attributes.has("onclick")).toBe(false);
    expect(text.attributes.get("title")).toBe("label");
    expect(text.children).toEqual([child]);
    const svg = ui.svg("text", { x: 12 }, "literal <text>");
    expect(svg.textContent).toBe("literal <text>");
    expect(svg.attributes.get("x")).toBe("12");
  });

	it("uses HTML boolean attributes by presence while preserving ARIA and data values", () => {
		const { ui } = loadUi();
		const field = ui.el("input", { required: "", disabled: false, checked: true, selected: true, multiple: true, hidden: false, value: "draft", "aria-pressed": false, "data-state": false });
		expect(field.required).toBe(true);
		expect(field.attributes.has("required")).toBe(true);
		expect(field.disabled).toBe(false);
		expect(field.attributes.has("disabled")).toBe(false);
		expect(field.checked).toBe(true);
		expect(field.selected).toBe(true);
		expect(field.multiple).toBe(true);
		expect(field.hidden).toBe(false);
		expect(field.attributes.get("value")).toBe("draft");
		expect(field.attributes.get("aria-pressed")).toBe("false");
		expect(field.attributes.get("data-state")).toBe("false");
	});

  it("preserves same-origin, CSRF, and Origin headers when submitting a mutation", async () => {
    const { ui } = loadUi();
    let observed: { url: string; options: RequestInit } | undefined;
    vi.stubGlobal("location", { origin: "https://rustkore.test" });
    vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
      observed = { url, options };
      return { ok: true, status: 200, json: async () => ({ saved: true }) };
    });
    const result = await ui.request("/api/example", { method: "POST", body: JSON.stringify({ value: "x" }) }, { csrfToken: "csrf-test", csrfHeader: "x-rustkore-csrf", includeOrigin: true });
    const headers = new Headers(observed?.options.headers);
    expect(result).toEqual({ saved: true });
    expect(observed?.url).toBe("/api/example");
    expect(observed?.options.credentials).toBe("same-origin");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-rustkore-csrf")).toBe("csrf-test");
    expect(headers.get("origin")).toBe("https://rustkore.test");
  });

  it("sends JSON Content-Type for bodyless delete and logout requests", async () => {
    const { ui } = loadUi();
    const observed: Array<{ method: string; options: RequestInit }> = [];
    vi.stubGlobal("location", { origin: "https://rustkore.test" });
    vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
      observed.push({ method: String(options.method), options });
      return { ok: true, status: 200, json: async () => ({ revoked: true }) };
    });
    for (const method of ["DELETE", "POST"]) {
      const path = method === "DELETE" ? "/api/tokens/test-token" : "/api/logout";
      const result = await ui.request(path, { method }, { csrfToken: "csrf-test", includeOrigin: true });
      expect(result).toEqual({ revoked: true });
    }
    for (const request of observed) {
      const headers = new Headers(request.options.headers);
      expect(request.options.body).toBeUndefined();
      expect(headers.get("content-type")).toBe("application/json");
      expect(headers.get("x-csrf-token")).toBe("csrf-test");
      expect(headers.get("origin")).toBe("https://rustkore.test");
    }
  });

  it("localizes API errors by their reported cause instead of treating every conflict as a stale revision", async () => {
    const { ui, window } = loadUi();
    const messages: Record<string, string> = {
      "common.revisionConflict": "revision conflict",
      "common.dependenciesPending": "dependencies pending",
      "common.evidenceRequired": "evidence required",
      "common.stateConflict": "state conflict",
      "common.permissionDenied": "permission denied",
      "common.requestFormatRejected": "request format rejected",
      "common.githubValidationFailed": "GitHub validation failed",
    };
    (window as any).RustKoreI18n = { t: (key: string) => messages[key] || key };
    (globalThis as any).location = { origin: "https://rustkore.test" };
    for (const [status, error, expected] of [
      [409, "Feature state changed concurrently; reload and retry", "revision conflict"],
      [409, "A dependency is still blocked", "dependencies pending"],
      [409, "A public validation evidence URL is required before verification", "evidence required"],
      [409, "This item cannot be changed in its current state", "state conflict"],
      [409, "Pull request head SHA does not match the submitted commit SHA", "GitHub validation failed"],
      [403, "Forbidden: insufficient capability", "permission denied"],
      [415, "Content-Type: application/json is required", "request format rejected"],
    ] as const) {
      vi.stubGlobal("fetch", async () => ({ ok: false, status, json: async () => ({ error, ...(error.includes("head SHA") ? { code: "github_validation_failed" } : {}) }) }));
      await expect(ui.request("/api/example")).rejects.toThrow(expected);
    }
  });

  it("always re-enables a reusable submit button after success or failure", async () => {
    const { ui } = loadUi(), button = { disabled: false };
    await ui.withSubmitButton(button, async () => "saved");
    expect(button.disabled).toBe(false);
    await expect(ui.withSubmitButton(button, async () => { throw new Error("failed"); })).rejects.toThrow("failed");
    expect(button.disabled).toBe(false);
  });
});
