import { BOT_BUDGET } from './config';
import type { InferenceEnvelope, InferenceProvider, ProviderAnswer, ProviderFailure } from './inference';

export const INFERENCE_TIMEOUT_MS = 20_000;
const MAX_ANSWER_CHARS = 1_600;

export type WorkersAiBinding = {
	run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>;
};

export class WorkersAiProviderError extends Error {
	constructor(readonly failure: ProviderFailure) {
		super('Workers AI request failed');
		this.name = 'WorkersAiProviderError';
	}
}

/** Native binding adapter. An abort/transport failure is always uncertain for budget accounting. */
export class WorkersAiProvider implements InferenceProvider {
	constructor(
		private readonly binding: WorkersAiBinding,
		private readonly timeoutMs = INFERENCE_TIMEOUT_MS,
	) {}

	async infer(input: InferenceEnvelope): Promise<ProviderAnswer> {
		if (input.model !== BOT_BUDGET.modelId) throw new WorkersAiProviderError({ code: 'model_mismatch', kind: 'not_started' });
		let raw: unknown;
		try {
			raw = await this.binding.run(
				BOT_BUDGET.modelId,
				{
					messages: input.messages,
					max_tokens: input.max_tokens,
					temperature: input.temperature,
					reasoning_effort: input.reasoning_effort,
					stream: input.stream,
					tools: [],
				},
				{ signal: AbortSignal.timeout(this.timeoutMs) },
			);
		} catch (error) {
			throw new WorkersAiProviderError(classifyProviderError(error));
		}
		const decoded = decodeChatResult(raw);
		if (!decoded) throw new WorkersAiProviderError({ code: 'invalid_provider_response', kind: 'uncertain' });
		const answer = parseStructuredAnswer(decoded.content, decoded.usage);
		if (!answer) throw new WorkersAiProviderError({ code: 'invalid_model_answer', kind: 'uncertain' });
		return answer;
	}
}

function classifyProviderError(error: unknown): ProviderFailure {
	const candidate = error as { code?: unknown; status?: unknown; httpStatus?: unknown; message?: unknown };
	const messageCode =
		typeof candidate?.message === 'string' ? candidate.message.match(/\b(3036|3040|3006|3007|3008|5035|5007)\b/)?.[1] : undefined;
	const rawCode = candidate?.code;
	const code = typeof rawCode === 'string' || typeof rawCode === 'number' ? String(rawCode) : (messageCode ?? 'provider_error');
	const status = Number(candidate?.httpStatus ?? candidate?.status);
	if (code === '3036') return { code, kind: 'not_started', httpStatus: 429 };
	if (code === '3040' || status === 429) return { code: code === 'provider_error' ? '429' : code, kind: 'not_started', httpStatus: 429 };
	if (code === '5035' || code === '3006' || code === '5007' || status === 400 || status === 403 || status === 413)
		return { code, kind: 'not_started', ...(Number.isInteger(status) ? { httpStatus: status } : {}) };
	return { code, kind: 'uncertain', ...(Number.isInteger(status) ? { httpStatus: status } : {}) };
}

type DecodedChatResult = { content: string; usage: { prompt_tokens: number; completion_tokens: number } };
function decodeChatResult(value: unknown): DecodedChatResult | null {
	if (!value || typeof value !== 'object') return null;
	const root = value as { choices?: unknown; usage?: unknown };
	if (!Array.isArray(root.choices) || root.choices.length !== 1 || !root.usage || typeof root.usage !== 'object') return null;
	const choice = root.choices[0] as { message?: { content?: unknown; tool_calls?: unknown }; finish_reason?: unknown };
	const usage = root.usage as { prompt_tokens?: unknown; completion_tokens?: unknown };
	if (
		choice?.finish_reason !== 'stop' ||
		choice.message?.tool_calls != null ||
		typeof choice.message?.content !== 'string' ||
		!Number.isSafeInteger(usage.prompt_tokens) ||
		!Number.isSafeInteger(usage.completion_tokens)
	)
		return null;
	return {
		content: choice.message.content,
		usage: { prompt_tokens: usage.prompt_tokens as number, completion_tokens: usage.completion_tokens as number },
	};
}

export function parseStructuredAnswer(content: string, usage: { prompt_tokens: number; completion_tokens: number }): ProviderAnswer | null {
	if (
		usage.prompt_tokens < 0 ||
		usage.prompt_tokens > BOT_BUDGET.maxInputTokens ||
		usage.completion_tokens < 0 ||
		usage.completion_tokens > BOT_BUDGET.maxOutputTokens
	)
		return null;
	try {
		const value = JSON.parse(content) as { text?: unknown; citations?: unknown; [key: string]: unknown };
		if (
			!value ||
			typeof value !== 'object' ||
			Array.isArray(value) ||
			Object.keys(value).some((key) => key !== 'text' && key !== 'citations') ||
			typeof value.text !== 'string' ||
			!value.text.trim() ||
			value.text.length > MAX_ANSWER_CHARS ||
			!Array.isArray(value.citations) ||
			value.citations.length === 0 ||
			value.citations.length > 5 ||
			value.citations.some((id) => typeof id !== 'string' || id.length > 160)
		)
			return null;
		return {
			scope: 'in_scope',
			text: value.text.trim(),
			citations: [...new Set(value.citations as string[])],
			usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens },
		};
	} catch {
		return null;
	}
}
