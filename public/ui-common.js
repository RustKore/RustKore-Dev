(() => {
	const svgNamespace = "http://www.w3.org/2000/svg";
	let sessionPromise = null;
	const pendingNotices = new WeakMap();

	function el(tag, attributes = {}, content, ...children) {
		const node = document.createElement(tag);
		for (const [name, value] of Object.entries(attributes || {})) {
			if (value === undefined || value === null || value === false) continue;
			if (name.toLowerCase().startsWith("on")) continue;
			if (name === "class") node.className = String(value);
			else if (name === "dataset" && typeof value === "object") Object.assign(node.dataset, value);
			else if (name in node && !name.startsWith("aria-") && !name.startsWith("data-")) node[name] = value;
			else node.setAttribute(name, value === true ? "" : String(value));
		}
		if (content instanceof Node) node.append(content);
		else if (content !== undefined && content !== null && content !== "") node.textContent = String(content);
		if (children.length) node.append(...children);
		return node;
	}
	function option(label, value, selected = false) {
		const node = document.createElement("option");
		node.value = String(value ?? "");
		node.textContent = String(label ?? "");
		node.selected = Boolean(selected);
		return node;
	}
	function svg(tag, attributes = {}, text) {
		const node = document.createElementNS(svgNamespace, tag);
		for (const [name, value] of Object.entries(attributes || {})) if (value !== undefined && value !== null) node.setAttribute(name, String(value));
		if (text !== undefined && text !== null) node.textContent = String(text);
		return node;
	}
	function localizeError(status, body) {
		const i18n = window.RustKoreI18n;
		const message = String(body?.error || "");
		const normalized = message.toLowerCase();
		const t = (key) => i18n?.t(key);
		if (status === 401) return t(/expired|session/i.test(message) ? "common.sessionExpired" : "common.authenticationRequired");
		if (status === 403) return t("common.permissionDenied");
		if (status === 409) {
			if (/revision|changed concurrently|reload and retry|changed since you opened/i.test(normalized)) return t("common.revisionConflict");
			if (/evidence/.test(normalized)) return t("common.evidenceRequired");
			if (/dependenc/.test(normalized)) return t(/unsatisfied|pending|blocked|waiting/.test(normalized) ? "common.dependenciesPending" : "common.invalidDependencies");
			if (/already exists|already (?:linked|recorded)/.test(normalized)) return t("common.alreadyExists");
			return t("common.stateConflict");
		}
		if (status === 400 || status === 422) {
			if (/evidence url/.test(normalized)) return t("common.invalidEvidenceUrl");
			if (/dependenc/.test(normalized)) return t("common.invalidDependencies");
			if (/malformed json/.test(normalized)) return t("common.malformedRequest");
			if (/unsupported .* field/.test(normalized)) return t("common.unsupportedField");
			return t("common.invalidInput");
		}
		if (status === 429) return t("common.rateLimited");
		if (status === 503 || status === 502) return t("common.serviceUnavailable");
		return message || `Request failed (${status}).`;
	}
	async function request(url, options = {}, config = {}) {
		const headers = new Headers(options.headers || {}), method = String(options.method || "GET").toUpperCase();
		if (options.body && !(options.body instanceof FormData) && !headers.has("content-type")) headers.set("content-type", "application/json");
		if (["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
			if (config.csrfToken) headers.set(config.csrfHeader || "x-csrf-token", config.csrfToken);
			if (config.includeOrigin) headers.set("origin", location.origin);
		}
		let response;
		try { response = await fetch(url, { ...options, method, headers, credentials: options.credentials || "same-origin" }); }
		catch { throw Object.assign(new Error(window.RustKoreI18n?.t("common.serviceUnavailable") || "The service is temporarily unavailable."), { status: 0, code: "network_error" }); }
		const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
		if (!response.ok) {
			throw Object.assign(new Error(localizeError(response.status, body)), { status: response.status, code: body.code || null, details: body });
		}
		return body;
	}
	function getSession({ refresh = false } = {}) {
		if (refresh || !sessionPromise) sessionPromise = request("/api/me").then(value => value?.authenticated ? value : null).catch(() => null);
		return sessionPromise;
	}
	function resetSession() { sessionPromise = null; }
	function notice(message, target) {
		const box = target || document.querySelector("#notice, #roadmap-notice, #architecture-notice");
		if (!box) return;
		const oldTimer = pendingNotices.get(box);
		if (oldTimer) clearTimeout(oldTimer);
		box.textContent = String(message || "");
		box.hidden = false;
		box.classList.add("show", "visible");
		pendingNotices.set(box, setTimeout(() => { box.classList.remove("show", "visible"); if (box.tagName === "P") box.hidden = true; }, 3600));
	}
	async function copy(value) {
		try {
			await navigator.clipboard.writeText(String(value));
			notice(window.RustKoreI18n?.t("common.copied") || "Copied to clipboard.");
			return true;
		} catch {
			notice(window.RustKoreI18n?.t("common.copyUnavailable") || "Clipboard access is unavailable in this browser.");
			return false;
		}
	}
	async function withSubmitButton(button, action) {
		if (button) button.disabled = true;
		try { return await action(); }
		finally { if (button) button.disabled = false; }
	}
	function onLanguageChange(callback) { window.addEventListener("rustkore:languagechange", callback); }

	window.RustKoreUI = { el, svg, option, request, getSession, resetSession, notice, copy, withSubmitButton, onLanguageChange };
})();
