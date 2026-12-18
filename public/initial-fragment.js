if (location.hash) {
	document.documentElement.dataset.initialFragment = "true";
	document.addEventListener("DOMContentLoaded", () => requestAnimationFrame(() => requestAnimationFrame(() => delete document.documentElement.dataset.initialFragment)), { once: true });
}
