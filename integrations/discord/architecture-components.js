export const ARCHITECTURE_PORTUGUESE_BUTTON_ID = 'rk:architecture:pt-br:v1';

export function architecturePublicationComponents(linkComponents) {
	if (!Array.isArray(linkComponents) || linkComponents.length !== 1) throw new Error('invalid_response');
	const [row] = linkComponents;
	if (row?.type !== 1 || !Array.isArray(row.components) || row.components.length < 1 || row.components.length > 5)
		throw new Error('invalid_response');
	const portugueseButtons = row.components.filter((component) => component?.custom_id === ARCHITECTURE_PORTUGUESE_BUTTON_ID);
	const links = row.components.filter((component) => component?.type === 2 && component?.style === 5 && typeof component?.url === 'string');
	if (links.length !== 1 || portugueseButtons.length > 1 || row.components.length !== links.length + portugueseButtons.length)
		throw new Error('invalid_response');
	if (portugueseButtons.length === 1) {
		const button = portugueseButtons[0];
		if (button.type !== 2 || button.style !== 2 || button.label !== '🇧🇷 Português' || button.url !== undefined || button.disabled === true)
			throw new Error('invalid_response');
		return [{ ...row, type: 1, components: row.components }];
	}
	if (row.components.length !== 1) throw new Error('invalid_response');
	return [
		{
			...row,
			type: 1,
			components: [...row.components, { type: 2, style: 2, label: '🇧🇷 Português', custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID }],
		},
	];
}
