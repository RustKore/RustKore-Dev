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
					input: input.messages,
					max_output_tokens: input.max_output_tokens,
					reasoning: { effort: input.reasoning_effort },
					stream: input.stream,
				},
				{ signal: AbortSignal.timeout(this.timeoutMs) },
			);
		} catch (error) {
			throw new WorkersAiProviderError(classifyProviderError(error));
		}
		const decoded = decodeResponsesResult(raw);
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

type ResponseUsage = { input_tokens: number; output_tokens: number; reasoning_tokens?: number };
type DecodedResponsesResult = { content: string; usage: ResponseUsage };

/** GPT-OSS on the native Workers AI binding uses the non-streaming Responses API. */
function decodeResponsesResult(value: unknown): DecodedResponsesResult | null {
	if (!value || typeof value !== 'object') return null;
	const root = value as { status?: unknown; output?: unknown; usage?: unknown };
	if (root.status !== 'completed' || !Array.isArray(root.output) || !root.usage || typeof root.usage !== 'object') return null;
	const usage = root.usage as { input_tokens?: unknown; output_tokens?: unknown; output_tokens_details?: unknown };
	if (!Number.isSafeInteger(usage.input_tokens) || !Number.isSafeInteger(usage.output_tokens)) return null;
	let reasoningTokens: number | undefined;
	if (usage.output_tokens_details !== undefined) {
		if (!usage.output_tokens_details || typeof usage.output_tokens_details !== 'object') return null;
		const count = (usage.output_tokens_details as { reasoning_tokens?: unknown }).reasoning_tokens;
		if (count !== undefined) {
			if (!Number.isSafeInteger(count) || Number(count) < 0 || Number(count) > Number(usage.output_tokens)) return null;
			reasoningTokens = Number(count);
		}
	}
	const messages = root.output.filter((item) => !!item && typeof item === 'object' && (item as { type?: unknown }).type === 'message');
	if (
		messages.length !== 1 ||
		root.output.some(
			(item) => !item || typeof item !== 'object' || !['message', 'reasoning'].includes(String((item as { type?: unknown }).type)),
		)
	)
		return null;
	const message = messages[0] as { role?: unknown; content?: unknown; status?: unknown };
	if (message.role !== 'assistant' || message.status !== 'completed' || !Array.isArray(message.content) || message.content.length === 0)
		return null;
	const textParts: string[] = [];
	for (const part of message.content) {
		if (
			!part ||
			typeof part !== 'object' ||
			(part as { type?: unknown }).type !== 'output_text' ||
			typeof (part as { text?: unknown }).text !== 'string'
		)
			return null;
		textParts.push((part as { text: string }).text);
	}
	return {
		content: textParts.join(''),
		usage: {
			input_tokens: usage.input_tokens as number,
			output_tokens: usage.output_tokens as number,
			...(reasoningTokens === undefined ? {} : { reasoning_tokens: reasoningTokens }),
		},
	};
}

export function parseStructuredAnswer(content: string, usage: ResponseUsage): ProviderAnswer | null {
	if (
		usage.input_tokens < 1 ||
		usage.input_tokens > BOT_BUDGET.maxInputTokens ||
		usage.output_tokens < 1 ||
		usage.output_tokens > BOT_BUDGET.maxOutputTokens ||
		(usage.reasoning_tokens !== undefined && (usage.reasoning_tokens < 0 || usage.reasoning_tokens > usage.output_tokens))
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
			usage: {
				inputTokens: usage.input_tokens,
				outputTokens: usage.output_tokens,
				...(usage.reasoning_tokens === undefined ? {} : { reasoningTokens: usage.reasoning_tokens }),
			},
		};
	} catch {
		return null;
	}
}
