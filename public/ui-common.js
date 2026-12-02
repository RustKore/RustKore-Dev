(() => {
	const svgNamespace = "http://www.w3.org/2000/svg";
	let sessionPromise = null;
	const pendingNotices = new WeakMap();
	const booleanAttributes = new Set(["allowfullscreen", "async", "autofocus", "autoplay", "checked", "controls", "default", "defer", "disabled", "formnovalidate", "hidden", "inert", "ismap", "itemscope", "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected"]);

	function el(tag, attributes = {}, content, ...children) {
		const node = document.createElement(tag);
		for (const [name, value] of Object.entries(attributes || {})) {
			if (value === undefined || value === null) continue;
			if (name.toLowerCase().startsWith("on")) continue;
			if (name === "class") node.className = String(value);
			else if (name === "dataset" && typeof value === "object") Object.assign(node.dataset, value);
			else if (booleanAttributes.has(name.toLowerCase())) {
				const enabled = value === "" || Boolean(value);
				if (name in node && typeof node[name] === "boolean") node[name] = enabled;
				if (enabled) node.setAttribute(name, "");
				else node.removeAttribute(name);
			}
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
	function preserveFormState(render, root = document) {
		const forms = [...root.querySelectorAll("form")];
		const formKeys = new Map();
		const snapshots = forms.map((form, formIndex) => {
			const key = form.id || form.dataset.uiFormStateKey || form.getAttribute("name") || form.className || "form";
			const occurrence = formKeys.get(key) || 0; formKeys.set(key, occurrence + 1);
			const controlOccurrences = new Map();
			const controls = [...form.querySelectorAll("input, textarea, select")].map((control) => {
				const controlKey = control.id || control.name || `${control.tagName.toLowerCase()}:${control.type || ""}`;
				const controlOccurrence = controlOccurrences.get(controlKey) || 0; controlOccurrences.set(controlKey, controlOccurrence + 1);
				return {
					key: controlKey, occurrence: controlOccurrence, tag: control.tagName, type: control.type,
					value: control.type === "file" ? undefined : control.value,
					checked: "checked" in control ? control.checked : undefined,
					selected: control.tagName === "SELECT" && control.multiple ? [...control.selectedOptions].map((option) => option.value) : undefined,
					invalid: control.getAttribute("aria-invalid"), describedBy: control.getAttribute("aria-describedby"),
					selection: typeof control.selectionStart === "number" ? [control.selectionStart, control.selectionEnd, control.selectionDirection] : undefined,
				};
			});
			const buttons = [...form.querySelectorAll("button")].map((button, index) => ({ index, disabled: button.disabled }));
			const activeControls = [...form.querySelectorAll("input, textarea, select")];
			const active = document.activeElement && form.contains(document.activeElement) ? activeControls.findIndex((control) => control === document.activeElement) : -1;
			return { key, occurrence, formIndex, controls, active, buttons, busy: form.getAttribute("aria-busy"), details: [...form.querySelectorAll("details")].map((detail, index) => ({ index, open: detail.open })), messages: [...form.querySelectorAll('[role="alert"], [role="status"]')].map((message, index) => ({ index, text: message.textContent, hidden: message.hidden })) };
		});
		const restore = () => {
			const currentForms = [...root.querySelectorAll("form")];
			for (const snapshot of snapshots) {
				const matches = currentForms.filter((form) => (form.id || form.dataset.uiFormStateKey || form.getAttribute("name") || form.className || "form") === snapshot.key);
				const form = matches[snapshot.occurrence] || currentForms[snapshot.formIndex];
				if (!form) continue;
				form.setAttribute("aria-busy", snapshot.busy ?? "");
				if (snapshot.busy === null) form.removeAttribute("aria-busy");
				const controls = [...form.querySelectorAll("input, textarea, select")];
				for (const saved of snapshot.controls) {
					const control = controls.find((candidate, index) => (candidate.id || candidate.name || `${candidate.tagName.toLowerCase()}:${candidate.type || ""}`) === saved.key && controls.slice(0, index).filter((prior) => (prior.id || prior.name || `${prior.tagName.toLowerCase()}:${prior.type || ""}`) === saved.key).length === saved.occurrence);
					if (!control || control.tagName !== saved.tag || control.type !== saved.type || saved.value === undefined) continue;
					if (control.tagName === "SELECT" && control.multiple && saved.selected) {
						const selected = new Set(saved.selected); for (const option of control.options) option.selected = selected.has(option.value);
					} else if (control.tagName === "INPUT" && ["checkbox", "radio"].includes(control.type)) control.checked = Boolean(saved.checked);
					else control.value = saved.value;
					if (saved.invalid === null) control.removeAttribute("aria-invalid"); else control.setAttribute("aria-invalid", saved.invalid);
					if (saved.describedBy === null) control.removeAttribute("aria-describedby"); else control.setAttribute("aria-describedby", saved.describedBy);
					if (saved.selection && typeof control.setSelectionRange === "function") { try { control.setSelectionRange(...saved.selection); } catch {} }
				}
				[...form.querySelectorAll("button")].forEach((button, index) => { const saved = snapshot.buttons.find((entry) => entry.index === index); if (saved) button.disabled = saved.disabled; });
				[...form.querySelectorAll("details")].forEach((detail, index) => { const saved = snapshot.details.find((entry) => entry.index === index); if (saved) detail.open = saved.open; });
				[...form.querySelectorAll('[role="alert"], [role="status"]')].forEach((message, index) => { const saved = snapshot.messages.find((entry) => entry.index === index); if (saved) { message.textContent = saved.text; message.hidden = saved.hidden; } });
				if (snapshot.active >= 0) [...form.querySelectorAll("input, textarea, select")][snapshot.active]?.focus({ preventScroll: true });
			}
		};
		let result;
		try { result = render(); } catch (error) { restore(); throw error; }
		if (result && typeof result.then === "function") return Promise.resolve(result).finally(restore);
		restore(); return result;
	}

	window.RustKoreUI = { el, svg, option, request, getSession, resetSession, notice, copy, withSubmitButton, onLanguageChange, preserveFormState };
})();
