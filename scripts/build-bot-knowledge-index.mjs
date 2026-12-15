#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { indexRepositorySource } from './bot-source-indexer.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const manifestPath = resolve(root, 'docs/bot-knowledge-sources.json');
const outputPath = resolve(root, 'src/bot/knowledge-index.json');
const catalogOutputPath = resolve(root, 'src/bot/public-source-catalog.json');
const args = new Map();
const booleanArgs = new Set(['--write', '--check', '--check-remote']);
for (let i = 2; i < process.argv.length; i++) {
	const arg = process.argv[i];
	if (booleanArgs.has(arg)) args.set(arg, true);
	else if (arg.startsWith('--') && process.argv[i + 1]) args.set(arg, process.argv[++i]);
}
const operationCount = ['--write', '--check', '--check-remote'].filter((key) => args.has(key)).length;
if (operationCount !== 1) throw new Error('Choose exactly one of --write, --check, or --check-remote');
for (const key of ['--rustkore-repo', '--dev-repo', '--openkore-repo'])
	if (!args.has(key)) throw new Error(`Missing required argument ${key}`);

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const repoPaths = {
	rustkore: resolve(args.get('--rustkore-repo')),
	rustkore_dev: resolve(args.get('--dev-repo')),
	openkore: resolve(args.get('--openkore-repo')),
};
const sourceRevisions = {};

function git(repo, ...gitArgs) {
	return execFileSync('git', ['-C', repo, ...gitArgs], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

function gitBytes(repo, ...gitArgs) {
	return execFileSync('git', ['-C', repo, ...gitArgs], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1_050_000 });
}

for (const [name, repo] of Object.entries(repoPaths)) {
	const expected = manifest.repositories[name];
	const remote = git(repo, 'remote', 'get-url', 'origin')
		.replace(/\.git$/, '')
		.toLowerCase();
	if (remote !== expected.url.replace(/\.git$/, '').toLowerCase())
		throw new Error(`${name} origin does not match the allowlisted repository`);
	const sha = expected.revision;
	if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`Invalid pinned revision for ${name}`);
	if (args.has('--check-remote')) {
		const branch = name === 'openkore' ? 'master' : 'main';
		const remoteRevision = git(repo, 'rev-parse', `refs/remotes/origin/${branch}`);
		if (remoteRevision !== sha) {
			process.stderr.write(`${name}: stale snapshot ${sha}; current origin/${branch} is ${remoteRevision}\n`);
			process.exitCode = 1;
		} else process.stdout.write(`${name}: current at origin/${branch} ${sha}\n`);
		continue;
	}
	git(repo, 'cat-file', '-e', `${sha}^{commit}`);
	if (args.has('--write')) git(repo, 'merge-base', '--is-ancestor', sha, `refs/remotes/origin/${name === 'openkore' ? 'master' : 'main'}`);
	sourceRevisions[name] = { sha, committedAt: git(repo, 'show', '-s', '--format=%cI', sha) };
}

if (args.has('--check-remote')) process.exit(process.exitCode ?? 0);

function section(text, heading) {
	const lines = text.split(/\r?\n/);
	const start = lines.findIndex((line) => line.trim() === heading);
	if (start < 0) throw new Error(`Missing allowlisted section ${heading}`);
	let end = lines.length;
	for (let i = start + 1; i < lines.length; i++)
		if (/^#{1,6}\s/.test(lines[i])) {
			end = i;
			break;
		}
	return lines.slice(start, end).join('\n').trim();
}

