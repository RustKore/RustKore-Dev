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
					counts: { total: 2, pending: 2, approved: 0, rejected: 0, stale: 0, applied: 0, publicationPending: 0, publicationFailed: 0, published: 0 },
					items,
				},
			});
		}
		if (url.pathname === '/api/architecture/editorial-review/approve' && route.request().method() === 'POST') {
			reviewRequest = route.request().postDataJSON() as Record<string, unknown>;
			return route.fulfill({ json: { results: [{ decisionId: 'synthetic-d49', result: 'approved' }] } });
		}
		if (url.pathname === '/api/architecture/questions') return route.fulfill({ json: { questions: [], permissions: {} } });
		return route.fulfill({ json: {} });
	});

	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/architecture.html?view=decisions');
	const panel = page.locator('#editorial-review-panel');
	await expect(panel).toBeVisible();
	await expect(page.locator('.editorial-review-count')).toHaveCount(9);
	await expect(page.getByText('Prepared as: Codex (automated editorial preparation; human review pending)')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Open existing Discord topic' })).toHaveAttribute('href', /1581095428458283019/);
	await expect(page.locator('.editorial-review-diff-side')).toHaveCount(12);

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
	const geometry = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
	expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
});
