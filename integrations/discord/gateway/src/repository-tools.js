import { createHash } from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import { homedir } from 'node:os';
import { extname, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const REPOSITORIES = Object.freeze({
	openkore: {
		label: 'OpenKore',
		owner: 'OpenKore',
		name: 'openkore',
		fallback: 'openkore',
		upstream: 'OpenKore/openkore',
		state: 'upstream_implemented',
	},
	rustkore: {
		label: 'RustKore',
		owner: 'RustKore',
		name: 'RustKore',
		fallback: 'RustKore',
		upstream: 'RustKore/RustKore',
		state: 'unknown',
	},
	rustkore_dev: {
		label: 'RustKore-DEV',
		owner: 'RustKore',
		name: 'RustKore-Dev',
		fallback: 'RustKore-DEV',
		upstream: 'RustKore/RustKore-Dev',
		state: 'unknown',
	},
});
const SOURCE_EXTENSIONS = new Set([
	'.pl',
	'.pm',
	'.pmc',
	'.xs',
	'.h',
	'.c',
	'.cc',
	'.cpp',
	'.rs',
	'.ts',
	'.tsx',
	'.js',
	'.mjs',
	'.cjs',
	'.json',
	'.yaml',
	'.yml',
	'.toml',
	'.md',
	'.txt',
]);
const EXCLUDED_SEGMENTS = new Set([
	'.git',
	'.hg',
	'.svn',
	'node_modules',
	'target',
	'dist',
	'coverage',
	'.wrangler',
	'data',
	'vendor',
	'build',
]);
const SENSITIVE_NAME = /(?:^|[._-])(env|secret|credential|token|private|key)(?:[._-]|$)|\.(?:pem|p12|pfx|key)$/i;
const MAX_QUERY_CHARS = 200;
const MAX_SEARCH_HITS = 16;
const MAX_FILE_RESULTS = 16;
const MAX_READ_LINES = 180;
const MAX_READ_BYTES = 18_000;
const MAX_SEARCH_OUTPUT_BYTES = 96_000;
const MAX_SOURCE_FILE_BYTES = 8_000_000;

function isAllowedPath(path) {
	const normalized = path.replaceAll('\\', '/');
	if (
		!normalized ||
		/[\\\x00-\x1f\x7f:]/.test(path) ||
		normalized.startsWith('/') ||
		normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))
	)
		return false;
	if (normalized.split('/').some((segment) => EXCLUDED_SEGMENTS.has(segment.toLowerCase()))) return false;
	if (SENSITIVE_NAME.test(normalized)) return false;
	return SOURCE_EXTENSIONS.has(extname(normalized).toLowerCase());
}

function encodeSourceId(repository, path, line = 1) {
	return `repo:${repository}:${path}:${line}`;
}

function sourceRecord(repository, path, revision, lineStart, text, citationEligible = true) {
	const meta = REPOSITORIES[repository];
	const boundedText = redactPotentialSecrets(text).slice(0, MAX_READ_BYTES);
	const line = Math.max(1, lineStart);
	return {
		id: encodeSourceId(repository, path, line),
		text: boundedText,
		state: meta.state,
		provenance: {
			repository,
			path,
			title: `${meta.label}: ${path}`,
			revision,
			url: `https://github.com/${meta.owner}/${meta.name}/blob/${revision}/${path}#L${line}`,
			type: 'repository_file',
		},
		limitations: ['Retrieved from the confirmed public repository revision.'],
		freshness: 'live',
		citationEligible,
		contentSha256: createHash('sha256').update(boundedText).digest('hex'),
	};
}

function redactPotentialSecrets(text) {
	return text
		.replace(/((?:token|secret|password|api[_-]?key)\s*[:=]\s*)(['"])[^'"\r\n]{8,}\2/gi, '$1$2[redacted]$2')
		.replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})\b/g, '[redacted credential]')
		.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted private key]');
}

function matchesAuthorizedRemote(value, expected) {
	try {
		const remote = new URL(value);
		return (
			remote.hostname.toLowerCase() === 'github.com' &&
			remote.pathname
				.replace(/^\//, '')
				.replace(/\.git$/, '')
				.toLowerCase() === expected.toLowerCase()
		);
	} catch {
		return (
			/^git@github\.com:/i.test(value) &&
			value
				.slice(value.indexOf(':') + 1)
				.replace(/\.git$/, '')
				.toLowerCase() === expected.toLowerCase()
		);
	}
}

// Resolve only the public default branch through the unauthenticated GitHub API.
// A local clone must already contain that exact commit; unpushed commits are never used.
async function confirmPublicRevision(meta) {
	const response = await fetch(`https://api.github.com/repos/${meta.upstream}`, {
		headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'RustKore-Gateway' },
		signal: AbortSignal.timeout(5000),
	});
	if (!response.ok) throw new Error('Public repository unavailable');
	const repository = await response.json();
	if (
		repository.private !== false ||
		repository.visibility !== 'public' ||
		typeof repository.default_branch !== 'string' ||
		String(repository.full_name).toLowerCase() !== meta.upstream.toLowerCase()
	)
		throw new Error('Repository is not confirmed public');
	const commitResponse = await fetch(
		`https://api.github.com/repos/${meta.upstream}/commits/${encodeURIComponent(repository.default_branch)}`,
		{
			headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'RustKore-Gateway' },
			signal: AbortSignal.timeout(5000),
		},
	);
	if (!commitResponse.ok) throw new Error('Public revision unavailable');
	const { sha } = await commitResponse.json();
	if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/i.test(sha)) throw new Error('Invalid public revision');
	return sha;
}

