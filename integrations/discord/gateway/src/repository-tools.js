import { createHash } from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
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
const MAX_FILE_RESULTS = 30;
const MAX_READ_LINES = 180;
const MAX_READ_BYTES = 18_000;
const MAX_SEARCH_OUTPUT_BYTES = 96_000;
const MAX_SOURCE_FILE_BYTES = 8_000_000;

function isAllowedPath(path) {
	const normalized = path.replaceAll('\\', '/');
	if (
		!normalized ||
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
		limitations: ['Retrieved directly from the local repository working copy.'],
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

export class LocalRepositoryTools {
	constructor({ roots = {}, exec = execFile, searchBin = process.env.BOT_REPOSITORY_SEARCH_BIN ?? 'rg' } = {}) {
		this.exec = exec;
		this.searchBin = searchBin;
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
		const revision = (await this.exec('git', ['rev-parse', 'HEAD'], { cwd: root, timeout: 2_000, maxBuffer: 8_192 })).stdout.trim();
		if (!/^[0-9a-f]{40,64}$/i.test(revision)) throw new Error('Repository revision unavailable');
		return { root, revision };
	}

	async #search(call) {
		if (
			typeof call.query !== 'string' ||
			!call.query.trim() ||
			call.query.length > MAX_QUERY_CHARS ||
			new TextEncoder().encode(call.query).byteLength > 700
		)
			throw new Error('Invalid repository search query');
		const repositories = call.repository ? [call.repository] : Object.keys(REPOSITORIES);
		const results = [];
		for (const repository of repositories) {
			const { root, revision } = await this.#root(repository);
			const term = call.query.trim();
			{
				let stdout = '';
				try {
					({ stdout } = await this.exec(
						this.searchBin,
						[
							'--json',
							'--smart-case',
							'--fixed-strings',
							'--max-count',
							'3',
							'--sort',
							'path',
							'--max-columns',
							'320',
							'--max-columns-preview',
							'--glob',
							'!**/.*/**',
							'--glob',
							'!**/*.{env,pem,key,p12,pfx}',
							'--glob',
							'*.{pl,pm,pmc,xs,h,c,cc,cpp,rs,ts,tsx,js,mjs,cjs,json,yaml,yml,toml,md,txt}',
							term,
							'.',
						],
						{ cwd: root, timeout: 8_000, maxBuffer: MAX_SEARCH_OUTPUT_BYTES },
					));
				} catch (error) {
					if (error?.code !== 1 && error?.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('Repository search failed');
					stdout = error?.stdout ?? '';
				}
				for (const line of stdout.split('\n')) {
					if (!line || results.length >= MAX_SEARCH_HITS) break;
					let event;
					try {
						event = JSON.parse(line);
					} catch {
						continue;
					}
					if (event.type !== 'match') continue;
					const path = String(event.data?.path?.text ?? '')
						.replace(/^\.\//, '')
						.replaceAll('\\', '/');
					if (!isAllowedPath(path)) continue;
					const lineNumber = event.data?.line_number;
					const excerpt = String(event.data?.lines?.text ?? '')
						.trimEnd()
						.slice(0, 320);
					if (!Number.isSafeInteger(lineNumber) || !excerpt) continue;
					results.push(sourceRecord(repository, path, revision, lineNumber, `L${lineNumber}: ${excerpt}`));
				}
				if (results.length >= MAX_SEARCH_HITS) break;
			}
			if (results.length >= MAX_SEARCH_HITS) break;
		}
		return results;
	}

	async #find(call) {
		if (typeof call.query !== 'string' || !call.query.trim() || call.query.length > MAX_QUERY_CHARS)
			throw new Error('Invalid file search query');
		const repositories = call.repository ? [call.repository] : Object.keys(REPOSITORIES);
		const results = [];
		for (const repository of repositories) {
			const { root, revision } = await this.#root(repository);
			let stdout = '';
			try {
				({ stdout } = await this.exec(
					this.searchBin,
					[
						'--files',
						'--hidden',
						'--glob',
						'!**/.*/**',
						'--glob',
						'!**/{node_modules,target,dist,coverage,.wrangler,data,vendor,build}/**',
						'.',
					],
					{ cwd: root, timeout: 8_000, maxBuffer: 2_000_000 },
				));
			} catch (error) {
				if (error?.code !== 1) throw new Error('Repository file listing failed');
			}
			const query = call.query.toLocaleLowerCase();
			for (const candidate of stdout.split('\n')) {
				const path = candidate.replace(/^\.\//, '').replaceAll('\\', '/');
				if (!path || !isAllowedPath(path) || !path.toLocaleLowerCase().includes(query)) continue;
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
		const absolute = resolve(root, call.path);
		const rootReal = await realpath(root);
		const absoluteReal = await realpath(absolute);
		const rel = relative(rootReal, absoluteReal);
		if (rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) throw new Error('Repository path escaped root');
		const bytes = await readFile(absoluteReal);
		if (bytes.byteLength > MAX_SOURCE_FILE_BYTES) throw new Error('Repository file exceeds read limit');
		const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		const lines = content.split(/\r?\n/);
		const excerpt = lines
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
