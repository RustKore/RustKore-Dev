import { articles, byId, categories, domainLoaders } from "/guidance/catalog.mjs";

const i18n = window.RustKoreI18n;
if (!i18n) await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
const translations = window.RustKoreI18n;
const locale = () => translations.locale === "pt-BR" ? "pt-BR" : "en";
const copy = (value, lang = locale()) => value?.[lang] ?? value?.en ?? "";
const labels = {
	en: { open: "Knowledge and help", close: "Close help", search: "Search help", searchPlaceholder: "Try “heartbeat” or “lease”", categories: "Topics", results: "Matching topics", empty: "No topics match. Try another term.", back: "Back", copy: "Copy example", copied: "Copied", copyError: "Could not copy. Select and copy the text.", why: "About this", steps: "What to do", example: "Example", issues: "Common problems", related: "Related topics", references: "Sources checked", area: "Open related area", permalink: "Copy topic link", sourceNote: "Operational details were checked against the linked platform source. Client setup was checked against the linked official documentation; instructions are not a live connection test.", title: "Knowledge and help", intro: "Short answers for the work in this platform.", situation: "For your current page" },
	"pt-BR": { open: "Conhecimento e ajuda", close: "Fechar ajuda", search: "Pesquisar ajuda", searchPlaceholder: "Tente “heartbeat” ou “reserva”", categories: "Assuntos", results: "Assuntos encontrados", empty: "Nenhum assunto corresponde. Tente outro termo.", back: "Voltar", copy: "Copiar exemplo", copied: "Copiado", copyError: "Não foi possível copiar. Selecione e copie o texto.", why: "Sobre o assunto", steps: "O que fazer", example: "Exemplo", issues: "Problemas comuns", related: "Assuntos relacionados", references: "Fontes consultadas", area: "Abrir área relacionada", permalink: "Copiar link do assunto", sourceNote: "Os detalhes operacionais foram conferidos na fonte da plataforma. As instruções dos clientes foram conferidas na documentação oficial indicada; isso não comprova uma conexão real.", title: "Conhecimento e ajuda", intro: "Explicações breves para as atividades da plataforma.", situation: "Para a página atual" },
};
let text = labels[locale()];
let selectedCategory = "";
let selectedTopic = "";
let previousTopics = [];
let returnFocus = null;
const loadedDomains = new Map();
const targetLoads = new WeakMap();

const el = (tag, className, content) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content != null) node.textContent = content;
	return node;
};
const getTopic = (id) => byId.get(id);

const dialog = el("dialog", "guidance-dialog");
dialog.setAttribute("aria-labelledby", "guidance-title");
dialog.setAttribute("aria-describedby", "guidance-intro");
const panel = el("div", "guidance-panel");
const panelHeader = el("header", "guidance-header");
const headerCopy = el("div", "guidance-header-copy");
const panelTitle = el("h2", "", text.title); panelTitle.id = "guidance-title";
const intro = el("p", "", text.intro); intro.id = "guidance-intro";
headerCopy.append(panelTitle, intro);
const closeButton = el("button", "guidance-close", "×");
closeButton.type = "button";
closeButton.setAttribute("aria-label", text.close);
panelHeader.append(headerCopy, closeButton);
const panelBody = el("div", "guidance-body");
const toolbar = el("div", "guidance-toolbar");
const backButton = el("button", "button button-quiet button-small guidance-back", text.back); backButton.type = "button"; backButton.hidden = true;
const searchLabel = el("label", "guidance-search-label", text.search);
const search = el("input", "guidance-search"); search.type = "search"; search.placeholder = text.searchPlaceholder; search.autocomplete = "off"; search.setAttribute("aria-label", text.search);
searchLabel.append(search);
toolbar.append(backButton, searchLabel);
const categoryNav = el("nav", "guidance-categories"); categoryNav.setAttribute("aria-label", text.categories);
const resultsSection = el("section", "guidance-results");
const resultsHeading = el("h3", "guidance-subheading", text.results);
const resultsList = el("ul", "guidance-result-list");
resultsSection.append(resultsHeading, resultsList);
const situationSection = el("section", "guidance-situation");
const situationTitle = el("h3", "guidance-subheading", text.situation); situationSection.append(situationTitle);
const topicView = el("article", "guidance-topic-view"); topicView.hidden = true;
panelBody.append(toolbar, categoryNav, situationSection, resultsSection, topicView);
panel.append(panelHeader, panelBody);
dialog.append(panel);
document.body.append(dialog);

