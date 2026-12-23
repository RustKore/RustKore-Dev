export const architectureThemeTagLabels = Object.freeze({
	ai_runtime: "AI & Runtime",
	navigation: "Navigation",
	configuration: "Configuration",
	network_protocol: "Network & Protocol",
	gameplay: "Gameplay",
	data_resources: "Data & Resources",
	security_safety: "Security & Safety",
	quality_testing: "Quality & Testing",
	platform_distribution: "Platform & Distribution",
	product_ux: "Product & UX",
});

// The current RustKore question-state model only defines open and closed. More
// specific labels require an explicit canonical domain state before mapping.
export const architectureStateTagLabels = Object.freeze({
	pending: "Pending",
	investigating: "Investigating",
	blocking: "Blocking",
	resolved: "Resolved",
	cancelled: "Cancelled",
});

export function resolveArchitectureTagIds(availableTags) {
	if (!Array.isArray(availableTags)) throw new Error("invalid_forum_tags");
	const resolve = (labels) => Object.fromEntries(Object.entries(labels).flatMap(([key, label]) => {
		const matches = availableTags.filter((tag) => tag?.name === label);
		return matches.length === 1 && typeof matches[0].id === "string" && /^\d{17,20}$/.test(matches[0].id) && matches[0].moderated !== true
			? [[key, matches[0].id]]
			: [];
	}));
	return { statusTags: resolve(architectureStateTagLabels), themeTags: resolve(architectureThemeTagLabels) };
}

export function desiredArchitectureForumTags(snapshot, current, statusTags, themeTags) {
	const state = snapshot.questionState === "open" ? "pending" : snapshot.questionState === "closed" ? "resolved" : null;
	const stateId = state ? statusTags[state] : undefined;
	const themeIds = [snapshot.primaryTheme, ...(snapshot.secondaryTheme ? [snapshot.secondaryTheme] : [])].map((theme) => themeTags[theme]);
	if (!stateId || themeIds.some((id) => !id)) throw new Error("architecture_tag_not_configured");
	const managed = new Set([...Object.values(statusTags), ...Object.values(themeTags)]);
	const desired = [...new Set([...current.filter((id) => !managed.has(id)), stateId, ...themeIds])];
	if (desired.length > 5) throw new Error("discord_tag_limit_exceeded");
	return desired;
}
