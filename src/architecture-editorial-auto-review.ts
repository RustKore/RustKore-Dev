export const EDITORIAL_AUTO_VALIDATOR_ID = 'rustkore-editorial-source-match';
export const EDITORIAL_AUTO_POLICY_VERSION = '1';

export type EditorialAutoReviewInput = {
	proposal: {
		officialRecord: {
			ptBR: { title: string; problem: string };
			en: { title: string; problem: string };
		};
		discordCopy: {
			title: string;
			question: string;
			discussion: string;
			conclusion: string;
			alternatives: Array<{ sourceIndex: number; title: string }>;
		};
		formalUnits: string;
		horizon: string;
		rationale: string;
		evidence: string[];
	};
	current: {
		revision: number;
		bilingualSemanticEquivalenceAttested?: boolean;
		ptBR: { title: string; problem: string };
		en: { sourceRevision: number; title: string; problem: string; conclusion?: string | null } | null;
		alternatives: Array<{ id: string; title: string }>;
	};
};

/**
 * Approves only a source-exact, discussion-free copy. This deliberately does not
 * infer that two different natural-language strings are semantically equivalent.
 */
export function validateSourceExactEditorialProposal(input: EditorialAutoReviewInput) {
	const { proposal, current } = input;
	const checks = {
		currentEnglishTranslation: Boolean(current.en && current.en.sourceRevision === current.revision),
		portugueseTitleMatches: proposal.officialRecord.ptBR.title === current.ptBR.title,
		portugueseQuestionMatches: proposal.officialRecord.ptBR.problem === current.ptBR.problem,
		englishTitleMatches: Boolean(current.en && proposal.officialRecord.en.title === current.en.title),
		englishQuestionMatches: Boolean(current.en && proposal.officialRecord.en.problem === current.en.problem),
		bilingualSemanticEquivalenceAttested: current.bilingualSemanticEquivalenceAttested === true,
		discordTitleMatchesEnglishSource: Boolean(current.en && proposal.discordCopy.title === current.en.title),
		discordQuestionMatchesEnglishSource: Boolean(current.en && proposal.discordCopy.question === current.en.problem),
		noAdditionalDiscussion: proposal.discordCopy.discussion.trim() === '',
		discordConclusionMatchesOfficialEnglish: Boolean(current.en && proposal.discordCopy.conclusion === (current.en.conclusion ?? '')),
		alternativesMatchExactly:
			proposal.discordCopy.alternatives.length === current.alternatives.length &&
			proposal.discordCopy.alternatives.every(
				(alternative, index) => alternative.sourceIndex === index && alternative.title === current.alternatives[index]?.title,
			),
		noUnverifiedFormalUnitSummary: proposal.formalUnits.trim() === '' || proposal.formalUnits === 'Not recorded',
		noUnverifiedHorizonSummary: proposal.horizon === 'Not assigned',
		noUnverifiedRationale: proposal.rationale.trim() === '',
		noUnverifiedEvidenceClaims: proposal.evidence.length === 0,
	};
	const failedChecks = Object.entries(checks)
		.filter(([, passed]) => !passed)
		.map(([name]) => name);
	return {
		result: failedChecks.length ? ('requires_human' as const) : ('validated' as const),
		validatorId: EDITORIAL_AUTO_VALIDATOR_ID,
		policyVersion: EDITORIAL_AUTO_POLICY_VERSION,
		checks,
		failedChecks,
	};
}
