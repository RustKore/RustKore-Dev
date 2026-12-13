import { describe, expect, it } from 'vitest';
import manifest from '../integrations/discord/bot-m3-commands.json';
// @ts-expect-error The planner is a directly executable Node script with named exports.
import { planCommands } from '../scripts/discord-bot-command-plan.mjs';

describe('BOT-M3 guild command manifest', () => {
	it('contains two guild-scoped commands with native PT-BR localization', async () => {
		expect(manifest).toHaveLength(2);
		expect(manifest[0].name).toBe('ask');
		expect(manifest[0].options[0].name_localizations['pt-BR']).toBe('pergunta');
		expect(manifest[1].name_localizations['pt-BR']).toBe('Perguntar ao RustKore');
		expect(manifest.every((command: any) => command.contexts.includes(0) && command.integration_types.includes(0))).toBe(true);
	});

	it('plans targeted create/update actions and preserves unrelated guild commands', () => {
		const result = planCommands(
			[
				{ id: 'ask-id', type: 1, name: 'ask' },
				{ id: 'other-id', type: 1, name: 'help' },
			],
			[
				{ type: 1, name: 'ask' },
				{ type: 3, name: 'Ask RustKore' },
			],
		);
		expect(result.plan).toEqual([
			{ action: 'update', key: '1:ask', existingId: 'ask-id' },
			{ action: 'create', key: '3:Ask RustKore' },
		]);
		expect(result.preserved).toEqual([{ id: 'other-id', type: 1, name: 'help' }]);
		expect(
			planCommands(
				[],
				[
					{ type: 1, name: 'ask' },
					{ type: 1, name: 'ask' },
				],
			).plan[1],
		).toMatchObject({ action: 'conflict' });
	});
});
