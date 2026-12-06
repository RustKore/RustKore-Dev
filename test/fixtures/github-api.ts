const identities = {
	"acceptance-collaborator": { id: 1001, login: "acceptance-collaborator", team: null, orgAdmin: false },
	"acceptance-maintainer": { id: 1002, login: "acceptance-maintainer", team: "Maintainers" },
	"acceptance-release": { id: 1003, login: "acceptance-release", team: "Release Managers" },
	"acceptance-architecture-reviewer": { id: 1004, login: "acceptance-architecture-reviewer", team: "Maintainers" },
	"acceptance-administrator": { id: 1005, login: "acceptance-administrator", team: null, orgAdmin: true },
} as const;

export default {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url), path = url.pathname;
		if (path === "/__fixture/health") return Response.json({ ok: true });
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
		if (/\/commits\//.test(path)) return Response.json({ sha: path.split("/").at(-1), author: { id: 1001 } });
		if (/\/pulls\//.test(path) && request.method === "GET") return Response.json({ user: { id: 1001 }, base: { ref: "main", repo: { id: 1472554035, full_name: "RustKore/RustKore" } }, head: { sha: "a".repeat(40) }, merged: true, merge_commit_sha: "c".repeat(40) });
		return new Response("Not found", { status: 404 });
	},
};
