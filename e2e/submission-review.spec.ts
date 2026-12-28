import { expect, test, type Page, type Route } from '@playwright/test';

// UI-only fixtures: the review rules are enforced by the Worker and covered by test/index.spec.ts.
const sha = 'a'.repeat(40);
type Viewer = 'reviewer' | 'contributor' | 'outsider' | 'signed-out';

function submission(status: string, reviews: unknown[] = []) {
  return {
    id: 'sub-1', commitSha: sha, pullRequestUrl: 'https://github.com/RustKore/RustKore/pull/1',
    summary: 'Synthetic implementation', createdAt: 1767000000, status, reviewDecision: null, reviewer: null,
    mergeCommitSha: null, integratedAt: null,
  };
}

async function mockReviews(page: Page, viewer: Viewer, record: unknown[]) {
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    // A contributor who also holds review rights through a GitHub team must still be unable to review their own submission.
    const capabilities = viewer === 'reviewer' || viewer === 'contributor' ? ['collaborate', 'review', 'maintain'] : ['collaborate'];
    if (path === '/api/me') {
      if (viewer === 'signed-out') return route.fulfill({ json: { authenticated: false } });
      return route.fulfill({ json: {
        authenticated: true, githubLogin: viewer === 'contributor' ? 'synthetic-contributor' : 'synthetic-viewer',
        csrfToken: 'fixture', capabilities, teams: [], reviewerEnabled: capabilities.includes('review'),
      } });
    }
    if (path === '/api/tasks/fixture-task') return route.fulfill({ json: {
      id: 'fixture-task', title: 'Synthetic review task', state: 'in_review', priority: 1, module: 'Fixture',
      description: 'Synthetic description', acceptanceCriteria: 'Synthetic criteria', releaseReasons: [],
      dependencies: [], dependents: [], activity: [], submissions: [submission('pending')],
    } });
    if (path === '/api/reviews/tasks/fixture-task') {
      if (!capabilities.includes('review')) return route.fulfill({ status: 403, json: { error: 'Forbidden: this operation is not allowed for the current GitHub team and credential scope' } });
      return route.fulfill({ json: { task: { id: 'fixture-task', status: 'submitted' }, submissions: [{
        id: 'sub-1', commitSha: sha, pullRequestUrl: 'https://github.com/RustKore/RustKore/pull/1', summary: 'Synthetic implementation',
        status: 'pending', createdAt: 1767000000, contributor: 'synthetic-contributor', agentName: 'synthetic-agent',
        mergeCommitSha: null, integratedAt: null,
        reviews: [{ id: 'r0', decision: 'rejected', comment: 'Earlier synthetic feedback', reviewer: 'synthetic-other', createdAt: 1766900000 }],
      }] } });
    }
    if (path === '/api/reviews/submissions/sub-1' && request.method() === 'POST') {
      record.push(JSON.parse(request.postData() || '{}'));
      return route.fulfill({ json: { reviewId: 'new', decision: JSON.parse(request.postData() || '{}').decision } });
    }
    return route.fulfill({ json: { tokens: [], submissions: [], collaborators: [], reservations: [], requirements: [], holds: [], items: [], tasks: [], summary: {}, content: '' } });
  });
}

test('authorized reviewer sees the decision form, requires a justification, and sends the reviewed SHA', async ({ page }) => {
  const posted: unknown[] = [];
  await mockReviews(page, 'reviewer', posted);
  await page.goto('/#task/fixture-task');
  const dialog = page.locator('#task-dialog');
  const section = dialog.locator('section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });
  await expect(section.getByRole('heading', { name: 'Review submissions' })).toBeVisible();
  await expect(section.getByText('Earlier synthetic feedback')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Accept' })).toBeVisible();
  await section.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Write a justification before deciding.')).toBeVisible();
  expect(posted).toHaveLength(0);
  await section.getByLabel('Justification (required)').fill('Acceptance criteria covered by the synthetic PR');
  await section.getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('dialog', { name: 'Accept this submission?' }).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toEqual({ decision: 'accepted', comment: 'Acceptance criteria covered by the synthetic PR', expectedCommitSha: sha });
});

test('reviewer can request changes with a justification', async ({ page }) => {
  const posted: unknown[] = [];
  await mockReviews(page, 'reviewer', posted);
  await page.goto('/#task/fixture-task');
  const section = page.locator('#task-dialog section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });
  await section.getByLabel('Justification (required)').fill('Missing tests for the error path');
  await section.getByRole('button', { name: 'Request changes' }).click();
  await page.getByRole('dialog', { name: 'Request changes and reopen the task?' }).getByRole('button', { name: 'Request changes' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ decision: 'rejected', comment: 'Missing tests for the error path' });
});

test('contributor sees no decision form for their own submission', async ({ page }) => {
  await mockReviews(page, 'contributor', []);
  await page.goto('/#task/fixture-task');
  const section = page.locator('#task-dialog section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });
  await expect(section.getByText('You cannot review your own submission.')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('signed-in account without review permission gets a clear restriction, not controls', async ({ page }) => {
  await mockReviews(page, 'outsider', []);
  await page.goto('/#task/fixture-task');
  const section = page.locator('#task-dialog section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });
  await expect(section.getByText('does not have review permission')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('signed-out visitors are asked to sign in to review', async ({ page }) => {
  await mockReviews(page, 'signed-out', []);
  await page.goto('/#task/fixture-task');
  const section = page.locator('#task-dialog section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });
  await expect(section.getByText('Sign in with an authorized GitHub account')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Accept' })).toHaveCount(0);
});
