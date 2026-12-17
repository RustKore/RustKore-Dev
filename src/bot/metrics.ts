export type BotMetric =
	| 'request_accepted'
	| 'request_rejected'
	| 'request_duplicate'
	| 'request_rate_limited'
	| 'route_deterministic'
	| 'route_knowledge'
	| 'route_inference'
	| 'route_silent'
	| 'route_out_of_scope'
	| 'budget_reserved'
	| 'budget_denied'
	| 'budget_settled'
	| 'budget_uncertain'
	| 'provider_limited'
	| 'provider_failed'
	| 'answer_rejected';

export type BotOperationalMetric =
	| { event: 'deterministic_answer'; totalMs: number }
	| {
			event: 'inference_avoided';
			reason:
				| 'out_of_scope'
				| 'no_evidence'
				| 'ambiguous'
				| 'disabled'
				| 'budget_denied'
				| 'budget_exhausted'
				| 'provider_limited'
				| 'active_user'
				| 'source_unavailable'
				| 'context_too_large';
			totalMs: number;
	  }
	| { event: 'retrieval_completed'; retrievalMs: number; evidenceCount: number; excerptChars: number }
	| { event: 'inference_reserved'; estimateNeurons: number; totalMs: number }
	| {
			event: 'inference_completed';
			inferenceMs: number;
			estimatedNeurons: number;
			actualNeurons: number;
			inputTokens: number;
			outputTokens: number;
			reasoningTokens?: number;
			totalMs: number;
	  }
	| {
			event: 'grounded_inference_completed';
			inferenceMs: number;
			reservedNeurons: number;
			actualNeurons: number | null;
			inputTokens: number;
			outputTokens: number;
			reasoningTokens?: number;
			totalMs: number;
	  }
	| { event: 'inference_uncertain'; inferenceMs: number; reservedNeurons: number; totalMs: number }
	| {
			event: 'inference_failed';
			reason: 'daily_limit' | 'temporary_limit' | 'provider_rejected' | 'provider_error' | 'invalid_response' | 'delivery_failed' | 'gateway_repository_tools_required';
			inferenceMs: number;
			reservedNeurons: number;
			totalMs: number;
	  }
	| { event: 'retrieval_empty'; retrievalMs: number; totalMs: number };

/** Emits only fixed event names and bounded numeric counters; never accepts request content or identifiers. */
export function recordBotOperationalMetric(metric: BotOperationalMetric): void {
	const safe = Object.fromEntries(
		Object.entries(metric).map(([key, value]) => [
			key,
			typeof value === 'number' ? Math.max(0, Math.min(86_400_000, Math.round(value))) : value,
		]),
	);
	console.info(JSON.stringify({ component: 'rustkore_bot', ...safe }));
}

/** Counts only fixed event names. No IDs, message text, citations, URLs, or provider bodies are accepted. */
export class BotMetrics {
	private readonly counts = new Map<BotMetric, number>();
	private readonly allowed = new Set<BotMetric>([
		'request_accepted',
		'request_rejected',
		'request_duplicate',
		'request_rate_limited',
		'route_deterministic',
		'route_knowledge',
		'route_inference',
		'route_silent',
		'route_out_of_scope',
		'budget_reserved',
		'budget_denied',
		'budget_settled',
		'budget_uncertain',
		'provider_limited',
		'provider_failed',
		'answer_rejected',
	]);
	increment(metric: BotMetric) {
		if (!this.allowed.has(metric)) return;
		this.counts.set(metric, (this.counts.get(metric) ?? 0) + 1);
	}
	snapshot(): Record<BotMetric, number> {
		return Object.fromEntries([...this.counts].sort(([left], [right]) => left.localeCompare(right))) as Record<BotMetric, number>;
	}
}
