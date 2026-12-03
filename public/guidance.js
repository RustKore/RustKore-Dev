import { articles, byId, categories, domainLoaders, searchArticles } from "/guidance/catalog.mjs";
import { closeHelpForInternalRoute, createRequestGate, findGuidanceActionTarget, findGuidanceTopicContainer } from "/guidance/request-gate.mjs";
import { hasUnintegratedAcceptedContributions } from "/guidance/context.mjs";

const i18n = window.RustKoreI18n;
if (!i18n) await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
const translations = window.RustKoreI18n;
const locale = () => translations.locale === "pt-BR" ? "pt-BR" : "en";
const copy = (value, lang = locale()) => value?.[lang] ?? value?.en ?? "";
const labels = {
	 en: { open: "Knowledge and help", close: "Close help", search: "Search help", searchPlaceholder: "Try “heartbeat” or “lease”", categories: "Topics", results: "Matching topics", empty: "No topics match. Try another term.", back: "Back to results", copy: "Copy example", copied: "Copied", copyError: "Could not copy. Select and copy the text.", why: "About this", steps: "What to do", example: "Example", issues: "Common problems", related: "Related topics", references: "Sources checked", area: "Open related area", permalink: "Copy topic link", sourceNote: "Operational details were checked against the linked platform source. Client setup was checked against the linked official documentation; instructions are not a live connection test.", title: "Knowledge and help", intro: "Short answers for the work in this platform.", situation: "For your current page", loading: "Loading topic…", loadError: "This topic could not be loaded.", retry: "Retry", shortHelp: "Quick help", learnMore: "Open full topic", errorDetail: "Details", visitor: "You are browsing as a visitor. Sign in to see collaborator-specific reservations, submissions, and credentials.", collaborator: "Signed in as a collaborator.", noCredential: "No active MCP credential is listed. The app has not checked an agent connection.", credential: "An active MCP credential is listed; client connection has not been verified here.", reservation: "The account view lists an active reservation. This does not prove an agent is working now.", pending: "The account view lists a submission awaiting review.", approved: "The account view lists approved work that has not yet been recorded as integrated.", contextUnknown: "Account activity could not be confirmed; unavailable data is not evidence that there is no activity.", activityUnknown: "Reservation and submission details are unavailable, so this view cannot confirm whether either is present.", integrationUnknown: "Integration status could not be confirmed, so this view cannot say whether approved work remains unintegrated.", contextLoading: "Checking the existing account session…" },
	"pt-BR": { open: "Conhecimento e ajuda", close: "Fechar ajuda", search: "Pesquisar ajuda", searchPlaceholder: "Tente “heartbeat” ou “reserva”", categories: "Assuntos", results: "Assuntos encontrados", empty: "Nenhum assunto corresponde. Tente outro termo.", back: "Voltar aos assuntos", copy: "Copiar exemplo", copied: "Copiado", copyError: "Não foi possível copiar. Selecione e copie o texto.", why: "Sobre o assunto", steps: "O que fazer", example: "Exemplo", issues: "Problemas comuns", related: "Assuntos relacionados", references: "Fontes consultadas", area: "Abrir área relacionada", permalink: "Copiar link do assunto", sourceNote: "Os detalhes operacionais foram conferidos na fonte da plataforma. As instruções dos clientes foram conferidas na documentação oficial indicada; isso não comprova uma conexão real.", title: "Conhecimento e ajuda", intro: "Explicações breves para as atividades da plataforma.", situation: "Para a página atual", loading: "Carregando assunto…", loadError: "Não foi possível carregar este assunto.", retry: "Tentar novamente", shortHelp: "Ajuda rápida", learnMore: "Abrir assunto completo", errorDetail: "Detalhes", visitor: "Você está navegando como visitante. Entre para consultar reservas, submissões e credenciais da conta.", collaborator: "Sessão de colaborador autenticada.", noCredential: "Nenhuma credencial MCP ativa consta na conta. O app não verificou a conexão de um agente.", credential: "Há uma credencial MCP ativa; a conexão do cliente não foi verificada aqui.", reservation: "A conta lista uma reserva ativa. Isso não comprova que um agente esteja trabalhando agora.", pending: "A conta lista uma submissão aguardando revisão.", approved: "A conta lista trabalho aprovado que ainda não foi registrado como integrado.", contextUnknown: "Não foi possível confirmar a atividade da conta; dados indisponíveis não comprovam ausência de atividade.", activityUnknown: "Os detalhes de reservas e submissões não estão disponíveis; esta tela não consegue confirmar se há alguma.", integrationUnknown: "Não foi possível confirmar o estado da integração; esta tela não pode afirmar se há trabalho aprovado ainda não integrado.", contextLoading: "Consultando a sessão de conta já disponível…" },
};
let text = labels[locale()];
let selectedCategory = "";
let selectedTopic = "";
let selectedClientTopic = "";
let previousTopics = [];
let returnFocus = null;
let guidanceContextStatus = "loading";
let guidanceContextSession = null;
let guidanceUnintegratedAccepted = null;
let guidanceContextLoads = 0;
let guidanceContextLogin = "";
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
	if (selectedClientTopic) void showTopic(selectedClientTopic, document.querySelector("[data-guidance-client-content]"));
	for (const hint of document.querySelectorAll("details[data-guidance-hint][open]")) void renderShortHelp(hint.dataset.guidanceHint, hint.querySelector(".guidance-hint-content"));
}

