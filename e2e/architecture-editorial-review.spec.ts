import { expect, test } from '@playwright/test';

const proposal = (id: string, title: string) => ({
	batchId: 'synthetic-batch',
	decisionId: `synthetic-${id.toLowerCase()}`,
	canonicalId: id,
	title,
	sourceRevision: 2,
	currentRevision: 2,
	currentSourceSha256: `source-${id}`,
	proposalSha256: `proposal-${id}`,
	reviewState: 'pending',
	latestOutboxState: 'not_queued',
	preparedAs: 'Codex (automated editorial preparation; human review pending)',
	officialRecordCurrent: { ptBR: { title: `Atual ${id}`, problem: `Questão atual ${id}` }, en: null },
	officialRecordProposed: {
		ptBR: { title: `Atual ${id}`, problem: `Questão atual ${id}` },
		en: { title, problem: `How should RustKore approach ${id}?` },
	},
	discordCopyCurrent: { title: `Atual ${id}`, question: `Questão ${id}`, discussion: '', conclusion: '', alternatives: [] },
	discordCopyProposed: {
		title: `${id} · ${title}`,
		question: `How should RustKore approach ${id}?`,
		discussion: `Discuss the source-backed context for ${id}.`,
		conclusion: '',
		alternatives: [{ sourceIndex: 0, title: 'Option grounded in the official record.' }],
	},
	evidence: [`https://github.com/RustKore/RustKore/blob/main/docs/architecture.md#${id}`],
	horizon: 'MVP',
	formalUnits: 'One unit remains pending.',
	rationale: `Keep ${id} open while clarifying its English copy.`,
	recordUrl: `https://rustkore.dev/architecture.html#question=${id}`,
	discordTopicUrl: `https://discord.com/channels/1578496950393639105/1581095428458283019`,
	stale: false,
	alternativeLabels: ['Alternative'],
	history: [],
});

