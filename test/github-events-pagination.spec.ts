import { describe, expect, it } from "vitest";
import { GITHUB_PUBLIC_REPOSITORIES, nextPageFromLink } from "../src/github-events";

const repository = GITHUB_PUBLIC_REPOSITORIES.find((item) => item.name === "RustKore/RustKore")!;

function responseFor(path: string, query: string) {
	return new Response("[]", { headers: { link: `<https://api.github.com${path}?${query}>; rel="next"` } });
}

describe("GitHub event pagination links", () => {
	it("accepts the documented repository ID route for the expected issues repository", () => {
		const response = responseFor(`/repositories/${repository.id}/issues`, "per_page=20&page=2&sort=created&direction=asc&state=all");
		expect(nextPageFromLink(response, repository, "issue", null, 1)).toBe(2);
	});

	it("accepts repository ID routes for releases while rejecting another repository ID", () => {
		const valid = responseFor(`/repositories/${repository.id}/releases`, "per_page=20&page=2");
		const otherRepository = responseFor("/repositories/1472413946/issues", "per_page=20&page=2&sort=created&direction=asc&state=all");
		expect(nextPageFromLink(valid, repository, "release", null, 1)).toBe(2);
		expect(() => nextPageFromLink(otherRepository, repository, "issue", null, 1)).toThrow("invalid_response");
	});

	it("continues to accept the repository-name route", () => {
		const response = responseFor(`/repos/${repository.name}/issues`, "per_page=20&page=2&sort=updated&direction=asc&state=all&since=2026-12-08T00%3A00%3A00.000Z");
		expect(nextPageFromLink(response, repository, "issue", "2026-12-08T00:00:00.000Z", 1)).toBe(2);
	});
});
