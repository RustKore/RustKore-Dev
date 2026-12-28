// Checks pt-BR coverage of maintainer-authored task text against a task export.
//
// Usage: node scripts/check-task-translations.mjs <tasks.json>
//
// <tasks.json> is a JSON array of task objects, or an object with a `tasks` array,
// as returned by GET /api/tasks (concatenate `tasks` across pages for a full list).
// Exit code 1 when a catalog entry is empty or drops a technical token (ID, SHA,
// path, URL, symbol). Missing or stale entries are reported but do not fail, so the
// check can run before every entry has been reviewed.

import { readFile } from 'node:fs/promises';

await import(new URL('../public/task-i18n.js', import.meta.url).href);
const i18n = globalThis.RustKoreTaskI18n;
const FIELDS = ['title', 'module', 'description', 'acceptanceCriteria'];

const file = process.argv[2];
if (!file) {
	console.error('Usage: node scripts/check-task-translations.mjs <tasks.json>');
	process.exit(2);
}

const raw = JSON.parse(await readFile(file, 'utf8'));
const tasks = Array.isArray(raw) ? raw : Array.isArray(raw.tasks) ? raw.tasks : null;
if (!tasks) {
	console.error('Expected a JSON array of tasks or an object with a tasks array.');
	process.exit(2);
}

let failures = 0;
const preview = (text) => (text.length > 90 ? `${text.slice(0, 87)}...` : text);

for (const field of FIELDS) {
	const sources = new Set(tasks.map((task) => task[field]).filter((value) => typeof value === 'string' && value.trim()));
	const table = i18n.catalog[field] ?? {};
	const missing = [...sources].filter((source) => !Object.hasOwn(table, source));
	const stale = Object.keys(table).filter((source) => !sources.has(source));
	console.log(`${field}: ${sources.size - missing.length}/${sources.size} translated, ${missing.length} missing, ${stale.length} stale`);
	for (const source of missing) console.log(`  missing: ${preview(source)}`);

	for (const [source, translated] of Object.entries(table)) {
		if (typeof translated !== 'string' || !translated.trim()) {
			failures++;
			console.error(`  EMPTY pt-BR entry for ${field}: ${preview(source)}`);
			continue;
		}
		const lost = i18n.missingTokens(source, translated);
		if (lost.length) {
			failures++;
			console.error(`  TOKEN LOST in ${field} (${lost.join(', ')}): ${preview(source)}`);
		}
	}
}

if (failures) {
	console.error(`${failures} catalog problem(s).`);
	process.exit(1);
}
console.log('Catalog entries are well formed.');