test('architecture editorial queue filters and reviews a selected batch without trusting client reviewer identity', async ({ page }) => {
	const items = [proposal('D49', 'Configuration file organization'), proposal('D50', 'Configuration validation')];
	let reviewRequest: Record<string, unknown> | null = null;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: {
						total: 2,
						pending: 2,
						approved: 0,
						rejected: 0,
						stale: 0,
						applied: 0,
						publicationPending: 0,
						publicationFailed: 0,
						published: 0,
					},
					items,
				},
			});
		}
		if (url.pathname === '/api/architecture/editorial-review/approve' && route.request().method() === 'POST') {
			reviewRequest = route.request().postDataJSON() as Record<string, unknown>;
			return route.fulfill({ json: { results: [{ decisionId: 'synthetic-d49', result: 'approved' }] } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		if (url.pathname === '/api/architecture/model')
			return route.fulfill({ json: { levels: ['C1', 'C2', 'C3'], elements: [], relationships: [], decisions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/architecture.html?view=decisions');
	const panel = page.locator('#editorial-review-panel');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(panel).toBeVisible();
	await expect(page.locator('.editorial-review-count')).toHaveCount(9);
	await expect(page.getByText('Prepared as: Codex (automated editorial preparation; human review pending)')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Open existing Discord topic' })).toHaveAttribute('href', /1581095428458283019/);
	await expect(page.locator('.editorial-review-diff-side')).toHaveCount(12);
	const controls = await page.locator('.editorial-review-edit-form input, .editorial-review-edit-form textarea, .editorial-review-row input').evaluateAll(fields =>
		fields.map(field => ({ name: (field as HTMLInputElement).name, autocomplete: field.getAttribute('autocomplete'), type: (field as HTMLInputElement).type })),
	);
	expect(controls.length).toBeGreaterThan(0);
	expect(controls.filter(field => !field.name || (field.type !== 'checkbox' && !field.autocomplete))).toEqual([]);


	await page.locator('#editorial-review-search').fill('D49');
	await expect(page.locator('.editorial-review-row')).toHaveCount(1);
	await page.locator('#editorial-review-search').fill('');
	await page.locator('.editorial-review-row input').nth(0).check();
	await page.locator('.editorial-review-row input').nth(1).check();
	await page.getByRole('button', { name: 'Approve selected' }).click();
	const dialog = page.locator('#editorial-review-dialog');
	await expect(dialog).toBeVisible();
	await expect(dialog.locator('#editorial-review-confirm-content input[type=checkbox]')).toHaveCount(2);
	await dialog.locator('#editorial-review-confirm-content input[type=checkbox]').nth(1).uncheck();
	await dialog.locator('#editorial-review-confirm-auth').fill('authorized editorial review fixture');
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.locator('#editorial-review-status')).toContainText('Operation completed');
	expect(reviewRequest).not.toBeNull();
	expect((reviewRequest?.items as unknown[]).length).toBe(1);
	expect(reviewRequest).not.toHaveProperty('reviewerId');

	await page.setViewportSize({ width: 390, height: 844 });
	const geometry = await page.evaluate(() => ({
		width: document.documentElement.clientWidth,
		scrollWidth: document.documentElement.scrollWidth,
	}));
	expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
});

test('proposal titles follow the selected locale and Markdown is rendered safely with explicit unchanged fields', async ({ page }) => {
	const item = proposal('D01', 'Prototype, Alpha, and MVP scope');
	item.officialRecordProposed.ptBR.title = 'Escopo de Prototype, Alpha e MVP';
	item.officialRecordCurrent.ptBR.title = item.officialRecordProposed.ptBR.title;
	item.officialRecordCurrent.en = { ...item.officialRecordProposed.en };
	item.formalUnits = '**scope — approved**';
	item.rationale = 'Preserves **approved scope** without changing formal state.';
	item.automatedReview = { result: 'requires_human', validatorId: 'rustkore-editorial-source-match' };
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({ json: { permissions: { maintain: true, review: true }, counts: { total: 1, pending: 1 }, items: [item] } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});
	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(page.locator('.editorial-review-row-content strong')).toHaveText('D01 · Prototype, Alpha, and MVP scope');
	await page.locator('.editorial-review-row-content').click();
	await expect(page.locator('#editorial-review-detail h3')).toHaveText('D01 · Prototype, Alpha, and MVP scope');
	await expect(page.locator('#editorial-review-detail')).toContainText('Unchanged');
	await expect(page.locator('.editorial-review-audit-type')).toContainText('Automated validation · human review required');
	await expect(page.locator('#editorial-review-detail strong').filter({ hasText: 'scope — approved' })).toBeVisible();
	await expect(page.locator('#editorial-review-detail')).not.toContainText('**scope — approved**');
	await page.locator('#language-select').selectOption('pt-BR');
	await expect(page.locator('.editorial-review-row-content strong')).toHaveText('D01 · Escopo de Prototype, Alpha e MVP');
	await expect(page.locator('#editorial-review-detail h3')).toHaveText('D01 · Escopo de Prototype, Alpha e MVP');
	await expect(page.locator('#editorial-review-detail')).toContainText('Sem alteração');
	await expect(page.locator('.editorial-review-audit-type')).toContainText('Validação automatizada · revisão humana necessária');
	await expect(page.locator('.editorial-review-metadata')).toBeVisible();
});

test('editorial review chrome switches locale in place while preserving queue state and an open batch confirmation', async ({ page }) => {
	const pending = { ...proposal('D49', 'Configuration file organization'), horizon: 'MVP' };
	const conflict = {
		...proposal('D50', 'Configuration validation'),
		reviewState: 'stale',
		stale: true,
		lastError: 'The proposed alternatives no longer map unambiguously to the source alternatives.',
		horizon: 'MVP',
	};
	const secondPending = { ...proposal('D51', 'Condition evaluation'), horizon: 'MVP' };
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: {
						total: 3,
						pending: 2,
						approved: 0,
						rejected: 0,
						stale: 1,
						applied: 0,
						publicationPending: 0,
						publicationFailed: 0,
						published: 0,
					},
					items: [pending, conflict, secondPending],
				},
			});
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});
	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(page.getByRole('heading', { name: 'Consolidated editorial review' })).toBeVisible();
	await page.locator('#editorial-review-state').selectOption('pending');
	await page.locator('#editorial-review-horizon').selectOption('MVP');
	await page.locator('#editorial-review-search').fill('D49');
	await page.locator('.editorial-review-row input').check();
	await page.locator('#language-select').selectOption('pt-BR');
	await expect(page.getByRole('heading', { name: 'Revisão editorial consolidada' })).toBeVisible();
	await expect(page.locator('#editorial-review-state').locator('option').first()).toHaveText('Todos os estados');
	await expect(page.locator('#editorial-review-search')).toHaveAttribute('placeholder', 'Dxx, título ou texto');
	await expect(page.locator('#editorial-review-state')).toHaveValue('pending');
	await expect(page.locator('#editorial-review-horizon')).toHaveValue('MVP');
	await expect(page.locator('#editorial-review-search')).toHaveValue('D49');
	await expect(page.locator('.editorial-review-row input')).toBeChecked();
	await expect(page.locator('#editorial-review-selection-count')).toHaveText('1 selecionadas');
	await page.locator('#editorial-review-search').fill('');
	await page.locator('#editorial-review-state').selectOption('');
	await page.locator('#editorial-review-horizon').selectOption('');
	await page.locator('.editorial-review-row-content').filter({ hasText: 'D50' }).click();
	await expect(page.locator('.editorial-review-status[data-kind="error"]')).toContainText('Esta proposta diverge da fonte atual');
	await page.locator('.editorial-review-row input').nth(2).check();
	await page.getByRole('button', { name: 'Aprovar selecionadas' }).click();
	const dialog = page.locator('#editorial-review-dialog');
	await dialog.locator('#editorial-review-confirm-auth').fill('fixture authorization');
	await dialog.locator('#editorial-review-confirm-rationale').fill('fixture rationale');
	await dialog.locator('#editorial-review-confirm-content input[type="checkbox"]').nth(1).uncheck();
	await page.locator('#language-select').selectOption('en');
	await expect(dialog.getByRole('heading', { name: 'Confirm editorial operation' })).toBeVisible();
	await expect(dialog.locator('#editorial-review-confirm-auth')).toHaveValue('fixture authorization');
	await expect(dialog.locator('#editorial-review-confirm-rationale')).toHaveValue('fixture rationale');
	await expect(dialog.locator('#editorial-review-confirm-content input[type="checkbox"]')).toHaveCount(2);
	await expect(dialog.locator('#editorial-review-confirm-content input[type="checkbox"]:checked')).toHaveCount(1);
	await expect(dialog.locator('#editorial-review-confirm-content input[type="checkbox"]').nth(1)).not.toBeChecked();
	await dialog.locator('#editorial-review-confirm-content input[type="checkbox"]').nth(1).check();
	await expect(dialog.locator('#editorial-review-confirm-content input[type="checkbox"]:checked')).toHaveCount(2);
	await expect(dialog.locator('#editorial-review-confirm-auth-label')).toHaveText('Authorization reference');
});

