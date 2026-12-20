import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_GUILD_ID = '1578496950393639105';
const topicPattern = /^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})$/;
const canonicalPattern = /^D\d{2}$/;

export function inspectPublicQuestionCatalog(payload, { guildId = DEFAULT_GUILD_ID, clientSource = '' } = {}) {
  const questions = Array.isArray(payload?.questions) ? payload.questions : [];
  const errors = [];
  const canonicalIds = new Set();
  const topicIds = new Set();
  const questionIds = new Set();
  const contractVersions = new Set();
  const clientRefs = new Set(clientSource.match(/\bD\d{2}\b/g) ?? []);
  let open = 0;
  let closed = 0;
  let missingCanonicalId = 0;
  let missingTopic = 0;
  let duplicateCanonicalId = 0;
  let duplicateQuestionId = 0;
  let duplicateTopicId = 0;
  let wrongGuild = 0;
  let closedWithoutConclusion = 0;

  if (!Array.isArray(payload?.questions)) errors.push('Public question API did not return a questions array.');
  for (const question of questions) {
    if (!question || typeof question !== 'object') {
      errors.push('Public question API returned a malformed record.');
      continue;
    }
    if (typeof question.id !== 'string' || !question.id) errors.push('A public question is missing its stable record ID.');
    else if (questionIds.has(question.id)) duplicateQuestionId += 1;
    else questionIds.add(question.id);

    if (!canonicalPattern.test(question.canonicalId ?? '')) missingCanonicalId += 1;
    else if (canonicalIds.has(question.canonicalId)) duplicateCanonicalId += 1;
    else canonicalIds.add(question.canonicalId);

    if (question.state === 'open') open += 1;
    else if (question.state === 'closed') {
      closed += 1;
      if (typeof question.conclusion !== 'string' || !question.conclusion.trim()) closedWithoutConclusion += 1;
    } else errors.push('A public question has an unsupported question state.');

    const match = topicPattern.exec(question.discordTopicUrl ?? '');
    if (!match) missingTopic += 1;
    else {
      if (match[1] !== guildId) wrongGuild += 1;
      if (topicIds.has(match[2])) duplicateTopicId += 1;
      else topicIds.add(match[2]);
    }
    for (const contract of question.contracts ?? []) {
      if (typeof contract?.version === 'string' && contract.version) contractVersions.add(contract.version);
    }
  }

  if (questions.length === 0) errors.push('The public question catalogue is empty.');
  if (missingCanonicalId) errors.push(`${missingCanonicalId} public question(s) have no canonical D-ID.`);
  if (duplicateCanonicalId) errors.push(`${duplicateCanonicalId} duplicate canonical D-ID(s) were found.`);
  if (duplicateQuestionId) errors.push(`${duplicateQuestionId} duplicate stable question ID(s) were found.`);
  if (missingTopic) errors.push(`${missingTopic} public question(s) have no valid direct Discord topic URL.`);
  if (wrongGuild) errors.push(`${wrongGuild} question(s) link outside the configured Discord guild.`);
  if (duplicateTopicId) errors.push(`${duplicateTopicId} Discord topic(s) are linked to multiple public questions.`);
  if (closedWithoutConclusion) errors.push(`${closedWithoutConclusion} closed question(s) have no official conclusion.`);

  const unreferencedPublicIds = [...canonicalIds].filter((id) => !clientRefs.has(id)).length;
  const unresolvedClientReferences = [...clientRefs].filter((id) => !canonicalIds.has(id)).length;
  return {
    ok: errors.length === 0,
    summary: {
      publicQuestions: questions.length,
      open,
      closed,
      uniqueCanonicalIds: canonicalIds.size,
      uniqueDiscordTopics: topicIds.size,
      contractVersions: [...contractVersions].sort(),
      publicIdsNotReferencedByClient: unreferencedPublicIds,
      clientReferencesNotInPublicIndex: unresolvedClientReferences,
    },
    errors,
  };
}

async function readClientSource(root) {
  const files = ['architecture.md', 'desktop.md', 'roadmap.md', 'feature-roadmap.md', 'feature-roadmap.json'];
  const contents = await Promise.all(files.map(async (file) => {
    try { return await readFile(path.join(root, 'docs', file), 'utf8'); }
    catch (error) {
      if (error?.code === 'ENOENT') return '';
      throw error;
    }
  }));
  const source = contents.join('\n');
  const baseline = /RK-MVP-[A-Za-z0-9.-]+/.exec(contents[0] ?? '')?.[0] ?? null;
  return { source, baseline };
}

async function main(argv) {
  const rootIndex = argv.indexOf('--client-root');
  const clientRoot = rootIndex >= 0 ? argv[rootIndex + 1] : null;
  const baseUrl = process.env.RUSTKORE_DEV_URL ?? 'https://rustkore.dev';
  if (!clientRoot) throw new Error('Usage: node scripts/architecture-catalog-preflight.mjs --client-root <RustKore checkout>');

  const { source, baseline } = await readClientSource(path.resolve(clientRoot));
  if (!baseline) throw new Error('Could not find the MVP baseline identifier in client docs/architecture.md.');
  const response = await fetch(new URL('/api/architecture/questions', baseUrl), { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Public question API returned HTTP ${response.status}.`);
  const result = inspectPublicQuestionCatalog(await response.json(), { clientSource: source });
  const versions = result.summary.contractVersions;
  if (versions.length !== 1 || versions[0] !== baseline) {
    result.ok = false;
    result.errors.push(`Public closure-unit versions (${versions.join(', ') || 'none'}) do not match client baseline ${baseline}.`);
  }
  process.stdout.write(`${JSON.stringify({ baseline, ...result }, null, 2)}\n`);
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Catalog preflight failed'}\n`);
    process.exitCode = 1;
  });
}
