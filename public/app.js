const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const ui = window.RustKoreUI, i18n = window.RustKoreI18n, t = (key, values) => i18n.t(key, values);
const el = (tag, className, value) => ui.el(tag, className ? { class: className } : {}, value);
const count = value => i18n.number(Number(value || 0));
const taskText = (field, value) => globalThis.RustKoreTaskI18n?.translate(field, value, i18n.locale) ?? value;
const STATE = { available: "state.available", blocked: "state.blocked", reserved: "state.reserved", in_review: "state.inReview", approved: "state.approved", integrated: "state.integrated" };
const COMPLEXITY = { small: "complexity.small", medium: "complexity.medium", large: "complexity.large", extra_large: "complexity.extraLarge" };
const AWARDS = { builder: "award.builder", reviewer: "award.reviewer", specialist: "award.specialist", architect: "award.architect", guardian: "award.guardian", maintainer: "award.maintainer" };
const ACTIVITY = { "task.claimed": "overview.reservedTask", "task.submitted": "overview.submittedContribution", "submission.accepted": "overview.approvedContribution", "submission.revalidated": "overview.approvedContribution", "submission.rejected": "overview.requestedChanges", "task.integrated": "overview.integratedContribution" };

function updateOnboardingNextAction(detail = {}) {
	const card = $("#onboarding-next"); if (!card) return;
	const { status, session } = detail, activeTokens = Number($("#account")?.dataset.guidanceActiveCredentialCount || 0);
	let step = "", title = "getStarted.nextExploreTitle", description = "getStarted.nextExploreDescription", action = "getStarted.nextExploreAction", href = "#tasks";
	if (status === "unavailable") { step = "signin"; title = "getStarted.nextSessionTitle"; description = "getStarted.nextSessionDescription"; action = "getStarted.nextSessionAction"; href = "/auth/github"; }
	else if (session?.authenticated && activeTokens === 0) { step = "credential"; title = "getStarted.nextCredentialTitle"; description = "getStarted.nextCredentialDescription"; action = "getStarted.nextCredentialAction"; href = "/#account"; }
	else if (session?.authenticated) { step = "client"; title = "getStarted.nextClientTitle"; description = "getStarted.nextClientDescription"; action = "getStarted.nextClientAction"; href = "#get-started"; }
	$("#onboarding-next-title").textContent = t(title); $("#onboarding-next-title").dataset.i18n = title;
	$("#onboarding-next-description").textContent = t(description); $("#onboarding-next-description").dataset.i18n = description;
	const link = $("#onboarding-next-link"); link.textContent = t(action); link.dataset.i18n = action; link.href = href;
	card.dataset.sessionState = session?.authenticated ? "authenticated" : status || "visitor";
	$$('[data-onboarding-step]').forEach(item => { if (step) item.setAttribute("aria-current", item.dataset.onboardingStep === step ? "step" : "false"); else item.removeAttribute("aria-current"); });
}
window.addEventListener("rustkore:accountcontextchange", event => {
	const detail = event.detail || {};
	updateOnboardingNextAction(detail);
	if (detail.retry) loadSession({ refresh: false }).catch(error => notice(error.message));
});

let displayedTask = null;
let taskReturnFocus = null;
let dashboard = null, csrf = "", account = null, catalog = [], catalogCursor = null, catalogRequest = 0, taskDetailRequest = 0, range = "90", refreshTimer = 0, refreshDelay = 60_000, lastFingerprint = "", lastCatalogQuery = "";
let rankingCursor = null, rankingItems = [], rankingQuery = "", activityCursor = null, activityStack = [], activityRequestSeq = 0, contributionCursor = null, contributionStack = [], contributionRequestSeq = 0, moduleSort = "module", moduleSortDirection = 1;
let taskDependencyPicker = null;
const taskDependencyDrafts = new Map();
const taskDependencyQueries = new Map();
let newlyIssuedCredential = null;
let discordRecoveryGeneration = 0, discordConnectRequestActive = false, discordPollingExhausted = false, discordRefreshActive = false, discordStatusTimer = null, discordIdleChecks = 0;