test('editorial review empty and API failure states are localized in both supported locales', async ({ page }) => {
	let fail = false;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			if (fail) return route.fulfill({ status: 503, json: { error: 'fixture failure' } });
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: {
						total: 0,
						pending: 0,
						approved: 0,
						rejected: 0,
						stale: 0,
						applied: 0,
						publicationPending: 0,
						publicationFailed: 0,
						published: 0,
					},
					items: [],
				},
			});
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});
	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(page.locator('#editorial-review-list')).toContainText('No imported package. Import the reviewed public package to start.');
	await page.locator('#language-select').selectOption('pt-BR');
	await expect(page.locator('#editorial-review-list')).toContainText(
		'Ainda não há pacote importado. Importe o pacote público revisado para começar.',
	);
	fail = true;
	await page.locator('#editorial-review-refresh').click();
	await expect(page.locator('#editorial-review-status')).toHaveText('Não foi possível carregar a fila editorial.');
	await page.locator('#language-select').selectOption('en');
	await expect(page.locator('#editorial-review-status')).toHaveText('The editorial queue could not be loaded.');
});

test('confirmation submits the exact proposal snapshot the reviewer saw even if the queue refreshes', async ({ page }) => {
	const original = proposal('D49', 'Configuration file organization');
	const replacement = { ...proposal('D49', 'A changed proposal not yet reviewed'), proposalSha256: 'replacement-proposal-hash' };
	let loads = 0;
	let releaseRefresh: (() => void) | undefined;
	const refreshGate = new Promise<void>((resolve) => (releaseRefresh = resolve));
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			loads++;
			if (loads === 2) await refreshGate;
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: { total: 1, pending: 1 },
					items: [loads === 1 ? original : replacement],
				},
			});
		}
		if (url.pathname === '/api/architecture/editorial-review/approve' && route.request().method() === 'POST') {
			return route.fulfill({ json: { results: [{ decisionId: original.decisionId, result: 'approved' }] } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		if (url.pathname === '/api/architecture/model')
			return route.fulfill({ json: { levels: ['C1', 'C2', 'C3'], elements: [], relationships: [], decisions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await page.getByRole('button', { name: 'Refresh' }).click();
	await page.locator('.editorial-review-row input').check();
	await page.getByRole('button', { name: 'Approve selected' }).click();
	const dialog = page.locator('#editorial-review-dialog');
	await expect(dialog).toContainText('Configuration file organization');
	releaseRefresh?.();
	await expect(page.getByText('A changed proposal not yet reviewed', { exact: true })).toBeVisible();
	await expect(dialog).toContainText('Configuration file organization');
	await expect(dialog).not.toContainText('A changed proposal not yet reviewed');
	await dialog.locator('#editorial-review-confirm-auth').fill('confirmed original proposal snapshot');
	const approvalRequest = page.waitForRequest((request) => request.url().endsWith('/api/architecture/editorial-review/approve'));
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	const request = await approvalRequest;
	const submitted = request.postDataJSON() as Record<string, unknown>;
	expect((submitted.items as Array<{ proposalSha256: string }>)[0].proposalSha256).toBe(original.proposalSha256);
});

test('proposal with no source alternatives can be saved without manufacturing an empty alternative', async ({ page }) => {
	const item = proposal('D14', 'Configuration format');
	item.discordCopyCurrent = { title: 'Configuration format', question: 'Which format?', discussion: '', conclusion: '', alternatives: [] };
	item.discordCopyProposed = {
		title: 'D14 · Configuration format',
		question: 'YAML is the approved native format.',
		discussion: 'Other configuration details remain open.',
		conclusion: '',
		alternatives: [],
	};
	item.alternativeLabels = [];
	let saved: Record<string, unknown> | null = null;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({ json: { permissions: { review: true, maintain: true }, counts: { total: 1, pending: 1 }, items: [item] } });
		}
		if (url.pathname.endsWith('/synthetic-d14') && route.request().method() === 'PUT') {
			saved = route.request().postDataJSON() as Record<string, unknown>;
			return route.fulfill({ json: { saved: true } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});
	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await page.locator('.editorial-review-row-content').click();
	await page.getByRole('button', { name: 'Save proposal' }).click();
	await expect(page.locator('#editorial-review-status')).toContainText('Proposal saved');
	expect(saved).not.toBeNull();
	expect((saved?.proposal as any).discordCopy.alternatives).toEqual([]);
});

test('question publication-copy editor preserves intentional omissions of source alternatives', async ({ page }) => {
	const id = 'synthetic-d14-omissions';
	let saved: Record<string, any> | null = null;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/questions') {
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					questions: [
						{
							id,
							canonicalId: 'D14',
							title: 'Configuration format',
							description: 'The approved native format is YAML.',
							state: 'open',
							revision: 4,
							conclusion: '',
							discordTopicUrl: null,
							components: [],
							tasks: [],
							contracts: [],
							blockingTasks: [],
							translations: {},
						},
					],
				},
			});
		}
		if (url.pathname === `/api/architecture/publication-copies/${id}` && route.request().method() === 'GET') {
			return route.fulfill({
				json: {
					source: {
						revision: 4,
						alternatives: [
							{ id: 'yaml', title: 'YAML' },
							{ id: 'other', title: 'Other formats' },
						],
					},
					copy: {
						title: 'D14 · Configuration format',
						question: 'YAML is approved as the native format.',
						discussion: 'Parser and composition details remain separate.',
						conclusion: '',
						alternatives: [{ id: 'yaml', title: 'YAML is the native configuration format.' }],
					},
					review: null,
					reviewHistory: [],
				},
			});
		}
		if (url.pathname === `/api/architecture/publication-copies/${id}` && route.request().method() === 'PUT') {
			saved = route.request().postDataJSON() as Record<string, any>;
			return route.fulfill({ json: { saved: true, resumedEvents: 0 } });
		}
		return route.fulfill({ json: {} });
	});

	await page.goto(`/architecture.html?view=decisions#question=${id}`);
	const editor = page.locator('.question-editorial');
	await editor.locator('summary').click();
	await expect(editor.locator('form')).toBeVisible();
	const alternativeInputs = editor.locator('form label').filter({ hasText: /^English alternative/ }).locator('input');
	await expect(alternativeInputs).toHaveCount(2);
	await expect(alternativeInputs.nth(0)).toHaveValue('YAML is the native configuration format.');
	await expect(alternativeInputs.nth(1)).toHaveValue('');
	const saveResponse = page.waitForResponse(
		(response) => response.url().endsWith(`/api/architecture/publication-copies/${id}`) && response.request().method() === 'PUT',
	);
	await editor.getByRole('button', { name: /Save/ }).click();
	expect((await saveResponse).ok()).toBeTruthy();
	expect(saved?.copy.alternatives).toEqual([{ id: 'yaml', title: 'YAML is the native configuration format.' }]);
});

