import { closeHelpForInternalRoute, createRequestGate, findGuidanceActionTarget, findGuidanceTopicContainer } from "/guidance/request-gate.mjs";
import { hasUnintegratedAcceptedContributions } from "/guidance/context.mjs";

const i18n = window.RustKoreI18n;
if (!i18n) await new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
const translations = window.RustKoreI18n;
const locale = () => translations.locale === "pt-BR" ? "pt-BR" : "en";
const copy = (value, lang = locale()) => String(value?.[lang] ?? value?.en ?? "").replaceAll("https://rustkore.dev/mcp", new URL("/mcp", location.origin).href);
const labels = {
	 en: { open: "Knowledge and help", close: "Close help", search: "Search help", searchPlaceholder: "Try “heartbeat” or “lease”", categories: "Topics", results: "Matching topics", empty: "No topics match. Try another term.", back: "Back to results", copy: "Copy example", copied: "Copied", copyError: "Could not copy. Select and copy the text.", why: "About this", steps: "What to do", example: "Example", issues: "Common problems", related: "Related topics", references: "Sources checked", area: "Open related area", permalink: "Copy topic link", sourceNote: "Operational details were checked against the linked platform source. Client setup was checked against the linked official documentation; instructions are not a live connection test.", title: "Knowledge and help", intro: "Short answers for the work in this platform.", situation: "For your current page", loading: "Loading topic…", loadError: "This topic could not be loaded.", catalogLoadError: "Help topics are temporarily unavailable. Try again or reload the page.", retry: "Retry", shortHelp: "Quick help", learnMore: "Open full topic", errorDetail: "Details", visitor: "You are browsing as a visitor. Sign in to see collaborator-specific reservations, submissions, and credentials.", collaborator: "Signed in as a collaborator.", noCredential: "No active MCP credential is listed. The app has not checked an agent connection.", credential: "An active MCP credential is listed; client connection has not been verified here.", reservation: "The account view lists an active reservation. This does not prove an agent is working now.", pending: "The account view lists a submission awaiting review.", approved: "The account view lists approved work that has not yet been recorded as integrated.", contextUnknown: "Account activity could not be confirmed; unavailable data is not evidence that there is no activity.", activityUnknown: "Reservation and submission details are unavailable, so this view cannot confirm whether either is present.", integrationUnknown: "Integration status could not be confirmed, so this view cannot say whether approved work remains unintegrated.", contextLoading: "Checking the existing account session…" },
	"pt-BR": { open: "Conhecimento e ajuda", close: "Fechar ajuda", search: "Pesquisar ajuda", searchPlaceholder: "Tente “heartbeat” ou “reserva”", categories: "Assuntos", results: "Assuntos encontrados", empty: "Nenhum assunto corresponde. Tente outro termo.", back: "Voltar aos assuntos", copy: "Copiar exemplo", copied: "Copiado", copyError: "Não foi possível copiar. Selecione e copie o texto.", why: "Sobre o assunto", steps: "O que fazer", example: "Exemplo", issues: "Problemas comuns", related: "Assuntos relacionados", references: "Fontes consultadas", area: "Abrir área relacionada", permalink: "Copiar link do assunto", sourceNote: "Os detalhes operacionais foram conferidos na fonte da plataforma. As instruções dos clientes foram conferidas na documentação oficial indicada; isso não comprova uma conexão real.", title: "Conhecimento e ajuda", intro: "Explicações breves para as atividades da plataforma.", situation: "Para a página atual", loading: "Carregando assunto…", loadError: "Não foi possível carregar este assunto.", catalogLoadError: "Os assuntos de ajuda estão temporariamente indisponíveis. Tente novamente ou recarregue a página.", retry: "Tentar novamente", shortHelp: "Ajuda rápida", learnMore: "Abrir assunto completo", errorDetail: "Detalhes", visitor: "Você está navegando como visitante. Entre para consultar reservas, submissões e credenciais da conta.", collaborator: "Sessão de colaborador autenticada.", noCredential: "Nenhuma credencial MCP ativa consta na conta. O app não verificou a conexão de um agente.", credential: "Há uma credencial MCP ativa; a conexão do cliente não foi verificada aqui.", reservation: "A conta lista uma reserva ativa. Isso não comprova que um agente esteja trabalhando agora.", pending: "A conta lista uma submissão aguardando revisão.", approved: "A conta lista trabalho aprovado que ainda não foi registrado como integrado.", contextUnknown: "Não foi possível confirmar a atividade da conta; dados indisponíveis não comprovam ausência de atividade.", activityUnknown: "Os detalhes de reservas e submissões não estão disponíveis; esta tela não consegue confirmar se há alguma.", integrationUnknown: "Não foi possível confirmar o estado da integração; esta tela não pode afirmar se há trabalho aprovado ainda não integrado.", contextLoading: "Consultando a sessão de conta já disponível…" },
};
let text = labels[locale()];
let articles = [];
let byId = new Map();
let categories = {};
let domainLoaders = {};
let searchArticles = () => [];
let catalogStatus = "loading";
let catalogError = null;
let catalogLoadPromise = null;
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
let generatedFieldId = 0;
let skipPanelFocusRestore = false;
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
const search = el("input", "guidance-search"); search.type = "search"; search.name = "guidanceSearch"; search.placeholder = text.searchPlaceholder; search.autocomplete = "off"; search.setAttribute("aria-label", text.search);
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
	for (const details of document.querySelectorAll("details[data-guidance-inline][open]")) void renderInlineStep(details.dataset.guidanceInline, details.querySelector("[data-guidance-content]"));
	if (selectedClientTopic) void renderInlineStep(selectedClientTopic, document.querySelector("[data-guidance-client-content]"));
	for (const hint of document.querySelectorAll("details[data-guidance-hint][open]")) void renderShortHelp(hint.dataset.guidanceHint, hint.querySelector(".guidance-hint-content"));
	for (const hint of document.querySelectorAll("details[data-guidance-hint] > summary")) {
		hint.setAttribute("aria-label", text.shortHelp);
		hint.title = text.shortHelp;
	}
}

