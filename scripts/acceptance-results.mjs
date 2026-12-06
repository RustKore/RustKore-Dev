import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const missing = (message) => ({ status: "invalid", passed: 0, failed: 0, skipped: 0, interrupted: 0, cases: [], error: message });

function normalizeCaseStatus(status) {
	if (["passed", "pass", "ok", "expected"].includes(status)) return "passed";
	if (["skipped", "pending", "todo", "skip"].includes(status)) return "skipped";
	if (["interrupted", "cancelled", "canceled", "timedout", "timed_out", "timeout"].includes(String(status).toLowerCase())) return "interrupted";
	if (["failed", "fail", "not ok", "unexpected"].includes(String(status).toLowerCase())) return "failed";
	return "invalid";
}

function finalizeSuite(cases, exitCode, declared = {}) {
	const counts = Object.fromEntries(["passed", "failed", "skipped", "interrupted", "invalid"].map(status => [status, cases.filter(item => item.status === status).length]));
	const total = cases.length;
	if (!total) return { ...missing("suite contained no test cases"), exitCode, ...declared };
	const ids = cases.map(item => item.id);
	if (new Set(ids).size !== ids.length) return { ...missing("suite contains duplicate case identities"), exitCode, ...declared, cases };
	const status = exitCode !== 0 || counts.failed || counts.interrupted || counts.invalid ? "failed" : counts.skipped ? "incomplete" : "passed";
	return { status, exitCode, tests: total, ...counts, cases, ...declared };
}

export function evaluateVitest(report, exitCode, root = process.cwd()) {
	if (!report || !Array.isArray(report.testResults) || !Number.isInteger(report.numTotalTests)) return missing("Vitest JSON report is missing or has an unsupported shape");
	const cases = [];
	for (const suite of report.testResults) {
		const file = String(suite.name ?? "").replace(`${root}/`, "").replaceAll("\\", "/");
		if (!Array.isArray(suite.assertionResults)) return missing(`Vitest suite ${file || "<unknown>"} has no assertionResults array`);
		for (const item of suite.assertionResults) {
			const title = item.fullName || [...(item.ancestorTitles ?? []), item.title].filter(Boolean).join(" > ");
			const status = normalizeCaseStatus(item.status);
			cases.push({ id: `vitest:${file}::${title}`, file, title, status });
		}
	}
	if (cases.length !== report.numTotalTests) return missing(`Vitest declared ${report.numTotalTests} tests but reported ${cases.length} assertion cases`);
	for (const key of ["numPassedTests", "numFailedTests", "numPendingTests", "numTodoTests"]) {
		if (report[key] !== undefined && !Number.isInteger(report[key])) return missing(`Vitest ${key} is not an integer`);
	}
	const declaredPassed = report.numPassedTests ?? cases.filter(item => item.status === "passed").length;
	const declaredFailed = report.numFailedTests ?? cases.filter(item => item.status === "failed").length;
	if (declaredPassed !== cases.filter(item => item.status === "passed").length || declaredFailed !== cases.filter(item => item.status === "failed").length) return missing("Vitest aggregate counts disagree with individual assertion cases");
	const declaredSkipped = (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0);
	if (declaredSkipped !== cases.filter(item => item.status === "skipped").length) return missing("Vitest skipped counts disagree with individual assertion cases");
	return finalizeSuite(cases, exitCode, { suites: report.numTotalTestSuites ?? report.testResults.length });
}

