import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseArchitectureEditorialReviewPack } from './architecture-editorial-review-pack.mjs';

const source = await readFile(new URL('../docs/architecture-question-semantic-review-2026-12-20.md', import.meta.url), 'utf8');

test('semantic package contains exactly the 53 public questions and excludes private drafts', () => {
	const pack = parseArchitectureEditorialReviewPack(source);
	assert.equal(pack.entries.length, 53);
	assert.equal(new Set(pack.entries.map((entry) => entry.canonicalId)).size, 53);
	for (const id of ['D25', 'D36', 'D57', 'D59'])
		assert.equal(
			pack.entries.some((entry) => entry.canonicalId === id),
			false,
		);
	assert.match(pack.preparedAs, /automated editorial preparation; human review pending/);
});

test('every proposal has direct source links, bilingual official text, and English Discord copy', () => {
	const pack = parseArchitectureEditorialReviewPack(source);
	for (const item of pack.entries) {
		assert.match(item.recordUrl, /^https:\/\//, item.canonicalId);
		assert.match(item.discordUrl, /^https:\/\/discord\.com\/channels\//, item.canonicalId);
		assert.ok(item.officialProposal.ptBR.title && item.officialProposal.ptBR.problem, item.canonicalId);
		assert.ok(item.officialProposal.en.title && item.officialProposal.en.problem, item.canonicalId);
		assert.ok(item.discordCopy.title && item.discordCopy.question, item.canonicalId);
		assert.ok(
			item.discordCopy.alternatives.every((alternative) => typeof alternative === 'string'),
			`${item.canonicalId} Discord alternatives must use the importer's title-string format`,
		);
		assert.ok(
			item.evidence.every((reference) => /^https:\/\//.test(reference)),
			item.canonicalId,
		);
	}
});

test('D14 records the approved YAML format without carrying the format choice as pending alternatives', () => {
	const item = parseArchitectureEditorialReviewPack(source).entries.find((entry) => entry.canonicalId === 'D14');
	assert.equal(item.officialProposal.ptBR.title, 'Formato nativo de configuração em YAML');
	assert.match(item.officialProposal.ptBR.problem, /YAML foi aprovado como formato nativo/);
	assert.match(item.officialProposal.en.problem, /yaml-format unit approves YAML as the native configuration format/);
	assert.match(
		item.officialProposal.en.problem,
		/Parser, subset, schema, defaults, precedence, composition, validation and visual editing remain open/,
	);
	assert.match(item.discordCopy.question, /YAML is approved as RustKore’s native configuration-file format/);
	assert.match(item.discordCopy.discussion, /Restricted YAML, TOML, JSON, and a purpose-built DSL/);
	assert.match(item.discordCopy.discussion, /not an active format comparison/);
	assert.deepEqual(item.discordCopy.alternatives, []);
	assert.equal(item.discordCopy.alternatives.length, 0);
});

test('English source records receive reviewed PT-BR proposals rather than being copied into the Portuguese locale', () => {
	const entries = parseArchitectureEditorialReviewPack(source).entries;
	for (const id of ['D04', 'D06', 'D07', 'D14', 'D49', 'D50', 'D51', 'D52', 'D53', 'D54', 'D55', 'D56']) {
		const item = entries.find((entry) => entry.canonicalId === id);
		assert.notEqual(item.officialProposal.ptBR.title, item.officialProposal.en.title, `${id} title`);
		assert.notEqual(item.officialProposal.ptBR.problem, item.officialProposal.en.problem, `${id} question`);
	}
});

test('D20 communicates the approved converter horizon without assigning one to the broader question', () => {
	const item = parseArchitectureEditorialReviewPack(source).entries.find((entry) => entry.canonicalId === 'D20');
	assert.match(item.horizon, /Legacy configuration conversion is Post-MVP/);
	assert.match(item.horizon, /No separate milestone is assigned to the broader user-migration design/);
});

test('publication copy omits empty-record notices and generic discussion filler while retaining substantive context', () => {
	const entries = parseArchitectureEditorialReviewPack(source).entries;
	for (const item of entries) {
		assert.doesNotMatch(
			item.discordCopy.discussion,
			/no separate motivation|no closure unit is approved|no (?:recommendation|alternatives|evidence) is recorded/i,
			item.canonicalId,
		);
		assert.doesNotMatch(item.discordCopy.discussion, /\*\*Discussion\*\*\nDiscuss\b/i, item.canonicalId);
	}
	assert.equal(entries.find((item) => item.canonicalId === 'D02').discordCopy.discussion, '');
	assert.match(entries.find((item) => item.canonicalId === 'D04').discordCopy.discussion, /Full polling spends CPU while idle/);
	assert.match(entries.find((item) => item.canonicalId === 'D14').discordCopy.discussion, /The approved `yaml-format` unit selects YAML/);
});

test('D07 preserves all four official alternatives in source order and treats open-state guidance as no conclusion', () => {
	const item = parseArchitectureEditorialReviewPack(source).entries.find((entry) => entry.canonicalId === 'D07');
	assert.deepEqual(item.previousEnglish.alternatives, [
		'Conventional A*',
		'Precomputed connectivity',
		'Cache or hierarchy',
		'Resource-weighted planner',
	]);
	assert.deepEqual(item.discordCopy.alternatives, item.previousEnglish.alternatives);
	assert.equal(item.discordCopy.conclusion, '');
});

test('persisted proposal corrections are regenerated without replacing the batch or private records', () => {
	const entries = new Map(parseArchitectureEditorialReviewPack(source).entries.map((item) => [item.canonicalId, item]));
	const d01 = entries.get('D01');
	assert.equal(d01.officialProposal.ptBR.title, 'Escopo de Prototype, Alpha e MVP');
	assert.equal(d01.officialProposal.en.title, 'Prototype, Alpha, and MVP scope');
	assert.match(d01.officialProposal.ptBR.problem, /escopo e os critérios de aceite podem divergir/);
	assert.match(d01.officialProposal.en.problem, /scope and acceptance may diverge/);
	assert.equal(d01.discordCopy.question, d01.officialProposal.en.problem);
	assert.match(d01.discordCopy.discussion, /Which scope boundary, if any, remains unresolved in D01\?/);
	assert.doesNotMatch(d01.discordCopy.discussion, /acceptance evidence|feature acceptance/i);
	assert.equal(d01.discordCopy.conclusion, '');
	assert.equal(entries.get('D07').discordCopy.alternatives.length, 4);
	assert.equal(entries.get('D31').officialProposal.ptBR.title, 'Público prioritário e fluxos de trabalho');
	assert.equal(entries.get('D49').officialProposal.en.title, 'Canonical files and responsibility boundaries');
	assert.equal(entries.get('D50').officialProposal.en.title, 'Defaults and templates');
	for (const privateId of ['D25', 'D36', 'D57', 'D59']) assert.equal(entries.has(privateId), false);
});

test('the corrected public package can resume an import started from the prior package hash', () => {
	const pack = parseArchitectureEditorialReviewPack(source);
	assert.deepEqual(pack.compatiblePackageSha256, [
		'7313a31f35465a1cfb8f3a8cc004d4fd74a8bbeb2a11efd2f264b2e9636b9a47',
		'7cc19e1d20c4ce79adf49916b83f1d9916ad109c4b1ac8b3407f21193a67ce05',
		'fe0a21852a328bba19d495d5ae7ada68d10fd3263b327298b5d02789b32a44d4',
		'22af54d903ffb177bcfc27860f2f69db8d88c24dd8a16ee195fca19db92bef0a',
	]);
});

test('absence instructions never become official Discord conclusions', () => {
	const pack = parseArchitectureEditorialReviewPack(source);
	for (const item of pack.entries) {
		assert.doesNotMatch(item.discordCopy.conclusion, /keep the official record open/i, item.canonicalId);
		assert.doesNotMatch(item.discordCopy.conclusion, /^none\b/i, item.canonicalId);
	}
	assert.equal(pack.entries.filter((item) => item.discordCopy.conclusion === '').length, 53);
});
