export const BOT_BUDGET = Object.freeze({
	internalDailyNeurons: 8_000,
	reservedAccountMarginNeurons: 2_000,
	accountFreeDailyNeurons: 10_000,
	maxInputTokens: 4_000,
	maxOutputTokens: 800,
	maxInferencesPerRequest: 2,
	maxConcurrentInferencesPerUser: 1,
	ledgerRetentionDays: 30,
	modelId: '@cf/openai/gpt-oss-20b',
	inputNeuronsPerMillionTokens: 18_182,
	outputNeuronsPerMillionTokens: 27_273,
});

/** Experimental grounded generation limits. Existing selector limits stay unchanged. */
export const BOT_GROUNDED_BUDGET = Object.freeze({
	// The experimental path uses the native GLM binding; the large input ceiling
	// preserves the expanded public-source retrieval while each reservation is
	// still calculated from the serialized prompt actually sent.
	modelId: '@cf/zai-org/glm-4.7-flash' as const,
	maxInputTokens: 96_000,
	maxOutputTokens: 1_700,
	maxModelCallsPerRequest: 2,
	// Bounded complementary lookups within the existing two-inference ceiling.
	maxToolCallsPerRequest: 6,
	maxPublicDataQueriesPerRequest: 1,
	reasoningEffort: 'low' as const,
	maxReplyChars: 1_900,
	// The conversational Gateway splits longer answers into Discord-safe messages.
	maxGatewayReplyChars: 8_000,
});

export const BOT_MODEL_RATES = Object.freeze({
	'@cf/openai/gpt-oss-20b': { input: 18_182, output: 27_273 },
	'@cf/openai/gpt-oss-120b': { input: 31_818, output: 68_182 },
	'@cf/zai-org/glm-4.7-flash': { input: 5_500, output: 36_400 },
});
export type BotModelId = keyof typeof BOT_MODEL_RATES;

export const BOT_ADMISSION = Object.freeze({
	defaultDailyRequests: 250,
	maxDailyRequests: 500,
	defaultDailyRequestsPerActor: 40,
	maxDailyRequestsPerActor: 100,
});

export type BotAdmissionLimits = { dailyRequests: number; dailyRequestsPerActor: number };

/** Optional deployment values can lower or raise defaults only within these conservative hard caps. */
export function readBotAdmissionLimits(env: { BOT_DAILY_REQUEST_LIMIT?: string; BOT_DAILY_ACTOR_LIMIT?: string }): BotAdmissionLimits {
	const bounded = (value: string | undefined, fallback: number, maximum: number) => {
		if (!value || !/^\d+$/.test(value)) return fallback;
		const parsed = Number(value);
		return Number.isSafeInteger(parsed) && parsed >= 1 ? Math.min(parsed, maximum) : fallback;
	};
	return {
		dailyRequests: bounded(env.BOT_DAILY_REQUEST_LIMIT, BOT_ADMISSION.defaultDailyRequests, BOT_ADMISSION.maxDailyRequests),
		dailyRequestsPerActor: bounded(
			env.BOT_DAILY_ACTOR_LIMIT,
			BOT_ADMISSION.defaultDailyRequestsPerActor,
			BOT_ADMISSION.maxDailyRequestsPerActor,
		),
	};
}

export type BotKillSwitches = {
	bot: boolean;
	ai: boolean;
	gateway: boolean;
};

/** Runtime switches are fail-closed: only the exact string "true" enables a mode. */
export function readBotKillSwitches(env: { BOT_ENABLED?: string; BOT_AI_ENABLED?: string; BOT_GATEWAY_ENABLED?: string }): BotKillSwitches {
	return {
		bot: env.BOT_ENABLED === 'true',
		ai: env.BOT_AI_ENABLED === 'true',
		gateway: env.BOT_GATEWAY_ENABLED === 'true',
	};
}

export function maximumInferenceNeurons(
	input: number = BOT_BUDGET.maxInputTokens,
	output: number = BOT_BUDGET.maxOutputTokens,
	model: BotModelId = BOT_BUDGET.modelId,
	limits: { maxInputTokens: number; maxOutputTokens: number } = BOT_BUDGET,
): number {
	if (
		!Number.isSafeInteger(input) ||
		input < 0 ||
		input > limits.maxInputTokens ||
		!Number.isSafeInteger(output) ||
		output < 0 ||
		output > limits.maxOutputTokens
	) {
		throw new RangeError('Inference token limits are outside the BOT-M1 contract');
	}
	const rates = BOT_MODEL_RATES[model];
	return Math.ceil((input * rates.input + output * rates.output) / 1_000_000);
}
