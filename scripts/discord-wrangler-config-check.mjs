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

test("informational delivery is enabled without initial backfill, conversation, AI, Gateway, or deliberation", () => {
	for (const flag of ["BOT_ENABLED", "BOT_AI_ENABLED", "BOT_GATEWAY_ENABLED", "ARCHITECTURE_DELIBERATION_ENABLED"]) {
		assert.equal(configuredString(flag), "false", `${flag} must remain disabled in versioned configuration`);
	}
	assert.equal(configuredString("DISCORD_EVENT_DELIVERY_ENABLED"), "true", "approved informational publishers remain enabled");
	assert.equal(configuredString("DISCORD_INITIAL_BACKFILL_ENABLED"), "false", "general backfill stays disabled unless explicitly activated after reconciliation");
	assert.doesNotMatch(wranglerConfig, /"M4_COMMENT_SYNC_ENABLED"\s*:/, "retired comment synchronization must not have an activation switch");
	assert.doesNotMatch(wranglerConfig, /"DISCORD_SYNC_HMAC_SECRET"\s*:/, "retired comment synchronization must not require its secret");
	assert.match(wranglerConfig, /"PRIVACY_TREATMENT_ENABLED"\s*:\s*"false"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_BOT_TOKEN"\s*:/);
	assert.equal(configuredString("DISCORD_APPLICATION_ID"), "1578814293993066649");
	assert.equal(configuredString("DISCORD_TASKS_FORUM_CHANNEL_ID"), "1578604882296840242");
	assert.equal(configuredString("DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID"), "1578604747609481287");
	assert.equal(configuredString("DISCORD_DECISIONS_FORUM_CHANNEL_ID"), "1578604680479641600");
	assert.equal(configuredString("DISCORD_ISSUES_FORUM_CHANNEL_ID"), "1578605271092170822");
	assert.equal(configuredString("DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID"), "1583275018392043650");
	assert.equal(configuredString("DISCORD_RELEASES_CHANNEL_ID"), discordChannels.channels.announcements.id);
	assert.deepEqual(JSON.parse(configuredString("DISCORD_TASKS_TAGS")), {
		available: "Available",
		blocked: "Blocked",
		reserved: "In Progress",
		in_review: "Review",
		approved: "Approved",
		integrated: "Integrated",
	});
	assert.deepEqual(JSON.parse(configuredString("DISCORD_ISSUES_TAGS")), { open:"Open", resolved:"Resolved", closed:"Closed" });
	assert.deepEqual(JSON.parse(configuredString("DISCORD_PULL_REQUESTS_TAGS")), { draft:"Draft", open:"Open", changes_requested:"Changes Requested", approved:"Approved", merged:"Merged", closed:"Closed" });
	assert.deepEqual(discordChannels.channels["pull-requests"], { id: "1583275018392043650", idEnv: "DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID", type: 15 });
	assert.equal(discordChannels.channels.tasks, undefined);
	assert.equal(discordChannels.channels.general.type, 0); // M1 retains its existing text destination.
	assert.deepEqual(discordChannels.channels.roles, { id: "1580267878089887946", idEnv: "DISCORD_ROLES_CHANNEL_ID", type: 0 }); // Verified existing #roles channel.
});
