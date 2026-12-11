import { REST } from '@discordjs/rest';

const applicationId = process.env.DISCORD_APPLICATION_ID;
const guildId = process.env.M4_ARCHITECTURE_GUILD_ID;
const token = process.env.DISCORD_BOT_TOKEN;
if (!applicationId || !/^\d{17,20}$/.test(guildId ?? '') || !token)
	throw new Error('Set the existing application ID, bot token, and authorized test guild ID in the local environment.');
const rest = new REST({ version: '10' }).setToken(token);
const option = (type, name, description, required = false, choices) => ({
	type,
	name,
	description,
	required,
	...(choices ? { choices } : {}),
});
const command = {
	name: 'architecture',
	description: 'Work with RustKore architecture proposals',
	type: 1,
	options: [
		{
			type: 1,
			name: 'propose',
			description: 'Create an architecture proposal',
			options: [
				option(
					3,
					'class',
					'Decision class',
					true,
					['A', 'B', 'C', 'D'].map((value) => ({ name: value, value })),
				),
				option(
					3,
					'visibility',
					'Choose whether the proposal is private or public',
					true,
					['private', 'public'].map((value) => ({ name: value, value })),
				),
				option(3, 'related_elements', 'Optional exact Workspace element names, separated by commas'),
			],
		},
		{
			type: 1,
			name: 'view',
			description: 'View the proposal linked to this topic or a public ID',
			options: [option(3, 'decision_id', 'Public decision ID (optional in a linked topic)')],
		},
		{
			type: 1,
			name: 'search',
			description: 'Search visible public proposals',
			options: [option(3, 'query', 'Words from the title or problem')],
		},
		{ type: 1, name: 'alternative', description: 'Add an alternative in this linked discussion topic' },
		{
			type: 1,
			name: 'edit',
			description: 'Edit this proposal in the Workspace',
			options: [
				option(3, 'decision_id', 'Returned proposal ID (optional inside a linked topic)'),
				option(5, 'publish', 'Explicitly publish your private draft as a public discussion'),
			],
		},
	],
};
const route = `/applications/${applicationId}/guilds/${guildId}/commands`;
const existing = await rest.get(route);
const match = existing.find((item) => item.name === command.name && item.type === command.type);
if (match) {
	if (JSON.stringify(match.options ?? []) !== JSON.stringify(command.options)) {
		if (!process.argv.includes('--update-existing'))
			throw new Error(
				'An /architecture command already exists with a different definition; pass --update-existing only when it is this M4.3 test command.',
			);
		await rest.patch(`${route}/${match.id}`, { body: command });
		console.log('Updated only the existing /architecture command in the authorized guild.');
	} else console.log('The /architecture command already has the expected definition in the authorized guild.');
} else {
	await rest.post(route, { body: command });
	console.log('Registered the /architecture command in the authorized guild.');
}
