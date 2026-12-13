#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { access, chmod, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const preservedRoot = '/Users/juanbosca/Documents/GitHub/RustKore-DEV';
const outputDir = resolve(root, '.bot-pilot');
const stateDir = resolve(root, '.wrangler/bot-grounded-pilot');
const envPath = resolve(outputDir, 'grounded-pilot.env');
const keyPath = resolve(outputDir, 'ledger-key');
const c4SnapshotPath = resolve(outputDir, 'grounded-public-c4-snapshot.json');
const c4SqlPath = resolve(outputDir, 'grounded-public-c4-seed.sql');
const ledgerSqlPath = resolve(outputDir, 'grounded-ledger-import.sql');
const preparationPath = resolve(outputDir, 'grounded-pilot-preparation.json');

function run(command, args, options = {}) {
	const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, ...options });
	if (result.status !== 0) throw new Error(`${command} failed (exit ${result.status}); output suppressed`);
	return result.stdout;
}

function sql(value) {
	if (value === null || value === undefined) return 'NULL';
	if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
	return `'${String(value).replaceAll("'", "''")}'`;
}

function digest(value) {
	return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function writePrivateOrVerify(path, content) {
	try {
		await writeFile(path, content, { flag: 'wx', mode: 0o600 });
	} catch (error) {
		if (error?.code !== 'EEXIST') throw error;
		const [existing, metadata] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
		if (existing !== content || (metadata.mode & 0o777) !== 0o600)
			throw new Error('Existing pilot credential file differs or has unsafe permissions; preserve it and stop.');
	}
	await chmod(path, 0o600);
}

for (const path of [stateDir, outputDir]) {
	try {
		await readFile(resolve(path, '.grounded-pilot-prepared'));
		throw new Error('A grounded pilot preparation already exists; do not reset or overwrite its ledger.');
	} catch (error) {
		if (error?.code !== 'ENOENT') throw error;
	}
}
try {
	await access(stateDir);
	throw new Error('Grounded pilot D1 state already exists; preserve it and do not rerun preparation.');
} catch (error) {
	if (error?.code !== 'ENOENT') throw error;
}

const config = await readFile(resolve(root, 'wrangler.bot-grounded-pilot.jsonc'), 'utf8');
if (
	!/"ai"\s*:\s*\{[^}]*"binding"\s*:\s*"AI"[^}]*"remote"\s*:\s*true[^}]*\}/s.test(config) ||
	/AI_GATEWAY|gateway_id|OPENAI_API_KEY|api\.openai\.com/i.test(config)
)
	throw new Error('Pilot must use only native Workers AI binding and local D1.');
if (!/"database_id"\s*:\s*"00000000-0000-0000-0000-000000000000"/.test(config)) throw new Error('Pilot D1 must remain local/disposable.');

const sourceKeyPath = resolve(preservedRoot, '.bot-pilot/ledger-key');
const sourceDbDir = resolve(preservedRoot, '.wrangler/bot-pilot/v3/d1/miniflare-D1DatabaseObject');
const sourceDbNames = (await readdir(sourceDbDir)).filter((name) => /^[0-9a-f]{64}\.sqlite$/.test(name));
if (sourceDbNames.length !== 1) throw new Error('Preserved local pilot ledger database is missing or ambiguous.');
const sourceDbPath = resolve(sourceDbDir, sourceDbNames[0]);
const sourceKey = (await readFile(sourceKeyPath, 'utf8')).trim();
if (!/^[0-9a-f]{64}$/.test(sourceKey)) throw new Error('Preserved local HMAC key is unavailable or invalid.');
await mkdir(outputDir, { recursive: true, mode: 0o700 });
await writePrivateOrVerify(keyPath, `${sourceKey}\n`);
await writePrivateOrVerify(envPath, `BOT_LEDGER_HMAC_SECRET=${sourceKey}\n`);

const sourceStats = run('sqlite3', [
	'-readonly',
	sourceDbPath,
	"SELECT COUNT(*)||'|'||COALESCE(SUM(CASE WHEN record_kind='inference' THEN CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END ELSE 0 END),0) FROM bot_request_ledger;",
])
	.trim()
	.split('|')
	.map(Number);
if (sourceStats.length !== 2 || !Number.isSafeInteger(sourceStats[0]) || sourceStats[0] < 1)
	throw new Error('Preserved ledger baseline could not be read.');
const ledgerSql = run('sqlite3', [
	'-readonly',
	'-cmd',
	'.mode insert bot_request_ledger',
	sourceDbPath,
	'SELECT * FROM bot_request_ledger ORDER BY created_at,request_key,attempt_no;',
]);
if ((ledgerSql.match(/INSERT INTO bot_request_ledger/g) ?? []).length !== sourceStats[0])
	throw new Error('Ledger export did not preserve every row; no local D1 import was attempted.');
await writeFile(ledgerSqlPath, ledgerSql, { flag: 'wx', mode: 0o600 });

