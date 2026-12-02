import { describe, expect, it } from "vitest";
import i18nSource from "../public/i18n.js?raw";
import indexHtml from "../public/index.html?raw";
import roadmapHtml from "../public/roadmap.html?raw";
import architectureHtml from "../public/architecture.html?raw";
import appSource from "../public/app.js?raw";
import roadmapSource from "../public/roadmap.js?raw";
import architectureSource from "../public/architecture.js?raw";
import { translatePublicContent } from "../public/content-i18n.js";

const htmlSources = [indexHtml, roadmapHtml, architectureHtml];
const scriptSources = [appSource, roadmapSource, architectureSource];

function loadI18n(storedLocale: string | null = null) {
  const listeners = new Map<string, Function>();
  const attributes: Array<{ dataset: Record<string, string>; setAttribute: (key: string, value: string) => void; textContent?: string; children?: unknown[]; childNodes?: Array<{ nodeType: number; textContent: string }> }> = [];
  const document = {
    documentElement: { lang: "" },
    querySelectorAll(selector: string) {
      const datasetKey: Record<string, string> = {
        "[data-i18n]": "i18n", "[data-i18n-placeholder]": "i18nPlaceholder", "[data-i18n-aria-label]": "i18nAriaLabel",
        "[data-i18n-title]": "i18nTitle", "[data-i18n-alt]": "i18nAlt", "[data-i18n-content]": "i18nContent"
      };
      return attributes.filter((item) => item.dataset[datasetKey[selector]]);
    },
    addEventListener(name: string, callback: Function) { listeners.set(name, callback); },
    querySelector() { return null; }
  };
  const storage = new Map<string, string>();
  if (storedLocale) storage.set("rustkore.locale", storedLocale);
  const context = {
    document,
    window: { dispatchEvent() {} },
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    CustomEvent: class { constructor(public type: string, public init: unknown) {} },
    Intl
  };
  new Function("window", "document", "localStorage", "CustomEvent", i18nSource)(context.window, document, context.localStorage, context.CustomEvent);
  return { api: (context.window as any).RustKoreI18n, storage, document, listeners, attributes };
}

