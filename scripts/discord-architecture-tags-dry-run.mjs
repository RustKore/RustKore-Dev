import { pathToFileURL } from "node:url";
import { buildArchitectureTagPlan } from "../integrations/discord/architecture-tags-plan.js";

const guildId = "1578496950393639105";
const apiRoot = "https://discord.com/api/v10";

export async function runArchitectureTagsDryRun({ token, forumId, sourceUrl = "https://rustkore.dev", fetcher = fetch }) {
	if (!token || !/^\d{17,20}$/.test(forumId ?? "")) throw new Error("DISCORD_BOT_TOKEN and DISCORD_DECISIONS_FORUM_CHANNEL_ID are required");
	const discordGet = async (path) => {
		for (let attempt = 0; attempt < 4; attempt++) {
			const response = await fetcher(`${apiRoot}${path}`, { method: "GET", headers: { authorization: `Bot ${token}`, accept: "application/json" } });
			if (response.status === 429 && attempt < 3) {
				const seconds = Number(response.headers.get("retry-after"));
				await new Promise((resolve) => setTimeout(resolve, Number.isFinite(seconds) ? Math.min(60, Math.max(1, seconds)) * 1000 : 1500));
				continue;
			}
			if (!response.ok) throw new Error(`GET ${path} returned HTTP ${response.status}`);
			return response.json();
		}
		throw new Error("Discord rate limit retries exhausted");
	};
	const sourceResponse = await fetcher(new URL("/api/architecture/questions", sourceUrl), { method: "GET", headers: { accept: "application/json" } });
	if (!sourceResponse.ok) throw new Error(`GET /api/architecture/questions returned HTTP ${sourceResponse.status}`);
	const source = await sourceResponse.json();
	if (!Array.isArray(source.questions) || source.questions.length !== 53) throw new Error("Public architecture inventory is not exactly 53 questions");
	const bot = await discordGet("/users/@me");
	if (bot?.bot !== true || !/^\d{17,20}$/.test(bot.id ?? "")) throw new Error("Discord application identity did not validate as a bot");
	const forum = await discordGet(`/channels/${forumId}`);
	if (forum.id !== forumId || forum.guild_id !== guildId || forum.type !== 15 || !Array.isArray(forum.available_tags)) throw new Error("Configured destination is not the RustKore decisions forum");
	const topics = [];
	const uniqueThreadIds = new Set();
	for (const question of source.questions) {
		let threadId;
		try {
			const url = new URL(question.discordTopicUrl);
			const match = url.pathname.match(/^\/channels\/(\d+)\/(\d+)$/);
			if (url.hostname !== "discord.com" || !match || match[1] !== guildId) throw new Error();
			threadId = match[2];
		} catch { topics.push({ questionId: question.canonicalId ?? question.id, readError: "official_topic_url_missing_or_invalid" }); continue; }
		if (uniqueThreadIds.has(threadId)) { topics.push({ questionId: question.canonicalId ?? question.id, threadId, readError: "duplicate_topic_association" }); continue; }
		uniqueThreadIds.add(threadId);
		try {
			const thread = await discordGet(`/channels/${threadId}`);
			const starter = await discordGet(`/channels/${threadId}/messages/${threadId}`);
			topics.push({ ...thread, questionId: question.canonicalId ?? question.id, starter });
		} catch (error) {
			topics.push({ questionId: question.canonicalId ?? question.id, threadId, readError: error instanceof Error ? error.message : "Discord read failed" });
		}
	}
	if (topics.length !== source.questions.length) throw new Error("Discord topic inspection did not return a complete per-question result");
	const plan = buildArchitectureTagPlan(source.questions, forum.available_tags, topics, { guildId, forumId, botId: bot.id });
	const counts = Object.fromEntries(["planned", "already_current", "conflict"].map((result) => [result, plan.filter((item) => item.result === result).length]));
	return { mode: "read-only dry-run", source: new URL("/api/architecture/questions", sourceUrl).origin, guildId, forumId, inventory: plan.length, counts, plan };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		const result = await runArchitectureTagsDryRun({ token: process.env.DISCORD_BOT_TOKEN, forumId: process.env.DISCORD_DECISIONS_FORUM_CHANNEL_ID, sourceUrl: process.env.RUSTKORE_API_BASE ?? "https://rustkore.dev" });
		console.log(JSON.stringify(result, null, 2));
		if (result.counts.conflict) process.exitCode = 2;
	} catch (error) {
		console.error(error instanceof Error ? error.message : "Architecture tag dry-run failed");
		process.exitCode = 1;
	}
}