test('empty editorial queue can import the prepared package without proposal-selection checkboxes', async ({ page }) => {
	let importRequest: Record<string, unknown> | null = null;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({ json: { permissions: { maintain: true, review: true }, counts: { total: 0 }, items: [] } });
		}
		if (url.pathname === '/api/architecture/editorial-review/import' && route.request().method() === 'POST') {
			importRequest = route.request().postDataJSON() as Record<string, unknown>;
			return route.fulfill({ json: { importedCount: 53 } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await page.getByRole('button', { name: 'Import prepared public package' }).click();
	const dialog = page.locator('#editorial-review-dialog');
	await expect(dialog.locator('#editorial-review-confirm-content input')).toHaveCount(0);
	await dialog.locator('#editorial-review-confirm-auth').fill('authorized package import fixture');
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.locator('#editorial-review-status')).toContainText('Public proposal package imported');
	expect(importRequest).toMatchObject({ packageId: 'architecture-question-semantic-review-2026-12-20' });
});

test('partial package import remains available so a maintainer can resume missing proposals', async ({ page }) => {
	let importRequest: Record<string, unknown> | null = null;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: { total: 1 },
					items: [proposal('D49', 'Configuration file organization')],
				},
			});
		}
		if (url.pathname === '/api/architecture/editorial-review/import' && route.request().method() === 'POST') {
			importRequest = route.request().postDataJSON() as Record<string, unknown>;
			return route.fulfill({ status: 207, json: { importedCount: 52, conflictCount: 1 } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(page.getByRole('button', { name: 'Import prepared public package' })).toBeVisible();
	await page.getByRole('button', { name: 'Import prepared public package' }).click();
	const dialog = page.locator('#editorial-review-dialog');
	await dialog.locator('#editorial-review-confirm-auth').fill('resume partial package import fixture');
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.locator('#editorial-review-status')).toHaveText('The package import was incomplete: 52/53 proposals imported.');
	expect(importRequest).toMatchObject({ packageId: 'architecture-question-semantic-review-2026-12-20' });
});

