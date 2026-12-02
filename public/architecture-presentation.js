const C3_GROUPS = [
	{ id: "application-lifecycle", name: "Application & Lifecycle", columns: 1, elementIds: ["cli-presentation", "application-api", "supervisor", "session-runtime"] },
	{ id: "communication-state", name: "Communication & State", columns: 1, elementIds: ["session-gateway", "transport-protocol", "protocol", "world-state"] },
	{ id: "decision-execution", name: "Decision & Execution", columns: 1, elementIds: ["policies-objectives", "scheduler", "arbitration-execution", "navigation"] },
	{ id: "supporting-resources", name: "Supporting Resources", columns: 1, elementIds: ["configuration", "shared-resources", "observability"] },
];

const TYPE_GROUPS = {
	C1: [
		{ id: "people", name: "People & operators", row: 0, column: 0, columns: 1, types: ["person"] },
		{ id: "software-system", name: "Software System", row: 0, column: 1, columns: 1, types: ["softwareSystem"] },
		{ id: "external-systems", name: "External Systems", row: 0, column: 2, columns: 1, types: ["externalSystem"] },
	],
	C2: [
		{ id: "people", name: "People & operators", row: 0, column: 0, columns: 1, types: ["person"] },
		{ id: "containers", name: "Containers", row: 0, column: 1, columns: 1, types: ["container"] },
		{ id: "external-systems", name: "External Systems", row: 0, column: 2, columns: 1, types: ["externalSystem"] },
		{ id: "data-stores", name: "Data stores", row: 1, column: 1, columns: 1, types: ["dataStore"] },
	],
};

function displayOrder(a, b) {
	return Number(a.displayOrder ?? 0) - Number(b.displayOrder ?? 0) || a.name.localeCompare(b.name, "en");
}

export function presentationGroupFor(level, item) {
	if (level === "C3") {
		const group = C3_GROUPS.find((entry) => entry.elementIds.includes(item.id));
		return group ?? { id: "other-components", name: "Other components", columns: 3, order: C3_GROUPS.length };
	}
	const groups = TYPE_GROUPS[level] ?? [];
	const group = groups.find((entry) => entry.types.includes(item.type));
	return group ?? { id: "other-elements", name: "Other elements", columns: 3, order: groups.length };
}

function groupByResponsibility(elements, level) {
	const groups = new Map();
	for (const item of elements) {
		const definition = presentationGroupFor(level, item);
		if (!groups.has(definition.id)) groups.set(definition.id, { ...definition, elements: [] });
		groups.get(definition.id).elements.push(item);
	}
	return [...groups.values()]
		.sort((a, b) => Number(a.order ?? groupOrder(level, a.id)) - Number(b.order ?? groupOrder(level, b.id)) || a.name.localeCompare(b.name, "en"))
		.map((group) => ({ ...group, elements: group.elements.sort(displayOrder) }));
}

export function groupArchitectureElements(elements, level) {
	if (level !== "C3") return groupByResponsibility(elements, level);
	const parents = new Map();
	for (const item of elements) {
		const id = item.parentId ?? "__root__";
		if (!parents.has(id)) parents.set(id, { id, name: item.parentName || "Unassigned container", displayOrder: Number(item.parentDisplayOrder ?? 0), elements: [] });
		parents.get(id).elements.push(item);
	}
	if (parents.size < 2) return groupByResponsibility(elements, level);
	return [...parents.values()]
		.sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"))
		.flatMap((parent) => groupByResponsibility(parent.elements, level).map((group) => ({
			...group,
			id: `${parent.id}:${group.id}`,
			parentId: parent.id,
			parentName: parent.name,
			parentDisplayOrder: parent.displayOrder,
		})));
}

function groupOrder(level, id) {
	const definitions = level === "C3" ? C3_GROUPS : TYPE_GROUPS[level] ?? [];
	const index = definitions.findIndex((group) => group.id === id);
	return index < 0 ? definitions.length : index;
}

export function orderArchitectureElements(elements, level) {
	return groupArchitectureElements(elements, level).flatMap((group) => group.elements);
}

function normalizedPresentationName(value) {
	return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

export function relationshipMeaningSummary(meaning, sourceNames = [], targetNames = []) {
	const text = String(meaning ?? "").trim();
	const sentenceEnd = text.indexOf(". ");
	if (sentenceEnd < 0) return text;
	const prefix = text.slice(0, sentenceEnd).trim();
	const pair = prefix.split(/\s*(?:→|↔)\s*/);
	if (pair.length !== 2) return text;
	const sources = new Set(sourceNames.filter(Boolean).map(normalizedPresentationName));
	const targets = new Set(targetNames.filter(Boolean).map(normalizedPresentationName));
	const forward = sources.has(normalizedPresentationName(pair[0])) && targets.has(normalizedPresentationName(pair[1]));
	const reverse = prefix.includes("↔") && sources.has(normalizedPresentationName(pair[1])) && targets.has(normalizedPresentationName(pair[0]));
	return forward || reverse ? text.slice(sentenceEnd + 2).trim() : text;
}

export function isElementVisibleAtLevel(item, level) {
	if (!item) return false;
	if (item.level === level) return true;
	return level === "C2" && (item.type === "person" || item.type === "externalSystem");
}

export function elementsAtLevel(elements, level) {
	return elements.filter((item) => isElementVisibleAtLevel(item, level));
}

export function isPresentationGrouped(level) {
	return level === "C1" || level === "C2" || level === "C3";
}
