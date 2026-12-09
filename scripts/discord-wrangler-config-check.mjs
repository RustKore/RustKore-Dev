import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const discordChannels = JSON.parse(readFileSync(new URL("../integrations/discord/channels.json", import.meta.url), "utf8"));

test("Discord OAuth public settings are versioned in Wrangler and the secret is not", () => {
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CLIENT_ID"\s*:\s*"1578814293993066649"/);
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CALLBACK_URL"\s*:\s*"https:\/\/rustkore\.dev\/auth\/discord\/callback"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_OAUTH_CLIENT_SECRET"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"keep_vars"\s*:\s*true/);
	assert.doesNotMatch(wranglerConfig, /replace-before-deploy|replace-with-discord-oauth-client-id/i);
});

test("Discord event delivery is enabled for this activation without exposing bot credentials", () => {
	assert.match(wranglerConfig, /"DISCORD_EVENT_DELIVERY_ENABLED"\\s*:\\s*"true"/);
	assert.match(wranglerConfig, /"PRIVACY_TREATMENT_ENABLED"\s*:\s*"false"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_EVENT_DELIVERY_ENABLED"\\s*:\\s*"false"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_BOT_TOKEN"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_TASKS_FORUM_CHANNEL_ID"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_ISSUES_FORUM_CHANNEL_ID"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_RELEASES_CHANNEL_ID"\s*:/);
	assert.equal(discordChannels.channels.tasks, undefined);
	assert.equal(discordChannels.channels.general.type, 0); // M1 retains its existing text destination.
	assert.deepEqual(discordChannels.channels.roles, { idEnv: "DISCORD_ROLES_CHANNEL_ID", type: 0 }); // No channel ID is invented before the reviewed channel exists.
});
