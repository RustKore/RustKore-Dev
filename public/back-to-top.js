(() => {
	const init = () => {
		if (document.querySelector(".back-to-top")) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "back-to-top";
		button.textContent = "↑";
		button.setAttribute("aria-label", "Back to top");
		button.hidden = true;
		document.body.append(button);

		const update = () => {
			button.hidden = window.scrollY < Math.max(240, window.innerHeight * 0.45);
		};
		const updateLabel = () => {
			const portuguese = document.documentElement.lang.toLowerCase().startsWith("pt");
			button.setAttribute("aria-label", portuguese ? "Voltar ao topo" : "Back to top");
			button.title = portuguese ? "Voltar ao topo" : "Back to top";
		};
		button.addEventListener("click", () => {
			const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
		});
		window.addEventListener("scroll", update, { passive: true });
		new MutationObserver(updateLabel).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
		updateLabel();
		update();
	};

	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
	else init();
})();
