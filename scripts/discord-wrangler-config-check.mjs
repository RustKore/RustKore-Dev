import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const discordChannels = JSON.parse(readFileSync(new URL("../integrations/discord/channels.json", import.meta.url), "utf8"));

function configuredString(name) {
	const match = wranglerConfig.match(new RegExp(`"${name}"\\s*:\\s*("(?:\\\\.|[^"\\\\])*")`));
	assert.ok(match, `${name} must be explicitly configured in wrangler.jsonc`);
	return JSON.parse(match[1]);
}

test("Discord OAuth public settings are versioned in Wrangler and the secret is not", () => {
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CLIENT_ID"\s*:\s*"1578814293993066649"/);
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CALLBACK_URL"\s*:\s*"https:\/\/rustkore\.dev\/auth\/discord\/callback"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_OAUTH_CLIENT_SECRET"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"keep_vars"\s*:\s*true/);
	assert.doesNotMatch(wranglerConfig, /replace-before-deploy|replace-with-discord-oauth-client-id/i);
	assert.doesNotMatch(wranglerConfig, /"(?:DISCORD_BOT_TOKEN|GITHUB_API_TOKEN|GITHUB_OAUTH_CLIENT_SECRET|DISCORD_OAUTH_CLIENT_SECRET)"\s*:/);
});

test("Discord task event delivery is disabled by default and bot credentials are not in Wrangler", () => {
	assert.match(wranglerConfig, /"DISCORD_EVENT_DELIVERY_ENABLED"\s*:\s*"false"/);
	assert.match(wranglerConfig, /"PRIVACY_TREATMENT_ENABLED"\s*:\s*"false"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_EVENT_DELIVERY_ENABLED"\s*:\s*"true"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_BOT_TOKEN"\s*:/);
	assert.equal(configuredString("DISCORD_APPLICATION_ID"), "1578814293993066649");
	assert.equal(configuredString("DISCORD_TASKS_FORUM_CHANNEL_ID"), "1578604882296840242");
	assert.equal(configuredString("DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID"), "1578604747609481287");
	assert.equal(configuredString("DISCORD_ISSUES_FORUM_CHANNEL_ID"), "1578605271092170822");
	assert.equal(configuredString("DISCORD_RELEASES_CHANNEL_ID"), "1578604606991372357");
	assert.deepEqual(JSON.parse(configuredString("DISCORD_TASKS_TAG_IDS")), {
		available: "1578608279687274618",
		blocked: "1578608306530943076",
		reserved: "1578608293767544842",
		in_review: "1578608319042691182",
		approved: "1578608333391265792",
		integrated: "1578608333391265792",
	});
	assert.equal(discordChannels.channels.tasks, undefined);
	assert.equal(discordChannels.channels.general.type, 0); // M1 retains its existing text destination.
	assert.deepEqual(discordChannels.channels.roles, { idEnv: "DISCORD_ROLES_CHANNEL_ID", type: 0 }); // No channel ID is invented before the reviewed channel exists.
});
