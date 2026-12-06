import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");

test("Discord OAuth public settings are versioned in Wrangler and the secret is not", () => {
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CLIENT_ID"\s*:\s*"1578814293993066649"/);
	assert.match(wranglerConfig, /"DISCORD_OAUTH_CALLBACK_URL"\s*:\s*"https:\/\/rustkore\.dev\/auth\/discord\/callback"/);
	assert.doesNotMatch(wranglerConfig, /"DISCORD_OAUTH_CLIENT_SECRET"\s*:/);
	assert.doesNotMatch(wranglerConfig, /"keep_vars"\s*:\s*true/);
	assert.doesNotMatch(wranglerConfig, /replace-before-deploy|replace-with-discord-oauth-client-id/i);
});
