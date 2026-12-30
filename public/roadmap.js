import { publicSearchValues, translatePublicContent } from "/content-i18n.js";
import { createFeatureCatalogLoader } from "/feature-search-catalog.js";
import { ALPHA_FLOW_NODES, ALPHA_FLOW_PATHS, ROADMAP_STATES, alphaReadiness, buildDonutSegments, buildIsometricMilestones, deriveStateCounts, validateAcceptanceEdit, verifiedPercentage } from "/roadmap-visual.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const $ = (selector) => document.querySelector(selector);
const ui = window.RustKoreUI, i18n = window.RustKoreI18n, t = (key, values) => i18n.t(key, values);
const publicText = (kind, item, field) => translatePublicContent(kind, item.id, field, item[field], i18n.locale);
const stateName = (state) => state === "complete" || state === "current" ? t(state === "complete" ? "roadmap.complete" : "roadmap.inProgress") : i18n.status(state);
const stateOrder = ["planned", "developing", "testing", "verified"];
const compactRoadmap = window.matchMedia("(max-width: 760px)"), userCategoryOpen = new Map();
const categoryCollapsed = (id) => userCategoryOpen.has(id) ? !userCategoryOpen.get(id) : compactRoadmap.matches;
compactRoadmap.addEventListener("change", () => { if (roadmap) renderTable(); });
let roadmap = null, categories = [], featureCursor = null, expandedCell = null, expandedFeatures = [], canMaintain = false, canRelease = false, csrf = "", historyCursor = null, activeAcceptanceCriterion = null, acceptanceBaseline = null, searchCursor = null, searchTimer = null, searchGeneration = 0, roadmapReady = false, pendingSearch = false, roadmapControlsBound = false;
const query = new URLSearchParams(location.search), localHost = ["localhost", "127.0.0.1", "::1"].includes(location.hostname);
let scenario = localHost && query.get("scenario") === "demo" ? "demo" : "actual";
const featureCatalog = createFeatureCatalogLoader(async (requestedScenario) => {
	const features = []; let cursor = null;
	do {
		const params = new URLSearchParams({ limit: "100" });
		if (requestedScenario === "demo") params.set("scenario", "demo");
		if (cursor) params.set("cursor", cursor);
		const page = await request(`/api/roadmap/features?${params}`, { cache: "no-store" });
		features.push(...page.features); cursor = page.nextCursor;
	} while (cursor);
	return features;
});

const ICONS = {
	network: '<circle cx="12" cy="5" r="3"/><circle cx="6" cy="19" r="3"/><circle cx="18" cy="19" r="3"/><path d="m10.7 7.5-3.3 8.6m5.9-8.6 3.3 8.6M9 19h6"/>',
	"user-round": '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
	route: '<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h1.5a3.5 3.5 0 0 0 0-7h-1a3.5 3.5 0 0 1 0-7H15"/>',
	swords: '<path d="m14.5 17.5 3 3L22 16l-3-3M2 22l8.5-8.5M16 8l6-6M2 2l6 6m8 8L8 8"/><path d="m15 5 4 4"/>',
	zap: '<path d="M13 2 3 14h8l-1 8 11-12h-8z"/>',
	workflow: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/><path d="M6 9v3a3 3 0 0 0 3 3h6m0-12h-3a3 3 0 0 0-3 3v3"/><path d="M15 6h6m-3-3v6"/>',
	backpack: '<path d="M6 7V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v2M5 7h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><path d="M8 7v4m8-4v4M3 14h18M9 14v3h6v-3"/>',
	gem: '<path d="M6 3h12l4 6-10 13L2 9z"/><path d="M2 9h20M9 3l-2 6 5 13 5-13-2-6"/>',
	"messages-square": '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
	warehouse: '<path d="m3 9 9-6 9 6v12H3z"/><path d="M3 9h18M8 21v-8h8v8m-7-5h6"/>',
	coins: '<circle cx="8" cy="8" r="6"/><path d="M6.5 6.5h3m-3 3h3M14 4.5a6 6 0 0 1 0 11M8 14a6 6 0 0 0 6 6h4a4 4 0 0 0 0-8h-4"/>',
	users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m3-11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm15 11v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
	"paw-print": '<circle cx="7.5" cy="8.5" r="2.5"/><circle cx="16.5" cy="8.5" r="2.5"/><circle cx="5" cy="14" r="2"/><circle cx="19" cy="14" r="2"/><path d="M12 13c-3 0-6 4.2-4.2 6.3 1.1 1.3 2.7-.1 4.2-.1s3.1 1.4 4.2.1C18 17.2 15 13 12 13Z"/>',
	hammer: '<path d="m15 12-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9m-2-2 4-4 7 7-4 4m-1-12 5 5"/>',
	settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9L16 21h-2.8l-.4-1.9a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9L13.2 8H16l.4 1.9a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.3 1.4Z"/>',
	code: '<path d="m8 17-5-5 5-5m8 0 5 5-5 5m-2-12-4 14"/>',
	monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
	activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
	package: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v9l9 5 9-5V8m-9 5v9m-4-17 9 5"/>',
	"heart-pulse": '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/><path d="M3 12h4l2-3 3 6 2-3h7"/>',
};

const CATEGORY_ICONS = {
	networking: "network", world: "user-round", navigation: "route", combat: "swords", skills: "zap", ai: "workflow",
	inventory: "backpack", loot: "gem", npcs: "messages-square", storage: "warehouse", commerce: "coins", social: "users",
	companions: "paw-print", crafting: "hammer", configuration: "settings", scripting: "code", ui: "monitor", reliability: "activity",
};

function node(tag, cls, text) { return ui.el(tag, cls ? { class: cls } : {}, text); }
function svgElement(tag, attrs = {}) { return ui.svg(tag, attrs); }
function iconSvg(name, className = "", size = 24) {
	const svg = svgElement("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true", focusable: "false" });
	if (className) svg.setAttribute("class", className);
	svg.setAttribute("stroke-width", "1.5"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
	svg.innerHTML = ICONS[name] ?? ICONS.activity;
	return svg;
}
function notice(message) { ui.notice(message, $("#roadmap-notice")); }
window.addEventListener("rustkore:accountcontextchange", event => {
	const context = event.detail || {}, session = context.status === "ready" && context.session?.authenticated ? context.session : null;
	csrf = session?.csrfToken || "";
	canMaintain = Boolean(session?.capabilities?.some(capability => capability === "maintain" || capability === "admin"));
	canRelease = Boolean(session?.capabilities?.some(capability => capability === "release" || capability === "admin"));
	const adminPanel = $("#roadmap-admin");
	if (adminPanel) adminPanel.hidden = !canMaintain;
	if (roadmap) {
		renderAcceptance();
		if (expandedCell) renderTable();
	}
});
async function request(url, options = {}) {
	return ui.request(url, { credentials: "same-origin", ...options }, { csrfToken: csrf, csrfHeader: "x-csrf-token" });
}
const fmt = (value) => i18n.number(value);

