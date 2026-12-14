#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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
for (const key of ['--rustkore-repo', '--dev-repo']) if (!args.has(key)) throw new Error(`Missing required argument ${key}`);

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const repoPaths = { rustkore: resolve(args.get('--rustkore-repo')), rustkore_dev: resolve(args.get('--dev-repo')) };
const sourceRevisions = {};

function git(repo, ...gitArgs) {
	return execFileSync('git', ['-C', repo, ...gitArgs], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

function gitBytes(repo, ...gitArgs) {
	return execFileSync('git', ['-C', repo, ...gitArgs], { stdio: ['ignore', 'pipe', 'pipe'] });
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
		const remoteMain = git(repo, 'rev-parse', 'refs/remotes/origin/main');
		if (remoteMain !== sha) {
			process.stderr.write(`${name}: stale snapshot ${sha}; current origin/main is ${remoteMain}\n`);
			process.exitCode = 1;
		} else process.stdout.write(`${name}: current at ${sha}\n`);
		continue;
	}
	git(repo, 'cat-file', '-e', `${sha}^{commit}`);
	if (args.has('--write')) git(repo, 'merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main');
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
	for (const sourcePath of selection.paths) {
		if (
			/^(?:docs\/architecture\/|docs\/platform-simplification|docs\/(?:security|privacy|operational|.*runbook)|AGENTS\.md|.*(?:\.env|secret|token|wrangler|package-lock|migrations\/|tests?\/))/i.test(
				sourcePath,
			)
		)
			throw new Error(`Repository catalog path is excluded by policy: ${sourcePath}`);
		const contentBytes = gitBytes(repoPaths[selection.repository], 'show', `${revision}:${sourcePath}`);
		const content = contentBytes.toString('utf8');
		if (!Buffer.from(content, 'utf8').equals(contentBytes)) throw new Error(`Repository catalog file is not valid UTF-8: ${sourcePath}`);
		if (contentBytes.byteLength > 256_000) throw new Error(`Repository catalog file exceeds the build limit: ${sourcePath}`);
		const sourceFile = ts.createSourceFile(sourcePath, content, ts.ScriptTarget.Latest, true);
		const symbols = [];
		if (sourcePath.toLowerCase().endsWith('.md')) {
			const headings = [...content.matchAll(/^(#{1,6})\s+(.+?)\s*$/gm)];
			for (let index = 0; index < headings.length; index++) {
				const heading = headings[index];
				const start = heading.index;
				const level = heading[1].length;
				let end = content.length;
				for (let next = index + 1; next < headings.length; next++) {
					if (headings[next][1].length <= level) {
						end = headings[next].index;
						break;
					}
				}
				if (end - start <= 12_000) symbols.push({ name: heading[2].trim(), kind: 'markdown_section', start, end });
			}
		}
		for (const statement of sourceFile.statements) {
			const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
			if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
			if (ts.isFunctionDeclaration(statement) && statement.name) {
				symbols.push({ name: statement.name.text, kind: 'function', start: statement.getStart(sourceFile), end: statement.end });
			} else if (ts.isClassDeclaration(statement) && statement.name) {
				symbols.push({ name: statement.name.text, kind: 'class', start: statement.getStart(sourceFile), end: statement.end });
			} else if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) {
				symbols.push({ name: statement.name.text, kind: 'type', start: statement.getStart(sourceFile), end: statement.end });
			} else if (ts.isVariableStatement(statement)) {
				for (const declaration of statement.declarationList.declarations) {
					if (
						ts.isIdentifier(declaration.name) &&
						(ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))
					)
						symbols.push({ name: declaration.name.text, kind: 'function', start: statement.getStart(sourceFile), end: statement.end });
				}
			}
		}
		const selected = [
			...new Map(symbols.filter((symbol) => symbol.end - symbol.start <= 12_000).map((symbol) => [symbol.name, symbol])).values(),
		].sort((a, b) => a.name.localeCompare(b.name));
		catalogFiles.push({
			repository: selection.repository,
			path: sourcePath,
			revision,
			state:
				manifest.sources.find((source) => source.repository === selection.repository && source.path === sourcePath)?.state ??
				(sourcePath.endsWith('.md') ? 'defined' : 'implemented'),
			type: sourcePath.endsWith('.md') ? (sourcePath.includes('roadmap') ? 'roadmap' : 'documentation') : 'code',
			sizeBytes: contentBytes.byteLength,
			sha256: createHash('sha256').update(contentBytes).digest('hex'),
			url: urlFor(selection.repository, revision, sourcePath),
			symbols: selected,
		});
	}
}
catalogFiles.sort((a, b) => a.repository.localeCompare(b.repository) || a.path.localeCompare(b.path));
const catalogSerialized = `${JSON.stringify({ schemaVersion: 1, generatedFrom: sourceRevisions, files: catalogFiles }, null, 2)}\n`;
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
	`${args.has('--check') ? 'checked' : 'wrote'} ${entries.length} knowledge entries and ${catalogFiles.length} public source files; ${(Buffer.byteLength(serialized) / 1024).toFixed(1)} KiB index, ${(Buffer.byteLength(catalogSerialized) / 1024).toFixed(1)} KiB source catalog\n`,
);