function titleOf(source, fallback) {
	const heading = source.match(/^#{1,6}\s+(.+)$/m);
	return heading?.[1]?.trim() ?? fallback;
}

function kindOf(kind) {
	if (kind === 'source_file' || kind === 'source_units') return 'code';
	if (kind === 'roadmap_features') return 'roadmap';
	return 'documentation';
}

function sourceUnitText(content, sourcePath, revision, unit) {
	const sourceFile = ts.createSourceFile(sourcePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const selected = new Map();
	const hasStringProperty = (node, key, value) =>
		ts.isObjectLiteralExpression(node) &&
		node.properties.some(
			(property) =>
				ts.isPropertyAssignment(property) &&
				((ts.isIdentifier(property.name) && property.name.text === key) ||
					(ts.isStringLiteral(property.name) && property.name.text === key)) &&
				ts.isStringLiteral(property.initializer) &&
				property.initializer.text === value,
		);
	const matches = (node, selector) => {
		if (selector.kind === 'function') return ts.isFunctionDeclaration(node) && node.name?.text === selector.name;
		if (selector.kind === 'variable')
			return (
				ts.isVariableStatement(node) &&
				node.declarationList.declarations.some(
					(declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === selector.name,
				)
			);
		if (selector.kind === 'type') return ts.isTypeAliasDeclaration(node) && node.name.text === selector.name;
		if (selector.kind === 'case')
			return ts.isCaseClause(node) && ts.isStringLiteral(node.expression) && node.expression.text === selector.name;
		if (selector.kind === 'tool') return hasStringProperty(node, 'name', selector.name);
		throw new Error(`Unsupported source unit selector ${selector.kind}`);
	};
	for (const selector of unit.selectors) {
		let found = false;
		const visit = (node) => {
			if (matches(node, selector)) {
				const start = node.getStart(sourceFile);
				selected.set(start, content.slice(start, node.end).trim());
				found = true;
			}
			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
		if (!found) throw new Error(`Missing source unit ${sourcePath}:${selector.kind}:${selector.name}`);
	}
	if (unit.summary && unit.summaryRevision !== revision)
		throw new Error(`Source summary for ${sourcePath}:${unit.id} must be reviewed for revision ${revision}`);
	if (unit.summary) return unit.summary;
	return [...selected.entries()]
		.sort(([a], [b]) => a - b)
		.map(([, value]) => value)
		.join('\n\n');
}

function urlFor(repository, revision, path) {
	return `${manifest.repositories[repository].url.replace(/\.git$/, '')}/blob/${revision}/${path}`;
}

const entries = [];
for (const source of manifest.sources) {
	const revision = sourceRevisions[source.repository].sha;
	const content = git(repoPaths[source.repository], 'show', `${revision}:${source.path}`);
	const link = urlFor(source.repository, revision, source.path);
	if (source.kind === 'markdown_sections') {
		for (const heading of source.sections) {
			const text = section(content, heading);
			entries.push({
				id: `${source.repository}:${source.path}:${heading}`,
				repository: source.repository,
				path: source.path,
				revision,
				title: titleOf(text, heading.replace(/^#+\s*/, '')),
				section: heading.replace(/^#+\s*/, ''),
				sourceType: kindOf(source.kind),
				state: source.state,
				scope: source.scope,
				terms: source.terms,
				text,
				url: `${link}#${heading
					.replace(/^#+\s*/, '')
					.toLowerCase()
					.replace(/[^a-z0-9 -]/g, '')
					.replace(/\s+/g, '-')}`,
				observedAt: sourceRevisions[source.repository].committedAt,
			});
		}
	} else if (source.kind === 'source_file') {
		entries.push({
			id: `${source.repository}:${source.path}`,
			repository: source.repository,
			path: source.path,
			revision,
			title: source.path,
			section: null,
			sourceType: kindOf(source.kind),
			state: source.state,
			scope: source.scope,
			terms: source.terms,
			text: content,
			url: link,
			observedAt: sourceRevisions[source.repository].committedAt,
		});
	} else if (source.kind === 'source_units') {
		for (const unit of source.units) {
			const text = sourceUnitText(content, source.path, revision, unit);
			entries.push({
				id: `${source.repository}:${source.path}:${unit.id}`,
				repository: source.repository,
				path: source.path,
				revision,
				title: unit.title,
				section: unit.section,
				symbol: unit.symbol,
				sourceType: 'code',
				state: source.state,
				scope: source.scope,
				terms: [...source.terms, ...unit.terms, unit.id, unit.symbol],
				text,
				url: urlFor(source.repository, revision, source.path),
				observedAt: sourceRevisions[source.repository].committedAt,
			});
		}
	} else if (source.kind === 'roadmap_features') {
		const catalog = JSON.parse(content);
		const milestones = new Map(catalog.milestones.map((milestone) => [milestone.id, milestone]));
		const features = new Map(catalog.features.map((feature) => [feature.id, feature]));
		const selectedFeatureIds = source.featureIds === 'all' ? [...features.keys()].sort() : source.featureIds;
		for (const id of selectedFeatureIds) {
			const feature = features.get(id);
			if (!feature) throw new Error(`Allowlisted feature ${id} is missing from the pinned catalog`);
			const milestone = milestones.get(feature.milestoneId);
			if (!milestone) throw new Error(`Feature ${id} references an unknown milestone`);
			const status = String(milestone.status ?? '').toLowerCase();
			const state = status === 'planned' ? 'planned' : 'unknown';
			entries.push({
				id: `${source.repository}:${source.path}:${id}`,
				repository: source.repository,
				path: source.path,
				revision,
				title: feature.title,
				section: feature.categoryId,
				symbol: id,
				sourceType: 'roadmap',
				state,
				scope: source.scope,
				terms: [...source.terms, id, feature.categoryId, feature.title],
				text: [
					feature.description,
					`Milestone: ${milestone.name}. Milestone state: ${status || 'unspecified'}.`,
					...(feature.acceptanceCriteria ?? []),
				].join('\n'),
				url: link,
				observedAt: sourceRevisions[source.repository].committedAt,
			});
		}
	}
}

entries.sort((a, b) => a.id.localeCompare(b.id));
const artifact = {
	schemaVersion: 1,
	generatedBy: 'scripts/build-bot-knowledge-index.mjs',
	generatedFrom: sourceRevisions,
	upstreamResearch: manifest.upstreamResearch,
	limits: { maxQuestionChars: 1_000, maxResults: 12, maxPerSource: 4, maxExcerptChars: 3_000, maxTotalExcerptChars: 12_000 },
	entries,
};
const serialized = `${JSON.stringify(artifact, null, 2)}\n`;
const catalogFiles = [];
for (const selection of manifest.repositoryCatalog ?? []) {
	const revision = sourceRevisions[selection.repository].sha;
	const sourceExtensions = new Set(selection.codeExtensions ?? []);
	const dataExtensions = new Set(selection.dataExtensions ?? []);
	const trackedEntries =
		selection.allCode || selection.dataRoots?.length
			? git(repoPaths[selection.repository], 'ls-tree', '-rz', '--full-tree', revision)
					.split('\0')
					.filter(Boolean)
					.map((entry) => {
						const tab = entry.indexOf('\t');
						const [mode, , objectId] = entry.slice(0, tab).split(' ');
						return { mode, objectId, path: entry.slice(tab + 1) };
					})
			: [];
	const entryByPath = new Map(trackedEntries.map((entry) => [entry.path, entry]));
	const trackedPaths = trackedEntries.map((entry) => entry.path);
	const generatedPaths = trackedPaths.filter((sourcePath) => {
		if (
			/^(?:\.github\/|\.gitignore$|LICENSE(?:\.|$)|.*(?:\.env|secret|token|credential|wrangler|package-lock|Cargo\.lock|Gemfile\.lock|pnpm-lock|yarn\.lock)|node_modules\/|vendor\/|third_party\/|src\/deps\/|src\/scons-local|src\/auto\/XSTools\/(?:thirdlib|OSL)\/)/i.test(
				sourcePath,
			)
		)
			return false;
		if (/(?:^|\/)(?:test|tests|fixtures?|e2e)\//i.test(sourcePath)) return false;
		const lower = sourcePath.toLowerCase();
		const code = selection.allCode && sourceExtensions.has(lower.slice(lower.lastIndexOf('.')));
		const data =
			selection.dataRoots?.some((prefix) => sourcePath.startsWith(prefix)) && dataExtensions.has(lower.slice(lower.lastIndexOf('.')));
		return code || data;
	});
	const selectedPaths = [...new Set([...(selection.paths ?? []), ...generatedPaths])].sort();
	for (const sourcePath of selectedPaths) {
		if (
			/^(?:docs\/architecture\/|docs\/platform-simplification|docs\/(?:security|privacy|operational|.*runbook)|AGENTS\.md|.*(?:\.env|secret|token|wrangler|package-lock|migrations\/|tests?\/))/i.test(
				sourcePath,
			)
		)
			throw new Error(`Repository catalog path is excluded by policy: ${sourcePath}`);
		const sourceEntry = entryByPath.get(sourcePath);
		const objectId = sourceEntry?.objectId;
		if (!sourceEntry || !objectId) throw new Error(`Pinned public source path is missing: ${sourcePath}`);
		const sizeBytes = Number(git(repoPaths[selection.repository], 'cat-file', '-s', objectId));
		if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) throw new Error(`Invalid public source size for ${sourcePath}`);
		const lowerPath = sourcePath.toLowerCase();
		const extension = lowerPath.slice(lowerPath.lastIndexOf('.'));
		const textFile = selection.paths?.includes(sourcePath) || sourceExtensions.has(extension) || dataExtensions.has(extension);
		const readableCandidate = ['100644', '100755'].includes(sourceEntry.mode) && textFile && sizeBytes <= 1_048_576;
		const contentBytes = readableCandidate ? gitBytes(repoPaths[selection.repository], 'cat-file', 'blob', objectId) : null;
		const contentHash = contentBytes ? createHash('sha256').update(contentBytes).digest('hex') : null;
		const validUtf8 = contentBytes && !contentBytes.includes(0) && Buffer.from(contentBytes.toString('utf8'), 'utf8').equals(contentBytes);
		const readable = Boolean(contentBytes && validUtf8);
		const content = readable ? contentBytes.toString('utf8') : '';
		const indexDataKeys = selection.indexDataKeysInRoots?.some((prefix) => sourcePath.startsWith(prefix)) ?? false;
		const skipDataRows = dataExtensions.has(extension) && !indexDataKeys;
		const indexed = readable
			? indexRepositorySource(skipDataRows ? content.slice(0, 12_000) : content, sourcePath)
			: { language: 'binary', symbols: [], references: [] };
		const state =
			selection.repository === 'openkore'
				? sourcePath.startsWith('plugins/needs-review/')
					? 'upstream_unreviewed'
					: 'upstream_implemented'
				: (manifest.sources.find((source) => source.repository === selection.repository && source.path === sourcePath)?.state ??
					(selection.repository === 'rustkore_dev' && indexed.language !== 'binary' ? 'implemented' : 'unknown'));
		catalogFiles.push({
			repository: selection.repository,
			path: sourcePath,
			revision,
			state,
			type: extension === '.md' ? 'documentation' : dataExtensions.has(extension) ? 'configuration' : 'code',
			language: indexed.language,
			readable,
			sizeBytes,
			sha256: contentHash,
			url: urlFor(selection.repository, revision, sourcePath),
			searchTerms: [
				...new Set(
					`${sourcePath} ${indexed.language}`
						.toLowerCase()
						.normalize('NFKD')
						.replace(/[\u0300-\u036f]/g, '')
						.split(/[^\p{L}\p{N}]+/u)
						.filter((term) => term.length > 1),
				),
			],
			symbols: indexed.symbols.map((symbol) => ({
				...symbol,
				searchTerms: [
					...new Set(
						`${symbol.name} ${symbol.kind}`
							.toLowerCase()
							.normalize('NFKD')
							.replace(/[\u0300-\u036f]/g, '')
							.split(/[^\p{L}\p{N}]+/u)
							.filter((term) => term.length > 1),
					),
				],
			})),
			references: indexed.references,
			referenceTerms: [
				...new Set(
					indexed.references
						.join(' ')
						.toLowerCase()
						.normalize('NFKD')
						.replace(/[\u0300-\u036f]/g, '')
						.split(/[^\p{L}\p{N}]+/u)
						.filter((term) => term.length > 1),
				),
			],
		});
	}
}
catalogFiles.sort((a, b) => a.repository.localeCompare(b.repository) || a.path.localeCompare(b.path));
const indexStride = 65_536;
const symbolExact = Object.create(null);
const symbolPrefix = Object.create(null);
const fileExact = Object.create(null);
const filePrefix = Object.create(null);
const referenceExact = Object.create(null);
const referencePrefix = Object.create(null);
function addIndexTerms(exactIndex, prefixIndex, terms, id) {
	for (const term of new Set(terms)) {
		if (term.length < 2) continue;
		(exactIndex[term] ??= []).push(id);
		for (let length = 3; length < term.length; length++) (prefixIndex[term.slice(0, length)] ??= []).push(id);
	}
}
for (let fileIndex = 0; fileIndex < catalogFiles.length; fileIndex++) {
	const file = catalogFiles[fileIndex];
	addIndexTerms(fileExact, filePrefix, file.searchTerms, fileIndex);
	addIndexTerms(referenceExact, referencePrefix, file.referenceTerms, fileIndex);
	if (file.symbols.length >= indexStride) throw new Error(`Too many indexed symbols in ${file.path}`);
	for (let symbolIndex = 0; symbolIndex < file.symbols.length; symbolIndex++) {
		const symbolId = fileIndex * indexStride + symbolIndex;
		addIndexTerms(symbolExact, symbolPrefix, file.symbols[symbolIndex].searchTerms, symbolId);
	}
}
const catalogSerialized = `${JSON.stringify({
	schemaVersion: 3,
	generatedFrom: sourceRevisions,
	indexStride,
	lookup: { symbolExact, symbolPrefix, fileExact, filePrefix, referenceExact, referencePrefix },
	files: catalogFiles,
})}\n`;
if (args.has('--write')) await writeFile(outputPath, serialized);
else {
	const current = await readFile(outputPath, 'utf8').catch(() => '');
	if (current !== serialized)
		throw new Error('Knowledge index is stale or differs from the reproducible output; run the documented --write command.');
	const currentCatalog = await readFile(catalogOutputPath, 'utf8').catch(() => '');
	if (currentCatalog !== catalogSerialized)
		throw new Error('Public source catalog is stale or differs from the reproducible output; run the documented --write command.');
}
if (args.has('--write')) await writeFile(catalogOutputPath, catalogSerialized);
process.stdout.write(
	`${args.has('--check') ? 'checked' : 'wrote'} ${entries.length} knowledge entries and ${catalogFiles.length} public source paths (${catalogFiles.filter((file) => file.readable).length} readable); ${(Buffer.byteLength(serialized) / 1024).toFixed(1)} KiB index, ${(Buffer.byteLength(catalogSerialized) / 1024).toFixed(1)} KiB source catalog\n`,
);
