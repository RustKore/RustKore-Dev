import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { describe, it } from "node:test";
import {
	compareExecutions,
	evaluateNodeTap,
	evaluatePlaywright,
	evaluateVitest,
	matrixFailures,
	readJsonReport,
	runManagedProcess,
	sanitizeRunFixture,
	validateMatrix,
} from "./acceptance-results.mjs";

const vitestReport = {
	numTotalTests: 2, numPassedTests: 2, numFailedTests: 0, numPendingTests: 0,
	testResults: [{ name: `${process.cwd()}/test/example.spec.ts`, status: "passed", assertionResults: [
		{ fullName: "area > renders data", status: "passed" },
		{ fullName: "area > preserves data", status: "passed" },
	] }],
};

const nodeTap = `TAP version 13\n# Subtest: credential flow\nok 1 - credential flow\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n`;

const playwrightReport = { suites: [{ title: "account.spec.ts", file: "account.spec.ts", specs: [{ title: "credential issue and revoke", tests: [{ expectedStatus: "passed", results: [{ status: "passed" }] }] }] }] };

describe("acceptance result interpretation fails closed", () => {
	it("accepts a complete Vitest result and retains each case identity", () => {
		const result = evaluateVitest(vitestReport, 0);
		assert.equal(result.status, "passed");
		assert.deepEqual(result.cases.map(item => item.id), [
			"vitest:test/example.spec.ts::area > renders data",
			"vitest:test/example.spec.ts::area > preserves data",
		]);
	});

	it("a real Vitest failure remains failed even when the JSON is otherwise valid", () => {
		const failed = structuredClone(vitestReport);
		failed.numPassedTests = 1; failed.numFailedTests = 1;
		failed.testResults[0].assertionResults[1].status = "failed";
		assert.equal(evaluateVitest(failed, 1).status, "failed");
	});

	it("missing, malformed, and empty Vitest reports cannot pass", () => {
		assert.throws(() => readJsonReport("", "Vitest"), /report is missing/);
		assert.throws(() => readJsonReport("{", "Vitest"), /invalid JSON/);
		assert.equal(evaluateVitest({ numTotalTests: 0, testResults: [] }, 0).status, "invalid");
	});

	it("mismatched aggregate counts and skipped tests are explicit incomplete results", () => {
		const mismatch = structuredClone(vitestReport); mismatch.numPassedTests = 1;
		assert.equal(evaluateVitest(mismatch, 0).status, "invalid");
		const skipped = structuredClone(vitestReport);
		skipped.numTotalTests = 1; skipped.numPassedTests = 0; skipped.numPendingTests = 1;
		skipped.testResults[0].assertionResults = [{ fullName: "area > pending", status: "pending" }];
		assert.equal(evaluateVitest(skipped, 0).status, "incomplete");
		assert.equal(evaluateVitest(skipped, 0).skipped, 1);
	});

	it("uses Node TAP summaries and refuses absent or empty suites", () => {
		assert.equal(evaluateNodeTap(nodeTap, 0).status, "passed");
		assert.equal(evaluateNodeTap(nodeTap.replace("# pass 1", "# pass 0").replace("# fail 0", "# fail 1").replace("ok 1", "not ok 1"), 1).status, "failed");
		assert.equal(evaluateNodeTap("TAP version 13\n", 0).status, "invalid");
		assert.equal(evaluateNodeTap(nodeTap.replace("# tests 1", "# tests 0").replace("ok 1 - credential flow\n1..1", "1..0").replace("# pass 1", "# pass 0"), 0).status, "invalid");
		const cancelled = nodeTap.replace("# tests 1", "# tests 2").replace("# cancelled 0", "# cancelled 1");
		assert.equal(evaluateNodeTap(cancelled, 1).interrupted, 1);
	});

	it("uses Playwright cases and rejects missing, empty, or unexecuted reports", () => {
		assert.equal(evaluatePlaywright(playwrightReport, 0).status, "passed");
		assert.equal(evaluatePlaywright({ suites: [] }, 0).status, "invalid");
		assert.equal(evaluatePlaywright(null, 0).status, "invalid");
		const unrun = structuredClone(playwrightReport); unrun.suites[0].specs[0].tests[0].results = [];
		assert.equal(evaluatePlaywright(unrun, 0).status, "invalid");
		const failed = structuredClone(playwrightReport); failed.suites[0].specs[0].ok = false; failed.suites[0].specs[0].tests[0].results[0].status = "failed";
		assert.equal(evaluatePlaywright(failed, 1).status, "failed");
		const skipped = structuredClone(playwrightReport);
		skipped.suites[0].specs[0].ok = true;
		skipped.suites[0].specs[0].tests[0].expectedStatus = "skipped";
		skipped.suites[0].specs[0].tests[0].results[0].status = "skipped";
		const skippedResult = evaluatePlaywright(skipped, 0);
		assert.equal(skippedResult.status, "incomplete");
		assert.equal(skippedResult.skipped, 1);
		const expectedFailure = structuredClone(failed); expectedFailure.suites[0].specs[0].ok = true; expectedFailure.suites[0].specs[0].tests[0].expectedStatus = "failed";
		assert.equal(evaluatePlaywright(expectedFailure, 0).status, "passed");
	});

	it("matrix reconciliation reports duplicate, absent, and unknown IDs", () => {
		const valid = validateMatrix([{ id: "P-01" }, { id: "P-02" }], ["P-01", "P-02"], 2);
		assert.equal(valid.valid, true);
		const invalid = validateMatrix([{ id: "P-01" }, { id: "P-01" }, { id: "X-99" }], ["P-01", "P-02"], 2);
		assert.deepEqual(invalid.duplicateIds, ["P-01"]);
		assert.deepEqual(invalid.absentIds, ["P-02"]);
		assert.deepEqual(invalid.unknownIds, ["X-99"]);
		assert.deepEqual(matrixFailures(valid), []);
		assert.equal(matrixFailures(invalid).length, invalid.issues.length);
		assert(matrixFailures(invalid).every(issue => issue.startsWith("functional matrix reconciliation failed:")));
	});

	it("report summaries retain fixture names without serializing session or CSRF values", () => {
		const safe = sanitizeRunFixture({ number: 1, fixture: { collaborator: { session: "synthetic-session", csrf: "synthetic-csrf" } } });
		assert.deepEqual(safe, { number: 1, fixture: { preparedSessions: ["collaborator"] } });
		assert.equal(JSON.stringify(safe).includes("synthetic-"), false);
	});

	it("repeatability compares passing case identities and outcomes, not matching failure counts", () => {
		const run = { suites: { vitest: evaluateVitest(vitestReport, 0), node: evaluateNodeTap(nodeTap, 0), playwright: evaluatePlaywright(playwrightReport, 0) } };
		assert.equal(compareExecutions(run, structuredClone(run)).consistent, true);
		const failed = structuredClone(run); failed.suites.vitest.status = "failed";
		assert.equal(compareExecutions(failed, structuredClone(failed)).consistent, false);
		const changed = structuredClone(run); changed.suites.vitest.cases[0].status = "failed";
		assert.equal(compareExecutions(run, changed).consistent, false);
	});

	it("an intentionally failed stage returns promptly and kills only its own process group", async (t) => {
		const failure = await runManagedProcess(process.execPath, ["-e", "process.exit(7)"], { timeoutMs: 2_000 });
		assert.equal(failure.exitCode, 7);
		assert.equal(failure.timedOut, false);
		if (process.platform === "win32") return t.skip("POSIX process groups are not available on Windows");
		const source = `const {spawn}=require('node:child_process'); const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'}); console.log(child.pid); setInterval(()=>{},1000);`;
		const started = Date.now();
		const interrupted = await runManagedProcess(process.execPath, ["-e", source], { timeoutMs: 350, graceMs: 100 });
		assert.equal(interrupted.timedOut, true);
		assert.ok(Date.now() - started < 4_000, "timed out process tree is bounded");
		const pid = interrupted.pid;
		for (let i = 0; i < 30; i++) {
			try { process.kill(-pid, 0); await delay(50); }
			catch { return; }
		}
		const ps = spawnSync("ps", ["-o", "stat=", "-g", String(pid)], { encoding: "utf8" });
		assert.ok(!ps.stdout.split(/\s+/).some(state => state && !state.startsWith("Z")), `test process group ${pid} still contains a live process`);
	});
});
