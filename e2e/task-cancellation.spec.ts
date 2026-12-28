import { expect, test, type Page, type Route } from '@playwright/test';

// UI-only fixtures: cancellation rules are enforced by the Worker and covered by test/index.spec.ts.
async function mockTask(page: Page, capabilities: string[], posted: unknown[]) {
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/me') return route.fulfill({ json: { authenticated: true, githubLogin: 'synthetic-admin', csrfToken: 'fixture', capabilities, teams: [], reviewerEnabled: capabilities.includes('review') } });
    if (path === '/api/tasks/fixture-task') return route.fulfill({ json: { id: 'fixture-task', title: 'Synthetic queued task', state: 'available', priority: 1, module: 'Fixture', description: 'Synthetic description', acceptanceCriteria: 'Synthetic criteria', releaseReasons: [], dependencies: [], dependents: [], activity: [], submissions: [] } });
    if (path === '/api/admin/tasks/fixture-task/cancel' && request.method() === 'POST') {
      posted.push(JSON.parse(request.postData() || '{}'));
      return route.fulfill({ json: { taskId: 'fixture-task', status: 'cancelled', cancelledAt: 1767000000 } });
    }
    return route.fulfill({ json: { tokens: [], submissions: [], collaborators: [], reservations: [], requirements: [], holds: [], items: [], tasks: [], summary: {}, content: '' } });
  });
}

test('administrator cancels an open task with a required justification', async ({ page }) => {
  const posted: unknown[] = [];
  await mockTask(page, ['collaborate', 'review', 'maintain', 'admin'], posted);
  await page.goto('/#task/fixture-task');
  const dialog = page.locator('#task-dialog');
  await dialog.getByRole('button', { name: 'Cancel task' }).click();
  await page.getByRole('dialog', { name: 'Cancel this task?' }).getByRole('button', { name: 'Cancel task' }).click();
  await expect(page.getByText('Write a justification')).toHaveCount(0);
  expect(posted).toHaveLength(0);
  await page.getByRole('dialog', { name: 'Cancel this task?' }).getByLabel('Justification (required)').fill('Created by mistake');
  await page.getByRole('dialog', { name: 'Cancel this task?' }).getByRole('button', { name: 'Cancel task' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toEqual({ reason: 'Created by mistake' });
});

test('maintainers without administration do not see the cancel action', async ({ page }) => {
  await mockTask(page, ['collaborate', 'review', 'maintain'], []);
  await page.goto('/#task/fixture-task');
  await expect(page.locator('#task-dialog').getByRole('heading', { name: 'Administrative cancellation' })).toHaveCount(0);
  await expect(page.locator('#task-dialog').getByRole('button', { name: 'Cancel task' })).toHaveCount(0);
});
