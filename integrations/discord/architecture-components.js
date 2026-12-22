export const ARCHITECTURE_PORTUGUESE_BUTTON_ID = 'rk:architecture:pt-br:v1';

export function architecturePublicationComponents(linkComponents) {
	if (!Array.isArray(linkComponents) || linkComponents.length !== 1) throw new Error('invalid_response');
	const [row] = linkComponents;
	if (row?.type !== 1 || !Array.isArray(row.components) || row.components.length !== 1) throw new Error('invalid_response');
	return [
		{
			type: 1,
			components: [row.components[0], { type: 2, style: 2, label: '🇧🇷 Português', custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID }],
		},
	];
}
