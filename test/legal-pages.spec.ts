import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";

const assets = (env as any).ASSETS;
const noDatabase = {
	prepare() { throw new Error("legal documents must not access D1"); },
} as unknown as D1Database;
const legalEnv = { rustkore_db: noDatabase, ASSETS: assets } as any;

describe("public legal documents", () => {
	it.each([
		["/terms", "Terms of Service", "lang=\"en\"", "December 6, 2026"],
		["/terms?lang=pt-BR", "Termos de Serviço", "lang=\"pt-BR\"", "6 de dezembro de 2026"],
		["/privacy", "Privacy Policy", "lang=\"en\"", "December 6, 2026"],
		["/privacy?lang=pt-BR", "Política de Privacidade", "lang=\"pt-BR\"", "6 de dezembro de 2026"],
	])("serves %s without authentication or D1", async (path, title, htmlLang, effectiveDate) => {
		const response = await worker.fetch(new Request(`https://rustkore.test${path}`), legalEnv);
		const html = await response.text();
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/html");
		expect(response.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
		expect(response.headers.get("set-cookie")).toBeNull();
		expect(response.headers.get("location")).toBeNull();
		expect(html).toContain(`<html ${htmlLang}>`);
		expect(html).toContain(`<h1>${title}</h1>`);
		expect(html).toContain(effectiveDate);
		expect(html).not.toContain("Not yet in effect");
		expect(html).not.toContain("Documento ainda não vigente");
		expect(html).toContain('rel="canonical"');
		expect(html).toContain('href="/controls.css"');
		expect(html).toContain('class="language-icon" aria-hidden="true"');
		expect(html).not.toContain("visually-hidden");
		expect(html).toContain("href=\"/terms\"");
		expect(html).toContain("href=\"/privacy\"");
		expect(html).toContain("id=\"main\"");
		expect(html).not.toContain("id=\"app-root\"");
	});

	it("returns the selected document directly for HEAD and rejects writes", async () => {
		const head = await worker.fetch(new Request("https://rustkore.test/terms", { method: "HEAD" }), legalEnv);
		expect(head.status).toBe(200);
		expect(await head.text()).toBe("");
		const post = await worker.fetch(new Request("https://rustkore.test/privacy", { method: "POST" }), legalEnv);
		expect(post.status).toBe(405);
	});

	it("does not turn a browser revalidation into a missing-page response", async () => {
		const response = await worker.fetch(new Request("https://rustkore.test/privacy"), legalEnv);
		const validator = response.headers.get("etag");
		expect(validator).toBeTruthy();
		const revalidated = await worker.fetch(new Request("https://rustkore.test/privacy", { headers: { "if-none-match": validator! } }), legalEnv);
		expect(revalidated.status).toBe(200);
		expect(await revalidated.text()).toContain("Privacy Policy");
	});

	it.each([
		["terms", "Terms of Service"],
		["privacy", "Privacy Policy"],
	])("keeps the English and Brazilian Portuguese %s structures aligned", async (path, canonicalTitle) => {
		const englishResponse = await worker.fetch(new Request(`https://rustkore.test/${path}`), legalEnv);
		const portugueseResponse = await worker.fetch(new Request(`https://rustkore.test/${path}?lang=pt-BR`), legalEnv);
		const [english, portuguese] = await Promise.all([englishResponse.text(), portugueseResponse.text()]);
		const sectionIds = (html: string) => [...html.matchAll(/<section id="([^"]+)">/g)].map((match) => match[1]);
		expect(english).toContain(`<h1>${canonicalTitle}</h1>`);
		expect(english).toContain(`href="https://rustkore.dev/${path}"`);
		expect(portuguese).toContain('lang="pt-BR"');
		expect(portuguese).toContain("href=\"/" + path + "?lang=en\"");
		expect(sectionIds(portuguese)).toEqual(sectionIds(english));
		expect(sectionIds(english).length).toBeGreaterThan(10);
	});
});