// Share in-flight confirmations as well as successful revisions. Failed requests
// are evicted immediately so a transient failure cannot poison the cache.
export function cachedPublicRevisions(confirm, { now = Date.now, ttlMs = 15 * 60_000 } = {}) {
	const entries = new Map();
	return async (meta) => {
		const key = meta.upstream;
		const existing = entries.get(key);
		if (existing && existing.expiresAt > now()) return existing.promise;
		const entry = { expiresAt: now() + ttlMs, promise: Promise.resolve().then(() => confirm(meta)) };
		entries.set(key, entry);
		try {
			return await entry.promise;
		} catch (error) {
			if (entries.get(key) === entry) entries.delete(key);
			throw error;
		}
	};
}

export class LocalRepositoryTools {
	constructor({ roots = {}, exec = execFile, confirmRevision = confirmPublicRevision } = {}) {
		this.exec = exec;
		this.confirmRevision = cachedPublicRevisions(confirmRevision);
		this.roots = Object.fromEntries(
			Object.entries(REPOSITORIES).map(([key, meta]) => [
				key,
				resolve(roots[key] ?? process.env[`BOT_REPOSITORY_${key.toUpperCase()}_PATH`] ?? `${homedir()}/Documents/GitHub/${meta.fallback}`),
			]),
		);
	}

	async execute(call) {
		if (!call || typeof call !== 'object' || (!Object.hasOwn(REPOSITORIES, call.repository) && call.repository !== undefined))
			throw new Error('Invalid repository tool call');
		if (call.name === 'search_repository_code') return this.#search(call);
		if (call.name === 'find_repository_files') return this.#find(call);
		if (call.name === 'read_repository_file') return this.#read(call);
		throw new Error('Unsupported repository tool call');
	}

