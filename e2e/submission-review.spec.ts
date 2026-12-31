import { expect, test, type Page, type Route } from '@playwright/test';

// UI-only fixtures: the review rules are enforced by the Worker and covered by test/index.spec.ts.
const sha = 'a'.repeat(40);
const prUrl = 'https://github.com/RustKore/RustKore/pull/1';
type Viewer = 'reviewer' | 'contributor' | 'outsider' | 'signed-out';
type Options = { delayMs?: number; failLoad?: boolean; headDelayMs?: number; failHead?: boolean; rewritten?: boolean };
type Decision = { decision: string; comment: string };

async function mockReviews(page: Page, viewer: Viewer, posted: Decision[], options: Options = {}) {
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    // A contributor who also holds review rights through a GitHub team must still be unable to review their own submission.
    // Matrix runs use review without maintain so the maintainer editors (loaded separately) do not add unrelated shifts to the measurement.
    const capabilities = viewer === 'reviewer' ? ['collaborate', 'review'] : viewer === 'contributor' ? ['collaborate', 'review', 'maintain'] : ['collaborate'];
    if (path === '/api/me') {
      if (viewer === 'signed-out') return route.fulfill({ json: { authenticated: false } });
      return route.fulfill({ json: {
        authenticated: true, githubLogin: viewer === 'contributor' ? 'synthetic-contributor' : 'synthetic-viewer',
        csrfToken: 'fixture', capabilities, teams: [], reviewerEnabled: capabilities.includes('review'),
      } });
    }
    const decided = posted.length ? posted[posted.length - 1] : null;
    if (path === '/api/tasks/fixture-task') return route.fulfill({ json: {
      id: 'fixture-task', title: 'Synthetic review task', state: decided ? (decided.decision === 'accepted' ? 'integrated' : 'open') : 'in_review',
      priority: 1, module: 'Fixture', description: 'Synthetic description', acceptanceCriteria: 'Synthetic criteria', releaseReasons: [],
      dependencies: [], dependents: [], activity: [],
      submissions: [{ id: 'sub-1', commitSha: sha, pullRequestUrl: prUrl, summary: 'Synthetic implementation', createdAt: 1767000000, status: decided ? decided.decision : 'pending' }],
    } });
    if (path === '/api/reviews/tasks/fixture-task') {
      if (!capabilities.includes('review')) return route.fulfill({ status: 403, json: { error: 'Forbidden: this operation is not allowed for the current GitHub team and credential scope' } });
      if (options.failLoad) return route.fulfill({ status: 500, json: { error: 'Synthetic review load failure' } });
      if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
      const reviews = [{ id: 'r0', decision: 'rejected', comment: 'Earlier synthetic feedback', reviewer: 'synthetic-other', createdAt: 1766900000 }];
      if (decided) reviews.push({ id: 'r1', decision: decided.decision, comment: decided.comment, reviewer: 'synthetic-viewer', createdAt: 1767000100 });
      return route.fulfill({ json: { task: { id: 'fixture-task', status: decided ? 'open' : 'submitted' }, submissions: [{
        id: 'sub-1', commitSha: sha, pullRequestUrl: prUrl, summary: 'Synthetic implementation',
        status: decided ? decided.decision : 'pending', createdAt: 1767000000, contributor: 'synthetic-contributor', agentName: 'synthetic-agent',
        mergeCommitSha: null, integratedAt: null, reviews,
      }] } });
    }
    if (path === '/api/reviews/submissions/sub-1/head') {
      if (options.headDelayMs) await new Promise(resolve => setTimeout(resolve, options.headDelayMs));
      if (options.failHead) return route.fulfill({ status: 502, json: { error: 'GitHub verification unavailable' } });
      return route.fulfill({ json: { headSha: sha, related: !options.rewritten, approvedCommitSha: decided?.decision === 'accepted' ? sha : null } });
    }
    if (path === '/api/reviews/submissions/sub-1' && request.method() === 'POST') {
      const body = JSON.parse(request.postData() || '{}') as Decision;
      posted.push(body);
      return route.fulfill({ json: { reviewId: 'new', decision: body.decision } });
    }
    return route.fulfill({ json: { tokens: [], submissions: [], collaborators: [], reservations: [], requirements: [], holds: [], items: [], tasks: [], summary: {}, content: '' } });
  });
}

const section = (page: Page) => page.locator('#task-dialog section', { has: page.getByRole('heading', { name: 'Contributions and reviews' }) });

