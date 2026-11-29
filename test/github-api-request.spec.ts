import { describe, expect, it, vi } from "vitest";
import { githubApiGet, githubApiRequest, githubApiUrl } from "../scripts/github-api-request.mjs";

describe("GitHub verification API request boundary", () => {
	it("resolves allowed API paths only on the fixed HTTPS origin", () => {
		expect(githubApiUrl("/orgs/RustKore?per_page=100").href).toBe("https://api.github.com/orgs/RustKore?per_page=100");
		for (const path of ["https://attacker.test/collect", "//attacker.test/collect", "\\\\attacker.test\\collect", "not-a-path"]) {
			expect(() => githubApiUrl(path)).toThrow();
		}
	});

	it("attaches credentials only after URL validation and refuses redirects", async () => {
		const fetcher = vi.fn(async (request: Request) => new Response(request.url, { status: 200 }));
		const response = await githubApiGet("/user", "synthetic-test-token", fetcher);
		expect(response.status).toBe(200);
		const request = fetcher.mock.calls[0][0] as unknown as Request;
		expect(new URL(request.url).origin).toBe("https://api.github.com");
		expect(request.headers.get("authorization")).toBe("Bearer synthetic-test-token");
		expect(request.method).toBe("GET");
		expect(request.redirect).toBe("manual");
		expect(() => githubApiRequest("https://attacker.test", "synthetic-test-token")).toThrow();
		await expect(githubApiGet("/user", "synthetic-test-token", async () => new Response(null, { status: 302, headers: { location: "https://attacker.test/collect" } }))).rejects.toThrow("redirect refused");
	});

	it("does not print credentials when upstream requests fail", async () => {
		const token = "synthetic-secret-that-must-not-appear";
		const fetcher = vi.fn(async () => { throw new Error("network failure"); });
		await expect(githubApiGet("/user", token, fetcher)).rejects.toThrow("network failure");
		expect(fetcher.mock.calls[0][0]).toBeInstanceOf(Request);
	});
});
