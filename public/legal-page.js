(() => {
	document.documentElement.classList.add("js");
	const i18n = window.RustKoreI18n;
	if (!i18n) return;
	const params = new URLSearchParams(location.search);
	const requested = params.get("lang");
	if (requested === "en" || requested === "pt-BR") {
		if (i18n.locale !== requested) i18n.setLocale(requested);
	} else if (i18n.locale === "pt-BR") {
		params.set("lang", "pt-BR");
		location.replace(`${location.pathname}?${params.toString()}${location.hash}`);
		return;
	}
	const select = document.querySelector("#language-select");
	if (select) select.value = i18n.locale;
	window.addEventListener("rustkore:languagechange", (event) => {
		const locale = event.detail?.locale;
		if (locale !== "en" && locale !== "pt-BR") return;
		const next = new URL(location.href);
		next.searchParams.set("lang", locale);
		location.assign(next.toString());
	});
})();
