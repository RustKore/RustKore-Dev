import { architectureThemeTagLabels, desiredArchitectureForumTags, resolveArchitectureTagIds } from "./architecture-tags.js";

export function buildArchitectureTagPlan(questions, availableTags, topics, { guildId, forumId, botId, expectedQuestionCount = 53 }) {
	if (!Array.isArray(questions) || !Array.isArray(availableTags) || !Array.isArray(topics)) throw new Error("invalid_manifest");
	const ids = questions.map((question) => question.canonicalId ?? question.id);
	if (!Number.isInteger(expectedQuestionCount) || questions.length !== expectedQuestionCount || ids.some((id) => typeof id !== "string" || !/^D\d{2}$/.test(id)) || new Set(ids).size !== expectedQuestionCount) throw new Error("invalid_public_question_inventory");
	const tagIds = resolveArchitectureTagIds(availableTags), tagNameById = new Map(availableTags.map((tag) => [tag.id, tag.name]));
	const topicById = new Map(topics.map((topic) => [topic.id, topic]));
	return questions.map((question, index) => {
		const dId = ids[index], conflict = (reason) => ({ dId, result: "conflict", reason });
		const topicError = topics.find((topic) => topic.questionId === dId && topic.readError);
		if (topicError) return { ...conflict(topicError.readError), threadId: topicError.threadId };
		let parsed;
		try { parsed = new URL(question.discordTopicUrl); } catch { return conflict("official_topic_url_missing_or_invalid"); }
		const path = parsed.pathname.match(/^\/channels\/(\d+)\/(\d+)$/);
		if (parsed.hostname !== "discord.com" || !path || path[1] !== guildId) return conflict("official_topic_url_mismatch");
		const threadId = path[2], topic = topicById.get(threadId);
		if (!topic || topic.parent_id !== forumId || topic.guild_id !== guildId || topic.type !== 11 || topic.owner_id !== botId) return conflict("topic_identity_or_authorship_mismatch");
		const starter = topic.starter;
		if (!starter || starter.id !== threadId || starter.channel_id !== threadId || starter.author?.id !== botId) return conflict("starter_message_identity_or_authorship_mismatch");
		const footerText = (starter.embeds ?? []).map((embed) => `${embed.footer?.text ?? ""} ${embed.footer?.icon_url ?? ""}`).join(" ");
		if (!footerText.includes(`.decision.${question.id}.`) && !footerText.includes(`rk-decision:${question.id}`)) return conflict("starter_correlation_mismatch");
		let expected;
		try { expected = desiredArchitectureForumTags({ questionState: question.state, primaryTheme: question.primaryTheme, secondaryTheme: question.secondaryTheme }, topic.applied_tags ?? [], tagIds.statusTags, tagIds.themeTags); }
		catch (error) {
			if (error instanceof Error && error.message === "discord_tag_limit_exceeded") return conflict("discord_tag_limit_exceeded");
			const missing = [question.primaryTheme, question.secondaryTheme].filter(Boolean).filter((theme) => !tagIds.themeTags[theme]).map((theme) => architectureThemeTagLabels[theme] ?? theme);
			const state = question.state === "open" ? "Pending" : question.state === "closed" ? "Resolved" : `state:${question.state ?? "missing"}`;
			if ((question.state === "open" && !tagIds.statusTags.pending) || (question.state === "closed" && !tagIds.statusTags.resolved) || !["open", "closed"].includes(question.state)) missing.push(state);
			return { dId, result: "conflict", reason: "required_tag_not_configured", missingTags: missing };
		}
		const current = [...new Set(topic.applied_tags ?? [])];
		const same = expected.length === current.length && expected.every((tagId) => current.includes(tagId));
		const managedTagIds = new Set([...Object.values(tagIds.statusTags), ...Object.values(tagIds.themeTags)]);
		return { dId, result: same ? "already_current" : "planned", threadId, archived: topic.thread_metadata?.archived === true,
			currentTags: current.map((tagId) => tagNameById.get(tagId) ?? "manual/unknown"),
		expectedTags: expected.map((tagId) => tagNameById.get(tagId) ?? "manual/unknown"),
		preservedManualTagCount: expected.filter((tagId) => !managedTagIds.has(tagId)).length };
	});
}
