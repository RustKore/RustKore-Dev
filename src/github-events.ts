type Database = D1Database;
type GitHubEventEnv = { GITHUB_API_TOKEN?: string; DISCORD_INITIAL_BACKFILL_ENABLED?: string; github_api?: { fetch(request: Request): Promise<Response> } };
type Usage = { restCalls: number; d1Queries: number };
type Repository = { id: string; name: "RustKore/RustKore" };
type PollSource = {
	source_key: string; repository_id: string; repository_name: Repository["name"]; entity_type: "issue" | "pull_request" | "release";
	activated_at: number; watermark: string | null; scan_since: string | null; page: number; initialized: number; next_attempt_at: number;
};
type BackfillSource = { source_key: string; repository_id: string; repository_name: Repository["name"]; entity_type: "issue" | "pull_request"; page: number };

// GitHub numeric repository IDs were verified from the public repository API. Names are
// retained as a second identity check so a transfer, rename, or lookalike repo fails closed.
export const GITHUB_PUBLIC_REPOSITORIES: readonly Repository[] = [
	{ id: "1472554035", name: "RustKore/RustKore" },
];
const API = "https://api.github.com";
const API_VERSION = "2026-03-10";
const PER_PAGE = 20;
const PR_PER_PAGE = 5;
const BACKFILL_PER_PAGE = 20;
const PAGE_TIMEOUT_MS = 2_500;
const RETRY_SECONDS = 30;

type PublicIssue = {
	id: number; number: number; title: string; body: string | null; state: string; html_url: string; repository_url: string;
	state_reason?: string | null; created_at: string; updated_at: string; pull_request?: unknown; labels: Array<{ name?: unknown }>;
};
type PublicRelease = {
	id: number; name: string | null; tag_name: string; body: string | null; html_url: string; draft: boolean; prerelease: boolean;
	created_at: string; updated_at?: string; published_at: string | null;
	assets: Array<{ name?: unknown; browser_download_url?: unknown }>;
};
type PublicPullRequest = {
	id: number; number: number; title: string; body: string | null; state: "open" | "closed"; html_url: string;
	created_at: string; updated_at: string; draft: boolean; merged_at: string | null; head: { sha?: string };
	requested_reviewers?: unknown[];
	labels: Array<{ name?: unknown }>;
};
type Snapshot = {
	repository: string; repositoryId: string; remoteId: string; issueNumber?: number; tagName?: string; pullRequest?: boolean; draft?: boolean; mergedAt?: string | null; headSha?: string; reviewState?: string; requestedReviewers?: number; checkState?: string; checksPassed?: number; checksFailed?: number; checksPending?: number; title: string; body: string;
	state: string; labels: string[]; url: string; createdAt: string; updatedAt: string; publishedAt: string | null;
	prerelease: boolean; downloads: Array<{ name: string; url: string }>;
};

function iso(epochSeconds: number) { return new Date(epochSeconds * 1000).toISOString(); }
function parseEpoch(value: unknown) {
	if (typeof value !== "string") return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}
