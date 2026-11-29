import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { githubApiGet } from "./github-api-request.mjs";

export const EXPECTED_ORG_ID = 361817169;
export const EXPECTED_REPOSITORY_ID = 1472554035;
export const EXPECTED_PRIVILEGED_TEAMS = Object.freeze([
	{ name: "Maintainers", slug: "maintainers", id: 20908865, privacy: "closed", parent: null },
	{ name: "Release Managers", slug: "release-managers", id: 20908882, privacy: "closed", parent: null },
]);
const API_VERSION = "2022-11-28";
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const ROLE_ENV = Object.freeze({
	owner: "RUSTKORE_OWNER_GITHUB_LOGIN",
	maintainer: "RUSTKORE_MAINTAINER_GITHUB_LOGIN",
	releaseManager: "RUSTKORE_RELEASE_MANAGER_GITHUB_LOGIN",
	developer: "RUSTKORE_DEVELOPER_GITHUB_LOGIN",
	inherited: "RUSTKORE_INHERITED_GITHUB_LOGIN",
});

function statusForHttp(status, response) {
	if (status === 429 || status >= 500 || status === 403 && (response?.headers.get("x-ratelimit-remaining") === "0" || response?.headers.has("retry-after"))) return "inconclusive";
	return "failed";
}

function safePermissionHeader(value) {
	if (!value) return null;
	const entries = value.split(",").map((part) => part.trim()).filter(Boolean);
	if (!entries.every((entry) => /^[a-z_]+=(?:read|write|admin|none)$/.test(entry))) return null;
	return entries;
}

function safeOAuthScopes(value) {
	if (value === null) return null;
	const scopes = value.split(",").map((scope) => scope.trim()).filter(Boolean);
	return scopes.length > 0 && scopes.every((scope) => /^[a-z0-9:_-]+$/.test(scope)) ? scopes : null;
}

function parentIdentity(parent) {
	if (parent === null) return null;
	if (!parent || typeof parent !== "object") return "invalid";
	return Number.isSafeInteger(parent.id) ? { id: parent.id } : "invalid";
}

function cleanEndpoint(path) {
	return path
		.replace(/(\/memberships\/)[^/?]+/g, "$1{username}")
		.replace(/(\/users\/)[^/?]+/g, "$1{username}");
}

function finalResult(checks) {
	if (checks.some((check) => check.status === "failed")) return "failed";
	if (checks.some((check) => check.status === "inconclusive")) return "inconclusive";
	return "passed";
}

/**
 * Run the operational authorization verifier. All requests go through githubApiGet,
 * which fixes the method to GET, refuses redirects, and pins api.github.com.
 * The report contains only public organization/team metadata and sanitized checks.
 */