test('a 403 clears protected review data and hides the launcher after access expires', async ({ page }) => {
	let denied = false;
	const item = proposal('D49', 'Configuration file organization');
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review' && route.request().method() === 'GET') {
			if (denied) return route.fulfill({ status: 403, json: { error: 'Forbidden' } });
			return route.fulfill({ json: { permissions: { maintain: true, review: true }, counts: { total: 1 }, items: [item] } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	await expect(page.getByText('Configuration file organization', { exact: true })).toBeVisible();
	denied = true;
	await page.evaluate(() => window.dispatchEvent(new CustomEvent('rustkore:accountcontextchange')));
	await expect(page.getByRole('button', { name: 'Open editorial review' })).toBeHidden();
	await expect(page.locator('.editorial-review-row')).toHaveCount(0);
});

test('changing language preserves publication outcome counts from the server', async ({ page }) => {
	const item = proposal('D50', 'Configuration validation');
	item.reviewState = 'applied';
	item.latestOutboxState = 'failed';
	item.appliedAt = 1;
	await page.route('**/api/**', async (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/api/architecture/editorial-review') {
			return route.fulfill({
				json: {
					permissions: { maintain: true, review: true },
					counts: {
						total: 1,
						pending: 0,
						approved: 0,
						rejected: 0,
						stale: 0,
						applied: 1,
						published: 0,
						publicationPending: 0,
						publicationFailed: 1,
					},
					items: [item],
				},
			});
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.goto('/architecture.html?view=decisions');
	await page.getByRole('button', { name: 'Open editorial review' }).click();
	const counts = page.locator('#editorial-review-counts');
	await expect(counts.locator('.editorial-review-count').nth(5)).toHaveText('1Applied');
	await expect(counts.locator('.editorial-review-count').nth(8)).toHaveText('1Publication failed');
	const before = await counts.innerText();
	await page.evaluate(() => window.dispatchEvent(new CustomEvent('rustkore:languagechange')));
	await expect(counts.locator('.editorial-review-count').nth(5)).toHaveText('1Applied');
	await expect(counts.locator('.editorial-review-count').nth(8)).toHaveText('1Publication failed');
	expect(await counts.innerText()).toBe(before);
});

test('editorial review loading and failure keep page layout stable across locales and narrow viewports', async ({ browser }) => {
	test.setTimeout(90_000);
	const populated = proposal('D49', 'Canonical files and responsibility boundaries');
	populated.officialRecordProposed.en.problem = `${populated.officialRecordProposed.en.problem} Review source ownership, generated files, references, and migration compatibility without changing the approved boundary.`;
	populated.discordCopyProposed.discussion = `**Context**\n${'Source ownership and compatibility matter for maintainability. '.repeat(8)}\n\n**Discussion**\nWhich boundaries are supported by the linked sources?`;
	populated.rationale = 'Render the full current and proposed values without clipping or Markdown leakage.';
	for (const width of [320, 390, 768, 1280, 1470]) {
		for (const locale of ['en', 'pt-BR']) {
			for (const mode of ['delayed-empty', 'failed', 'populated']) {
				const context = await browser.newContext({ viewport: { width, height: 900 } });
				await context.addInitScript((localeValue) => {
					localStorage.setItem('rustkore.locale', localeValue);
					window.__editorialShifts = [];
					window.__editorialLayoutPhases = [];
					new PerformanceObserver((list) => {
						for (const entry of list.getEntries())
							if (entry.entryType === 'layout-shift' && !entry.hadRecentInput)
								window.__editorialShifts.push({
									value: entry.value,
									time: entry.startTime,
									sources: (entry.sources ?? []).map((source) => ({
										id: source.node?.id,
										className: typeof source.node?.className === 'string' ? source.node.className : source.node?.tagName,
										text: source.node?.textContent?.trim().slice(0, 100),
										previous: source.previousRect,
										current: source.currentRect,
									})),
								});
					}).observe({ type: 'layout-shift', buffered: true });
				}, locale);
				await context.route('**/api/**', async (route) => {
					const url = new URL(route.request().url());
					if (url.pathname === '/api/architecture/editorial-review') {
						if (mode === 'failed') return route.fulfill({ status: 503, json: { error: 'fixture failure' } });
						if (mode === 'delayed-empty') await new Promise((resolve) => setTimeout(resolve, 180));
						const responseItems = mode === 'populated' ? [populated] : [];
						return route.fulfill({
							json: {
								permissions: { review: true, maintain: true },
								counts: { total: responseItems.length, pending: responseItems.length },
								items: responseItems,
							},
						});
					}
					if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
					return route.fulfill({ json: {} });
				});
				const page = await context.newPage();
				await page.goto('/architecture.html?view=decisions', { waitUntil: 'domcontentloaded' });
				const captureLayout = (name: string) =>
					page.evaluate((phase) => {
						const rect = (selector: string) => {
							const node = document.querySelector<HTMLElement>(selector);
							if (!node) return null;
							const box = node.getBoundingClientRect();
							return { top: box.top, height: box.height, display: getComputedStyle(node).display };
						};
						(window as any).__editorialLayoutPhases.push({
							name: phase,
							time: performance.now(),
							scrollY: window.scrollY,
							fontStatus: document.fonts.status,
							intro: rect('.architecture-heading'),
							introCopy: rect('.architecture-heading > div:first-child'),
							introActions: rect('.architecture-heading-actions'),
							tabs: rect('.architecture-view-tabs'),
							accessNote: rect('#decisions-access-note'),
							questions: rect('.architecture-questions'),
							workspace: rect('#question-workspace'),
							reviewButton: rect('#editorial-review-open'),
						});
					}, name);
				await captureLayout('domcontentloaded');
				await page.waitForTimeout(450);
				await expect(page.locator('#editorial-review-open')).toBeVisible();
				await captureLayout('settled');
				const layout = await page.evaluate(() => ({
					width: document.documentElement.clientWidth,
					scrollWidth: document.documentElement.scrollWidth,
					cls: (window.__editorialShifts as { value: number }[]).reduce((sum, entry) => sum + entry.value, 0),
					shifts: window.__editorialShifts,
					phases: (window as any).__editorialLayoutPhases,
				}));
				if (mode === 'delayed-empty' && locale === 'pt-BR' && width === 320)
					console.log(
						'editorial 320px pt-BR delayed layout diagnostic',
						JSON.stringify({
							cls: layout.cls,
							shifts: layout.shifts,
							phases: layout.phases.map((phase: any) => ({
								name: phase.name,
								intro: phase.intro,
								introCopy: phase.introCopy,
								introActions: phase.introActions,
								accessNote: phase.accessNote,
								questions: phase.questions,
							})),
						}),
					);
				expect(layout.scrollWidth, `${mode}, ${locale}, ${width}px overflow: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(layout.width);
				expect(layout.cls, `${mode}, ${locale}, ${width}px CLS: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(0.02);
				if (width === 320) {
					for (const phase of layout.phases as any[]) {
						expect(
							phase.introActions.top,
							`${mode}, ${locale}, ${width}px help links overlap translated intro: ${JSON.stringify(phase)}`,
						).toBeGreaterThanOrEqual(phase.introCopy.top + phase.introCopy.height);
					}
				}
				await page.locator('#editorial-review-open').click();
				await expect(page.locator('#editorial-review-window')).toBeVisible();
				if (mode === 'populated') {
					await page.evaluate(() => document.querySelector<HTMLElement>('.editorial-review-row-content')?.click());
					await expect(page.locator('.editorial-review-detail-heading')).toContainText('D49');
					await expect(page.locator('.editorial-review-comparison').first()).toBeVisible();
					await page.waitForTimeout(100);
				}
				const reviewLayout = await page.evaluate(() => ({
					width: document.documentElement.clientWidth,
					scrollWidth: document.documentElement.scrollWidth,
					cls: (window.__editorialShifts as { value: number }[]).reduce((sum, entry) => sum + entry.value, 0),
					shifts: window.__editorialShifts,
				}));
				expect(
					reviewLayout.scrollWidth,
					`${mode}, ${locale}, ${width}px review overflow: ${JSON.stringify(reviewLayout)}`,
				).toBeLessThanOrEqual(reviewLayout.width);
				expect(reviewLayout.cls, `${mode}, ${locale}, ${width}px review CLS: ${JSON.stringify(reviewLayout)}`).toBeLessThanOrEqual(0.02);
				await context.close();
			}
		}
	}
});
