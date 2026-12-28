import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('../public/task-i18n.js');
const i18n = globalThis.RustKoreTaskI18n;

test('English and missing values pass through unchanged', () => {
	assert.equal(i18n.translate('title', 'Source title', 'en'), 'Source title');
	assert.equal(i18n.translate('title', null, 'pt-BR'), null);
	assert.equal(i18n.translate('title', undefined, 'pt-BR'), undefined);
});

test('pt-BR uses only an exact reviewed source match', () => {
	i18n.catalog.title['Example source F01'] = 'Exemplo de origem F01';
	try {
		assert.equal(i18n.translate('title', 'Example source F01', 'pt-BR'), 'Exemplo de origem F01');
		assert.equal(i18n.translate('title', 'Example source F01 edited', 'pt-BR'), 'Example source F01 edited');
		assert.equal(i18n.translate('module', 'Example source F01', 'pt-BR'), 'Example source F01');
	} finally {
		delete i18n.catalog.title['Example source F01'];
	}
});

test('prototype property names are not treated as translations', () => {
	assert.equal(i18n.translate('title', 'constructor', 'pt-BR'), 'constructor');
	assert.equal(i18n.translate('title', '__proto__', 'pt-BR'), '__proto__');
});

test('missingTokens reports lost identifiers, SHAs, paths and URLs', () => {
	const source = 'Implement F01 in src/index.ts, commit 1234abcd5678, see https://rustkore.dev/#tasks and run wrangler_dev';
	assert.deepEqual(
		i18n.missingTokens(
			source,
			'Implementar F01 em src/index.ts, commit 1234abcd5678, ver https://rustkore.dev/#tasks e executar wrangler_dev',
		),
		[],
	);
	const lost = i18n.missingTokens(source, 'Implementar a tarefa em src/index.ts');
	assert.ok(lost.includes('F01'));
	assert.ok(lost.includes('1234abcd5678'));
	assert.ok(lost.includes('https://rustkore.dev/#tasks'));
	assert.ok(lost.includes('wrangler_dev'));
});

test('reviewed module translations survive the Portuguese-source overlay', () => {
	assert.equal(i18n.translate('module', 'Foundation', 'pt-BR'), 'Fundação');
	assert.equal(i18n.translate('module', 'Phase 0 — Foundation', 'pt-BR'), 'Fase 0 — Fundação');
});
