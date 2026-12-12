export const BOT_REACTIONS = Object.freeze({
	communication: ['👋', '👍', '🤝', '🫡', '💡', '👀'],
	operations: ['⏳', '🔎', '✅', '❌', '⚠️', '❓'],
	development: ['🐛', '🧪', '🛠️', '📝', '🚀', '🎉'],
	answerFeedback: ['👍', '👎', '❌', '🔄', '📚', '🔍'],
} as const);

export type BotReactionCategory = keyof typeof BOT_REACTIONS;
export type BotReaction = (typeof BOT_REACTIONS)[BotReactionCategory][number];
export type ReactionOrigin = 'bot' | 'participant';
export type ReactionMeaning =
	| 'greeting'
	| 'acknowledgement'
	| 'collaboration'
	| 'thinking'
	| 'lookup'
	| 'success'
	| 'failure'
	| 'warning'
	| 'clarification'
	| 'bug'
	| 'test'
	| 'tooling'
	| 'documentation'
	| 'release'
	| 'celebration'
	| 'positive_feedback'
	| 'negative_feedback'
	| 'correction_request'
	| 'source_request';

export type ReactionEvent = {
	origin: ReactionOrigin;
	category: BotReactionCategory;
	emoji: BotReaction;
	meaning: ReactionMeaning;
	stateVerified: boolean;
	temporary?: boolean;
};

const BOT_OPERATIONS = new Set<BotReaction>(['⏳', '🔎', '✅', '❌', '⚠️', '❓']);
const BOT_SELECTION: Partial<Record<ReactionMeaning, BotReaction>> = {
	greeting: '👋',
	acknowledgement: '👍',
	collaboration: '🤝',
	thinking: '💡',
	lookup: '🔎',
	success: '✅',
	failure: '❌',
	warning: '⚠️',
	clarification: '❓',
	bug: '🐛',
	test: '🧪',
	tooling: '🛠️',
	documentation: '📝',
	release: '🚀',
	celebration: '🎉',
};

export function validateReaction(event: ReactionEvent): boolean {
	if (!(BOT_REACTIONS[event.category] as readonly string[]).includes(event.emoji)) return false;
	if (event.origin === 'participant') return true;
	if (BOT_OPERATIONS.has(event.emoji) && !event.stateVerified) return false;
	if (event.temporary && event.emoji !== '⏳' && event.emoji !== '🔎') return false;
	return true;
}

/** Selects a single optional reaction; operational states must be verified first. */
export function selectBotReaction(meaning: ReactionMeaning, stateVerified = false): BotReaction | null {
	const emoji = BOT_SELECTION[meaning];
	if (!emoji || (BOT_OPERATIONS.has(emoji) && !stateVerified)) return null;
	return emoji;
}

export function recordFeedbackReaction(event: ReactionEvent): { feedback: ReactionMeaning; triggerInference: false } | null {
	if (event.origin !== 'participant' || event.category !== 'answerFeedback') return null;
	const meanings: Partial<Record<BotReaction, ReactionMeaning>> = {
		'👍': 'positive_feedback',
		'👎': 'negative_feedback',
		'❌': 'correction_request',
		'🔄': 'correction_request',
		'📚': 'source_request',
		'🔍': 'source_request',
	};
	const feedback = meanings[event.emoji];
	return feedback ? { feedback, triggerInference: false } : null;
}
