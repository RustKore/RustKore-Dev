import test from 'node:test';
import assert from 'node:assert/strict';
import { indexRepositorySource } from './bot-source-indexer.mjs';

test('indexes internal TypeScript and JavaScript symbols plus module relationships', () => {
	const result = indexRepositorySource(
		`import { run } from './worker.js';\nfunction privatePlan() { return run(); }\nclass Scheduler { heartbeat() { return privatePlan(); } }\n`,
		'src/scheduler.ts',
	);
	assert.equal(result.language, 'typescript');
	assert.ok(result.references.includes('./worker.js'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'privatePlan' && symbol.kind === 'function'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'Scheduler.heartbeat' && symbol.kind === 'method'));
	assert.ok(result.symbols.every((symbol) => Number.isInteger(symbol.lineStart) && Number.isInteger(symbol.lineEnd)));
});

test('indexes Rust functions and use/module relationships', () => {
	const result = indexRepositorySource(
		`use crate::world::Actor;\nmod combat;\npub async fn attack(target: Actor) {\n  strike(target);\n}\nstruct State { hp: u32 }\n`,
		'src/ai.rs',
	);
	assert.equal(result.language, 'rust');
	assert.ok(result.references.includes('crate::world::Actor'));
	assert.ok(result.references.includes('combat'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'attack'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'State'));
});

test('indexes Perl packages and subroutines independently of the TypeScript parser', () => {
	const result = indexRepositorySource(
		`package AI::CoreLogic;\nuse Network::Send;\nsub iterate {\n  if ($ready) { process(); }\n}\nsub process { return 1; }\n`,
		'src/AI/CoreLogic.pm',
	);
	assert.equal(result.language, 'perl');
	assert.ok(result.references.includes('Network::Send'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'AI::CoreLogic' && symbol.kind === 'package'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'iterate' && symbol.kind === 'subroutine'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'process' && symbol.kind === 'subroutine'));
});

test('gives repeated symbols unique catalog names while preserving each source span', () => {
	const source = `sub getClientDist { return 'first'; }\nsub getClientDist { return 'second'; }\n`;
	const result = indexRepositorySource(source, 'src/Utils.pm');
	const matches = result.symbols.filter((symbol) => symbol.name.startsWith('getClientDist@'));
	assert.equal(matches.length, 2);
	assert.equal(new Set(matches.map((symbol) => symbol.name)).size, 2);
	assert.deepEqual(
		matches.map((symbol) => source.slice(symbol.start, symbol.end).trim()),
		["sub getClientDist { return 'first'; }", "sub getClientDist { return 'second'; }"],
	);
});

test('indexes XS declarations, native functions, and include relationships', () => {
	const result = indexRepositorySource(
		`#include "algorithm.h"\nMODULE = XSTools PACKAGE = PathFinding\nint find_route(int start) { return start; }\nBOOT:\n  initialize();\n`,
		'src/auto/XSTools/PathFinding/PathFinding.xs',
	);
	assert.equal(result.language, 'native');
	assert.ok(result.references.includes('algorithm.h'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'XSTools' && symbol.kind === 'xs_module'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'PathFinding' && symbol.kind === 'xs_package'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'find_route'));
	assert.ok(result.symbols.some((symbol) => symbol.name === 'BOOT'));
});

test('indexes Markdown sections and configuration keys as retrievable spans', () => {
	const markdown = indexRepositorySource('# OpenKore\nOverview.\n## AI\nThe loop.\n## Network\nPackets.\n', 'README.md');
	assert.ok(markdown.symbols.some((symbol) => symbol.name === 'AI' && symbol.end > symbol.start + 5));
	const config = indexRepositorySource('attackAuto 2\nroute_randomWalk 1\n', 'control/config.txt');
	assert.ok(config.symbols.some((symbol) => symbol.name === 'attackAuto' && symbol.kind === 'data_key'));
	assert.equal(Object.hasOwn(config, 'text'), false, 'index output contains spans and names, never source contents');
});

test('splits large source symbols into bounded, addressable fragments', () => {
	const body = `fn large() {\n${'  let value = 1;\n'.repeat(1_100)}}`;
	const result = indexRepositorySource(body, 'large.rs');
	const fragments = result.symbols.filter((symbol) => symbol.name.startsWith('large (part '));
	assert.ok(fragments.length > 1);
	assert.ok(fragments.every((symbol) => symbol.end - symbol.start <= 12_000));
});