function safePullRequest(pull: PublicPullRequest, repository: Repository): Snapshot | null {
	if (!Number.isSafeInteger(pull.id) || pull.id <= 0 || !Number.isSafeInteger(pull.number) || pull.number <= 0
		|| typeof pull.title !== "string" || !["open", "closed"].includes(pull.state) || typeof pull.draft !== "boolean"
		|| typeof pull.head?.sha !== "string" || !/^[0-9a-f]{40}$/i.test(pull.head.sha)
		|| !new RegExp(`^https://github\\.com/${repository.name}/pull/${pull.number}/?$`, "i").test(pull.html_url)) return null;
	const createdAt = parseEpoch(pull.created_at), updatedAt = parseEpoch(pull.updated_at), mergedAt = pull.merged_at ? parseEpoch(pull.merged_at) : null;
	if (createdAt === null || updatedAt === null || pull.merged_at && mergedAt === null) return null;
	return {
		repository: repository.name, repositoryId: repository.id, remoteId: String(pull.id), issueNumber: pull.number, pullRequest: true,
		draft: pull.draft, mergedAt: mergedAt === null ? null : iso(mergedAt), headSha: pull.head.sha,
		requestedReviewers: Array.isArray(pull.requested_reviewers) ? pull.requested_reviewers.length : 0,
		title: boundedString(pull.title, 500), body: boundedString(pull.body, 20_000), state: pull.merged_at ? "merged" : pull.state,
		labels: Array.isArray(pull.labels) ? pull.labels.slice(0, 30).flatMap((label) => typeof label?.name === "string" ? [label.name.slice(0, 100)] : []) : [],
		url: `https://github.com/${repository.name}/pull/${pull.number}`, createdAt: iso(createdAt), updatedAt: iso(updatedAt),
		publishedAt: null, prerelease: false, downloads: [],
	};
}
async function addPullRequestSummary(snapshot: Snapshot, env: GitHubEventEnv, usage: Usage, budget: number): Promise<Snapshot> {
	if (!snapshot.pullRequest || !snapshot.issueNumber || !snapshot.headSha) return snapshot;
	const path = "/repos/"+snapshot.repository+"/pulls/"+snapshot.issueNumber;
	const nextPage=(response:Response,expectedPaths:ReadonlySet<string>,page:number)=>{
		const match=(response.headers.get("link")??"").match(/<([^>]+)>\s*;\s*rel="next"/i);if(!match)return null;
		const url=new URL(match[1]),next=Number(url.searchParams.get("page"));
		if(url.origin!==API||!expectedPaths.has(url.pathname)||url.searchParams.get("per_page")!=="100"||!Number.isSafeInteger(next)||next!==page+1)throw new Error("invalid_response");return next;
	};
	const canonicalPath=(pathname:string)=>new Set([pathname,pathname.replace(`/repos/${snapshot.repository}/`,`/repositories/${snapshot.repositoryId}/`)]);
	const reviews=new Map<number,{state:string;submitted:number;id:number}>();let reviewComplete=false,reviewObserved=false;
	try{let page=1;while(page<=5&&usage.restCalls<budget){const result=await githubGet<Array<{id?:number;user?:{id?:number};state?:string;submitted_at?:string}>>(path+"/reviews?per_page=100&page="+page,env,usage,budget);const value=result.value;if(!Array.isArray(value)||value.length>100)throw new Error("invalid_response");reviewObserved=true;
		for(const review of value){if(!Number.isSafeInteger(review?.user?.id)||!Number.isSafeInteger(review?.id)||typeof review.state!=="string")continue;const state=review.state.toUpperCase();if(!["APPROVED","CHANGES_REQUESTED","DISMISSED","COMMENTED"].includes(state))continue;const submitted=parseEpoch(review.submitted_at)??0,id=review.user!.id!,candidate={state,submitted,id:review.id!},prior=reviews.get(id);if(state==="COMMENTED"&&(prior?.state==="APPROVED"||prior?.state==="CHANGES_REQUESTED"||prior?.state==="DISMISSED"))continue;if(!prior||submitted>prior.submitted||submitted===prior.submitted&&candidate.id>prior.id)reviews.set(id,candidate);}
		const next=nextPage(result.response,canonicalPath(path+"/reviews"),page);if(next===null){reviewComplete=true;break;}page=next;}}
	catch(error){if(!(error instanceof Error)||!["identity_mismatch","upstream_rejected"].includes(error.message))throw error;}
	const current=[...reviews.values()].filter(row=>row.state==="APPROVED"||row.state==="CHANGES_REQUESTED"),hasChanges=current.some(row=>row.state==="CHANGES_REQUESTED"),hasApproval=current.some(row=>row.state==="APPROVED"),hasOther=[...reviews.values()].some(row=>row.state==="COMMENTED"||row.state==="DISMISSED");
	const reviewState=!reviewObserved?"Unavailable":!reviewComplete?hasChanges?"Incomplete · changes requested observed":hasApproval?"Incomplete · approval observed":"Incomplete":hasChanges?"Changes requested":hasApproval?"Approved (reviewer decision)":hasOther?"Reviewed":"No review recorded";
	let checks:{passed:number;failed:number;pending:number}|null=null,checkState="Unavailable";
	try{let page=1,totalCount:number|null=null,complete=false,unknown=false;const collected:Array<{status?:string;conclusion?:string|null}>=[];while(page<=3&&usage.restCalls<budget){const route="/repos/"+snapshot.repository+"/commits/"+snapshot.headSha+"/check-runs?per_page=100&page="+page;const result=await githubGet<{total_count?:number;check_runs?:Array<{status?:string;conclusion?:string|null}>}>(route,env,usage,budget);const value=result.value;if(!Array.isArray(value.check_runs)||value.check_runs.length>100)throw new Error("invalid_response");if(page===1)totalCount=Number.isSafeInteger(value.total_count)?value.total_count!:null;collected.push(...value.check_runs);const next=nextPage(result.response,canonicalPath("/repos/"+snapshot.repository+"/commits/"+snapshot.headSha+"/check-runs"),page);if(next===null){complete=true;break;}page=next;}
		if(totalCount===null)checkState="Unavailable";else if(totalCount===0){checkState="No checks reported";checks={passed:0,failed:0,pending:0};}else{checks={passed:0,failed:0,pending:0};for(const check of collected){if(check.status!=="completed"){checks.pending++;continue;}if(["success","neutral","skipped"].includes(check.conclusion??""))checks.passed++;else if(["failure","timed_out","action_required","cancelled","startup_failure","stale"].includes(check.conclusion??""))checks.failed++;else unknown=true;}const partial=!complete||collected.length<totalCount;if(checks.failed)checkState=partial?"Failing (partial)":"Failing";else if(unknown||partial)checkState="Incomplete";else if(checks.pending)checkState="Pending";else checkState=checks.passed===totalCount?"Passing":"Incomplete";}}
	catch(error){if(!(error instanceof Error)||!["identity_mismatch","upstream_rejected"].includes(error.message))throw error;}
	return {...snapshot,reviewState,checkState,checksPassed:checks?.passed,checksFailed:checks?.failed,checksPending:checks?.pending};
}
function boundedString(value: unknown, max: number) { return typeof value === "string" ? value.slice(0, max) : ""; }
async function contentHash(value: Snapshot, active = true) {
	const bytes = new TextEncoder().encode(JSON.stringify({ ...value, active }));
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function safeIssue(issue: PublicIssue, repository: Repository): Snapshot | null {
	if (issue.pull_request || !Number.isSafeInteger(issue.id) || issue.id <= 0 || !Number.isSafeInteger(issue.number) || issue.number <= 0
		|| typeof issue.title !== "string" || typeof issue.state !== "string" || !["open", "closed"].includes(issue.state)
		|| issue.repository_url !== `${API}/repos/${repository.name}` || typeof issue.html_url !== "string"
		|| !new RegExp(`^https://github\\.com/${repository.name}/issues/${issue.number}/?$`, "i").test(issue.html_url)) return null;
	const createdAt = parseEpoch(issue.created_at), updatedAt = parseEpoch(issue.updated_at);
	if (createdAt === null || updatedAt === null) return null;
	return {
		repository: repository.name, repositoryId: repository.id, remoteId: String(issue.id), issueNumber: issue.number,
		title: boundedString(issue.title, 500), body: boundedString(issue.body, 20_000), state: issue.state === "closed" && issue.state_reason === "completed" ? "resolved" : issue.state,
		labels: Array.isArray(issue.labels) ? issue.labels.slice(0, 30).flatMap((label) => typeof label?.name === "string" ? [label.name.slice(0, 100)] : []) : [],
		url: `https://github.com/${repository.name}/issues/${issue.number}`, createdAt: iso(createdAt), updatedAt: iso(updatedAt),
		publishedAt: null, prerelease: false, downloads: [],
	};
}
function safeRelease(release: PublicRelease, repository: Repository): Snapshot | null {
	let releaseUrl: URL | null = null;
	try { releaseUrl = new URL(release.html_url); } catch { /* A malformed upstream URL is not publishable. */ }
	let decodedReleasePath = "";
	try { decodedReleasePath = releaseUrl ? decodeURIComponent(releaseUrl.pathname) : ""; } catch { /* Reject malformed path escapes. */ }
	if (release.draft === true || release.draft !== false || release.prerelease !== true && release.prerelease !== false
		|| !Number.isSafeInteger(release.id) || release.id <= 0 || typeof release.tag_name !== "string" || !release.tag_name.trim()
		|| !releaseUrl || releaseUrl.protocol !== "https:" || releaseUrl.hostname !== "github.com" || releaseUrl.username || releaseUrl.password
		|| releaseUrl.search || releaseUrl.hash || decodedReleasePath !== `/${repository.name}/releases/tag/${release.tag_name}`
		|| !release.published_at) return null;
	const createdAt = parseEpoch(release.created_at), publishedAt = parseEpoch(release.published_at);
	const updatedAt = parseEpoch(release.updated_at) ?? publishedAt;
	if (createdAt === null || updatedAt === null || publishedAt === null) return null;
	const downloads = Array.isArray(release.assets) ? release.assets.slice(0, 8).flatMap((asset) => {
		if (typeof asset?.name !== "string" || typeof asset.browser_download_url !== "string") return [];
		let url: URL; try { url = new URL(asset.browser_download_url); } catch { return []; }
		if (url.protocol !== "https:" || url.hostname !== "github.com" || url.username || url.password
			|| !url.pathname.startsWith(`/${repository.name}/releases/download/`)) return [];
		return [{ name: asset.name.slice(0, 120), url: url.toString() }];
	}) : [];
	return {
		repository: repository.name, repositoryId: repository.id, remoteId: String(release.id), tagName: release.tag_name,
		title: boundedString(release.name?.trim() || release.tag_name, 500), body: boundedString(release.body, 20_000), state: "published",
		labels: [], url: `https://github.com/${repository.name}/releases/tag/${encodeURIComponent(release.tag_name)}`,
		createdAt: iso(createdAt), updatedAt: iso(updatedAt), publishedAt: iso(publishedAt), prerelease: release.prerelease, downloads,
	};
}

function retrySeconds(response: Response) {
	const retryAfter = Number(response.headers.get("retry-after"));
	if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(86_400, Math.ceil(retryAfter));
	const reset = Number(response.headers.get("x-ratelimit-reset"));
	if (Number.isFinite(reset) && reset > Date.now() / 1000) return Math.min(86_400, Math.ceil(reset - Date.now() / 1000));
	return RETRY_SECONDS;
}
export function nextPageFromLink(response: Response, repository: Repository, entityType: PollSource["entity_type"], scanSince: string | null, currentPage: number) {
	const match = (response.headers.get("link") ?? "").match(/<([^>]+)>\s*;\s*rel="next"/i);
	if (!match) return null;
	const next = new URL(match[1]), collection = entityType === "issue" ? "issues" : entityType === "pull_request" ? "pulls" : "releases";
	const expectedPaths = new Set([`/repos/${repository.name}/${collection}`, `/repositories/${repository.id}/${collection}`]);
	const page = Number(next.searchParams.get("page"));
	const expectedPerPage = entityType === "pull_request" ? PR_PER_PAGE : PER_PAGE;
	const prQueryMismatch = entityType === "pull_request" && (next.searchParams.get("state") !== "all" || next.searchParams.get("sort") !== "updated" || next.searchParams.get("direction") !== "asc");
	const issueSinceMismatch = entityType === "issue" && (next.searchParams.get("state") !== "all"
		|| next.searchParams.get("sort") !== (scanSince === null ? "created" : "updated") || next.searchParams.get("direction") !== "asc"
		|| (scanSince === null ? next.searchParams.has("since") : next.searchParams.get("since") !== scanSince));
	if (next.origin !== API || !expectedPaths.has(next.pathname) || !Number.isSafeInteger(page) || page !== currentPage + 1
		|| next.searchParams.get("per_page") !== String(expectedPerPage) || issueSinceMismatch || prQueryMismatch) throw new Error("invalid_response");
	return page;
}
async function githubGet<T>(path: string, env: GitHubEventEnv, usage: Usage, budget: number): Promise<{ value: T; response: Response }> {
	if (!env.GITHUB_API_TOKEN || usage.restCalls >= budget) throw new Error(!env.GITHUB_API_TOKEN ? "configuration" : "budget_exhausted");
	if (!GITHUB_PUBLIC_REPOSITORIES.some((repo) => path === `/repos/${repo.name}` || path.startsWith(`/repos/${repo.name}/`))) throw new Error("identity_mismatch");
	const request = new Request(`${API}${path}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS), headers: {
		accept: "application/vnd.github+json", authorization: `Bearer ${env.GITHUB_API_TOKEN}`, "user-agent": "RustKore/0.1", "x-github-api-version": API_VERSION,
	} });
	usage.restCalls++;
	let response: Response;
	try { response = env.github_api ? await env.github_api.fetch(request) : await fetch(request); }
	catch { throw new Error("upstream_uncertain"); }
	if (response.status === 429 || response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after"))) {
		const error = new Error("rate_limited"); Object.assign(error, { retryAfter: retrySeconds(response) }); throw error;
	}
	if (response.status >= 500 || response.status === 408) throw new Error("upstream_uncertain");
	if (response.status >= 300 && response.status < 400) throw new Error("identity_mismatch");
	if (response.status === 401 || response.status === 403) throw new Error("upstream_rejected");
	if (!response.ok) throw new Error(response.status === 404 ? "identity_mismatch" : "upstream_rejected");
	try { return { value: await response.json<T>(), response }; } catch { throw new Error("invalid_response"); }
}

async function ensureSources(db: Database) {
	const ts = Math.floor(Date.now() / 1000);
	await db.batch(GITHUB_PUBLIC_REPOSITORIES.flatMap((repo) => {
		const types = repo.id === "1472554035" ? ["issue", "pull_request", "release"] as const : ["issue", "pull_request"] as const;
		return types.map((entityType) => db.prepare(`INSERT INTO discord_github_poll_sources(source_key,repository_id,repository_name,entity_type,activated_at,watermark,page,initialized,next_attempt_at,updated_at)
			VALUES(?,?,?,?,?,NULL,1,0,0,?) ON CONFLICT(source_key) DO NOTHING`).bind(`${repo.id}:${entityType}`, repo.id, repo.name, entityType, ts, ts));
	}));
}

async function snapshotStatements(db: Database, source: PollSource | BackfillSource, snapshot: Snapshot, activatedAt: number, eventId: string, onlyIfMissing = false) {
	const type = source.entity_type, entityId = `${source.repository_id}:${type === "issue" || type === "pull_request" ? snapshot.issueNumber : snapshot.remoteId}`;
	const state = type === "issue" ? snapshot.state === "open" ? "open" : "closed" : type === "pull_request" ? snapshot.state : "published";
	const hash = await contentHash(snapshot);
	const publicJson = JSON.stringify(snapshot);
	const remoteId = snapshot.remoteId, issueNumber = snapshot.issueNumber ?? null;
	return [
		db.prepare(`INSERT INTO discord_github_entities(entity_type,entity_id,repository_id,repository_name,remote_id,issue_number,public_json,content_hash,state,created_at,updated_at,published_at,prerelease,active,revision,last_event_id,last_operation,last_notification_required,observed_at)
			VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,1,?,CASE WHEN ?='issue' AND unixepoch(?)>=? AND ?='open' THEN 'opened' WHEN ?='release' AND unixepoch(?)>=? THEN 'published' WHEN unixepoch(?)>=? THEN 'updated' ELSE 'baseline' END,0,unixepoch())
		ON CONFLICT(entity_type,entity_id) ${onlyIfMissing ? `DO UPDATE SET repository_id=excluded.repository_id,repository_name=excluded.repository_name,remote_id=excluded.remote_id,issue_number=excluded.issue_number,public_json=excluded.public_json,content_hash=excluded.content_hash,state=excluded.state,created_at=excluded.created_at,updated_at=excluded.updated_at,published_at=excluded.published_at,prerelease=excluded.prerelease,active=1,revision=discord_github_entities.revision+1,last_event_id=excluded.last_event_id,last_operation=excluded.last_operation,last_notification_required=excluded.last_notification_required,observed_at=unixepoch()
			WHERE discord_github_entities.last_operation='baseline' AND NOT EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=excluded.entity_type AND l.entity_id=excluded.entity_id) AND NOT EXISTS(SELECT 1 FROM discord_event_outbox o WHERE o.entity_type=excluded.entity_type AND o.entity_id=excluded.entity_id)` : `DO UPDATE SET repository_id=excluded.repository_id,repository_name=excluded.repository_name,remote_id=excluded.remote_id,issue_number=excluded.issue_number,public_json=excluded.public_json,content_hash=excluded.content_hash,state=excluded.state,created_at=excluded.created_at,updated_at=excluded.updated_at,published_at=excluded.published_at,prerelease=excluded.prerelease,active=1,revision=discord_github_entities.revision+1,last_event_id=excluded.last_event_id,
			last_operation=CASE WHEN excluded.entity_type IN ('issue','pull_request') AND discord_github_entities.state<>excluded.state THEN CASE WHEN excluded.state IN ('closed','merged') THEN 'closed' ELSE 'reopened' END WHEN excluded.entity_type='release' THEN 'edited' ELSE 'updated' END,
			last_notification_required=CASE WHEN excluded.entity_type='issue' AND discord_github_entities.state<>excluded.state THEN 1 ELSE 0 END,observed_at=unixepoch()
			WHERE discord_github_entities.content_hash<>excluded.content_hash OR discord_github_entities.active<>1`}`)
		.bind(type, entityId, source.repository_id, source.repository_name, remoteId, issueNumber, publicJson, hash, state, snapshot.createdAt, snapshot.updatedAt, snapshot.publishedAt, snapshot.prerelease ? 1 : 0,
			eventId, type, snapshot.createdAt, activatedAt, state, type, snapshot.publishedAt ?? snapshot.updatedAt, activatedAt, snapshot.updatedAt, activatedAt),
		db.prepare(`INSERT INTO discord_github_events(id,entity_type,entity_id,aggregate_revision,operation,notification_required,created_at)
			SELECT ?,entity_type,entity_id,revision,last_operation,last_notification_required,unixepoch() FROM discord_github_entities
			WHERE entity_type=? AND entity_id=? AND last_event_id=? AND last_operation<>'baseline' AND changes()=1 ON CONFLICT(id) DO NOTHING`)
		.bind(eventId, type, entityId, eventId),
		db.prepare(`INSERT INTO discord_event_outbox(id,source_github_event_id,entity_type,entity_id,github_entity_type,github_entity_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
			SELECT e.id,e.id,e.entity_type,e.entity_id,e.entity_type,e.entity_id,CASE e.entity_type WHEN 'issue' THEN 'issues' WHEN 'pull_request' THEN 'pull_requests' ELSE 'releases' END,e.aggregate_revision,e.notification_required,0,CASE WHEN e.notification_required=1 THEN 0 ELSE 1 END,'pending',unixepoch(),unixepoch(),unixepoch()
			FROM discord_github_events e WHERE e.id=? ON CONFLICT(source_github_event_id) DO NOTHING`).bind(eventId),
	];
}

function cursorStatement(db: Database, source: PollSource, nextPage: number | null, scanSince: string | null, scanStartedAt: string) {
	if (source.entity_type === "issue" && source.initialized === 0) {
		if (nextPage === null) return db.prepare(`UPDATE discord_github_poll_sources SET watermark=?,scan_since=NULL,page=1,initialized=1,next_attempt_at=0,last_error_code=NULL,updated_at=unixepoch()
			WHERE source_key=? AND page=? AND initialized=0 AND scan_since IS NULL`)
			.bind(iso(source.activated_at), source.source_key, source.page);
		return db.prepare(`UPDATE discord_github_poll_sources SET watermark=NULL,scan_since=NULL,page=?,initialized=0,next_attempt_at=0,last_error_code=NULL,updated_at=unixepoch()
			WHERE source_key=? AND page=? AND initialized=0 AND scan_since IS NULL`)
			.bind(nextPage, source.source_key, source.page);
	}
	if (nextPage === null) return db.prepare(`UPDATE discord_github_poll_sources SET watermark=?,scan_since=NULL,page=1,initialized=1,next_attempt_at=0,last_error_code=NULL,updated_at=unixepoch()
		WHERE source_key=? AND page=? AND ((scan_since IS NULL AND ? IS NULL) OR scan_since=?)`)
		.bind(scanStartedAt, source.source_key, source.page, source.scan_since, source.scan_since);
	return db.prepare(`UPDATE discord_github_poll_sources SET watermark=?,scan_since=?,page=?,initialized=1,next_attempt_at=0,last_error_code=NULL,updated_at=unixepoch()
		WHERE source_key=? AND page=? AND ((scan_since IS NULL AND ? IS NULL) OR scan_since=?)`)
	.bind(scanStartedAt, scanSince, nextPage, source.source_key, source.page, source.scan_since, source.scan_since);
}

async function validateRepositories(env: GitHubEventEnv, usage: Usage, budget: number) {
	for (const repo of GITHUB_PUBLIC_REPOSITORIES) {
		const { value } = await githubGet<any>(`/repos/${repo.name}`, env, usage, budget);
		if (!value || String(value.id) !== repo.id || String(value.full_name).toLowerCase() !== repo.name.toLowerCase() || value.private !== false) throw new Error("identity_mismatch");
	}
}

/** Recheck the canonical repository and current public visibility before each Discord request. */
export async function validatePublicGitHubEntity(env: GitHubEventEnv, entityType: "issue" | "pull_request" | "release", entityId: string, usage: Usage, budget: number) {
	const match = /^(\d+):(\d+)$/.exec(entityId);
	if (!match) throw new Error("identity_mismatch");
	const repo = GITHUB_PUBLIC_REPOSITORIES.find((item) => item.id === match[1]);
	if (!repo || entityType === "release" && repo.id !== "1472554035") throw new Error("identity_mismatch");
	const { value: repository } = await githubGet<any>(`/repos/${repo.name}`, env, usage, budget);
	if (!repository || String(repository.id) !== repo.id || String(repository.full_name).toLowerCase() !== repo.name.toLowerCase() || repository.private !== false) return false;
	const route = entityType === "issue" ? `/repos/${repo.name}/issues/${match[2]}` : entityType === "pull_request" ? `/repos/${repo.name}/pulls/${match[2]}` : `/repos/${repo.name}/releases/${match[2]}`;
	try {
		const { value } = await githubGet<any>(route, env, usage, budget);
		if (entityType === "issue") return Number(value.number) === Number(match[2]) && String(value.repository_url) === `${API}/repos/${repo.name}` && !value.pull_request && ["open", "closed"].includes(value.state);
		if (entityType === "pull_request") return Number(value.number) === Number(match[2]) && typeof value.draft === "boolean" && ["open", "closed"].includes(value.state) && (value.merged_at === null || parseEpoch(value.merged_at) !== null);
		return String(value.id) === match[2] && value.draft === false && value.prerelease !== undefined && parseEpoch(value.published_at) !== null;
	} catch (error) {
		if (error instanceof Error && error.message === "identity_mismatch") return false;
		throw error;
	}
}

async function readPage(db: Database, source: PollSource, env: GitHubEventEnv, usage: Usage, budget: number) {
	const baseline = source.entity_type === "issue" && source.initialized === 0;
	const scanStartedAt = source.scan_since === null ? iso(Math.floor(Date.now() / 1000)) : source.watermark ?? iso(Math.floor(Date.now() / 1000));
	const priorWatermark = parseEpoch(source.watermark) ?? source.activated_at;
	const scanSince = baseline ? null : source.scan_since ?? iso(Math.max(source.activated_at, priorWatermark - 300));
	const repo = GITHUB_PUBLIC_REPOSITORIES.find((item) => item.id === source.repository_id);
	if (!repo || repo.name !== source.repository_name) throw new Error("identity_mismatch");
	let snapshots: Snapshot[], nextPage: number | null;
	if (source.entity_type === "issue") {
		const query = new URLSearchParams({ per_page: String(PER_PAGE), page: String(source.page), sort: baseline ? "created" : "updated", direction: "asc", state: "all" });
		if (scanSince !== null) query.set("since", scanSince);
		const { value, response } = await githubGet<PublicIssue[]>(`/repos/${repo.name}/issues?${query}`, env, usage, budget);
		if (!Array.isArray(value) || value.length > PER_PAGE) throw new Error("invalid_response");
		nextPage = nextPageFromLink(response,repo,source.entity_type,scanSince,source.page);
		snapshots = value.flatMap((issue) => { const safe = safeIssue(issue, repo); return safe ? [safe] : []; });
	} else if (source.entity_type === "pull_request") {
		const query = new URLSearchParams({ per_page: String(PR_PER_PAGE), page: String(source.page), state: "all", sort: "updated", direction: "asc" });
		const { value, response } = await githubGet<PublicPullRequest[]>(`/repos/${repo.name}/pulls?${query}`, env, usage, budget);
		if (!Array.isArray(value) || value.length > PR_PER_PAGE) throw new Error("invalid_response");
		nextPage = nextPageFromLink(response,repo,source.entity_type,scanSince,source.page);
		snapshots = await Promise.all(value.flatMap((pull) => { const safe = safePullRequest(pull, repo); return safe ? [addPullRequestSummary(safe,env,usage,budget)] : []; }));
	} else {
		const query = new URLSearchParams({ per_page: String(PER_PAGE), page: String(source.page) });
		const { value, response } = await githubGet<PublicRelease[]>(`/repos/${repo.name}/releases?${query}`, env, usage, budget);
		if (!Array.isArray(value) || value.length > PER_PAGE) throw new Error("invalid_response");
		nextPage = nextPageFromLink(response,repo,source.entity_type,scanSince,source.page);
		snapshots = value.flatMap((release) => { const safe = safeRelease(release, repo); return safe ? [safe] : []; });
	}
	// The opt-in flag affects only a new source's baseline. Existing initialized sources
	// continue incremental state processing, including closes and merges.
	const activation = source.initialized === 0 && env.DISCORD_INITIAL_BACKFILL_ENABLED === "true" && source.entity_type !== "release" ? 0 : source.activated_at;
	const eligible = snapshots.filter((snapshot) => {
		if (activation !== 0) return true;
		return source.entity_type === "issue" ? snapshot.state === "open" : source.entity_type === "pull_request" ? ["open","draft"].includes(snapshot.state) : true;
	});
	const eventStatements = (await Promise.all(eligible.map((snapshot) => snapshotStatements(db, source, snapshot, activation, crypto.randomUUID())))).flat();
	await db.batch([...eventStatements, cursorStatement(db, source, nextPage, scanSince, scanStartedAt)]);
	return { fetched: snapshots.length, complete: nextPage === null };
}

function nextBackfillPage(response: Response, source: BackfillSource, page: number) {
	const match = (response.headers.get("link") ?? "").match(/<([^>]+)>\s*;\s*rel="next"/i);
	if (!match) return null;
	const next = new URL(match[1]);
	const collection = source.entity_type === "issue" ? "issues" : "pulls";
	const perPage = source.entity_type === "issue" ? BACKFILL_PER_PAGE : PR_PER_PAGE;
	const expectedSort = "created";
	const nextPage = Number(next.searchParams.get("page"));
	const expectedPaths = new Set([`/repos/${source.repository_name}/${collection}`, `/repositories/${source.repository_id}/${collection}`]);
	if (next.origin !== API || !expectedPaths.has(next.pathname)
		|| next.searchParams.get("state") !== "all" || next.searchParams.get("sort") !== expectedSort
		|| next.searchParams.get("direction") !== "asc" || next.searchParams.get("per_page") !== String(perPage)
		|| !Number.isSafeInteger(nextPage) || nextPage !== page + 1) throw new Error("invalid_response");
	return nextPage;
}

async function readBackfillPage(db: Database, source: BackfillSource, env: GitHubEventEnv, usage: Usage, budget: number) {
	const repo = GITHUB_PUBLIC_REPOSITORIES.find((item) => item.id === source.repository_id);
	if (!repo || repo.name !== source.repository_name) throw new Error("identity_mismatch");
	const issue = source.entity_type === "issue";
	const perPage = issue ? BACKFILL_PER_PAGE : PR_PER_PAGE;
	// Scan the immutable creation order across all states. Filtering the endpoint to open
	// records makes offset pages shift when an issue closes during reconciliation.
	const query = new URLSearchParams({ per_page: String(perPage), page: String(source.page), state: "all", sort: "created", direction: "asc" });
	const route = `/repos/${repo.name}/${issue ? "issues" : "pulls"}?${query}`;
	const { value, response } = await githubGet<Array<PublicIssue | PublicPullRequest>>(route,env,usage,budget);
	if (!Array.isArray(value) || value.length > perPage) throw new Error("invalid_response");
	const nextPage = nextBackfillPage(response,source,source.page);
	let snapshots: Snapshot[];
	if (issue) snapshots = value.flatMap((row) => { const safe = safeIssue(row as PublicIssue,repo); return safe?.state === "open" ? [safe] : []; });
	else snapshots = await Promise.all(value.flatMap((row) => { const safe = safePullRequest(row as PublicPullRequest,repo); return safe && ["open","draft"].includes(safe.state) ? [addPullRequestSummary(safe,env,usage,budget)] : []; }));
	const statements = (await Promise.all(snapshots.map((snapshot) => snapshotStatements(db,source,snapshot,0,crypto.randomUUID(),true)))).flat();
	await db.batch([
		...statements,
		db.prepare("UPDATE discord_github_reconciliation_scans SET page=?,status=?,updated_at=unixepoch() WHERE source_key=? AND status='pending'").bind(nextPage ?? source.page, nextPage === null ? "complete" : "pending", source.source_key),
	]);
	return { fetched: snapshots.length, complete: nextPage === null };
}

async function recordFailure(db: Database, source: Pick<PollSource,"source_key">, error: unknown) {
	const code = error instanceof Error ? error.message : "upstream_uncertain";
	const retryAfter = Number((error as { retryAfter?: number })?.retryAfter);
	const delay = code === "rate_limited" && Number.isFinite(retryAfter) ? Math.max(1, Math.min(86_400, retryAfter)) : RETRY_SECONDS;
	const safeCode = ["rate_limited", "upstream_rejected", "upstream_uncertain", "invalid_response", "identity_mismatch", "storage"].includes(code) ? code : "upstream_uncertain";
	await db.prepare("UPDATE discord_github_poll_sources SET next_attempt_at=unixepoch()+?,last_error_code=?,updated_at=unixepoch() WHERE source_key=?")
		.bind(delay, safeCode, source.source_key).run();
	return safeCode;
}
function failureStatement(db: Database, source: Pick<PollSource,"source_key">, error: unknown) {
	const code = error instanceof Error ? error.message : "upstream_uncertain";
	const retryAfter = Number((error as { retryAfter?: number })?.retryAfter);
	const delay = code === "rate_limited" && Number.isFinite(retryAfter) ? Math.max(1, Math.min(86_400, retryAfter)) : RETRY_SECONDS;
	const safeCode = ["rate_limited", "upstream_rejected", "upstream_uncertain", "invalid_response", "identity_mismatch", "storage"].includes(code) ? code : "upstream_uncertain";
	return db.prepare("UPDATE discord_github_poll_sources SET next_attempt_at=unixepoch()+?,last_error_code=?,updated_at=unixepoch() WHERE source_key=?").bind(delay,safeCode,source.source_key);
}

/** Polls one bounded page per source. Discord delivery runs first; this job only spends the
 * remaining shared outbound-call, D1-query and wall-clock budgets. */
export async function discoverPublicGitHubEvents(db: Database, env: GitHubEventEnv, usage: Usage, options: { restCallBudget: number; d1QueryBudget: number; wallDeadline: number }) {
	if (!env.GITHUB_API_TOKEN || usage.restCalls >= options.restCallBudget || usage.d1Queries + 5 > options.d1QueryBudget || performance.now() >= options.wallDeadline) return { processed: false, reason: "budget_or_configuration" };
	try { await ensureSources(db); usage.d1Queries++; }
	catch { return { processed: false, reason: "storage" }; }
	const repositoryIds = GITHUB_PUBLIC_REPOSITORIES.map((repository) => repository.id);
	const repositoryFilter = repositoryIds.map(() => "?").join(",");
	if (env.DISCORD_INITIAL_BACKFILL_ENABLED === "true") {
		try {
			await db.prepare(`INSERT OR IGNORE INTO discord_github_reconciliation_scans(source_key,page,status,updated_at) SELECT source_key,1,'pending',unixepoch() FROM discord_github_poll_sources WHERE initialized=1 AND entity_type IN ('issue','pull_request') AND repository_id IN (${repositoryFilter})`).bind(...repositoryIds).run();
			usage.d1Queries++;
		} catch { return { processed: false, reason: "storage" }; }
	}
	let validated = false;
	try { await validateRepositories(env, usage, options.restCallBudget); validated = true; }
	catch (error) {
		try {
			const sources = await db.prepare(`SELECT * FROM discord_github_poll_sources WHERE repository_id IN (${repositoryFilter}) AND next_attempt_at<=unixepoch() ORDER BY CASE entity_type WHEN 'issue' THEN 0 WHEN 'pull_request' THEN 1 WHEN 'release' THEN 2 ELSE 3 END,repository_id LIMIT 5`).bind(...repositoryIds).all<PollSource>(); usage.d1Queries++;
			if(sources.results.length){await db.batch(sources.results.map((source)=>failureStatement(db,source,error)));usage.d1Queries++;}
		} catch { /* Leave existing checkpoints intact; a later Cron run retries. */ }
		return { processed: true, reason: validated ? "identity_mismatch" : error instanceof Error ? error.message : "upstream_uncertain" };
	}
	let rows: PollSource[];
	try { rows = (await db.prepare(`SELECT * FROM discord_github_poll_sources WHERE repository_id IN (${repositoryFilter}) AND next_attempt_at<=unixepoch() ORDER BY CASE entity_type WHEN 'issue' THEN 0 WHEN 'pull_request' THEN 1 WHEN 'release' THEN 2 ELSE 3 END,repository_id LIMIT 5`).bind(...repositoryIds).all<PollSource>()).results; usage.d1Queries++; }
	catch { return { processed: false, reason: "storage" }; }
	const results: Array<{ source: string; fetched: number; complete: boolean; reason?: string }> = [];
	for (const source of rows) {
		if (usage.restCalls >= options.restCallBudget || usage.d1Queries + 1 > options.d1QueryBudget || performance.now() >= options.wallDeadline) break;
		try { results.push({ source: source.source_key, ...(await readPage(db, source, env, usage, options.restCallBudget)) }); usage.d1Queries++; }
		catch (error) {
			const reason = await recordFailure(db, source, error); usage.d1Queries++;
			results.push({ source: source.source_key, fetched: 0, complete: false, reason });
			if (reason === "rate_limited" || reason === "upstream_uncertain" || reason === "identity_mismatch" || reason === "budget_exhausted") break;
		}
	}
	// Run one bounded open-record page after the incremental sources. The independent
	// cursor never resets production watermarks, and incremental closes/merges run first.
	if (env.DISCORD_INITIAL_BACKFILL_ENABLED === "true" && usage.restCalls < options.restCallBudget
		&& usage.d1Queries + 3 <= options.d1QueryBudget && performance.now() < options.wallDeadline) {
		let scan: BackfillSource | undefined;
		try {
			scan = (await db.prepare(`SELECT s.source_key,p.repository_id,p.repository_name,p.entity_type,s.page FROM discord_github_reconciliation_scans s JOIN discord_github_poll_sources p USING(source_key) WHERE s.status='pending' AND p.repository_id IN (${repositoryFilter}) ORDER BY s.updated_at,s.source_key LIMIT 1`).bind(...repositoryIds).all<BackfillSource>()).results[0];
			usage.d1Queries++;
			if (scan) {
				const result = await readBackfillPage(db,scan,env,usage,options.restCallBudget);
				usage.d1Queries++;
				results.push({source:scan.source_key + ":backfill",...result});
			}
		} catch (error) {
			if (scan) { const reason=await recordFailure(db,scan,error); usage.d1Queries++; results.push({source:scan.source_key + ":backfill",fetched:0,complete:false,reason}); }
		}
	}
	return { processed: true, reason: "polled", results };
}