export function evaluateNodeTap(output, exitCode) {
	if (typeof output !== "string" || !output.trim()) return missing("Node TAP output is missing");
	const cases = [];
	const lines = output.split(/\r?\n/);
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		const match = line.match(/^\s*(ok|not ok)\s+\d+(?:\s+-\s+(.*))?$/);
		if (!match) continue;
		const detail = lines.slice(index + 1, lines.findIndex((item, next) => next > index && /^\s*(?:ok|not ok)\s+\d+/.test(item)) < 0 ? lines.length : lines.findIndex((item, next) => next > index && /^\s*(?:ok|not ok)\s+\d+/.test(item)));
		if (detail.find(item => /type:\s*'(?:suite|test)'/.test(item))?.includes("'suite'")) continue;
		const titleWithDirective = match[2] ?? "(unnamed test)";
		const skipped = /#\s*(?:SKIP|TODO)\b/i.test(titleWithDirective);
		const status = skipped ? "skipped" : match[1] === "ok" ? "passed" : "failed";
		const title = titleWithDirective.replace(/\s+#\s*(?:SKIP|TODO)\b.*$/i, "").trim();
		cases.push({ id: `node:${title}`, title, status });
	}
	const declared = output.match(/^# tests (\d+)$/m);
	if (!declared) return missing("Node TAP summary (# tests) is missing");
	const summaryCounts = {};
	for (const label of ["pass", "fail", "skipped", "cancelled"]) {
		const value = output.match(new RegExp(`^# ${label} (\\d+)$`, "m"));
		if (!value) return missing(`Node TAP summary (# ${label}) is missing`);
		summaryCounts[label] = Number(value[1]);
	}
	if (Number(declared[1]) !== cases.length + summaryCounts.cancelled) return missing(`Node declared ${declared[1]} tests but TAP contained ${cases.length} results and ${summaryCounts.cancelled} cancellations`);
	if (summaryCounts.pass !== cases.filter(item => item.status === "passed").length || summaryCounts.fail !== cases.filter(item => item.status === "failed").length || summaryCounts.skipped !== cases.filter(item => item.status === "skipped").length) return missing("Node TAP aggregate counts disagree with individual results");
	if (summaryCounts.cancelled) cases.push(...Array.from({ length: summaryCounts.cancelled }, (_, index) => ({ id: `node:interrupted:${index + 1}`, title: `cancelled test ${index + 1}`, status: "interrupted" })));
	return finalizeSuite(cases, exitCode, { suites: Number(output.match(/^# suites (\d+)$/m)?.[1] ?? 0) });
}

function playwrightSpecs(suites, path = []) {
	const found = [];
	for (const suite of suites ?? []) {
		const nextPath = [...path, suite.title].filter(Boolean);
		for (const spec of suite.specs ?? []) found.push({ spec, suitePath: nextPath });
		found.push(...playwrightSpecs(suite.suites, nextPath));
	}
	return found;
}

export function evaluatePlaywright(report, exitCode) {
	if (!report || !Array.isArray(report.suites)) return missing("Playwright JSON report is missing or has an unsupported shape");
	const cases = [];
	for (const { spec, suitePath } of playwrightSpecs(report.suites)) {
		const title = [...suitePath, spec.title].filter(Boolean).join(" > ");
		const file = String(spec.file ?? "").replaceAll("\\", "/");
		const results = spec.tests?.flatMap(item => item.results ?? []) ?? [];
		let status = "not_run";
		if (results.some(result => result.status === "skipped") || spec.tests?.some(item => item.expectedStatus === "skipped")) status = "skipped";
		else if (results.length) {
			const last = results.at(-1);
			status = spec.ok === true ? "passed" : spec.ok === false ? "failed" : normalizeCaseStatus(last.status);
			if (results.some(result => result.status === "timedOut" || result.status === "interrupted")) status = "interrupted";
		}
		cases.push({ id: `playwright:${file}::${title}`, file, title, status, attempts: results.length });
	}
	if (!cases.length) return missing("Playwright report contained no test cases");
	if (cases.some(item => item.status === "invalid" || item.status === "not_run")) return { ...finalizeSuite(cases, exitCode, { error: "Playwright contained invalid or unexecuted cases" }), status: "invalid" };
	return finalizeSuite(cases, exitCode);
}

export function readJsonReport(text, label) {
	if (typeof text !== "string" || !text.trim()) throw new Error(`${label} report is missing`);
	try { return JSON.parse(text); }
	catch (error) { throw new Error(`${label} report is invalid JSON: ${error.message}`); }
}

export function validateMatrix(rows, mappedIds, expectedCount = 39) {
	const ids = rows.map(row => row.id);
	const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
	const mapped = new Set(mappedIds);
	const rowSet = new Set(ids);
	const absentIds = [...mapped].filter(id => !rowSet.has(id));
	const unknownIds = [...rowSet].filter(id => !mapped.has(id));
	const issues = [];
	if (ids.length !== expectedCount) issues.push(`expected ${expectedCount} baseline rows, found ${ids.length}`);
	if (duplicateIds.length) issues.push(`duplicate IDs: ${duplicateIds.join(", ")}`);
	if (absentIds.length) issues.push(`missing baseline IDs: ${absentIds.join(", ")}`);
	if (unknownIds.length) issues.push(`unmapped IDs: ${unknownIds.join(", ")}`);
	return { valid: issues.length === 0, expectedCount, observedCount: ids.length, duplicateIds, absentIds, unknownIds, issues };
}

export function matrixFailures(matrixCheck) {
	if (matrixCheck.valid) return [];
	return matrixCheck.issues.map(issue => `functional matrix reconciliation failed: ${issue}`);
}

export function sanitizeRunFixture(run) {
	const { fixture, ...summary } = run;
	return { ...summary, fixture: fixture ? { preparedSessions: Object.keys(fixture) } : null };
}

export function compareExecutions(first, second) {
	if (!first || !second) return { consistent: false, details: "repeatability requires two completed runs" };
	const differences = [];
	for (const suite of ["vitest", "node", "playwright"]) {
		const a = first.suites?.[suite], b = second.suites?.[suite];
		if (!a || !b || a.status !== "passed" || b.status !== "passed") {
			differences.push(`${suite}: both executions must pass with interpretable reports`);
			continue;
		}
		const normalize = cases => cases.map(({ id, status }) => `${id}\0${status}`).sort();
		if (JSON.stringify(normalize(a.cases)) !== JSON.stringify(normalize(b.cases))) differences.push(`${suite}: test identities or outcomes differ`);
	}
	if (first.coverage && second.coverage && JSON.stringify(first.coverage) !== JSON.stringify(second.coverage)) differences.push("coverage values differ");
	return { consistent: differences.length === 0, details: differences.length ? differences.join("; ") : "Case identities, outcomes, and coverage match across two successful clean executions." };
}

const activeGroups = new Set();
let interruptedBy = null;
export function installAcceptanceSignalHandlers() {
	const handle = signal => {
		interruptedBy ??= signal;
		for (const group of activeGroups) void terminateProcessTree(group.pid, group.platform);
	};
	const onInt = () => handle("SIGINT"), onTerm = () => handle("SIGTERM");
	process.on("SIGINT", onInt);
	process.on("SIGTERM", onTerm);
	return () => { process.off("SIGINT", onInt); process.off("SIGTERM", onTerm); };
}

export function acceptanceInterrupted() { return interruptedBy; }

export async function terminateProcessTree(pid, platform = process.platform, graceMs = 800) {
	if (!Number.isInteger(pid) || pid <= 0) return;
	if (platform === "win32") {
		await new Promise(resolve => {
			const killer = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
			killer.once("error", resolve);
			killer.once("close", resolve);
			setTimeout(() => { killer.kill(); resolve(); }, 2_000).unref();
		});
		return;
	}
	const signalGroup = signal => { try { process.kill(-pid, signal); return true; } catch { return false; } };
	if (!signalGroup("SIGTERM")) return;
	const deadline = Date.now() + graceMs;
	while (Date.now() < deadline) {
		try { process.kill(-pid, 0); } catch { return; }
		await delay(50);
	}
	signalGroup("SIGKILL");
	const killDeadline = Date.now() + 1_000;
	while (Date.now() < killDeadline) {
		try { process.kill(-pid, 0); } catch { return; }
		await delay(50);
	}
}

export function runManagedProcess(command, args, { cwd, env = process.env, timeoutMs = 120_000, graceMs = 800, maxOutputBytes = 4_000_000 } = {}) {
	return new Promise(resolve => {
		let stdout = "", stderr = "", timedOut = false, outputBytes = 0, settled = false;
		const child = spawn(command, args, { cwd, env, detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
		if (child.pid) activeGroups.add({ pid: child.pid, platform: process.platform });
		const append = (current, chunk) => {
			const value = chunk.toString(); outputBytes += Buffer.byteLength(value);
			if (outputBytes <= maxOutputBytes) return current + value;
			const allowed = Math.max(0, maxOutputBytes - Buffer.byteLength(current));
			return current + value.slice(0, allowed) + "\n[acceptance output truncated at configured limit]\n";
		};
		child.stdout.on("data", chunk => { stdout = append(stdout, chunk); });
		child.stderr.on("data", chunk => { stderr = append(stderr, chunk); });
		const timer = setTimeout(() => { timedOut = true; if (child.pid) void terminateProcessTree(child.pid, process.platform, graceMs); }, timeoutMs);
		timer.unref?.();
		const finish = async code => {
			if (settled) return; settled = true; clearTimeout(timer);
			if (child.pid) {
				await terminateProcessTree(child.pid, process.platform, graceMs);
				for (const group of activeGroups) if (group.pid === child.pid) activeGroups.delete(group);
			}
			resolve({ pid: child.pid ?? null, exitCode: timedOut ? 124 : code ?? 1, stdout, stderr, timedOut, interrupted: interruptedBy !== null });
		};
		child.once("error", error => { stderr += `${error.message}\n`; void finish(1); });
		child.once("close", code => { void finish(code); });
	});
}
