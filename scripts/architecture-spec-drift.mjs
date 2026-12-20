import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'integrations/discord/architecture-spec-traceability.json');

function sha256(value) {
	return createHash('sha256').update(value).digest('hex');
}

export function validateManifest(manifest) {
	if (manifest?.formatVersion !== 1 || !manifest.questions || typeof manifest.questions !== 'object') {
		throw new Error('Unsupported architecture spec traceability manifest.');
	}
	for (const [id, question] of Object.entries(manifest.questions)) {
		if (!/^D\d{2}$/.test(id) || !Array.isArray(question.sourceReferences) || question.sourceReferences.length === 0) {
			throw new Error(`Invalid or untraceable public question entry: ${id}`);
		}
		for (const ref of question.sourceReferences) {
			if (
				typeof ref.path !== 'string' ||
				path.isAbsolute(ref.path) ||
				ref.path.split(/[\\/]/).includes('..') ||
				!/^[a-f0-9]{64}$/.test(ref.lineSha256) ||
				!Number.isInteger(ref.baselineOccurrences) ||
				ref.baselineOccurrences < 1 ||
				!['explicit', 'contextual'].includes(ref.relation)
			) {
				throw new Error(`Invalid source reference for ${id}.`);
			}
		}
	}
}

export function inspectSpecDrift(manifest, sourceFiles, currentCommit = null) {
	validateManifest(manifest);
	const decisions = [];
	for (const [id, question] of Object.entries(manifest.questions).sort(([a], [b]) => a.localeCompare(b))) {
		const changed = [];
		for (const ref of question.sourceReferences) {
			const source = sourceFiles.get(ref.path);
			if (typeof source !== 'string') {
				changed.push({ path: ref.path, reason: 'source file unavailable' });
				continue;
			}
			const occurrences = source.split(/\r?\n/).filter((line) => sha256(line.trimEnd()) === ref.lineSha256).length;
			if (occurrences !== ref.baselineOccurrences) {
				changed.push({
					path: ref.path,
					reason: occurrences === 0 ? 'mapped source paragraph changed or was removed' : 'mapped source paragraph occurrence count changed',
				});
			}
		}
		if (changed.length) decisions.push({ id, status: 'review-required', changed });
	}
	return {
		baselineCommit: manifest.sourceCommit,
		currentCommit,
		sourceRevisionChanged: Boolean(currentCommit && currentCommit !== manifest.sourceCommit),
		decisions,
	};
}

async function main() {
	const args = process.argv.slice(2);
	const rootIndex = args.indexOf('--client-root');
	const clientRoot = rootIndex >= 0 ? path.resolve(args[rootIndex + 1] ?? '') : null;
	if (!clientRoot || args[rootIndex + 1]?.startsWith('--')) {
		throw new Error('Usage: node scripts/architecture-spec-drift.mjs --client-root /path/to/RustKore [--json]');
	}
	const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
	const paths = [...new Set(Object.values(manifest.questions).flatMap((question) => question.sourceReferences.map((ref) => ref.path)))];
	const sourceFiles = new Map();
	for (const relativePath of paths) {
		const candidate = path.resolve(clientRoot, relativePath);
		if (!candidate.startsWith(`${clientRoot}${path.sep}`)) throw new Error(`Unsafe source path: ${relativePath}`);
		try {
			sourceFiles.set(relativePath, await readFile(candidate, 'utf8'));
		} catch (error) {
			if (error?.code !== 'ENOENT') throw error;
		}
	}
	let currentCommit = null;
	try {
		currentCommit = execFileSync('git', ['-C', clientRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
	} catch {
		// A source snapshot without Git metadata can still be checked by exact paragraph hashes.
	}
	const result = inspectSpecDrift(manifest, sourceFiles, currentCommit);
	if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
	else {
		console.log(`Baseline: ${manifest.baseline} / spec ${manifest.specificationVersion} at ${manifest.sourceCommit}`);
		if (result.sourceRevisionChanged)
			console.log(`Source HEAD changed to ${currentCommit}; this alone does not mark every question for review.`);
		if (result.decisions.length === 0) console.log('No mapped question source paragraphs changed.');
		for (const decision of result.decisions) {
			console.log(`${decision.id}: REVIEW REQUIRED`);
			for (const ref of decision.changed) console.log(`  ${ref.path}: ${ref.reason}`);
		}
	}
	if (result.decisions.length) process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