function renderHero() {
	$("#capability-count").textContent = fmt(roadmap.summary.total);
	$("#category-count").textContent = fmt(roadmap.categories.length);
	$("#milestone-count").textContent = fmt(roadmap.milestones.length);
	const svg = svgElement("svg", { viewBox: "0 0 420 280", role: "img", "aria-labelledby": "milestone-art-title milestone-art-description" });
	const title = svgElement("title", { id: "milestone-art-title" }); title.textContent = t("roadmap.milestoneArtTitle");
	const desc = svgElement("desc", { id: "milestone-art-description" }); desc.textContent = t("roadmap.milestoneArtDescription");
	svg.append(title, desc);
	const platforms = buildIsometricMilestones();
	const points = (list) => list.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
	for (const platform of platforms) {
		const xFace = svgElement("polygon", { points: points(platform.xFace), class: "milestone-platform-side-x" });
		const yFace = svgElement("polygon", { points: points(platform.yFace), class: "milestone-platform-side-y" });
		const top = svgElement("polygon", { points: points(platform.top), class: "milestone-platform-top" });
		svg.append(xFace, yFace, top);
	}
	const route = svgElement("polyline", { points: points(platforms.map((platform) => platform.route)), class: "milestone-route" }); svg.append(route);
	const start = svgElement("circle", { cx: platforms[0].route.x, cy: platforms[0].route.y, r: 4, class: "milestone-start" }); svg.append(start);
	const alpha = svgElement("circle", { cx: platforms[2].route.x, cy: platforms[2].route.y, r: 6, class: "milestone-alpha" }); svg.append(alpha);
	const last = platforms.at(-1).flag;
	svg.append(svgElement("line", { x1: platforms.at(-1).route.x, y1: platforms.at(-1).route.y, x2: last.poleTop.x, y2: last.poleTop.y, class: "milestone-flag-post" }));
	svg.append(svgElement("polygon", { points: points([last.poleTop, last.outerTop, last.outerBottom]), class: "milestone-flag" }));
	$("#roadmap-hero-art").replaceChildren(svg);
}

function milestoneState(milestone) {
	if (milestone.complete === true) return "complete";
	return milestone.status === "developing" ? "current" : "planned";
}

function renderMilestones() {
	const list = $("#milestone-list"); list.replaceChildren();
	roadmap.milestones.forEach((milestone, index) => {
		const item = node("li", "milestone-item"), selected = index === (window.selectedMilestoneIndex || 0), state = milestoneState(milestone);
		item.dataset.state = state; if (selected) item.setAttribute("aria-current", "step");
		const button = node("button", "milestone-select"); button.type = "button"; button.setAttribute("aria-pressed", String(selected));
		button.setAttribute("aria-label", t("roadmap.milestoneAria", { name: publicText("milestone", milestone, "name"), version: milestone.targetVersion || "", status: stateName(state), verified: fmt(milestone.readiness.verified), total: fmt(milestone.readiness.total) }));
		const marker = node("span", "milestone-marker"); marker.setAttribute("aria-hidden", "true");
		if (state === "complete") { const check = svgElement("svg", { viewBox: "0 0 16 16" }); check.append(svgElement("path", { d: "m3 8.5 3.2 3.2L13 4.8" })); marker.append(check); }
		const details = node("span", "milestone-details");
		details.append(node("span", "milestone-name", publicText("milestone", milestone, "name")), node("span", "milestone-version", milestone.targetVersion || "—"), node("span", "milestone-readiness", t("roadmap.requiredCount", { verified: fmt(milestone.readiness.verified), total: fmt(milestone.readiness.total) })), node("span", "milestone-state", stateName(state) + (milestone.blockedFeatureCount ? " · " + t("release.roadmapBlockedCount", { count: fmt(milestone.blockedFeatureCount) }) : "")));
		const legend = node("span", "milestone-legend", milestone.id === "alpha" ? t("roadmap.firstUsableRelease") : milestone.id === "stable" ? t("roadmap.stableRelease") : "");
		details.append(legend); button.append(marker, details);
		button.addEventListener("click", async () => {
			if (index !== (window.selectedMilestoneIndex || 0) && activeAcceptanceCriterion && acceptanceEditorChanged() && !(await ui.confirmDialog({ title: t("roadmap.discardChanges"), danger: true, confirmLabel: t("roadmap.discardAction") }))) return;
			if (index !== (window.selectedMilestoneIndex || 0)) closeAcceptanceEditor();
			window.selectedMilestoneIndex = index;
			renderMilestones(); renderAcceptance(); renderTable();
			const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
			const coverage = $("#coverage"), header = document.querySelector(`.coverage-table thead th[data-milestone-column="${CSS.escape(milestone.id)}"]`);
			coverage.scrollIntoView({ behavior, block: "start" });
			if (header) {
				header.tabIndex = -1;
				header.focus({ preventScroll: true });
				const scroller = $(".table-scroll"), target = header.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
				const desiredLeft = scroller.scrollLeft + target.left - bounds.left - (scroller.clientWidth - target.width) / 2;
				scroller.scrollTo({ left: Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, desiredLeft)), behavior });
			}
		});
		item.append(button); list.append(item);
	});
}

function renderDonut() {
	const counts = deriveStateCounts(roadmap), percent = verifiedPercentage(counts), container = $("#implementation-donut"), legend = $("#implementation-legend");
	const svg = svgElement("svg", { viewBox: "0 0 200 200", role: "img", "aria-label": counts.total ? t("roadmap.donutAria", { verified: fmt(counts.verified), testing: fmt(counts.testing), developing: fmt(counts.developing), planned: fmt(counts.planned), total: fmt(counts.total) }) : t("roadmap.donutEmpty") });
	const title = svgElement("title"); title.textContent = counts.total ? t("roadmap.donutVerified", { percent: i18n.number(percent) }) : t("roadmap.donutEmpty"); svg.append(title);
	if (counts.total) {
		svg.append(svgElement("circle", { cx: 100, cy: 100, r: 78, class: "donut-track" }));
		for (const segment of buildDonutSegments(counts)) svg.append(svgElement("circle", { cx: 100, cy: 100, r: 78, class: "donut-segment", "data-state": segment.state, "stroke-dasharray": `${segment.length} ${segment.remainder}`, "stroke-dashoffset": segment.offset }));
		const pct = svgElement("text", { x: 100, y: 98, class: "donut-percentage" }); pct.textContent = `${percent}%`;
		const caption = svgElement("text", { x: 100, y: 119, class: "donut-caption" }); caption.textContent = i18n.status("verified"); svg.append(pct, caption);
	} else {
		svg.append(svgElement("circle", { cx: 100, cy: 100, r: 78, class: "donut-track" }));
		const empty = svgElement("text", { x: 100, y: 104, class: "donut-empty-label" }); empty.textContent = t("roadmap.donutEmpty"); svg.append(empty);
	}
	container.replaceChildren(svg); legend.replaceChildren();
	for (const state of ROADMAP_STATES) {
		const row = node("div", "implementation-legend-row"), swatch = node("span", "legend-swatch"); swatch.dataset.state = state; swatch.setAttribute("aria-hidden", "true");
		row.append(swatch, node("span", "", stateName(state)), node("strong", "", fmt(counts[state]))); legend.append(row);
	}
	const total = node("div", "implementation-total"); total.append(node("span", "", t("roadmap.totalCatalog")), node("strong", "", fmt(counts.total))); legend.append(total);
}

