import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import editorialEdits from '../integrations/discord/architecture-editorial-review-edits.json' with { type: 'json' };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'docs/architecture-question-semantic-review-2026-12-20.md');
const outputPath = path.join(root, 'integrations/discord/architecture-editorial-review-pack.json');
const headingPattern = /^## (D\d{2}) — (.+)$/gm;

function sectionText(markdown, heading) {
	const index = markdown.indexOf(heading);
	if (index < 0) return '';
	const after = markdown.slice(index + heading.length);
	const next = after.search(/^## D\d{2} — /m);
	return (next < 0 ? after : after.slice(0, next)).trim();
}

function field(text, label) {
	const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const match = new RegExp(`^- (?:\\*\\*)?${escaped}:(?:\\*\\*)?\\s*(.*)$`, 'm').exec(text);
	if (!match) return '';
	const start = match.index + match[0].length;
	const rest = text.slice(start);
	const nextBullet = rest.search(/\n- (?:\*\*)?[^:\n]+:(?:\*\*)?/);
	const nextHeading = rest.search(/\n#{2,3} /);
	const next = [nextBullet, nextHeading].filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? -1;
	return [match[1], next < 0 ? rest : rest.slice(0, next)].join('\n').trim().replace(/^\n+/, '').replace(/\n+$/, '');
}

function clean(value) {
	return value
		.replace(/\s+/g, ' ')
		.replace(/`([^`]+)`/g, '$1')
		.trim();
}

function parseEntry(id, title, body) {
	const snapshot = sectionText(body, '### Official record snapshot');
	const prior = sectionText(body, '### Previous English Discord copy (exact snapshot)');
	const proposal = sectionText(body, '### Proposed English publication (draft; not approved)');
	const recordUrl = /\*\*Official record:\*\* \[Open RustKore-DEV question\]\(([^)]+)\)/.exec(body)?.[1] ?? '';
	const discordUrl = /\*\*Existing discussion:\*\* \[Open the same Discord topic\]\(([^)]+)\)/.exec(body)?.[1] ?? '';
	const clientEvidence = sectionText(body, '- **Client evidence:');
	const evidence = [...clientEvidence.matchAll(/\[[^\]]+\]\((https:\/\/[^)]+)\)/g)].map((match) => match[1]);
	const proposedTitle = clean(field(proposal, 'Title'));
	const proposedQuestion = clean(field(proposal, 'Question'));
	const conclusion = clean(field(proposal, 'Official conclusion'))
		.replace(/^none(?:\s*[;(].*)?$/i, '')
		.replace(/^keep the official record open\.?$/i, '')
		.trim();
	const discussionParts = [
		['Context', field(proposal, 'Context')],
		['Established direction', field(proposal, 'Established direction')],
		['Current recommendation', field(proposal, 'Current recommendation (not an approval)')],
		['Alternatives and trade-offs', field(proposal, 'Alternatives and trade-offs')],
		['Evidence', field(proposal, 'Evidence')],
		['Discussion', field(proposal, 'Discussion prompt')],
	].filter(([label, value]) => {
		const normalized = clean(value);
		if (!normalized) return false;
		if (/^The official record contains no separate motivation; no additional context is inferred\.$/i.test(normalized)) return false;
		if (/^No closure unit is approved in the current record\.$/i.test(normalized)) return false;
		if (/^no (additional )?(context|recommendation|alternatives|evidence) (is |are )?recorded\.?$/i.test(normalized)) return false;
		if (label === 'Discussion' && /^Discuss\b/i.test(normalized)) return false;
		return true;
	});
	const discussion = discussionParts.map(([label, value]) => `**${label}**\n${clean(value)}`).join('\n\n');
	const existingAlternatives = field(prior, 'Alternatives');
	const previousAlternatives =
		existingAlternatives && !/^none\.?$/i.test(existingAlternatives)
			? existingAlternatives
					.split(/\s*;\s*|\s*\n\s*[-•]\s*/)
					.map(clean)
					.filter(Boolean)
			: [];
	const registered = field(snapshot, 'Registered alternatives');
	const alternatives = field(proposal, 'Superseded recommendation and alternatives') ? [] : previousAlternatives;
	const sourceTitle = clean(field(snapshot, 'Source title'));
	const sourceProblem = clean(field(snapshot, 'Problem'));
	const proposedPtBrTitle = clean(field(proposal, 'Proposed PT-BR title')) || sourceTitle;
	const proposedPtBrQuestion = clean(field(proposal, 'Proposed PT-BR question')) || sourceProblem;
	if (!recordUrl || !discordUrl || !sourceTitle || !sourceProblem || !proposedTitle || !proposedQuestion)
		throw new Error(`${id} is missing a required source or proposed field`);
	const entry = {
		canonicalId: id,
		title,
		recordUrl,
		discordUrl,
		sourceSnapshot: {
			title: sourceTitle,
			problem: sourceProblem,
			motivation: clean(field(snapshot, 'Motivation')),
			recommendation: clean(field(snapshot, 'Recommendation (not necessarily approved)')),
			stateNote: clean(field(snapshot, 'State note')),
			alternatives: registered,
		},
		previousEnglish: {
			title: clean(field(prior, 'Title')),
			question: clean(field(prior, 'Question')),
			discussion: clean(field(prior, 'Discussion')),
			conclusion: clean(field(prior, 'Conclusion')).replace(/^none\.?$/i, ''),
			alternatives: previousAlternatives,
		},
		officialProposal: {
			ptBR: { title: proposedPtBrTitle, problem: proposedPtBrQuestion },
			en: { title: proposedTitle, problem: proposedQuestion },
		},
		discordCopy: { title: proposedTitle, question: proposedQuestion, discussion, conclusion, alternatives },
		evidence,
		horizon: clean(field(body, 'Horizon')),
		formalUnits: clean(field(body, 'Formal units')),
		rationale: clean(field(proposal, 'Change and rationale')),
	};
	return entry;
}

export function parseArchitectureEditorialReviewPack(markdown) {
	const matches = [...markdown.matchAll(headingPattern)];
	const entries = matches.map((match, index) => {
		const end = matches[index + 1]?.index ?? markdown.length;
		const parsed = parseEntry(match[1], match[2], markdown.slice(match.index, end));
		const correction = editorialEdits.entries[parsed.canonicalId];
		if (!correction) return parsed;
		return {
			...parsed,
			...correction,
			officialProposal: correction.officialProposal
				? {
						...parsed.officialProposal,
						...correction.officialProposal,
						ptBR: { ...parsed.officialProposal.ptBR, ...correction.officialProposal.ptBR },
						en: { ...parsed.officialProposal.en, ...correction.officialProposal.en },
					}
				: parsed.officialProposal,
			discordCopy: correction.discordCopy
				? {
						...parsed.discordCopy,
						...correction.discordCopy,
						alternatives: correction.discordCopy.alternatives
							? correction.discordCopy.alternatives.map((alternative) =>
									typeof alternative === 'string' ? alternative : alternative.title,
								)
							: parsed.discordCopy.alternatives,
					}
				: parsed.discordCopy,
		};
	});
	const ids = entries.map((entry) => entry.canonicalId);
	if (entries.length !== 53 || new Set(ids).size !== 53 || ids.some((id) => ['D25', 'D36', 'D57', 'D59'].includes(id))) {
		throw new Error(`Expected exactly 53 unique public entries and no private drafts; found ${entries.length}`);
	}
	return {
		packageId: 'architecture-question-semantic-review-2026-12-20',
		compatiblePackageSha256: [
			'7313a31f35465a1cfb8f3a8cc004d4fd74a8bbeb2a11efd2f264b2e9636b9a47',
			'7cc19e1d20c4ce79adf49916b83f1d9916ad109c4b1ac8b3407f21193a67ce05',
			'fe0a21852a328bba19d495d5ae7ada68d10fd3263b327298b5d02789b32a44d4',
			'22af54d903ffb177bcfc27860f2f69db8d88c24dd8a16ee195fca19db92bef0a',
		],
		preparedAs: 'Codex (automated editorial preparation; human review pending)',
		sourceDocument: 'docs/architecture-question-semantic-review-2026-12-20.md',
		sourceDocumentSha256: createHash('sha256').update(markdown).digest('hex'),
		editorialCorrectionsSource: 'integrations/discord/architecture-editorial-review-edits.json',
		editorialCorrectionsSha256: createHash('sha256').update(JSON.stringify(editorialEdits)).digest('hex'),
		entries,
	};
}

async function main() {
	const markdown = await readFile(sourcePath, 'utf8');
	const pack = parseArchitectureEditorialReviewPack(markdown);
	const prettierOptions = (await prettier.resolveConfig(outputPath)) ?? {};
	await writeFile(outputPath, await prettier.format(JSON.stringify(pack, null, 2), { ...prettierOptions, parser: 'json' }));
	process.stdout.write(`Built ${pack.entries.length} public proposals from ${pack.sourceDocument} (${pack.sourceDocumentSha256})\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((error) => {
		process.stderr.write(`${error.message}\n`);
		process.exitCode = 1;
	});
}
