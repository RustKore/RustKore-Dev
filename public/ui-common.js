(() => {
	const svgNamespace = "http://www.w3.org/2000/svg";
	let sessionPromise = null;
	let sessionContextPromise = null;
	const pendingNotices = new WeakMap();
	const activeFormStatePasses = new Set();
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
		if (body?.code === "discord_already_linked") return t("account.discordAlreadyLinked");
		if (body?.code === "discord_flow_in_progress") return t("account.discordFlowInProgress");
		if (status === 401) return t(/expired|session/i.test(message) ? "common.sessionExpired" : "common.authenticationRequired");
		if (status === 403) return t("common.permissionDenied");
		if (status === 409) {
			if (body?.code === "github_validation_failed") return t("common.githubValidationFailed");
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
		if (status === 415) return t("common.requestFormatRejected");
		if (status === 503 || status === 502) return t("common.serviceUnavailable");
		if (status === 404) return t("common.notFound");
		if (status === 410) return t("common.featureUnavailable");
		if (status === 413) return t("common.requestTooLarge");
		if (status >= 500) return t("common.serverError");
		return message || `Request failed (${status}).`;
	}
	async function request(url, options = {}, config = {}) {
		const headers = new Headers(options.headers || {}), method = String(options.method || "GET").toUpperCase();
		const mutating = ["POST", "PATCH", "PUT", "DELETE"].includes(method);
		const formDataBody = typeof FormData !== "undefined" && options.body instanceof FormData;
		if (!formDataBody && (options.body !== undefined && options.body !== null || mutating) && !headers.has("content-type")) headers.set("content-type", "application/json");
		if (mutating) {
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
	function getSessionContext({ refresh = false, discordFlow = "" } = {}) {
		const query = /^[A-Za-z0-9_-]{32,64}$/.test(discordFlow) ? `?discordFlow=${encodeURIComponent(discordFlow)}` : "";
		if (refresh || !sessionContextPromise) {
			sessionContextPromise = request(`/api/me${query}`)
				.then(value => value?.authenticated ? { status: "ready", session: value } : { status: "visitor", session: null })
				.catch(() => ({ status: "unavailable", session: null }));
			if (refresh) sessionPromise = sessionContextPromise.then(context => context.session);
		}
		return sessionContextPromise;
	}
	function getSession({ refresh = false } = {}) {
		if (refresh || !sessionPromise) sessionPromise = getSessionContext({ refresh }).then(context => context.session);
		return sessionPromise;
	}
	function resetSession() { sessionPromise = null; sessionContextPromise = null; }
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
	function mcpEndpoint(origin = window.location.origin) {
		return new URL("/mcp", origin).href;
	}
	async function withSubmitButton(button, action) {
		if (button) button.disabled = true;
		try { return await action(); }
		finally { if (button) button.disabled = false; }
	}
	function onLanguageChange(callback) { window.addEventListener("rustkore:languagechange", callback); }
	function formStateIdentity(form) { return form?.dataset?.uiFormStateKey || form?.id || ""; }
	function formControlIdentity(control) { return control?.dataset?.uiFormControlKey || control?.id || control?.name || ""; }
	function formStateSlot(formKey, controlKey) { return JSON.stringify([formKey, controlKey]); }
	function snapshotControl(control) {
		return {
			value: control.type === "file" ? undefined : control.value,
			checked: "checked" in control ? control.checked : undefined,
			selected: control.tagName === "SELECT" && control.multiple ? [...control.selectedOptions].map((option) => option.value) : undefined,
			invalid: control.getAttribute("aria-invalid"), describedBy: control.getAttribute("aria-describedby"),
			selection: typeof control.selectionStart === "number" ? [control.selectionStart, control.selectionEnd, control.selectionDirection] : undefined,
		};
	}
	function applyControlSnapshot(control, saved, restoreSelection = false) {
		if (!control || saved.value === undefined) return;
		if (control.tagName === "SELECT" && control.multiple && saved.selected) {
			const selected = new Set(saved.selected); for (const option of control.options) option.selected = selected.has(option.value);
		} else if (control.tagName === "INPUT" && ["checkbox", "radio"].includes(control.type)) control.checked = Boolean(saved.checked);
		else control.value = saved.value;
		if (saved.invalid === null) control.removeAttribute("aria-invalid"); else if (saved.invalid !== undefined) control.setAttribute("aria-invalid", saved.invalid);
		if (saved.describedBy === null) control.removeAttribute("aria-describedby"); else if (saved.describedBy !== undefined) control.setAttribute("aria-describedby", saved.describedBy);
		if (restoreSelection && saved.selection && typeof control.setSelectionRange === "function") { try { control.setSelectionRange(...saved.selection); } catch {} }
	}
	function clearFormState(form) {
		const key = formStateIdentity(form);
		if (key) for (const pass of activeFormStatePasses) if (pass.snapshots.has(key)) pass.invalidated.add(key);
	}
	function preserveFormState(render, root = document) {
		const forms = [...root.querySelectorAll("form")], formCounts = new Map();
		for (const form of forms) { const key = formStateIdentity(form); if (key) formCounts.set(key, (formCounts.get(key) || 0) + 1); }
		const pass = { snapshots: new Map(), latest: new Map(), touched: new Set(), invalidated: new Set(), focusChanged: false, restoringFocus: false };
		for (const form of forms) {
			const key = formStateIdentity(form); if (!key || formCounts.get(key) !== 1) continue;
			const controls = [...form.querySelectorAll("input, textarea, select")], controlCounts = new Map();
			for (const control of controls) { const controlKey = formControlIdentity(control); if (controlKey) controlCounts.set(controlKey, (controlCounts.get(controlKey) || 0) + 1); }
			const savedControls = controls.filter(control => { const controlKey = formControlIdentity(control); return controlKey && controlCounts.get(controlKey) === 1; }).map(control => ({ key: formControlIdentity(control), tag: control.tagName, type: control.type, state: snapshotControl(control) }));
			const detailCounts = new Map(); for (const detail of form.querySelectorAll("details")) { const detailKey = detail.dataset.uiFormControlKey || detail.id; if (detailKey) detailCounts.set(detailKey, (detailCounts.get(detailKey) || 0) + 1); }
			const details = [...form.querySelectorAll("details")].filter(detail => { const detailKey = detail.dataset.uiFormControlKey || detail.id; return detailKey && detailCounts.get(detailKey) === 1; }).map(detail => ({ key: detail.dataset.uiFormControlKey || detail.id, open: detail.open }));
			const activeControl = document.activeElement && form.contains(document.activeElement) ? formControlIdentity(document.activeElement) : "";
			pass.snapshots.set(key, { key, controls: savedControls, activeControl, details });
		}
		const markControl = event => {
			const control = event.target, formKey = formStateIdentity(control?.closest?.("form")), controlKey = formControlIdentity(control);
			if (!formKey || !controlKey || !pass.snapshots.has(formKey)) return;
			const slot = formStateSlot(formKey, controlKey); pass.touched.add(slot); pass.latest.set(slot, snapshotControl(control));
		};
		const markDetails = event => {
			const detail = event.target, formKey = formStateIdentity(detail?.closest?.("form")), detailKey = detail?.dataset?.uiFormControlKey || detail?.id;
			if (formKey && detailKey && pass.snapshots.has(formKey)) { const slot = formStateSlot(formKey, detailKey); pass.touched.add(slot); pass.latest.set(slot, { open: detail.open }); }
		};
		const markFocus = () => { if (!pass.restoringFocus) pass.focusChanged = true; };
		root.addEventListener("input", markControl, true); root.addEventListener("change", markControl, true); root.addEventListener("toggle", markDetails, true); root.addEventListener("focusin", markFocus, true); activeFormStatePasses.add(pass);
		const restore = late => {
			const currentForms = [...root.querySelectorAll("form")], counts = new Map();
			for (const form of currentForms) { const key = formStateIdentity(form); if (key) counts.set(key, (counts.get(key) || 0) + 1); }
			for (const snapshot of pass.snapshots.values()) {
				if (pass.invalidated.has(snapshot.key) || counts.get(snapshot.key) !== 1) continue;
				const form = currentForms.find(candidate => formStateIdentity(candidate) === snapshot.key), controls = [...form.querySelectorAll("input, textarea, select")], controlCounts = new Map();
				for (const control of controls) { const key = formControlIdentity(control); if (key) controlCounts.set(key, (controlCounts.get(key) || 0) + 1); }
				for (const saved of snapshot.controls) {
					if (controlCounts.get(saved.key) !== 1) continue;
					const control = controls.find(candidate => formControlIdentity(candidate) === saved.key);
					if (!control || control.tagName !== saved.tag || control.type !== saved.type) continue;
					const slot = formStateSlot(snapshot.key, saved.key), latest = pass.latest.get(slot) || saved.state;
					applyControlSnapshot(control, latest, snapshot.activeControl === saved.key && (!late || !pass.focusChanged));
				}
				for (const saved of snapshot.details) {
					const slot = formStateSlot(snapshot.key, saved.key), detail = [...form.querySelectorAll("details")].find(candidate => (candidate.dataset.uiFormControlKey || candidate.id) === saved.key);
					if (!detail) continue;
					detail.open = (pass.latest.get(slot) || saved).open;
				}
				if (snapshot.activeControl && !pass.focusChanged) {
					const active = controls.find(control => formControlIdentity(control) === snapshot.activeControl);
					if (active && (late || !document.activeElement || !form.contains(document.activeElement))) {
						pass.restoringFocus = true; active.focus({ preventScroll: true }); pass.restoringFocus = false;
					}
				}
			}
		};
		const cleanup = () => { root.removeEventListener("input", markControl, true); root.removeEventListener("change", markControl, true); root.removeEventListener("toggle", markDetails, true); root.removeEventListener("focusin", markFocus, true); activeFormStatePasses.delete(pass); };
		let result;
		try { result = render(); } catch (error) { restore(false); cleanup(); throw error; }
		restore(false);
		if (result && typeof result.then === "function") return Promise.resolve(result).finally(() => { restore(true); cleanup(); });
		cleanup(); return result;
	}

	const t = (key, values) => window.RustKoreI18n?.t(key, values);
	function askDialog(options) {
	 return new Promise(resolve => {
	  const dialog = document.createElement("dialog"); dialog.className = "app-dialog"; dialog.setAttribute("aria-labelledby", "app-dialog-title");
	  const form = document.createElement("form"); form.method = "dialog";
	  const heading = document.createElement("h2"); heading.id = "app-dialog-title"; heading.textContent = options.title; form.append(heading);
	  if (options.body) { const body = document.createElement("p"); body.className = "field-help"; body.textContent = options.body; form.append(body); }
	  const inputs = {};
	  (options.fields || []).forEach(field => {
	   const label = document.createElement("label"); label.className = "app-dialog-field"; const text = document.createElement("span"); text.textContent = field.label;
	   const input = document.createElement("input"); input.type = field.type || "text"; input.name = field.name; if (!["checkbox", "radio", "file", "hidden"].includes(input.type)) input.autocomplete = field.autocomplete || "off"; if (field.value !== undefined) input.value = field.value;
	   if (field.min !== undefined) input.min = field.min; if (field.max !== undefined) input.max = field.max; if (field.maxLength) input.maxLength = field.maxLength; if (field.required) input.required = true;
	   label.append(text, input); form.append(label); inputs[field.name] = { input, field };
	  });
	  const error = document.createElement("p"); error.className = "app-dialog-error"; error.setAttribute("role", "alert"); error.hidden = true; form.append(error);
	  const actions = document.createElement("div"); actions.className = "app-dialog-actions";
	  const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "button button-quiet"; cancel.textContent = t("common.cancel");
	  const ok = document.createElement("button"); ok.type = "submit"; ok.className = options.danger ? "button button-danger" : "button"; ok.textContent = options.confirmLabel || t("common.confirm");
	  actions.append(cancel, ok); form.append(actions); dialog.append(form); document.body.append(dialog);
	  let settled = false;
	  const finish = value => { if (settled) return; settled = true; dialog.close(); dialog.remove(); resolve(value); };
	  cancel.addEventListener("click", () => finish(null));
	  dialog.addEventListener("cancel", event => { event.preventDefault(); finish(null); });
	  form.addEventListener("submit", event => {
	   event.preventDefault(); const values = {};
	   for (const [name, { input, field }] of Object.entries(inputs)) {
	    const value = input.value.trim();
	    if (field.required && !value) { error.textContent = t("common.requiredField"); error.hidden = false; input.focus(); return; }
	    if (field.type === "number") { const number = Number(value); if (!Number.isInteger(number) || number < (field.min ?? -Infinity) || number > (field.max ?? Infinity)) { error.textContent = t("common.invalidNumber"); error.hidden = false; input.focus(); return; } values[name] = number; }
	    else values[name] = value;
	   }
	   finish(values);
	  });
	  dialog.showModal();
	  const first = Object.values(inputs)[0];
	  (first ? first.input : ok).focus();
	 });
	}
	function confirmDialog(options) { return askDialog({ ...options, fields: [] }).then(values => values !== null); }
	window.RustKoreUI = { askDialog, confirmDialog, el, svg, option, request, getSession, getSessionContext, resetSession, notice, copy, mcpEndpoint, withSubmitButton, onLanguageChange, preserveFormState, clearFormState };
})();
