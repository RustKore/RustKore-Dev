import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspectSpecDrift, validateManifest } from './architecture-spec-drift.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const manifestFor = (questions) => ({
	formatVersion: 1,
	sourceCommit: 'a'.repeat(40),
	baseline: 'test-baseline',
	specificationVersion: '1.0',
	questions,
});
const ref = (text, file = 'docs/spec.md') => ({
	path: file,
	lineSha256: hash(text),
	baselineOccurrences: 1,
	relation: 'explicit',
});

test('an unrelated paragraph edit does not flag every architecture question', () => {
	const manifest = manifestFor({ D01: { sourceReferences: [ref('scope paragraph')] }, D14: { sourceReferences: [ref('yaml paragraph')] } });
	const result = inspectSpecDrift(
		manifest,
		new Map([['docs/spec.md', 'scope paragraph\nyaml paragraph\nunmapped paragraph changed']]),
		'b'.repeat(40),
	);
	assert.equal(result.sourceRevisionChanged, true);
	assert.deepEqual(result.decisions, []);
});

test('only questions linked to a changed paragraph require review', () => {
	const manifest = manifestFor({
		D01: { sourceReferences: [ref('scope paragraph')] },
		D14: { sourceReferences: [ref('yaml paragraph')] },
	});
	const result = inspectSpecDrift(manifest, new Map([['docs/spec.md', 'scope paragraph\nyaml paragraph revised']]), 'b'.repeat(40));
	assert.deepEqual(
		result.decisions.map((decision) => decision.id),
		['D14'],
	);
	assert.match(result.decisions[0].changed[0].reason, /changed or was removed/);
});

test('a missing referenced file flags only the questions that depend on it', () => {
	const manifest = manifestFor({ D01: { sourceReferences: [ref('scope', 'scope.md')] }, D14: { sourceReferences: [ref('yaml')] } });
	const result = inspectSpecDrift(manifest, new Map([['docs/spec.md', 'yaml']]));
	assert.deepEqual(
		result.decisions.map((decision) => decision.id),
		['D01'],
	);
	assert.equal(result.decisions[0].changed[0].reason, 'source file unavailable');
});

test('manifest rejects traversal and questions without references', () => {
	assert.throws(() => validateManifest(manifestFor({ D01: { sourceReferences: [] } })), /untraceable/);
	assert.throws(
		() => validateManifest(manifestFor({ D01: { sourceReferences: [{ ...ref('scope'), path: '../secret' }] } })),
		/Invalid source reference/,
	);
});

test('repeated baseline paragraph counts are checked to avoid silently adopting a duplicate', () => {
	const manifest = manifestFor({ D01: { sourceReferences: [{ ...ref('scope paragraph'), baselineOccurrences: 1 }] } });
	const result = inspectSpecDrift(manifest, new Map([['docs/spec.md', 'scope paragraph\nscope paragraph']]));
	assert.equal(result.decisions[0].id, 'D01');
	assert.match(result.decisions[0].changed[0].reason, /occurrence count changed/);
});

test('the public traceability manifest and review package cover the same 53 public IDs', () => {
	const manifest = JSON.parse(
		readFileSync(new URL('../integrations/discord/architecture-spec-traceability.json', import.meta.url), 'utf8'),
	);
	const packageText = readFileSync(new URL('../docs/architecture-question-semantic-review-2026-12-20.md', import.meta.url), 'utf8');
	const reviewIds = [...packageText.matchAll(/^## (D\d{2}) —/gm)].map((match) => match[1]);
	const manifestIds = Object.keys(manifest.questions).sort();
	assert.equal(reviewIds.length, 53);
	assert.equal(new Set(reviewIds).size, 53);
	assert.deepEqual(manifestIds, [...reviewIds].sort());
	assert.ok(manifestIds.every((id) => manifest.questions[id].sourceReferences.length > 0));
	assert.ok(!['D25', 'D36', 'D57', 'D59'].some((id) => manifestIds.includes(id)));
});

test('the CLI entrypoint runs from a checkout path containing spaces', () => {
	const temporaryRoot = path.join(tmpdir(), `architecture drift ${process.pid}`);
	const scriptsDirectory = path.join(temporaryRoot, 'checkout with spaces', 'scripts');
	const manifestDirectory = path.join(temporaryRoot, 'checkout with spaces', 'integrations', 'discord');
	mkdirSync(scriptsDirectory, { recursive: true });
	mkdirSync(manifestDirectory, { recursive: true });
	copyFileSync(new URL('./architecture-spec-drift.mjs', import.meta.url), path.join(scriptsDirectory, 'architecture-spec-drift.mjs'));
	copyFileSync(
		new URL('../integrations/discord/architecture-spec-traceability.json', import.meta.url),
		path.join(manifestDirectory, 'architecture-spec-traceability.json'),
	);
	try {
		const result = spawnSync(
			process.execPath,
			[path.join(scriptsDirectory, 'architecture-spec-drift.mjs'), '--client-root', temporaryRoot],
			{
				encoding: 'utf8',
			},
		);
		assert.equal(result.status, 2);
		assert.match(result.stdout, /Baseline: RK-MVP-2026-12-15-r1\.2/);
		assert.match(result.stdout, /D01: REVIEW REQUIRED/);
	} finally {
		rmSync(temporaryRoot, { recursive: true, force: true });
	}
});