function refreshLabels() {
	text = labels[locale()];
	const headerButton = document.querySelector("#guidance-open");
	if (headerButton) { headerButton.setAttribute("aria-label", text.open); headerButton.title = text.open; headerButton.querySelector("[data-guidance-open-label]").textContent = locale() === "pt-BR" ? "Ajuda" : "Help"; }
	panelTitle.textContent = text.title;
	intro.textContent = text.intro;
	situationTitle.textContent = text.situation;
	closeButton.setAttribute("aria-label", text.close);
	searchLabel.firstChild.textContent = text.search;
	search.placeholder = text.searchPlaceholder;
	search.setAttribute("aria-label", text.search);
	backButton.textContent = text.back;
	categoryNav.setAttribute("aria-label", text.categories);
	resultsHeading.textContent = text.results;
	if (selectedTopic) void showTopic(selectedTopic, topicView);
	else renderResults();
	for (const details of document.querySelectorAll("details[data-guidance-inline][open]")) void showTopic(details.dataset.guidanceInline, details.querySelector("[data-guidance-content]"));
}

function openPanel(topicId = "") {
	if (!dialog.open) {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog.showModal();
		search.value = "";
		selectedCategory = "";
		selectedTopic = "";
		previousTopics = [];
		search.focus();
	}
	if (topicId && getTopic(topicId)) void showTopic(topicId, topicView);
	else renderResults();
}

function closePanel() {
	if (dialog.open) dialog.close();
}

function makeLinkButton(label, id, className = "guidance-related-button") {
	const button = el("button", className, label);
	button.type = "button";
	button.dataset.guidanceOpen = id;
	return button;
}

function renderCategories() {
	categoryNav.replaceChildren();
	const all = el("button", "guidance-category", locale() === "pt-BR" ? "Todos" : "All topics");
	all.type = "button"; all.setAttribute("aria-pressed", String(!selectedCategory)); all.dataset.category = "";
	categoryNav.append(all);
	for (const [id, label] of Object.entries(categories)) {
		const button = el("button", "guidance-category", copy(label));
		button.type = "button"; button.dataset.category = id; button.setAttribute("aria-pressed", String(selectedCategory === id)); categoryNav.append(button);
	}
}

function renderResults() {
	// Invalidate any topic import still pending for the view being hidden.
	targetLoads.set(topicView, (targetLoads.get(topicView) || 0) + 1);
	const query = search.value.trim().toLocaleLowerCase(locale());
	const matches = articles.filter((article) => {
		if (selectedCategory && article.group !== selectedCategory) return false;
		const haystack = [copy(article.title), copy(article.summary), article.terms, article.id].join(" ").toLocaleLowerCase(locale());
		return !query || haystack.includes(query);
	});
	renderCategories();
	resultsList.replaceChildren();
	for (const article of matches) {
		const item = el("li", "guidance-result");
		const button = el("button", "guidance-result-button"); button.type = "button"; button.dataset.guidanceOpen = article.id;
		const title = el("strong", "", copy(article.title));
		const summary = el("span", "", copy(article.summary));
		const category = el("small", "", copy(categories[article.group]));
		button.append(title, summary, category); item.append(button); resultsList.append(item);
	}
	if (!matches.length) resultsList.append(el("li", "guidance-empty", text.empty));
	resultsSection.hidden = false;
	situationSection.hidden = false;
	topicView.hidden = true;
	backButton.hidden = true;
	renderSituation();
}

function renderSituation() {
	situationSection.replaceChildren(situationTitle);
	const picks = [];
	const login = document.querySelector("#login-link");
	const account = document.querySelector("#account:not([hidden])");
	const admin = document.querySelector("#administration:not([hidden])");
	const path = location.pathname;
	if (login && !login.hidden) picks.push("account.github");
	if (account) {
		const credentials = document.querySelectorAll("#token-list > li:not(.empty-state)").length;
		picks.push(credentials ? "tasks.reservations" : "account.credentials");
	}
	if (admin) picks.push("admin.operations");
	if (path.includes("roadmap")) picks.push("roadmap.reading");
	else if (path.includes("architecture")) picks.push("architecture.c4", "architecture.decisions");
	else if (!account && !admin && !picks.length) picks.push("project.overview", "tasks.lifecycle");
	const unique = [...new Set(picks)];
	if (!unique.length) { situationSection.hidden = true; return; }
	situationSection.hidden = false;
	for (const id of unique.slice(0, 3)) {
		const article = getTopic(id);
		if (article) situationSection.append(makeLinkButton(copy(article.title), id, "guidance-situation-button"));
	}
}