function openPanel(topicId = "") {
	if (!dialog.open) {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialog.showModal();
		search.focus();
	}
	if (topicId && getTopic(topicId)) void showTopic(topicId, topicView);
	else if (selectedTopic && getTopic(selectedTopic)) void showTopic(selectedTopic, topicView);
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
	// Search and navigation changes invalidate pending loads before rendering results.
	targetLoads.get(topicView)?.invalidate();
	const matches = searchArticles(search.value, selectedCategory);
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
	const accountRoot = document.querySelector("#account");
	const account = accountRoot && !accountRoot.hidden ? accountRoot : guidanceContextStatus === "ready" ? guidanceContextSession : null;
	const admin = document.querySelector("#administration:not([hidden])");
	const accountState = accountRoot?.dataset.guidanceContextStatus || guidanceContextStatus;
	const path = location.pathname;
	const messages = [];
	if (accountState === "visitor" || (login && !login.hidden && accountState !== "loading")) { messages.push(text.visitor); picks.push("account.github"); }
	else if (accountState === "loading") messages.push(text.contextLoading);
	else if (accountState === "unavailable") messages.push(text.contextUnknown);
	else if (account) {
		messages.push(text.collaborator);
		const personal = guidanceContextSession?.personal;
		const credentials = Number(accountRoot?.dataset.guidanceActiveCredentialCount ?? personal?.activeCredentials ?? 0);
		if (credentials) { messages.push(text.credential); picks.push("account.credentials", "connection.verify"); }
		else { messages.push(text.noCredential); picks.push("account.credentials"); }
		const reservations = personal?.reservationsList;
		const submissions = personal?.submissionsList;
		const listsAvailable = Array.isArray(reservations) && Array.isArray(submissions) || accountRoot?.dataset.guidanceListsAvailable === "true";
		if (listsAvailable) {
			if (reservations?.length || document.querySelector("#personal-reservations > li:not(.empty-state)")) { messages.push(text.reservation); picks.push("tasks.reservations"); }
			if (submissions?.some(item => item.status === "pending") || document.querySelector('#personal-submissions > li[data-guidance-status="pending"]')) { messages.push(text.pending); picks.push("tasks.submission"); }
			if (guidanceUnintegratedAccepted === true) { messages.push(text.approved); picks.push("pipeline.states"); }
			else if (guidanceUnintegratedAccepted === null) messages.push(text.integrationUnknown);
		} else messages.push(text.activityUnknown);
	}
	if (admin) picks.push("admin.operations");
	if (path.includes("roadmap")) picks.push("roadmap.reading");
	else if (path.includes("architecture")) picks.push("architecture.c4", "architecture.decisions");
	else if (!account && !admin && !picks.length) picks.push("project.overview", "tasks.lifecycle");
	const unique = [...new Set(picks)];
	for (const message of messages) situationSection.append(el("p", "guidance-situation-copy", message));
	if (!unique.length && !messages.length) { situationSection.hidden = true; return; }
	situationSection.hidden = false;
	for (const id of unique.slice(0, 3)) {
		const article = getTopic(id);
		if (article) situationSection.append(makeLinkButton(copy(article.title), id, "guidance-situation-button"));
	}
}

