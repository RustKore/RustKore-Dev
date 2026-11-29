import { describe, expect, it } from "vitest";
import { verifyGithubOrganization } from "../scripts/verify-github-organization.mjs";

const token = "synthetic-never-report-this-token";
const commitSha = "a".repeat(40);

function response(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
	return new Response(JSON.stringify(data), { status, headers: {
		"content-type": "application/json",
		"x-accepted-github-permissions": "members=read",
		...extraHeaders,
	} });
}

function team(id: number, name: string, slug: string) {
	return { id, name, slug, privacy: "closed", parent: null };
}

function baseGitHubMock(options: { badInheritedField?: boolean; badSlug?: boolean; missingMembershipRole?: boolean; omitScopeHeader?: boolean; pendingReleaseForDeveloper?: boolean } = {}) {
	const teams = [
		team(20908865, "Maintainers", options.badSlug ? "maintainers-renamed" : "maintainers"),
		team(20908882, "Release Managers", "release-managers"),
		team(1234567, "Developers", "developers"),
	];
	const maintainerMembers = [
		{ id: 101, login: "member-a", role: "member", inherited: false },
		{ id: 102, login: "member-b", role: "member", inherited: false },
		{ id: 2, login: "person-developer-004", role: "member", ...(options.badInheritedField ? {} : { inherited: true }) },
		{ id: 3, login: "person-maintainer-002", role: "maintainer", ...(options.badInheritedField ? {} : { inherited: false }) },
	];
	const calls: Request[] = [];
	const headers = options.omitScopeHeader ? { "x-accepted-github-permissions": "members=read" } : { "x-accepted-github-permissions": "members=read", "x-oauth-scopes": "read:org" };
	const fetcher = async (request: Request) => {
		calls.push(request);
		const url = new URL(request.url), path = url.pathname;
		if (request.method !== "GET") throw new Error("test observed non-GET request");
		if (path === "/user") return response({ id: 11, login: "pat-actor" }, 200, headers);
		if (path === "/orgs/RustKore") return response({ id: 361817169, login: "RustKore", type: "Organization" });
		if (path === "/orgs/RustKore/teams") {
			const page = Number(url.searchParams.get("page") ?? "1");
			const size = Number(url.searchParams.get("per_page"));
			const start = (page - 1) * size;
			return response(teams.slice(start, start + size));
		}
		if (path.startsWith("/users/")) {
			const login = decodeURIComponent(path.split("/").at(-1)!);
			const ids: Record<string, number> = { "person-owner-001": 1, "person-maintainer-002": 3, "person-release-003": 4, "person-developer-004": 2, "person-inherited-005": 2 };
			return response({ id: ids[login], login });
		}
		const orgMembership = path.match(/^\/orgs\/RustKore\/memberships\/([^/]+)$/);
		if (orgMembership) {
			const login = decodeURIComponent(orgMembership[1]);
			const memberships: Record<string, { id: number; role: string }> = {
				"person-owner-001": { id: 1, role: "admin" },
				"person-maintainer-002": { id: 3, role: "member" },
				"person-release-003": { id: 4, role: "member" },
				"person-developer-004": { id: 2, role: "member" },
			};
			const member = memberships[login];
			return member ? response({ user: { id: member.id, login }, state: "active", role: member.role }) : response({ message: "Not Found" }, 404);
		}
		const teamMembership = path.match(/^\/organizations\/361817169\/team\/(\d+)\/memberships\/([^/]+)$/);
		if (teamMembership) {
			const id = Number(teamMembership[1]), login = decodeURIComponent(teamMembership[2]);
			if (id === 20908865 && login === "person-maintainer-002") return response({ state: "active", role: "maintainer" });
			if (id === 20908865 && login === "person-developer-004") return response({ state: "active", ...(options.missingMembershipRole ? {} : { role: "member" }) });
			if (id === 20908882 && login === "person-release-003") return response({ state: "active", role: "member" });
			if (id === 20908882 && login === "person-developer-004" && options.pendingReleaseForDeveloper) return response({ state: "pending", role: "member" });
			if (id === 1234567 && login === "person-developer-004") return response({ state: "active", ...(options.missingMembershipRole ? {} : { role: "member" }) });
			return response({ message: "Not Found" }, 404);
		}
		const members = path.match(/^\/organizations\/361817169\/team\/(\d+)\/members$/);
		if (members) {
			const id = Number(members[1]), page = Number(url.searchParams.get("page")), size = Number(url.searchParams.get("per_page"));
			const rows = id === 20908865 ? maintainerMembers : id === 20908882 ? [{ id: 4, login: "person-release-003", role: "member", inherited: false }] : [{ id: 2, login: "person-developer-004", role: "member", inherited: false }];
			return response(rows.slice((page - 1) * size, page * size));
		}
		if (path === "/repos/RustKore/RustKore") return response({ id: 1472554035, full_name: "RustKore/RustKore", default_branch: "main" });
		if (path === "/repos/RustKore/RustKore/commits/main" || path === `/repos/RustKore/RustKore/commits/${commitSha}`) return response({ sha: commitSha, author: { id: 11 } }, 200, { "x-accepted-github-permissions": "contents=read,metadata=read" });
		if (path === "/repos/RustKore/RustKore/pulls") return response([{ number: 12 }], 200, { "x-accepted-github-permissions": "pull_requests=read,metadata=read" });
		if (path === "/repos/RustKore/RustKore/pulls/12") return response({ number: 12, user: { id: 11 }, base: { repo: { id: 1472554035, full_name: "RustKore/RustKore" }, ref: "main" }, head: { sha: commitSha } }, 200, { "x-accepted-github-permissions": "pull_requests=read,metadata=read" });
		if (path === "/repos/RustKore/RustKore/contents") return response([{ name: "README.md" }], 200, { "x-accepted-github-permissions": "contents=read,metadata=read" });
		throw new Error(`Unexpected test endpoint ${path}`);
	};
	return { fetcher, calls };
}