	async #root(repository) {
		if (!Object.hasOwn(REPOSITORIES, repository)) throw new Error('Repository is not authorized');
		const root = resolve(this.roots[repository]);
		const meta = REPOSITORIES[repository];
		const remotes = (await this.exec('git', ['remote'], { cwd: root, timeout: 2_000, maxBuffer: 8_192 })).stdout
			.split(/\r?\n/)
			.filter(Boolean);
		let authorizedRemote = false;
		for (const remoteName of remotes) {
			const remoteUrl = (
				await this.exec('git', ['remote', 'get-url', remoteName], { cwd: root, timeout: 2_000, maxBuffer: 8_192 })
			).stdout.trim();
			if (matchesAuthorizedRemote(remoteUrl, meta.upstream)) authorizedRemote = true;
		}
		if (!authorizedRemote) throw new Error('Repository origin is not authorized');
		const revision = await this.confirmRevision(meta);
		await this.exec('git', ['--no-replace-objects', 'cat-file', '-e', `${revision}^{commit}`], { cwd: root, timeout: 2_000, maxBuffer: 8_192 });
		if (!/^[0-9a-f]{40,64}$/i.test(revision)) throw new Error('Repository revision unavailable');
		return { root, revision };
	}

	async #search(call) {
		if (
			typeof call.query !== 'string' ||
			!call.query.trim() ||
			call.query.length > MAX_QUERY_CHARS ||
			new TextEncoder().encode(call.query).byteLength > 700 ||
			/[\r\n\x00]/.test(call.query)
		)
			throw new Error('Invalid repository search query');
		const results = [];
		for (const repository of call.repository ? [call.repository] : Object.keys(REPOSITORIES)) {
			const { root, revision } = await this.#root(repository);
			let stdout = '';
			try {
				// -e makes even a leading dash literal text; search only the confirmed commit tree.
				({ stdout } = await this.exec('git', ['--no-replace-objects', 'grep', '-n', '-I', '-F', '--max-count=3', '-e', call.query.trim(), revision, '--'], {
					cwd: root,
					timeout: 8_000,
					maxBuffer: MAX_SEARCH_OUTPUT_BYTES,
				}));
			} catch (error) {
				if (error?.code !== 1 && error?.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('Repository search failed');
				stdout = error?.stdout ?? '';
			}
			for (const line of stdout.split('\n')) {
				const match = line.match(/^([0-9a-f]{40,64}):(.+?):(\d+):(.*)$/);
				if (!match || match[1] !== revision || !isAllowedPath(match[2])) continue;
				const number = Number(match[3]);
				if (!Number.isSafeInteger(number) || number < 1 || !match[4]) continue;
				results.push(sourceRecord(repository, match[2], revision, number, `L${number}: ${match[4].slice(0, 320)}`));
				if (results.length >= MAX_SEARCH_HITS) return results;
			}
		}
		return results;
	}

	async #find(call) {
		if (typeof call.query !== 'string' || !call.query.trim() || call.query.length > MAX_QUERY_CHARS)
			throw new Error('Invalid file search query');
		const results = [];
		for (const repository of call.repository ? [call.repository] : Object.keys(REPOSITORIES)) {
			const { root, revision } = await this.#root(repository);
			const { stdout } = await this.exec('git', ['--no-replace-objects', 'ls-tree', '-rz', '--full-tree', revision], {
				cwd: root,
				timeout: 8_000,
				maxBuffer: 8_000_000,
			});
			for (const entry of stdout.split('\0')) {
				const match = entry.match(/^100(?:644|755) blob [0-9a-f]+\t(.+)$/s);
				const path = match?.[1];
				if (!path || !isAllowedPath(path) || !path.toLowerCase().includes(call.query.trim().toLowerCase())) continue;
				results.push(sourceRecord(repository, path, revision, 1, `File path: ${path}`, false));
				if (results.length >= MAX_FILE_RESULTS) return results;
			}
		}
		return results;
	}

	async #read(call) {
		if (!Object.hasOwn(REPOSITORIES, call.repository) || typeof call.path !== 'string' || !isAllowedPath(call.path))
			throw new Error('Invalid repository file path');
		const lineStart = call.startLine ?? 1;
		const lineCount = call.lineCount ?? MAX_READ_LINES;
		if (
			!Number.isSafeInteger(lineStart) ||
			lineStart < 1 ||
			!Number.isSafeInteger(lineCount) ||
			lineCount < 1 ||
			lineCount > MAX_READ_LINES
		)
			throw new Error('Invalid repository line range');
		const { root, revision } = await this.#root(call.repository);
		// Require a regular tracked blob: never follow symlinks or read the working tree.
		const { stdout: listing } = await this.exec('git', ['--no-replace-objects', 'ls-tree', '-z', revision, '--', `:(literal)${call.path}`], {
			cwd: root,
			timeout: 2_000,
			maxBuffer: 8_192,
		});
		const match = listing.match(/^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/);
		if (!match || match[2] !== call.path) throw new Error('Repository file is not a published regular file');
		const { stdout: sizeText } = await this.exec('git', ['--no-replace-objects', 'cat-file', '-s', match[1]], { cwd: root, timeout: 2_000, maxBuffer: 128 });
		if (Number(sizeText.trim()) > MAX_SOURCE_FILE_BYTES) throw new Error('Repository file exceeds read limit');
		const { stdout: content } = await this.exec('git', ['--no-replace-objects', 'cat-file', 'blob', match[1]], {
			cwd: root,
			timeout: 8_000,
			maxBuffer: MAX_SOURCE_FILE_BYTES + 1,
		});
		const excerpt = content
			.split(/\r?\n/)
			.slice(lineStart - 1, lineStart - 1 + lineCount)
			.map((line, index) => `${lineStart + index}: ${line}`)
			.join('\n')
			.slice(0, MAX_READ_BYTES);
		if (!excerpt) throw new Error('Repository line range is empty');
		return [sourceRecord(call.repository, call.path, revision, lineStart, excerpt)];
	}
}

export function validateRepositoryToolCall(call) {
	if (!call || typeof call !== 'object' || Array.isArray(call)) return false;
	if (!['openkore', 'rustkore', 'rustkore_dev'].includes(call.repository) && call.repository !== undefined) return false;
	if (call.name === 'search_repository_code' || call.name === 'find_repository_files')
		return (
			Object.keys(call).every((key) => ['name', 'query', 'repository'].includes(key)) &&
			typeof call.query === 'string' &&
			!!call.query.trim() &&
			call.query.length <= MAX_QUERY_CHARS &&
			new TextEncoder().encode(call.query).byteLength <= 700
		);
	if (call.name === 'read_repository_file')
		return (
			Object.keys(call).every((key) => ['name', 'repository', 'path', 'startLine', 'lineCount'].includes(key)) &&
			['openkore', 'rustkore', 'rustkore_dev'].includes(call.repository) &&
			typeof call.path === 'string' &&
			isAllowedPath(call.path) &&
			(call.startLine === undefined || (Number.isSafeInteger(call.startLine) && call.startLine >= 1)) &&
			(call.lineCount === undefined || (Number.isSafeInteger(call.lineCount) && call.lineCount >= 1 && call.lineCount <= MAX_READ_LINES))
		);
	return false;
}
