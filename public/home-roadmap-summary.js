import { translatePublicContent } from "/content-i18n.js";

const i18n = window.RustKoreI18n;
const localHost = ["localhost", "127.0.0.1", "::1"].includes(location.hostname);
let roadmap;

function publicText(item, field) {
  return translatePublicContent("milestone", item.id, field, item[field] || "", i18n.locale);
}

function milestoneLabel(item) {
  if (!item) return "";
  const name = publicText(item, "name");
  return item.targetVersion ? `${name} · ${item.targetVersion}` : name;
}

function render() {
  if (!roadmap) return;
  const milestones = roadmap.milestones || [];
  const current = milestones.find((item) => item.status === "developing") || milestones.find((item) => !item.complete) || milestones.at(-1);
  const next = current ? milestones.slice(milestones.indexOf(current) + 1).find((item) => !item.complete) : null;
  const $ = (id) => document.getElementById(id);
  $("hero-stage-label").textContent = current ? i18n.t(current.status === "developing" ? "home.stageDeveloping" : "home.stagePlanned", { milestone: publicText(current, "name") }) : i18n.t("home.noMilestones");
  $("home-current-milestone").textContent = current ? milestoneLabel(current) : i18n.t("home.noMilestones");
  $("home-current-objective").textContent = current ? publicText(current, "objective") : i18n.t("home.noMilestones");
  $("home-next-milestone").textContent = next ? milestoneLabel(next) : i18n.t("home.noNextMilestone");
  $("home-next-objective").textContent = next ? publicText(next, "objective") : i18n.t("home.noNextMilestone");
  const blockers = Number(current?.blockedFeatureCount || 0);
  $("home-blocker-count").textContent = i18n.t(blockers === 1 ? "home.blockedFeatureOne" : "home.blockedFeatureCount", { count: i18n.number(blockers) });
  $("home-release-summary").removeAttribute("aria-busy");
  document.querySelectorAll("#home-release-summary [data-loading-slot]").forEach(node => { node.removeAttribute("data-loading-slot"); node.removeAttribute("aria-hidden"); });
}

async function load() {
  const url = new URL("/api/roadmap", location.origin);
  if (localHost && new URLSearchParams(location.search).get("scenario") === "demo") url.searchParams.set("scenario", "demo");
  try {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error(`Roadmap request failed (${response.status})`);
    roadmap = await response.json();
    render();
  } catch {
    document.getElementById("home-release-summary")?.removeAttribute("aria-busy");
    for (const id of ["home-current-milestone", "home-current-objective", "home-next-milestone", "home-next-objective", "home-blocker-count"]) {
      const element = document.getElementById(id);
      if (element) { element.textContent = i18n.t("home.statusUnavailable"); element.removeAttribute("data-loading-slot"); element.removeAttribute("aria-hidden"); }
    }
  }
}

window.addEventListener("rustkore:languagechange", render);
load();