function renderFlowIcon(name, centerX, topY) {
	const svg = svgElement("svg", { x: centerX - 8, y: topY, width: 16, height: 16, viewBox: "0 0 24 24", class: "flow-icon", "aria-hidden": "true", focusable: "false" });
	svg.innerHTML = ICONS[name] ?? ICONS.activity; return svg;
}

function renderFirstRelease() {
	const svg = svgElement("svg", { viewBox: "0 0 360 210", role: "img", "aria-labelledby": "alpha-flow-title alpha-flow-description" });
	const title = svgElement("title", { id: "alpha-flow-title" }); title.textContent = t("roadmap.flowTitle");
	const desc = svgElement("desc", { id: "alpha-flow-description" }); desc.textContent = t("roadmap.flowDescription"); svg.append(title, desc);
	const defs = svgElement("defs"), marker = svgElement("marker", { id: "alpha-arrow", viewBox: "0 0 6 6", markerWidth: 6, markerHeight: 6, markerUnits: "userSpaceOnUse", refX: 6, refY: 3, orient: "auto" });
	marker.append(svgElement("path", { d: "M0 0 L6 3 L0 6Z", class: "flow-arrow" })); defs.append(marker); svg.append(defs);
	for (const flow of ALPHA_FLOW_PATHS) svg.append(svgElement("path", { d: flow.d, class: "flow-connector", "data-from": flow.from, "data-to": flow.to }));
	for (const item of ALPHA_FLOW_NODES) {
		const flowLabel = t(`roadmap.flow.${item.id}`), group = svgElement("g", { "data-node": item.id, role: "group", "aria-label": flowLabel });
		group.append(svgElement("rect", { x: item.x, y: item.y, width: item.width, height: item.height, rx: item.radius, class: "flow-node" }));
		group.append(renderFlowIcon(item.icon, item.x + item.width / 2, item.y + 6));
		const label = svgElement("text", { x: item.x + item.width / 2, y: item.y + 43, class: "flow-label" }); label.textContent = flowLabel; group.append(label); svg.append(group);
	}
	$("#first-release-flow").replaceChildren(svg);
	const readiness = alphaReadiness(roadmap.milestones); $("#alpha-readiness").textContent = t("roadmap.readiness", { verified: fmt(readiness.verified), total: fmt(readiness.total) });
}

function renderHeroContent() { renderHero(); renderDonut(); renderFirstRelease(); }

function finishRoadmapLoading() {
	for (const selector of [".roadmap-counts", "#milestone-list", ".status-content", ".table-scroll", ".acceptance-panel"]) document.querySelector(selector)?.removeAttribute("aria-busy");
	document.querySelectorAll("[data-loading-slot]").forEach((element) => {
		element.removeAttribute("aria-hidden");
		element.removeAttribute("data-loading-slot");
	});
	for (const selector of ["#coverage-body", "#coverage-mobile", "#acceptance-list", "#implementation-donut", "#implementation-legend", "#first-release-flow"]) document.querySelector(selector)?.removeAttribute("aria-hidden");
	const error = $("#roadmap-load-error"); error.hidden = true;
	const retry = $("#roadmap-retry"); if (retry) { retry.hidden = true; retry.disabled = false; }
	const errorMessage = $("#roadmap-load-error-message"); if (errorMessage) errorMessage.textContent = "";
}

function showRoadmapLoadError(error) {
	document.body.dataset.loadState = "error";
	const notice = $("#roadmap-load-error"), message = $("#roadmap-load-error-message"), retry = $("#roadmap-retry");
	message.textContent = t("roadmap.loadError", { error: error?.message || "" }); notice.hidden = false;
	if (retry) { retry.hidden = false; retry.disabled = false; }
	document.querySelectorAll("[data-loading-slot]").forEach((element) => {
		element.textContent = "";
		element.removeAttribute("aria-hidden");
		element.removeAttribute("data-loading-slot");
	});
	for (const selector of ["#milestone-list", "#implementation-donut", "#implementation-legend", "#first-release-flow", "#coverage-body", "#coverage-mobile", "#acceptance-list"]) {
		const element = $(selector); element.replaceChildren(); element.removeAttribute("aria-hidden"); element.removeAttribute("aria-busy");
	}
	for (const selector of [".roadmap-counts", ".status-content", ".table-scroll", ".acceptance-panel"]) document.querySelector(selector)?.removeAttribute("aria-busy");
}

function bindRoadmapControls() {
	if (roadmapControlsBound) return;
	roadmapControlsBound = true;
	["#filter-category", "#filter-milestone", "#filter-state"].forEach((selector) => $(selector).addEventListener("change", () => { if (!roadmap) return; expandedCell = null; expandedFeatures = []; featureCursor = null; renderTable(); if ($("#roadmap-search").value.trim()) searchFeatures(false); }));
	$("#roadmap-search-more").addEventListener("click", () => searchFeatures(true));
	window.addEventListener("hashchange", handleFeatureHash);
	window.addEventListener("rustkore:languagechange", () => ui.preserveFormState(async () => { renderHeroContent(); renderMilestones(); renderAcceptance(); if (roadmap) { renderTable(); updateFilterOptions(); } if ($("#roadmap-search").value.trim()) await searchFeatures(false); }));
	$("#acceptance-editor-close").addEventListener("click", closeAcceptanceEditor);
	$("#acceptance-editor-cancel").addEventListener("click", closeAcceptanceEditor);
	$("#acceptance-editor-form").noValidate = true;
	$("#acceptance-editor-form").addEventListener("input", (event) => event.target.removeAttribute("aria-invalid"));
	$("#acceptance-editor-form").addEventListener("submit", submitAcceptanceEditor);
	$("#clear-roadmap-filters").addEventListener("click", () => { ["#filter-category", "#filter-milestone", "#filter-state"].forEach((selector) => { $(selector).value = ""; }); $("#roadmap-search").value = ""; searchGeneration += 1; clearTimeout(searchTimer); searchTimer = null; pendingSearch = false; searchCursor = null; $("#roadmap-search-results").hidden = true; $("#roadmap-search-list").replaceChildren(); $("#roadmap-search-status").textContent = ""; $("#roadmap-search-more").hidden = true; expandedCell = null; expandedFeatures = []; featureCursor = null; if (roadmap) renderTable(); });
	$("#load-roadmap-history").addEventListener("click", () => loadHistory(false)); $("#roadmap-history-more").addEventListener("click", () => loadHistory(true));
}

function updateFilterOptions() {
	const cat = $("#filter-category"), milestone = $("#filter-milestone");
	const selectedCategory = cat.value, selectedMilestone = milestone.value;
	cat.replaceChildren(ui.option(t("roadmap.allCategories"), ""));
	milestone.replaceChildren(ui.option(t("roadmap.allMilestones"), ""));
	categories.forEach((item) => cat.append(ui.option(publicText("category", item, "name"), item.id)));
	roadmap.milestones.forEach((item) => milestone.append(ui.option(publicText("milestone", item, "name"), item.id)));
	cat.value = categories.some((item) => item.id === selectedCategory) ? selectedCategory : "";
	milestone.value = roadmap.milestones.some((item) => item.id === selectedMilestone) ? selectedMilestone : "";
}

