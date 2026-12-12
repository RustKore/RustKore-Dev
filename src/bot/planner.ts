import type { BotRequest, PublicCitation } from './contracts';
import { offTopicReply } from './policy';
import type { BotKillSwitches } from './config';

export type ScopeAssessment = 'in_scope' | 'out_of_scope' | 'uncertain';
export type PlannedAction = 'silence' | 'deterministic' | 'knowledge' | 'infer' | 'out_of_scope' | 'insufficient_evidence';

export type BotAnswer = {
	text: string;
	citations: PublicCitation[];
	locale: string;
	mentions: 'none';
};

export type BotPlan = {
	action: PlannedAction;
	reason: string;
	answer?: BotAnswer;
	maxInputTokens?: number;
	maxOutputTokens?: number;
};

export function planRequest(input: {
	request: BotRequest;
	switches: BotKillSwitches;
	scope: ScopeAssessment;
	deterministicAnswer?: BotAnswer | null;
	hasKnowledgeQuery?: boolean;
}): BotPlan {
	const { request, switches } = input;
	const locale = request.locale ?? 'en';
	if (!switches.bot) return { action: 'silence', reason: 'bot_disabled' };
	if (request.transport === 'discord_gateway' && !switches.gateway) return { action: 'silence', reason: 'gateway_disabled' };
	if (!request.addressed) return { action: 'silence', reason: 'not_addressed' };
	if (input.scope === 'out_of_scope')
		return {
			action: 'out_of_scope',
			reason: 'outside_project_scope',
			answer: { text: offTopicReply(locale), citations: [], locale, mentions: 'none' },
		};
	if (input.deterministicAnswer && citationsAllowed(input.deterministicAnswer.citations, request))
		return { action: 'deterministic', reason: 'exact_public_answer', answer: input.deterministicAnswer };
	if (input.hasKnowledgeQuery) return { action: 'knowledge', reason: 'public_knowledge_required' };
	if (input.scope === 'in_scope' && !switches.ai) return { action: 'insufficient_evidence', reason: 'ai_disabled' };
	if (input.scope === 'uncertain' && !switches.ai) return { action: 'insufficient_evidence', reason: 'scope_requires_interpretation' };
	return {
		action: 'infer',
		reason: input.scope === 'uncertain' ? 'single_pass_scope_and_answer' : 'answer_synthesis',
		maxInputTokens: 4_000,
		maxOutputTokens: 800,
	};
}

function citationsAllowed(citations: PublicCitation[], request: BotRequest): boolean {
	if (!citations.length) return false;
	const trusted = new Set(request.context.references.map((citation) => citation.id));
	return citations.every((citation) => trusted.has(citation.id) && /^https:\/\//.test(citation.url));
}

export function validateAnswer(answer: BotAnswer, request: BotRequest): boolean {
	if (typeof answer.text !== 'string' || !answer.text.trim() || answer.text.length > 2_000 || answer.mentions !== 'none') return false;
	if (answer.locale !== request.locale) return false;
	return citationsAllowed(answer.citations, request);
}
