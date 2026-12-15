import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { cachedPublicRevisions, LocalRepositoryTools, validateRepositoryToolCall } from '../src/repository-tools.js';

test('searches, locates, and reads real code from an authorized local working copy', async () => {
	const root = await mkdtemp(join(tmpdir(), 'rustkore-repository-tools-'));
	try {
		await mkdir(join(root, 'src'));
		await writeFile(
			join(root, 'src', 'AI.pm'),
			'sub iterate {\n  return attack();\n}\nmy $api_token = "test-secret-value-not-real";\nsub attack { 1 }\n',
		);
		await writeFile(join(root, '.env'), 'TOKEN=should-not-be-visible\n');
		execFileSync('git', ['init', '-q'], { cwd: root });
		execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/OpenKore/openkore.git'], { cwd: root });
		execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'add', '.'], { cwd: root });
		execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], { cwd: root });
		const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
		const tools = new LocalRepositoryTools({ roots: { openkore: root }, confirmRevision: async () => revision });
		const hits = await tools.execute({ name: 'search_repository_code', repository: 'openkore', query: 'iterate' });
		assert.equal(hits.length, 1);
		assert.match(hits[0].text, /sub iterate/);
		assert.match(hits[0].provenance.url, /github\.com\/OpenKore\/openkore\/blob\/[0-9a-f]{40}\/src\/AI\.pm#L1/);
		assert.match(hits[0].contentSha256, /^[0-9a-f]{64}$/);
		const files = await tools.execute({ name: 'find_repository_files', repository: 'openkore', query: 'AI.pm' });
		assert.deepEqual(
			files.map((source) => source.provenance.path),
			['src/AI.pm'],
		);
		assert.equal(files[0].citationEligible, false);
		const read = await tools.execute({
			name: 'read_repository_file',
			repository: 'openkore',
			path: 'src/AI.pm',
			startLine: 2,
			lineCount: 2,
		});
		assert.match(read[0].text, /2:   return attack/);
		const sanitized = await tools.execute({
			name: 'read_repository_file',
			repository: 'openkore',
			path: 'src/AI.pm',
			startLine: 4,
			lineCount: 1,
		});
		assert.equal(sanitized[0].text.includes('test-secret-value-not-real'), false);
		assert.match(sanitized[0].text, /\[redacted\]/);
		await assert.rejects(tools.execute({ name: 'read_repository_file', repository: 'openkore', path: '.env' }));
		await writeFile(join(root, 'src', 'AI.pm'), 'unpublished change\n');
		await writeFile(join(root, 'src', 'unpublished.pm'), 'unpublished secret\n');
		const original = await tools.execute({ name: 'read_repository_file', repository: 'openkore', path: 'src/AI.pm', lineCount: 1 });
		assert.match(original[0].text, /sub iterate/);
		await assert.rejects(tools.execute({ name: 'read_repository_file', repository: 'openkore', path: 'src/unpublished.pm' }));
		assert.deepEqual(await tools.execute({ name: 'search_repository_code', repository: 'openkore', query: 'unpublished' }), []);
		assert.deepEqual(await tools.execute({ name: 'search_repository_code', repository: 'openkore', query: '--help' }), []);
		assert.deepEqual(await tools.execute({ name: 'find_repository_files', repository: 'openkore', query: 'unpublished' }), []);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('rejects path traversal, symlinks outside the clone, unsupported files, and invalid plans', async () => {
	const root = await mkdtemp(join(tmpdir(), 'rustkore-repository-tools-'));
	const outside = await mkdtemp(join(tmpdir(), 'rustkore-repository-outside-'));
	try {
		await writeFile(join(root, 'safe.rs'), 'fn safe() {}\n');
		await writeFile(join(outside, 'secret.rs'), 'const TOKEN: &str = "private";\n');
		await symlink(join(outside, 'secret.rs'), join(root, 'linked.rs'));
		execFileSync('git', ['init', '-q'], { cwd: root });
		execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/RustKore/RustKore.git'], { cwd: root });
		execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'add', 'safe.rs'], { cwd: root });
		execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], { cwd: root });
		const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
		const tools = new LocalRepositoryTools({ roots: { rustkore: root }, confirmRevision: async () => revision });
		await assert.rejects(tools.execute({ name: 'read_repository_file', repository: 'rustkore', path: '../secret.rs' }));
		await assert.rejects(tools.execute({ name: 'read_repository_file', repository: 'rustkore', path: 'linked.rs' }));
		assert.equal(validateRepositoryToolCall({ name: 'read_repository_file', repository: 'rustkore', path: '../secret.rs' }), false);
		assert.equal(validateRepositoryToolCall({ name: 'search_repository_code', repository: 'unknown', query: 'safe' }), false);
		execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/example/other.git'], { cwd: root });
		await assert.rejects(tools.execute({ name: 'read_repository_file', repository: 'rustkore', path: 'safe.rs' }));
	} finally {
		await rm(root, { recursive: true, force: true });
		await rm(outside, { recursive: true, force: true });
	}
});


test('shares public revision confirmations and expires or evicts them', async () => {
	let time = 0;
	let calls = 0;
	const confirm = cachedPublicRevisions(async () => {
		calls++;
		if (calls === 2) throw new Error('unavailable');
		return 'revision-' + calls;
	}, { now: () => time, ttlMs: 100 });
	const repo = { upstream: 'OpenKore/openkore' };
	assert.deepEqual(await Promise.all([confirm(repo), confirm(repo)]), ['revision-1', 'revision-1']);
	assert.equal(await confirm(repo), 'revision-1');
	time = 101;
	await assert.rejects(confirm(repo));
	assert.equal(await confirm(repo), 'revision-3');
	assert.equal(calls, 3);
});