function coverageMap() { const map = new Map(); roadmap.coverage.forEach((cell) => map.set(`${cell.categoryId}|${cell.milestoneId}`, cell)); return map; }

function stateIcon(state) {
	const svg = svgElement("svg", { viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false", class: `state-icon state-${state}` });
	if (state === "testing") svg.append(svgElement("path", { d: "M5 2h6M6 2v4l-3.2 5.5A1.7 1.7 0 0 0 4.3 14h7.4a1.7 1.7 0 0 0 1.5-2.5L10 6V2M4.8 10h6.4" }));
	else if (state === "verified") svg.append(svgElement("path", { d: "m3 8 3.2 3.2L13 4.5" }));
	else {
		svg.append(svgElement("circle", { cx: 8, cy: 8, r: 6 }));
		if (state === "developing") svg.append(svgElement("path", { d: "M8 2a6 6 0 0 0 0 12Z", fill: "currentColor", stroke: "none" }));
	}
	return svg;
}

function selectedMilestoneId() { return roadmap.milestones[window.selectedMilestoneIndex || 0]?.id; }

function isPublicHttpsUrl(value) {
	if (!value) return false;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") && url.hostname !== "localhost" && !url.hostname.endsWith(".localhost") && !url.hostname.endsWith(".local") && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname) && !url.hostname.startsWith("[");
	} catch { return false; }
}

function acceptanceEditorChanged() {
	if (!acceptanceBaseline) return false;
	return $("#acceptance-editor-state").value !== acceptanceBaseline.state
		|| $("#acceptance-editor-evidence").value !== acceptanceBaseline.evidenceUrl
		|| $("#acceptance-editor-reason").value !== acceptanceBaseline.reason;
}

function closeAcceptanceEditor() {
	activeAcceptanceCriterion = null; acceptanceBaseline = null;
	const editor = $("#acceptance-editor"); editor.hidden = true; editor.removeAttribute("aria-busy");
	$("#acceptance-editor-form").reset(); $("#acceptance-editor-error").hidden = true; $("#acceptance-editor-error").textContent = "";
}

async function openAcceptanceEditor(criterion) {
	if (activeAcceptanceCriterion?.id === criterion.id) { $("#acceptance-editor-state").focus({ preventScroll: true }); return; }
	if (activeAcceptanceCriterion && acceptanceEditorChanged() && !(await ui.confirmDialog({ title: t("roadmap.discardChanges"), danger: true, confirmLabel: t("roadmap.discardAction") }))) return;
	activeAcceptanceCriterion = criterion;
	$("#acceptance-editor-description").textContent = criterion.description;
	$("#acceptance-editor-state").value = criterion.state || "planned";
	$("#acceptance-editor-evidence").value = criterion.evidenceUrl || "";
	$("#acceptance-editor-reason").value = "";
	acceptanceBaseline = { state: criterion.state || "planned", evidenceUrl: criterion.evidenceUrl || "", reason: "" };
	$("#acceptance-editor-error").hidden = true; $("#acceptance-editor-error").textContent = ""; $("#acceptance-editor").hidden = false;
	$("#acceptance-editor-state").focus({ preventScroll: true });
}

function renderAcceptanceEditor(criteria) {
	const editor = $("#acceptance-editor");
	if (!canRelease || scenario !== "actual" || !activeAcceptanceCriterion || !criteria.some((item) => item.id === activeAcceptanceCriterion.id)) { closeAcceptanceEditor(); return; }
	editor.hidden = false;
}

function renderTable() {
	const tbody = $("#coverage-body"), selectedCategory = $("#filter-category").value, selectedMilestone = $("#filter-milestone").value, selectedState = $("#filter-state").value, cells = coverageMap(), selectedId = selectedMilestoneId();
	tbody.replaceChildren();
	const visibleCats = categories.filter((category) => !selectedCategory || category.id === selectedCategory);
	visibleCats.forEach((category) => {
		const collapsed = categoryCollapsed(category.id);
		const row = node("tr", "category-row"), label = node("th", "category-name"); label.scope = "row";
		if (collapsed) row.classList.add("is-collapsed");
		const totals = roadmap.milestones.reduce((sum, milestone) => { const cell = cells.get(`${category.id}|${milestone.id}`); if (cell) { sum.verified += Number(cell.verified || 0); sum.total += Number(cell.total || 0); } return sum; }, { verified: 0, total: 0 });
		const categoryLabel = node("button", "category-label category-toggle"); categoryLabel.type = "button"; categoryLabel.setAttribute("aria-expanded", String(!collapsed));
		categoryLabel.append(iconSvg(CATEGORY_ICONS[category.id] ?? "activity", "category-icon", 16), node("span", "", publicText("category", category, "name")), node("span", "category-count", `${fmt(totals.verified)}/${fmt(totals.total)}`));
		categoryLabel.addEventListener("click", () => { userCategoryOpen.set(category.id, collapsed); renderTable(); });
		label.append(categoryLabel); row.append(label);
		roadmap.milestones.forEach((milestone) => {
			const td = node("td"); td.dataset.milestoneColumn = milestone.id; if (milestone.id === selectedId) td.dataset.selectedColumn = "true"; row.append(td);
			const cell = cells.get(`${category.id}|${milestone.id}`);
			if (selectedMilestone && selectedMilestone !== milestone.id) { td.textContent = "—"; return; }
			if (!cell || !Number(cell.total)) { td.textContent = "—"; return; }
			const counts = { planned: Number(cell.planned || 0), developing: Number(cell.developing || 0), testing: Number(cell.testing || 0), verified: Number(cell.verified || 0) };
			const available = selectedState ? counts[selectedState] : Object.values(counts).reduce((sum, amount) => sum + amount, 0);
			if (!available) { td.textContent = "—"; return; }
			const status = selectedState || stateOrder.find((state) => counts[state] > 0) || "planned", button = node("button", "coverage-cell"); button.type = "button";
			button.append(stateIcon(status), node("span", "", `${counts.verified}/${Number(cell.total)}`));
			if (selectedState) button.lastChild.textContent = `${counts.verified}/${Number(cell.total)} · ${counts[selectedState]} ${stateName(selectedState).toLocaleLowerCase(i18n.locale)}`;
			button.setAttribute("aria-label", t("roadmap.categoryMilestoneStatus", { category: publicText("category", category, "name"), milestone: publicText("milestone", milestone, "name"), verified: fmt(counts.verified), total: fmt(Number(cell.total)), status: stateName(status) }));
			button.addEventListener("click", () => toggleCell(category.id, milestone.id)); td.append(button);
		});
		tbody.append(row);
		if (!collapsed && !window.matchMedia("(max-width: 767px)").matches && expandedCell?.categoryId === category.id) {
			const expanded = node("tr", "coverage-expand-row"), td = node("td"); td.colSpan = 7; td.dataset.milestoneColumn = expandedCell.milestoneId; td.dataset.selectedColumn = String(expandedCell.milestoneId === selectedId); td.append(renderFeatureExpansion()); expanded.append(td); tbody.append(expanded);
		}
	});
	if (!visibleCats.length) { const row = node("tr"), cell = node("td", "", t("roadmap.noCategories")); cell.colSpan = 7; row.append(cell); tbody.append(row); }
	document.querySelectorAll(".coverage-table thead th[data-milestone-column]").forEach((header) => { header.dataset.selectedColumn = String(header.dataset.milestoneColumn === selectedId); });
	renderMobileCoverage(visibleCats, cells, selectedMilestone, selectedState, selectedId);
}

function renderMobileCoverage(visibleCats, cells, selectedMilestone, selectedState, selectedId) {
	const container = $("#coverage-mobile"); container.replaceChildren();
	if (!visibleCats.length) { container.append(node("p", "roadmap-note", t("roadmap.noCategories"))); return; }
	const milestones = roadmap.milestones.filter((milestone) => !selectedMilestone || milestone.id === selectedMilestone);
	visibleCats.forEach((category) => {
		const card = node("section", "coverage-mobile-category"), title = node("h3", "", publicText("category", category, "name")), list = node("ul", "coverage-mobile-milestones");
		card.append(title);
		milestones.forEach((milestone) => {
			const cell = cells.get(`${category.id}|${milestone.id}`), li = node("li");
			if (!cell || !Number(cell.total)) { li.append(node("span", "coverage-mobile-empty", `${publicText("milestone", milestone, "name")} · —`)); list.append(li); return; }
			const counts = { planned: Number(cell.planned || 0), developing: Number(cell.developing || 0), testing: Number(cell.testing || 0), verified: Number(cell.verified || 0) }, available = selectedState ? counts[selectedState] : Object.values(counts).reduce((sum, amount) => sum + amount, 0);
			const button = node("button", `coverage-mobile-cell${expandedCell?.categoryId === category.id && expandedCell?.milestoneId === milestone.id ? " is-expanded" : ""}`);
			button.type = "button"; button.setAttribute("aria-expanded", String(expandedCell?.categoryId === category.id && expandedCell?.milestoneId === milestone.id));
			button.append(node("strong", "", publicText("milestone", milestone, "name")), node("span", "", `${fmt(counts.verified)} / ${fmt(Number(cell.total))} ${t("roadmap.verifiedCount")}`));
			const summary = stateOrder.filter((state) => counts[state] > 0).map((state) => `${counts[state]} ${stateName(state).toLocaleLowerCase(i18n.locale)}`).join(" · ");
			button.append(node("small", "", summary || t("roadmap.noRequirements")));
			if (!available) button.disabled = true;
			if (milestone.id === selectedId) button.dataset.selected = "true";
			button.addEventListener("click", () => toggleCell(category.id, milestone.id)); li.append(button); list.append(li);
		});
		card.append(list);
		if (window.matchMedia("(max-width: 767px)").matches && expandedCell?.categoryId === category.id) { const details = node("div", "coverage-mobile-details"); details.append(renderFeatureExpansion()); card.append(details); }
		container.append(card);
	});
}

async function toggleCell(categoryId, milestoneId) {
	if (expandedCell?.categoryId === categoryId && expandedCell?.milestoneId === milestoneId) { expandedCell = null; renderTable(); return; }
	expandedCell = { categoryId, milestoneId }; expandedFeatures = []; featureCursor = null; renderTable(); await loadFeatures(false);
}

function renderFeatureExpansion() {
	const wrap = node("div", "feature-expansion"), list = node("ul", "feature-list");
	if (!expandedFeatures.length) list.append(node("li", "feature-item roadmap-note", t("roadmap.loadingRequirements")));
	expandedFeatures.forEach((feature) => list.append(renderFeature(feature)));
	wrap.append(list);
	if (featureCursor) { const more = node("button", "button button-quiet", t("roadmap.moreRequirements")); more.type = "button"; more.addEventListener("click", () => loadFeatures(true)); wrap.append(more); }
	return wrap;
}

function renderFeature(feature) {
	const item = node("li", "feature-item"); item.dataset.featureId = feature.id; item.id = `feature-${feature.id}`;
	const head = node("div", "feature-head"), title = node("h3", "", publicText("feature", feature, "title")), state = node("span", `feature-state state-${feature.state}`, `${feature.state === "testing" ? "⚗ " : feature.state === "verified" ? "✓ " : "○ "}${stateName(feature.state)}`);
	head.append(title, state); item.append(head, node("code", "", feature.id), node("p", "feature-description", publicText("feature", feature, "description")));
  if (feature.tasks?.some(task => task.state === "blocked")) item.append(node("p", "dependency-note", t("release.roadmapBlocked")));
	const facts = node("div", "feature-facts"); facts.append(node("span", "", feature.milestone), node("span", "", feature.required ? t("roadmap.required") : t("roadmap.optional")), node("span", "", feature.verifiedBy ? t("roadmap.verifiedBy", { name: feature.verifiedBy }) : t("roadmap.notVerified"))); item.append(facts);
	if (feature.acceptanceCriteria?.length) { item.append(node("strong", "", t("roadmap.acceptance"))); const list = node("ul"), criteria = translatePublicContent("feature", feature.id, "acceptanceCriteria", feature.acceptanceCriteria, i18n.locale); criteria.forEach((text) => list.append(node("li", "", text))); item.append(list); }
	if (feature.tasks?.length) {
		const box = node("div", "feature-tasks"); box.append(node("strong", "", t("roadmap.relatedTasks"))); const list = node("ul");
		feature.tasks.forEach((task) => { const li = node("li"), link = node("a", "", `${task.id} · ${task.title}`); link.href = `/#task/${encodeURIComponent(task.id)}`; li.append(link); if (canMaintain && feature.scenario !== "demo") { const unlink = node("button", "button button-quiet", t("roadmap.unlink")); unlink.type = "button"; unlink.addEventListener("click", async () => { try { await request(`/api/admin/roadmap/features/${encodeURIComponent(feature.id)}/tasks/${encodeURIComponent(task.id)}`, { method: "DELETE" }); notice(t("roadmap.taskUnlinked")); await refresh(); await refreshFeatureDetails(feature); } catch (error) { notice(error.message); } }); li.append(unlink); } list.append(li); }); box.append(list); item.append(box);
	}
	if (feature.evidence?.length) {
		const box = node("div", "feature-evidence"); box.append(node("strong", "", t("roadmap.publicEvidence"))); const list = node("ul");
		feature.evidence.forEach((evidence) => { const li = node("li"), link = node("a", "", evidence.label); link.href = evidence.url; link.target = "_blank"; link.rel = "noreferrer"; li.append(link, node("span", "", ` · ${evidence.description} · @${evidence.createdBy}`)); if (canMaintain && feature.scenario !== "demo") { const invalidate = node("button", "button button-quiet", t("roadmap.invalidateEvidence")); invalidate.type = "button"; invalidate.addEventListener("click", async () => { const reason = prompt(t("roadmap.evidencePrompt")); if (reason === null) return; try { await request(`/api/admin/roadmap/evidence/${encodeURIComponent(evidence.id)}`, { method: "PATCH", body: JSON.stringify({ valid: false, reason }) }); notice(t("roadmap.evidenceInvalidated")); await refresh(); } catch (error) { notice(error.message); } }); li.append(invalidate); } list.append(li); }); box.append(list); item.append(box);
	}
	if (canMaintain && feature.scenario !== "demo") item.append(renderAdminControls(feature));
	return item;
}

function openFeatureInCoverage(feature) {
	if (!feature) return;
	const category = $("#filter-category"), milestone = $("#filter-milestone");
	category.value = feature.categoryId; milestone.value = feature.milestoneId;
	const milestoneIndex = roadmap.milestones.findIndex((item) => item.id === feature.milestoneId);
	if (milestoneIndex >= 0) window.selectedMilestoneIndex = milestoneIndex;
	expandedCell = { categoryId: feature.categoryId, milestoneId: feature.milestoneId };
	expandedFeatures = [feature]; featureCursor = null;
	renderMilestones(); renderAcceptance(); renderTable();
	requestAnimationFrame(() => document.getElementById(`feature-${CSS.escape(feature.id)}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
}

function renderFeatureSearchResults(features, append = false) {
	const list = $("#roadmap-search-list");
	if (!append) list.replaceChildren();
	for (const feature of features) {
		const item = node("li", "roadmap-search-result"), link = node("a", "roadmap-search-result-link");
		link.href = `#feature/${encodeURIComponent(feature.id)}`;
		link.append(node("code", "", feature.id), document.createTextNode(" · "), node("strong", "", translatePublicContent("feature", feature.id, "title", feature.title, i18n.locale)), document.createTextNode(" · "), node("span", "", `${publicText("category", { id: feature.categoryId, name: feature.category }, "name")} · ${publicText("milestone", { id: feature.milestoneId, name: feature.milestone }, "name")}`), node("p", "", translatePublicContent("feature", feature.id, "description", feature.description, i18n.locale)));
		link.addEventListener("click", (event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; openFeatureInCoverage(feature); });
		item.append(link); list.append(item);
	}
}

async function refreshFeatureDetails(feature) {
	const params = new URLSearchParams({ category: feature.categoryId, milestone: feature.milestoneId, q: feature.id, limit: "25" });
	const data = await request(`/api/roadmap/features?${params}`, { cache: "no-store" }), updated = data.features.find((item) => item.id === feature.id);
	if (!updated) return;
	const index = expandedFeatures.findIndex((item) => item.id === feature.id);
	if (index >= 0) expandedFeatures[index] = updated;
	else expandedFeatures = [updated];
	renderTable();
}

async function allFeaturesForLocalizedSearch() {
	return featureCatalog.load(scenario);
}

function invalidateFeatureSearchCatalog() {
	featureCatalog.invalidate();
}

function normalizeSearchText(value) { return String(value ?? "").toLocaleLowerCase(i18n.locale).normalize("NFD").replace(/\p{Diacritic}/gu, ""); }

function localizedFeatureSearchText(feature) {
	const category = categories.find((item) => item.id === feature.categoryId) || { id: feature.categoryId, name: feature.category };
	const milestone = roadmap?.milestones.find((item) => item.id === feature.milestoneId) || { id: feature.milestoneId, name: feature.milestone };
	return [feature.id, ...publicSearchValues("feature", feature.id, "title", feature.title),
		...publicSearchValues("feature", feature.id, "description", feature.description),
		...publicSearchValues("feature", feature.id, "acceptanceCriteria", feature.acceptanceCriteria || []),
		...publicSearchValues("category", category.id, "name", category.name),
		...publicSearchValues("milestone", milestone.id, "name", milestone.name)].filter(Boolean).join(" ");
}

async function searchFeatures(append = false, focusId = null) {
	const input = $("#roadmap-search"), queryText = input.value.trim(), panel = $("#roadmap-search-results"), status = $("#roadmap-search-status"), generation = ++searchGeneration;
	if (!queryText) { panel.hidden = true; $("#roadmap-search-list").replaceChildren(); $("#roadmap-search-more").hidden = true; searchCursor = null; return; }
	panel.hidden = false; status.textContent = t("roadmap.searching"); if (!append) searchCursor = null; $("#roadmap-search-more").hidden = true;
	if (!append) $("#roadmap-search-list").replaceChildren();
	const state = $("#filter-state").value;
	try {
		const all = await allFeaturesForLocalizedSearch();
		if (generation !== searchGeneration) return;
		const query = normalizeSearchText(queryText), selectedCategory = $("#filter-category").value, selectedMilestone = $("#filter-milestone").value;
		const matches = all.filter((feature) => (!selectedCategory || feature.categoryId === selectedCategory) && (!selectedMilestone || feature.milestoneId === selectedMilestone) && (!state || feature.state === state) && normalizeSearchText(localizedFeatureSearchText(feature)).includes(query));
		const offset = append && searchCursor ? Number(searchCursor) : 0, page = matches.slice(offset, offset + 25);
		renderFeatureSearchResults(page, true); searchCursor = offset + page.length < matches.length ? String(offset + page.length) : null;
		$("#roadmap-search-more").hidden = !searchCursor;
		status.textContent = page.length ? t("roadmap.searchCount", { count: fmt($("#roadmap-search-list").childElementCount) }) : t("roadmap.searchEmpty");
		if (focusId) { const feature = matches.find((item) => item.id === focusId); if (feature) openFeatureInCoverage(feature); else status.textContent = t("roadmap.searchFeatureMissing"); }
	} catch (error) { if (generation !== searchGeneration) return; const list = $("#roadmap-search-list"); if (list.childElementCount) list.replaceChildren(); searchCursor = null; status.textContent = t("roadmap.searchError", { error: error.message }); $("#roadmap-search-more").hidden = true; }
}

function searchWhenReady() {
	if (!roadmapReady) { pendingSearch = Boolean($("#roadmap-search").value.trim()); return; }
	pendingSearch = false;
	void searchFeatures(false);
}

function finishRoadmapInitialization() {
	roadmapReady = true;
	if (!pendingSearch) return;
	pendingSearch = false;
	clearTimeout(searchTimer); searchTimer = null;
	if ($("#roadmap-search").value.trim()) void searchFeatures(false);
}

function bindEarlySearchEvents() {
	const input = $("#roadmap-search");
	input.addEventListener("input", () => {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => { searchTimer = null; searchWhenReady(); }, 220);
	});
	input.addEventListener("keydown", (event) => {
		if (event.key === "Enter") { event.preventDefault(); clearTimeout(searchTimer); searchTimer = null; searchWhenReady(); }
	});
}

function handleFeatureHash() {
	const match = /^#feature\/(.+)$/.exec(location.hash);
	if (!match) return;
	let id; try { id = decodeURIComponent(match[1]); } catch { return; }
	if (expandedFeatures.some((feature) => feature.id === id)) { requestAnimationFrame(() => document.getElementById(`feature-${CSS.escape(id)}`)?.scrollIntoView({ block: "start" })); return; }
	const input = $("#roadmap-search"); if (!input) return;
	input.value = id; pendingSearch = false; clearTimeout(searchTimer); searchTimer = null;
	searchFeatures(false, id);
}

function renderAdminControls(feature) {
	const box = node("div", "feature-admin-controls");
	const bindAdminForm = (form, button, action) => { form.noValidate = true; form.addEventListener("input", (event) => event.target.removeAttribute("aria-invalid")); form.addEventListener("submit", async (event) => {
		event.preventDefault(); const errorSlot = form.querySelector("[role=alert]"); errorSlot.hidden = true; errorSlot.textContent = "";
		try {
			if (!form.checkValidity()) {
				const invalid = [...form.elements].find((field) => field.willValidate && !field.checkValidity());
				if (invalid) { invalid.setAttribute("aria-invalid", "true"); invalid.focus(); }
				throw new Error(t("roadmap.validationRequired"));
			}
			form.setAttribute("aria-busy", "true");
			await ui.withSubmitButton(button, async () => { const message = await action(); ui.clearFormState(form); form.reset(); delete form.dataset.uiFormStateKey; await ui.preserveFormState(async () => { await refresh(); await refreshFeatureDetails(feature); }); notice(message); });
		}
		catch (error) { errorSlot.textContent = error.message; errorSlot.hidden = false; }
		finally { button.disabled = false; form.removeAttribute("aria-busy"); }
	}); };
	const stateForm = node("form", "roadmap-admin-form feature-state-form"), stateLabel = node("label", "", t("roadmap.state")), select = document.createElement("select");
	stateForm.dataset.uiFormStateKey = `roadmap:feature-state:${feature.id}`;
	select.name = "state"; stateOrder.forEach((state) => select.append(ui.option(stateName(state), state))); select.value = feature.state; stateLabel.append(select);
	const reasonLabel = node("label", "", t("roadmap.reason")), reason = document.createElement("input"); reason.autocomplete = "off"; reason.name = "reason"; reason.maxLength = 800; reason.minLength = 8; reason.required = true; reason.placeholder = t("roadmap.reasonPlaceholder"); reasonLabel.append(reason);
	const save = node("button", "button", t("roadmap.saveState")); save.type = "submit"; const stateError = node("p", "roadmap-form-error"); stateError.setAttribute("role", "alert"); stateError.hidden = true;
	stateForm.append(stateLabel, reasonLabel, save, stateError); bindAdminForm(stateForm, save, async () => { if (reason.value.trim().length < 8) throw new Error(t("roadmap.reasonRequired")); await request(`/api/admin/roadmap/features/${encodeURIComponent(feature.id)}`, { method: "PATCH", body: JSON.stringify({ state: select.value, reason: reason.value }) }); return t("roadmap.stateUpdated"); });
	const evidenceForm = node("form", "roadmap-admin-form feature-evidence-form"), urlLabel = node("label", "", t("roadmap.validationEvidenceUrl")), url = document.createElement("input"); url.type = "url"; url.autocomplete = "off"; url.name = "url"; url.maxLength = 2048; url.required = true; url.placeholder = "https://…"; urlLabel.append(url);
	evidenceForm.dataset.uiFormStateKey = `roadmap:feature-evidence:${feature.id}`;
	const evidenceLabel = node("label", "", t("roadmap.evidenceLabel")), evidenceTitle = document.createElement("input"); evidenceTitle.autocomplete = "off"; evidenceTitle.name = "label"; evidenceTitle.maxLength = 160; evidenceTitle.required = true; evidenceLabel.append(evidenceTitle);
	const descriptionLabel = node("label", "", t("architecture.description")), description = document.createElement("input"); description.autocomplete = "off"; description.name = "description"; description.maxLength = 800; description.required = true; descriptionLabel.append(description);
	const addEvidence = node("button", "button button-quiet", t("roadmap.addEvidence")); addEvidence.type = "submit"; const evidenceError = node("p", "roadmap-form-error"); evidenceError.setAttribute("role", "alert"); evidenceError.hidden = true;
	evidenceForm.append(urlLabel, evidenceLabel, descriptionLabel, addEvidence, evidenceError); bindAdminForm(evidenceForm, addEvidence, async () => { if (!isPublicHttpsUrl(url.value)) throw new Error(t("roadmap.evidenceUrlInvalid")); await request(`/api/admin/roadmap/features/${encodeURIComponent(feature.id)}/evidence`, { method: "POST", body: JSON.stringify({ url: url.value, label: evidenceTitle.value, description: description.value }) }); return t("roadmap.evidenceAdded"); });
	const taskForm = node("form", "roadmap-admin-form feature-task-form"), taskLabel = node("label", "", t("roadmap.linkTaskId")), task = document.createElement("input"); task.autocomplete = "off"; task.name = "taskId"; task.maxLength = 100; task.required = true; task.placeholder = t("roadmap.existingTaskId"); taskLabel.append(task);
	taskForm.dataset.uiFormStateKey = `roadmap:feature-task:${feature.id}`;
	const link = node("button", "button button-quiet", t("architecture.linkTask")); link.type = "submit"; const taskError = node("p", "roadmap-form-error"); taskError.setAttribute("role", "alert"); taskError.hidden = true;
	taskForm.append(taskLabel, link, taskError); bindAdminForm(taskForm, link, async () => { await request(`/api/admin/roadmap/features/${encodeURIComponent(feature.id)}/tasks`, { method: "POST", body: JSON.stringify({ taskId: task.value }) }); return t("roadmap.taskLinked"); });
	box.append(stateForm, evidenceForm, taskForm); return box;
}

async function loadFeatures(next) {
	const cell = expandedCell; if (!cell) return;
	const params = new URLSearchParams({ category: cell.categoryId, milestone: cell.milestoneId, limit: "25" }), state = $("#filter-state").value;
	if (state) params.set("state", state); if (next && featureCursor) params.set("cursor", featureCursor);
	try { const data = await request(`/api/roadmap/features?${params}`, { cache: "no-store" }); expandedFeatures = next ? expandedFeatures.concat(data.features) : data.features; featureCursor = data.nextCursor; renderTable(); }
	catch (error) { notice(error.message); }
}

function renderAcceptance() {
	const selected = roadmap.milestones[window.selectedMilestoneIndex || 0], list = $("#acceptance-list"); list.replaceChildren();
	$("#acceptance-milestone").textContent = `${publicText("milestone", selected, "name")}${selected.targetVersion ? ` · ${selected.targetVersion}` : ""}`;
	$("#acceptance-objective").textContent = publicText("milestone", selected, "objective");
	$("#acceptance-caption").textContent = t("roadmap.requiredScope");
	const criteria = selected.acceptanceCriteria || [];
	if (!criteria.length) { closeAcceptanceEditor(); const empty = node("li", "acceptance-empty", t("roadmap.acceptanceEmpty")); list.append(empty); return; }
	criteria.forEach((criterion) => {
		const item = node("li", `acceptance-item${canRelease && scenario === "actual" ? " acceptance-item-admin" : ""}`), state = criterion.state || "planned";
		item.append(stateIcon(state), node("span", "acceptance-description", publicText("releaseAcceptance", criterion, "description")), node("span", "acceptance-state", stateName(state)));
		if (canRelease && scenario === "actual") {
			const edit = node("button", "acceptance-edit", ""); edit.type = "button"; edit.title = t("roadmap.editCriterion"); edit.setAttribute("aria-label", t("roadmap.editCriterion"));
			const pencil = svgElement("svg", { viewBox: "0 0 24 24", width: 16, height: 16, "aria-hidden": "true", focusable: "false" }); pencil.append(svgElement("path", { d: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" })); edit.append(pencil);
			edit.addEventListener("click", () => openAcceptanceEditor(criterion)); item.append(edit);
		}
		list.append(item);
	});
	renderAcceptanceEditor(criteria);
}

function submitAcceptanceEditor(event) {
	event.preventDefault();
	if (!activeAcceptanceCriterion) return;
	const state = $("#acceptance-editor-state").value, evidenceUrl = $("#acceptance-editor-evidence").value.trim(), reason = $("#acceptance-editor-reason").value;
	const error = $("#acceptance-editor-error"), save = $("#acceptance-editor-save"), editor = $("#acceptance-editor");
	const showError = (message, field) => { error.textContent = message; error.hidden = false; if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); } };
	error.textContent = ""; error.hidden = true;
	const validationMessage = validateAcceptanceEdit({ state, evidenceUrl, reason, currentState: activeAcceptanceCriterion.state || "planned" });
	if (validationMessage) {
		const invalidField = validationMessage.includes("reason") ? $("#acceptance-editor-reason") : validationMessage.includes("evidence") ? $("#acceptance-editor-evidence") : $("#acceptance-editor-state");
		showError(validationMessage, invalidField); return;
	}
	["#acceptance-editor-state", "#acceptance-editor-evidence", "#acceptance-editor-reason"].forEach((selector) => $(selector).removeAttribute("aria-invalid"));
	save.disabled = true; editor.setAttribute("aria-busy", "true");
	request(`/api/admin/roadmap/acceptance/${encodeURIComponent(activeAcceptanceCriterion.id)}`, { method: "PATCH", body: JSON.stringify({ state, evidenceUrl, reason }) })
		.then(async () => { closeAcceptanceEditor(); try { await refresh(); notice(t("roadmap.acceptanceUpdated")); } catch (refreshError) { notice(t("roadmap.savedRefreshError", { error: refreshError.message })); } })
		.catch((requestError) => { showError(requestError.message); })
		.finally(() => { save.disabled = false; editor.removeAttribute("aria-busy"); });
}

function renderHistory(items, append = false) {
	const list = $("#roadmap-history-list"); if (!append) list.replaceChildren();
	items.forEach((item) => { const row = node("li"), label = node("span", "", `${item.action.replaceAll(".", " ")}${item.featureTitle ? ` · ${item.featureTitle}` : ""}`), time = node("small", "", `@${item.actor || "system"} · ${i18n.dateTime(item.createdAt)}`); row.append(label, time); list.append(row); });
}
async function loadHistory(append = false) {
	try { const params = new URLSearchParams({ limit: "25" }); if (append && historyCursor) params.set("cursor", historyCursor); const data = await request(`/api/admin/roadmap/history?${params}`); renderHistory(data.items, append); historyCursor = data.nextCursor; $("#roadmap-history-more").hidden = !historyCursor; }
	catch (error) { notice(error.message); }
}

async function refresh() {
	invalidateFeatureSearchCatalog();
	roadmap = await request(`/api/roadmap${scenario === "demo" ? "?scenario=demo" : ""}`, { cache: "no-store" });
	categories = roadmap.categories;
	if (window.selectedMilestoneIndex === undefined || window.selectedMilestoneIndex >= roadmap.milestones.length) window.selectedMilestoneIndex = Math.max(0, roadmap.milestones.findIndex((milestone) => milestone.status === "planned"));
	renderHeroContent(); renderMilestones(); renderAcceptance(); renderTable();
	updateFilterOptions();
	bindRoadmapControls();
	document.body.dataset.loadState = "ready";
	finishRoadmapLoading();
}

$("#roadmap-retry")?.addEventListener("click", async (event) => {
	const button = event.currentTarget, message = $("#roadmap-load-error-message");
	button.disabled = true;
	message.textContent = t("common.loading");
	$("#roadmap-load-error").setAttribute("aria-busy", "true");
	document.body.dataset.loadState = "loading";
	try { await refresh(); handleFeatureHash(); }
	catch (error) { showRoadmapLoadError(error); }
	finally { $("#roadmap-load-error").removeAttribute("aria-busy"); }
});

async function init() {
	bindEarlySearchEvents();
	try {
		if (localHost) {
			document.documentElement.dataset.localPreview = "true";
			$("#scenario-switch").hidden = false;
			document.querySelectorAll("[data-scenario]").forEach((button) => { button.setAttribute("aria-pressed", String(button.dataset.scenario === scenario)); button.addEventListener("click", () => { scenario = button.dataset.scenario; searchGeneration += 1; invalidateFeatureSearchCatalog(); $("#roadmap-search-list").replaceChildren(); $("#roadmap-search-status").textContent = ""; $("#roadmap-search-results").hidden = true; $("#roadmap-search-more").hidden = true; searchCursor = null; const url = new URL(location.href); scenario === "demo" ? url.searchParams.set("scenario", "demo") : url.searchParams.delete("scenario"); history.replaceState(null, "", url); $("#scenario-banner").hidden = scenario !== "demo"; document.querySelectorAll("[data-scenario]").forEach((item) => item.setAttribute("aria-pressed", String(item.dataset.scenario === scenario))); refresh().catch(showRoadmapLoadError); }); });
		}
		$("#scenario-banner").hidden = scenario !== "demo";
		const [sessionContext, roadmapData] = await Promise.all([ui.getSessionContext(), request(`/api/roadmap${scenario === "demo" ? "?scenario=demo" : ""}`, { cache: "no-store" })]);
		const session = sessionContext.status === "ready" ? sessionContext.session : null;
		if (session) { csrf = session.csrfToken || ""; canMaintain = session.capabilities?.includes("maintain") || session.capabilities?.includes("admin"); canRelease = session.capabilities?.includes("release") || session.capabilities?.includes("admin"); $("#roadmap-admin").hidden = !canMaintain; }
		roadmap = roadmapData; categories = roadmap.categories;
		window.selectedMilestoneIndex = Math.max(0, roadmap.milestones.findIndex((milestone) => milestone.status === "planned"));
		updateFilterOptions(); renderHeroContent(); renderMilestones(); renderAcceptance(); renderTable(); handleFeatureHash();
		bindRoadmapControls();
		document.body.dataset.loadState = "ready";
		finishRoadmapLoading();
		finishRoadmapInitialization();
	} catch (error) {
		showRoadmapLoadError(error);
		finishRoadmapInitialization();
	}
}

init();