function openPanel(topicId = "") {
	document.querySelectorAll(".account-menu[open]").forEach((menu) => { menu.open = false; });
	if (dialog.open) syncPanelMode();
	if (!dialog.open) {
		returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const docked = canDockPanel();
		document.body.classList.toggle("guidance-docked-open", docked);
		// Keep the panel in the top layer so sticky section navigation cannot cover its controls.
		dialog.showModal();
		search.focus();
	}
	if (topicId && getTopic(topicId)) void showTopic(topicId, topicView);
	else if (selectedTopic && getTopic(selectedTopic)) void showTopic(selectedTopic, topicView);
	else renderResults();
}

function hasOtherModalDialog() {
	return [...document.querySelectorAll("dialog[open]")].some(candidate => candidate !== dialog && candidate.matches(":modal"));
}

function canDockPanel() {
	return window.matchMedia("(min-width: 1440px)").matches && !hasOtherModalDialog();
}

function closePanel() {
	if (dialog.open) dialog.close();
	document.body.classList.remove("guidance-docked-open");
}

function syncPanelMode() {
	if (!dialog.open) return;
	const docked = canDockPanel();
	if (dialog.matches(":modal") === !docked) return;
	const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	skipPanelFocusRestore = true;
	dialog.close();
	document.body.classList.toggle("guidance-docked-open", docked);
	dialog.showModal();
	if (active?.isConnected) active.focus({ preventScroll: true });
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
	if (catalogStatus !== "ready") {
		resultsList.replaceChildren();
		if (catalogStatus === "loading") resultsList.append(el("li", "guidance-loading", text.loading));
		else {
			const item = el("li", "guidance-error"), alert = el("div", "");
			alert.setAttribute("role", "alert");
			alert.append(el("p", "", text.catalogLoadError));
			if (catalogError instanceof Error && catalogError.message) {
				const details = el("details", "guidance-error-detail");
				details.append(el("summary", "", text.errorDetail), el("code", "", catalogError.message));
				alert.append(details);
			}
			const retry = el("button", "button button-quiet button-small", text.retry);
			retry.type = "button";
			retry.dataset.guidanceCatalogRetry = "true";
			alert.append(retry);
			item.append(alert);
			resultsList.append(item);
		}
		resultsSection.hidden = false;
		situationSection.hidden = false;
		topicView.hidden = true;
		backButton.hidden = true;
		renderSituation();
		return;
	}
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

async function loadCatalog() {
	if (catalogStatus === "ready") return true;
	if (catalogLoadPromise) return catalogLoadPromise;
	catalogStatus = "loading";
	catalogError = null;
	catalogLoadPromise = import("/guidance/catalog.mjs").then((catalog) => {
		({ articles, byId, categories, domainLoaders, searchArticles } = catalog);
		catalogStatus = "ready";
		installLocalizedInlineHelp();
		refreshLabels();
		return true;
	}).catch((error) => {
		catalogStatus = "error";
		catalogError = error;
		if (dialog.open) renderResults();
		return false;
	}).finally(() => { catalogLoadPromise = null; });
	return catalogLoadPromise;
}

function renderSituation() {
	situationSection.replaceChildren(situationTitle);
	const activityPicks = [];
	const pagePicks = [];
	const accountPicks = [];
	const authPicks = [];
	const login = document.querySelector("#login-link");
	const accountRoot = document.querySelector("#account");
	const account = accountRoot && !accountRoot.hidden ? accountRoot : guidanceContextStatus === "ready" ? guidanceContextSession : null;
	const admin = document.querySelector("#administration:not([hidden])");
	const accountState = accountRoot?.dataset.guidanceContextStatus || guidanceContextStatus;
	const path = location.pathname;
	const area = location.hash.replace(/^#/, "").split("/")[0];
	const messages = [];
	if (accountState === "loading") messages.push(text.contextLoading);
	else if (accountState === "unavailable") messages.push(text.contextUnknown);
	else if (accountState === "visitor" || (login && !login.hidden && accountState !== "ready")) {
		messages.push(text.visitor); authPicks.push("account.github");
	} else if (account) {
		messages.push(text.collaborator);
		const personal = guidanceContextSession?.personal;
		const credentials = Number(accountRoot?.dataset.guidanceActiveCredentialCount ?? personal?.activeCredentials ?? 0);
		if (credentials) { messages.push(text.credential); accountPicks.push("account.credentials", "connection.verify"); }
		else { messages.push(text.noCredential); accountPicks.push("account.credentials"); }
		const reservations = personal?.reservationsList;
		const submissions = personal?.submissionsList;
		const listsAvailable = Array.isArray(reservations) && Array.isArray(submissions) || accountRoot?.dataset.guidanceListsAvailable === "true";
		if (listsAvailable) {
			if (reservations?.length || document.querySelector("#personal-reservations > li:not(.empty-state)")) { messages.push(text.reservation); activityPicks.push("tasks.reservations"); }
			if (submissions?.some(item => item.status === "pending") || document.querySelector('#personal-submissions > li[data-guidance-status="pending"]')) { messages.push(text.pending); activityPicks.push("tasks.submission"); }
			if (guidanceUnintegratedAccepted === true) { messages.push(text.approved); activityPicks.push("pipeline.states"); }
			else if (guidanceUnintegratedAccepted === null) messages.push(text.integrationUnknown);
		} else messages.push(text.activityUnknown);
	} else if (accountState === "ready") messages.push(text.contextUnknown);
	if (path.includes("roadmap")) pagePicks.push("roadmap.reading");
	else if (path.includes("architecture")) pagePicks.push("architecture.c4", "architecture.decisions");
	else if (area === "tasks" || area.startsWith("task/")) pagePicks.push("tasks.lifecycle");
	else if (area === "pipeline") pagePicks.push("pipeline.states", "tasks.submission");
	else if (area === "contributors") pagePicks.push("contributors.metrics");
	else if (area === "account") pagePicks.push("account.credentials", "account.scopes");
	else if (area === "administration") pagePicks.push("admin.operations");
	else if (area === "get-started") pagePicks.push("project.overview", "connection.verify");
	else if (admin) pagePicks.push("admin.operations");
	else pagePicks.push("project.overview", "tasks.lifecycle");
	const unique = [...new Set([...activityPicks, ...pagePicks, ...accountPicks, ...authPicks])];
	if (!unique.length && !messages.length) { situationSection.hidden = true; return; }
	situationSection.hidden = false;
	for (const message of messages) situationSection.append(el("p", "guidance-situation-copy", message));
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
	let article = getTopic(id);
	if (!article && await loadCatalog()) article = getTopic(id);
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
				else if (source.href.startsWith("#")) {
					const helpUrl = new URL(location.href);
					helpUrl.searchParams.set("help", source.href.slice(1));
					sourceLink.href = `${helpUrl.pathname}${helpUrl.search}${helpUrl.hash}`;
				}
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

async function renderInlineStep(id, target) {
	if (!target) return;
	let gate = targetLoads.get(target);
	if (!gate) { gate = createRequestGate(); targetLoads.set(target, gate); }
	target.setAttribute("aria-busy", "true");
	target.replaceChildren(el("p", "guidance-loading", text.loading));
	await gate.run(() => topicData(id), ({ article, topic }) => {
		target.replaceChildren();
		const summary = el("p", "guidance-step-summary", copy(article.summary));
		target.append(summary);
		const steps = topic.steps?.[locale()] ?? topic.steps?.en;
		if (Array.isArray(steps) && steps.length) {
			const heading = el("h3", "guidance-subheading", text.steps);
			target.append(heading);
			appendList(target, steps);
		} else if (typeof steps === "string" && steps) {
			target.append(el("h3", "guidance-subheading", text.steps));
			const paragraph = el("p", "guidance-step-summary", steps);
			target.append(paragraph);
		}
		if (topic.example) {
			const code = el("pre", "guidance-example guidance-step-example"); code.append(el("code", "", copy(topic.example))); target.append(code);
			const copyButton = el("button", "button button-quiet button-small guidance-copy-button", copy(topic.copyLabel) || text.copy); copyButton.type = "button"; copyButton.dataset.guidanceCopy = id; target.append(copyButton);
		}
		const learnMore = makeLinkButton(text.learnMore, id, "guidance-text-button guidance-step-learn-more"); target.append(learnMore);
		target.removeAttribute("aria-busy");
	}, (error) => {
		target.replaceChildren();
		const alert = el("div", "guidance-error"); alert.setAttribute("role", "alert");
		alert.append(el("p", "", text.loadError));
		const retry = el("button", "guidance-text-button", text.retry); retry.type = "button"; retry.dataset.guidanceRetry = id; alert.append(retry);
		target.append(alert); target.removeAttribute("aria-busy");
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
	const existing = document.querySelector("#guidance-open");
	if (existing) {
		existing.setAttribute("aria-label", text.open); existing.title = text.open;
		const label = existing.querySelector("[data-guidance-open-label]");
		if (label) label.textContent = locale() === "pt-BR" ? "Ajuda" : "Help";
		if (!existing.dataset.guidanceBound) { existing.dataset.guidanceBound = "true"; existing.addEventListener("click", () => openPanel()); }
		return;
	}
	if (!actions) return;
	const button = el("button", "guidance-open-button");
	button.id = "guidance-open"; button.type = "button"; button.setAttribute("aria-label", text.open); button.title = text.open;
	const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"); icon.setAttribute("viewBox", "0 0 24 24"); icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
	const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle"); circle.setAttribute("cx", "12"); circle.setAttribute("cy", "12"); circle.setAttribute("r", "9");
	const question = document.createElementNS("http://www.w3.org/2000/svg", "path"); question.setAttribute("d", "M9.6 9a2.45 2.45 0 1 1 4.35 1.55c-.72.85-1.95 1.25-1.95 2.95");
	const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle"); dot.setAttribute("cx", "12"); dot.setAttribute("cy", "17"); dot.setAttribute("r", ".7");
	icon.append(circle, question, dot);
	const label = el("span", "", locale() === "pt-BR" ? "Ajuda" : "Help"); label.dataset.guidanceOpenLabel = "true";
	button.append(icon, label);
	button.dataset.guidanceBound = "true";
	button.addEventListener("click", () => openPanel());
	// Keep Help in the same predictable utility position after language and account controls.
	actions.append(button);
}

function installLocalizedInlineHelp() {
	for (const details of document.querySelectorAll("details[data-guidance-inline]")) {
		if (details.dataset.guidanceWired) continue;
		details.dataset.guidanceWired = "true";
		details.addEventListener("toggle", () => { if (details.open) void renderInlineStep(details.dataset.guidanceInline, details.querySelector("[data-guidance-content]")); });
	}
	const placements = [
		["#task-form [name=priority], .task-edit-form [name=priority]", "tasks.priority"], ["#task-form [name=complexity], .task-edit-form [name=complexity]", "tasks.complexity"], ["#task-form [data-dependency-picker], .task-edit-form [data-dependency-picker]", "tasks.dependencies"], ["#task-form [name=description], .task-edit-form [name=description]", "tasks.creation"], ["#task-form [name=acceptanceCriteria], .task-edit-form [name=acceptanceCriteria]", "tasks.acceptance"],
		["#priority-filter", "tasks.priority"], ["#complexity-filter", "tasks.complexity"], ["#dependencies-filter", "tasks.dependencies"],
		["#token-form [name=scope]", "account.scopes"], ["#filter-state", "roadmap.states"], ["#relationship-view", "architecture.relationships"], ["#decision-class-filter", "architecture.classes"],
	];
	for (const [selector, id] of placements) {
		for (const field of document.querySelectorAll(selector)) {
			if (field.closest(".guidance-field")?.querySelector(`details[data-guidance-hint="${id}"]`)) continue;
			const wrappingLabel = field.closest("label");
			let fieldContainer = field.closest(".admin-field-group");
			let labelNode = wrappingLabel?.querySelector(":scope > span:not(.field-help)") || fieldContainer?.querySelector(":scope > .admin-field-label") || field.closest(".guidance-field")?.querySelector(".guidance-field-label");
			if (wrappingLabel) {
				const originalAttributes = [...wrappingLabel.attributes];
				fieldContainer = el("div", `guidance-field ${wrappingLabel.className}`.trim());
				wrappingLabel.replaceWith(fieldContainer);
				for (const child of [...wrappingLabel.childNodes]) fieldContainer.append(child);
				labelNode = fieldContainer.querySelector(":scope > span:not(.field-help)");
				if (!labelNode) {
					const textNodes = [...fieldContainer.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
					const labelText = textNodes.map((node) => node.textContent.trim()).filter(Boolean).join(" ");
					for (const node of textNodes) node.remove();
					if (labelText) {
						labelNode = el("label", "guidance-field-label", labelText);
						for (const attribute of originalAttributes) {
							if (attribute.name !== "class" && attribute.name !== "for") labelNode.setAttribute(attribute.name, attribute.value);
						}
						if (!field.id) field.id = `guidance-field-${++generatedFieldId}`;
						labelNode.htmlFor = field.id;
						fieldContainer.insertBefore(labelNode, field);
					}
				}
			} else if (!fieldContainer) {
				fieldContainer = el("div", "guidance-field");
				const host = field.parentElement;
				host.insertBefore(fieldContainer, field);
				fieldContainer.append(field);
			}
			if (!fieldContainer || fieldContainer.querySelector(`details[data-guidance-hint="${id}"]`)) continue;
			if (labelNode && field.getAttribute("role") === "group") {
				if (!labelNode.id) labelNode.id = `guidance-label-${++generatedFieldId}`;
				field.setAttribute("aria-labelledby", labelNode.id);
			} else if (labelNode && labelNode.tagName !== "LABEL") {
				if (!field.id) field.id = `guidance-field-${++generatedFieldId}`;
				const explicitLabel = el("label", "guidance-field-label", labelNode.textContent);
				for (const attribute of labelNode.attributes) explicitLabel.setAttribute(attribute.name, attribute.value);
				explicitLabel.htmlFor = field.id;
				labelNode.replaceWith(explicitLabel); labelNode = explicitLabel;
			} else if (labelNode?.tagName === "LABEL") {
				if (!field.id) field.id = `guidance-field-${id.replace(/[^a-z0-9-]/gi, "-")}`;
				labelNode.htmlFor = field.id;
			}
			if (!labelNode && field.getAttribute("role") !== "group") continue;
			let heading = fieldContainer.querySelector(":scope > .guidance-field-heading");
			if (!heading) {
				heading = el("div", "guidance-field-heading");
				if (labelNode?.parentElement === fieldContainer) heading.append(labelNode);
				fieldContainer.prepend(heading);
			}
			if (labelNode?.classList.contains("sr-only")) {
				fieldContainer.classList.add("guidance-field--unlabelled");
				heading.classList.add("guidance-field-heading--overlay");
			}
			const details = el("details", "guidance-hint"); details.dataset.guidanceHint = id;
			const summary = el("summary", "guidance-hint-trigger"); summary.setAttribute("aria-label", text.shortHelp); summary.setAttribute("title", text.shortHelp);
			const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg"); icon.setAttribute("viewBox", "0 0 16 16"); icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
			const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm.65 10.2h-1.3v-1.3h1.3v1.3ZM8 3.8c1.45 0 2.43.86 2.43 2.1 0 .93-.51 1.45-1.29 2.07-.65.52-.87.8-.87 1.35v.2h-1.3v-.31c0-.98.4-1.48 1.17-2.1.65-.51.94-.79.94-1.28 0-.55-.44-.88-1.1-.88-.72 0-1.17.37-1.37 1.04l-1.23-.44C5.68 4.45 6.61 3.8 8 3.8Z"); icon.append(path); summary.append(icon);
			const content = el("div", "guidance-hint-content"); details.append(summary, content); heading.append(details);
			details.addEventListener("toggle", () => {
				if (details.open) { if (dialog.open) syncPanelMode(); placeInlineHint(details); void renderShortHelp(id, content); }
				else { details.classList.remove("guidance-hint--align-right", "guidance-hint--viewport"); targetLoads.get(content)?.invalidate(); }
			});
		}
	}
}

function placeInlineHint(details) {
	details.classList.remove("guidance-hint--align-right", "guidance-hint--viewport");
	if (window.matchMedia("(max-width: 900px)").matches) return;
	const trigger = details.querySelector(".guidance-hint-trigger");
	if (!trigger) return;
	const rect = trigger.getBoundingClientRect();
	const popupWidth = Math.min(352, window.innerWidth - 48);
	if (rect.left + popupWidth <= window.innerWidth - 16) return;
	if (rect.right - popupWidth >= 16) details.classList.add("guidance-hint--align-right");
	else details.classList.add("guidance-hint--viewport");
}

window.addEventListener("resize", () => {
	for (const details of document.querySelectorAll("details[data-guidance-hint][open]")) placeInlineHint(details);
});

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
	if (target.dataset.guidanceCatalogRetry) { void loadCatalog(); return; }
	if (target.dataset.guidanceRetry) { void showTopic(target.dataset.guidanceRetry, findGuidanceTopicContainer(target, topicView)); return; }
	if (target.dataset.guidanceHintRetry) { void renderShortHelp(target.dataset.guidanceHintRetry, target.parentElement); return; }
	if (target.dataset.guidanceCategory !== undefined) { selectedCategory = target.dataset.guidanceCategory; selectedTopic = ""; renderResults(); return; }
	if (target.dataset.guidanceClientTopic) {
		selectedClientTopic = target.dataset.guidanceClientTopic;
		for (const button of document.querySelectorAll("[data-guidance-client-topic]")) button.setAttribute("aria-pressed", String(button === target));
		void renderInlineStep(selectedClientTopic, document.querySelector("[data-guidance-client-content]")); return;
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
dialog.addEventListener("close", () => {
	if (skipPanelFocusRestore) { skipPanelFocusRestore = false; return; }
	document.body.classList.remove("guidance-docked-open");
	if (returnFocus?.isConnected) returnFocus.focus();
	returnFocus = null;
});
dialog.addEventListener("click", (event) => { if (event.target === dialog) closePanel(); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && dialog.open) closePanel(); });
window.addEventListener("rustkore:languagechange", refreshLabels);
window.addEventListener("resize", syncPanelMode, { passive: true });
window.addEventListener("rustkore:accountcontextchange", (event) => {
	const { status = "unavailable", session = null } = event.detail || {};
	void updateGuidanceAccountContext(status, session);
});

buildPanelTrigger();
installLocalizedInlineHelp();
let inlineHelpRefreshQueued = false;
new MutationObserver(() => {
	if (inlineHelpRefreshQueued) return;
	inlineHelpRefreshQueued = true;
	queueMicrotask(() => { inlineHelpRefreshQueued = false; installLocalizedInlineHelp(); });
}).observe(document.body, { childList: true, subtree: true });
refreshLabels();
const catalogReady = loadCatalog();
if (!document.querySelector("#account")) {
	window.RustKoreUI.getSessionContext().then(({ status, session }) => updateGuidanceAccountContext(status, session));
}
const requestedTopic = new URL(location.href).searchParams.get("help");
if (requestedTopic) {
	openPanel();
	void catalogReady.then((loaded) => { if (loaded && getTopic(requestedTopic)) void showTopic(requestedTopic, topicView); });
}
