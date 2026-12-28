// Localized text for maintainer-authored task content (title, module, description,
// acceptance criteria, release reasons).
//
// Source of truth: the English task fields stored in D1 (tasks.title, module,
// description, acceptance_criteria). That data is never changed here.
// Reviewed pt-BR text lives in `catalog` below, keyed by the exact English string.
// A translation applies only while the stored source matches its key exactly, so
// an edited English source shows English until its pt-BR entry is reviewed again.
//
// Rules:
// - No machine translation at render time.
// - User-authored text (submission summaries, reviewer comments, activity, names,
//   handles, commit SHAs, PR titles) is never passed through this module.
// - Identifiers, SHAs, paths, URLs and symbols must appear unchanged in the pt-BR
//   text. scripts/check-task-translations.mjs and test/task-i18n.spec.ts enforce it.
// - Admin edit forms keep the English source values.
(() => {
	const catalog = {
		title: {},
		module: {},
		description: {},
		acceptanceCriteria: {},
		releaseReason: {},
	};

	const own = (table, value) => Object.prototype.hasOwnProperty.call(table, value);

	function translate(field, value, locale = 'en') {
		if (locale !== 'pt-BR' || typeof value !== 'string') return value;
		const table = catalog[field];
		return table && own(table, value) ? table[value] : value;
	}

	// Tokens that must survive translation unchanged.
	const TOKEN_PATTERNS = [
		/https?:\/\/[^\s)`]+/g,
		/`[^`]+`/g,
		/\b[0-9a-f]{7,40}\b/g,
		/\b[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\b/g,
		/\b[A-Z]{1,3}\d{2,3}\b/g,
		/\b[A-Za-z_][A-Za-z0-9_]*_[A-Za-z0-9_]+\b/g,
		/\b[A-Za-z]+[A-Z][A-Za-z0-9]*\b/g,
	];

	function technicalTokens(text) {
		const tokens = new Set();
		for (const pattern of TOKEN_PATTERNS) for (const match of text.matchAll(pattern)) tokens.add(match[0]);
		return [...tokens];
	}

	// Returns the list of technical tokens from `source` missing in `translated`.
	function missingTokens(source, translated) {
		return technicalTokens(source).filter((token) => !translated.includes(token));
	}

	const api = { catalog, translate, technicalTokens, missingTokens };
	globalThis.RustKoreTaskI18n = api;
})();
