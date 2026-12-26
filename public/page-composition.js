const homeViews = new Set(["", "#overview", "#program-cycle", "#home-map", "#current-stage", "#pipeline", "#community"]);

function pageViewForHash(hash) {
  if (homeViews.has(hash)) return "home";
  if (hash === "#contributors" || hash.startsWith("#contributor/")) return "community";
  if (hash === "#tasks" || hash.startsWith("#task/")) return "tasks";
  if (hash === "#get-started" || hash === "#get-started-credential") return "onboarding";
  if (hash === "#account") return "account";
  if (hash === "#administration") return "admin";
  if (hash === "#project-map") return "project-map";
  if (hash === "#activity-history") return "activity-history";
  if (hash === "#contribution-history") return "contribution-history";
  return document.body.dataset.pageView || "home";
}

function syncPageView() {
  document.body.dataset.pageView = pageViewForHash(location.hash);
}

window.addEventListener("hashchange", syncPageView);
document.addEventListener("DOMContentLoaded", syncPageView);
syncPageView();
