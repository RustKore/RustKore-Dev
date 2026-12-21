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
			item.evidence.every((reference) => /^https:\/\//.test(reference)),
			item.canonicalId,
		);
	}
});

test('D14 records the approved YAML format without carrying the format choice as pending alternatives', () => {
	const item = parseArchitectureEditorialReviewPack(source).entries.find((entry) => entry.canonicalId === 'D14');
	assert.match(item.officialProposal.en.problem, /yaml-format unit approves YAML as the native configuration format/);
	assert.match(
		item.officialProposal.en.problem,
		/Parser, subset, schema, defaults, precedence, composition, validation and visual editing remain open/,
	);
	assert.match(item.discordCopy.question, /YAML is the approved native format/);
	assert.equal(item.discordCopy.alternatives.length, 0);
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

test('the corrected public package can resume an import started from the prior package hash', () => {
	const pack = parseArchitectureEditorialReviewPack(source);
	assert.deepEqual(pack.compatiblePackageSha256, [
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
