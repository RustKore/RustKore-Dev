import { expect, test, type Page } from '@playwright/test';

// UI-only fixtures avoid consuming the shared Worker admission quota.
async function mockTask(page: Page, state: string, maintain: boolean) {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/me') return route.fulfill({ json: {
      authenticated: true, githubLogin: 'fixture', csrfToken: 'fixture',
      capabilities: maintain ? ['maintain'] : ['collaborate'], teams: []
    } });
    if (path === '/api/tasks/fixture-task') return route.fulfill({ json: {
      id: 'fixture-task', title: 'Synthetic task', state, priority: 1,
      releaseReasons: [{ type: 'operational', severity: 'hard', title: 'Synthetic hold', action: 'Verify fixture' }]
    } });
    if (path.endsWith('/release-requirements')) return route.fulfill({ json: {
      requirements: [], holds: [{ id: 'synthetic-hold', title: 'Synthetic hold', kind: 'operational',
        severity: 'hard', state: 'active', revision: 1, actionToResolve: 'Verify fixture' }]
    } });
    return route.fulfill({ json: { tokens: [], submissions: [], collaborators: [], reservations: [],
      requirements: [], holds: [], items: [], tasks: [], summary: {}, content: '' } });
  });
}

for (const state of ['reserved', 'in_review', 'approved', 'integrated'] as const) {
  test('release controls and active hold for ' + state, async ({ page }) => {
    await mockTask(page, state, true);
    await page.goto('/#task/fixture-task');
    await expect(page.locator('#account')).toHaveAttribute('data-guidance-context-status', 'ready');
    const dialog = page.locator('#task-dialog');
    await expect(dialog.getByText('Active release blocker')).toBeVisible();
    await expect(dialog.getByText('Edit task registry')).toHaveCount(0);
    if (state === 'integrated') {
      await expect(dialog.getByRole('heading', { name: 'Manage release requirements' })).toHaveCount(0);
    } else {
      await expect(dialog.getByRole('button', { name: 'Create hold' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Resolve hold' })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Link contract requirement' })).toHaveCount(0);
    }
  });
}

test('collaborators see the blocker without maintainer controls', async ({ page }) => {
  await mockTask(page, 'reserved', false);
  await page.goto('/#task/fixture-task');
  const dialog = page.locator('#task-dialog');
  await expect(dialog.getByText('Active release blocker')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Manage release requirements' })).toHaveCount(0);
});