function notice(message) {
 ui.notice(message, $("#notice"));
}
function credentialScopeLabel(scope) {
 const key = ({ collaborate: "contributor", review: "review", maintain: "maintain", release: "release", admin: "admin" })[scope];
 return key ? t(`account.scope.${key}`) : String(scope || t("account.credentialScope"));
}
async function api(path, options = {}) {
 return ui.request(path, options, { csrfToken: csrf, csrfHeader: "x-csrf-token", includeOrigin: true });
}
const dateTime = seconds => seconds ? i18n.dateTime(seconds) : "—";
const shortDate = seconds => i18n.date(seconds, { month: "short", day: "numeric" });
const timeAgo = timestamp => i18n.relativeTime(timestamp);
function safeGitHubUrl(value) {
 try { const url = new URL(value); return url.protocol === "https:" && url.hostname === "github.com" ? url.href : null; } catch { return null; }
}
function safeAvatarUrl(value) {
 try { const url = new URL(value); return url.protocol === "https:" && url.hostname === "avatars.githubusercontent.com" ? url.href : null; } catch { return null; }
}
function setLink(link, href, label) { if (!href) return; link.href = href; link.textContent = label; link.target = "_blank"; link.rel = "noreferrer"; }
function statusLabel(state) { return i18n.status(state); }
function complexityLabel(state) { return i18n.t(COMPLEXITY[state] || "complexity.unassessed"); }
function contributionStatusLabel(state) { return state === "rejected" ? t("activity.changes") : statusLabel(state === "pending" ? "in_review" : state === "accepted" ? "approved" : state); }
function statusBadge(state) { return el("span", `status status-${state}`, statusLabel(state)); }
function updateMetrics(data) {
 const summary = data.summary || {}, total = Number(summary.total || 0), integrated = Number(summary.integrated || 0), percent = total ? Math.round(integrated / total * 100) : 0;
 $("#progress-percent").textContent = `${percent}%`;
 $("#progress-caption").textContent = t("overview.tasksIntegrated", { integrated: count(integrated), total: count(total) });
 $("#progress-bar").style.width = `${percent}%`;
 $(".progress-line").setAttribute("aria-valuenow", String(percent));
 $(".progress-line").removeAttribute("aria-busy");
 $("#contributor-summary").textContent = t("overview.contributors", { count: count(summary.contributors) });
 $("#metric-available").textContent = count(summary.available);
 $("#metric-blocked").textContent = count(summary.blocked);
 $("#metric-reserved").textContent = count(summary.reserved);
 $("#metric-review").textContent = count(summary.inReview);
 $("#metric-approved").textContent = count(summary.approved);
 $("#metric-integrated").textContent = count(summary.integrated);
 $("#community-stat-tasks").textContent = count(summary.total);
 $("#community-stat-integrated").textContent = count(summary.integrated);
 $("#community-stat-review").textContent = count(summary.inReview);
 $("#community-stat-reserved").textContent = count(summary.reserved);
 $("#community-stat-people").textContent = count(summary.contributors);
 $("#last-updated").textContent = t("common.updatedAt", { time: i18n.dateTime(data.lastUpdatedAt || Date.now() / 1000, { hour: "2-digit", minute: "2-digit" }) });
}
function renderModules(modules = []) {
 const selects = [$("#module-filter"), $("#ranking-module"), $("#activity-filters [name=module]"), $("#contribution-filters [name=module]")].filter(Boolean);
 const previous = selects.map(select => select.value);
 selects.forEach(select => select.replaceChildren(ui.option(t("tasks.allModules"), "")));
 modules.forEach(item => { const module = String(item.module); selects.forEach(select => select.add(ui.option(taskText("module", module), module))); });
 selects.forEach((select, index) => { select.value = modules.some(item => item.module === previous[index]) ? previous[index] : ""; });
}
function applyTaskStateQuickFilter(event) {
 const link = event.currentTarget, state = link.dataset.taskStateFilter;
 if (!state || !new Set(["blocked", "available", "reserved", "in_review", "approved", "integrated"]).has(state)) return;
 $("#status-filter").value = state;
 $("#availability-filter").value = "all";
 loadCatalog(true);
}
$$('[data-task-state-filter]').forEach(link => link.addEventListener("click", applyTaskStateQuickFilter));
function renderTaskMap(tasks = []) {
 const root = $("#task-map-view"); root.replaceChildren();
 if (!tasks.length) { root.append(el("p", "empty-state", dashboard?.summary?.total ? t("tasks.emptyFilters") : t("tasks.taskMapEmpty"))); return; }
 const groups = new Map();
 tasks.forEach(task => { const module = task.module || t("tasks.unassignedModule"); if (!groups.has(module)) groups.set(module, []); groups.get(module).push(task); });
 groups.forEach((items, module) => {
  const section = el("section", "map-module"), heading = el("div", "map-module-heading"); heading.append(el("h3", "", taskText("module", module)), el("span", "quiet-label", i18n.plural("overview.taskMapCount", items.length)));
  const grid = el("div", "task-map-grid");
  items.forEach(task => {
   const displayLabel = task.reference || task.publicReference || taskText("title", task.title) || task.id;
   const button = el("button", `task-cell state-${task.state}`, displayLabel); button.type = "button"; button.dataset.taskId = task.id;
   button.append(el("span", "task-cell-state-label", statusLabel(task.state)));
   const complexity = complexityLabel(task.complexity);
   button.title = `${taskText("title", task.title)} · ${statusLabel(task.state)} · ${complexity} · ${task.id}`;
   button.setAttribute("aria-label", t("tasks.mapItemAria", { id: task.id, title: taskText("title", task.title), module: taskText("module", module),state: statusLabel(task.state), complexity, priority: count(task.priority), dependencies: task.hasDependencies ? t("tasks.mapDependencies", { count: count(task.dependencyCount) }) : t("tasks.mapNoDependencies") }));
   button.addEventListener("click", () => navigateToTask(task.id)); grid.append(button);
  });
  section.append(heading, grid); root.append(section);
 });
}
function moduleRelationButton(name) {
 const button = el("button", "module-relation-name", name); button.type = "button";
 button.addEventListener("click", () => { $("#module-filter").value = name; loadCatalog(true); location.hash = "tasks"; }); return button;
}
function renderModuleMap(modules = [], relations = []) {
 const root = $("#project-map-groups");
 const model = globalThis.RustKoreProjectMap.renderProjectMap(root, modules, relations, selectModuleTasks, { t, plural: i18n.plural, number: i18n.number });
 const sorted = [...modules].sort((a, b) => String(a.module).localeCompare(String(b.module)));
 $("#map-count").textContent = modules.length ? `${i18n.plural("common.module", sorted.length)} · ${i18n.plural("common.prerequisite", model.edges.length)} · ${t("map.selectModule")}` : t("tasks.noRegisteredModules");
 renderModuleTable(modules, relations);
}
function renderModuleTable(modules = [], relations = []) {
 const rows = $("#module-rows"); if (!rows) return; rows.replaceChildren();
 const sorted = [...modules].sort((a, b) => { const av=moduleSort==="module"?String(a.module):Number(moduleSort==="integrated"?(a.integrated||0)/(a.total||1):(a.total||0)),bv=moduleSort==="module"?String(b.module):Number(moduleSort==="integrated"?(b.integrated||0)/(b.total||1):(b.total||0));return moduleSortDirection*(typeof av==="string"?av.localeCompare(String(bv)):av-Number(bv)); });
 if (!sorted.length) { const row = el("tr"), cell = el("td", "empty-state", t("tasks.noRegisteredModules")); cell.colSpan = 4; row.append(cell); rows.append(row); return; }
 sorted.forEach(module => {
  const total = Number(module.total || 0), integrated = Number(module.integrated || 0), percent = total ? Math.round(integrated / total * 100) : 0;
  const row = el("tr"), moduleCell = el("td"), name = moduleRelationButton(module.module), totalCell = el("td", "mono", count(total)), states = el("td", "module-table-states"), progressCell = el("td", "mono", `${count(integrated)} / ${count(total)} · ${percent}%`);
  moduleCell.append(name);
  [["available", module.available], ["blocked", module.blocked], ["reserved", module.reserved], ["in_review", module.inReview], ["approved", module.approved], ["integrated", module.integrated]].forEach(([key, value]) => { if (Number(value)) states.append(el("span", `state-chip state-${key}`, `${statusLabel(key)} ${count(value)}`)); });
  progressCell.setAttribute("aria-label", t("map.moduleProgressAria", { module: module.module, percent: count(percent), integrated: count(integrated), total: count(total) }));
  row.append(moduleCell,totalCell,states,progressCell); rows.append(row);
 });
}
function filteredTasks() {
 const module = $("#module-filter").value, state = $("#status-filter").value, complexity = $("#complexity-filter").value,
  priority = $("#priority-filter").value, assignee = $("#assignee-filter").value, dependencies = $("#dependencies-filter").value, availability = $("#availability-filter").value;
 return catalog.filter(task => (!module || task.module === module) && (!state || task.state === state) &&
  (!complexity || (complexity === "unassessed" ? !task.complexity : task.complexity === complexity)) &&
  (!priority || (priority === "high" ? task.priority >= 70 : priority === "medium" ? task.priority >= 40 && task.priority < 70 : task.priority < 40)) &&
  (!assignee || (assignee === "unassigned" ? !task.assignee : task.assignee === assignee)) &&
  (!dependencies || (dependencies === "none" ? !task.hasDependencies : dependencies === "waiting" ? task.state === "blocked" : task.hasDependencies)) &&
  (availability === "all" || !availability || (availability === "eligible" ? task.state === "available" : task.state === "blocked")));
}
function renderCatalog() {
	const visible = filteredTasks();
	const availabilityOrder = { available:0, blocked:1, reserved:2, in_review:3, approved:4, integrated:5 };
	visible.sort((a,b) => $("#task-sort").value === "priority"
		? Number(b.priority || 0)-Number(a.priority || 0) || availabilityOrder[a.state]-availabilityOrder[b.state] || a.id.localeCompare(b.id)
		: availabilityOrder[a.state]-availabilityOrder[b.state] || Number(b.priority || 0)-Number(a.priority || 0) || a.id.localeCompare(b.id));
	renderTaskMap(visible); renderTaskTable(visible);
 markTaskSelection();
 const total = Number(dashboard?.summary?.total || 0), more = Boolean(catalogCursor);
 $("#filter-note").textContent = t("tasks.showingLoaded", { loaded: count(visible.length), total: count(total) }) + (more ? t("tasks.moreAvailable") : "");
 $("#load-more").hidden = !more;
 const names = new Set(catalog.map(task => task.assignee).filter(Boolean));
 const select = $("#assignee-filter"), selected = select.value;
 names.forEach(name => { if (![...select.options].some(option => option.value === name)) select.add(ui.option(`@${name}`, name)); });
 if ([...select.options].some(option => option.value === selected)) select.value = selected;
}
function taskLinkButton(task) {
 const button = el("button", "task-title-button", taskText("title", task.title)); button.type = "button"; button.dataset.taskId = task.id; button.addEventListener("click", () => navigateToTask(task.id)); return button;
}
function markTaskSelection() {
 const selectedId = displayedTask?.id || "";
 $$(".task-cell[data-task-id], .task-title-button[data-task-id]").forEach(button => {
  const selected = Boolean(selectedId && button.dataset.taskId === selectedId);
  button.setAttribute("aria-current", String(selected));
  button.dataset.selected = String(selected);
 });
}
function renderTaskTable(tasks) {
 const rows = $("#task-rows"); rows.replaceChildren();
 if (!tasks.length) { const row = el("tr"), cell = el("td", "empty-state", t("tasks.emptyFilters")); cell.colSpan = 7; row.append(cell); rows.append(row); return; }
 tasks.forEach(task => {
  const row = el("tr"), title = el("td", "task-title-cell"), module = el("td", "module-tag", taskText("module", task.module)), state = el("td"), complexity = el("td", "complexity-label", complexityLabel(task.complexity)), priority = el("td", "priority", `P${String(task.priority).padStart(2, "0")}`), assignee = el("td", "assignee", task.assignee ? `@${task.assignee} · ${task.agentName || t("admin.dynamic.aiAgent")}` : t("tasks.unassigned")), deps = el("td", "task-dependencies-cell", task.hasDependencies ? t("tasks.taskDependencyCount", { count: count(task.dependencyCount) }) : t("tasks.none"));
  row.dataset.taskId = task.id;
  [module, state, complexity, priority, assignee, deps].forEach((cell, index) => cell.dataset.label = ["tasks.moduleDescription", "tasks.statusLabel", "tasks.complexityLabel", "tasks.priorityLabel", "tasks.assigneeLabel", "tasks.dependencyLabel"].map(key => t(key))[index]);
  title.append(taskLinkButton(task), el("span", "task-id mono", task.id)); state.append(statusBadge(task.state)); row.append(title, module, state, complexity, priority, assignee, deps); rows.append(row);
 });
}
function queryForCatalog(cursor = null) {
 const params = new URLSearchParams({ limit: "100" });
 const pairs = { module: "module-filter", state: "status-filter", priority: "priority-filter", complexity: "complexity-filter", assignee: "assignee-filter", availability: "availability-filter", dependencies: "dependencies-filter", q: "task-search", sort: "task-sort" };
 for (const [key, selector] of Object.entries(pairs)) { const value = $("#" + selector).value.trim(); if (value && !(key === "availability" && value === "all")) params.set(key, value); }
 if (cursor) params.set("cursor", cursor);
 return params.toString();
}
async function loadCatalog(reset = true) {
 if (!dashboard) return;
 const request = ++catalogRequest;
 if (reset) { catalog = []; catalogCursor = null; lastCatalogQuery = queryForCatalog(); }
 try {
  const query = reset ? lastCatalogQuery : queryForCatalog(catalogCursor), result = await api(`/api/tasks?${query}`, { cache: "no-store" });
  if (request !== catalogRequest) return;
  catalog = reset ? result.tasks : [...catalog, ...result.tasks.filter(task => !catalog.some(item => item.id === task.id))];
  catalogCursor = result.nextCursor; renderCatalog();
 } catch (error) { if (request === catalogRequest) { $("#filter-note").textContent = error.message; notice(error.message); } }
}
function renderChart(history = {}) {
 const svg = $("#integration-chart"), total = Number(dashboard?.summary?.integrated || 0); svg.replaceChildren();
 const allRows = (history.daily || []).map(row => ({ day: Math.floor(Number(row.day) / 86400), count: Number(row.count) })).sort((a,b)=>a.day-b.day);
 let startDay, endDay = Math.floor(Date.now() / 86400000), base = 0, increments = [];
 if (range === "all") { startDay = allRows[0]?.day ?? endDay; base = Math.max(0,total-allRows.reduce((sum,row)=>sum+row.count,0)); }
 else { const days = Number(range); startDay = endDay - days + 1; base = Math.max(0,total-allRows.filter(row=>row.day>=startDay&&row.day<=endDay).reduce((sum,row)=>sum+row.count,0)); }
 const daily = new Map(allRows.filter(row => row.day >= startDay && row.day <= endDay).map(row => [row.day,row.count]));
 if (endDay - startDay > 1499) startDay = endDay - 1499;
 let cumulative = base;
 for (let day = startDay; day <= endDay; day++) { const value = daily.get(day) || 0; cumulative += value; increments.push({ day, count: value, cumulative }); }
 const rangeTotal = increments.reduce((sum,row)=>sum+row.count,0); $("#range-total").textContent = count(rangeTotal); $("#cumulative-total").textContent = count(total);
 const width=Math.max(320,svg.clientWidth||720),height=240,left=width<500?44:58,right=width<500?10:18,top=18,bottom=42,plotW=width-left-right,plotH=height-top-bottom;
 svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
 if (!total || !allRows.length) { svg.append(elSvg("text", { x: width/2, y: 110, "text-anchor":"middle", class:"chart-empty" }, t("overview.chartEmpty"))); svg.setAttribute("aria-label", t("history.chartLabel")); return; }
 const maxValue=Math.max(1,...increments.map(point=>point.cumulative)), yMax=Math.max(1,Math.ceil(maxValue/4)*4), xAt=index=>left+(increments.length<=1?0:index/(increments.length-1)*plotW), yAt=value=>top+plotH-(value/yMax)*plotH;
 for(let tick=0;tick<=4;tick++){const value=Math.round(yMax*tick/4),y=yAt(value);svg.append(elSvg("line",{x1:left,x2:width-right,y1:y,y2:y,class:"chart-grid"}));svg.append(elSvg("text",{x:left-10,y:y+3,"text-anchor":"end",class:"chart-axis"},String(value)));}
 const path=[]; if(increments.length){path.push(`M${xAt(0)} ${yAt(base)}`); increments.forEach((point,index)=>{path.push(`H${xAt(index)} V${yAt(point.cumulative)}`); if(index<increments.length-1) path.push(`H${xAt(index+1)}`);});}
 svg.append(elSvg("path",{d:path.join(" "),class:"chart-step-area",fill:"none"}));
 const tickCount=Math.min(6,Math.max(2,Math.floor(svg.clientWidth/100)));
 for(let i=0;i<tickCount;i++){const index=Math.round(i*(increments.length-1)/Math.max(1,tickCount-1)),point=increments[index],date=new Date(point.day*86400000),label=shortDate(point.day*86400);svg.append(elSvg("text",{x:xAt(index),y:height-15,"text-anchor":"middle",class:"chart-label"},range==="all"?i18n.date(point.day*86400,{month:"short",year:"2-digit"}):label));}
 increments.forEach((point,index)=>{if(!point.count)return;const circle=elSvg("circle",{cx:xAt(index),cy:yAt(point.cumulative),r:4,class:"chart-point chart-point-active",tabindex:0});circle.append(elSvg("title",{},t("overview.integrationPoint",{date:i18n.dateTime(point.day*86400,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"}),count:count(point.count),total:count(point.cumulative)})));svg.append(circle);});
 svg.append(elSvg("path",{d:path.join(" "),class:"chart-step-line"})); svg.setAttribute("aria-label",t("overview.chartAria",{start:i18n.dateTime(startDay*86400,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"}),period:count(rangeTotal),total:count(total)}));
}
function elSvg(tag, attrs = {}, text = "") { return ui.svg(tag, attrs, text); }
function rankingParams(cursor=null) { const query=new URLSearchParams({limit:"10",measure:$("#ranking-measure").value,module:$("#ranking-module").value,period:$("#ranking-period").value});if(cursor)query.set("cursor",cursor);return query.toString(); }
async function loadRanking(reset=true) {
 const query=rankingParams(); if(reset){rankingCursor=null;rankingItems=[];rankingQuery=query;$("#ranking-more").hidden=true;}
 const params=new URLSearchParams(query);if(!reset&&rankingCursor)params.set("cursor",rankingCursor);
 const list=$("#contributors-list");if(reset)list.replaceChildren(el("li","loading",t("overview.loadingRanking")));
 try{const result=await api(`/api/ranking?${params}`);if(reset)rankingItems=result.items;else rankingItems=[...rankingItems,...result.items];rankingCursor=result.nextCursor;renderContributors(rankingItems);$("#ranking-more").hidden=!rankingCursor;}
 catch(error){list.replaceChildren(el("li","error-state",error.message));}
}
function renderContributors(people=[]) {
 const list=$("#contributors-list");list.replaceChildren();
 if(!people.length){list.append(el("li","empty-state",t("overview.noRanking")));return;}
 people.forEach((person,index)=>{
  const place=index+1,item=el("li",`rank-row${place<=3?` rank-top-${place}`:""}`),profile=el("a","profile-link"),avatarUrl=safeAvatarUrl(person.avatarUrl);
  profile.href=`#contributor/${encodeURIComponent(person.login)}`;profile.setAttribute("aria-label",t("contributors.showProfile",{name:person.name||person.login}));
  if(avatarUrl){const avatar=el("img","avatar");avatar.src=avatarUrl;avatar.alt="";avatar.loading="lazy";avatar.width=36;avatar.height=36;profile.append(avatar);}else{const avatar=el("span","avatar avatar-fallback",initials(person.name||person.login));avatar.style.setProperty("--avatar-hue",String(loginHue(person.login)));avatar.setAttribute("aria-hidden","true");profile.append(avatar);}
  const info=el("span","person-info"),identity=el("a","person-name",person.name||person.login),handle=el("span","person-handle",`@${person.login}`);identity.href=profile.href;info.append(identity,handle);
  const awards=(person.recognitions||[]).slice(0,2);if(awards.length){const chips=el("span","rank-awards");awards.forEach(award=>chips.append(el("span","rank-award",t(AWARDS[award.code]||"award.other"))));info.append(chips);}
  const rank=el("span",`rank-number rank-place-${place}`,String(place));rank.setAttribute("aria-label",t("contributors.rankPosition",{rank:place}));
  const metric=el("span","rank-metric"),value=el("strong","rank-count mono",count(person.metric)),isReview=$("#ranking-measure").value==="reviews",singular=Number(person.metric)===1,metricLabel=t(isReview?(singular?"overview.rankingReviewOne":"overview.rankingReviews"):(singular?"overview.rankingIntegratedOne":"overview.rankingIntegrated"));value.setAttribute("aria-label",`${count(person.metric)} ${metricLabel}`);metric.append(value,el("span","rank-metric-label",metricLabel));item.append(rank,profile,info,metric);list.append(item);
 });
}
function initials(value) { return String(value || "?").trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]?.toUpperCase() || "").join("").slice(0, 2) || "?"; }
function loginHue(value) { let hash = 0; for (const character of String(value || "rustkore")) hash = (hash * 31 + character.charCodeAt(0)) | 0; return Math.abs(hash) % 360; }
let reservationTimer=0,reservationExpiryTimer=0,reservationInitialItems=[],reservationInitialNextCursor=null,reservationStack=[],reservationPageStart=null;
function renderAgents(agents=[],nextCursor=null) {
 const list=$("#active-agents");list.replaceChildren();$("#active-count").textContent=count(dashboard?.summary?.activeAgents??agents.length);
 if(!agents.length){list.append(el("li","empty-state",t("overview.noReservations")));$("#active-more").hidden=true;$("#active-previous").hidden=true;clearTimeout(reservationExpiryTimer);return;}
 agents.slice(0,10).forEach(agent=>{
  const item=el("li","agent-row"),avatarUrl=safeAvatarUrl(agent.avatarUrl);if(avatarUrl){const avatar=el("img","agent-avatar");avatar.src=avatarUrl;avatar.alt="";avatar.loading="lazy";avatar.width=32;avatar.height=32;item.append(avatar);}else{const avatar=el("span","agent-avatar avatar-fallback",initials(agent.contributorName||agent.login));avatar.style.setProperty("--avatar-hue",String(loginHue(agent.login)));avatar.setAttribute("aria-hidden","true");item.append(avatar);}
  const main=el("div","agent-main"),identity=el("div","agent-identity");identity.append(el("strong","",agent.agentName||t("admin.dynamic.aiAgent")),el("span","",`@${agent.login||"contributor"}`));const taskRef=agent.taskId.match(/^demo-task-(\d+)$/)?.[1],task=el("button","agent-task",`${taskRef?`#${taskRef}`:agent.taskId.slice(0,8)} · ${agent.title}`);task.type="button";task.title=`${agent.taskId} · ${agent.title}`;task.addEventListener("click",()=>navigateToTask(agent.taskId));main.append(identity,task,el("span","quiet-label",agent.module||t("admin.dynamic.unassignedModule")));
  const timing=el("div","agent-timing"),reserved=el("time","",t("overview.reservedAt",{time:timeAgo(agent.reservedAt)})),remaining=el("time","lease-time","");remaining.dataset.leaseUntil=String(agent.leaseUntil);timing.append(reserved,remaining);item.append(main,timing);list.append(item);
 });
 clearTimeout(reservationExpiryTimer);const nearest=Math.min(...agents.map(agent=>Number(agent.leaseUntil)).filter(value=>value>Math.floor(Date.now()/1000)));if(Number.isFinite(nearest))reservationExpiryTimer=setTimeout(()=>refreshDashboard(true),Math.max(1000,(nearest-Math.floor(Date.now()/1000))*1000+100));
 const update=()=>{$$(".lease-time").forEach(node=>{const seconds=Number(node.dataset.leaseUntil)-Math.floor(Date.now()/1000);if(seconds<=0){node.closest(".agent-row")?.remove();node.textContent=t("overview.leaseExpired");}else node.textContent=t("overview.leaseLeft",{duration:i18n.duration(seconds)});});};update();clearInterval(reservationTimer);reservationTimer=setInterval(update,15000);
 $("#active-more").hidden=!nextCursor;$("#active-more").dataset.cursor=nextCursor||"";const previous=$("#active-previous");previous.hidden=reservationStack.length===0;
}
async function loadMoreReservations(button){const cursor=button.dataset.cursor;if(!cursor)return;button.disabled=true;reservationStack.push(reservationPageStart);reservationPageStart=cursor;try{const result=await api(`/api/reservations?limit=10&cursor=${encodeURIComponent(cursor)}`);renderAgents(result.items,result.nextCursor);}catch(error){reservationPageStart=reservationStack.pop()??null;notice(error.message);}finally{button.disabled=false;}}
async function loadPreviousReservations(button){button.disabled=true;const cursor=reservationStack.pop();if(cursor===null||cursor===undefined){reservationPageStart=null;renderAgents(reservationInitialItems,reservationInitialNextCursor);button.disabled=false;return;}reservationPageStart=cursor;try{const result=await api(`/api/reservations?limit=10&cursor=${encodeURIComponent(cursor)}`);renderAgents(result.items,result.nextCursor);}catch(error){reservationStack.push(cursor);notice(error.message);}finally{button.disabled=false;}}
function eventDay(timestamp){return i18n.dateTime(timestamp,{weekday:"short",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});}
function renderActivity(items=[]) {
 const list=$("#activity-list");list.replaceChildren();if(!items.length){list.append(el("li","empty-state",t("overview.noActivity")));return;}
 let previousDay="";items.slice(0,10).forEach(item=>{
  const day=eventDay(item.createdAt);if(day!==previousDay){list.append(el("li","activity-day-label",day));previousDay=day;}
  const actionKey=ACTIVITY[item.action],row=el("li","activity-row"),icon={"task.claimed":"↗","task.submitted":"↑","submission.accepted":"✓","submission.revalidated":"✓","submission.rejected":"↺","task.integrated":"◆"}[item.action]||"•",mark=el("span",`activity-mark mark-${String(item.action).replaceAll(".","-")}`,icon);mark.setAttribute("aria-hidden","true");const body=el("div","activity-main"),first=el("p","activity-copy");first.append(el("strong","",`@${item.actor||"contributor"}`),document.createTextNode(` ${t(actionKey||"overview.updatedWork")} · `));const task=el("button","inline-task-link",item.title||t("overview.taskFallback"));task.type="button";task.addEventListener("click",()=>navigateToTask(item.taskId));first.append(task);body.append(first,el("span","activity-meta",`${item.module||t("overview.moduleFallback")}${item.agentName?` · ${item.agentName}`:""}`));const time=el("time","activity-time",timeAgo(item.createdAt));time.dateTime=new Date(Number(item.createdAt)*1000).toISOString();row.append(mark,body,time);list.append(row);
 });
}
function renderHistory(items=[]) {
 const list=$("#history-list");list.replaceChildren();if(!items.length){list.append(el("li","empty-state",t("overview.noContributions")));return;}
 items.slice(0,10).forEach(item=>{const row=el("li","contribution-row"),main=el("div","contribution-main"),task=el("button","inline-task-link",item.title);task.type="button";task.addEventListener("click",()=>navigateToTask(item.taskId));main.append(task,el("span","contribution-meta",`@${item.login||"contributor"} · ${item.module||t("overview.moduleFallback")} · ${contributionStatusLabel(item.status)}`));row.append(main);const link=safeGitHubUrl(item.pullRequestUrl);if(link){const pr=el("a","history-link");setLink(pr,link,t("overview.pullRequest"));row.append(pr);}else if(/^[0-9a-f]{7,40}$/i.test(item.commitSha||"")){const commit=el("a","history-link");setLink(commit,`https://github.com/RustKore/RustKore/commit/${encodeURIComponent(item.commitSha)}`,t("overview.commit"));row.append(commit);}const timestamp=item.integratedAt||item.createdAt,label=item.integratedAt?t("overview.integratedAt"):t("overview.submittedAt");row.append(el("time","activity-time",`${label} ${timeAgo(timestamp)}`));list.append(row);});
}
function historyFilters(kind){const form=$(kind==="activity"?"#activity-filters":"#contribution-filters"),values=new FormData(form),params=new URLSearchParams({limit:"25"});for(const key of ["type","status","contributor","module","period"]){const value=String(values.get(key)||"");if(value&&value!=="all")params.set(key,value);}return params;}
async function loadPublicHistory(kind,cursor=null){
 const activity=kind==="activity",form=$(activity?"#activity-filters":"#contribution-filters"),list=$(activity?"#activity-page-list":"#contribution-page-list"),status=$(activity?"#activity-page-status":"#contribution-page-status"),older=$(activity?"#activity-older":"#contribution-older"),newer=$(activity?"#activity-newer":"#contribution-newer");
 const requestId=activity?++activityRequestSeq:++contributionRequestSeq;
 status.textContent=t("history.loading");list.replaceChildren();older.disabled=true;newer.disabled=true;
 const params=historyFilters(kind);if(cursor)params.set("cursor",cursor);
 try{const result=await api(`${activity?"/api/activity":"/api/contributions"}?${params}`);if(requestId!==(activity?activityRequestSeq:contributionRequestSeq))return;status.textContent=result.items.length?t("history.showing",{count:count(result.items.length)}):t("history.emptyFiltered");
  if(!result.items.length)list.append(el("li","empty-state",t("history.emptyFiltered")));
  if(activity){let day="";result.items.forEach(item=>{const nextDay=eventDay(item.createdAt);if(nextDay!==day){list.append(el("li","activity-day-label",nextDay));day=nextDay;}const row=el("li","activity-row"),mark=el("span","activity-mark",({"task.claimed":"↗","task.submitted":"↑","submission.accepted":"✓","submission.rejected":"↺","task.integrated":"◆"})[item.action]||"•");mark.setAttribute("aria-hidden","true");const main=el("div","activity-main"),copy=el("p","activity-copy");copy.append(el("strong","","@"+(item.actor||"contributor")),document.createTextNode(` ${t(ACTIVITY[item.action]||"overview.updatedWork")} · `));const task=el("button","inline-task-link",item.title||t("overview.taskFallback"));task.type="button";task.addEventListener("click",()=>navigateToTask(item.taskId));copy.append(task);main.append(copy,el("span","activity-meta",`${item.module||t("overview.moduleFallback")}${item.agentName?` · ${item.agentName}`:""}`));const time=el("time","activity-time",timeAgo(item.createdAt));time.dateTime=new Date(item.createdAt*1000).toISOString();row.append(mark,main,time);list.append(row);});}
  else result.items.forEach(item=>{const row=el("li","contribution-row"),main=el("div","contribution-main"),task=el("button","inline-task-link",item.title);task.type="button";task.addEventListener("click",()=>navigateToTask(item.taskId));main.append(task,el("span","contribution-meta",`@${item.login} · ${item.module} · ${contributionStatusLabel(item.effectiveStatus)}`));row.append(main);const pr=safeGitHubUrl(item.pullRequestUrl);if(pr){const link=el("a","history-link");setLink(link,pr,t("overview.pullRequest"));row.append(link);}const stamp=item.integratedAt||item.submittedAt;row.append(el("time","activity-time",`${t(item.integratedAt?"overview.integratedAt":"overview.submittedAt")} ${dateTime(stamp)}`));list.append(row);});
  if(activity){activityCursor=cursor;$("#activity-older").dataset.cursor=result.nextCursor||"";older.disabled=!result.nextCursor;newer.disabled=activityStack.length===0;}else{contributionCursor=cursor;$("#contribution-older").dataset.cursor=result.nextCursor||"";older.disabled=!result.nextCursor;newer.disabled=contributionStack.length===0;}
 }catch(error){if(requestId!==(activity?activityRequestSeq:contributionRequestSeq))return;status.textContent=t("history.loadError");list.replaceChildren(el("li","error-state",error.message));}
}
function moveHistory(kind,direction){const activity=kind==="activity",stack=activity?activityStack:contributionStack,cursor=activity?activityCursor:contributionCursor;if(direction==="older"){if(!$(activity?"#activity-older":"#contribution-older").dataset.cursor)return;stack.push(cursor);loadPublicHistory(kind,$(activity?"#activity-older":"#contribution-older").dataset.cursor);}else{const previous=stack.pop();loadPublicHistory(kind,previous||null);}}
function openHistoryFromHash(hash){const activity=hash==="activity-history",contributions=hash==="contribution-history",active=activity||contributions;$("#activity-history").hidden=!active;$("#activity-history-view").hidden=!activity;$("#contribution-history-view").hidden=!contributions;$("#history-view-activity").setAttribute("aria-pressed",String(activity));$("#history-view-contributions").setAttribute("aria-pressed",String(contributions));if(activity){activityStack=[];loadPublicHistory("activity");}if(contributions){contributionStack=[];loadPublicHistory("contributions");}}
window.addEventListener("rustkore:languagechange", () => ui.preserveFormState(async () => {
	if (dashboard) { renderDashboard(dashboard); renderCatalog(); }
 const dataStatus = $("#dashboard-data-status");
 if (dataStatus && !dataStatus.hidden) $("#dashboard-data-message").textContent = t(dataStatus.dataset.state === "stale" ? "overview.dashboardRefreshFailed" : "overview.dashboardLoadFailed");
	const hash = location.hash.slice(1), taskMatch = hash.match(/^task\/(.+)$/), contributorMatch = hash.match(/^contributor\/(.+)$/);
	if (account) {
		renderAccount(account);
		try {
			await loadTokens();
			if (newlyIssuedCredential) showNewToken(newlyIssuedCredential);
			if (account.capabilities?.some(capability => ["maintain", "admin"].includes(capability))) await loadAdmin();
			$("#account").dataset.guidanceContextStatus = "ready";
			window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status: "ready", session: account } }));
		}
		catch (error) {
			$("#account").dataset.guidanceContextStatus = "unavailable";
			window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status: "unavailable", session: account } }));
			notice(error.message);
		}
	}
	if (taskMatch) await openTask(decodeURIComponent(taskMatch[1]));
	else if (contributorMatch) await openContributor(decodeURIComponent(contributorMatch[1]));
	else if (hash === "activity-history" || hash === "contribution-history") handleLocation();
}));
function renderDashboard(data) {
 const hadCatalog = catalog.length > 0;
 const catalogChanged = dashboard && (JSON.stringify(dashboard.tasks) !== JSON.stringify(data.tasks) || JSON.stringify(dashboard.summary) !== JSON.stringify(data.summary));
 dashboard = data; updateMetrics(data); renderModules(data.modules || []); renderModuleMap(data.modules || [], data.moduleDependencies || []); renderChart(data.integrationHistory || {}); loadRanking(true); reservationInitialItems=data.activeAgents||[];reservationInitialNextCursor=data.activeReservationsNextCursor||null;reservationStack=[];reservationPageStart=null;renderAgents(reservationInitialItems,reservationInitialNextCursor); renderActivity(data.recentActivity || []); renderHistory(data.recentContributions || []);
 if (hadCatalog) { if (catalogChanged) loadCatalog(true); }
 else { catalog = data.tasks || []; catalogCursor = data.nextCursor || null; renderCatalog(); }
 if (account) renderAccount(account);
}
function setDashboardDataStatus(stale = false) {
 const panel = $("#dashboard-data-status");
 if (!panel) return;
 $("#dashboard-data-message").textContent = t(stale ? "overview.dashboardRefreshFailed" : "overview.dashboardLoadFailed");
 panel.hidden = false;
 panel.dataset.state = stale ? "stale" : "unavailable";
}
function askDialog(options) { return ui.askDialog(options); }
function confirmDialog(options) { return ui.confirmDialog(options); }
function markSectionsUnavailable() {
 const message = t("common.sectionUnavailable");
 document.querySelectorAll("[data-i18n]").forEach(node => { if (!/loading/i.test(node.dataset.i18n || "") || node.children.length) return; node.dataset.i18n = "common.sectionUnavailable"; node.textContent = message; });
 const progress = document.querySelector(".progress-line"); if (progress) progress.style.display = "none";
 const build = () => { const box = el("div", "section-error"); box.setAttribute("role", "status"); const retry = el("button", "button button-small button-quiet", t("overview.retryDashboard")); retry.type = "button"; retry.addEventListener("click", () => refreshDashboard(true)); box.append(el("p", "", message), retry); return box; };
 ["#project-map-groups", "#task-map-view"].forEach(selector => { const node = $(selector); if (node) node.replaceChildren(build()); });
 ["#contributors-list", "#active-agents", "#activity-list", "#history-list"].forEach(selector => { const node = $(selector); if (node) { const item = el("li", "section-error-item"); item.append(build()); node.replaceChildren(item); } });
 ["#filter-note", "#map-count", "#progress-caption", "#contributor-summary", "#integration-chart .chart-empty"].forEach(selector => { const node = document.querySelector(selector); if (!node) return; node.dataset.i18n = "common.sectionUnavailable"; node.textContent = message; });
}
function clearDashboardDataStatus() {
 const progress = document.querySelector(".progress-line"); if (progress) progress.style.display = "";
 const panel = $("#dashboard-data-status");
 if (!panel) return;
 panel.hidden = true;
 delete panel.dataset.state;
}
function fingerprint(data) { return JSON.stringify({ summary: data.summary, modules: data.modules, moduleDependencies: data.moduleDependencies, tasks: data.tasks, nextCursor: data.nextCursor, contributors: data.contributors, activeAgents: data.activeAgents, recentActivity: data.recentActivity, recentContributions: data.recentContributions, integrationHistory: data.integrationHistory, activeReservationsNextCursor: data.activeReservationsNextCursor }); }
function renderAccount(session) {
 const root = $("#account"), person = session.personal || {};
 root.dataset.guidanceListsAvailable = String(Array.isArray(person.reservationsList) && Array.isArray(person.submissionsList));
 root.hidden = false; $("#account-nav").hidden = false;
 const githubLink = $("#account-github-link"); githubLink.textContent = `@${session.githubLogin}`; githubLink.href = `https://github.com/${encodeURIComponent(session.githubLogin)}`; githubLink.target = "_blank"; githubLink.rel = "noreferrer";
 renderDiscordAccount(session);
 const measures = [[t("account.aiAgents"), person.agents], [t("account.activeCredentials"), person.activeCredentials], [t("account.reservations"), person.reservations], [t("account.submissions"), person.submissions], [t("account.integrated"), person.integrated], [t("account.reviews"), person.reviews]], metrics = $("#personal-metrics"); metrics.replaceChildren();
 measures.forEach(([name, value]) => { const item = el("div", "personal-metric"); item.append(el("span", "", name), el("strong", "mono", count(value))); metrics.append(item); });
 renderPersonalList("#personal-reservations", person.reservationsList || [], item => `${item.title} · ${item.module}`, t("account.noReservations"), item => navigateToTask(item.id));
 renderPersonalList("#personal-submissions", person.submissionsList || [], item => `${taskText("title", item.title)} · ${statusLabel(item.status === "pending" ? "in_review" : item.status === "accepted" ? "approved" : item.status)} · ${timeAgo(item.createdAt)}`, t("account.noSubmissions"), item => navigateToTask(item.taskId));
 (person.submissionsList || []).forEach((item, index) => { const row = $("#personal-submissions").children[index]; if (row) row.dataset.guidanceStatus = item.status; });
 const awards = $("#personal-recognitions"); awards.replaceChildren();
 if (!person.recognitions?.length) awards.append(el("li", "empty-state", t("account.recognitionsEmpty")));
 (person.recognitions || []).forEach(award => awards.append(renderAward(award)));
 const caps = new Set(session.capabilities || []), isOwner = caps.has("admin"), canMaintain = isOwner || caps.has("maintain");
	const administration = $("#administration");
	$("#admin-nav").hidden = !canMaintain;
	administration.hidden = !canMaintain;
	administration.toggleAttribute("inert", !canMaintain);
	if (canMaintain) administration.removeAttribute("aria-hidden");
	else {
		administration.setAttribute("aria-hidden", "true");
		if (location.hash === "#administration") location.hash = "#account";
	}
 const scopeSelect = $("#token-form [name=scope]");
 scopeSelect.querySelector('[value="review"]').hidden = !caps.has("review");
 scopeSelect.querySelector('[value="maintain"]').hidden = !canMaintain;
 scopeSelect.querySelector('[value="release"]').hidden = !(isOwner || caps.has("release"));
 scopeSelect.querySelector('[value="admin"]').hidden = !isOwner;
 $("#context-admin-block").hidden = !isOwner;
 $$('[data-requires-owner]').forEach(tab => { tab.hidden = !isOwner; });
}
function renderDiscordAccount(session) {
 const linked = session.discordAccount, processing = session.discordLinkProcessing, busy = Boolean(session.discordLinkBusy), recoveryRequired = Boolean(session.discordLinkRecoveryRequired), otherSessionBusy = Boolean(session.discordLinkOtherSessionBusy), status = $("#discord-account-status"), connect = $("#discord-connect"), refresh = $("#discord-refresh"), disconnect = $("#discord-disconnect"), flowControls = $("#discord-flow-controls");
 const identityLabel = value => value ? (value.displayName && value.displayName !== value.username ? `${value.displayName} (@${value.username})` : `@${value.username}`) : "";
 const activeFlow = processing, needsManualCheck = busy || recoveryRequired || discordPollingExhausted || (!linked && session.discordLinkAvailable);
 status.textContent = linked ? t("account.discordLinked", { name: identityLabel(linked) })
  : processing ? t("account.discordProcessing") : recoveryRequired ? t("account.discordRecoveryRequired")
  : otherSessionBusy ? t("account.discordBusy") : discordPollingExhausted ? t("account.discordPollingPaused") : t("account.discordNotLinked");
 connect.hidden = Boolean(linked || activeFlow || (busy && !recoveryRequired)); connect.disabled = !session.discordLinkAvailable || discordConnectRequestActive;
 connect.querySelector("span").textContent = t(recoveryRequired ? "account.discordRestart" : "account.discordConnect");
 refresh.hidden = !needsManualCheck; refresh.disabled = discordRefreshActive;
 disconnect.hidden = !linked; flowControls.hidden = !activeFlow;
 $("#discord-flow-label").textContent = processing ? t("account.discordProcessing") : "";
	$("#discord-continue").hidden = !(processing?.stage === "authorize" && session.discordLinkAuthorizationUrl);
	$("#discord-cancel").hidden = !processing;
 if (!session.discordLinkAvailable && !linked && !activeFlow && !busy && !recoveryRequired) status.textContent = t("account.discordUnavailable");
}
function renderPersonalList(selector, values, label, empty, onSelect) {
 const list = $(selector); list.replaceChildren();
 if (!values.length) { list.append(el("li", "empty-state", empty)); return; }
 values.forEach(value => { const item = el("li", "personal-row"), button = el("button", "inline-task-link", label(value)); button.type = "button"; button.addEventListener("click", () => onSelect(value)); item.append(button); list.append(item); });
}
function renderAward(award) {
 const item = el("li", "award-row"), label = t(AWARDS[award.code] || "award.other"); item.append(el("strong", "award-title", label), el("span", "award-rationale", award.rationale || t("award.rationale")));
 if (award.awardedAt) item.append(el("time", "activity-time", dateTime(award.awardedAt))); return item;
}
async function loadTokens() {
	const result = await api("/api/tokens"), activeList = $("#token-list"), expiredList = $("#token-expired-list"), revokedList = $("#token-revoked-list");
	const active = [], expired = [], revoked = [], now = Math.floor(Date.now() / 1000);
	for (const token of result.tokens || []) {
		if (token.revokedAt) revoked.push(token);
		else if (token.expiresAt != null && Number(token.expiresAt) <= now) expired.push(token);
		else active.push(token);
	}
	$("#account").dataset.guidanceActiveCredentialCount = String(active.length);
	const renderList = (list, tokens, status, emptyKey) => {
		list.replaceChildren();
		if (!tokens.length) { list.append(el("li", "empty-state", t(emptyKey))); return; }
		tokens.forEach(token => {
			const item = el("li", "token-row"), info = el("div", "token-info"), nameLine = el("div", "token-name-line"), scope = credentialScopeLabel(token.scope);
			nameLine.append(el("strong", "token-name", token.name || token.agentName || scope), el("span", `credential-status credential-status-${status}`, t(`account.credentialStatus.${status}`)));
			const expiry = token.expiresAt != null ? t(status === "expired" ? "account.expiredAt" : "account.expiresAt", { date: dateTime(token.expiresAt) }) : t("account.noExpiry");
			const revokedAt = token.revokedAt ? ` · ${t("account.revokedAt", { date: dateTime(token.revokedAt) })}` : "";
			const lastUsed = token.lastUsedAt ? t("account.lastUsedAt", { date: timeAgo(token.lastUsedAt) }) : t("account.notUsed");
			info.append(nameLine, el("span", "token-meta", `${scope} · ${t("account.createdAt", { date: timeAgo(token.createdAt) })} · ${expiry}${revokedAt} · ${lastUsed}`)); item.append(info);
			if (status === "active") {
				const actions = el("div", "token-actions"), rotate = el("button", "button button-quiet", t("account.rotate")), revoke = el("button", "button button-quiet", t("account.revoke")); rotate.type = revoke.type = "button";
				rotate.addEventListener("click", async () => { if (!(await confirmDialog({ title: t("account.rotateConfirm", { name: token.name || token.agentName || scope }), confirmLabel: t("account.rotateCredential") }))) return; rotate.disabled = true; try { const replacement = await api(`/api/tokens/${encodeURIComponent(token.tokenId)}/rotate`, { method: "POST", body: JSON.stringify({}) }); showNewToken(replacement); notice(t("account.rotateSuccess")); await loadSession(); } catch (error) { notice(error.message); rotate.disabled = false; } });
				revoke.addEventListener("click", async () => { revoke.disabled = true; try { const result = await api(`/api/tokens/${encodeURIComponent(token.tokenId)}`, { method: "DELETE" }); await loadSession(); notice(t(result.revoked ? "account.revokeSuccess" : "account.revokeNoLongerActive")); } catch (error) { notice(error.message); revoke.disabled = false; } }); actions.append(rotate, revoke); item.append(actions);
			} else item.classList.add("revoked");
			list.append(item);
		});
	};
	renderList(activeList, active, "active", "account.activeCredentialsEmpty");
	renderList(expiredList, expired, "expired", "account.expiredCredentialsEmpty");
	renderList(revokedList, revoked, "revoked", "account.revokedCredentialsEmpty");
	$("#token-history").hidden = expired.length + revoked.length === 0;
}
function showNewToken(token) {
	newlyIssuedCredential = token;
 const box=$("#new-token");box.hidden=false;const scope=credentialScopeLabel(token.scope||token.role);box.replaceChildren(el("strong","",t("account.copyCredentialNow")),el("p","field-help",t("account.credentialExpiresOnce",{scope,date:dateTime(token.expiresAt)})));const value=el("code","new-token-value",token.token);box.append(value);const copy=el("button","button button-quiet",t("account.copyCredential"));copy.type="button";copy.addEventListener("click",()=>copyText(token.token));box.append(copy);
}
async function loadAdminReservations(cursor=null, append=false) {
 const list=$("#admin-reservation-list"),more=$("#admin-reservations-more");if(!append){list.replaceChildren(el("li","empty-state",t("admin.dynamic.loadingReservations")));}
 try {const query=new URLSearchParams({limit:"100"});if(cursor)query.set("cursor",cursor);const page=await api(`/api/admin/reservations?${query}`);if(!append)list.replaceChildren();if(!page.reservations.length&&!append)list.append(el("li","empty-state",t("admin.dynamic.noReservations")));
  page.reservations.forEach(reservation=>{const row=el("li","admin-row reservation-admin-row"),main=el("div","admin-row-main");main.append(el("strong","",`${reservation.title} · ${reservation.module||t("admin.dynamic.moduleFallback")}`),el("span","",`@${reservation.collaboratorLogin||reservation.collaboratorName} · ${reservation.agentName} · ${i18n.complexity(reservation.complexity)}`),el("span","",`${t("admin.dynamic.started")} ${dateTime(reservation.leaseStartedAt)} · ${t("admin.dynamic.expires")} ${dateTime(reservation.leaseUntil)} · ${t("admin.dynamic.maximum")} ${dateTime(reservation.leaseMaxUntil)}`));const actions=el("div","admin-actions"),extend=el("button","button button-quiet",t("admin.dynamic.extendMaximum")),release=el("button","button button-danger",t("admin.dynamic.release"));extend.type=release.type="button";
   extend.addEventListener("click",async()=>{const values=await askDialog({title:t("admin.dynamic.extendMaximum"),fields:[{name:"hours",label:t("admin.dynamic.extraHours"),type:"number",min:1,max:720,value:"24",required:true,rangeError:t("common.invalidNumber")},{name:"reason",label:t("admin.dynamic.extendReason"),required:true,maxLength:500}],confirmLabel:t("admin.dynamic.extendMaximum")});if(!values)return;const hours=values.hours,reason=values.reason;extend.disabled=true;try{await api(`/api/admin/reservations/${encodeURIComponent(reservation.taskId)}/extend`,{method:"POST",body:JSON.stringify({seconds:hours*3600,reason})});notice(t("admin.dynamic.maximumExtended"));await loadAdminReservations();await refreshDashboard(true);}catch(error){notice(error.message);extend.disabled=false;}});
   release.addEventListener("click",async()=>{const values=await askDialog({title:t("admin.dynamic.release"),body:t("admin.dynamic.releaseReason",{title:reservation.title}),fields:[{name:"reason",label:t("common.reason"),required:true,maxLength:500}],confirmLabel:t("admin.dynamic.release"),danger:true});if(!values)return;const reason=values.reason;release.disabled=true;try{await api(`/api/admin/reservations/${encodeURIComponent(reservation.taskId)}/release`,{method:"POST",body:JSON.stringify({reason})});notice(t("admin.dynamic.releasedInvalidated"));await loadAdminReservations();await refreshDashboard(true);}catch(error){notice(error.message);release.disabled=false;}});actions.append(extend,release);row.append(main,actions);list.append(row);});
  more.hidden=!page.nextCursor;more.onclick=()=>{if(page.nextCursor)loadAdminReservations(page.nextCursor,true);};
 }catch(error){if(!append)list.replaceChildren(el("li","error-state",error.message));more.hidden=true;}
}
function createDependencyPicker(root, initial = [], excludeTaskId = null, deferInitialLoad = false) {
	const draftKey = excludeTaskId || null, selected = new Map(taskDependencyDrafts.get(draftKey) || initial.filter(item=>item?.id&&item.id!==excludeTaskId).map(item=>[item.id,item]));let query=draftKey?taskDependencyQueries.get(draftKey)||"":"",cursor=null,request=0;
	const saveDraft = () => { if (draftKey) taskDependencyDrafts.set(draftKey, new Map(selected)); };
	const searchLabel=el("label","dependency-search-label"),searchCopy=el("span","",t("admin.dynamic.searchByTask")),search=el("input","dependency-search-input");search.dataset.uiFormControlKey="dependency-search";search.type="search";search.name="dependencySearch";search.autocomplete="off";search.maxLength=100;search.placeholder=t("admin.dynamic.searchTasks");search.value=query;searchLabel.append(searchCopy,search);
 const selectedBox=el("div","dependency-selected");selectedBox.setAttribute("aria-live","polite");
 const results=el("div","dependency-results");results.setAttribute("aria-label",t("admin.dynamic.dependencyResults"));
 const more=el("button","button button-quiet dependency-more",t("admin.dynamic.load20More"));more.type="button";more.hidden=true;
 root.replaceChildren(searchLabel,selectedBox,results,more);
	let renderedTasks=null,renderError=null;
 const renderSelected=()=>{selectedBox.replaceChildren();if(!selected.size){selectedBox.append(el("span","field-help",t("admin.dynamic.noDependencies")));return;}for(const [id,item]of selected){const chip=el("span","dependency-chip"),name=el("span","",`${id} · ${item.title||t("admin.dynamic.taskFallback")} · ${item.module||t("admin.dynamic.moduleFallback")}`),remove=el("button","dependency-remove",t("admin.dynamic.remove"));remove.type="button";remove.setAttribute("aria-label",t("admin.dynamic.removeDependency",{id}));remove.addEventListener("click",()=>{selected.delete(id);saveDraft();renderSelected();renderCurrentResults();});chip.append(name,remove);selectedBox.append(chip);}};
 const renderCurrentResults=()=>{for(const row of results.querySelectorAll("[data-dependency-id]")){const checkbox=row.querySelector("input[type=checkbox]");checkbox.checked=selected.has(row.dataset.dependencyId);}};
	const renderPage=async (nextCursor=null,append=false)=>{const current=++request;if(!append){results.replaceChildren(el("p","field-help",t("admin.dynamic.searchingTasks")));cursor=null;renderedTasks=null;renderError=null;}more.disabled=true;try{const params=new URLSearchParams({limit:"20"});if(query)params.set("q",query);if(nextCursor)params.set("cursor",nextCursor);const page=await api(`/api/tasks?${params}`);if(current!==request)return;const tasks=(page.tasks||[]).filter(task=>task.id!==excludeTaskId);if(!append)results.replaceChildren();renderedTasks=tasks;if(!tasks.length&&!append)results.append(el("p","field-help",t("admin.dynamic.noMatchingTasks")));tasks.forEach(task=>{const row=el("label","dependency-result"),checkbox=document.createElement("input");row.dataset.dependencyId=task.id;checkbox.type="checkbox";checkbox.name="dependency";checkbox.value=task.id;checkbox.checked=selected.has(task.id);checkbox.dataset.uiFormControlKey=`dependency:${task.id}`;const details=el("span","dependency-result-copy"),title=el("strong","",task.title),meta=el("span","",`${task.id} · ${task.module}`);details.append(title,meta);checkbox.addEventListener("change",()=>{if(checkbox.checked)selected.set(task.id,task);else selected.delete(task.id);saveDraft();renderSelected();});row.append(checkbox,details);results.append(row);});cursor=page.nextCursor||null;more.hidden=!cursor;}catch(error){if(current===request){renderError=error;results.replaceChildren(el("p","error-state",error.message));}more.hidden=true;}finally{if(current===request)more.disabled=false;}};
	const relocalize=()=>{if(!root.isConnected){window.removeEventListener("rustkore:languagechange",relocalize);return;}searchCopy.textContent=t("admin.dynamic.searchByTask");search.placeholder=t("admin.dynamic.searchTasks");selectedBox.setAttribute("aria-label",t("admin.dynamic.selectedDependencies"));results.setAttribute("aria-label",t("admin.dynamic.dependencyResults"));more.textContent=t("admin.dynamic.load20More");renderSelected();if(renderError)results.replaceChildren(el("p","error-state",renderError.message));else if(renderedTasks?.length===0)results.replaceChildren(el("p","field-help",t("admin.dynamic.noMatchingTasks")));};
	ui.onLanguageChange(relocalize);
 let timer=0;search.addEventListener("input",()=>{clearTimeout(timer);query=search.value.trim();if(draftKey)taskDependencyQueries.set(draftKey,query);timer=setTimeout(()=>renderPage(),180);});more.addEventListener("click",()=>{if(cursor)renderPage(cursor,true);});
	renderSelected();if(!deferInitialLoad)renderPage();
	return {getSelectedIds:()=>[...selected.keys()],load:()=>renderPage(),clear:()=>{selected.clear();if(draftKey){taskDependencyDrafts.delete(draftKey);taskDependencyQueries.delete(draftKey);}renderSelected();renderCurrentResults();},selected};
}
async function loadAdmin() {
 try {
  const isOwner = account?.capabilities?.includes("admin");
  if(!taskDependencyPicker) taskDependencyPicker=createDependencyPicker($("#task-form [data-dependency-picker]"));
  taskDependencyPicker.load();
  const [submissions, collaborators, context, catalog, reservations] = await Promise.all([
   api("/api/admin/submissions"), isOwner ? api("/api/admin/collaborators?limit=100") : Promise.resolve({collaborators:[]}),
   isOwner ? api("/api/admin/context") : Promise.resolve({content:""}), api("/api/admin/roadmap/catalog"), api("/api/admin/reservations?limit=100")
  ]);
  const reservationList=$("#admin-reservation-list"),reservationMore=$("#admin-reservations-more");reservationList.replaceChildren();if(!reservations.reservations.length)reservationList.append(el("li","empty-state",t("admin.dynamic.noReservations")));reservations.reservations.forEach(reservation=>{const row=el("li","admin-row reservation-admin-row"),main=el("div","admin-row-main");main.append(el("strong","",`${reservation.title} · ${reservation.module||t("admin.dynamic.moduleFallback")}`),el("span","",`@${reservation.collaboratorLogin||reservation.collaboratorName} · ${reservation.agentName} · ${i18n.complexity(reservation.complexity)}`),el("span","",`${t("admin.dynamic.started")} ${dateTime(reservation.leaseStartedAt)} · ${t("admin.dynamic.expires")} ${dateTime(reservation.leaseUntil)} · ${t("admin.dynamic.maximum")} ${dateTime(reservation.leaseMaxUntil)}`));const actions=el("div","admin-actions"),extend=el("button","button button-quiet",t("admin.dynamic.extendMaximum")),release=el("button","button button-danger",t("admin.dynamic.release"));extend.type=release.type="button";extend.addEventListener("click",async()=>{const values=await askDialog({title:t("admin.dynamic.extendMaximum"),fields:[{name:"hours",label:t("admin.dynamic.extraHours"),type:"number",min:1,max:720,value:"24",required:true,rangeError:t("common.invalidNumber")},{name:"reason",label:t("admin.dynamic.extendReason"),required:true,maxLength:500}],confirmLabel:t("admin.dynamic.extendMaximum")});if(!values)return;const hours=values.hours,reason=values.reason;try{await api(`/api/admin/reservations/${encodeURIComponent(reservation.taskId)}/extend`,{method:"POST",body:JSON.stringify({seconds:hours*3600,reason})});notice(t("admin.dynamic.maximumExtended"));await loadAdmin();}catch(error){notice(error.message);}});release.addEventListener("click",async()=>{const values=await askDialog({title:t("admin.dynamic.release"),body:t("admin.dynamic.releaseReason",{title:reservation.title}),fields:[{name:"reason",label:t("common.reason"),required:true,maxLength:500}],confirmLabel:t("admin.dynamic.release"),danger:true});if(!values)return;const reason=values.reason;try{await api(`/api/admin/reservations/${encodeURIComponent(reservation.taskId)}/release`,{method:"POST",body:JSON.stringify({reason})});notice(t("admin.dynamic.released"));await loadAdmin();}catch(error){notice(error.message);}});actions.append(extend,release);row.append(main,actions);reservationList.append(row);});reservationMore.hidden=!reservations.nextCursor;reservationMore.onclick=()=>{if(reservations.nextCursor)loadAdminReservations(reservations.nextCursor,true);};
  const submissionList = $("#submission-list"); submissionList.replaceChildren();
  if (!submissions.submissions.length) { const empty=el("li","admin-empty-state"),icon=el("span","admin-empty-icon");icon.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8v13H3V3h13"/><path d="m16 3 5 5M8 12h8M8 16h8M8 8h3"/></svg>';empty.append(icon);const copy=el("div","","");copy.append(el("strong","",t("admin.dynamic.noPendingTitle")),el("p","",t("admin.dynamic.noPendingDescription")));empty.append(copy);submissionList.append(empty); }
  submissions.submissions.forEach(item => {
   const row = el("li", "admin-row"), main = el("div", "admin-row-main"); main.append(el("strong", "", `${item.taskTitle} · ${statusLabel(item.status === "pending" ? "in_review" : item.status === "accepted" ? "approved" : item.integratedAt ? "integrated" : "blocked")}`), el("span", "", `@${item.contributor} · ${item.agentName} · ${String(item.commitSha).slice(0, 8)}`));
   const pr = el("a", "admin-link"); const safe = safeGitHubUrl(item.pullRequestUrl); if (safe) { setLink(pr, safe, t("admin.dynamic.openPullRequest")); main.append(pr); }
   const actions = el("div", "admin-actions");
   if (item.status === "accepted" && !item.integratedAt) { const button = el("button", "button button-small", t("admin.dynamic.verifyIntegration")); button.type = "button"; button.addEventListener("click", async () => { button.disabled = true; try { await api(`/api/admin/submissions/${encodeURIComponent(item.id)}/integrate`, { method: "POST" }); notice(t("admin.dynamic.integrationVerified")); await refreshDashboard(true); await loadAdmin(); } catch (error) { notice(error.message); button.disabled = false; } }); actions.append(button); }
   else main.append(el("span", "token-meta", item.integratedAt ? t("admin.dynamic.integratedAt",{time:timeAgo(item.integratedAt)}) : item.reviewDecision ? t("admin.dynamic.review",{decision:item.reviewDecision}) : t("admin.dynamic.waitingIndependent")));
   row.append(main, actions); submissionList.append(row);
  });
  const people = $("#admin-collaborators"); people.replaceChildren();
  if (!collaborators.collaborators.length) people.append(el("li", "empty-state", t("admin.dynamic.noContributors")));
  collaborators.collaborators.forEach(person => {
   const row = el("li", "admin-row collaborator-admin-row"), identityArea=el("section","collaborator-area collaborator-identity"), identityHead=el("div","collaborator-identity-head"), avatarUrl=safeAvatarUrl(person.avatarUrl);
   if(avatarUrl){const avatar=el("img","collaborator-avatar");avatar.src=avatarUrl;avatar.alt="";avatar.width=36;avatar.height=36;identityHead.append(avatar);}else{const avatar=el("span","collaborator-avatar avatar-fallback",initials(person.name||person.login));avatar.setAttribute("aria-hidden","true");identityHead.append(avatar);}
   const profile=el("a","collaborator-login",`@${person.login}`);setLink(profile,`https://github.com/${encodeURIComponent(person.login)}`,`@${person.login}`);identityHead.append(profile);identityArea.append(el("h4","",t("admin.dynamic.identityHistory")),identityHead,el("p","collaborator-stats",t("admin.dynamic.integratedContributions",{count:count(person.integratedCount),reviews:count(person.reviewCount)})));
   const accountArea=el("section","collaborator-area collaborator-account-area"),suspended=Boolean(person.suspendedAt),suspend=el("button",`button ${suspended?"button-quiet":"button-danger"}`,suspended?t("admin.dynamic.reactivate"):t("admin.dynamic.suspend"));suspend.type="button";suspend.addEventListener("click",async()=>{if(suspended&&!(await confirmDialog({title:t("admin.dynamic.reactivateConfirm",{login:person.login}),confirmLabel:t("admin.dynamic.reactivate")})))return;if(!suspended&&!(await confirmDialog({title:t("admin.dynamic.suspendConfirm",{login:person.login}),confirmLabel:t("admin.dynamic.suspend"),danger:true})))return;updatePerson(person,{suspended:!suspended});});accountArea.append(el("h4","",t("admin.dynamic.accountStatus")),el("p","collaborator-state",t("admin.dynamic.accountState",{state:suspended?t("admin.dynamic.suspended"):t("admin.dynamic.active")})),el("p","field-help",t("admin.dynamic.suspendHelp")),suspend);
   const recognitionArea=el("section","collaborator-area collaborator-recognitions"),awards=el("div","admin-awards"); (person.recognitions || []).forEach(award => awards.append(el("span", "award-chip", t(AWARDS[award.code] || "award.other"))));
   const form = document.createElement("form"); form.className = "recognition-form";
   const existing = new Set((person.recognitions || []).map(award => award.code)), available = Object.entries(AWARDS).filter(([code]) => !existing.has(code));
   recognitionArea.append(el("h4","",t("admin.dynamic.permanentRecognitions")),awards,el("p","field-help",t("admin.dynamic.recognitionsHelp")));
   if (available.length) {
    const recognitionLabel=el("label","",t("admin.recognition")),select = document.createElement("select"); select.name = "code"; select.setAttribute("aria-label", t("admin.recognitionFor",{name:person.login})); available.forEach(([code, label]) => select.add(ui.option(t(label), code)));recognitionLabel.append(select);
    const reasonLabel=el("label","",t("admin.dynamic.reason")),rationale = document.createElement("input"); rationale.name = "rationale"; rationale.maxLength = 2000; rationale.required = true; rationale.placeholder=t("admin.dynamic.reasonPlaceholder"); reasonLabel.append(rationale);
    const grant = el("button", "button", t("admin.dynamic.award")); grant.type = "submit";grant.disabled=true;rationale.addEventListener("input",()=>{grant.disabled=!rationale.value.trim();}); form.append(recognitionLabel, reasonLabel, grant);
    form.addEventListener("submit", async event => { event.preventDefault(); const values = new FormData(form), reason=String(values.get("rationale")||"").trim();if(!reason||!(await confirmDialog({title:t("admin.dynamic.awardConfirm",{recognition:select.selectedOptions[0]?.textContent||t("admin.dynamic.award"),login:person.login}),confirmLabel:t("admin.dynamic.award")})))return;grant.disabled=true;try { await api(`/api/admin/collaborators/${encodeURIComponent(person.id)}/recognitions`, { method: "POST", body: JSON.stringify({ code: values.get("code"), rationale: reason }) }); notice(t("admin.dynamic.recognitionRecorded")); await loadAdmin(); await refreshDashboard(true); } catch (error) { notice(error.message); grant.disabled = false; } });
   } else form.append(el("span", "quiet-label", t("admin.dynamic.allRecognitions")));
   recognitionArea.append(form);const privacyButton=el("button","button button-quiet",t("privacy.openWorkflow"));privacyButton.type="button";privacyButton.addEventListener("click",()=>openPrivacyWorkflow(person));accountArea.append(el("p","field-help",t("privacy.workflowSummary")),privacyButton);row.append(identityArea,accountArea,recognitionArea);people.append(row);
  });
  $("#context-content").value = context.content || "";
  const metadata=$("#roadmap-catalog-metadata");metadata.replaceChildren();[[t("admin.dynamic.catalogVersion"),catalog.catalogVersion||"—"],[t("admin.dynamic.sourceRevision"),catalog.sourceRevision||"—"],[t("admin.dynamic.lastImported"),catalog.importedAt?dateTime(catalog.importedAt):"—"],[t("admin.dynamic.totalRequirements"),catalog.totalRequirements??"—"]].forEach(([label,value])=>{const row=el("div","catalog-meta-row"),term=el("dt","",label),definition=el("dd");if(label===t("admin.dynamic.sourceRevision")&&catalog.sourceRevision){const link=el("a","catalog-revision-link",`${String(value).slice(0,10)}…`);setLink(link,`https://github.com/RustKore/RustKore/commit/${encodeURIComponent(catalog.sourceRevision)}`,`${String(value).slice(0,10)}…`);link.title=String(value);definition.append(link);}else definition.textContent=String(value);row.append(term,definition);metadata.append(row);});
 } catch (error) { notice(error.message); }
}
async function updatePerson(person, patch) {
 try { await api(`/api/admin/collaborators/${encodeURIComponent(person.id)}`, { method: "PATCH", body: JSON.stringify(patch) }); notice(t("admin.dynamic.accessUpdated")); await loadAdmin(); } catch (error) { notice(error.message); }
}
function openPrivacyWorkflow(person) {
 const dialog=$("#privacy-dialog"), content=$("#privacy-content"), reference=document.createElement("input"), verified=document.createElement("input"), categorySelect=document.createElement("select"), offsetInput=document.createElement("input"), summary=el("p","field-help",t("privacy.adminIdentityHelp")), output=el("pre","privacy-output"), status=el("p","field-help",""), buttons=el("div","admin-actions");
 content.replaceChildren(el("h2","",t("privacy.adminFor",{login:person.login})),summary);
 const referenceLabel=el("label","",t("privacy.caseReference"));reference.name="caseReference";reference.required=true;reference.maxLength=64;reference.pattern="[A-Z0-9][A-Z0-9._/-]{5,63}";reference.autocomplete="off";referenceLabel.append(reference);
 const pageLabel=el("label","",t("privacy.inventoryPage"));categorySelect.name="category";categorySelect.add(ui.option(t("privacy.allCategories"),""));offsetInput.type="number";offsetInput.name="offset";offsetInput.autocomplete="off";offsetInput.min="0";offsetInput.max="1000000";offsetInput.step="25";offsetInput.value="0";offsetInput.setAttribute("aria-label",t("privacy.offset"));pageLabel.append(categorySelect,offsetInput);
 const verifiedLabel=el("label","privacy-verified"),verifiedText=el("span","",t("privacy.identityVerified"));verified.type="checkbox";verified.name="identityVerified";verifiedLabel.append(verified,verifiedText);
 const inventory=el("button","button button-quiet",t("privacy.inventory")),exportButton=el("button","button button-quiet",t("privacy.export")),close=el("button","button button-danger",t("privacy.closeAccess")),planButton=el("button","button button-quiet",t("privacy.plan")),apply=el("button","button button-danger",t("privacy.apply"));
 for(const button of [inventory,exportButton,close,planButton,apply]){button.type="button";button.disabled=true;}
 let currentPlan=null,displayedInventoryScope=null;
 const selectedScope=()=>({category:categorySelect.value,offset:Math.max(0,Number(offsetInput.value)||0)}),sameScope=(left,right)=>Boolean(left&&right&&left.category===right.category&&left.offset===right.offset);
 const canAct=()=>Boolean(verified.checked&&reference.validity.valid&&reference.value.trim());
 const sync=()=>{for(const button of [inventory,close,planButton])button.disabled=!canAct();exportButton.disabled=!canAct()||!sameScope(displayedInventoryScope,selectedScope());apply.disabled=!canAct()||!currentPlan?.readyForApproval||currentPlan?.treatmentExecutionEnabled!==true;};
 verified.addEventListener("change",sync);reference.addEventListener("input",sync);
 const url=(suffix,scope=selectedScope())=>{const query=new URLSearchParams();if(scope.category)query.set("category",scope.category);if(scope.offset)query.set("offset",String(scope.offset));return `/api/admin/collaborators/${encodeURIComponent(person.id)}/privacy/${suffix}${query.size?`?${query}`:""}`;};
 const invalidateDisplayedInventory=()=>{displayedInventoryScope=null;currentPlan=null;apply.disabled=true;output.textContent="";sync();};
 categorySelect.addEventListener("change",()=>{offsetInput.value="0";invalidateDisplayedInventory();});offsetInput.addEventListener("input",invalidateDisplayedInventory);
 inventory.addEventListener("click",async()=>{const requestedScope=selectedScope();try{const report=await api(url("inventory",requestedScope));currentPlan=null;apply.disabled=true;for(const category of report.coverage.requiredCategories||[])if(![...categorySelect.options].some(option=>option.value===category))categorySelect.add(ui.option(category,category));displayedInventoryScope=requestedScope;output.textContent=JSON.stringify(report,null,2);status.textContent=report.coverage.inventoryComplete&&report.coverage.contentComplete?t("privacy.inventoryComplete"):t("privacy.inventoryNotice");sync();}catch(error){displayedInventoryScope=null;sync();status.textContent=error.message;}});
 exportButton.addEventListener("click",async()=>{if(!sameScope(displayedInventoryScope,selectedScope()))return;try{const candidate=await api(url("export",displayedInventoryScope));const blob=new Blob([JSON.stringify(candidate,null,2)],{type:"application/json"}),objectUrl=URL.createObjectURL(blob),anchor=document.createElement("a");anchor.href=objectUrl;anchor.download="rustkore-privacy-export-candidate.json";anchor.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);status.textContent=candidate.coverage.complete?t("privacy.exportNotice"):t("privacy.exportPartial");}catch(error){status.textContent=error.message;}});
 close.addEventListener("click",async()=>{if(!(await confirmDialog({title:t("privacy.closeConfirm",{login:person.login}),confirmLabel:t("common.confirm"),danger:true})))return;close.disabled=true;try{const result=await api(`/api/admin/collaborators/${encodeURIComponent(person.id)}/operational-closure`,{method:"POST",body:JSON.stringify({reason:`Privacy request ${reference.value.trim()}`})});status.textContent=JSON.stringify(result);await loadAdmin();}catch(error){status.textContent=error.message;close.disabled=false;}});
 planButton.addEventListener("click",async()=>{try{currentPlan=await api(url("plan"));const {planFingerprint,...reviewPlan}=currentPlan;output.textContent=JSON.stringify({...reviewPlan,approvalCode:`APPLY-${planFingerprint.slice(0,8)}`},null,2);status.textContent=currentPlan.treatmentExecutionEnabled===true?(currentPlan.readyForApproval?t("privacy.planReady"):t("privacy.planBlocked")):t("privacy.treatmentDisabled");apply.disabled=!canAct()||!currentPlan.readyForApproval||currentPlan.treatmentExecutionEnabled!==true;}catch(error){currentPlan=null;status.textContent=error.message;apply.disabled=true;}});
 apply.addEventListener("click",async()=>{if(!currentPlan?.readyForApproval||currentPlan?.treatmentExecutionEnabled!==true)return;const approvedFingerprint=currentPlan.planFingerprint,confirmation=`APPLY-${approvedFingerprint.slice(0,8)}`;if(prompt(t("privacy.applyPrompt",{confirmation}))!==confirmation)return;if(!confirm(t("privacy.applyConfirm")))return;apply.disabled=true;try{const result=await api(url("apply"),{method:"POST",body:JSON.stringify({approved:true,approvedPlanFingerprint:approvedFingerprint,caseReference:reference.value.trim()})}),verification=await api(url("verify"));const operationRecord={caseReference:reference.value.trim(),recordedAt:new Date().toISOString(),operator:account?.githubLogin||"admin",policyVersion:currentPlan.policyVersion,actions:result.categoriesChanged,verificationPassed:verification.valid};output.textContent=JSON.stringify({result,verification,restrictedCaseRecord:operationRecord},null,2);status.textContent=verification.valid?t("privacy.verified"):t("privacy.verifyFailed");currentPlan=null;}catch(error){status.textContent=error.message;apply.disabled=!canAct()||!currentPlan?.readyForApproval||currentPlan?.treatmentExecutionEnabled!==true;}});
 status.setAttribute("role","status");status.setAttribute("aria-live","polite");buttons.append(inventory,exportButton,close,planButton,apply);content.append(referenceLabel,verifiedLabel,pageLabel,el("p","field-help",t("privacy.manualRecordHelp")),buttons,status,output);sync();$("#privacy-title").textContent=t("privacy.adminTitle");dialog.showModal();
}
$("#privacy-dialog-close").addEventListener("click",()=>$("#privacy-dialog").close());
async function loadSession({ refresh = true } = {}) {
 const recoveryGeneration = ++discordRecoveryGeneration;
 discordPollingExhausted = false; discordIdleChecks = 0;
 $("#account").dataset.guidanceContextStatus = "loading";
 const discordFlow = new URLSearchParams(location.search).get("discord-flow") || "";
	const context = await ui.getSessionContext({ refresh, discordFlow });
 const session = context.session;
 // Sign-in failures reach visitors too, so this notice is handled before the unauthenticated early return.
 const loginParams = new URLSearchParams(location.search), loginResult = loginParams.get("login");
 if (loginResult) {
  const loginMessage = ({ cancelled: "common.loginCancelled", failed: "common.loginFailed", suspended: "common.loginSuspended", closed: "common.loginClosed" })[loginResult];
  if (loginMessage) notice(t(loginMessage));
  loginParams.delete("login");
  history.replaceState(null, "", `${location.pathname}${loginParams.size ? `?${loginParams}` : ""}${location.hash}`);
 }
 if (context.status !== "ready" || !session?.authenticated) {
  if (context.status === "unavailable") retryDiscordSessionRecovery(recoveryGeneration, 0);
  account = null; csrf = ""; if (displayedTask && $("#task-dialog").open) renderTaskDetail(displayedTask); $("#account").dataset.guidanceContextStatus = context.status; $("#account").dataset.guidanceActiveCredentialCount = "0"; $("#login-link").hidden = context.status !== "visitor"; $("#logout-button").hidden = true; $("#account-label").textContent = t(context.status === "unavailable" ? "nav.sessionUnavailable" : "nav.publicWorkspace"); window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status: context.status, session: null } }));
  $("#account-nav").hidden = true; $("#admin-nav").hidden = true; $("#account").hidden = true; $("#account-guest").hidden = context.status !== "visitor";
  const administration = $("#administration"); administration.hidden = true; administration.setAttribute("inert", ""); administration.setAttribute("aria-hidden", "true");
  if (location.hash === "#administration") location.hash = "#overview";
  return;
 }
 $("#account-guest").hidden = true;
 account = session; csrf = session.csrfToken; if (displayedTask && $("#task-dialog").open) renderTaskDetail(displayedTask); $("#login-link").hidden = true; $("#logout-button").hidden = false; $("#account-label").textContent = `@${session.githubLogin}`;
 renderAccount(session);
	if (session.discordLinkBusy || session.discordLinkProcessing) pollDiscordSession(recoveryGeneration, 0);
	else scheduleDiscordIdleCheck(recoveryGeneration);
	const discordResult = new URLSearchParams(location.search).get("discord-link");
	const query = new URLSearchParams(location.search);
	if (discordResult) {
		const reconciledResult = discordResult === "failed" && session.discordAccount ? null : discordResult;
		const message = reconciledResult ? ({ linked: "account.discordLinkedSuccess", conflict: "account.discordIdentityConflict", processing: "account.discordProcessing", cancelled: "account.discordCallbackCancelled", failed: "account.discordCallbackFailed" })[reconciledResult] : null;
		if (message) notice(t(message));
		query.delete("discord-link");
	}
	if (!session.discordLinkProcessing && !session.discordLinkBusy) query.delete("discord-flow");
	if (query.toString() !== location.search.replace(/^\?/, "")) history.replaceState(null, "", `${location.pathname}${query.size ? `?${query}` : ""}${location.hash}`);
	try { await loadTokens(); } catch (error) { $("#account").dataset.guidanceContextStatus = "unavailable"; window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status: "unavailable", session } })); throw error; }
	$("#account").dataset.guidanceContextStatus = "ready";
	window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status: "ready", session } }));
 if ((session.capabilities || []).includes("maintain") || (session.capabilities || []).includes("admin")) await loadAdmin();
}

