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