async function topicData(id) {
	const article = getTopic(id);
	if (!article) throw new Error(`Unknown guidance topic: ${id}`);
	let domain = loadedDomains.get(article.group);
	if (!domain) { domain = await domainLoaders[article.group](); loadedDomains.set(article.group, domain); }
	const topic = domain.topics[id];
	if (!topic) throw new Error(`Missing localized guidance content: ${id}`);
	return { article, topic };
}

function appendList(container, values) {
	if (!Array.isArray(values) || !values.length) return;
	const list = el("ul", "guidance-bullet-list");
	for (const value of values) list.append(el("li", "", value));
	container.append(list);
}

function section(container, heading, content, className = "") {
	if (!content) return null;
	const block = el("section", `guidance-topic-section ${className}`.trim());
	block.append(el("h3", "guidance-subheading", heading));
	if (Array.isArray(content)) appendList(block, content);
	else block.append(el("p", "", content));
	container.append(block);
	return block;
}

async function showTopic(id, target) {
	const requestId = (targetLoads.get(target) || 0) + 1;
	targetLoads.set(target, requestId);
	target.replaceChildren(el("p", "guidance-loading", locale() === "pt-BR" ? "Carregando assunto…" : "Loading topic…"));
	try {
		const { article, topic } = await topicData(id);
		if (requestId !== targetLoads.get(target)) return;
		const lang = locale();
		target.replaceChildren();
		if (target === topicView) situationSection.hidden = true;
		const head = el("header", "guidance-topic-header");
		const category = el("span", "guidance-topic-category", copy(categories[article.group]));
		head.append(category, el("h2", "", copy(article.title)), el("p", "", copy(article.summary)));
		const actions = el("div", "guidance-topic-actions");
		if (previousTopics.length) { backButton.hidden = false; backButton.disabled = false; }
		else backButton.hidden = true;
		const permalink = el("button", "guidance-text-button", text.permalink); permalink.type = "button"; permalink.dataset.guidancePermalink = id; actions.append(permalink);
		head.append(actions); target.append(head);
		section(target, text.why, copy(topic.explanation));
		section(target, text.steps, topic.steps?.[lang] ?? topic.steps?.en);
		if (topic.example) {
			const exampleBlock = el("section", "guidance-topic-section guidance-example-section");
			exampleBlock.append(el("h3", "guidance-subheading", text.example));
			const code = el("pre", "guidance-example"); code.append(el("code", "", copy(topic.example)));
			const copyButton = el("button", "button button-quiet button-small guidance-copy-button", copy(topic.copyLabel) || text.copy); copyButton.type = "button"; copyButton.dataset.guidanceCopy = id;
			exampleBlock.append(code, copyButton); target.append(exampleBlock);
		}
		section(target, text.issues, topic.pitfalls?.[lang] ?? topic.pitfalls?.en);
		const related = el("section", "guidance-topic-section"); related.append(el("h3", "guidance-subheading", text.related));
		const relatedList = el("div", "guidance-related-list");
		for (const relatedId of article.related || []) {
			const child = getTopic(relatedId);
			if (child) relatedList.append(makeLinkButton(copy(child.title), relatedId));
		}
		related.append(relatedList);
		const areaLink = el("a", "button button-small guidance-area-link", text.area); areaLink.href = article.route; areaLink.dataset.guidanceRoute = "true"; related.append(areaLink);
		target.append(related);
		if (topic.sources?.length) {
			const sourceBlock = el("section", "guidance-topic-section guidance-sources"); sourceBlock.append(el("h3", "guidance-subheading", text.references));
			const sourceList = el("ul", "guidance-source-list");
			for (const source of topic.sources) {
				const item = el("li", "");
				const sourceLink = el("a", "", source.label); sourceLink.href = source.href;
				if (/^https:\/\//.test(source.href)) { sourceLink.target = "_blank"; sourceLink.rel = "noreferrer"; }
				else if (source.href.startsWith("#")) { sourceLink.href = `/?help=${encodeURIComponent(source.href.slice(1))}`; }
				item.append(sourceLink); sourceList.append(item);
			}
			sourceBlock.append(sourceList, el("p", "guidance-source-note", text.sourceNote)); target.append(sourceBlock);
		}
		if (target === topicView) { selectedTopic = id; resultsSection.hidden = true; target.hidden = false; }
	} catch (error) {
		if (requestId !== targetLoads.get(target)) return;
		target.replaceChildren(el("p", "guidance-error", error instanceof Error ? error.message : String(error)));
	}
}

function linkForTopic(id) {
	return `${location.origin}/?help=${encodeURIComponent(id)}`;
}

async function copyText(value) {
	if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
	const input = el("textarea", "guidance-copy-fallback"); input.value = value; input.setAttribute("readonly", ""); document.body.append(input); input.select();
	const copied = document.execCommand("copy"); input.remove(); if (!copied) throw new Error("copy unavailable");
}

function announceCopy(button, message) {
	button.dataset.originalText ||= button.textContent || "";
	button.textContent = message;
	window.setTimeout(() => { if (button.isConnected) button.textContent = button.dataset.originalText; }, 1600);
}

function buildPanelTrigger() {
	const actions = document.querySelector(".account-actions");
	if (!actions || document.querySelector("#guidance-open")) return;
	const button = el("button", "guidance-open-button");
	button.id = "guidance-open"; button.type = "button"; button.setAttribute("aria-label", text.open); button.title = text.open;
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"); icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", "M12 3.5a8.5 8.5 0 1 0 8.5 8.5A8.5 8.5 0 0 0 12 3.5Zm0 13.1v-.15c0-1.56.71-2.37 1.78-3.25 1-.81 1.6-1.45 1.6-2.6a3.36 3.36 0 0 0-3.56-3.4 3.55 3.55 0 0 0-3.62 2.63l-1.7-.65A5.34 5.34 0 0 1 11.86 5.5c3.2 0 5.55 2.08 5.55 5.05 0 1.97-1.14 3-2.4 4.03-.97.8-1.3 1.35-1.3 2.02h-1.7Zm-.95 3.1v-1.9h1.9v1.9h-1.9Z"); icon.append(path);
	const label = el("span", "", locale() === "pt-BR" ? "Ajuda" : "Help"); label.dataset.guidanceOpenLabel = "true";
	button.append(icon, label);
	button.addEventListener("click", () => openPanel());
	// Keep Help in the same predictable utility position after language and account controls.
	actions.append(button);
}