async function updateGuidanceAccountContext(status, session) {
	const login = status === "ready" && session?.authenticated ? session.githubLogin : "";
	if (status === guidanceContextStatus && login === guidanceContextLogin && (status !== "ready" || guidanceContextSession === session)) { renderSituation(); return; }
	guidanceContextStatus = status;
	guidanceContextSession = status === "ready" ? session : null;
	guidanceContextLogin = login;
	guidanceUnintegratedAccepted = status === "ready" ? null : false;
	const requestId = ++guidanceContextLoads;
	if (status === "ready" && session?.authenticated) {
		try {
			const params = new URLSearchParams({ contributor: session.githubLogin, status: "accepted", limit: "1" });
			const result = await window.RustKoreUI.request(`/api/contributions?${params}`);
			if (!Array.isArray(result.items)) throw new Error("Contribution response did not include an item list");
			if (requestId === guidanceContextLoads) guidanceUnintegratedAccepted = hasUnintegratedAcceptedContributions(result.items);
		} catch {
			if (requestId === guidanceContextLoads) guidanceUnintegratedAccepted = null;
		}
	}
	if (requestId === guidanceContextLoads) renderSituation();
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
	for (const value of values) { const item = el("li", ""); appendRichText(item, value); list.append(item); }
	container.append(list);
}

