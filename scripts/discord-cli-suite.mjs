import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { loadChannelConfig, loadContent, markerFor, validateContent } from "../integrations/discord/publish.ts";

const root = resolve(new URL("..", import.meta.url).pathname);
const publishPath = join(root, "integrations/discord/publish.ts");
const preloadPath = join(root, "test/fixtures/discord-cli-fetch.mjs");
const botId = "1578496950393639105";
process.env.DISCORD_ROLES_CHANNEL_ID ??= "1571111111111111111";

test("community roles use the approved in-embed role mentions without redundant headings", async () => {
	const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
	const communityRoles = publications.find((publication) => publication.key === "community_roles");
	assert.ok(communityRoles);
	const expectedRoleIds = ["1578558167413952512", "1578565739718385724", "1578563782462931105"];
	const copy = `${communityRoles.description ?? ""}\n${communityRoles.content ?? ""}\n${(communityRoles.fields ?? []).map((field) => `${field.name}\n${field.value}`).join("\n")}`;
	assert.deepEqual([...copy.matchAll(/<@&(\d+)>/g)].map((match) => match[1]), expectedRoleIds);
	assert.deepEqual(validateContent(publications, config), []);
});

async function withRegistry(callback) {
	const directory = await mkdtemp(join(tmpdir(), "rustkore-discord-cli-test-"));
	try { await callback(join(directory, "publications.json")); }
	finally { await rm(directory, { recursive: true, force: true }); }
}

function runCli(registryPath, args, extras = {}) {
	return spawnSync(process.execPath, ["--import", preloadPath, publishPath, ...args], {
		cwd: root,
		encoding: "utf8",
		env: { ...process.env, DISCORD_BOT_TOKEN: "cli-test-token", DISCORD_APPLICATION_ID: botId, DISCORD_ROLES_CHANNEL_ID: "1571111111111111111", RUSTKORE_DISCORD_REGISTRY: registryPath, ...extras },
	});
}

test("actual CLI exit codes distinguish unpublished from blocked and verify only complete publication sets", async () => {
	await withRegistry(async (registryPath) => {
		const check = runCli(registryPath, ["check"]);
		assert.equal(check.status, 0, check.stderr);
		assert.match(check.stdout, /UNPUBLISHED/);
		const plan = runCli(registryPath, ["plan"]);
		assert.equal(plan.status, 0, plan.stderr);
		assert.match(plan.stdout, /CREATE/);
		const verifyEmpty = runCli(registryPath, ["verify"]);
		assert.equal(verifyEmpty.status, 1);
		assert.match(verifyEmpty.stderr, /Verification failed/);

		const [publications, config] = await Promise.all([loadContent(), loadChannelConfig()]);
		const entries = Object.fromEntries(publications.map((publication, index) => {
			const messageId = String(2_000_000_000_000_000_000n + BigInt(index));
			return [publication.key, { key: publication.key, guildId: config.guildId, channelId: config.channels[publication.channel].id, messageId, botId, contentHash: "0".repeat(64), marker: markerFor(publication.key), status: "published" }];
		}));
		await writeFile(registryPath, `${JSON.stringify({ version: 1, entries })}\n`, { mode: 0o600 });
		const verified = runCli(registryPath, ["verify"]);
		assert.equal(verified.status, 0, verified.stderr);
		assert.equal((verified.stdout.match(/UNCHANGED/g) ?? []).length, 6);
	});
});

test("actual CLI exits nonzero for blocked plan rows and rejects command-incompatible flags", async () => {
	await withRegistry(async (registryPath) => {
		const blockedPlan = runCli(registryPath, ["plan"], { DISCORD_CLI_AMBIGUOUS: "1" });
		assert.equal(blockedPlan.status, 1);
		assert.match(blockedPlan.stdout, /BLOCKED/);
		const badCheckFlag = runCli(registryPath, ["check", "--confirm"]);
		assert.equal(badCheckFlag.status, 1);
		assert.match(badCheckFlag.stderr, /does not accept options/);
		const badPreviewFlag = runCli(registryPath, ["preview", "--key", "rules"]);
		assert.equal(badPreviewFlag.status, 1);
		const badApplyValue = runCli(registryPath, ["apply", "--key", "--confirm"]);
		assert.equal(badApplyValue.status, 1);
	});
});