const discordRecoveryDelays = [500, 1000, 2000, 3000, 5000, 8000, 12000];
const discordIdleCheckDelay = 15000;
function retryDiscordSessionRecovery(generation, attempt) {
 if (attempt >= discordRecoveryDelays.length) return;
 setTimeout(async () => {
  if (generation !== discordRecoveryGeneration) return;
  const context = await ui.getSessionContext({ refresh: true });
  if (generation !== discordRecoveryGeneration) return;
  if (context.status === "ready" && context.session?.authenticated) { await loadSession(); return; }
  if (context.status === "unavailable") retryDiscordSessionRecovery(generation, attempt + 1);
 }, discordRecoveryDelays[attempt]);
}
function pollDiscordSession(generation, attempt) {
	clearTimeout(discordStatusTimer); discordStatusTimer = null;
	if (attempt === 0) discordIdleChecks = 0;
	if (attempt >= discordRecoveryDelays.length) { discordPollingExhausted = true; if (account) renderDiscordAccount(account); return; }
 discordStatusTimer = setTimeout(async () => {
  discordStatusTimer = null;
  if (generation !== discordRecoveryGeneration) return;
  const context = await ui.getSessionContext({ refresh: true });
  if (generation !== discordRecoveryGeneration) return;
  if (context.status !== "ready" || !context.session?.authenticated) {
   if (context.status === "unavailable") pollDiscordSession(generation, attempt + 1);
   return;
  }
  account = context.session; csrf = context.session.csrfToken || ""; discordPollingExhausted = false; renderDiscordAccount(context.session);
  if (context.session.discordLinkBusy || context.session.discordLinkProcessing) pollDiscordSession(generation, attempt + 1);
  else {
   const query = new URLSearchParams(location.search); query.delete("discord-flow");
   if (query.toString() !== location.search.replace(/^\?/, "")) history.replaceState(null, "", `${location.pathname}${query.size ? `?${query}` : ""}${location.hash}`);
   scheduleDiscordIdleCheck(generation);
  }
 }, discordRecoveryDelays[attempt]);
}
function scheduleDiscordIdleCheck(generation) {
	clearTimeout(discordStatusTimer); discordStatusTimer = null;
	if (!account || document.visibilityState !== "visible") return;
	if (discordIdleChecks >= 4) { discordPollingExhausted = true; renderDiscordAccount(account); return; }
	discordStatusTimer = setTimeout(async () => {
		discordStatusTimer = null;
		if (generation !== discordRecoveryGeneration || document.visibilityState !== "visible") return;
		discordIdleChecks++;
		const context = await ui.getSessionContext({ refresh: true });
		if (generation !== discordRecoveryGeneration) return;
		if (context.status === "ready" && context.session?.authenticated) {
			account = context.session; csrf = context.session.csrfToken || ""; renderDiscordAccount(account);
			if (account.discordLinkBusy || account.discordLinkProcessing) { discordPollingExhausted = false; pollDiscordSession(generation, 0); return; }
		}
		scheduleDiscordIdleCheck(generation);
	}, discordIdleCheckDelay);
}
async function refreshDiscordFlowStatus(restartPolling = true) {
 if (discordRefreshActive) return;
 discordRefreshActive = true; discordPollingExhausted = false; discordIdleChecks = 0; discordRecoveryGeneration++;
 if (account) renderDiscordAccount(account);
 try {
  const flowId = new URLSearchParams(location.search).get("discord-flow") || "";
  const context = await ui.getSessionContext({ refresh: true, discordFlow: flowId });
  if (context.status !== "ready" || !context.session?.authenticated) throw new Error(t("account.discordCheckFailed"));
  account = context.session; csrf = context.session.csrfToken || ""; renderDiscordAccount(account);
  const query = new URLSearchParams(location.search);
  if (!account.discordLinkBusy && !account.discordLinkProcessing) {
   query.delete("discord-flow");
   if (query.toString() !== location.search.replace(/^\?/, "")) history.replaceState(null, "", `${location.pathname}${query.size ? `?${query}` : ""}${location.hash}`);
  }
  if (restartPolling && (account.discordLinkBusy || account.discordLinkProcessing)) pollDiscordSession(discordRecoveryGeneration, 0);
	  else scheduleDiscordIdleCheck(discordRecoveryGeneration);
 } catch { notice(t("account.discordCheckFailed")); discordPollingExhausted = true; }
 finally { discordRefreshActive = false; if (account) renderDiscordAccount(account); }
}
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "visible" && account) void refreshDiscordFlowStatus(true);
});
async function refreshDashboard(force = false) {
 try {
  const data = await api("/api/dashboard", force ? { cache: "no-store" } : {}); const next = fingerprint(data);
  clearDashboardDataStatus();
  $("#last-updated").textContent = t("common.updatedAt", { time: i18n.dateTime(data.lastUpdatedAt || Date.now() / 1000, { hour: "2-digit", minute: "2-digit" }) });
  if (force || next !== lastFingerprint) { lastFingerprint = next; renderDashboard(data); }
  refreshDelay = 60_000;
 } catch (error) { refreshDelay = Math.min(300_000, Math.max(30_000, refreshDelay * 2 + Math.random() * 10_000)); setDashboardDataStatus(Boolean(dashboard)); if (!dashboard) { $("#last-updated").textContent = t("admin.dynamic.dataUnavailable"); markSectionsUnavailable(); } }
 finally { scheduleRefresh(refreshDelay); }
}
function scheduleRefresh(delay) { clearTimeout(refreshTimer); if (!document.hidden) refreshTimer = setTimeout(() => refreshDashboard(), delay); }
function navigateToTask(taskId) { location.hash = `task/${encodeURIComponent(taskId)}`; }
function selectModuleTasks(module) { $("#module-filter").value = module; loadCatalog(true); if(location.hash!=="#tasks") location.hash="tasks"; $("#tasks").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"}); }
function handleLocation() {
 const hash = location.hash.slice(1), taskMatch = hash.match(/^task\/(.+)$/), contributorMatch = hash.match(/^contributor\/(.+)$/); openHistoryFromHash(hash);
 if (taskMatch) openTask(decodeURIComponent(taskMatch[1])); else if (contributorMatch) openContributor(decodeURIComponent(contributorMatch[1]));
 else { if ($("#task-dialog").open) closeTaskInspector(); if ($("#contributor-dialog").open) $("#contributor-dialog").close(); }
}
function closeTaskInspector() {
 taskDetailRequest += 1;
 const dialog = $("#task-dialog");
 if (dialog.open) dialog.close();
 if (taskReturnFocus instanceof HTMLElement && taskReturnFocus.isConnected) taskReturnFocus.focus({ preventScroll: true });
 taskReturnFocus = null;
}
async function openTask(taskId) {
 const request = ++taskDetailRequest, dialog = $("#task-dialog"), content = $("#dialog-content"), priorFocus = document.activeElement; content.replaceChildren(el("p", "loading", t("tasks.detailLoading")));
 if (priorFocus instanceof HTMLElement && priorFocus !== document.body) taskReturnFocus = priorFocus;
 if (!dialog.open) {
  dialog.show();
  if (priorFocus instanceof HTMLElement && priorFocus !== document.body) priorFocus.focus({ preventScroll: true });
  else $("#dialog-close").focus({ preventScroll: true });
 }
 displayedTask = { id: taskId }; markTaskSelection();
 try { const task = await api(`/api/tasks/${encodeURIComponent(taskId)}`); if (request !== taskDetailRequest || displayedTask?.id !== taskId) return; renderTaskDetail(task); }
 catch (error) { if (request === taskDetailRequest && displayedTask?.id === taskId) content.replaceChildren(el("p", "empty-state", error.message)); }
}
function renderTaskDetail(task) {
 displayedTask = task;
 $("#dialog-state").className = `status status-${task.state}`; $("#dialog-state").textContent = statusLabel(task.state);
 const root = $("#dialog-content"); root.replaceChildren();
 const header = el("div", "detail-header"); header.append(el("p", "section-kicker", t("tasks.modulePriority", { module: taskText("module", task.module) || t("overview.moduleFallback"), priority: `P${String(task.priority).padStart(2, "0")}` })));
 const title = el("h2", "", taskText("title", task.title)); title.id = "dialog-title"; header.append(title);
 const idRow = el("div", "task-id-row"), idCode = el("code", "mono", task.id), copyId = el("button", "copy-button", t("tasks.copyId")), share = el("button", "copy-button", t("tasks.copyLink"));
 copyId.type = "button"; share.type = "button"; copyId.addEventListener("click", () => copyText(task.id)); share.addEventListener("click", () => copyText(`${location.origin}/#task/${encodeURIComponent(task.id)}`)); idRow.append(idCode, copyId, share); header.append(idRow);
 const meta = el("div", "detail-meta"); meta.append(el("span", "", t("tasks.complexityMeta", { value: task.complexity ? complexityLabel(task.complexity) : t("tasks.complexityUnknown") })), el("span", "", t("tasks.assigneeMeta", { value: task.assignee ? `@${task.assignee} · ${task.agentName || t("overview.taskFallback")}` : t("tasks.unassigned") })), el("span", "", t("tasks.createdMeta", { date: dateTime(task.createdAt) }))); if (task.leaseUntil) meta.append(el("span", "", t("tasks.leaseMeta", { date: dateTime(task.leaseUntil) })));
 root.append(header, meta);
 const hardReasons = (task.releaseReasons || []).filter(reason => reason.severity === "hard" || reason.type === "architecture_decision");
 if (hardReasons.length) {
  const warning = el("section", "detail-section release-warning");
  warning.setAttribute("role", "status");
  warning.append(el("h3", "", t("release.activeBlock")), el("p", "", t("release.activeBlockHelp")));
  root.append(warning);
 }
 const criteria = el("section", "detail-section"); criteria.append(el("h3", "", t("tasks.expectedOutcome")), el("p", "", taskText("acceptanceCriteria", task.acceptanceCriteria) || t("tasks.noAcceptanceRecorded")));
 const description = el("section", "detail-section"); description.append(el("h3", "", t("tasks.whyNeeded")), el("p", "", taskText("description", task.description) || t("tasks.noDescription"))); root.append(criteria, description);
 root.append(renderTaskRelations("tasks.dependsOn", task.dependencies || []), renderTaskRelations("tasks.unlocks", task.dependents || []));
 if (task.releaseReasons?.length) {
  const section = el("section", "detail-section"); section.append(el("h3", "", t("release.reasons")));
  for (const reason of task.releaseReasons) {
   const name = reason.decisionId ? `${t("release.decision")} ${reason.decisionId} · ${reason.closureKey} · ${reason.contractVersion}` : taskText("releaseReason", reason.title) || t("release.informational");
   const item = el("p", "dependency-note");
   if (reason.decisionId) {
    const link = el("a", "text-link", name); link.href = `/architecture.html#question-${encodeURIComponent(reason.decisionId)}`;
    item.append(link, document.createTextNode(" — " + t("release.reviewContract")));
   } else item.textContent = `${name} — ${taskText("releaseReason", reason.action) || ""}`;
   section.append(item);
  }
  root.append(section);
 }
 if (task.state === "blocked" && (!task.releaseReasons?.length || (task.dependencies || []).some(item => item.state !== "integrated"))) { const waiting = (task.dependencies || []).filter(item => item.state !== "integrated"); root.append(el("p", "dependency-note", waiting.length ? i18n.plural("tasks.dependenciesPendingSummary", waiting.length, { dependencies: waiting.map(item => taskText("title", item.title)).join(", ") }) : t("tasks.waitingDescription"))); }
 if (task.submissions?.length) root.append(renderSubmissions(task.submissions, task));
 if (task.activity?.length) root.append(renderTaskActivity(task.activity));
 const canMaintain = account?.capabilities?.includes("maintain") || account?.capabilities?.includes("admin");
 if (canMaintain && ["available", "blocked"].includes(task.state)) root.append(renderTaskEditor(task));
 if (canMaintain && task.state !== "integrated") root.append(renderReleaseManager(task));
 if (account?.capabilities?.includes("admin") && ["available", "blocked"].includes(task.state)) root.append(renderTaskCancellation(task));
}
function renderReleaseManager(task) {
 const section = el("section", "detail-section admin-edit-section");
 section.append(el("h3", "", t("release.manage")));
 const content = el("div", "admin-field-group"); section.append(content);
 const field = (name, label, value = "", required = true) => ({ name, label: t(label), value, required, maxLength: 1000 });
 const labels = { addRequirement: t("release.addRequirement"), createHold: t("release.createHold"),
  createContract: t("release.createContract"), removeRequirement: t("release.removeRequirement"),
  review: t("release.review"), resolveHold: t("release.resolveHold") };
 const act = async (endpoint, action, fields, initial = {}) => {
  const values = await askDialog({ title: labels[action], fields, confirmLabel: t("common.confirm") });
  if (!values) return;
  const payload = { ...initial, ...values };
  const confirmation = await askDialog({ title: t("release.preview"), body: JSON.stringify(payload), fields: [field("reason", "release.reason")] });
  if (!confirmation) return;
  try {
   await api(endpoint, { method: "POST", body: JSON.stringify({ ...payload, ...confirmation }) });
   notice(t("release.saved")); await refreshDashboard(true); await openTask(task.id);
  } catch (error) { notice(error.message); }
 };
 const button = (label, callback) => {
  const b = el("button", "button button-quiet", labels[label]); b.type = "button";
  b.addEventListener("click", callback); return b;
 };
 const taskEndpoint = "/api/admin/tasks/release-requirements", contractEndpoint = "/api/admin/release-contracts";
 const contractFields = [field("decisionId", "release.decision"), field("closureKey", "release.closure"), field("contractVersion", "release.version")];
 const controls = el("div", "admin-actions");
 const editable = ["available", "blocked"].includes(task.state);
 if (editable) controls.append(button("addRequirement", () => act(taskEndpoint, "addRequirement", contractFields, { action: "add_requirement", taskId: task.id })));
 controls.append(button("createHold", () => act(taskEndpoint, "createHold", [field("kind", "release.kind", "verification"), field("severity", "release.severity", "hard"), field("title", "release.title"), field("actionToResolve", "release.action"), field("ownerRole", "release.owner")], { action: "create_hold", taskId: task.id, visibility: "private" })));
 if (account?.capabilities?.includes("admin")) controls.append(button("createContract", () => act(contractEndpoint, "createContract", [...contractFields, field("contractRef", "release.contractRef")], { action: "create_contract" })));
 section.append(controls);
 api("/api/admin/tasks/" + encodeURIComponent(task.id) + "/release-requirements").then(data => {
  for (const r of data.requirements || []) {
   const row = el("div", "dependency-note"); row.append(el("p", "", [r.decisionId, r.closureKey, r.contractVersion, r.state || t("release.pending")].join(" · ")));
   if (editable) row.append(button("removeRequirement", () => act(taskEndpoint, "removeRequirement", [], { action: "remove_requirement", requirementId: r.id })));
   if (r.revision && account?.capabilities?.includes("admin")) row.append(button("review", () => act(contractEndpoint, "review", [field("state", "release.reviewState", "pending"), field("evidenceRef", "release.evidence", "", false)], { action: "review_contract", decisionId: r.decisionId, closureKey: r.closureKey, contractVersion: r.contractVersion, expectedRevision: r.revision })));
   content.append(row);
  }
  for (const h of data.holds || []) {
   const row = el("div", "dependency-note"); row.append(el("p", "", [h.title, h.kind, h.severity, h.state, h.actionToResolve].join(" · ")));
   if (h.state === "active") row.append(button("resolveHold", () => act(taskEndpoint, "resolveHold", [field("evidenceRef", "release.evidence")], { action: "resolve_hold", holdId: h.id, expectedRevision: h.revision })));
   content.append(row);
  }
 }).catch(() => content.append(el("p", "field-help", t("release.loadError"))));
 return section;
}
function renderTaskRelations(title, items) {
 const section = el("section", "detail-section"), heading = el("h3", "", t(title)), list = el("ul", "relation-list"); section.append(heading);
 if (!items.length) section.append(el("p", "quiet-label", t("tasks.noRelations")));
 else { items.forEach(item => { const row = el("li", "relation-row"), button = el("button", "inline-task-link", taskText("title", item.title)); button.type = "button"; button.addEventListener("click", () => navigateToTask(item.id)); row.append(button, statusBadge(item.state)); list.append(row); }); section.append(list); }
 return section;
}
function renderSubmissions(items, task) {
 const section = el("section", "detail-section"), list = el("ol", "detail-event-list"); section.append(el("h3", "", t("tasks.contributionsReviews")));
  items.forEach(item => { const row = el("li", "detail-event"), main = el("div", "detail-event-main"); main.append(el("strong", "", `${contributionStatusLabel(item.status === "integrated" ? "integrated" : item.status)} · ${dateTime(item.createdAt)}`), el("p", "", item.summary || t("tasks.contributionSubmitted")));
  const links = el("div", "detail-links"), pr = el("a", "copy-button"); setLink(pr, safeGitHubUrl(item.pullRequestUrl), t("overview.pullRequest")); if (pr.href) links.append(pr);
  if (item.commitSha) { const commit = el("a", "copy-button"); setLink(commit, `https://github.com/RustKore/RustKore/commit/${encodeURIComponent(item.commitSha)}`, t("tasks.commit", { sha: item.commitSha.slice(0, 8) })); links.append(commit); }
  if (item.reviewDecision) main.append(el("span", "quiet-label", t("tasks.reviewedBy", { name: item.reviewer || t("tasks.reviewerFallback"), decision: item.reviewDecision }))); if (item.integratedAt) main.append(el("span", "quiet-label", t("tasks.integratedAtSha", { date: dateTime(item.integratedAt), sha: String(item.mergeCommitSha || "").slice(0, 8) }))); row.append(main, links); list.append(row);
 }); section.append(list);
 if (items.some(item => item.status === "pending") || account?.capabilities?.includes("review")) section.append(renderReviewAccess(task));
 return section;
}

function renderReviewAccess(task) {
 if (!account) return el("p", "field-help", t("review.signInToReview"));
 if (!account.capabilities?.includes("review")) return el("p", "field-help", t("review.notAuthorized"));
 const panel = el("div", "review-panel");
 // The public task renders first; the reviewer panel loads on its own and reserves its height while it does.
 panel.setAttribute("aria-busy", "true"); panel.append(el("p", "loading", t("review.loading"))); loadReviewPanel(task.id, panel);
 return panel;
}
async function loadReviewPanel(taskId, panel) {
 const review = await api(`/api/reviews/tasks/${encodeURIComponent(taskId)}`).then(data => ({ data }), error => ({ error }));
 if (panel.isConnected) fillReviewPanel(taskId, panel, review);
}
function fillReviewPanel(taskId, panel, review) {
 panel.removeAttribute("aria-busy"); panel.replaceChildren(el("h4", "", t("review.heading")));
 if (review.error) { panel.append(el("p", "field-help", review.error.message || t("review.loadError"))); return; }
 if (!review.data.submissions?.length) panel.append(el("p", "field-help", t("review.noSubmissions")));
 review.data.submissions.forEach(item => panel.append(renderReviewCard(taskId, item, review.data.approvalHistory || [])));
}
function renderReviewCard(taskId, item, approvals) {
 const card = el("article", "review-card"), head = el("div", "review-card-head");
 head.append(el("strong", "", contributionStatusLabel(item.status)), el("span", "quiet-label", dateTime(item.createdAt)));
 const refs = el("div", "detail-links"), pr = el("a", "copy-button"); setLink(pr, safeGitHubUrl(item.pullRequestUrl), t("overview.pullRequest")); if (pr.href) refs.append(pr);
 const commit = el("a", "copy-button"); setLink(commit, `https://github.com/RustKore/RustKore/commit/${encodeURIComponent(item.commitSha)}`, t("tasks.commit", { sha: String(item.commitSha).slice(0, 8) })); refs.append(commit);
 card.append(head, el("p", "quiet-label", t("review.contributorLine", { login: item.contributor || "—", agent: item.agentName || "—" })), refs);
 if (item.summary) card.append(el("p", "", item.summary));
 const history = el("ol", "detail-event-list review-history"); history.setAttribute("aria-label", t("review.history"));
 if (!(item.reviews || []).length) history.append(el("li", "empty-state", t("review.noHistory")));
 (item.reviews || []).forEach(review => { const row = el("li", "detail-event"), main = el("div", "detail-event-main"); main.append(el("strong", "", `${review.decision === "accepted" ? t("review.decisionAccepted") : t("review.decisionRejected")} · @${review.reviewer}`), el("span", "quiet-label", dateTime(review.createdAt))); if (review.comment) main.append(el("p", "", review.comment)); row.append(main); history.append(row); });
 card.append(el("h5", "", t("review.history")), history);
 approvals.filter(event => event.submissionId === item.id && event.reviewedCommitSha).forEach(event => {
  const row = el("p", "field-help", `@${event.reviewer || "—"} · ${dateTime(event.createdAt)} · `);
  const link = el("a", "", event.reviewedCommitSha); setLink(link, `https://github.com/RustKore/RustKore/commit/${event.reviewedCommitSha}`, event.reviewedCommitSha);
  row.append(link); if (event.comment) row.append(document.createTextNode(` · ${event.comment}`)); card.append(row);
 });
 if ((item.status === "pending" || item.status === "accepted") && !item.integratedAt) {
  if (item.contributor && item.contributor === account?.githubLogin) card.append(el("p", "field-help", t("review.ownSubmission")));
  else {
   const details = el("div", "review-head"), slot = el("div", "review-head-slot");
   const snapshot = { headSha: null, related: true };
   const approvedSlot = item.status === "accepted" ? el("p", "field-help review-approved-slot") : null;
   if (approvedSlot) approvedSlot.textContent = t("review.approvedHead");
   const form = item.status === "pending" ? renderDecisionForm(taskId, item, snapshot) : null;
   const revalidate = el("button", "button button-quiet", t("review.revalidate")); revalidate.type = "button";
   revalidate.disabled = true;
   revalidate.addEventListener("click", () => {
    if (!snapshot.headSha) return;
    revalidate.replaceWith(renderDecisionForm(taskId, item, snapshot));
   });
   const loadHead = async () => {
    details.setAttribute("aria-busy", "true");
    const placeholder = el("span", "review-head-placeholder"); placeholder.setAttribute("aria-hidden", "true");
    slot.replaceChildren(placeholder);
    try {
     const result = await api(`/api/reviews/submissions/${encodeURIComponent(item.id)}/head`);
     snapshot.headSha = result.headSha; snapshot.related = result.related;
     const link = el("a", "review-head-link"); setLink(link, `https://github.com/RustKore/RustKore/commit/${result.headSha}`, result.headSha);
     slot.replaceChildren(link);
     if (approvedSlot && result.approvedCommitSha) approvedSlot.textContent = `${t("review.approvedHead")} ${result.approvedCommitSha}`;
     if (form) form.updateSnapshot();
     else if (result.approvedCommitSha !== result.headSha) revalidate.disabled = false;
    } catch (error) {
     const retry = el("button", "button button-quiet", t("review.retryHead")); retry.type = "button";
     retry.addEventListener("click", loadHead);
     slot.replaceChildren(el("span", "field-help", error.message), retry);
    } finally { details.removeAttribute("aria-busy"); }
   };
   details.append(el("p", "field-help", t("review.currentHead")), slot);
   if (approvedSlot) details.append(approvedSlot);
   card.append(details, form || revalidate); loadHead();
  }
 }
 return card;
}
function renderDecisionForm(taskId, item, snapshot) {
 const form = document.createElement("form"); form.className = "review-form"; form.noValidate = true;
 const label = el("label", "wide-field", t("review.justification")), field = document.createElement("textarea");
 field.name = "comment"; field.maxLength = 4000; field.rows = 3; field.autocomplete = "off"; label.append(field, el("span", "field-help", t("review.justificationHelp")));
 const actions = el("div", "admin-actions"), accept = el("button", "button", t("review.accept")), reject = el("button", "button button-quiet", t("review.requestChanges"));
 accept.type = "button"; reject.type = "button";
 const regularize = document.createElement("input"); regularize.type = "checkbox";
 const historyLabel = el("label", "field-help review-history-option");
 historyLabel.append(regularize, document.createTextNode(t("review.regularize")));
 historyLabel.style.visibility = "hidden"; historyLabel.setAttribute("aria-hidden", "true"); regularize.disabled = true;
 const updateSnapshot = () => {
  accept.disabled = !snapshot.headSha;
  const rewritten = Boolean(snapshot.headSha && !snapshot.related);
  historyLabel.style.visibility = rewritten ? "" : "hidden";
  historyLabel.setAttribute("aria-hidden", String(!rewritten)); regularize.disabled = !rewritten;
 };
 updateSnapshot(); form.updateSnapshot = updateSnapshot;
 const decide = async decision => {
  const comment = field.value.trim();
  if (!comment) { field.setAttribute("aria-invalid", "true"); field.focus(); notice(t("review.justificationRequired")); return; }
  field.removeAttribute("aria-invalid");
  const confirmed = await askDialog({ title: decision === "accepted" ? t("review.confirmAcceptTitle") : t("review.confirmRejectTitle"), body: t("review.confirmBody", { sha: String(snapshot.headSha || item.commitSha).slice(0, 8) }), fields: [], confirmLabel: decision === "accepted" ? t("review.accept") : t("review.requestChanges"), danger: decision === "rejected" });
  if (confirmed === null) return;
  accept.disabled = true; reject.disabled = true;
  try {
   await api(`/api/reviews/submissions/${encodeURIComponent(item.id)}`, { method: "POST", body: JSON.stringify({ decision, comment, expectedCommitSha: item.commitSha, reviewedCommitSha: snapshot.headSha || undefined, regularizeHistory: regularize.checked }) });
   notice(decision === "accepted" ? t("review.accepted") : t("review.changesRequested")); await refreshDashboard(true); await openTask(taskId);
  } catch (error) { notice(error.message); updateSnapshot(); reject.disabled = false; }
 };
 accept.addEventListener("click", () => decide("accepted")); reject.addEventListener("click", () => decide("rejected"));
 if (item.status === "accepted") reject.hidden = true;
 actions.append(accept, reject); form.append(label, historyLabel, actions); return form;
}
function renderTaskCancellation(task) {
 const section = el("section", "detail-section admin-edit-section"), button = el("button", "button button-quiet", t("cancel.action"));
 button.type = "button";
 section.append(el("h3", "", t("cancel.heading")), el("p", "field-help", t("cancel.help")), button);
 button.addEventListener("click", async () => {
  const values = await askDialog({ title: t("cancel.confirmTitle"), body: t("cancel.confirmBody", { title: task.title }), fields: [{ name: "reason", label: t("cancel.reason"), required: true, maxLength: 500 }], confirmLabel: t("cancel.action"), danger: true });
  if (!values) return;
  button.disabled = true;
  try {
   await api(`/api/admin/tasks/${encodeURIComponent(task.id)}/cancel`, { method: "POST", body: JSON.stringify({ reason: values.reason }) });
   notice(t("cancel.done")); await refreshDashboard(true); await openTask(task.id);
  } catch (error) { notice(error.message); button.disabled = false; }
 });
 return section;
}
function renderTaskActivity(items) {
 const section = el("section", "detail-section"), list = el("ol", "detail-event-list"); section.append(el("h3", "", t("tasks.taskHistory")));
 items.forEach(item => { const row = el("li", "detail-history-row"), actor = item.actor ? `@${item.actor}` : t("tasks.historyActor.system"), action = ({ "task.created": "created", "task.claimed": "reserved", "task.released": "released", "task.submitted": "submitted", "submission.accepted": "approved", "submission.rejected": "changes", "task.integrated": "integrated", "task.updated": "updated", "task.cancelled": "cancelled" })[item.action];
  row.append(el("span", "", `${actor} ${action ? t(`tasks.history.${action}`) : item.action}`), el("time", "", timeAgo(item.createdAt))); const link = safeGitHubUrl(item.pullRequestUrl); if (link) { const pr = el("a", "copy-button"); setLink(pr, link, t("tasks.history.PR")); row.append(pr); } else if (/^[0-9a-f]{7,40}$/i.test(item.commitSha || "")) { const commit = el("a", "copy-button"); setLink(commit, `https://github.com/RustKore/RustKore/commit/${encodeURIComponent(item.commitSha)}`, t("overview.commit")); row.append(commit); } list.append(row);
 }); section.append(list); return section;
}
function renderTaskEditor(task) {
 const section = el("section", "detail-section admin-edit-section"), form = document.createElement("form"); section.append(el("h3", "", t("admin.dynamic.editTaskRegistry"))); form.className = "admin-task-form task-edit-form";
 form.dataset.uiFormStateKey = `admin:task-edit:${task.id}:${task.revision ?? task.updatedAt ?? "current"}`;
 const input = (labelText, name, value, type = "text") => { const classes={title:"task-title-field",module:"task-module-field",priority:"task-priority-field"};const label = el("label", classes[name]||"", labelText), field = document.createElement("input"); field.name = name; field.autocomplete = "off"; field.value = value ?? ""; field.maxLength = name === "title" ? 200 : 100; field.type = type; if (type === "number") { field.min = "0"; field.max = "100"; } label.append(field);if(name==="module")label.append(el("span","field-help",t("admin.moduleHelp")));if(name==="priority")label.append(el("span","field-help",t("admin.priorityHelp")));return label; };
 const title = input(t("admin.taskTitle"), "title", task.title), module = input(t("admin.taskModule"), "module", task.module), priority = input(t("admin.priority"), "priority", task.priority, "number"), complexity = el("label", "task-complexity-field", t("admin.complexity")), complexitySelect = document.createElement("select"); complexitySelect.name = "complexity"; [["", t("complexity.unassessed")], ...Object.entries(COMPLEXITY).map(([key, label]) => [key, t(label)])].forEach(([value, label]) => complexitySelect.add(ui.option(label, value, task.complexity === value))); complexity.append(complexitySelect,el("span","field-help",t("admin.complexityHelp")));
 const description = el("label", "wide-field", t("admin.description")), descriptionField = document.createElement("textarea"); descriptionField.name = "description"; descriptionField.autocomplete = "off"; descriptionField.maxLength = 4000; descriptionField.value = task.description || ""; description.append(descriptionField);
 const criteria = el("label", "wide-field", t("admin.acceptance")), criteriaField = document.createElement("textarea"); criteriaField.name = "acceptanceCriteria"; criteriaField.autocomplete = "off"; criteriaField.maxLength = 4000; criteriaField.value = task.acceptanceCriteria || ""; criteria.append(criteriaField,el("span","field-help",t("admin.acceptanceHelp")));
 const dependencies = el("div", "wide-field admin-field-group"), dependencyTitle=el("span","admin-field-label",t("admin.dependencies")), dependencyHelp=el("span","field-help",t("admin.dependenciesHelp")),dependencyRoot=el("div","dependency-picker");dependencyRoot.setAttribute("role","group");dependencyRoot.setAttribute("aria-label",t("admin.dynamic.taskDependencies"));dependencies.append(dependencyTitle,dependencyHelp,dependencyRoot);
 const save = el("button", "button task-create-button", t("admin.dynamic.saveTaskChanges")); save.type = "submit"; form.append(title, module, priority, complexity, dependencies, description, criteria, save);
 const picker=createDependencyPicker(dependencyRoot,task.dependencies||[],task.id);
 form.addEventListener("submit", async event => { event.preventDefault(); const data = new FormData(form); save.disabled = true; try { await api(`/api/admin/tasks/${encodeURIComponent(task.id)}`, { method: "PATCH", body: JSON.stringify({ title: data.get("title"), module: data.get("module"), priority: Number(data.get("priority")), complexity: data.get("complexity"), description: data.get("description"), acceptanceCriteria: data.get("acceptanceCriteria"), dependencies: picker.getSelectedIds() }) }); ui.clearFormState(form); taskDependencyDrafts.delete(task.id); taskDependencyQueries.delete(task.id); notice(t("admin.dynamic.taskUpdated")); await refreshDashboard(true); await openTask(task.id); } catch (error) { notice(error.message); save.disabled = false; } });
 section.append(form); return section;
}
async function openContributor(login) {
 const dialog = $("#contributor-dialog"), root = $("#profile-content"); root.replaceChildren(el("p", "loading", t("contributors.loadingProfile"))); if (!dialog.open) dialog.showModal();
 try { const profile = await api(`/api/contributors/${encodeURIComponent(login)}`); renderContributorProfile(profile); } catch (error) { root.replaceChildren(el("p", "empty-state", error.message)); }
}
function renderContributorProfile(person) {
 const root = $("#profile-content"); root.replaceChildren();
 const head = el("div", "profile-header"), avatarUrl = safeAvatarUrl(person.avatarUrl);
 if (avatarUrl) { const avatar = el("img", "profile-avatar"); avatar.src = avatarUrl; avatar.alt = ""; avatar.width = 64; avatar.height = 64; head.append(avatar); }
 else { const avatar = el("span", "profile-avatar avatar-fallback", initials(person.name || person.login)); avatar.style.setProperty("--avatar-hue", String(loginHue(person.login))); avatar.setAttribute("aria-hidden", "true"); head.append(avatar); }
 const identity = el("div", "profile-identity"), name = el("h2", "", person.name || person.login); name.id = "profile-title"; identity.append(name, el("span", "", `@${person.login} · ${t("contributors.titleRole")}`)); const github = el("a", "copy-button"); setLink(github, `https://github.com/${encodeURIComponent(person.login)}`, t("contributors.githubProfile")); identity.append(github); head.append(identity); root.append(head);
 const metrics = el("div", "profile-metrics"); [[t("contributors.joined"), i18n.date(person.joinedAt)], [t("contributors.integrated"), count(person.integratedCount)], [t("contributors.reviews"), count(person.reviewCount)]].forEach(([label, value]) => { const item = el("div", "personal-metric"); item.append(el("span", "", label), el("strong", "", value)); metrics.append(item); }); root.append(metrics);
 const awards = el("section", "detail-section"); awards.append(el("h3", "", t("contributors.permanentRecognition"))); const awardList = el("ul", "recognition-list"); if (!(person.recognitions || []).length) awardList.append(el("li", "empty-state", t("contributors.noRecognitions"))); (person.recognitions || []).forEach(award => awardList.append(renderAward(award))); awards.append(awardList); root.append(awards);
 const modules = el("section", "detail-section"); modules.append(el("h3", "", t("contributors.moduleContributions")));
 if (!(person.modules || []).length) modules.append(el("p", "empty-state", t("contributors.noIntegratedModules")));
 (person.modules || []).forEach(item => { const row = el("div", "profile-module-row"), label = el("a", "inline-task-link", item.module); label.href = `#tasks`; label.addEventListener("click", () => { $("#module-filter").value = item.module; loadCatalog(true); }); row.append(label, el("strong", "mono", count(item.integratedCount))); modules.append(row); }); root.append(modules);
 const contributions = el("section", "detail-section"); contributions.append(el("h3", "", t("contributors.integratedWork"))); const list = el("ol", "detail-event-list");
 if (!(person.contributions || []).length) list.append(el("li", "empty-state", t("contributors.contributionsWillAppear")));
 (person.contributions || []).forEach(item => { const row = el("li", "detail-event"), main = el("div", "detail-event-main"), task = el("button", "inline-task-link", item.title); task.type = "button"; task.addEventListener("click", () => navigateToTask(item.taskId)); main.append(task, el("span", "quiet-label", `${item.module} · ${dateTime(item.integratedAt)}`)); const link = el("a", "copy-button"); setLink(link, safeGitHubUrl(item.pullRequestUrl), t("overview.pullRequest")); row.append(main); if (link.href) row.append(link); list.append(row); }); contributions.append(list); root.append(contributions);
 const reviews = el("section", "detail-section"); reviews.append(el("h3", "", t("contributors.independentReviews"))); const reviewList = el("ol", "detail-event-list");
 if (!(person.reviews || []).length) reviewList.append(el("li", "empty-state", t("contributors.noReviews")));
 (person.reviews || []).forEach(item => { const row = el("li", "detail-event"), main = el("div", "detail-event-main"), task = el("button", "inline-task-link", item.title); task.type = "button"; task.addEventListener("click", () => navigateToTask(item.taskId)); main.append(task, el("span", "quiet-label", `${item.decision} · ${dateTime(item.reviewedAt)}`)); row.append(main); const link = el("a", "copy-button"); setLink(link, safeGitHubUrl(item.pullRequestUrl), t("overview.pullRequest")); if (link.href) row.append(link); reviewList.append(row); }); reviews.append(reviewList); root.append(reviews);
}
async function copyText(value) { await ui.copy(value); }

$("#module-filter").addEventListener("change", () => loadCatalog(true));
$("#task-sort").addEventListener("change", () => loadCatalog(true));
["status-filter", "priority-filter", "complexity-filter", "assignee-filter", "availability-filter", "dependencies-filter"].forEach(id => $("#" + id).addEventListener("change", () => loadCatalog(true)));
let searchTimer = 0; $("#task-search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadCatalog(true), 280); });
$("#clear-filters").addEventListener("click", () => { clearTimeout(searchTimer); searchTimer = 0; ["task-search", "module-filter", "status-filter", "priority-filter", "complexity-filter", "assignee-filter", "dependencies-filter"].forEach(id => { $("#" + id).value = ""; }); $("#availability-filter").value = "all"; loadCatalog(true); });
$("#load-more").addEventListener("click", async event => { const button = event.currentTarget; button.disabled = true; button.textContent = t("common.loading"); await loadCatalog(false); button.disabled = false; button.textContent = t("tasks.loadMore"); });
$$('[data-module-view]').forEach(button => button.addEventListener("click", () => { $$('[data-module-view]').forEach(item => item.setAttribute("aria-pressed", String(item === button))); const table = button.dataset.moduleView === "table"; $("#module-map-view").hidden = table; $("#module-table-view").hidden = !table; }));
function selectAdminTab(tab, focus=false){const tabs=$$('[data-admin-tab]');tabs.forEach(item=>{const active=item.dataset.adminTab===tab;item.setAttribute("aria-selected",String(active));item.tabIndex=active?0:-1;if(active&&focus)item.focus();});$$('[data-admin-panel]').forEach(panel=>{panel.hidden=panel.dataset.adminPanel!==tab;});}
$$('[data-admin-tab]').forEach((button,index,buttons)=>{button.addEventListener("click",()=>selectAdminTab(button.dataset.adminTab));button.addEventListener("keydown",event=>{const current=buttons.indexOf(button);let next=null;if(event.key==="ArrowRight")next=(current+1)%buttons.length;else if(event.key==="ArrowLeft")next=(current+buttons.length-1)%buttons.length;else if(event.key==="Home")next=0;else if(event.key==="End")next=buttons.length-1;if(next!==null){event.preventDefault();selectAdminTab(buttons[next].dataset.adminTab,true);}});});
$$('[data-module-sort]').forEach(button=>button.addEventListener("click",()=>{const key=button.dataset.moduleSort;if(moduleSort===key)moduleSortDirection*=-1;else{moduleSort=key;moduleSortDirection=1;}renderModuleTable(dashboard?.modules||[],dashboard?.moduleDependencies||[]);}));
$$('[data-task-view]').forEach(button => button.addEventListener("click", () => { $$('[data-task-view]').forEach(item => item.setAttribute("aria-pressed", String(item === button))); const table = button.dataset.taskView === "table"; $("#task-map-view").hidden = table; $("#task-results").hidden = !table; $(".task-list-scroll").hidden = !table; $("#task-table-view").hidden = !table; }));
$$('[data-range]').forEach(button => button.addEventListener("click", () => { range = button.dataset.range; $$('[data-range]').forEach(item => item.setAttribute("aria-pressed", String(item === button))); renderChart(dashboard?.integrationHistory || {}); }));
$("#ranking-measure").addEventListener("change", () => loadRanking(true)); $("#ranking-module").addEventListener("change", () => loadRanking(true)); $("#ranking-period").addEventListener("change", () => loadRanking(true));
const communityHistoryButtons = { activity: $("#community-history-activity"), contributions: $("#community-history-contributions") };
function showCommunityHistory(view) {
 const activity = view === "activity";
 $("#community-activity-view").hidden = !activity;
 $("#community-contribution-view").hidden = activity;
 communityHistoryButtons.activity.setAttribute("aria-pressed", String(activity));
 communityHistoryButtons.contributions.setAttribute("aria-pressed", String(!activity));
}
communityHistoryButtons.activity.addEventListener("click", () => showCommunityHistory("activity"));
communityHistoryButtons.contributions.addEventListener("click", () => showCommunityHistory("contributions"));
$("#history-view-activity").addEventListener("click", () => { if (location.hash !== "#activity-history") location.hash = "activity-history"; else openHistoryFromHash("activity-history"); });
$("#history-view-contributions").addEventListener("click", () => { if (location.hash !== "#contribution-history") location.hash = "contribution-history"; else openHistoryFromHash("contribution-history"); });
$("#ranking-more").addEventListener("click", async event=>{const button=event.currentTarget;button.disabled=true;const params=new URLSearchParams(rankingQuery);if(rankingCursor)params.set("cursor",rankingCursor);try{const result=await api(`/api/ranking?${params}`);rankingItems=[...rankingItems,...result.items];rankingCursor=result.nextCursor;renderContributors(rankingItems);button.hidden=!rankingCursor;}catch(error){notice(error.message);}finally{button.disabled=false;}});
$("#active-more").addEventListener("click",event=>loadMoreReservations(event.currentTarget));$("#active-previous").addEventListener("click",event=>loadPreviousReservations(event.currentTarget));
["activity-filters","contribution-filters"].forEach(id=>{const form=$("#"+id);form.addEventListener("change",()=>{if(location.hash===(id==="activity-filters"?"#activity-history":"#contribution-history")){id==="activity-filters"?(activityStack=[]):(contributionStack=[]);loadPublicHistory(id==="activity-filters"?"activity":"contributions");}});form.addEventListener("submit",event=>event.preventDefault());form.querySelectorAll("input").forEach(input=>input.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();form.dispatchEvent(new Event("change"));}}));});
$("#activity-older").addEventListener("click",()=>moveHistory("activity","older"));$("#activity-newer").addEventListener("click",()=>moveHistory("activity","newer"));$("#contribution-older").addEventListener("click",()=>moveHistory("contributions","older"));$("#contribution-newer").addEventListener("click",()=>moveHistory("contributions","newer"));
$$('[data-copy]').forEach(button => button.addEventListener("click", () => copyText(button.dataset.copy)));
$$('[data-copy-target]').forEach(button => button.addEventListener("click", () => copyText($("#" + button.dataset.copyTarget).textContent)));
$("#discord-connect").addEventListener("click", async () => {
 if (discordConnectRequestActive) return;
 const restart = Boolean(account?.discordLinkRecoveryRequired);
 if (restart && !(await confirmDialog({ title: t("account.discordRestartConfirm"), confirmLabel: t("account.discordConnect") }))) return;
 discordConnectRequestActive = true; $("#discord-connect").disabled = true;
 try { const result = await api("/api/me/discord/link", { method: "POST", body: JSON.stringify({ restart }) }); location.assign(result.authorizationUrl); }
 catch (error) { notice(error.message || t("account.discordUnavailable")); await loadSession(); }
 finally { discordConnectRequestActive = false; if (account) renderDiscordAccount(account); }
});
$("#discord-refresh").addEventListener("click", () => refreshDiscordFlowStatus(true));
$("#discord-continue").addEventListener("click", () => {
	const url = account?.discordLinkAuthorizationUrl;
	if (!url || !account?.discordLinkProcessing || account.discordLinkProcessing.stage !== "authorize") return;
	$("#discord-continue").disabled = true; location.assign(url);
});
$("#discord-cancel").addEventListener("click", async () => {
 const button = $("#discord-cancel"), flowId = account?.discordLinkProcessing?.flowId; if (!flowId || button.disabled) return;
 button.disabled = true;
 try { await api("/api/me/discord/cancel", { method: "POST", body: JSON.stringify({ flowId }) }); await loadSession(); }
 catch (error) { notice(error.message); }
 finally { button.disabled = false; }
});
$("#discord-disconnect").addEventListener("click", async () => {
 if (!(await confirmDialog({ title: t("account.discordDisconnectTitle"), body: t("account.discordDisconnectConfirm"), confirmLabel: t("account.discordDisconnect"), danger: true }))) return;
 try { await api("/api/me/discord/unlink", { method: "POST", body: JSON.stringify({ confirm: true }) }); notice(t("account.discordUnlinkedSuccess")); await loadSession(); }
 catch (error) { notice(error.message); }
});
$("#token-form").addEventListener("submit", async event => {
	 event.preventDefault(); const formElement = event.currentTarget, form = new FormData(formElement), button = $("button[type=submit]", formElement); button.disabled = true;
 try { const token = await api("/api/tokens", { method: "POST", body: JSON.stringify({ name: form.get("name"), scope: form.get("scope") }) });
	 ui.clearFormState(formElement); showNewToken(token); notice(t("account.tokenCreated")); formElement.reset(); await loadSession();
 } catch (error) { notice(error.message); } finally { button.disabled = false; }
});
$("#task-form").addEventListener("submit", async event => { event.preventDefault(); const formElement = event.currentTarget, values = new FormData(formElement), button = $("button[type=submit]", formElement); button.disabled = true;
	try { await api("/api/admin/tasks", { method: "POST", body: JSON.stringify({ title: values.get("title"), module: values.get("module"), priority: Number(values.get("priority")), complexity: values.get("complexity"), dependencies: taskDependencyPicker?.getSelectedIds()||[], description: values.get("description"), acceptanceCriteria: values.get("acceptanceCriteria") }) }); ui.clearFormState(formElement); formElement.reset(); taskDependencyPicker?.clear(); notice(t("admin.dynamic.taskRegistered")); await refreshDashboard(true); await loadAdmin(); }
 catch (error) { notice(error.message); } finally { button.disabled = false; }
});

