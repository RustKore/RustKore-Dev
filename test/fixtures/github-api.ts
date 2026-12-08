const identities = {
	"acceptance-collaborator": { id: 990001, login: "acceptance-collaborator", team: null, orgAdmin: false },
	"acceptance-maintainer": { id: 1002, login: "acceptance-maintainer", team: "Maintainers" },
	"acceptance-release": { id: 1003, login: "acceptance-release", team: "Release Managers" },
	"acceptance-architecture-reviewer": { id: 1004, login: "acceptance-architecture-reviewer", team: "Maintainers" },
	"acceptance-administrator": { id: 1005, login: "acceptance-administrator", team: null, orgAdmin: true },
	"p3-2-returning-contributor": { id: 99999001, login: "p3-2-returning-contributor", team: null, orgAdmin: false },
} as const;

type GitHubFixtureEnv = {
	GITHUB_FIXTURE_USER_ID?: string;
	GITHUB_FIXTURE_LOGIN?: string;
	GITHUB_FIXTURE_NAME?: string;
	GITHUB_FIXTURE_AVATAR_URL?: string;
	GITHUB_FIXTURE_PULL_NUMBER?: string;
	GITHUB_FIXTURE_HEAD_SHA?: string;
	GITHUB_FIXTURE_MERGED?: string;
	GITHUB_FIXTURE_MERGE_SHA?: string;
};

export function createGitHubApiFixture() {
	const requests: Array<{ method: string; path: string }> = [];
	const oauthAccessTokens = new Set<string>();
	return {
		requests,
		async fetch(request: Request, env: GitHubFixtureEnv = {}): Promise<Response> {
			const url = new URL(request.url), path = url.pathname;
			requests.push({ method: request.method, path });
			if (path === "/__fixture/health") return Response.json({ ok: true });
			if (url.hostname === "github.com" && path === "/login/oauth/access_token" && request.method === "POST") {
				const form = new URLSearchParams(await request.clone().text());
				if (form.get("grant_type") && form.get("grant_type") !== "authorization_code") return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
				if (!form.get("code") || !form.get("client_id") || !form.get("client_secret") || !form.get("redirect_uri") || !form.get("code_verifier")) return Response.json({ error: "invalid_request" }, { status: 400 });
				const oauthAccessToken = crypto.randomUUID();
				oauthAccessTokens.add(oauthAccessToken);
				return Response.json({ access_token: oauthAccessToken, token_type: "bearer", scope: "read:user" });
			}
			const fixtureId = Number(env.GITHUB_FIXTURE_USER_ID) || identities["acceptance-collaborator"].id;
			const fixtureLogin = env.GITHUB_FIXTURE_LOGIN || identities["acceptance-collaborator"].login;
			if (url.hostname === "api.github.com" && path === "/user") {
				const authorization = request.headers.get("authorization") ?? "";
				if (!oauthAccessTokens.has(authorization.replace(/^Bearer /, ""))) return Response.json({ message: "Bad credentials" }, { status: 401 });
				return Response.json({ id: fixtureId, login: fixtureLogin, name: env.GITHUB_FIXTURE_NAME || "Acceptance Collaborator", avatar_url: env.GITHUB_FIXTURE_AVATAR_URL || `https://avatars.githubusercontent.com/u/${fixtureId}` });
			}
			if (path === "/orgs/RustKore") return Response.json({ id: 361817169, login: "RustKore" });
			if (path === "/orgs/RustKore/teams") return Response.json([
				{ id: 20908865, name: "Maintainers", privacy: "closed", parent: null },
				{ id: 20908882, name: "Release Managers", privacy: "closed", parent: null },
			]);
			const membership = path.match(/^\/orgs\/RustKore\/memberships\/([^/]+)$/);
			if (membership) {
				const identity = Object.values(identities).find(value => value.login === decodeURIComponent(membership[1]));
				return identity ? Response.json({ state: "active", role: "orgAdmin" in identity && identity.orgAdmin ? "admin" : "member", user: { id: identity.id, login: identity.login } }) : new Response(null, { status: 404 });
			}
			const teamMembership = path.match(/^\/organizations\/361817169\/team\/(20908865|20908882)\/memberships\/([^/]+)$/);
			if (teamMembership) {
				const identity = Object.values(identities).find(value => value.login === decodeURIComponent(teamMembership[2]));
				const team = teamMembership[1] === "20908865" ? "Maintainers" : "Release Managers";
				return identity?.team === team ? Response.json({ state: "active", role: "member" }) : new Response(null, { status: 404 });
			}
			const teamMembers = path.match(/^\/organizations\/361817169\/team\/(20908865|20908882)\/members$/);
			if (teamMembers) {
				const team = teamMembers[1] === "20908865" ? "Maintainers" : "Release Managers";
				return Response.json(Object.values(identities).filter(value => value.team === team).map(value => ({ id: value.id, login: value.login, role: "member", inherited: false })));
			}
			if (/\/commits\//.test(path)) {
				const sha = path.split("/").at(-1)!;
				if (env.GITHUB_FIXTURE_HEAD_SHA && sha.toLowerCase() !== env.GITHUB_FIXTURE_HEAD_SHA.toLowerCase()) return new Response(null, { status: 404 });
				return Response.json({ sha, author: { id: fixtureId } });
			}
			const pull = path.match(/\/pulls\/(\d+)$/);
			if (pull && request.method === "GET") {
				const pullNumber = Number(pull[1]);
				if (env.GITHUB_FIXTURE_PULL_NUMBER && pullNumber !== Number(env.GITHUB_FIXTURE_PULL_NUMBER)) return new Response(null, { status: 404 });
				return Response.json({ user: { id: fixtureId }, base: { ref: "main", repo: { id: 1472554035, full_name: "RustKore/RustKore" } }, head: { sha: env.GITHUB_FIXTURE_HEAD_SHA || "a".repeat(40) }, merged: env.GITHUB_FIXTURE_MERGED === "false" ? false : true, merge_commit_sha: env.GITHUB_FIXTURE_MERGE_SHA || "c".repeat(40) });
			}
			return new Response("Not found", { status: 404 });
		},
	};
}

const fixture = createGitHubApiFixture();
export default { fetch: fixture.fetch };
