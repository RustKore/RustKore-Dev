import { BOT_BUDGET, BOT_GROUNDED_BUDGET, BOT_MODEL_RATES } from './config';
import type { InferenceEnvelope, InferenceProvider, ProviderAnswer, ProviderFailure } from './inference';
import {
	evidenceInSelectionEnvelope,
	validateEvidenceSelection,
	type EvidenceSelection,
	type SelectableEvidence,
	type SelectionEnvelope,
} from './hybrid';

export const INFERENCE_TIMEOUT_MS = 20_000;
/** Deferred Discord work must leave time for ledger settlement and editing the original response. */
export const GROUNDED_INFERENCE_TIMEOUT_MS = 27_000;
const MAX_ANSWER_CHARS = 1_600;

export type WorkersAiBinding = {
	run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>;
};

export type ProviderDiagnostic = {
	validationReason: string;
	responseFormat?: 'responses' | 'chat_completions';
	responseStatus?: string;
	finishReason?: string;
	choiceCount?: number;
	finalText?: string;
	returnedCitationIds?: string[];
	usage?: { inputTokens: number; outputTokens: number; reasoningTokens?: number };
	outputItemTypes?: string[];
};

export type WorkersAiTextInput = {
	model: keyof typeof BOT_MODEL_RATES;
	messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
	max_output_tokens: number;
	reasoning_effort: 'low' | 'medium' | 'high';
	tools?: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
	timeout_ms?: number;
};

export type WorkersAiNativeToolCall = { name: string; arguments: unknown };
export type WorkersAiTextOutput = {
	text: string;
	usage: ProviderAnswer['usage'];
	completion?: { status: 'completed' | 'truncated'; finishReason: string };
	diagnostic?: ProviderDiagnostic;
	toolCalls?: WorkersAiNativeToolCall[];
};