export async function verifyGithubOrganization({
	token,
	identities = {},
	fetcher = fetch,
	now = () => performance.now(),
	pageSize = PAGE_SIZE,
	maxPages = MAX_PAGES,
} = {}) {
	if (typeof token !== "string" || !token.trim()) throw new TypeError("GITHUB_API_TOKEN is required");
	if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new TypeError("pageSize must be between 1 and 100");
	if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100) throw new TypeError("maxPages must be between 1 and 100");

	const checks = [];
	const callMetrics = [];
	let effectiveScopes = null;
	let effectiveScopesSource = "not exposed by the GitHub response; verify the token grant in GitHub settings";
	const addCheck = (name, status, details = {}) => checks.push({ name, status, ...details });

	async function get(path, name, { allowNotFound = false } = {}) {
		const started = now();
		let response;
		try {
			response = await githubApiGet(path, token, fetcher);
		} catch {
			const durationMs = Math.max(0, Math.round(now() - started));
			callMetrics.push({ method: "GET", endpoint: cleanEndpoint(path), httpStatus: null, durationMs });
			addCheck(name, "inconclusive", { endpoint: cleanEndpoint(path), detail: "request unavailable or redirect refused" });
			return { outcome: "inconclusive", data: null, response: null };
		}
		const durationMs = Math.max(0, Math.round(now() - started));
		const requiredPermissions = safePermissionHeader(response.headers.get("x-accepted-github-permissions"));
		const oauthScopes = safeOAuthScopes(response.headers.get("x-oauth-scopes"));
		if (path === "/user" && oauthScopes !== null) {
			effectiveScopes = oauthScopes;
			effectiveScopesSource = "X-OAuth-Scopes response header (classic OAuth/PAT scopes only)";
		}
		const metric = {
			method: "GET",
			endpoint: cleanEndpoint(path),
			httpStatus: response.status,
			durationMs,
			...(requiredPermissions ? { endpointRequiredPermissions: requiredPermissions } : {}),
		};
		const rateLimit = Number(response.headers.get("x-ratelimit-limit"));
		const rateRemaining = Number(response.headers.get("x-ratelimit-remaining"));
		if (Number.isFinite(rateLimit) && rateLimit > 0) metric.rateLimit = { limit: rateLimit, remaining: Number.isFinite(rateRemaining) ? rateRemaining : null };
		callMetrics.push(metric);
		if (allowNotFound && response.status === 404) {
			addCheck(name, "passed", { endpoint: cleanEndpoint(path), httpStatus: 404, detail: "membership absent" });
			return { outcome: "not_found", data: null, response };
		}
		if (!response.ok) {
			const httpOutcome = statusForHttp(response.status, response);
			addCheck(name, httpOutcome, { endpoint: cleanEndpoint(path), httpStatus: response.status, detail: response.status === 401 ? "token invalid or expired" : httpOutcome === "inconclusive" ? "temporary rate limit or GitHub service failure" : response.status === 403 ? "GitHub denied access or required permission is missing" : "GitHub did not return a successful response" });
			return { outcome: httpOutcome, data: null, response };
		}
		let data;
		try { data = await response.json(); }
		catch {
			addCheck(name, "failed", { endpoint: cleanEndpoint(path), httpStatus: response.status, detail: "response body was not valid JSON" });
			return { outcome: "failed", data: null, response };
		}
		addCheck(name, "passed", { endpoint: cleanEndpoint(path), httpStatus: response.status });
		return { outcome: "passed", data, response };
	}

	function semantic(name, condition, detail) {
		addCheck(name, condition ? "passed" : "failed", { detail });
		return Boolean(condition);
	}

	async function getPagedMembers(teamId, githubUser, label) {
		for (let page = 1; page <= maxPages; page++) {
			const path = `/organizations/${EXPECTED_ORG_ID}/team/${teamId}/members?per_page=${pageSize}&page=${page}`;
			const result = await get(path, `${label} direct-members page ${page}`);
			if (result.outcome !== "passed") return { outcome: result.outcome, pages: page, match: null };
			if (!Array.isArray(result.data)) {
				addCheck(`${label} member-page schema`, "failed", { detail: "expected a JSON array" });
				return { outcome: "failed", pages: page, match: null };
			}
			let match = null;
			if (githubUser) {
				const rows = result.data.filter((member) => Number(member?.id) === Number(githubUser.id));
				if (rows.length > 1) {
					addCheck(`${label} member identity uniqueness`, "failed", { detail: "identity appeared more than once in a page" });
					return { outcome: "failed", pages: page, match: null };
				}
				if (rows.length === 1) {
					const member = rows[0];
					const fieldsComplete = Number.isSafeInteger(Number(member.id)) && typeof member.login === "string" &&
						typeof member.inherited === "boolean" && ["member", "maintainer"].includes(member.role);
					semantic(`${label} member fields`, fieldsComplete, "requires numeric id, login, role, and boolean inherited");
					if (!fieldsComplete) return { outcome: "failed", pages: page, match: null };
					const identityMatches = member.login.toLowerCase() === githubUser.login.toLowerCase();
					semantic(`${label} member ID/login match`, identityMatches, "numeric GitHub ID and login must identify the same user");
					if (!identityMatches) return { outcome: "failed", pages: page, match: null };
					match = { inherited: member.inherited, role: member.role };
				}
			}
			if (match) return { outcome: "passed", pages: page, match };
			if (result.data.length < pageSize) return { outcome: "passed", pages: page, match: null };
		}
		addCheck(`${label} member pagination cap`, "inconclusive", { detail: `no conclusive result within ${maxPages} pages` });
		return { outcome: "inconclusive", pages: maxPages, match: null };
	}

	async function verifyTeamMembership(team, login, roleName, expectedDirect) {
		if (!login) {
			addCheck(`${roleName} identity configured`, "inconclusive", { detail: `set ${ROLE_ENV[roleName]}` });
			return null;
		}
		const userResult = await get(`/users/${encodeURIComponent(login)}`, `${roleName} GitHub identity`);
		if (userResult.outcome !== "passed") return null;
		const user = userResult.data;
		if (!Number.isSafeInteger(user?.id) || typeof user?.login !== "string" || user.login.length === 0) {
			semantic(`${roleName} identity fields`, false, "user response requires numeric id and login");
			return null;
		}
		semantic(`${roleName} identity fields`, true, "numeric id and login present");
		const organizationMembership = await get(`/orgs/RustKore/memberships/${encodeURIComponent(user.login)}`, `${roleName} organization membership`);
		if (organizationMembership.outcome !== "passed") return null;
		const organizationFieldsValid = Number(organizationMembership.data?.user?.id) === user.id &&
			organizationMembership.data?.user?.login?.toLowerCase() === user.login.toLowerCase() &&
			organizationMembership.data?.state === "active" && ["member", "admin"].includes(organizationMembership.data?.role);
	semantic(`${roleName} organization membership fields`, organizationFieldsValid, "requires matching user ID/login, active state, and a recognized member/admin role");
		if (!organizationFieldsValid) return null;
		const membershipPath = `/organizations/${EXPECTED_ORG_ID}/team/${team.id}/memberships/${encodeURIComponent(user.login)}`;
		const membership = await get(membershipPath, `${roleName} team membership`);
		if (membership.outcome !== "passed") return null;
		const stateValid = membership.data?.state === "active";
		const roleValid = ["member", "maintainer"].includes(membership.data?.role);
		semantic(`${roleName} membership response fields`, stateValid && roleValid, "requires state=active and role=member|maintainer");
		if (!stateValid || !roleValid) return null;
		const directList = await getPagedMembers(team.id, user, roleName);
		if (directList.outcome !== "passed" || !directList.match) {
			if (directList.outcome === "passed") semantic(`${roleName} direct membership`, false, "active membership must also appear in the paginated team-member list");
			return { user, state: membership.data.state, role: membership.data.role, direct: false, inherited: directList.match?.inherited ?? null, pages: directList.pages };
		}
		const direct = directList.match.inherited === false;
		semantic(`${roleName} direct membership`, direct === expectedDirect, expectedDirect ? "requires inherited=false" : "requires inherited=true");
		return { user, state: membership.data.state, role: membership.data.role, direct, inherited: directList.match.inherited, pages: directList.pages };
	}

	const actorResult = await get("/user", "PAT identity endpoint");
	let actor = null;
	if (actorResult.outcome === "passed") {
		actor = actorResult.data;
		semantic("PAT identity response fields", Number.isSafeInteger(actor?.id) && typeof actor?.login === "string" && actor.login.length > 0, "requires numeric id and login");
	}

	const orgResult = await get("/orgs/RustKore", "organization endpoint");
	let org = null;
	if (orgResult.outcome === "passed") {
		org = orgResult.data;
		semantic("organization identity", Number(org?.id) === EXPECTED_ORG_ID && org?.login === "RustKore", "expected RustKore organization ID and login");
	}

	const teamRows = [];
	let teamPages = 0;
	let teamDirectoryComplete = false;
	for (let page = 1; page <= maxPages; page++) {
		const path = page === 1 ? `/orgs/RustKore/teams?per_page=${pageSize}` : `/orgs/RustKore/teams?per_page=${pageSize}&page=${page}`;
		const result = await get(path, `organization teams page ${page}`);
		teamPages = page;
		if (result.outcome !== "passed") break;
		if (!Array.isArray(result.data)) {
			semantic("organization teams page schema", false, "expected a JSON array");
			break;
		}
		semantic(`organization teams page ${page} schema`, true, "JSON array received");
		teamRows.push(...result.data);
		if (result.data.length < pageSize) { teamDirectoryComplete = true; break; }
		if (page === maxPages) addCheck("organization team pagination cap", "inconclusive", { detail: `directory exceeded ${maxPages} pages` });
	}
	const teams = {};
	const requestedTeams = [...EXPECTED_PRIVILEGED_TEAMS, { name: "Developers", slug: null, id: null, privacy: null, parent: null }];
	for (const expected of requestedTeams) {
		const matches = teamRows.filter((team) => team?.name === expected.name);
		if (matches.length !== 1) {
			addCheck(`${expected.name} team uniqueness`, matches.length === 0 && !teamDirectoryComplete ? "inconclusive" : "failed", { detail: matches.length === 0 ? "team not found in a complete paginated directory" : "duplicate team names found" });
			continue;
		}
		const team = matches[0];
		const parent = parentIdentity(team.parent);
		const fieldsValid = Number.isSafeInteger(team.id) && team.id > 0 && typeof team.name === "string" && typeof team.slug === "string" && team.slug.length > 0 &&
			["closed", "secret"].includes(team.privacy) && parent !== "invalid";
		semantic(`${expected.name} team metadata fields`, fieldsValid, "requires id, name, slug, valid privacy, and parent=null|team object");
		if (expected.id !== null) {
			const exact = team.id === expected.id && team.slug === expected.slug && team.privacy === expected.privacy && parent === expected.parent;
			semantic(`${expected.name} pinned metadata`, exact, "ID, name, slug, privacy, and parent must match the configured policy");
		}
		teams[expected.name] = { id: team.id, name: team.name, slug: team.slug, privacy: team.privacy, parent };
	}
	const privilegedTeamList = EXPECTED_PRIVILEGED_TEAMS.filter((team) => teams[team.name]);

	let ownerResult = null;
	const ownerLogin = identities.owner ?? actor?.login ?? "";
	if (!ownerLogin) {
		addCheck("Owner identity", "inconclusive", { detail: `set ${ROLE_ENV.owner} or authenticate as an Organization Owner` });
	} else {
		const ownerUser = await get(`/users/${encodeURIComponent(ownerLogin)}`, "Owner GitHub identity");
		if (ownerUser.outcome === "passed") {
			const membership = await get(`/orgs/RustKore/memberships/${encodeURIComponent(ownerUser.data?.login ?? ownerLogin)}`, "Owner organization membership");
			if (membership.outcome === "passed") {
				const valid = Number(membership.data?.user?.id) === Number(ownerUser.data?.id) && membership.data?.user?.login?.toLowerCase() === ownerUser.data?.login?.toLowerCase() && membership.data?.state === "active" && membership.data?.role === "admin";
				addCheck("Organization Owner identity", valid ? "passed" : identities.owner ? "failed" : "inconclusive", { detail: valid ? "matching user ID, active membership, role=admin" : identities.owner ? "configured user is not an active Organization Owner" : "PAT actor is not an Owner; configure an Owner login" });
				ownerResult = valid ? { login: ownerUser.data.login } : null;
			} else if (membership.outcome === "not_found") {
				addCheck("Organization Owner identity", identities.owner ? "failed" : "inconclusive", { detail: identities.owner ? "configured account is not an organization member" : "PAT actor is not an Owner; configure an Owner login" });
			}
		}
	}

	const roleResults = {};
	for (const roleName of ["maintainer", "releaseManager"]) {
		const teamName = roleName === "maintainer" ? "Maintainers" : "Release Managers";
		const configuredLogin = identities[roleName];
		const team = teams[teamName];
		if (!team) {
			addCheck(`${roleName} identity`, "inconclusive", { detail: `${teamName} metadata is unavailable` });
			continue;
		}
		if (!configuredLogin) {
			addCheck(`${roleName} identity`, "inconclusive", { detail: `set ${ROLE_ENV[roleName]} to validate a real identity` });
			continue;
		}
		roleResults[roleName] = await verifyTeamMembership(team, configuredLogin, roleName, true);
	}

	let realInheritedMembershipObserved = false;
	if (teams.Developers) {
		if (!identities.developer) addCheck("developer identity", "inconclusive", { detail: `set ${ROLE_ENV.developer} to validate a real Developer` });
		else {
			const userResult = await get(`/users/${encodeURIComponent(identities.developer)}`, "Developer GitHub identity");
			if (userResult.outcome === "passed") {
				const identity = userResult.data;
				const active = await get(`/orgs/RustKore/memberships/${encodeURIComponent(identity?.login ?? identities.developer)}`, "Developer organization membership");
				if (active.outcome === "passed") {
					const valid = Number(active.data?.user?.id) === Number(identity?.id) && active.data?.user?.login?.toLowerCase() === identity?.login?.toLowerCase() && active.data?.state === "active" && active.data?.role === "member";
					semantic("Developer organization membership", valid, "requires matching user ID, active state, and role=member");
					const devTeamMembership = await get(`/organizations/${EXPECTED_ORG_ID}/team/${teams.Developers.id}/memberships/${encodeURIComponent(identity.login)}`, "Developer team membership");
					let developerTeamDirect = false;
					if (devTeamMembership.outcome === "passed") {
						semantic("Developer team membership fields", devTeamMembership.data?.state === "active" && ["member", "maintainer"].includes(devTeamMembership.data?.role), "requires active membership and valid role");
						const developerTeamList = await getPagedMembers(teams.Developers.id, identity, "Developer");
						developerTeamDirect = developerTeamList.outcome === "passed" && developerTeamList.match?.inherited === false;
						semantic("Developer direct membership", developerTeamDirect, "requires the identity to be listed with inherited=false");
					}
					const directPrivilegedTeams = [];
					for (const team of privilegedTeamList) {
						const capMembership = await get(`/organizations/${EXPECTED_ORG_ID}/team/${team.id}/memberships/${encodeURIComponent(identity.login)}`, `Developer exclusion from ${team.name}`, { allowNotFound: true });
						if (capMembership.outcome === "passed") {
							const teamMembership = capMembership.data;
							const membershipFieldsValid = ["member", "maintainer"].includes(teamMembership?.role) && ["active", "pending"].includes(teamMembership?.state);
							semantic(`Developer ${team.name} membership fields`, membershipFieldsValid, "requires a known role and active|pending state");
							if (membershipFieldsValid && teamMembership.state === "pending") semantic(`Developer ${team.name} pending membership`, true, "pending invitation grants no team capability");
							else if (membershipFieldsValid) {
								const direct = await getPagedMembers(team.id, identity, `Developer ${team.name}`);
								if (direct.outcome === "passed" && direct.match) {
									const inherited = direct.match.inherited === true;
									semantic(`Developer ${team.name} membership classification`, true, inherited ? "membership is inherited and grants no team capability" : "direct membership is an additional valid source of team capability");
									if (!inherited) directPrivilegedTeams.push(team.name);
									if (inherited) realInheritedMembershipObserved = true;
								} else if (direct.outcome === "passed") {
									semantic(`Developer ${team.name} membership classification`, false, "active membership response did not match paginated member list");
								}
							}
						}
					}
					roleResults.developer = { active: valid, directInDevelopers: developerTeamDirect, directPrivilegedTeams, capabilitiesFromDirectTeams: directPrivilegedTeams.flatMap((name) => name === "Maintainers" ? ["review", "maintain"] : ["release"]) };
				} else if (active.outcome === "not_found") addCheck("Developer organization membership", "failed", { detail: "configured Developer is not an organization member" });
			}
		}
	}
	if (identities.inherited) {
		const team = teams.Maintainers;
		if (!team) addCheck("inherited membership identity", "inconclusive", { detail: "Maintainers team metadata is unavailable" });
		else {
			const inherited = await verifyTeamMembership(team, identities.inherited, "inherited", false);
			if (inherited?.inherited === true) {
				semantic("real inherited membership semantics", inherited.state === "active" && inherited.direct === false, "active membership must be flagged inherited=true and confer no direct team capability");
				realInheritedMembershipObserved = true;
				roleResults.inherited = { status: "validated", membershipState: inherited.state, inherited: true };
			} else if (inherited) semantic("real inherited membership semantics", false, "configured identity was not an inherited member of Maintainers");
		}
	} else if (realInheritedMembershipObserved) {
		semantic("real inherited membership semantics", true, "a real identity was active in a privileged team with inherited=true");
		roleResults.inherited = { status: "validated via Developer identity", inherited: true };
	}
	else addCheck("real inherited membership semantics", "inconclusive", { detail: `set ${ROLE_ENV.inherited} or provide a Developer identity whose membership is inherited from a child team` });

	const repoResult = await get("/repos/RustKore/RustKore", "software repository metadata access");
	let repo = null;
	if (repoResult.outcome === "passed") {
		repo = repoResult.data;
		semantic("software repository identity", Number(repo?.id) === EXPECTED_REPOSITORY_ID && repo?.full_name === "RustKore/RustKore", "expected pinned repository ID and canonical name");
		if (typeof repo?.default_branch === "string" && repo.default_branch) {
			const branchCommit = await get(`/repos/RustKore/RustKore/commits/${encodeURIComponent(repo.default_branch)}`, "commit endpoint sample");
			if (branchCommit.outcome === "passed" && typeof branchCommit.data?.sha === "string" && /^[a-f0-9]{40}$/i.test(branchCommit.data.sha)) {
				const commit = await get(`/repos/RustKore/RustKore/commits/${branchCommit.data.sha}`, "commit SHA endpoint sample");
				semantic("commit response fields", commit.outcome === "passed" && commit.data?.sha?.toLowerCase() === branchCommit.data.sha.toLowerCase() && Number.isSafeInteger(commit.data?.author?.id), "requires matching SHA and numeric author.id");
			} else addCheck("commit response fields", "inconclusive", { detail: "could not obtain a sample commit SHA" });
		} else addCheck("repository default branch field", "failed", { detail: "default_branch missing" });
		const pullList = await get("/repos/RustKore/RustKore/pulls?state=all&per_page=1", "pull request permission sample list");
		if (pullList.outcome === "passed" && Array.isArray(pullList.data)) {
			if (pullList.data.length === 0) addCheck("pull request detail endpoint sample", "inconclusive", { detail: "repository has no sample pull request" });
			else {
				const pullNumber = pullList.data[0]?.number;
				const pull = await get(`/repos/RustKore/RustKore/pulls/${pullNumber}`, "pull request detail endpoint sample");
				const valid = pull.outcome === "passed" && Number.isSafeInteger(pull.data?.number) && Number.isSafeInteger(pull.data?.user?.id) &&
					Number.isSafeInteger(pull.data?.base?.repo?.id) && typeof pull.data?.base?.repo?.full_name === "string" && typeof pull.data?.base?.ref === "string" && /^[a-f0-9]{40}$/i.test(pull.data?.head?.sha ?? "");
				semantic("pull request response fields", valid, "requires PR number, user.id, base repository ID/name/ref, and head SHA");
			}
		} else addCheck("pull request detail endpoint sample", "inconclusive", { detail: "could not obtain a sample pull request" });
		const content = await get("/repos/RustKore/RustKore/contents?per_page=1", "repository Contents permission sample");
		if (content.outcome === "passed" && !Array.isArray(content.data)) semantic("repository Contents response", typeof content.data?.name === "string" || Object.keys(content.data ?? {}).length === 0, "contents endpoint returned expected item or empty listing");
	}

	const requiredHeaders = callMetrics.flatMap((call) => call.endpointRequiredPermissions ?? []);
	const requiredPermissionsObserved = [...new Set(requiredHeaders)].sort();
	const callsMissingRequiredPermissionHeader = callMetrics.filter((call) => !call.endpointRequiredPermissions).length;
	if (callsMissingRequiredPermissionHeader > 0) addCheck("endpoint permission requirements", "inconclusive", { detail: `${callsMissingRequiredPermissionHeader} responses omitted X-Accepted-GitHub-Permissions; consult official endpoint documentation` });
	else addCheck("endpoint permission requirements", "passed", { detail: "X-Accepted-GitHub-Permissions captured; this describes endpoint requirements, not token grants" });

	let effectiveGrantStatus = "inconclusive";
	if (effectiveScopes !== null) {
		const disallowed = effectiveScopes.filter((scope) => !["read:org"].includes(scope));
		const readOnly = disallowed.length === 0;
		effectiveGrantStatus = readOnly ? "passed" : "failed";
		addCheck("effective classic token scopes", effectiveGrantStatus, { detail: readOnly ? "reported scopes contain only read:org" : "reported classic scopes exceed the least-privilege read-only policy" });
	} else {
		addCheck("effective PAT grants", "inconclusive", { detail: "REST responses do not expose fine-grained PAT grants; confirm the grant list in GitHub token settings" });
	}

	const totalLatencyMs = callMetrics.reduce((sum, call) => sum + call.durationMs, 0);
	const memberPagesByTeam = {};
	for (const call of callMetrics) {
		const match = call.endpoint.match(/\/team\/(\d+)\/members\?/);
		if (match) memberPagesByTeam[match[1]] = (memberPagesByTeam[match[1]] ?? 0) + 1;
	}
	const report = {
		verification: "read-only",
		apiVersion: API_VERSION,
		result: finalResult(checks),
		organization: org ? { id: org.id, login: org.login } : null,
		repository: repo ? { id: repo.id, fullName: repo.full_name } : null,
		teams: Object.values(teams),
		identities: {
			owner: ownerResult ? { status: "validated", membershipRole: "admin", membershipState: "active" } : { status: "not validated" },
			maintainer: roleResults.maintainer ? { status: roleResults.maintainer.direct ? "direct" : "not direct", membershipRole: roleResults.maintainer.role, membershipState: roleResults.maintainer.state, pages: roleResults.maintainer.pages } : { status: "not validated" },
			releaseManager: roleResults.releaseManager ? { status: roleResults.releaseManager.direct ? "direct" : "not direct", membershipRole: roleResults.releaseManager.role, membershipState: roleResults.releaseManager.state, pages: roleResults.releaseManager.pages } : { status: "not validated" },
			developer: roleResults.developer ?? { status: "not validated" },
			inheritedMembership: roleResults.inherited ?? { status: "not validated" },
		},
		pagination: { teamDirectoryPages: teamPages, memberPagesByTeam, pageSize, maxPages },
		calls: { count: callMetrics.length, totalLatencyMs, details: callMetrics },
		permissions: {
			endpointRequiredPermissions: requiredPermissionsObserved,
			effectiveGrant: { status: effectiveGrantStatus, source: effectiveScopesSource, classicScopes: effectiveScopes },
		},
		checks,
	};
	return report;
}