const c4Response = await fetch('https://rustkore.dev/api/architecture/model', { signal: AbortSignal.timeout(10_000) });
if (!c4Response.ok) throw new Error(`Public C4 model unavailable (HTTP ${c4Response.status}).`);
const publicModel = await c4Response.json();
if (!Array.isArray(publicModel.elements) || !Array.isArray(publicModel.relationships)) throw new Error('Public C4 model shape changed.');
// Deliberately keep only public C4 element/relationship fields. Do not read decisions,
// work links, questions, comments, task records, or any private identity metadata.
const elements = publicModel.elements.map((element) => ({
	id: element.id,
	name: element.name,
	kind: element.type,
	parentId: element.parentId ?? null,
	displayOrder: Number(element.displayOrder ?? 0),
	description: String(element.description ?? ''),
	responsibilities: Array.isArray(element.responsibilities) ? element.responsibilities.map(String) : [],
	boundaries: Array.isArray(element.excludes) ? element.excludes.map(String) : [],
	contracts: Array.isArray(element.contracts) ? element.contracts.map(String) : [],
	definitionState: element.definitionState,
	implementationState: String(element.implementationState ?? 'unknown').replaceAll(' ', '_'),
	revision: Number(element.revision ?? 1),
}));
const elementIds = new Set(elements.map((element) => element.id));
const relationships = publicModel.relationships.map((relationship) => ({
	id: relationship.id,
	sourceId: relationship.fromId,
	targetId: relationship.toId,
	kind: relationship.kind,
	stage: relationship.stage ?? 'external',
	purpose: String(relationship.label ?? relationship.purpose ?? 'related'),
	meaning: String(relationship.meaning ?? ''),
	definitionState: relationship.definitionState ?? 'proposed',
	revision: Number(relationship.revision ?? 1),
}));
if (
	elements.length < 1 ||
	elements.length > 500 ||
	relationships.length > 500 ||
	elements.some((element) => !element.id || !element.name || !elementIds.has(element.id)) ||
	relationships.some((relationship) => !elementIds.has(relationship.sourceId) || !elementIds.has(relationship.targetId))
)
	throw new Error('Public C4 snapshot failed structural validation.');
const observedAt = new Date().toISOString();
const c4Snapshot = { source: 'https://rustkore.dev/api/architecture/model', observedAt, elements, relationships };
const c4Hash = digest(c4Snapshot);
await writeFile(c4SnapshotPath, `${JSON.stringify({ ...c4Snapshot, sha256: c4Hash }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });

const c4Statements = [];
for (const element of elements.sort((a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id))) {
	c4Statements.push(
		`INSERT OR REPLACE INTO architecture_elements(id,name,kind,parent_id,description,responsibilities_json,boundaries_json,contracts_json,definition_state,implementation_state,revision,display_order) VALUES(${[
			element.id,
			element.name,
			element.kind,
			element.parentId,
			element.description,
			JSON.stringify(element.responsibilities),
			JSON.stringify(element.boundaries),
			JSON.stringify(element.contracts),
			element.definitionState,
			element.implementationState,
			element.revision,
			element.displayOrder,
		]
			.map(sql)
			.join(',')});`,
	);
}
for (const relationship of relationships) {
	c4Statements.push(
		`INSERT OR REPLACE INTO architecture_relationships(id,source_id,target_id,kind,stage,purpose,meaning,definition_state,revision) VALUES(${[
			relationship.id,
			relationship.sourceId,
			relationship.targetId,
			relationship.kind,
			relationship.stage,
			relationship.purpose,
			relationship.meaning,
			relationship.definitionState,
			relationship.revision,
		]
			.map(sql)
			.join(',')});`,
	);
}
await writeFile(c4SqlPath, `${c4Statements.join('\n')}\n`, { flag: 'wx', mode: 0o600 });

run('npx', [
	'wrangler',
	'd1',
	'migrations',
	'apply',
	'rustkore-bot-grounded-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-grounded-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-grounded-pilot',
]);
run('npx', [
	'wrangler',
	'd1',
	'execute',
	'rustkore-bot-grounded-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-grounded-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-grounded-pilot',
	'--file',
	'scripts/bot-pilot-seed.sql',
]);
run('npx', [
	'wrangler',
	'd1',
	'execute',
	'rustkore-bot-grounded-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-grounded-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-grounded-pilot',
	'--file',
	'.bot-pilot/grounded-public-c4-seed.sql',
]);
run('npx', [
	'wrangler',
	'd1',
	'execute',
	'rustkore-bot-grounded-pilot-disposable',
	'--local',
	'--config',
	'wrangler.bot-grounded-pilot.jsonc',
	'--persist-to',
	'.wrangler/bot-grounded-pilot',
	'--file',
	'.bot-pilot/grounded-ledger-import.sql',
]);

const freeze = {
	preparedAt: observedAt,
	preservedLedgerBaseline: { rows: sourceStats[0], reservedOrUsedNeurons: sourceStats[1] },
	c4Snapshot: { source: c4Snapshot.source, observedAt, sha256: c4Hash, elements: elements.length, relationships: relationships.length },
	stateDirectory: '.wrangler/bot-grounded-pilot',
	ledgerPreserved: true,
	productionD1Used: false,
};
await writeFile(preparationPath, `${JSON.stringify(freeze, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
await writeFile(resolve(outputDir, '.grounded-pilot-prepared'), 'prepared\n', { flag: 'wx', mode: 0o600 });
process.stdout.write(`${JSON.stringify(freeze, null, 2)}\n`);
