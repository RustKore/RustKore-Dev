import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function planCommands(existing, desired) {
	if (!Array.isArray(existing) || !Array.isArray(desired)) throw new TypeError('Command inventories must be arrays');
	const seen = new Set();
	const plan = desired.map((command) => {
		const key = `${command.type}:${command.name}`;
		if (seen.has(key)) return { action: 'conflict', key, reason: 'duplicate desired command' };
		seen.add(key);
		const matches = existing.filter((item) => item.type === command.type && item.name === command.name);
		if (matches.length > 1) return { action: 'conflict', key, reason: 'duplicate existing commands' };
		return matches.length ? { action: 'update', key, existingId: matches[0].id } : { action: 'create', key };
	});
	const managed = new Set(desired.map((command) => `${command.type}:${command.name}`));
	return {
		plan,
		preserved: existing.filter((item) => !managed.has(`${item.type}:${item.name}`)).map(({ id, type, name }) => ({ id, type, name })),
	};
}

async function main() {
	const args = process.argv.slice(2);
	if (args[0] !== 'plan' || args.includes('--apply'))
		throw new Error(
			'This milestone supports local planning only: node scripts/discord-bot-command-plan.mjs plan <existing-command-inventory.json>',
		);
	const manifest = JSON.parse(await readFile(new URL('../integrations/discord/bot-m3-commands.json', import.meta.url), 'utf8'));
	const existing = JSON.parse(await readFile(args[1], 'utf8'));
	process.stdout.write(`${JSON.stringify(planCommands(existing, manifest), null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
	main().catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exitCode = 1;
	});