function installLocalizedInlineHelp() {
	for (const details of document.querySelectorAll("details[data-guidance-inline]")) {
		details.addEventListener("toggle", () => { if (details.open) void showTopic(details.dataset.guidanceInline, details.querySelector("[data-guidance-content]")); });
	}
}

document.addEventListener("click", async (event) => {
	const target = event.target instanceof Element ? event.target.closest("[data-guidance-route], [data-guidance-open], [data-guidance-category], [data-guidance-copy], [data-guidance-permalink]") : null;
	if (!target) return;
	if (target.hasAttribute("data-guidance-route")) {
		const destination = new URL(target.href, location.href);
		if (destination.origin === location.origin && destination.pathname === location.pathname) closePanel();
		return;
	}
	if (target.dataset.guidanceCategory !== undefined) { selectedCategory = target.dataset.guidanceCategory; selectedTopic = ""; renderResults(); return; }
	if (target.dataset.guidanceCopy) {
		const { topic } = await topicData(target.dataset.guidanceCopy);
		try { await copyText(copy(topic.example)); announceCopy(target, text.copied); }
		catch { announceCopy(target, text.copyError); }
		return;
	}
	if (target.dataset.guidancePermalink) {
		try { await copyText(linkForTopic(target.dataset.guidancePermalink)); announceCopy(target, text.copied); }
		catch { announceCopy(target, text.copyError); }
		return;
	}
	if (target.dataset.guidanceOpen) {
		if (!dialog.open) openPanel();
		if (selectedTopic && selectedTopic !== target.dataset.guidanceOpen) previousTopics.push(selectedTopic);
		void showTopic(target.dataset.guidanceOpen, topicView);
	}
});
search.addEventListener("input", () => { selectedTopic = ""; renderResults(); });
categoryNav.addEventListener("click", (event) => { const button = event.target.closest("[data-category]"); if (!button) return; selectedCategory = button.dataset.category; selectedTopic = ""; renderResults(); });
backButton.addEventListener("click", () => { selectedTopic = previousTopics.pop() || ""; if (selectedTopic) void showTopic(selectedTopic, topicView); else renderResults(); });
closeButton.addEventListener("click", closePanel);
dialog.addEventListener("close", () => { if (returnFocus?.isConnected) returnFocus.focus(); returnFocus = null; });
dialog.addEventListener("click", (event) => { if (event.target === dialog) closePanel(); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && dialog.open) closePanel(); });
window.addEventListener("rustkore:languagechange", refreshLabels);

buildPanelTrigger();
installLocalizedInlineHelp();
refreshLabels();
const requestedTopic = new URL(location.href).searchParams.get("help");
if (requestedTopic && getTopic(requestedTopic)) openPanel(requestedTopic);
