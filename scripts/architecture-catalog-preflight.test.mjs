import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectPublicQuestionCatalog } from './architecture-catalog-preflight.mjs';

const question = (overrides = {}) => ({
  id: 'question-001',
  canonicalId: 'D01',
  state: 'open',
  conclusion: null,
  discordTopicUrl: 'https://discord.com/channels/1578496950393639105/1581095416357855264',
  contracts: [{ version: 'RK-MVP-2026-12-15-r1.2' }],
  ...overrides,
});

test('catalog preflight accepts a public record with one canonical ID and direct topic', () => {
  const report = inspectPublicQuestionCatalog({ questions: [question()] }, { clientSource: 'D01 scope' });
  assert.equal(report.ok, true);
  assert.deepEqual(report.summary, {
    publicQuestions: 1,
    open: 1,
    closed: 0,
    uniqueCanonicalIds: 1,
    uniqueDiscordTopics: 1,
    contractVersions: ['RK-MVP-2026-12-15-r1.2'],
    publicIdsNotReferencedByClient: 0,
    clientReferencesNotInPublicIndex: 0,
  });
});

test('catalog preflight rejects duplicate public IDs, duplicate topics, and outside-guild URLs', () => {
  const second = question({ id: 'question-002', canonicalId: 'D02', discordTopicUrl: 'https://discord.com/channels/9999999999999999999/1581095416357855264' });
  const report = inspectPublicQuestionCatalog({ questions: [question(), second] });
  assert.equal(report.ok, false);
  assert.match(report.errors.join(' '), /outside the configured Discord guild/);
  assert.match(report.errors.join(' '), /linked to multiple public questions/);
  assert.equal(report.summary.uniqueDiscordTopics, 1);
});

test('catalog preflight requires a direct topic and conclusion for closed questions', () => {
  const report = inspectPublicQuestionCatalog({ questions: [question({ state: 'closed', conclusion: '', discordTopicUrl: 'https://discord.com/channels/1578496950393639105' })] });
  assert.equal(report.ok, false);
  assert.match(report.errors.join(' '), /no valid direct Discord topic URL/);
  assert.match(report.errors.join(' '), /closed question.*no official conclusion/);
});

test('catalog preflight reports unmapped client references without exposing their IDs', () => {
  const report = inspectPublicQuestionCatalog({ questions: [question()] }, { clientSource: 'D01 and D57 and D59' });
  assert.equal(report.summary.clientReferencesNotInPublicIndex, 2);
  assert.equal(JSON.stringify(report).includes('D57'), false);
  assert.equal(JSON.stringify(report).includes('D59'), false);
});
