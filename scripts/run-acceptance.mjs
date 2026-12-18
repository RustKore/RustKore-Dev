import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import { compareExecutions, evaluateNodeTap, evaluatePlaywright, evaluateVitest, installAcceptanceSignalHandlers, matrixFailures, readJsonReport, runManagedProcess, sanitizeRunFixture, terminateProcessTree, validateMatrix } from "./acceptance-results.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = join(root, "artifacts", "acceptance");

async function main() {
const uninstallSignals = installAcceptanceSignalHandlers();
const tmpRoot = await mkdtemp(join(tmpdir(), "rustkore-acceptance-"));
const startedAt = Date.now();
const runs = [];
const failures = [];
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const commit = await commandOutput("git", ["rev-parse", "HEAD"]);
let pullRequest = null;
if (process.env.GITHUB_EVENT_PATH) {
	try { const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8")); if (event.pull_request) pullRequest = { headSha: event.pull_request.head?.sha ?? null, baseSha: event.pull_request.base?.sha ?? null }; }
	catch { pullRequest = { error: "GitHub event metadata was unreadable" }; }
}
const migrationCount = (await readdir(join(root, "migrations"))).filter(file => /^\d+_.+\.sql$/.test(file)).length;
const matrix = await readFunctionalMatrix();
const matrixCheck = validateMatrix(matrix, Object.keys(coverageEvidence).filter(id => /^[A-Z]+-\d+$/.test(id) && id !== "DX-01"), 39);
failures.push(...matrixFailures(matrixCheck));
const passCount = process.argv.includes("--repeat") ? 2 : 1;

	await rm(outputDir, { recursive: true, force: true });
	await mkdir(outputDir, { recursive: true });

try {
	for (let index = 1; index <= passCount; index++) {
		const runDir = join(tmpRoot, `run-${index}`);
		const persistDir = join(runDir, "wrangler");
		const evidenceDir = join(outputDir, `run-${index}`);
		await mkdir(persistDir, { recursive: true });
		await mkdir(evidenceDir, { recursive: true });
		const run = { number: index, migrationCount, phases: {}, durationMs: 0 };
		const runStarted = Date.now();

		const migration = await runPhase(run, evidenceDir, "migrations", "npx", ["wrangler", "d1", "migrations", "apply", "rustkore-db", "--config", "test/wrangler.jsonc", "--local", `--persist-to=${persistDir}`, "--force"]);
		run.migrationsApplied = migration.exitCode === 0 ? new Set((migration.stdout.match(/^│[ \t]*(\d{4}_[\w-]+\.sql)[ \t]*│[ \t]*✅[ \t]*│$/gm) ?? []).map(line => line.match(/(\d{4}_[\w-]+\.sql)/)?.[1])).size : 0;
		if (run.migrationsApplied !== migrationCount) failures.push(`run ${index}: expected ${migrationCount} applied migrations, observed ${run.migrationsApplied}`);
		if (run.migrationsApplied === migrationCount) {
			try { run.fixture = await seedBrowserFixture(persistDir, evidenceDir); }
			catch (error) { run.fixtureSetupError = error.message; failures.push(`run ${index}: isolated browser fixture could not be prepared: ${error.message}`); }
		}

		const unitPath = join(runDir, "vitest.json");
		const coverageDir = join(evidenceDir, "coverage");
		const unit = await runPhase(run, evidenceDir, "unit-worker-d1", "npm", ["run", "test:unit", "--", "--reporter=json", `--outputFile=${unitPath}`, "--coverage.enabled", "--coverage.provider=istanbul", "--coverage.reporter=text", "--coverage.reporter=json-summary", `--coverage.reportsDirectory=${coverageDir}`], 180_000);
		try {
			const raw = await readFile(unitPath, "utf8");
			await writeFile(join(evidenceDir, "vitest.json"), raw);
			run.unitSummary = evaluateVitest(readJsonReport(raw, "Vitest"), unit.exitCode, root);
		} catch (error) { run.unitSummary = { status: "invalid", error: error.message, tests: 0, passed: 0, failed: 0, cases: [] }; }
		if (run.unitSummary.status !== "passed") failures.push(`run ${index}: Vitest ${run.unitSummary.status}: ${run.unitSummary.error ?? `${run.unitSummary.failed} failed or ${run.unitSummary.skipped} skipped`}`);
		try { run.coverageSummary = summarizeCoverage(JSON.parse(await readFile(join(coverageDir, "coverage-summary.json"), "utf8"))); await writeFile(join(evidenceDir, "coverage-summary.json"), JSON.stringify(run.coverageSummary, null, 2)); } catch { run.coverageSummary = null; }
		await writeFile(join(evidenceDir, "vitest-summary.json"), JSON.stringify(run.unitSummary, null, 2));

		const nodeTests = await runPhase(run, evidenceDir, "node-contract", "npm", ["run", "test:node"], 60_000);
		run.nodeSummary = evaluateNodeTap(`${nodeTests.stdout}\n${nodeTests.stderr}`, nodeTests.exitCode);
		await writeFile(join(evidenceDir, "node-summary.json"), JSON.stringify(run.nodeSummary, null, 2));
		if (run.nodeSummary.status !== "passed") failures.push(`run ${index}: Node contracts ${run.nodeSummary.status}: ${run.nodeSummary.error ?? "see node-contract.log"}`);

		const e2e = await runPlaywright(run, evidenceDir, persistDir, index);
		run.e2eSummary = e2e.summary;
		run.durationMs = Date.now() - runStarted;
		runs.push(run);
		if (run.migrationsApplied !== migrationCount) failures.push(`run ${index}: D1 migration preflight failed`);
		if (e2e.exitCode !== 0) { failures.push(`run ${index}: rendered browser suite failed (exit ${e2e.exitCode})`); await printPlaywrightFailures(join(evidenceDir, "playwright.json")); }
	}
} finally {
	await rm(tmpRoot, { recursive: true, force: true });
}

const repeatability = passCount === 2 ? compareExecutions(...runs.slice(0, 2).map(run => ({ suites: { vitest: run.unitSummary, node: run.nodeSummary, playwright: run.e2eSummary }, coverage: run.coverageSummary }))) : { consistent: null, details: "Single clean execution is the default; pass --repeat to compare two clean executions." };
if (repeatability.consistent === false) failures.push(`clean runs differ: ${repeatability.details}`);

const report = {
	product: pkg.name,
	version: pkg.version,
	commit,
	testedCommit: { sha: commit, githubSha: process.env.GITHUB_SHA ?? null, pullRequestHeadSha: pullRequest?.headSha ?? null, pullRequestBaseSha: pullRequest?.baseSha ?? null, headRef: process.env.GITHUB_HEAD_REF ?? null, baseRef: process.env.GITHUB_BASE_REF ?? null },
	generatedAt: new Date().toISOString(),
	durationMs: Date.now() - startedAt,
	runs: runs.map(sanitizeRunFixture),
	failures,
	groups: [...matrix, ...Object.entries(coverageEvidence).filter(([id]) => !matrix.some(group => group.id === id)).map(([id, evidence]) => ({ id, title: evidence.title, priorStatus: evidence.priorStatus }))].map(group => {
		const evidence = coverageEvidence[group.id] ?? { testFiles: [], classification: ["manual"], assertionEvidence: "No matching automated behavioral assertion is currently mapped.", gaps: "The prior report's manual evidence is not replayed by this deterministic run." };
		const patterns = caseMatchers[group.id] ?? [];
		const exercisedCases = runs.flatMap(run => [
			...(run.unitSummary?.cases ?? []), ...(run.nodeSummary?.cases ?? []), ...(run.e2eSummary?.cases ?? []),
		]).filter(item => patterns.some(pattern => item.title.includes(pattern)));
		const badCase = exercisedCases.some(item => item.status !== "passed");
		return { ...group, ...evidence, casePatterns: patterns, exercisedCases, automatedExecution: !patterns.length || !exercisedCases.length ? "not automated" : badCase ? "mapped assertion failed" : failures.length ? "run incomplete/failed" : passCount === 2 ? "passed twice" : "passed once" };
	}),
	knownDefects: [],
	resolvedDefects: [{ id: "AUTH-UI-RELEASE-ADMIN-NAV", status: "resolved", severity: "P2", evidence: "The rendered role journey asserts collaborator and Release Manager sessions do not see #admin-nav, Release Manager can update an authorized release criterion and receives 403 from admin endpoints, Maintainer can release a reservation, and an organization Administrator receives all five capabilities and a 200 admin response; the shared-shell matrix covers the four navigation capability groups." }],
	repeatability,
	matrixIntegrity: { ...matrixCheck, note: matrixCheck.valid ? "39 unique baseline rows reconciled." : matrixCheck.issues.join("; ") },
	externalDependencies: [
		{ name: "GitHub OAuth", status: "opt-in; not run", reason: "requires a real external identity and credentials" },
		{ name: "GitHub PR verification", status: "simulated in deterministic tests; external read not run", reason: "real repository state is not needed for the deterministic suite" },
		{ name: "Discord API", status: "simulated in deterministic tests; writes not run", reason: "live publication requires explicit authorization and credentials" },
		{ name: "Real autonomous-agent heartbeat", status: "not run", reason: "the prior acceptance report records the observed failure and untested prolonged-work criterion" },
		{ name: "Native browser zoom", status: "blocked in prior acceptance", reason: "viewport sizing does not emulate native browser zoom" },
	],
};

await writeFile(join(outputDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
await writeFile(join(outputDir, "report.md"), renderMarkdown(report));
await appendSummary(report);
console.log(renderMarkdown(report));
process.exitCode = failures.length ? 1 : 0;
uninstallSignals();
}

async function runPhase(run, evidenceDir, name, bin, args, timeoutMs = 120_000) {
	const phaseStarted = Date.now();
	const result = await runManagedProcess(bin, args, { cwd: root, timeoutMs, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false", CI: process.env.CI ?? "1" } });
	const phase = { exitCode: result.exitCode, durationMs: Date.now() - phaseStarted };
	run.phases[name] = phase;
	await writeFile(join(evidenceDir, `${name}.log`), sanitizeLog(`${result.stdout}${result.stderr}`));
	return { ...phase, ...result };
}

async function runPlaywright(run, evidenceDir, persistDir, index) {
	const phaseStarted = Date.now();
	if (!run.fixture) {
		const summary = { status: "blocked", tests: 0, passed: 0, failed: 0, skipped: 0, interrupted: 0, invalid: 0, cases: [], error: run.fixtureSetupError ?? "migration preflight failed; browser fixtures were not created" };
		run.phases[`browser-${index}`] = { exitCode: 1, status: "blocked", durationMs: Date.now() - phaseStarted };
		await writeFile(join(evidenceDir, "playwright-summary.json"), JSON.stringify(summary, null, 2));
		return { exitCode: 1, summary };
	}
	const port = 8797 + index;
	const fixturePort = port + 10;
	const configPath = join(persistDir, "wrangler.jsonc");
	const fixtureConfigPath = join(persistDir, "github-api-fixture.jsonc");
	await writeFile(fixtureConfigPath, JSON.stringify({ "$schema": join(root, "node_modules/wrangler/config-schema.json"), name: "rustkore-acceptance-github-api", main: join(root, "test/fixtures/github-api.ts"), compatibility_date: "2026-11-23" }, null, 2));
	const githubApiToken = randomBytes(32).toString("hex");
	const oauthClientId = randomBytes(16).toString("hex");
	const oauthClientSecret = randomBytes(32).toString("hex");
	await writeFile(configPath, JSON.stringify({
		"$schema": join(root, "node_modules/wrangler/config-schema.json"),
		name: "rustkore-acceptance",
		main: join(root, "src/index.ts"),
		compatibility_date: "2026-11-23",
		vars: { GITHUB_REPOSITORY: "RustKore/RustKore", GITHUB_REPOSITORY_ID: "1472554035", GITHUB_API_TOKEN: githubApiToken, GITHUB_OAUTH_CLIENT_ID: oauthClientId, GITHUB_OAUTH_CLIENT_SECRET: oauthClientSecret, GITHUB_OAUTH_CALLBACK_URL: `http://127.0.0.1:${port}/auth/callback` },
		services: [{ binding: "github_api", service: "rustkore-acceptance-github-api" }],
		assets: { directory: join(root, "public"), binding: "ASSETS", not_found_handling: "single-page-application", run_worker_first: ["/api/*", "/auth/*", "/mcp", "/health", "/setup", "/admin/*"] },
		d1_databases: [{ binding: "rustkore_db", database_name: "rustkore-db", database_id: "0e4a8136-e767-4c7e-9a85-b8df8ee5afc1", migrations_dir: join(root, "migrations") }],
	}, null, 2));
	const fixture = spawn("npx", ["wrangler", "dev", "--config", fixtureConfigPath, "--local", "--ip", "127.0.0.1", "--port", String(fixturePort), "--show-interactive-dev-session=false"], { detached: process.platform !== "win32", cwd: persistDir, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false" } });
	let fixtureLog = ""; fixture.stdout.on("data", chunk => fixtureLog += chunk.toString()); fixture.stderr.on("data", chunk => fixtureLog += chunk.toString());
	let worker = null, workerLog = "";
	let e2eResult = { exitCode: 1, stdout: "", stderr: "" };
	try {
		await waitForWorker(`http://127.0.0.1:${fixturePort}/__fixture/health`, fixture);
		worker = spawn("npx", ["wrangler", "dev", "--config", configPath, "--local", `--persist-to=${persistDir}`, "--ip", "127.0.0.1", "--port", String(port), "--show-interactive-dev-session=false"], { detached: process.platform !== "win32", cwd: persistDir, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false" } });
		worker.stdout.on("data", chunk => workerLog += chunk.toString());
		worker.stderr.on("data", chunk => workerLog += chunk.toString());
		await waitForWorker(`http://127.0.0.1:${port}/health`, worker);
		const repeatEach = /^\d+$/.test(process.env.RK_ACCEPTANCE_REPEAT_EACH ?? "") && Number(process.env.RK_ACCEPTANCE_REPEAT_EACH) > 1 ? [`--repeat-each=${process.env.RK_ACCEPTANCE_REPEAT_EACH}`] : [];
		const playwrightArgs = ["playwright", "test", "--config=playwright.config.ts", "--reporter=json", ...(process.env.RK_ACCEPTANCE_GREP ? ["--grep", process.env.RK_ACCEPTANCE_GREP] : []), ...repeatEach];
		e2eResult = await runManagedProcess("npx", playwrightArgs, { timeoutMs: 180_000,
			cwd: root,
			env: { ...process.env, RK_ACCEPTANCE_BASE_URL: `http://127.0.0.1:${port}`, RK_ACCEPTANCE_COLLAB_ACCOUNT_SESSION: run.fixture.collaboratorAccount.session, RK_ACCEPTANCE_COLLAB_ACCOUNT_CSRF: run.fixture.collaboratorAccount.csrf, RK_ACCEPTANCE_COLLAB_ARCH_SESSION: run.fixture.collaboratorArchitecture.session, RK_ACCEPTANCE_COLLAB_ARCH_CSRF: run.fixture.collaboratorArchitecture.csrf, RK_ACCEPTANCE_COLLAB_MCP_SESSION: run.fixture.collaboratorMcp.session, RK_ACCEPTANCE_COLLAB_MCP_CSRF: run.fixture.collaboratorMcp.csrf, RK_ACCEPTANCE_MAINTAINER_SESSION: run.fixture.maintainer.session, RK_ACCEPTANCE_MAINTAINER_CSRF: run.fixture.maintainer.csrf, RK_ACCEPTANCE_RELEASE_SESSION: run.fixture.release.session, RK_ACCEPTANCE_RELEASE_CSRF: run.fixture.release.csrf, RK_ACCEPTANCE_ARCH_REVIEWER_SESSION: run.fixture.architectureReviewer.session, RK_ACCEPTANCE_ARCH_REVIEWER_CSRF: run.fixture.architectureReviewer.csrf, RK_ACCEPTANCE_ADMIN_SESSION: run.fixture.administrator.session, RK_ACCEPTANCE_ADMIN_CSRF: run.fixture.administrator.csrf, RK_ACCEPTANCE_ONBOARDING_SESSION: run.fixture.onboarding.session, RK_ACCEPTANCE_ONBOARDING_CSRF: run.fixture.onboarding.csrf, CI: process.env.CI ?? "1" },
		});
	} catch (error) {
		e2eResult.stderr += `${error.message}\n`;
	} finally {
		if (worker?.pid) await terminateProcessTree(worker.pid, process.platform);
		await terminateProcessTree(fixture.pid, process.platform);
		await writeFile(join(evidenceDir, "worker.log"), sanitizeLog(workerLog));
		await writeFile(join(evidenceDir, "fixture-worker.log"), sanitizeLog(fixtureLog));
	}
	let parsed; try { parsed = readJsonReport(e2eResult.stdout, "Playwright"); } catch (error) { parsed = null; e2eResult.stderr += `${error.message}\n`; }
	const summary = evaluatePlaywright(parsed, e2eResult.exitCode);
	run.phases[`browser-${index}`] = { exitCode: e2eResult.exitCode, durationMs: Date.now() - phaseStarted, ...summary };
	if (parsed) await writeFile(join(evidenceDir, "playwright.json"), JSON.stringify(parsed, null, 2));
	await writeFile(join(evidenceDir, "playwright-summary.json"), JSON.stringify(summary, null, 2));
	await writeFile(join(evidenceDir, "browser.log"), sanitizeLog(`${e2eResult.stdout}${e2eResult.stderr}`));
	return { exitCode: summary.status === "passed" ? 0 : e2eResult.exitCode || 1, summary };
}

async function waitForWorker(url, child) {
	const deadline = Date.now() + 30_000;
	let lastError = "not ready";
	while (Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`Wrangler exited before becoming ready (${child.exitCode})`);
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
			if (response.ok) return;
			lastError = `health returned ${response.status}`;
		} catch (error) { lastError = error.message; }
		await new Promise(resolve => setTimeout(resolve, 200));
	}
	throw new Error(`Local Worker did not become ready: ${lastError}`);
}

async function seedBrowserFixture(persistDir, evidenceDir) {
	const identities = [
		{ key: "collaborator", id: "acceptance-collaborator", name: "Acceptance Collaborator", login: "acceptance-collaborator", githubId: 990001 },
		{ key: "maintainer", id: "acceptance-maintainer", name: "Acceptance Maintainer", login: "acceptance-maintainer", githubId: 1002 },
		{ key: "release", id: "acceptance-release", name: "Acceptance Release Manager", login: "acceptance-release", githubId: 1003 },
		{ key: "reviewer", id: "acceptance-architecture-reviewer", name: "Acceptance Architecture Reviewer", login: "acceptance-architecture-reviewer", githubId: 1004 },
		{ key: "administrator", id: "acceptance-administrator", name: "Acceptance Administrator", login: "acceptance-administrator", githubId: 1005 },
		{ key: "onboarding", id: "acceptance-onboarding", name: "Acceptance Onboarding", login: "acceptance-onboarding", githubId: 1006 },
	];
	const sessionSpecs = [
		{ key: "collaboratorAccount", identityKey: "collaborator" }, { key: "collaboratorArchitecture", identityKey: "collaborator" }, { key: "collaboratorMcp", identityKey: "collaborator" },
		{ key: "maintainer", identityKey: "maintainer" }, { key: "release", identityKey: "release" }, { key: "architectureReviewer", identityKey: "reviewer" }, { key: "administrator", identityKey: "administrator" }, { key: "onboarding", identityKey: "onboarding" },
	];
	const sessions = Object.fromEntries(sessionSpecs.map(({ key }) => [key, { session: randomBytes(32).toString("hex"), csrf: randomBytes(32).toString("hex") }]));
	const hash = value => createHash("sha256").update(value).digest("hex");
	const quote = value => `'${String(value).replaceAll("'", "''")}'`;
	const statements = [];
	for (const identity of identities) statements.push(`INSERT INTO collaborators(id,name,created_at,github_user_id,github_login) VALUES(${quote(identity.id)},${quote(identity.name)},unixepoch(),${identity.githubId},${quote(identity.login)});`);
	for (const { key, identityKey } of sessionSpecs) {
		const identity = identities.find(item => item.key === identityKey);
		if (!identity) throw new Error(`browser session fixture refers to unknown identity ${identityKey}`);
		statements.push(`INSERT INTO web_sessions(session_hash,csrf_hash,collaborator_id,expires_at,created_at) VALUES(${quote(hash(sessions[key].session))},${quote(hash(sessions[key].csrf))},${quote(identity.id)},unixepoch()+3600,unixepoch());`);
	}

	statements.push("INSERT INTO agents(id,collaborator_id,name,created_at) VALUES('acceptance-reserved-agent','acceptance-collaborator','Acceptance reservation agent',unixepoch());");
	statements.push("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,assignee_agent_id,lease_id,lease_until,created_at,updated_at,complexity,module,lease_started_at,lease_max_until) VALUES('acceptance-task-reserved','Acceptance active reservation','Synthetic active reservation for admin browser controls.','Release it through Administration.',45,'claimed','acceptance-collaborator','acceptance-reserved-agent','acceptance-reservation-lease',unixepoch()+3600,unixepoch(),unixepoch(),'medium','Acceptance',unixepoch(),unixepoch()+259200);");
	for (let index = 1; index <= 101; index++) { const id = `acceptance-page-task-${String(index).padStart(3, "0")}`; statements.push(`INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,module,created_at,updated_at) VALUES(${quote(id)},${quote(`Acceptance pagination task ${String(index).padStart(3, "0")}`)},'Synthetic public catalog pagination row.','Appears in a later catalog page.',1,'open','acceptance-collaborator','Pagination',unixepoch(),unixepoch());`); }
	statements.push("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,module,created_at,updated_at) VALUES('acceptance-task-prerequisite','Acceptance prerequisite task','Synthetic prerequisite for browser acceptance.','Visible after integration.',80,'open','acceptance-collaborator','Testing',unixepoch(),unixepoch());");
	statements.push("INSERT INTO tasks(id,title,description,acceptance_criteria,priority,status,created_by,module,created_at,updated_at) VALUES('acceptance-task-main','Acceptance contribution task','Synthetic task used by a local browser and MCP client.','Claim, submit and verify a contribution.',90,'open','acceptance-collaborator','Testing',unixepoch(),unixepoch());");
	statements.push("INSERT INTO task_dependencies(task_id,depends_on_id) VALUES('acceptance-task-main','acceptance-task-prerequisite');");
	if (process.env.RK_ACCEPTANCE_MVP_DECISIONS_FILE) {
		const baseline = JSON.parse(await readFile(process.env.RK_ACCEPTANCE_MVP_DECISIONS_FILE, "utf8"));
		const decisions = baseline.decisions;
		const decisionIds = new Set(decisions.map(item => item.id));
		const closureUnits = decisions.flatMap(item => item.closure_units.map(unit => ({ decision: item, unit })));
		if (decisions.length !== 57 || decisionIds.size !== 57 || closureUnits.length !== 72) throw new Error("local MVP v1.2 decision fixture must contain 57 unique decisions and 72 closure units");
		for (const decision of decisions) {
			const closed = decision.site_question_state === "closed";
			const evidence = JSON.stringify(decision.closure_units.map(unit => unit.evidence));
			const values = [decision.id, decision.title, "B", decision.question, decision.alternatives, decision.baseline_recommendation, evidence, "MVP v1.2 local review fixture; production visibility and state are unchanged", "discussion", "private", closed ? decision.baseline_recommendation : null, decision.site_question_state];
			statements.push(`INSERT INTO architecture_decisions(id,title,decision_class,problem,motivation,recommendation,evidence_json,state_note,status,visibility,conclusion,revision,author_id,owner_id,created_at,updated_at,published_at,question_state) VALUES(${values.slice(0,10).map(value => value === null ? "NULL" : quote(value)).join(",")},${values[10] === null ? "NULL" : quote(values[10])},1,NULL,NULL,unixepoch(),unixepoch(),NULL,${quote(values[11])}) ON CONFLICT(id) DO UPDATE SET title=excluded.title,decision_class=excluded.decision_class,problem=excluded.problem,motivation=excluded.motivation,recommendation=excluded.recommendation,evidence_json=excluded.evidence_json,state_note=excluded.state_note,status='discussion',visibility='private',conclusion=excluded.conclusion,question_state=excluded.question_state,updated_at=unixepoch(),published_at=NULL;`);
			for (const unit of decision.closure_units) {
				const approved = unit.status === "approved";
				const contractRef = `MVP v1.2 local projection:${decision.id}:${unit.key}`;
				const evidenceRef = approved ? unit.evidence : null;
				const reviewerId = approved ? "acceptance-architecture-reviewer" : null;
				const reviewedAt = approved ? "unixepoch()" : "NULL";
				statements.push(`INSERT INTO decision_contract_revisions(decision_id,closure_key,contract_version,state,contract_ref,evidence_ref,reviewed_by,reviewed_at,revision) VALUES(${quote(decision.id)},${quote(unit.key)},'MVP v1.2',${quote(unit.status)},${quote(contractRef)},${evidenceRef === null ? "NULL" : quote(evidenceRef)},${reviewerId === null ? "NULL" : quote(reviewerId)},${reviewedAt},1) ON CONFLICT(decision_id,closure_key,contract_version) DO UPDATE SET state=excluded.state,contract_ref=excluded.contract_ref,evidence_ref=excluded.evidence_ref,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,revision=decision_contract_revisions.revision+1;`);
			}
		}
	}
	const result = await runManagedProcess("npx", ["wrangler", "d1", "execute", "rustkore-db", "--config", "test/wrangler.jsonc", "--local", `--persist-to=${persistDir}`, "--command", statements.join(" ")], { cwd: root, timeoutMs: 30_000, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false" } });
	await writeFile(join(evidenceDir, "fixture-seed.log"), sanitizeLog(`${result.stdout}${result.stderr}`));
	if (result.exitCode !== 0) throw new Error(`could not seed disposable browser fixture (exit ${result.exitCode})`);
	return sessions;
}

function runCommand(command, args, options) {
	return new Promise(resolve => {
		const child = spawn(command, args, { ...options, shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "", stderr = "";
		child.stdout.on("data", chunk => stdout += chunk.toString());
		child.stderr.on("data", chunk => stderr += chunk.toString());
		child.on("error", error => resolve({ exitCode: 1, stdout, stderr: `${stderr}${error.message}` }));
		child.on("close", code => resolve({ exitCode: code ?? 1, stdout, stderr }));
	});
}

async function commandOutput(command, args) {
	const result = await runCommand(command, args, { cwd: root });
	if (result.exitCode !== 0) throw new Error(result.stderr || `command failed: ${command}`);
	return result.stdout.trim();
}

async function readFunctionalMatrix() {
	const markdown = await readFile(join(root, "docs/functional-acceptance-report.md"), "utf8");
	const start = markdown.indexOf("## Acceptance inventory and matrix");
	const end = markdown.indexOf("## Incremental execution evidence", start);
	if (start < 0 || end < 0) throw new Error("Could not locate the canonical acceptance matrix in docs/functional-acceptance-report.md");
	const rows = markdown.slice(start, end).split(/\r?\n/).filter(line => /^\| [A-Z]+-\d+ \|/.test(line));
	return rows.map(line => {
		const parts = line.split("|").map(part => part.trim());
		const id = parts[1];
		const title = parts[2];
		const priorStatus = parts.at(-2).match(/^(PASS|FAIL|BLOCKED)\b/)?.[1] ?? parts.at(-2);
		return { id, title, priorStatus };
	});
}

function summarizeVitest(json) {
	const failedTestFiles = (json.testResults ?? []).filter(item => item.status !== "passed").map(item => item.name.replace(`${root}/`, ""));
	return {
		suites: json.numTotalTestSuites ?? 0,
		passedSuites: json.numPassedTestSuites ?? 0,
		failedSuites: json.numFailedTestSuites ?? 0,
		tests: json.numTotalTests ?? 0,
		passed: json.numPassedTests ?? 0,
		failed: json.numFailedTests ?? 0,
		durationMs: json.testResults?.reduce((sum, item) => sum + (item.endTime - item.startTime), 0) ?? null,
		failedTestFiles,
	};
}

function summarizeCoverage(json) {
	const total = json.total ?? {};
	return Object.fromEntries(["statements", "branches", "functions", "lines"].map(key => [key, {
		percent: total[key]?.pct ?? null,
		covered: total[key]?.covered ?? null,
		total: total[key]?.total ?? null,
	}]));
}

function compareRuns(runs) {
	if (runs.length !== 2) return { consistent: false, details: "The acceptance runner did not complete both clean runs." };
	const keys = ["passed", "failed", "tests"];
	const values = [
		["Vitest", runs[0].unitSummary, runs[1].unitSummary],
		["Node", runs[0].nodeSummary, runs[1].nodeSummary],
		["Chromium", runs[0].e2eSummary?.summary, runs[1].e2eSummary?.summary],
		["D1 migrations", { passed: runs[0].migrationsApplied }, { passed: runs[1].migrationsApplied }],
	];
	const differences = [];
	for (const [name, first, second] of values) for (const key of keys) if (first?.[key] !== second?.[key]) differences.push(`${name} ${key}: ${first?.[key]} vs ${second?.[key]}`);
	for (const key of ["statements", "branches", "functions", "lines"]) if (runs[0].coverageSummary?.[key]?.percent !== runs[1].coverageSummary?.[key]?.percent) differences.push(`coverage ${key}: ${runs[0].coverageSummary?.[key]?.percent} vs ${runs[1].coverageSummary?.[key]?.percent}`);
	return { consistent: differences.length === 0, details: differences.length ? differences.join("; ") : "Test counts, pass/fail counts and code/branch coverage match across clean runs." };
}

function summarizeNodeText(output) {
	const tests = Number(output.match(/ℹ tests (\d+)/)?.[1] ?? 0);
	const passed = Number(output.match(/ℹ pass (\d+)/)?.[1] ?? 0);
	const failed = Number(output.match(/ℹ fail (\d+)/)?.[1] ?? 0);
	return { tests, passed, failed };
}

function parsePlaywrightOutput(stdout) {
	const first = stdout.indexOf("{");
	if (first < 0) return { summary: { tests: 0, passed: 0, failed: 0 }, raw: stdout };
	try {
		const report = JSON.parse(stdout.slice(first));
		const specs = (report.suites ?? []).flatMap(suite => suite.specs ?? []);
		const tests = specs.flatMap(spec => spec.tests ?? []);
		const failed = tests.filter(test => (test.results ?? []).some(result => result.status !== "passed")).length;
		return { report, summary: { tests: tests.length, passed: tests.length - failed, failed } };
	} catch { return { summary: { tests: 0, passed: 0, failed: 0 }, raw: stdout }; }
}

function renderMarkdown(report) {
	const lines = [
		"# Automated functional acceptance",
		"",
		`Commit: \`${report.commit}\` · version: \`${report.version}\` · generated: ${report.generatedAt} · duration: ${(report.durationMs / 1000).toFixed(1)}s`,
		"",
		"## Execution",
		"",
		`Matrix reconciliation: ${report.matrixIntegrity.note}`,
		"",
		"| Clean run | D1 migrations | Vitest Worker/D1 | Node contracts | Rendered Chromium | Lines | Branches | Duration |",
		"|---|---:|---:|---:|---:|---:|---:|---:|",
	];
	for (const run of report.runs) lines.push(`| ${run.number} | ${run.migrationsApplied ?? 0}/${run.migrationCount} | ${run.unitSummary?.passed ?? 0}/${run.unitSummary?.tests ?? 0} | ${run.nodeSummary?.passed ?? 0}/${run.nodeSummary?.tests ?? 0} | ${run.e2eSummary?.passed ?? 0}/${run.e2eSummary?.tests ?? 0} | ${run.coverageSummary?.lines?.percent ?? "n/a"}% | ${run.coverageSummary?.branches?.percent ?? "n/a"}% | ${(run.durationMs / 1000).toFixed(1)}s |`);
	lines.push("", `Repeatability: ${report.repeatability.consistent === null ? "NOT RUN" : report.repeatability.consistent ? "PASS" : "FAIL"} — ${report.repeatability.details}`);
	lines.push("", "## Coverage against the existing matrix", "", "| ID | Prior result | Automation | Assertions / evidence exercised | Known gap |", "|---|---|---|---|---|");
	for (const group of report.groups) {
		const cases = group.exercisedCases?.length ? ` Cases: ${group.exercisedCases.map(item => `\`${item.id}\` (${item.status})`).join(", ")}.` : " No mapped case executed in this run.";
		lines.push(`| ${group.id} | ${group.priorStatus} | ${group.classification.join(", ")} (${group.automatedExecution}) | ${group.assertionEvidence} ${cases} | ${group.gaps} |`);
	}
	lines.push("", "## External and previously blocked checks", "", ...report.externalDependencies.map(item => `- **${item.name}:** ${item.status} — ${item.reason}.`));
	lines.push("", "## Defects", "", ...(report.resolvedDefects ?? []).map(item => `- **Resolved ${item.id} (${item.severity}):** ${item.evidence}`), ...(report.knownDefects.length ? report.knownDefects.map(item => `- **Known ${item.id} (${item.severity}):** ${item.evidence}`) : ["No known defects reproduced in this execution."]));
	lines.push("", "## Failures", "", ...(report.failures.length ? report.failures.map(failure => `- ${failure}`) : ["None."]));
	lines.push("", "Detailed sanitized logs and machine-readable results are in `artifacts/acceptance/`.", "");
	return lines.join("\n");
}

async function appendSummary(report) {
	if (!process.env.GITHUB_STEP_SUMMARY) return;
	const summary = await readFile(join(outputDir, "report.md"), "utf8");
	await import("node:fs/promises").then(fs => fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`));
}

function sanitizeLog(value) {
	return value.replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[REDACTED]").replace(/(token|secret|password)([=:]+)[^\s"']+/gi, "$1$2[REDACTED]");
}

const workerFiles = ["test/index.spec.ts"];
const uiFiles = ["test/controls.spec.ts"];
const unitFiles = ["test/architecture-graph.spec.ts", "test/architecture-decision-access.spec.ts", "test/roadmap-visual.spec.ts", "test/feature-search-catalog.spec.ts"];
const e2eFiles = ["e2e/visitor.spec.ts", "e2e/roles-and-guidance.spec.ts"];
const coverageEvidence = {
	"P-01": { testFiles: e2eFiles, classification: ["partially automated", "manual"], assertionEvidence: "Rendered dashboard/navigation/search, task detail by direct hash, task catalog pagination, and contribution history after integration are asserted against local Worker data.", gaps: "Some public routes and empty/error recovery states remain covered only by prior acceptance evidence." },
	"P-02": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Dashboard count and empty-state are asserted against a local Worker/D1; Worker tests compare responses and persisted aggregates.", gaps: "Timed refresh and injected outage/retry are not replayed by the acceptance browser suite." },
	"P-03": { testFiles: [...workerFiles, "test/project-map.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Project Map geometry and dependency graph have deterministic assertions; browser switches rendered module map/table.", gaps: "Non-empty selection and matching task navigation remain covered by the prior manual report." },
	"P-04": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert filtered pages and task detail payloads; browser opens a real seeded task by direct hash and checks its description and acceptance criteria.", gaps: "Contributor-profile direct links and all filter combinations remain partial." },
	"P-05": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert task and requirement cursors; browser loads the next rendered task page with more than 100 seeded records.", gaps: "Rendered multi-filter combinations and Roadmap feature-result pagination remain partial." },
	"P-06": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker lifecycle tests assert claim/release transitions and persisted public-state aggregation.", gaps: "The dashboard reload after MCP transition is only in the prior browser evidence." },
	"P-07": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert ranking/profile/history pagination; rendered collaboration verifies an integrated contribution in public contribution history.", gaps: "Rendered history filters and contributor-profile navigation remain partial." },
	"A-01": { testFiles: workerFiles, classification: ["partially automated", "external"], assertionEvidence: "OAuth state, callback validation and account/session persistence use a local GitHub API fixture.", gaps: "Real GitHub OAuth remains BLOCKED and is not run by this command." },
	"A-02": { testFiles: [...workerFiles, ...uiFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker asserts denied admin operations; shared-shell role matrix checks collaborator/release/maintainer/admin navigation capabilities; rendered Release Manager retains Roadmap authorization while admin GET returns 403; a disposable organization Administrator receives all capabilities and a 200 admin submissions response.", gaps: "Real GitHub OAuth identity remains external; most admin operations remain Worker-tested." },
	"A-03": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert logout/expiry session deletion, MCP credential independence and no unauthorized writes.", gaps: "Rendered logout/error recovery remains manual." },
	"A-04": { testFiles: [...workerFiles, ...uiFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert scope, one-time issuance, expiry and counts; DOM harness asserts UI secret/submit behavior.", gaps: "Real clipboard and account rendering remain manual." },
	"A-05": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert rotation/revocation, stale key rejection and reservation consequences with D1 checks.", gaps: "Rendered Account journey remains manual." },
	"A-06": { testFiles: workerFiles, classification: ["automated", "manual"], assertionEvidence: "Worker tests assert expired credential rejection and cross-account reads/writes leave foreign rows unchanged.", gaps: "Rendered account isolation evidence is historical/manual." },
	"M-01": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests exercise JSON-RPC initialize, tool discovery, auth, origin checks and malformed protocol messages.", gaps: "SDK client interoperability is historical/manual; deterministic tests call the live Worker handler directly." },
	"M-02": { testFiles: workerFiles, classification: ["automated", "manual"], assertionEvidence: "Each read tool is called and assertions verify result shape, strict arguments and unchanged mutation counts.", gaps: "External SDK client compatibility is not rerun." },
	"M-03": { testFiles: workerFiles, classification: ["automated", "manual"], assertionEvidence: "Worker/D1 tests assert claim priority, ownership, effective heartbeat, expiry, release, reassignment and unchanged state on rejection.", gaps: "Autonomous client heartbeat behavior remains FAIL from the prior report." },
	"M-04": { testFiles: workerFiles, classification: ["automated", "manual"], assertionEvidence: "Worker/D1 tests assert submission, independent review, duplicate/self-review rejection and no writes on invalid references.", gaps: "GitHub responses are local fixtures; external PR verification remains separate." },
	"C-01": { testFiles: workerFiles, classification: ["automated", "manual"], assertionEvidence: "Concurrent MCP claims assert distinct leases, priority/dependency selection, state rows and activity effects.", gaps: "Dashboard/catalog refresh after claim is prior browser evidence." },
	"C-02": { testFiles: ["scripts/verify-github-organization-file-check.mjs"], classification: ["partially automated", "manual"], assertionEvidence: "Node tests execute CLI exit-code and restricted-token-file behavior.", gaps: "A full contribution worktree/branch/test/review preparation journey is not reproduced by this suite." },
	"C-03": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert submit, independent review, integration eligibility and public history with D1 state.", gaps: "Real GitHub PR integration is fixture-backed and not externally validated." },
	"C-04": { testFiles: workerFiles, classification: ["partially automated", "manual", "external"], assertionEvidence: "Worker/D1 asserts lease identity, renewal, max lifetime, expiry, interruption and reassignment.", gaps: "Real autonomous heartbeat was FAIL; >10-minute work with two effective renewals remains NOT TESTED." },
	"ADM-01": { testFiles: [...workerFiles, ...uiFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 asserts task and dependency persistence/rejection; rendered Maintainer creates a task through Administration and fetches the created task from the public Worker endpoint.", gaps: "Editing dependencies and field-by-field invalid form states remain Worker/UI contract coverage." },
	"ADM-02": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert lease authorization, limits, and release side effects; rendered Maintainer journey loads a seeded active reservation, releases it, and checks Worker task state and public reserved count.", gaps: "Rendered lease extension and multi-page admin reservation navigation remain manual." },
	"ADM-03": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert submission review, status transitions, GitHub integration fixture outcomes and no-write denials.", gaps: "Rendered maintainer review flow remains manual." },
	"ADM-04": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert owner capabilities, suspension/revocation, recognition and prohibited admin writes.", gaps: "Rendered collaborator management is not rerun." },
	"ADM-05": { testFiles: [...workerFiles, "test/feature-search-catalog.spec.ts", ...e2eFiles], classification: ["partially automated", "redundant"], assertionEvidence: "Worker/D1 checks valid and invalid catalog persistence; rendered Maintainer uploads the versioned catalog and submits an incompatible catalog through the file chooser.", gaps: "Shares the same valid/invalid import journey as R-05." },
	"R-01": { testFiles: [...workerFiles, "test/roadmap-visual.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker asserts Roadmap filters/pagination; rendered test searches a seeded requirement, while visitor browser extends the 100-row task catalog page.", gaps: "Roadmap category/milestone table filters and feature-result pagination remain partial." },
	"R-02": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert evidence validation/history and no-write rejections; rendered Maintainer changes requirement state, adds HTTPS evidence and links an existing task, then reloads and checks persisted Worker data and visible evidence.", gaps: "Evidence invalidation and complete rendered history navigation remain partial." },
	"R-03": { testFiles: [...workerFiles, ...uiFiles], classification: ["automated", "manual"], assertionEvidence: "A regression asserts the UI CSRF header and Worker rejects wrong-origin/missing-token requests without persisted mutation.", gaps: "Prior report includes a full rendered-browser retest; the browser suite does not repeat that admin flow." },
	"R-04": { testFiles: [...workerFiles, "test/roadmap-visual.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker checks denied-state no-write behavior; rendered Release Manager edits an authorized criterion while the Administration link stays hidden and an admin API returns 403.", gaps: "Other release states and their evidence combinations remain primarily Worker-tested." },
	"R-05": { testFiles: [...workerFiles, "test/feature-search-catalog.spec.ts", ...e2eFiles], classification: ["partially automated", "redundant"], assertionEvidence: "Import tests assert persisted catalog diff and malformed rejection; one rendered Maintainer journey uploads valid and incompatible catalogs and then edits requirement evidence/task links.", gaps: "Overlaps ADM-05 import assertions; no external catalog source is fetched." },
	"W-01": { testFiles: [...unitFiles, "e2e/roles-and-guidance.spec.ts"], classification: ["partially automated", "manual"], assertionEvidence: "Graph helpers plus rendered C1/C2/C3 navigation, search, SVG, and a private-to-applied architecture decision change are asserted.", gaps: "Native zoom/pan, interaction with every graph control, and touch input remain untested; native browser zoom stays BLOCKED." },
	"W-02": { testFiles: [...workerFiles, ...unitFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 covers element/relationship lifecycle and negative cases; browser approves and applies an element plus relationship, checks model persistence/history, and creates a linked task.", gaps: "Editing every graph element/relationship control remains partial." },
	"W-03": { testFiles: [...workerFiles, ...unitFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Rendered journey creates and edits a private draft with alternatives, publishes it, adds a public alternative/comment, and reviews as another identity; Worker tests retain privacy and denial cases.", gaps: "The current Worker supports adding alternatives but has no persisted edit operation for an existing alternative; editing a saved alternative is therefore not automated or claimed as covered. Private reviewer-note remains Worker/UI-contract tested." },
	"W-04": { testFiles: [...workerFiles, ...unitFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Rendered independent Maintainer approves, applies, and verifies model/history/task link; Worker/D1 retains conflict, apply-once, reject and defer assertions.", gaps: "Rendered reject/defer and conflicting browser edits remain partial; Worker/D1 covers those service states." },
	"G-01": { testFiles: [...uiFiles, "test/guidance-catalog.spec.ts", "test/guidance-context.spec.ts", "e2e/roles-and-guidance.spec.ts"], classification: ["partially automated", "manual"], assertionEvidence: "Catalog/context tests and a rendered Architecture-linked Guidance search and topic load are asserted.", gaps: "Rendered recovery from injected catalog-load outage remains covered by DOM tests, not browser automation." },
	"G-02": { testFiles: [...uiFiles, "test/guidance-request-gate.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "DOM tests assert MCP endpoint/config controls and guidance load/retry failure paths.", gaps: "A real MCP client launch is historical evidence and not part of the routine suite." },
	"X-01": { testFiles: [...uiFiles, "test/i18n.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Translation contracts and rendered browser language switch assert English/Portuguese text and preserved search form state.", gaps: "Preservation of every authenticated form/context remains prior browser evidence." },
	"X-02": { testFiles: [...uiFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Responsive header contract and browser overflow are asserted at 1280px and 390px; keyboard focus has a DOM regression.", gaps: "Touch emulation, other browser engines, all historical widths, and native 150%/200% zoom are not in this runner; native zoom remains BLOCKED." },
	"DX-01": { title: "Institutional Discord publication safety and recovery (supplemental; outside the 39 baseline IDs)", priorStatus: "not in baseline", testFiles: ["test/discord-publisher.spec.ts", "scripts/discord-cli-suite.mjs"], classification: ["automated with simulated Discord", "external"], assertionEvidence: "Mocked API tests exercise allowlisted destinations, payload validation, permission checks, retry bounds, duplicate prevention, publication identity and no-write dry-run/invalid states.", gaps: "No live Discord reads or writes run in acceptance; publishing remains a separate explicit operation with credentials." },
};

const caseMatchers = {
	"P-01": ["shows claim eligibility and progress states consistently", "visitor dashboard, navigation, seeded catalog"],
	"P-02": ["shows claim eligibility and progress states consistently", "visitor dashboard, navigation, seeded catalog"],
	"P-03": ["aggregates only registered cross-module task dependencies", "Project Map geometry"],
	"P-04": ["serves paginated task filters, public dependency details", "visitor dashboard, navigation, seeded catalog"],
	"P-05": ["enforces dependencies, rejects cycles, and paginates task listing", "filters functional requirements and paginates", "visitor dashboard, navigation, seeded catalog"],
	"P-06": ["validates canonical-host MCP lease, heartbeat, release, and submission"],
	"P-07": ["provides a stable ten-person ranking cursor", "paginates public activity and contributions", "deterministic MCP contribution is independently reviewed"],
	"A-01": ["links OAuth sessions and revocable MCP credentials to GitHub identity"],
	"A-02": ["collaborator issues, rotates, revokes a scoped credential", "maintainer creates a task", "shows Administration only to authorized"],
	"A-03": ["collaborator issues, rotates, revokes a scoped credential"],
	"A-04": ["rejects expired and revoked credentials while rotating a live credential", "collaborator issues, rotates, revokes a scoped credential"],
	"A-05": ["keeps bodyless credential revocation JSON-protected", "collaborator issues, rotates, revokes a scoped credential"],
	"A-06": ["rejects expired and revoked credentials while rotating a live credential", "excludes expired credentials from account active counts"],
	"M-01": ["serves current stateless MCP discovery", "publishes reservation lifecycle guidance through MCP discovery"],
	"M-02": ["enforces strict MCP tool schemas before dispatch", "publishes reservation lifecycle guidance through MCP discovery"],
	"M-03": ["recovers the same active lease after a transient heartbeat storage failure", "keeps lease recovery margin at the supported heartbeat interval boundaries"],
	"M-04": ["supports two independent clients, safe simultaneous claims, submit, and independent review", "validates canonical-host MCP lease"],
	"C-01": ["supports two independent clients, safe simultaneous claims, submit, and independent review", "handles a burst of 10 independent agents"],
	"C-02": ["actual CLI exit codes distinguish unpublished from blocked"],
	"C-03": ["validates canonical-host MCP lease, heartbeat, release, and submission", "serves paginated task filters, public dependency details"],
	"C-04": ["enforces collaborator reservation limits across multiple agents", "measures sustained mixed traffic and failure isolation"],
	"ADM-01": ["protects task registry, context, and permanent recognition management", "maintainer creates a task"],
	"ADM-02": ["lets Maintainers manage leases, prevents Release Manager access", "maintainer creates a task while release manager"],
	"ADM-03": ["supports two independent clients, safe simultaneous claims, submit, and independent review"],
	"ADM-04": ["protects task registry, context, and permanent recognition management"],
	"ADM-05": ["imports roadmap catalog idempotently while preserving status and task associations", "migrates exactly the versioned catalog", "maintainer imports roadmap catalog"],
	"R-01": ["filters functional requirements and paginates only the selected catalog slice", "Roadmap search and Architecture", "maintainer imports roadmap catalog", "visitor dashboard, navigation, seeded catalog"],
	"R-02": ["invalidates a verified feature when its last public evidence is invalidated", "maintainer imports roadmap catalog"],
	"R-03": ["web sessions", "rechecks the active session at the comment write"],
	"R-04": ["authorizes, audits, invalidates, and counts persisted release acceptance criteria", "maintainer creates a task while release manager"],
	"R-05": ["imports roadmap catalog idempotently while preserving status and task associations", "migrates exactly the versioned catalog", "maintainer imports roadmap catalog"],
	"W-01": ["Roadmap search and Architecture C1/C2/C3", "Architecture proposal moves from private draft"],
	"W-02": ["validates element and relationship lifecycle, evidence, and links to existing work", "Architecture proposal moves from private draft"],
	"W-03": ["creates and preserves private proposals without exposing their content or links", "Architecture proposal moves from private draft"],
	"W-04": ["discusses, approves a frozen change, applies it once", "Architecture proposal moves from private draft"],
	"G-01": ["Guidance opens, searches topics", "searches topic data"],
	"G-02": ["Guidance opens, searches topics", "request-gate"],
	"X-01": ["visitor dashboard, navigation, seeded catalog, search, and view controls", "Translation contracts"],
	"X-02": ["renders the dashboard without horizontal overflow", "keyboard focus", "Roadmap search and Architecture C1/C2/C3"],
	"DX-01": ["institutional content loads six English publications", "unknown destination before making API writes", "REST client safety does not expose tokens", "publisher operations requires confirmation and dry-run performs no writes", "publisher operations blocks identity and permission mismatches"],
};

main().catch(error => {
	console.error(`Acceptance runner failed: ${error.message}`);
	process.exitCode = 1;
});

async function printPlaywrightFailures(path) {
	try {
		const report = JSON.parse(await readFile(path, "utf8"));
		const failed = [];
		const visit = (suite, prefix) => {
			const title = [prefix, suite.title].filter(Boolean).join(" > ");
			for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) for (const result of test.results ?? []) if (!["passed", "skipped"].includes(result.status)) failed.push({ title: [title, spec.title].filter(Boolean).join(" > "), status: result.status, message: sanitizeLog(String(result.error?.message ?? "no error message")).replace(/\u001b\[[0-9;]*m/g, "").slice(0, 1200) });
			for (const child of suite.suites ?? []) visit(child, title);
		};
		for (const suite of report.suites ?? []) visit(suite, "");
		console.log(`::group::Failing rendered tests (${failed.length})`);
		for (const item of failed) console.log(`FAILED ${item.title} [${item.status}]\n${item.message}\n`);
		console.log("::endgroup::");
	} catch (error) {
		console.log(`Could not read the Playwright failure report: ${error.message}`);
	}
}
