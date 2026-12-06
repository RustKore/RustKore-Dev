import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const cli = resolve(repoRoot, "scripts/privacy-local.mjs");
function run(args) {
	return spawnSync(process.execPath, [cli, ...args], { cwd: repoRoot, encoding: "utf8", timeout: 10_000 });
}

test("privacy local CLI rejects remote flags before querying D1", () => {
	const result = run(["--mode", "inventory", "--remote", "--collaborator", "synthetic-only"]);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /Remote flags and arbitrary SQL are not accepted/);
});

test("privacy local CLI refuses report paths inside the repository", () => {
	const result = run(["--mode", "inventory", "--collaborator", "synthetic-only", "--out", resolve(repoRoot, "privacy-test-output.json")]);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /Output must resolve outside the repository/);
});