function parseEnvFile(source) {
	for (const line of source.split(/\r?\n/)) {
		const match = line.match(/^\s*GITHUB_API_TOKEN\s*=\s*(.*?)\s*$/);
		if (match) return match[1].replace(/^(\"|')(.*)\1$/, "$2");
	}
	return "";
}

export async function readTokenFromRestrictedFile(path) {
	let file;
	try {
		if (!Number.isInteger(constants.O_NOFOLLOW) || constants.O_NOFOLLOW === 0) {
			throw new Error("this platform cannot safely open .dev.vars without following symlinks");
		}
		file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
		const metadata = await file.stat();
		if (!metadata.isFile()) throw new Error(".dev.vars must be a regular, non-symlink file");
		if ((metadata.mode & 0o077) !== 0) throw new Error(".dev.vars permissions are too broad; use chmod 600 .dev.vars");
		return parseEnvFile(await file.readFile("utf8"));
	} catch (error) {
		if (error?.code === "ENOENT") return "";
		if (error?.code === "ELOOP") throw new Error(".dev.vars must be a regular, non-symlink file");
		throw error;
	} finally {
		await file?.close();
	}
}

async function tokenFromRestrictedDevVars() {
	return readTokenFromRestrictedFile(new URL("../.dev.vars", import.meta.url));
}

export async function runCli(env = process.env) {
	let token = env.GITHUB_API_TOKEN ?? "";
	try {
		if (!token) token = await tokenFromRestrictedDevVars();
		if (!token) {
			console.error("GITHUB_API_TOKEN is unavailable. Provide it temporarily in the environment or in an ignored .dev.vars file with mode 600.");
			return 2;
		}
		const report = await verifyGithubOrganization({ token, identities: {
			owner: env[ROLE_ENV.owner], maintainer: env[ROLE_ENV.maintainer],
			releaseManager: env[ROLE_ENV.releaseManager], developer: env[ROLE_ENV.developer], inherited: env[ROLE_ENV.inherited],
		} });
		console.log(JSON.stringify(report, null, 2));
		return report.result === "passed" ? 0 : report.result === "failed" ? 1 : 2;
	} catch (error) {
		console.error(JSON.stringify({ verification: "read-only", result: "inconclusive", reason: error instanceof Error ? error.message : "verification could not start" }, null, 2));
		return 2;
	} finally {
		token = "";
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	process.exitCode = await runCli();
}
