import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readTokenFromRestrictedFile } from "./verify-github-organization.mjs";

const tempDirs = [];

async function makeTempDir() {
	const dir = await mkdtemp(join(tmpdir(), "rustkore-auth-file-"));
	tempDirs.push(dir);
	return dir;
}

test("restricted local token file handling", async (t) => {
	t.after(async () => {
		await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
	});

	await t.test("reads the token from the same opened file whose permissions were checked", async () => {
		const dir = await makeTempDir();
		const path = join(dir, ".dev.vars");
		await writeFile(path, "GITHUB_API_TOKEN=synthetic-test-token\n", { mode: 0o600 });
		await chmod(path, 0o600);
		assert.equal(await readTokenFromRestrictedFile(path), "synthetic-test-token");
	});

	await t.test("rejects a symlink without reading its target", async () => {
		const dir = await makeTempDir();
		const target = join(dir, "private-data");
		const link = join(dir, ".dev.vars");
		await writeFile(target, "GITHUB_API_TOKEN=must-not-be-read\n", { mode: 0o600 });
		await symlink(target, link);
		await assert.rejects(readTokenFromRestrictedFile(link), /non-symlink file/);
	});

	await t.test("rejects files accessible to group or other users", async () => {
		const dir = await makeTempDir();
		const path = join(dir, ".dev.vars");
		await writeFile(path, "GITHUB_API_TOKEN=synthetic-test-token\n", { mode: 0o644 });
		await chmod(path, 0o644);
		await assert.rejects(readTokenFromRestrictedFile(path), /permissions are too broad/);
	});
});