test('authorized reviewer sees the decision form, requires a justification, and sends the reviewed SHA', async ({ page }) => {
  const posted: Decision[] = [];
  await mockReviews(page, 'reviewer', posted);
  await page.goto('/#task/fixture-task');
  const dialog = page.locator('#task-dialog');
  await expect(section(page).getByRole('heading', { name: 'Review submissions' })).toBeVisible();
  await expect(section(page).getByText('Earlier synthetic feedback')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toBeVisible();
  await section(page).getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Write a justification before deciding.')).toBeVisible();
  expect(posted).toHaveLength(0);
  await section(page).getByLabel('Justification (required)').fill('Acceptance criteria covered by the synthetic PR');
  await section(page).getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('dialog', { name: 'Accept this submission?' }).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toEqual({ decision: 'accepted', comment: 'Acceptance criteria covered by the synthetic PR', expectedCommitSha: sha, reviewedCommitSha: sha, regularizeHistory: false });
  // The decision stays visible in history after the task is refreshed and the submission is no longer pending.
  await expect(section(page).getByText('Acceptance criteria covered by the synthetic PR')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test('reviewer can request changes with a justification', async ({ page }) => {
  const posted: Decision[] = [];
  await mockReviews(page, 'reviewer', posted);
  await page.goto('/#task/fixture-task');
  await section(page).getByLabel('Justification (required)').fill('Missing tests for the error path');
  await section(page).getByRole('button', { name: 'Request changes' }).click();
  await page.getByRole('dialog', { name: 'Request changes and reopen the task?' }).getByRole('button', { name: 'Request changes' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ decision: 'rejected', comment: 'Missing tests for the error path' });
});

test('contributor sees no decision form for their own submission', async ({ page }) => {
  await mockReviews(page, 'contributor', []);
  await page.goto('/#task/fixture-task');
  await expect(section(page).getByText('You cannot review your own submission.')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('signed-in account without review permission gets a clear restriction, not controls', async ({ page }) => {
  await mockReviews(page, 'outsider', []);
  await page.goto('/#task/fixture-task');
  await expect(section(page).getByText('does not have review permission')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('signed-out visitors are asked to sign in to review', async ({ page }) => {
  await mockReviews(page, 'signed-out', []);
  await page.goto('/#task/fixture-task');
  await expect(section(page).getByText('Sign in with an authorized GitHub account')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('reviewer can request changes when PR verification fails', async ({ page }) => {
  const posted: Decision[] = [];
  await mockReviews(page, 'reviewer', posted, { failHead: true });
  await page.goto('/#task/fixture-task');
  await expect(section(page).getByRole('button', { name: 'Retry loading PR commit' })).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Accept' })).toBeDisabled();
  await section(page).getByLabel('Justification (required)').fill('The pull request was closed.');
  await section(page).getByRole('button', { name: 'Request changes' }).click();
  await page.getByRole('dialog', { name: 'Request changes and reopen the task?' }).getByRole('button', { name: 'Request changes' }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ decision: 'rejected', comment: 'The pull request was closed.' });
});

// AGENTS.md: loading or page-geometry changes need CLS <= 0.02 and no horizontal overflow across these viewports and languages.
const matrix = [
  { lang: 'en', label: 'Contributions and reviews', loading: 'Loading submissions for review' },
  { lang: 'pt-BR', label: 'Contribuições e revisões', loading: 'Carregando envios para revisão' },
] as const;
for (const { lang, label } of matrix) for (const width of [320, 390, 768, 1280, 1470]) for (const state of ['ok', 'delayed', 'failed', 'head-delayed', 'head-failed', 'head-rewritten'] as const) {
  test(`review panel is stable at ${width}px in ${lang} when ${state}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((locale) => {
      try { localStorage.setItem('rustkore.locale', locale); } catch { /* Storage can be disabled. */ }
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver(list => { for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) w.__cls += entry.value; })
        .observe({ type: 'layout-shift', buffered: true });
    }, lang);
    await mockReviews(page, 'reviewer', [], { delayMs: state === 'delayed' ? 800 : 0, failLoad: state === 'failed', headDelayMs: state.startsWith('head-') ? 800 : 0, failHead: state === 'head-failed', rewritten: state === 'head-rewritten' });
    await page.goto('/#task/fixture-task');
    const panel = page.locator('#task-dialog section', { has: page.getByRole('heading', { name: label }) });
    await expect(panel).toBeVisible();
    if (state === 'failed') await expect(panel.locator('p.field-help').first()).toBeVisible();
    else {
      await expect(panel.getByText('Earlier synthetic feedback')).toBeVisible();
      await expect(panel.locator('.review-head')).not.toHaveAttribute('aria-busy', 'true');
      if (state === 'head-failed') await expect(panel.getByRole('button', { name: lang === 'en' ? 'Accept' : 'Aceitar' })).toBeDisabled();
      else await expect(panel.locator('.review-head-link')).toBeVisible();
    }
    await page.waitForTimeout(300);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(cls, 'controlled layout shift').toBeLessThanOrEqual(0.02);
    expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(0);
  });
}