const identities = { owner: "person-owner-001", maintainer: "person-maintainer-002", releaseManager: "person-release-003", developer: "person-developer-004" };

describe("read-only GitHub organization authorization verifier", () => {
	it("checks exact Worker endpoints, paginates, validates direct/inherited membership, and sanitizes identities", async () => {
		const { fetcher, calls } = baseGitHubMock();
		let tick = 0;
		const report = await verifyGithubOrganization({ token, identities, fetcher, pageSize: 2, now: () => tick++ });
		expect(report.result).toBe("passed");
		expect(report.teams).toEqual(expect.arrayContaining([
			{ id: 20908865, name: "Maintainers", slug: "maintainers", privacy: "closed", parent: null },
			{ id: 20908882, name: "Release Managers", slug: "release-managers", privacy: "closed", parent: null },
		]));
		expect(report.identities.maintainer).toMatchObject({ status: "direct", membershipState: "active", membershipRole: "maintainer", pages: 2 });
		expect(report.identities.releaseManager).toMatchObject({ status: "direct", membershipState: "active" });
		expect(report.identities.developer).toMatchObject({ active: true, directInDevelopers: true, directPrivilegedTeams: [], capabilitiesFromDirectTeams: [] });
		expect(report.identities.inheritedMembership).toMatchObject({ status: "validated via Developer identity", inherited: true });
		expect(report.pagination.teamDirectoryPages).toBe(2);
		expect(report.pagination.memberPagesByTeam["20908865"]).toBeGreaterThanOrEqual(4);
		expect(report.calls.count).toBe(calls.length);
		expect(report.calls.details.every((call: any) => call.method === "GET" && typeof call.durationMs === "number")).toBe(true);
		expect(report.permissions.endpointRequiredPermissions).toEqual(expect.arrayContaining(["members=read", "contents=read", "metadata=read", "pull_requests=read"]));
		expect(report.permissions.effectiveGrant).toMatchObject({ status: "passed", classicScopes: ["read:org"] });
		expect(calls.every((request) => request.method === "GET")).toBe(true);
		expect(calls.some((request) => new URL(request.url).pathname === "/organizations/361817169/team/20908865/memberships/person-maintainer-002")).toBe(true);
		expect(calls.some((request) => new URL(request.url).pathname === "/organizations/361817169/team/20908865/members")).toBe(true);
		expect(calls.some((request) => new URL(request.url).pathname === "/orgs/RustKore/teams" && new URL(request.url).search === "?per_page=2")).toBe(true);
		const serialized = JSON.stringify(report);
		for (const secret of [token, "person-owner-001", "person-maintainer-002", "person-release-003", "person-developer-004", "pat-actor"]) expect(serialized).not.toContain(secret);
	});

	it("fails when privileged team metadata is incomplete or mismatched", async () => {
		const { fetcher } = baseGitHubMock({ badSlug: true });
		const report = await verifyGithubOrganization({ token, identities, fetcher, pageSize: 2 });
		expect(report.result).toBe("failed");
		expect(report.checks).toContainEqual(expect.objectContaining({ name: "Maintainers pinned metadata", status: "failed" }));
	});

	it("fails closed when the implementation-required inherited or membership fields are missing", async () => {
		const missingInherited = baseGitHubMock({ badInheritedField: true });
		const report = await verifyGithubOrganization({ token, identities, fetcher: missingInherited.fetcher, pageSize: 2 });
		expect(report.result).toBe("failed");
		expect(report.checks.some((check: any) => check.name === "maintainer member fields" && check.status === "failed")).toBe(true);

		const missingRole = baseGitHubMock({ missingMembershipRole: true });
		const incomplete = await verifyGithubOrganization({ token, identities, fetcher: missingRole.fetcher, pageSize: 2 });
		expect(incomplete.result).toBe("failed");
		expect(incomplete.checks.some((check: any) => check.name === "Developer team membership fields" && check.status === "failed")).toBe(true);
	});

	it("reports inconclusive rather than passing when effective PAT grants are not exposed", async () => {
		const { fetcher } = baseGitHubMock({ omitScopeHeader: true });
		const report = await verifyGithubOrganization({ token, identities, fetcher, pageSize: 2 });
		expect(report.result).toBe("inconclusive");
		expect(report.permissions.effectiveGrant.status).toBe("inconclusive");
	});

	it("reports transient GitHub outages as inconclusive", async () => {
		const { fetcher } = baseGitHubMock();
		const unavailable = async (request: Request) => new URL(request.url).pathname === "/orgs/RustKore/teams"
			? response({ message: "temporarily unavailable" }, 503)
			: fetcher(request);
		const report = await verifyGithubOrganization({ token, identities, fetcher: unavailable, pageSize: 2 });
		expect(report.result).toBe("inconclusive");
		expect(report.checks).toContainEqual(expect.objectContaining({ name: "organization teams page 1", status: "inconclusive", httpStatus: 503 }));
	});

	it("treats 403 rate limits as inconclusive and pending team invitations as non-privileged", async () => {
		const baseline = baseGitHubMock({ pendingReleaseForDeveloper: true });
		const limited = async (request: Request) => new URL(request.url).pathname === "/orgs/RustKore/teams"
			? response({ message: "rate limited" }, 403, { "x-ratelimit-remaining": "0" })
			: baseline.fetcher(request);
		const unavailable = await verifyGithubOrganization({ token, identities, fetcher: limited, pageSize: 2 });
		expect(unavailable.result).toBe("inconclusive");
		expect(unavailable.checks).toContainEqual(expect.objectContaining({ name: "organization teams page 1", status: "inconclusive", httpStatus: 403 }));

		const pending = await verifyGithubOrganization({ token, identities, fetcher: baseline.fetcher, pageSize: 2 });
		expect(pending.result).toBe("passed");
		expect(pending.checks).toContainEqual(expect.objectContaining({ name: "Developer Release Managers pending membership", status: "passed" }));
		expect(pending.identities.developer.directPrivilegedTeams).toEqual([]);
	});
});