function appendRichText(container, value) {
	const source = String(value ?? "");
	const pattern = /`([^`]+)`/g;
	let start = 0;
	for (const match of source.matchAll(pattern)) {
		if (match.index > start) container.append(document.createTextNode(source.slice(start, match.index)));
		container.append(el("code", "guidance-inline-code", match[1]));
		start = match.index + match[0].length;
	}
	if (start < source.length) container.append(document.createTextNode(source.slice(start)));
}

function section(container, heading, content, className = "") {
	if (!content) return null;
	const block = el("section", `guidance-topic-section ${className}`.trim());
	block.append(el("h3", "guidance-subheading", heading));
	if (Array.isArray(content)) appendList(block, content);
	else { const paragraph = el("p", ""); appendRichText(paragraph, content); block.append(paragraph); }
	container.append(block);
	return block;
}

async function showTopic(id, target) {
	if (target === topicView) selectedTopic = id;
	let gate = targetLoads.get(target);
	if (!gate) { gate = createRequestGate(); targetLoads.set(target, gate); }
	if (target === topicView) {
		resultsSection.hidden = true;
		situationSection.hidden = true;
		target.hidden = false;
		backButton.hidden = false;
		backButton.disabled = false;
	}
	target.setAttribute("aria-busy", "true");
	target.replaceChildren(el("p", "guidance-loading", text.loading));
	await gate.run(() => topicData(id), ({ article, topic }) => {
		const lang = locale();
		target.replaceChildren();
		if (target === topicView) situationSection.hidden = true;
		const head = el("header", "guidance-topic-header");
		const category = el("span", "guidance-topic-category", copy(categories[article.group]));
		const topicHeading = el("h2", "", copy(article.title));
		topicHeading.tabIndex = -1;
		head.append(category, topicHeading, el("p", "", copy(article.summary)));
		const actions = el("div", "guidance-topic-actions");
		if (target === topicView) { backButton.hidden = false; backButton.disabled = false; }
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
		if (target === topicView) { selectedTopic = id; resultsSection.hidden = true; target.hidden = false; topicHeading.focus({ preventScroll: true }); }
		target.removeAttribute("aria-busy");
	}, (error) => {
		target.replaceChildren();
		const alert = el("div", "guidance-error"); alert.setAttribute("role", "alert");
		alert.append(el("p", "", text.loadError));
		const detail = error instanceof Error && error.message ? error.message : "";
		if (detail) { const details = el("details", "guidance-error-detail"); details.append(el("summary", "", text.errorDetail), el("code", "", detail)); alert.append(details); }
		const retry = el("button", "button button-quiet button-small", text.retry); retry.type = "button"; retry.dataset.guidanceRetry = id;
		const back = el("button", "guidance-text-button", text.back); back.type = "button"; back.dataset.guidanceResults = "true";
		alert.append(retry, back); target.append(alert); target.removeAttribute("aria-busy");
	});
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
	const placements = [
		["#task-form [name=priority]", "tasks.priority"], ["#task-form [name=complexity]", "tasks.complexity"], ["#task-form [data-dependency-picker]", "tasks.dependencies"], ["#task-form [name=description]", "tasks.creation"], ["#task-form [name=acceptanceCriteria]", "tasks.acceptance"],
		["#priority-filter", "tasks.priority"], ["#complexity-filter", "tasks.complexity"], ["#dependencies-filter", "tasks.dependencies"],
		["#token-form [name=scope]", "account.scopes"], ["#filter-state", "roadmap.states"], ["#relationship-view", "architecture.relationships"], ["#decision-class-filter", "architecture.classes"],
	];
	for (const [selector, id] of placements) {
		const field = document.querySelector(selector);
		if (!field || !getTopic(id) || field.parentElement.querySelector(`details[data-guidance-hint="${id}"]`)) continue;
		const details = el("details", "guidance-hint"); details.dataset.guidanceHint = id;
		const summary = el("summary", "guidance-hint-trigger", "?"); summary.setAttribute("aria-label", locale() === "pt-BR" ? "Ajuda rápida" : "Quick help");
		const content = el("div", "guidance-hint-content");
		details.append(summary, content);
		field.insertAdjacentElement("afterend", details);
		details.addEventListener("toggle", () => { if (details.open) void renderShortHelp(id, content); });
	}
}

async function renderShortHelp(id, target) {
	let gate = targetLoads.get(target);
	if (!gate) { gate = createRequestGate(); targetLoads.set(target, gate); }
	target.setAttribute("aria-busy", "true"); target.replaceChildren(el("span", "guidance-loading", text.loading));
	await gate.run(() => topicData(id), ({ article }) => {
		target.replaceChildren(el("p", "", copy(article.summary)));
		const link = el("button", "guidance-text-button", text.learnMore); link.type = "button"; link.dataset.guidanceOpen = id; target.append(link);
		target.removeAttribute("aria-busy");
	}, () => {
		target.replaceChildren(el("p", "guidance-error", text.loadError));
		const retry = el("button", "guidance-text-button", text.retry); retry.type = "button"; retry.dataset.guidanceHintRetry = id; target.append(retry); target.removeAttribute("aria-busy");
	});
}

function focusRouteDestination(destination) {
	if (destination.origin !== location.origin || destination.pathname !== location.pathname || !destination.hash) return;
	const hash = decodeURIComponent(destination.hash.slice(1));
	const node = document.getElementById(hash);
	if (!node) return;
	window.setTimeout(() => {
		if (!node.isConnected) return;
		if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
		node.focus({ preventScroll: true });
	}, 0);
}

document.addEventListener("click", async (event) => {
	const target = event.target instanceof Element ? findGuidanceActionTarget(event.target) : null;
	if (!target) return;
	if (target.hasAttribute("data-guidance-route")) {
		const destination = new URL(target.href, location.href);
		closeHelpForInternalRoute(destination, new URL(location.href), { close: closePanel, focus: focusRouteDestination });
		return;
	}
	if (target.dataset.guidanceResults) { selectedTopic = ""; previousTopics = []; renderResults(); return; }
	if (target.dataset.guidanceRetry) { void showTopic(target.dataset.guidanceRetry, findGuidanceTopicContainer(target, topicView)); return; }
	if (target.dataset.guidanceHintRetry) { void renderShortHelp(target.dataset.guidanceHintRetry, target.parentElement); return; }
	if (target.dataset.guidanceCategory !== undefined) { selectedCategory = target.dataset.guidanceCategory; selectedTopic = ""; renderResults(); return; }
	if (target.dataset.guidanceClientTopic) {
		selectedClientTopic = target.dataset.guidanceClientTopic;
		for (const button of document.querySelectorAll("[data-guidance-client-topic]")) button.setAttribute("aria-pressed", String(button === target));
		void showTopic(selectedClientTopic, document.querySelector("[data-guidance-client-content]")); return;
	}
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
window.addEventListener("rustkore:accountcontextchange", (event) => {
	const { status = "unavailable", session = null } = event.detail || {};
	void updateGuidanceAccountContext(status, session);
});

buildPanelTrigger();
installLocalizedInlineHelp();
refreshLabels();
if (!document.querySelector("#account")) {
	window.RustKoreUI.getSession().then(session => updateGuidanceAccountContext(session ? "ready" : "visitor", session));
}
const requestedTopic = new URL(location.href).searchParams.get("help");
if (requestedTopic && getTopic(requestedTopic)) openPanel(requestedTopic);