export class WorkersAiProviderError extends Error {
	constructor(
		readonly failure: ProviderFailure,
		readonly diagnostic?: ProviderDiagnostic,
	) {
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
		if (!Object.hasOwn(BOT_MODEL_RATES, input.model)) throw new WorkersAiProviderError({ code: 'model_mismatch', kind: 'not_started' });
		let raw: unknown;
		try {
			raw = await this.binding.run(
				input.model,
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
		if (!decoded)
			throw new WorkersAiProviderError(
				{ code: 'invalid_provider_response', kind: 'uncertain' },
				providerDiagnostic(raw, 'invalid_provider_response'),
			);
		const parsed = parseStructuredAnswerDetailed(decoded.content, decoded.usage);
		if (!parsed.answer)
			throw new WorkersAiProviderError(
				{ code: 'invalid_model_answer', kind: 'uncertain' },
				providerDiagnostic(raw, parsed.rejectionReason),
			);
		return parsed.answer;
	}

	/** Experimental free-form grounded generation; raw text is returned for app-level validation. */
	async completeText(input: WorkersAiTextInput): Promise<WorkersAiTextOutput> {
		if (!Object.hasOwn(BOT_MODEL_RATES, input.model)) throw new WorkersAiProviderError({ code: 'model_mismatch', kind: 'not_started' });
		let raw: unknown;
		try {
			const nativeTools = input.tools?.map((tool) =>
				input.model === '@cf/zai-org/glm-4.7-flash' ? { type: 'function', function: tool } : tool,
			);
			const generationParams =
				input.model === '@cf/zai-org/glm-4.7-flash'
					? {
							max_completion_tokens: input.max_output_tokens,
							chat_template_kwargs: { enable_thinking: false },
						}
					: { max_tokens: input.max_output_tokens };
			raw = await this.binding.run(
				input.model,
				{
					messages: input.messages,
					...generationParams,
					...(input.model === '@cf/zai-org/glm-4.7-flash' ? {} : { reasoning_effort: input.reasoning_effort }),
					...(nativeTools ? { tools: nativeTools, tool_choice: 'auto' } : {}),
					stream: false,
				},
				{ signal: AbortSignal.timeout(Math.min(this.timeoutMs, input.timeout_ms ?? this.timeoutMs)) },
			);
		} catch (error) {
			throw new WorkersAiProviderError(classifyProviderError(error));
		}
		const responsesResult = decodeResponsesResult(raw);
		const decoded = responsesResult
			? {
					content: responsesResult.content,
					usage: responsesResult.usage,
					toolCalls: [],
					completion: { status: 'completed' as const, finishReason: 'completed' },
				}
			: decodeNativeChatResult(raw);
		if (!decoded) {
			throw new WorkersAiProviderError(
				{ code: 'invalid_provider_response', kind: 'uncertain' },
				providerDiagnostic(raw, nativeChatFailureReason(raw)),
			);
		}
		return {
			text: decoded.content,
			usage: normalizeUsage(decoded.usage),
			completion: decoded.completion,
			...(decoded.completion.status === 'truncated' ? { diagnostic: providerDiagnostic(raw, 'provider_output_truncated') } : {}),
			...(decoded.toolCalls.length ? { toolCalls: decoded.toolCalls } : {}),
		};
	}
}

type NativeChatResult = {
	content: string;
	usage: ResponseUsage;
	toolCalls: WorkersAiNativeToolCall[];
	completion: { status: 'completed' | 'truncated'; finishReason: string };
};

const CHAT_COMPLETION_FINISH_REASONS = new Set(['stop', 'length', 'tool_calls', 'content_filter', 'function_call']);

/** Workers AI's documented messages/tool_calls shape, distinct from GPT-OSS Responses output. */
function decodeNativeChatResult(value: unknown): NativeChatResult | null {
	if (!value || typeof value !== 'object') return null;
	const root = value as {
		choices?: unknown;
		usage?: unknown;
		response?: unknown;
	};
	const usage = readNativeChatUsage(root.usage);
	if (!usage || !Array.isArray(root.choices) || root.choices.length !== 1) return null;
	const choice = root.choices[0] as { message?: unknown; finish_reason?: unknown };
	if (
		!choice ||
		typeof choice.finish_reason !== 'string' ||
		!CHAT_COMPLETION_FINISH_REASONS.has(choice.finish_reason) ||
		!choice.message ||
		typeof choice.message !== 'object'
	)
		return null;
	const message = choice.message as { role?: unknown; content?: unknown; tool_calls?: unknown };
	if (message.role !== 'assistant') return null;
	let content = '';
	if (typeof message.content === 'string') content = message.content;
	else if (message.content !== null && message.content !== undefined) return null;
	const toolCalls: WorkersAiNativeToolCall[] = [];
	if (message.tool_calls !== undefined) {
		if (!Array.isArray(message.tool_calls) || message.tool_calls.length > BOT_GROUNDED_BUDGET.maxToolCallsPerRequest) return null;
		for (const item of message.tool_calls) {
			if (!item || typeof item !== 'object') return null;
			const call = item as { name?: unknown; arguments?: unknown; function?: { name?: unknown; arguments?: unknown } };
			const name = call.name ?? call.function?.name;
			const args = call.arguments ?? call.function?.arguments;
			if (typeof name !== 'string' || args === undefined) return null;
			let parsed: unknown = args;
			if (typeof args === 'string') {
				try {
					parsed = JSON.parse(args) as unknown;
				} catch {
					return null;
				}
			}
			toolCalls.push({ name, arguments: parsed });
		}
	}
	if (!content && !toolCalls.length && choice.finish_reason !== 'length') return null;
	return {
		content,
		usage,
		toolCalls,
		completion: {
			status: choice.finish_reason === 'length' ? 'truncated' : 'completed',
			finishReason: choice.finish_reason,
		},
	};
}

function nativeChatFailureReason(value: unknown): string {
	if (!value || typeof value !== 'object') return 'native_response_shape_invalid';
	const root = value as { choices?: unknown; usage?: unknown };
	if (!Array.isArray(root.choices) || root.choices.length !== 1) return 'native_choice_count_invalid';
	const choice = root.choices[0] as { message?: unknown } | null;
	const message = choice?.message as { tool_calls?: unknown } | null;
	if (Array.isArray(message?.tool_calls) && message.tool_calls.length > BOT_GROUNDED_BUDGET.maxToolCallsPerRequest)
		return 'native_tool_call_limit_exceeded';
	if (Array.isArray(message?.tool_calls)) {
		for (const item of message.tool_calls) {
			if (!item || typeof item !== 'object') return 'native_tool_call_shape_invalid';
			const call = item as { name?: unknown; arguments?: unknown; function?: { name?: unknown; arguments?: unknown } };
			const name = call.name ?? call.function?.name;
			const args = call.arguments ?? call.function?.arguments;
			if (typeof name !== 'string' || args === undefined) return 'native_tool_call_shape_invalid';
			if (typeof args === 'string') {
				try {
					JSON.parse(args);
				} catch {
					return 'native_tool_arguments_invalid';
				}
			}
		}
	}
	if (!readNativeChatUsage(root.usage)) return 'native_usage_invalid';
	if (message?.tool_calls !== undefined && !Array.isArray(message.tool_calls)) return 'native_tool_call_shape_invalid';
	return 'native_response_shape_invalid';
}

function readNativeChatUsage(value: unknown): ResponseUsage | null {
	if (!value || typeof value !== 'object') return null;
	const usage = value as {
		prompt_tokens?: unknown;
		completion_tokens?: unknown;
		input_tokens?: unknown;
		output_tokens?: unknown;
		completion_tokens_details?: { reasoning_tokens?: unknown };
	};
	const input = usage.prompt_tokens ?? usage.input_tokens;
	const output = usage.completion_tokens ?? usage.output_tokens;
	if (!Number.isSafeInteger(input) || Number(input) < 0 || !Number.isSafeInteger(output) || Number(output) < 0) return null;
	const reasoning = usage.completion_tokens_details?.reasoning_tokens;
	if (reasoning !== undefined && (!Number.isSafeInteger(reasoning) || Number(reasoning) < 0 || Number(reasoning) > Number(output)))
		return null;
	return {
		input_tokens: Number(input),
		output_tokens: Number(output),
		...(reasoning === undefined ? {} : { reasoning_tokens: Number(reasoning) }),
	};
}

/** Constrained BOT-M6 selector. The response contains IDs and control flags only. */
export class WorkersAiSelector {
	constructor(
		private readonly binding: WorkersAiBinding,
		private readonly timeoutMs = INFERENCE_TIMEOUT_MS,
	) {}

	async select(
		input: SelectionEnvelope,
		evidence: SelectableEvidence[],
	): Promise<
		| { execution: 'completed'; validation: 'accepted'; selection: EvidenceSelection; usage: ProviderAnswer['usage'] }
		| { execution: 'completed'; validation: 'rejected'; reason: string; usage?: ProviderAnswer['usage'] }
	> {
		if (!Object.hasOwn(BOT_MODEL_RATES, input.model)) throw new WorkersAiProviderError({ code: 'model_mismatch', kind: 'not_started' });
		let raw: unknown;
		try {
			raw = await this.binding.run(
				input.model,
				{ input: input.messages, max_output_tokens: input.max_output_tokens, reasoning: { effort: input.reasoning_effort }, stream: false },
				{ signal: AbortSignal.timeout(this.timeoutMs) },
			);
		} catch (error) {
			throw new WorkersAiProviderError(classifyProviderError(error));
		}
		if (!raw || typeof raw !== 'object' || (raw as { status?: unknown }).status !== 'completed')
			throw new WorkersAiProviderError(
				{ code: 'invalid_provider_response', kind: 'uncertain' },
				providerDiagnostic(raw, 'invalid_provider_response'),
			);
		const usage = readResponseUsage((raw as { usage?: unknown }).usage);
		const content = decodeResponsesContent(raw);
		if (!usage) return { execution: 'completed', validation: 'rejected', reason: 'usage_unavailable' };
		if (usage.input_tokens > BOT_BUDGET.maxInputTokens || usage.output_tokens > BOT_BUDGET.maxOutputTokens)
			return { execution: 'completed', validation: 'rejected', reason: 'usage_outside_contract', usage: normalizeUsage(usage) };
		let parsed: unknown;
		try {
			if (content === null)
				return { execution: 'completed', validation: 'rejected', reason: 'invalid_selection_output', usage: normalizeUsage(usage) };
			parsed = JSON.parse(content);
		} catch {
			return { execution: 'completed', validation: 'rejected', reason: 'invalid_selection_json', usage: normalizeUsage(usage) };
		}
		const selection = validateEvidenceSelection(parsed, evidenceInSelectionEnvelope(input, evidence));
		if (!selection) return { execution: 'completed', validation: 'rejected', reason: 'invalid_selection', usage: normalizeUsage(usage) };
		return {
			execution: 'completed',
			validation: 'accepted',
			selection,
			usage: normalizeUsage(usage),
		};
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
	if (root.status !== 'completed') return null;
	const usage = readResponseUsage(root.usage);
	if (!usage) return null;
	const content = decodeResponsesContent(value);
	return content === null ? null : { content, usage };
}

function readResponseUsage(value: unknown): ResponseUsage | null {
	if (!value || typeof value !== 'object') return null;
	const usage = value as { input_tokens?: unknown; output_tokens?: unknown; output_tokens_details?: unknown };
	if (
		!Number.isSafeInteger(usage.input_tokens) ||
		Number(usage.input_tokens) < 0 ||
		!Number.isSafeInteger(usage.output_tokens) ||
		Number(usage.output_tokens) < 0
	)
		return null;
	let reasoningTokens: number | undefined;
	if (usage.output_tokens_details !== undefined) {
		if (!usage.output_tokens_details || typeof usage.output_tokens_details !== 'object') return null;
		const count = (usage.output_tokens_details as { reasoning_tokens?: unknown }).reasoning_tokens;
		if (count !== undefined) {
			if (!Number.isSafeInteger(count) || Number(count) < 0 || Number(count) > Number(usage.output_tokens)) return null;
			reasoningTokens = Number(count);
		}
	}
	return {
		input_tokens: Number(usage.input_tokens),
		output_tokens: Number(usage.output_tokens),
		...(reasoningTokens === undefined ? {} : { reasoning_tokens: reasoningTokens }),
	};
}

function normalizeUsage(usage: ResponseUsage): ProviderAnswer['usage'] {
	return {
		inputTokens: usage.input_tokens,
		outputTokens: usage.output_tokens,
		...(usage.reasoning_tokens === undefined ? {} : { reasoningTokens: usage.reasoning_tokens }),
	};
}

function decodeResponsesContent(value: unknown): string | null {
	if (!value || typeof value !== 'object') return null;
	const root = value as { output?: unknown };
	if (!Array.isArray(root.output)) return null;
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
	return textParts.join('');
}

export function parseStructuredAnswer(content: string, usage: ResponseUsage): ProviderAnswer | null {
	return parseStructuredAnswerDetailed(content, usage).answer;
}

function parseStructuredAnswerDetailed(content: string, usage: ResponseUsage): { answer: ProviderAnswer | null; rejectionReason: string } {
	if (
		usage.input_tokens < 1 ||
		usage.input_tokens > BOT_BUDGET.maxInputTokens ||
		usage.output_tokens < 1 ||
		usage.output_tokens > BOT_BUDGET.maxOutputTokens ||
		(usage.reasoning_tokens !== undefined && (usage.reasoning_tokens < 0 || usage.reasoning_tokens > usage.output_tokens))
	)
		return { answer: null, rejectionReason: 'usage_outside_contract' };
	try {
		const value = JSON.parse(content) as { text?: unknown; citations?: unknown; [key: string]: unknown };
		if (!value || typeof value !== 'object' || Array.isArray(value)) return { answer: null, rejectionReason: 'invalid_json_shape' };
		if (Object.keys(value).some((key) => key !== 'text' && key !== 'citations'))
			return { answer: null, rejectionReason: 'unexpected_fields' };
		if (typeof value.text !== 'string') return { answer: null, rejectionReason: 'text_missing_or_not_string' };
		if (!value.text.trim()) return { answer: null, rejectionReason: 'text_empty' };
		if (value.text.length > MAX_ANSWER_CHARS) return { answer: null, rejectionReason: 'text_too_long' };
		if (!Array.isArray(value.citations)) return { answer: null, rejectionReason: 'citations_missing_or_not_array' };
		if (value.citations.length === 0) return { answer: null, rejectionReason: 'citations_empty' };
		if (value.citations.length > 5) return { answer: null, rejectionReason: 'too_many_citations' };
		if (value.citations.some((id) => typeof id !== 'string' || id.length > 160))
			return { answer: null, rejectionReason: 'citation_id_invalid' };
		return {
			answer: {
				scope: 'in_scope',
				text: value.text.trim(),
				citations: [...new Set(value.citations as string[])],
				usage: {
					inputTokens: usage.input_tokens,
					outputTokens: usage.output_tokens,
					...(usage.reasoning_tokens === undefined ? {} : { reasoningTokens: usage.reasoning_tokens }),
				},
			},
			rejectionReason: 'accepted',
		};
	} catch {
		return { answer: null, rejectionReason: 'invalid_json' };
	}
}

function providerDiagnostic(value: unknown, validationReason: string): ProviderDiagnostic {
	if (!value || typeof value !== 'object') return { validationReason };
	const root = value as { status?: unknown; output?: unknown; usage?: unknown; choices?: unknown };
	const output = Array.isArray(root.output) ? root.output : [];
	const choices = Array.isArray(root.choices) ? root.choices : [];
	const choice =
		choices.length === 1 && choices[0] && typeof choices[0] === 'object'
			? (choices[0] as { message?: unknown; finish_reason?: unknown })
			: undefined;
	const chatFinishReason =
		typeof choice?.finish_reason === 'string' && CHAT_COMPLETION_FINISH_REASONS.has(choice.finish_reason)
			? choice.finish_reason
			: undefined;
	const chatMessage =
		choice?.message && typeof choice.message === 'object' ? (choice.message as { role?: unknown; content?: unknown }) : undefined;
	const messages = output.filter((item) => !!item && typeof item === 'object' && (item as { type?: unknown }).type === 'message');
	const safeItemTypes = new Set(['message', 'reasoning', 'function_call', 'refusal', 'computer_call']);
	const outputItemTypes = output.slice(0, 8).map((item) => {
		const type = item && typeof item === 'object' ? (item as { type?: unknown }).type : undefined;
		return typeof type === 'string' && safeItemTypes.has(type) ? type : 'other';
	});
	let finalText: string | undefined;
	let returnedCitationIds: string[] | undefined;
	if (chatMessage?.role === 'assistant' && typeof chatMessage.content === 'string') {
		finalText = redactDiagnosticText(chatMessage.content).slice(0, MAX_ANSWER_CHARS);
		returnedCitationIds = [...new Set([...chatMessage.content.matchAll(/\[(E\d{1,3})\]/gi)].map((match) => match[1].toUpperCase()))].slice(
			0,
			5,
		);
	}
	if (messages.length === 1) {
		const message = messages[0] as { role?: unknown; content?: unknown };
		if (message.role === 'assistant' && Array.isArray(message.content)) {
			const text = message.content
				.filter(
					(part) =>
						!!part &&
						typeof part === 'object' &&
						(part as { type?: unknown }).type === 'output_text' &&
						typeof (part as { text?: unknown }).text === 'string',
				)
				.map((part) => (part as { text: string }).text)
				.join('');
			try {
				const parsed = JSON.parse(text) as { text?: unknown; answer?: unknown; citations?: unknown };
				const candidateText = typeof parsed.answer === 'string' ? parsed.answer : parsed.text;
				if (typeof candidateText === 'string') finalText = redactDiagnosticText(candidateText).slice(0, MAX_ANSWER_CHARS);
				if (parsed && typeof parsed === 'object' && Array.isArray(parsed.citations))
					returnedCitationIds = parsed.citations.filter((id): id is string => typeof id === 'string' && id.length <= 160).slice(0, 5);
			} catch {
				// Raw model output is intentionally not retained when it cannot be identified as a final JSON answer.
			}
		}
	}
	let usage: ProviderDiagnostic['usage'];
	if (root.usage && typeof root.usage === 'object' && choices.length) {
		const nativeUsage = readNativeChatUsage(root.usage);
		if (nativeUsage) {
			usage = {
				inputTokens: nativeUsage.input_tokens,
				outputTokens: nativeUsage.output_tokens,
				...(nativeUsage.reasoning_tokens === undefined ? {} : { reasoningTokens: nativeUsage.reasoning_tokens }),
			};
		}
	}
	if (!usage && root.usage && typeof root.usage === 'object') {
		const rawUsage = root.usage as { input_tokens?: unknown; output_tokens?: unknown; output_tokens_details?: unknown };
		const details = rawUsage.output_tokens_details as { reasoning_tokens?: unknown } | undefined;
		if (Number.isSafeInteger(rawUsage.input_tokens) && Number.isSafeInteger(rawUsage.output_tokens)) {
			usage = {
				inputTokens: Number(rawUsage.input_tokens),
				outputTokens: Number(rawUsage.output_tokens),
				...(details && Number.isSafeInteger(details.reasoning_tokens) ? { reasoningTokens: Number(details.reasoning_tokens) } : {}),
			};
		}
	}
	const safeStatuses = new Set(['completed', 'incomplete', 'failed', 'in_progress', 'cancelled']);
	return {
		validationReason,
		...(choices.length ? { responseFormat: 'chat_completions' as const } : output.length ? { responseFormat: 'responses' as const } : {}),
		...(choices.length ? { choiceCount: choices.length } : {}),
		...(chatFinishReason ? { finishReason: chatFinishReason, responseStatus: 'completed' } : {}),
		...(!choices.length && typeof root.status === 'string' && safeStatuses.has(root.status) ? { responseStatus: root.status } : {}),
		...(finalText ? { finalText } : {}),
		...(returnedCitationIds ? { returnedCitationIds } : {}),
		...(usage ? { usage } : {}),
		...(outputItemTypes.length ? { outputItemTypes } : {}),
	};
}

function redactDiagnosticText(value: string): string {
	return value
		.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
		.replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[^\s"']+/gi, '[Discord webhook URL redacted]')
		.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email redacted]')
		.replace(/(?:\+?\d[\d ().-]{7,}\d)/g, '[phone redacted]');
}
