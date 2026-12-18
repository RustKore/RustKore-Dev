const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "../../public");
const calls = [];
const owners = {
	owner: ["collaborate", "review", "maintain", "release", "admin"],
	maintainer: ["collaborate", "review", "maintain"],
	release: ["collaborate", "release"],
	developer: ["collaborate"],
	external: ["collaborate"],
};
const timestamp = Math.floor(Date.now() / 1000);
const tokenRows = new Map();
const reservationRows = new Map();
const roles = new Set(Object.keys(owners));
// These records are synthetic and exist only in this local browser-preview server.
const sampleTasks = [
	{ id: "fixture-task-001", title: "Add transport reconnect diagnostics", module: "Networking", description: "Expose reconnect attempts and the current backoff state in session diagnostics.", acceptanceCriteria: "A deterministic fixture covers success, retry, and exhausted reconnect paths.", priority: 85, complexity: "medium", createdAt: timestamp - 86400, status: "open", state: "available", hasDependencies: false, dependencyCount: 0 },
	{ id: "fixture-task-002", title: "Document session lifecycle transitions", module: "Runtime", description: "Describe the observable lifecycle states and their transition triggers.", acceptanceCriteria: "The lifecycle note maps each state to an existing event or API response.", priority: 72, complexity: "small", createdAt: timestamp - 72000, status: "open", state: "blocked", hasDependencies: true, dependencyCount: 1 },
	{ id: "fixture-task-003", title: "Add protocol parser regression cases", module: "Protocol", description: "Cover valid, truncated, and unknown-version frames in parser tests.", acceptanceCriteria: "Tests assert parsed fields and explicit errors for malformed frames.", priority: 64, complexity: "medium", createdAt: timestamp - 54000, status: "open", state: "in_review", hasDependencies: false, dependencyCount: 0 },
	{ id: "fixture-task-004", title: "Clarify authorized profile configuration", module: "Configuration", description: "Make the profile selection constraints explicit in the setup guidance.", acceptanceCriteria: "The guidance describes the selected profile boundary and validation errors.", priority: 58, complexity: "small", createdAt: timestamp - 36000, status: "open", state: "approved", hasDependencies: false, dependencyCount: 0 },
	{ id: "fixture-task-005", title: "Add world-state snapshot tests", module: "World State", description: "Add a deterministic snapshot for actor updates and stale-state handling.", acceptanceCriteria: "The fixture covers insertion, update, removal, and stale event ordering.", priority: 78, complexity: "large", createdAt: timestamp - 18000, status: "claimed", state: "reserved", assignee: "fixture-owner", agentName: "Preview worker", hasDependencies: false, dependencyCount: 0 },
	{ id: "fixture-task-006", title: "Record transport parser baseline", module: "Networking", description: "Preserve the verified transport parser fixture in the development test suite.", acceptanceCriteria: "The fixture is deterministic and runs without a network session.", priority: 91, complexity: "small", createdAt: timestamp - 9000, status: "integrated", state: "integrated", hasDependencies: false, dependencyCount: 0 },
];
const sampleCollaborators = [
	{ id: "fixture-person-001", name: "Preview Maintainer", login: "fixture-maintainer", avatarUrl: null, suspendedAt: null, operationallyClosedAt: null, createdAt: timestamp - 2592000, integratedCount: 8, reviewCount: 3, recognitions: [] },
	{ id: "fixture-person-002", name: "Preview Contributor", login: "fixture-contributor", avatarUrl: null, suspendedAt: null, operationallyClosedAt: null, createdAt: timestamp - 1209600, integratedCount: 4, reviewCount: 1, recognitions: [] },
];
const sampleSubmissions = [
	{ id: "fixture-submission-001", taskId: "fixture-task-003", taskTitle: "Add protocol parser regression cases", commitSha: "fixturec0ffee1234567890", pullRequestUrl: null, summary: "Adds local parser regression coverage for malformed frames.", submittedAt: timestamp - 1800, status: "pending", contributor: "fixture-contributor", agentName: "Preview worker", reviewDecision: null, mergeCommitSha: null, integratedAt: null },
];
const json = (response, status, value, headers = {}) => {
	response.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
	response.end(JSON.stringify(value));
};
const tokenFixture = (tokenId, name, scope, createdAt, expiresAt, lastUsedAt, revokedAt = null) => ({
	tokenId, role: scope === "collaborate" ? "collaborator" : "reviewer", scope, name,
	createdAt, expiresAt, lastUsedAt, revokedAt, agentName: scope === "collaborate" ? name : null,
});
for (const role of roles) {
	tokenRows.set(role, [
		tokenFixture(`active-${role}`, "Primary development agent", "collaborate", timestamp - 86400, timestamp + 7776000, timestamp - 300),
		tokenFixture(`expired-${role}`, "Expired review helper", "review", timestamp - 864000, timestamp - 60, timestamp - 86400),
		tokenFixture(`revoked-${role}`, "Revoked old credential", "collaborate", timestamp - 172800, timestamp + 7776000, timestamp - 172000, timestamp - 3600),
	]);
	reservationRows.set(role, [
		{ taskId: "fixture-task-005", title: "Add world-state snapshot tests", module: "World State", complexity: "large", collaboratorLogin: `fixture-${role}`, collaboratorName: `${role} fixture`, agentName: "Preview worker", leaseStartedAt: timestamp - 7200, leaseUntil: timestamp + 1800, leaseMaxUntil: timestamp + 86400 },
	]);
}

