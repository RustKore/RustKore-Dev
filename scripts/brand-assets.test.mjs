import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDirectory = path.join(repositoryRoot, 'public');
const correlationAssetPath = 'brand/correlation/v1/rustkorefill-64.png';
const publicPages = [
	'index.html',
	'architecture.html',
	'roadmap.html',
	'terms.html',
	'terms.pt-BR.html',
	'privacy.html',
	'privacy.pt-BR.html',
];

test('the v1 Discord correlation icon stays at its versioned public path and 64×64 size', async () => {
	const png = await readFile(path.join(publicDirectory, correlationAssetPath));

	assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
	assert.equal(png.readUInt32BE(16), 64);
	assert.equal(png.readUInt32BE(20), 64);
});

test('the versioned correlation asset has immutable static asset caching', async () => {
	const headers = await readFile(path.join(publicDirectory, '_headers'), 'utf8');

	assert.match(
		headers,
		/\/brand\/correlation\/v1\/\*\s+Cache-Control: public, max-age=31536000, immutable/,
	);
});

test('every public page uses the stroke logo and both fill favicon formats', async () => {
	for (const page of publicPages) {
		const html = await readFile(path.join(publicDirectory, page), 'utf8');

		assert.ok(html.includes('src="/brand/originals/rustkorestroke.svg"'), page);
		assert.ok(html.includes('href="/favicon.svg"'), page);
		assert.ok(html.includes('href="/brand/originals/rustkorefill.png"'), page);
	}
});

test('the conventional SVG favicon remains byte-identical to the supplied fill SVG', async () => {
	const [favicon, fillSvg] = await Promise.all([
		readFile(path.join(publicDirectory, 'favicon.svg')),
		readFile(path.join(publicDirectory, 'brand/originals/rustkorefill.svg')),
	]);

	assert.deepEqual(favicon, fillSvg);
});
