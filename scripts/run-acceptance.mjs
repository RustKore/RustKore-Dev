import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = join(root, "artifacts", "acceptance");

async function main() {
const tmpRoot = await mkdtemp(join(tmpdir(), "rustkore-acceptance-"));
const startedAt = Date.now();
const runs = [];
const failures = [];
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const commit = await commandOutput("git", ["rev-parse", "HEAD"]);
const migrationCount = (await readdir(join(root, "migrations"))).filter(file => /^\d+_.+\.sql$/.test(file)).length;
const matrix = await readFunctionalMatrix();

	await rm(outputDir, { recursive: true, force: true });
	await mkdir(outputDir, { recursive: true });

try {
	for (let index = 1; index <= 2; index++) {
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

		const unitPath = join(runDir, "vitest.json");
		const coverageDir = join(evidenceDir, "coverage");
		const unit = await runPhase(run, evidenceDir, "unit-worker-d1", "npm", ["run", "test:unit", "--", "--reporter=json", `--outputFile=${unitPath}`, "--coverage.enabled", "--coverage.provider=istanbul", "--coverage.reporter=text", "--coverage.reporter=json-summary", `--coverage.reportsDirectory=${coverageDir}`]);
		if (unit.exitCode === 0) {
			try {
				run.unitSummary = summarizeVitest(JSON.parse(await readFile(unitPath, "utf8")));
				run.coverageSummary = summarizeCoverage(JSON.parse(await readFile(join(coverageDir, "coverage-summary.json"), "utf8")));
				await writeFile(join(evidenceDir, "vitest-summary.json"), JSON.stringify(run.unitSummary, null, 2));
				await writeFile(join(evidenceDir, "coverage-summary.json"), JSON.stringify(run.coverageSummary, null, 2));
			}
			catch (error) { failures.push(`run ${index}: could not read Vitest JSON report: ${error.message}`); }
		}

		const nodeTests = await runPhase(run, evidenceDir, "node-contract", "npm", ["run", "test:node"]);
		if (nodeTests.exitCode === 0) {
			run.nodeSummary = summarizeNodeText(nodeTests.stdout);
			await writeFile(join(evidenceDir, "node-summary.json"), JSON.stringify(run.nodeSummary, null, 2));
		}

		const e2e = await runPlaywright(run, evidenceDir, persistDir, index);
		run.e2eSummary = e2e.summary;
		run.durationMs = Date.now() - runStarted;
		runs.push(run);
		if (run.migrationsApplied !== migrationCount) failures.push(`run ${index}: D1 migration preflight failed`);
		if (unit.exitCode !== 0) failures.push(`run ${index}: Vitest Worker/D1 suite failed (exit ${unit.exitCode})`);
		if (nodeTests.exitCode !== 0) failures.push(`run ${index}: Node contract suite failed (exit ${nodeTests.exitCode})`);
		if (e2e.exitCode !== 0) failures.push(`run ${index}: rendered browser suite failed (exit ${e2e.exitCode})`);
	}
} finally {
	await rm(tmpRoot, { recursive: true, force: true });
}

const repeatability = compareRuns(runs);
if (!repeatability.consistent) failures.push(`clean runs differ: ${repeatability.details}`);

const report = {
	product: pkg.name,
	version: pkg.version,
	commit,
	generatedAt: new Date().toISOString(),
	durationMs: Date.now() - startedAt,
	runs,
	failures,
	groups: [...matrix, ...Object.entries(coverageEvidence).filter(([id]) => !matrix.some(group => group.id === id)).map(([id, evidence]) => ({ id, title: evidence.title, priorStatus: evidence.priorStatus }))].map(group => {
		const evidence = coverageEvidence[group.id] ?? { testFiles: [], classification: ["manual"], assertionEvidence: "No matching automated behavioral assertion is currently mapped.", gaps: "The prior report's manual evidence is not replayed by this deterministic run." };
		const failedUnit = evidence.testFiles.some(file => runs.some(run => run.unitSummary?.failedTestFiles?.includes(file)));
		const failedBrowser = evidence.testFiles.includes("e2e/visitor.spec.ts") && runs.some(run => (run.e2eSummary?.summary?.failed ?? 0) > 0);
		const failedNode = evidence.testFiles.some(file => file.startsWith("scripts/")) && runs.some(run => (run.nodeSummary?.failed ?? 0) > 0);
		return { ...group, ...evidence, automatedExecution: evidence.testFiles.length ? (failedUnit || failedBrowser || failedNode ? "mapped assertion failed" : failures.length ? "run incomplete/failed" : "passed twice") : "not automated" };
	}),
	repeatability,
	matrixIntegrity: { declaredBaselineGroups: 39, observedUniqueIds: matrix.length, note: matrix.length === 39 ? "Matches the stated baseline." : `The report states 39 groups but currently contains ${matrix.length} distinct matrix IDs; all IDs are retained.` },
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
}

async function runPhase(run, evidenceDir, name, bin, args) {
	const phaseStarted = Date.now();
	const result = await runCommand(bin, args, { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false", CI: process.env.CI ?? "1" } });
	const phase = { exitCode: result.exitCode, durationMs: Date.now() - phaseStarted };
	run.phases[name] = phase;
	await writeFile(join(evidenceDir, `${name}.log`), sanitizeLog(`${result.stdout}${result.stderr}`));
	return { ...phase, ...result };
}

async function runPlaywright(run, evidenceDir, persistDir, index) {
	const port = 8797 + index;
	const configPath = join(persistDir, "wrangler.jsonc");
	await writeFile(configPath, JSON.stringify({
		"$schema": join(root, "node_modules/wrangler/config-schema.json"),
		name: "rustkore-acceptance",
		main: join(root, "src/index.ts"),
		compatibility_date: "2026-11-23",
		vars: { GITHUB_REPOSITORY: "RustKore/RustKore", GITHUB_REPOSITORY_ID: "1472554035" },
		assets: { directory: join(root, "public"), binding: "ASSETS", not_found_handling: "single-page-application", run_worker_first: ["/api/*", "/auth/*", "/mcp", "/health", "/setup", "/admin/*"] },
		d1_databases: [{ binding: "rustkore_db", database_name: "rustkore-db", database_id: "0e4a8136-e767-4c7e-9a85-b8df8ee5afc1", migrations_dir: join(root, "migrations") }],
	}, null, 2));
	const worker = spawn("npx", ["wrangler", "dev", "--config", configPath, "--local", `--persist-to=${persistDir}`, "--ip", "127.0.0.1", "--port", String(port), "--show-interactive-dev-session=false"], {
		cwd: persistDir,
		stdio: ["ignore", "pipe", "pipe"],
		env: { ...process.env, WRANGLER_SEND_METRICS: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false" },
	});
	let workerLog = "";
	worker.stdout.on("data", chunk => workerLog += chunk.toString());
	worker.stderr.on("data", chunk => workerLog += chunk.toString());
	let e2eResult = { exitCode: 1, stdout: "", stderr: "" };
	try {
		await waitForWorker(`http://127.0.0.1:${port}/health`, worker);
		e2eResult = await runCommand("npx", ["playwright", "test", "--config=playwright.config.ts", "--reporter=json"], {
			cwd: root,
			env: { ...process.env, RK_ACCEPTANCE_BASE_URL: `http://127.0.0.1:${port}`, CI: process.env.CI ?? "1" },
		});
	} catch (error) {
		e2eResult.stderr += `${error.message}\n`;
	} finally {
		worker.kill("SIGTERM");
		await Promise.race([new Promise(resolve => worker.once("exit", resolve)), new Promise(resolve => setTimeout(resolve, 5_000))]);
		await writeFile(join(evidenceDir, "worker.log"), sanitizeLog(workerLog));
	}
	const summary = parsePlaywrightOutput(e2eResult.stdout);
	run.phases[`browser-${index}`] = { exitCode: e2eResult.exitCode, durationMs: 0, ...summary };
	await writeFile(join(evidenceDir, "playwright.json"), JSON.stringify(summary.report ?? summary, null, 2));
	await writeFile(join(evidenceDir, "browser.log"), sanitizeLog(`${e2eResult.stdout}${e2eResult.stderr}`));
	return { exitCode: e2eResult.exitCode, summary };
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
	for (const run of report.runs) lines.push(`| ${run.number} | ${run.migrationsApplied ?? 0}/${run.migrationCount} | ${run.unitSummary?.passed ?? 0}/${run.unitSummary?.tests ?? 0} | ${run.nodeSummary?.passed ?? 0}/${run.nodeSummary?.tests ?? 0} | ${run.e2eSummary?.summary?.passed ?? 0}/${run.e2eSummary?.summary?.tests ?? 0} | ${run.coverageSummary?.lines?.percent ?? "n/a"}% | ${run.coverageSummary?.branches?.percent ?? "n/a"}% | ${(run.durationMs / 1000).toFixed(1)}s |`);
	lines.push("", `Repeatability: ${report.repeatability.consistent ? "PASS" : "FAIL"} — ${report.repeatability.details}`);
	lines.push("", "## Coverage against the existing matrix", "", "| ID | Prior result | Automation | Assertions / evidence exercised | Known gap |", "|---|---|---|---|---|");
	for (const group of report.groups) lines.push(`| ${group.id} | ${group.priorStatus} | ${group.testFiles.length ? `${group.classification.join(", ")} (${group.automatedExecution})` : group.classification.join(", ")} | ${group.assertionEvidence} ${group.testFiles.map(file => `\`${file}\``).join(" ")} | ${group.gaps} |`);
	lines.push("", "## External and previously blocked checks", "", ...report.externalDependencies.map(item => `- **${item.name}:** ${item.status} — ${item.reason}.`));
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
const e2eFiles = ["e2e/visitor.spec.ts"];
const coverageEvidence = {
	"P-01": { testFiles: e2eFiles, classification: ["partially automated", "manual"], assertionEvidence: "Rendered heading, public identity, page navigation and live dashboard fetch are asserted.", gaps: "Remaining navigation destinations and history views retain only the prior browser evidence." },
	"P-02": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Dashboard count and empty-state are asserted against a local Worker/D1; Worker tests compare responses and persisted aggregates.", gaps: "Timed refresh and injected outage/retry are not replayed by the acceptance browser suite." },
	"P-03": { testFiles: [...workerFiles, "test/project-map.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Project Map geometry and dependency graph have deterministic assertions; browser switches rendered module map/table.", gaps: "Non-empty selection and matching task navigation remain covered by the prior manual report." },
	"P-04": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert filtered pages and task detail payloads; browser asserts live search and empty result state.", gaps: "Direct-link detail/history behavior remains manual." },
	"P-05": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert cursor advancement, combined filters, dependencies and detail criteria against D1.", gaps: "Rendered multi-filter combinations and load-more control are not replayed automatically." },
	"P-06": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker lifecycle tests assert claim/release transitions and persisted public-state aggregation.", gaps: "The dashboard reload after MCP transition is only in the prior browser evidence." },
	"P-07": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert ranking, profile summaries, history filters/cursors and reservation counts.", gaps: "Rendered history filters, contributor profile navigation and pagination remain manual." },
	"A-01": { testFiles: workerFiles, classification: ["partially automated", "external"], assertionEvidence: "OAuth state, callback validation and account/session persistence use a local GitHub API fixture.", gaps: "Real GitHub OAuth remains BLOCKED and is not run by this command." },
	"A-02": { testFiles: [...workerFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert session identity/capabilities and denied role boundaries; browser asserts visitor role only.", gaps: "Rendered navigation for all roles remains manual; OAuth identity is separate." },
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
	"ADM-01": { testFiles: [...workerFiles, ...uiFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 asserts task field persistence, dependency validation, atomic rejection and no partial writes.", gaps: "Admin form validation and successful edit remain browser evidence." },
	"ADM-02": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert lease owner permissions, pagination, extension limits and release side effects.", gaps: "Admin reservation controls remain manual." },
	"ADM-03": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert submission review, status transitions, GitHub integration fixture outcomes and no-write denials.", gaps: "Rendered maintainer review flow remains manual." },
	"ADM-04": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert owner capabilities, suspension/revocation, recognition and prohibited admin writes.", gaps: "Rendered collaborator management is not rerun." },
	"ADM-05": { testFiles: [...workerFiles, "test/feature-search-catalog.spec.ts"], classification: ["partially automated", "manual", "redundant"], assertionEvidence: "Worker tests assert context persistence/MCP reads and catalog import validation; invalid import preserves prior D1 state.", gaps: "Rendered file chooser and valid catalog import remain manual; overlaps R-05." },
	"R-01": { testFiles: [...workerFiles, "test/roadmap-visual.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert search, categories, pagination and invalid filters; visual model tests assert empty-state metrics.", gaps: "Rendered non-empty filter/pagination journey remains manual." },
	"R-02": { testFiles: workerFiles, classification: ["partially automated", "manual"], assertionEvidence: "Worker tests assert evidence validation, task association/history, ownership and rejected mutations leave D1 unchanged.", gaps: "Rendered feature detail and evidence history are not replayed." },
	"R-03": { testFiles: [...workerFiles, ...uiFiles], classification: ["automated", "manual"], assertionEvidence: "A regression asserts the UI CSRF header and Worker rejects wrong-origin/missing-token requests without persisted mutation.", gaps: "Prior report includes a full rendered-browser retest; the browser suite does not repeat that admin flow." },
	"R-04": { testFiles: [...workerFiles, "test/roadmap-visual.spec.ts"], classification: ["partially automated", "manual"], assertionEvidence: "Worker and rule tests assert release-role boundaries, state/evidence requirements and unchanged rows on denial.", gaps: "Rendered Release Manager edits remain manual." },
	"R-05": { testFiles: [...workerFiles, "test/feature-search-catalog.spec.ts"], classification: ["partially automated", "manual", "redundant"], assertionEvidence: "Import tests assert accepted catalog diff, malformed catalog rejection and persistent version/count state.", gaps: "Rendered file upload is not automated; overlaps ADM-05." },
	"W-01": { testFiles: [...unitFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Graph model/geometry and access helpers are asserted; browser reaches the Architecture page.", gaps: "C1/C2/C3 pointer, keyboard, zoom/pan/filter interactions remain prior manual evidence." },
	"W-02": { testFiles: [...workerFiles, ...unitFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 asserts element/relationship CRUD, evidence/history, links and authorization.", gaps: "Rendered architecture detail/evidence workflow remains manual." },
	"W-03": { testFiles: [...workerFiles, ...unitFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 asserts private drafts, author/reviewer access, alternatives, comments and no private-data disclosure.", gaps: "Rendered proposal editing/discussion remains manual." },
	"W-04": { testFiles: [...workerFiles, ...unitFiles], classification: ["partially automated", "manual"], assertionEvidence: "Worker/D1 asserts independent decisions, apply-once semantics, stale revision conflicts and history.", gaps: "Rendered approve/reject/defer lifecycle remains manual." },
	"G-01": { testFiles: [...uiFiles, "test/guidance-catalog.spec.ts", "test/guidance-context.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Guidance catalog/context tests and DOM regressions assert search data, retry and context behavior.", gaps: "Rendered complete Guidance navigation journey remains manual." },
	"G-02": { testFiles: [...uiFiles, "test/guidance-request-gate.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "DOM tests assert MCP endpoint/config controls and guidance load/retry failure paths.", gaps: "A real MCP client launch is historical evidence and not part of the routine suite." },
	"X-01": { testFiles: [...uiFiles, "test/i18n.spec.ts", ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Translation contracts and rendered browser language switch assert English/Portuguese text and preserved search form state.", gaps: "Preservation of every authenticated form/context remains prior browser evidence." },
	"X-02": { testFiles: [...uiFiles, ...e2eFiles], classification: ["partially automated", "manual"], assertionEvidence: "Responsive header contract and browser overflow are asserted at 1280px and 390px; keyboard focus has a DOM regression.", gaps: "Touch emulation, other browser engines, all historical widths, and native 150%/200% zoom are not in this runner; native zoom remains BLOCKED." },
	"DX-01": { title: "Institutional Discord publication safety and recovery (supplemental; outside the 39 baseline IDs)", priorStatus: "not in baseline", testFiles: ["test/discord-publisher.spec.ts", "scripts/discord-cli-suite.mjs"], classification: ["automated with simulated Discord", "external"], assertionEvidence: "Mocked API tests exercise allowlisted destinations, payload validation, permission checks, retry bounds, duplicate prevention, publication identity and no-write dry-run/invalid states.", gaps: "No live Discord reads or writes run in acceptance; publishing remains a separate explicit operation with credentials." },
};

main().catch(error => {
	console.error(`Acceptance runner failed: ${error.message}`);
	process.exitCode = 1;
});