const server = http.createServer((request, response) => {
	const url = new URL(request.url, "http://127.0.0.1"), method = request.method || "GET";
	if (url.pathname === "/__calls") return json(response, 200, calls);
	if (url.pathname.startsWith("/api/")) {
		calls.push({ method, path: url.pathname });
		const referrer = new URL(request.headers.referer || "http://127.0.0.1").searchParams;
		const role = url.searchParams.get("fixture-role") || referrer.get("fixture-role") || "owner";
		if (!roles.has(role)) return json(response, 400, { error: "unknown fixture role" });
		let bodyText = "";
		request.on("data", (chunk) => { bodyText += chunk; });
		request.on("end", () => {
			let body = {};
			try { body = bodyText ? JSON.parse(bodyText) : {}; } catch { return json(response, 400, { error: "invalid fixture JSON" }); }
			if (url.pathname === "/api/dashboard") {
				const modules = [...new Set(sampleTasks.map((task) => task.module))].map((module) => {
					const tasks = sampleTasks.filter((task) => task.module === module), count = (state) => tasks.filter((task) => task.state === state).length;
					return { module, total: tasks.length, integrated: count("integrated"), available: count("available"), blocked: count("blocked"), reserved: count("reserved"), inReview: count("in_review"), approved: count("approved") };
				});
				return json(response, 200, { summary: { total: sampleTasks.length, integrated: 1, available: 1, blocked: 1, reserved: 1, inReview: 1, approved: 1, contributors: sampleCollaborators.length, activeAgents: 1 }, modules, moduleDependencies: [{ module: "Runtime", dependsOnModule: "Networking", taskDependencies: 1 }], tasks: sampleTasks, contributors: sampleCollaborators.map(({ id, name, login, avatarUrl, createdAt, integratedCount, reviewCount }) => ({ id, name, login, avatarUrl, joinedAt: createdAt, integratedCount, reviewCount, integrated7d: integratedCount, integrated30d: integratedCount, recognitions: [] })), activeAgents: [{ taskId: "fixture-task-005", title: "Add world-state snapshot tests", module: "World State", collaboratorLogin: "fixture-owner", collaboratorName: "Preview Maintainer", agentName: "Preview worker", leaseStartedAt: timestamp - 7200, leaseUntil: timestamp + 1800 }], recentActivity: [], recentContributions: [], integrationHistory: { daily: [] }, lastUpdatedAt: timestamp });
			}
			if (url.pathname === "/api/ranking") return json(response, 200, { items: sampleCollaborators.map(({ id, name, login, avatarUrl, createdAt, integratedCount, reviewCount }) => ({ id, name, login, avatarUrl, joinedAt: createdAt, integratedCount, reviewCount, recognitions: [] })), nextCursor: null });
			if (url.pathname === "/api/tasks") {
				const query = (url.searchParams.get("q") || "").trim().toLowerCase();
				const tasks = query ? sampleTasks.filter((task) => `${task.id} ${task.title} ${task.module} ${task.description}`.toLowerCase().includes(query)) : sampleTasks;
				return json(response, 200, { tasks, nextCursor: null });
			}
			if (url.pathname === "/api/roadmap") return json(response, 200, { milestones: [], categories: [], coverage: [], summary: { total: 0 } });
			if (url.pathname === "/api/me") return json(response, 200, { authenticated: true, csrfToken: "fixture-csrf", githubLogin: `fixture-${role}`, capabilities: owners[role], personal: { agents: 1, activeCredentials: 1, reservations: 1, submissions: 1, integrated: 0, reviews: role === "owner" || role === "maintainer" ? 1 : 0, reservationsList: [{ id: `lease-${role}`, title: "Network transport reconnection", module: "Networking", leaseUntil: timestamp + 1800 }], submissionsList: [], recognitions: [] } });
			if (url.pathname === "/api/tokens" && method === "GET") return json(response, 200, { tokens: tokenRows.get(role) });
			if (url.pathname === "/api/tokens" && method === "POST") {
				const created = { tokenId: crypto.randomUUID(), role: body.scope === "collaborate" ? "collaborator" : "reviewer", scope: body.scope, name: body.name || "Named development credential", token: `fixture_${crypto.randomBytes(24).toString("hex")}`, createdAt: timestamp, expiresAt: timestamp + 7776000 };
				tokenRows.get(role).unshift(tokenFixture(created.tokenId, created.name, created.scope, created.createdAt, created.expiresAt, null));
				return json(response, 201, created);
			}
			const rotate = url.pathname.match(/^\/api\/tokens\/([^/]+)\/rotate$/);
			if (rotate && method === "POST") {
				const previous = tokenRows.get(role).find((token) => token.tokenId === decodeURIComponent(rotate[1]));
				if (!previous || previous.revokedAt || previous.expiresAt <= timestamp) return json(response, 404, { error: "credential unavailable" });
				previous.revokedAt = timestamp;
				const replacement = { tokenId: crypto.randomUUID(), role: previous.role, scope: previous.scope, name: previous.name, token: `fixture_${crypto.randomBytes(24).toString("hex")}`, createdAt: timestamp, expiresAt: timestamp + 7776000 };
				tokenRows.get(role).unshift(tokenFixture(replacement.tokenId, replacement.name, replacement.scope, replacement.createdAt, replacement.expiresAt, null));
				return json(response, 200, replacement);
			}
			const revoke = url.pathname.match(/^\/api\/tokens\/([^/]+)$/);
			if (revoke && method === "DELETE") {
				const token = tokenRows.get(role).find((item) => item.tokenId === decodeURIComponent(revoke[1]));
				if (!token) return json(response, 404, { error: "credential unavailable" });
				token.revokedAt = timestamp;
				return json(response, 200, { revoked: true });
			}
			if (url.pathname === "/api/admin/reservations" && method === "GET") return json(response, 200, { reservations: reservationRows.get(role), nextCursor: null });
			const extend = url.pathname.match(/^\/api\/admin\/reservations\/([^/]+)\/extend$/);
			if (extend && method === "POST") {
				const lease = reservationRows.get(role).find((item) => item.taskId === decodeURIComponent(extend[1]));
				if (!lease || typeof body.reason !== "string" || body.reason.length < 8) return json(response, 400, { error: "reservation or reason invalid" });
				lease.leaseMaxUntil += Number(body.seconds); lease.leaseUntil = Math.min(lease.leaseMaxUntil, lease.leaseUntil + Number(body.seconds));
				return json(response, 200, { extended: true, leaseMaxUntil: lease.leaseMaxUntil });
			}
			const release = url.pathname.match(/^\/api\/admin\/reservations\/([^/]+)\/release$/);
			if (release && method === "POST") {
				const index = reservationRows.get(role).findIndex((item) => item.taskId === decodeURIComponent(release[1]));
				if (index < 0 || typeof body.reason !== "string" || body.reason.length < 8) return json(response, 400, { error: "reservation or reason invalid" });
				reservationRows.get(role).splice(index, 1);
				return json(response, 200, { released: true });
			}
			if (url.pathname === "/api/admin/submissions") return json(response, 200, { submissions: sampleSubmissions });
			if (url.pathname === "/api/admin/collaborators") return json(response, 200, { collaborators: sampleCollaborators });
			if (url.pathname === "/api/admin/context") return json(response, 200, { content: "LOCAL PREVIEW ONLY — synthetic context for inspecting administration layouts. No production project records are loaded or changed." });
			if (url.pathname === "/api/admin/roadmap/catalog") return json(response, 200, { catalogVersion: "local-preview-1", sourceRevision: "fixture-only", importedAt: timestamp - 86400, totalRequirements: 278 });
			return json(response, 404, { error: "fixture route not found" });
		});
		return;
	}
	const relative = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
	const file = path.resolve(root, relative);
	if (!file.startsWith(`${root}${path.sep}`)) { response.writeHead(403); return response.end(); }
	const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };
	fs.readFile(file, (error, data) => {
		if (error) { response.writeHead(404); return response.end("not found"); }
		const content = relative === "index.html" ? data.toString("utf8").replace("</body>", `<script>window.__fixturePrompts=["4","M3.6 local extension justification","M3.6 local release justification"];window.prompt=()=>window.__fixturePrompts.shift()??null;</script></body>`) : data;
		response.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" }); response.end(content);
	});
});

const port = Number(process.env.PORT || 8898);
server.listen(port, "127.0.0.1", () => console.log(`account UI fixture listening on http://127.0.0.1:${port}`));