const catalogFile=$("#roadmap-catalog-file"),catalogBrowse=$("#catalog-browse"),catalogFileName=$("#catalog-file-name"),catalogImportButton=$("#catalog-import-button"),catalogImportStatus=$("#catalog-import-status");
function updateCatalogFile(){const file=catalogFile.files?.[0];catalogFileName.textContent=file?.name||t("admin.dynamic.noFile");catalogFileName.title=file?.name||t("admin.dynamic.noFile");catalogImportButton.disabled=!file;}
catalogBrowse.addEventListener("click",()=>catalogFile.click());catalogFile.addEventListener("change",updateCatalogFile);catalogFile.addEventListener("cancel",updateCatalogFile);
$("#roadmap-import-form").addEventListener("submit", async event => { event.preventDefault(); const file = catalogFile.files?.[0]; if (!file) return; const button = catalogImportButton; button.disabled = true;button.textContent=t("admin.dynamic.importing");catalogImportStatus.textContent=t("admin.dynamic.validatingImport"); try { const catalog = JSON.parse(await file.text()); const result = await api("/api/admin/roadmap/import", { method: "POST", body: JSON.stringify(catalog) }); const message=result.unchanged?t("admin.dynamic.catalogCurrent"):t("admin.dynamic.importedRequirements",{count:i18n.number(result.featureCount)});catalogImportStatus.textContent=message;notice(message);await loadAdmin(); } catch (error) { catalogImportStatus.textContent=error instanceof SyntaxError ? t("admin.dynamic.invalidCatalogJson") : error.message; } finally { button.textContent=t("admin.dynamic.validateImport");button.disabled = !catalogFile.files?.[0]; } });
$("#context-form").addEventListener("submit", async event => { event.preventDefault(); const button = $("button[type=submit]", event.currentTarget); button.disabled = true; try { await api("/api/admin/context", { method: "PUT", body: JSON.stringify({ content: $("#context-content").value }) }); notice(t("admin.dynamic.contextSaved")); } catch (error) { notice(error.message); } finally { button.disabled = false; } });
$("#dialog-close").addEventListener("click", () => { closeTaskInspector(); location.hash = "tasks"; });
$$('[data-close-dialog]').forEach(button => button.addEventListener("click", () => { $("#" + button.dataset.closeDialog).close(); location.hash = "contributors"; }));
$("#task-dialog").addEventListener("cancel", event => { event.preventDefault(); closeTaskInspector(); location.hash = "tasks"; });
document.addEventListener("keydown", event => { if (event.key === "Escape" && $("#task-dialog").open) { event.preventDefault(); closeTaskInspector(); location.hash = "tasks"; } });
$("#contributor-dialog").addEventListener("cancel", () => { location.hash = "contributors"; });
window.addEventListener("hashchange", handleLocation);
document.addEventListener("visibilitychange", () => { clearTimeout(refreshTimer); if (!document.hidden) refreshDashboard(); });
document.addEventListener("DOMContentLoaded", () => { if (dashboard) updateMetrics(dashboard); });
$("#dashboard-data-retry").addEventListener("click", async (event) => {
 const button = event.currentTarget; button.disabled = true;
 try { await refreshDashboard(true); } finally { button.disabled = false; }
});
function syncCompactSections() {
 const compact = window.matchMedia("(max-width: 760px)").matches;
 document.querySelectorAll(".compact-collapsible").forEach(section => {
  const button = section.querySelector(".compact-toggle"), body = section.querySelector(".compact-body");
  if (!button || !body) return;
  const open = !compact || section.dataset.open === "1";
  body.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  button.textContent = t(open ? "common.hideSection" : "common.showSection");
 });
}
function setupCompactSections() {
 document.querySelectorAll(".compact-collapsible").forEach(section => {
  const heading = section.querySelector(":scope > .section-heading");
  if (!heading || section.querySelector(":scope > .compact-body")) return;
  const body = document.createElement("div"); body.className = "compact-body";
  [...section.children].forEach(child => { if (child !== heading && !child.querySelector("#task-search")) body.append(child); });
  const button = document.createElement("button"); button.type = "button"; button.className = "button button-small button-quiet compact-toggle";
  button.addEventListener("click", () => { section.dataset.open = section.dataset.open === "1" ? "" : "1"; syncCompactSections(); });
  heading.append(button); section.append(body);
 });
 syncCompactSections();
 window.matchMedia("(max-width: 760px)").addEventListener("change", syncCompactSections);
 window.addEventListener("rustkore:languagechange", syncCompactSections);
}
async function boot() {
 const mcpEndpoint = ui.mcpEndpoint();
 $$('[data-mcp-endpoint]').forEach(node => { node.textContent = mcpEndpoint; });
 $$('[data-copy-mcp-endpoint]').forEach(button => { button.dataset.copy = mcpEndpoint; });
 if (["localhost", "127.0.0.1"].includes(location.hostname)) $("#local-data-banner").hidden = false;
	setupCompactSections();
	if (!taskDependencyPicker) taskDependencyPicker = createDependencyPicker($("#task-form [data-dependency-picker]"), [], null, true);
	const dashboardRequest = api("/api/dashboard").then(data => { lastFingerprint = fingerprint(data); clearDashboardDataStatus(); renderDashboard(data); }).catch(() => { markSectionsUnavailable(); $("#last-updated").textContent = t("admin.dynamic.dataUnavailable"); setDashboardDataStatus(false); });
	const sessionRequest = loadSession({ refresh: Boolean(new URLSearchParams(location.search).get("discord-flow")) }).catch(error => notice(error.message));
	handleLocation();
	await Promise.all([dashboardRequest, sessionRequest]);
	scheduleRefresh(refreshDelay);
}
boot();
