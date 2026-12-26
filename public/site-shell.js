(() => {
	const ui = window.RustKoreUI;
	const i18n = window.RustKoreI18n;
	if (!ui || !i18n) return;
	const $ = (selector) => document.querySelector(selector);
	const header = document.querySelector(".site-header");
	const login = $("#login-link");
	const account = $("#account-nav");
	const admin = $("#admin-nav");
	const logout = $("#logout-button");
	const sessionError = $("#account-session-error");
	const sessionRetry = $("#session-retry");
	const label = $("#account-label");
	const menu = $(".account-menu");
	const root = document.documentElement;
	const backToTop = document.body && typeof document.createElement === "function" ? document.createElement("button") : null;
	if (backToTop) {
		backToTop.type = "button";
		backToTop.className = "back-to-top";
		backToTop.textContent = "↑";
		backToTop.setAttribute("aria-label", i18n.t("home.top"));
		backToTop.title = i18n.t("home.top");
		backToTop.hidden = true;
		backToTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
		document.body.append(backToTop);
		const syncBackToTop = () => { backToTop.hidden = window.scrollY < 420; };
		window.addEventListener("scroll", syncBackToTop, { passive: true });
		syncBackToTop();
	}
	let accountSession = null;

	function setAccountLabel(value) {
		if (label) label.textContent = value;
		const summary = menu?.querySelector("summary");
		if (!summary) return;
		if (typeof summary.setAttribute === "function") summary.setAttribute("aria-label", value);
		if ("title" in summary) summary.title = value;
	}

	function syncAnchorOffset(force = false) {
		if (!header || !root) return;
		// Preserve the CSS viewport offset while an initial deep link is settling.
		// A translated header can resize after the browser positions the fragment;
		// rewriting scroll-padding then moves the whole page a second time.
		if (location.hash && !force) return;
		const height = Math.ceil(header.getBoundingClientRect().height);
		root.style.setProperty("--site-header-anchor-offset", `${height}px`);
	}

	if (header) {
		syncAnchorOffset();
		if (typeof ResizeObserver === "function") {
			const headerObserver = new ResizeObserver(syncAnchorOffset);
			headerObserver.observe(header);
		} else {
			window.addEventListener("resize", () => syncAnchorOffset(true), { passive: true });
		}
		if (typeof ResizeObserver === "function") window.addEventListener("resize", () => syncAnchorOffset(true), { passive: true });
	}

	(function setupMobileNavigation() {
	 const toggle = $(".nav-toggle"), siteNav = $("#site-nav");
	 if (!toggle || !siteNav) return;
	 const setOpen = open => { siteNav.classList.toggle("is-open", open); toggle.setAttribute("aria-expanded", String(open)); };
	 toggle.addEventListener("click", () => setOpen(!siteNav.classList.contains("is-open")));
	 siteNav.addEventListener("click", event => { if (event.target.closest("a")) setOpen(false); });
	 document.addEventListener("keydown", event => { if (event.key === "Escape" && siteNav.classList.contains("is-open")) { setOpen(false); toggle.focus(); } });
	})();

	function setActiveNavigation() {
		if (!header) return;
		const path = location.pathname;
		const anchors = [...header.querySelectorAll("nav a")];
		let current = null;
		if (path === "/roadmap" || path.endsWith("/roadmap.html")) current = anchors.find((link) => link.getAttribute("href") === "/roadmap.html");
		else if (path === "/architecture" || path.endsWith("/architecture.html")) current = anchors.find((link) => link.getAttribute("href") === "/architecture.html");
		else {
			const hash = location.hash.replace(/^#/, "").split("/")[0];
			const area = ["account", "administration"].includes(hash) ? "" : hash === "tasks" || hash === "task" ? "tasks" : ["community", "contributors", "contributor", "get-started", "get-started-credential", "activity-history", "contribution-history"].includes(hash) ? "community" : "overview";
			current = area ? anchors.find((link) => link.hash === `#${area}`) : null;
		}
		for (const link of anchors) {
			if (link === current) { link.classList.add("current-page"); link.setAttribute("aria-current", "page"); }
			else { link.classList.remove("current-page"); link.removeAttribute("aria-current"); }
		}
	}

	async function updateAccount({ refresh = false, retry = false } = {}) {
		const { status, session } = await ui.getSessionContext({ refresh });
		if (!login || !logout) return;
		const authenticated = Boolean(session?.authenticated);
		accountSession = authenticated ? session : null;
		const visitor = status === "visitor";
		login.hidden = !visitor;
		logout.hidden = !authenticated;
		if (sessionError) sessionError.hidden = status !== "unavailable";
		if (sessionRetry) sessionRetry.hidden = status !== "unavailable";
		if (account) account.hidden = !authenticated;
		const capabilities = new Set(session?.capabilities || []);
		if (admin) admin.hidden = !(capabilities.has("maintain") || capabilities.has("admin"));
		setAccountLabel(authenticated ? `@${session.githubLogin}` : visitor ? i18n.t("nav.publicWorkspace") : i18n.t("nav.sessionUnavailable"));
		if (typeof menu?.setAttribute === "function") menu.setAttribute("data-session-state", status);
		if (typeof menu?.removeAttribute === "function") menu.removeAttribute("aria-busy");
		if (menu && !retry) menu.open = false;
		window.dispatchEvent(new CustomEvent("rustkore:accountcontextchange", { detail: { status, session: authenticated ? session : null, retry } }));
	}

	sessionRetry?.addEventListener("click", async () => {
		sessionRetry.disabled = true;
		menu?.setAttribute("aria-busy", "true");
		try { await updateAccount({ refresh: true, retry: true }); }
		finally { sessionRetry.disabled = false; }
	});

	document.addEventListener("DOMContentLoaded", () => {
		if (accountSession && label) {
			setAccountLabel(`@${accountSession.githubLogin}`);
		}
	});

	logout?.addEventListener("click", async () => {
		logout.disabled = true;
		try {
			const session = await ui.getSession();
			await ui.request("/api/logout", { method: "POST" }, { csrfToken: session?.csrfToken, includeOrigin: true });
			ui.resetSession();
			location.assign(location.pathname === "/architecture" || location.pathname.endsWith("/architecture.html") ? (location.pathname === "/architecture" ? "/architecture" : "/architecture.html") : location.pathname === "/roadmap" || location.pathname.endsWith("/roadmap.html") ? (location.pathname === "/roadmap" ? "/roadmap" : "/roadmap.html") : "/");
		} catch (error) { ui.notice(error.message); logout.disabled = false; }
	});

	i18n.bindSelect();
	window.addEventListener("rustkore:languagechange", () => { if (backToTop) { backToTop.setAttribute("aria-label", i18n.t("home.top")); backToTop.title = i18n.t("home.top"); } });
	setActiveNavigation();
	window.addEventListener("hashchange", setActiveNavigation);
	window.addEventListener("rustkore:languagechange", () => { setActiveNavigation(); updateAccount(); });
	updateAccount();
})();
