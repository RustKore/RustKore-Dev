import test from "node:test";
import assert from "node:assert/strict";
import { architectureStateTagLabels, architectureThemeTagLabels } from "../integrations/discord/architecture-tags.js";
import { buildArchitectureTagPlan } from "../integrations/discord/architecture-tags-plan.js";

const guildId = "1578496950393639105", forumId = "1578604680479641600", botId = "1578496955555555555";
const availableTags = [...Object.values(architectureThemeTagLabels), ...Object.values(architectureStateTagLabels)].map((name, index) => ({ id: String(1578604700000000000n + BigInt(index + 1)), name, moderated: false }));
const rows = Array.from({ length: 53 }, (_, index) => {
	const id = `D${String(index + 1).padStart(2, "0")}`, threadId = String(1581000000000000000n + BigInt(index + 1));
	return { question: { id, canonicalId: id, state: index === 1 ? "closed" : "open", primaryTheme: index === 0 ? "ai_runtime" : "product_ux", secondaryTheme: null, discordTopicUrl: `https://discord.com/channels/${guildId}/${threadId}` }, topic: { id: threadId, guild_id: guildId, parent_id: forumId, type: 11, owner_id: botId, applied_tags: [], thread_metadata: { archived: index === 1, locked: false }, starter: { id: threadId, channel_id: threadId, author: { id: botId }, embeds: [{ footer: { icon_url: `https://rustkore.dev/correlation#rk1.snapshot.decision.${id}.1.source.snapshot` } }] } } };
});

test("plans 53 read-only tag updates, maps canonical states, and preserves manual tags", () => {
	const manualTag = "1581999999999999999";
	rows[0].topic.applied_tags = [manualTag, availableTags.find((tag) => tag.name === "Resolved").id];
	const plan = buildArchitectureTagPlan(rows.map((row) => row.question), availableTags, rows.map((row) => row.topic), { guildId, forumId, botId });
	assert.equal(plan.length, 53);
	assert.equal(plan[0].result, "planned");
	assert.deepEqual(plan[0].expectedTags, ["manual/unknown", "Pending", "AI & Runtime"]);
	assert.equal(plan[1].expectedTags.includes("Resolved"), true);
	assert.equal(plan[1].archived, true);
});

test("supports bounded Worker previews without weakening the full-inventory CLI default", () => {
	const batch = rows.slice(0, 10);
	const plan = buildArchitectureTagPlan(batch.map((row) => row.question), availableTags, batch.map((row) => row.topic), { guildId, forumId, botId, expectedQuestionCount: 10 });
	assert.equal(plan.length, 10);
	assert.equal(plan.every((item) => item.result === "planned"), true);
	assert.throws(() => buildArchitectureTagPlan(batch.map((row) => row.question), availableTags, batch.map((row) => row.topic), { guildId, forumId, botId }), /invalid_public_question_inventory/);
});

test("reports missing theme tags, unsupported states, and invalid authorship as conflicts", () => {
	const subset = rows.slice(0, 53).map((row) => ({ ...row.topic, starter: row.topic.starter }));
	const questions = rows.map((row) => ({ ...row.question }));
	questions[0].primaryTheme = "network_protocol";
	questions[1].state = "cancelled";
	subset[2].owner_id = "1581999999999999999";
	const missingTag = availableTags.filter((tag) => tag.name !== "Network & Protocol");
	const plan = buildArchitectureTagPlan(questions, missingTag, subset, { guildId, forumId, botId });
	assert.deepEqual(plan.slice(0, 3).map((item) => item.reason), ["required_tag_not_configured", "required_tag_not_configured", "topic_identity_or_authorship_mismatch"]);
});

test("preserves manual tags and blocks plans that exceed Discord's five-tag limit", () => {
	const question = { ...rows[0].question, secondaryTheme: "quality_testing" };
	const topic = { ...rows[0].topic, applied_tags: ["1581999999999999991", "1581999999999999992", "1581999999999999993"] };
	const plan = buildArchitectureTagPlan([question, ...rows.slice(1).map((row) => row.question)], availableTags, [topic, ...rows.slice(1).map((row) => row.topic)], { guildId, forumId, botId });
	assert.equal(plan[0].result, "conflict");
	assert.equal(plan[0].reason, "discord_tag_limit_exceeded");
});

test("rejects duplicate or incomplete public question inventories", () => {
	assert.throws(() => buildArchitectureTagPlan(rows.slice(0, 52).map((row) => row.question), availableTags, rows.map((row) => row.topic), { guildId, forumId, botId }), /invalid_public_question_inventory/);
	const duplicates = rows.map((row) => row.question); duplicates[1] = { ...duplicates[1], canonicalId: duplicates[0].canonicalId };
	assert.throws(() => buildArchitectureTagPlan(duplicates, availableTags, rows.map((row) => row.topic), { guildId, forumId, botId }), /invalid_public_question_inventory/);
});