describe("interface translations", () => {
  it("keeps complete EN and PT-BR catalogs and all statically referenced keys", () => {
    const { api } = loadI18n();
    const english = Object.keys(api.catalog.en).sort();
    expect(Object.keys(api.catalog["pt-BR"]).sort()).toEqual(english);
    for (const key of english) {
      const parameters = (value: string) => [...value.matchAll(/\{([\w.-]+)\}/g)].map((match) => match[1]).sort();
      expect(parameters(api.catalog["pt-BR"][key]), `translation parameters for ${key}`).toEqual(parameters(api.catalog.en[key]));
    }
    const missing: string[] = [];
    for (const [index, source] of htmlSources.entries()) {
      const file = ["index.html", "roadmap.html", "architecture.html"][index];
      for (const match of source.matchAll(/data-i18n(?:-[\w-]+)?="([\w.-]+)"/g)) if (!(match[1] in api.catalog.en)) missing.push(`${file}: ${match[1]}`);
    }
    for (const [index, source] of scriptSources.entries()) {
      const file = ["app.js", "roadmap.js", "architecture.js"][index];
      for (const match of source.matchAll(/\bt\(["']([\w.-]+)["']/g)) if (!(match[1] in api.catalog.en)) missing.push(`${file}: ${match[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it("persists the locale, updates the document language and formats localized values", () => {
    const { api, storage, document } = loadI18n();
    api.setLocale("pt-BR");
    expect(storage.get("rustkore.locale")).toBe("pt-BR");
    expect(document.documentElement.lang).toBe("pt-BR");
    expect(api.status("blocked")).toBe("Bloqueada");
    expect(api.complexity("extra_large")).toBe("Muito grande");
    expect(api.number(1234.5)).toContain(",");
    expect(api.dateTime(1796219404)).toContain("2026");
    expect(api.relativeTime(Date.now() / 1000 - 3600)).toMatch(/hora/);
    expect(api.duration(4698)).toMatch(/1 h.*18 min/);
    api.setLocale("invalid");
    expect(api.locale).toBe("pt-BR");
  });

  it("translates administrative controls and Architecture decision actions", () => {
    const { api } = loadI18n();
    api.setLocale("pt-BR");
    expect(api.t("admin.dynamic.searchByTask")).toBe("Pesquise por ID, título ou módulo");
    expect(api.t("admin.dynamic.verifyIntegration")).toBe("Verificar integração");
    expect(api.t("admin.dynamic.saveTaskChanges")).toBe("Salvar alterações da tarefa");
    expect(api.t("architecture.recordSupersession")).toBe("Registrar substituição");
    expect(api.t("architecture.evidenceNeededOnePerLine")).toBe("Evidências necessárias · uma por linha");
    expect(architectureSource).toContain('t("architecture.selectedAlternative")');
    expect(architectureSource).toContain('t("architecture.reviewPrivateProposal")');
    expect(appSource).toContain('t("admin.dynamic.verifyIntegration")');
    expect(appSource).toContain('t("admin.dynamic.searchByTask")');
  });

  it("translates labels without removing nested form controls", () => {
    const { api, attributes } = loadI18n();
    const select = { nodeType: 1, textContent: "" };
    const labelText = { nodeType: 3, textContent: "Category" };
    const label = {
      dataset: { i18n: "roadmap.category" },
      children: [select],
      childNodes: [labelText, select],
      setAttribute() {}
    };
    attributes.push(label);
    api.setLocale("pt-BR");
    expect(labelText.textContent.trim()).toBe("Categoria");
    expect(label.children).toContain(select);
  });

  it("translates public editorial text only while its source revision still matches", () => {
    const source = "A community-built Rust reimplementation of useful OpenKore capabilities, with a new architecture and no promise of legacy compatibility.";
    expect(translatePublicContent("element", "rustkore", "description", source, "pt-BR")).toContain("reimplementação comunitária");
    expect(translatePublicContent("element", "rustkore", "description", "Edited public description", "pt-BR")).toBe("Edited public description");
    expect(translatePublicContent("element", "rustkore", "description", source, "en")).toBe(source);
    expect(translatePublicContent("element", "unknown", "name", "New element", "pt-BR")).toBe("New element");
  });

  it("translates curated architecture details and relationship meanings with source-matched fallback", () => {
    const responsibility = "FrameBuffer incrementally separates bounded frames from byte input without treating TCP reads as messages.";
    expect(translatePublicContent("element", "protocol", "responsibilities", [responsibility], "pt-BR")[0]).toContain("FrameBuffer separa incrementalmente");
    expect(translatePublicContent("element", "protocol", "responsibilities", ["A newer public responsibility."], "pt-BR")).toEqual(["A newer public responsibility."]);
    const meaning = "Transport → Protocol. Byte chunks enter the Sans-I/O framing and codec boundary; Transport does not interpret packet semantics.";
    expect(translatePublicContent("relationship", "transport-protocol-inbound", "meaning", meaning, "pt-BR")).toContain("Blocos de bytes entram");
    expect(translatePublicContent("relationship", "new-public-relation", "meaning", "New relation meaning", "pt-BR")).toBe("New relation meaning");
  });

  it("translates public decision rationale, evidence, and alternatives only while source content matches", () => {
    const motivation = "Full polling spends CPU while idle; evaluating on every packet risks event storms and reentrancy.";
    expect(translatePublicContent("decision", "D04", "motivation", motivation, "pt-BR")).toContain("O polling contínuo consome CPU");
    const evidence = ["Measure idle CPU, burst handling, p99 decision latency, and delay for urgent operations."];
    expect(translatePublicContent("decision", "D04", "evidence", evidence, "pt-BR")[0]).toContain("Medir o uso de CPU");
    expect(translatePublicContent("alternative", "D14-A2", "name", "TOML", "pt-BR")).toBe("TOML");
    expect(translatePublicContent("alternative", "D14-A1", "tradeoffs", ["A different, newer trade-off."], "pt-BR")).toEqual(["A different, newer trade-off."]);
  });

  it("translates curated public Roadmap content and release criteria with source-matched fallback", () => {
    const criterion = "Connect to a server.";
    expect(translatePublicContent("releaseAcceptance", "prototype.acceptance.001", "description", criterion, "pt-BR")).toBe("Conecte-se a um servidor.");
    expect(translatePublicContent("releaseAcceptance", "prototype.acceptance.001", "description", "A revised criterion.", "pt-BR")).toBe("A revised criterion.");
    const title = "Authentication";
    expect(translatePublicContent("feature", "networking.authentication", "title", title, "pt-BR")).toBe("Autenticação");
  });

  it("exposes accessible, paginated Roadmap search and direct capability anchors", () => {
    for (const id of ["roadmap-search", "roadmap-search-results", "roadmap-search-status", "roadmap-search-list", "roadmap-search-more"]) expect(roadmapHtml).toContain(`id="${id}"`);
    expect(roadmapHtml).toMatch(/roadmap-search-status[^>]*role="status"/);
    expect(roadmapSource).toContain("#feature/");
    expect(roadmapSource).toContain("searchFeatures(true)");
  });
});
