export type AdmissionLimits = { perActor: number; perConversation: number; windowMs: number; maxKeys: number };
export type AdmissionResult = { allowed: true } | { allowed: false; reason: 'actor_rate' | 'conversation_rate' };

const DEFAULT_LIMITS: AdmissionLimits = { perActor: 6, perConversation: 60, windowMs: 60_000, maxKeys: 10_000 };

/** Per-isolate early admission guard. Global AI spend and concurrency remain enforced by D1. */
export class RequestRateLimiter {
	private readonly windows = new Map<string, { startedAt: number; count: number; expiresAt: number }>();
	constructor(
		private readonly limits: AdmissionLimits = DEFAULT_LIMITS,
		private readonly clock: () => number = Date.now,
	) {}

	admit(actorKey: string, conversationKey: string): AdmissionResult {
		const now = this.clock();
		this.prune(now);
		if (!this.take(`actor:${actorKey}`, this.limits.perActor, now)) return { allowed: false, reason: 'actor_rate' };
		if (!this.take(`conversation:${conversationKey}`, this.limits.perConversation, now))
			return { allowed: false, reason: 'conversation_rate' };
		return { allowed: true };
	}

	private take(key: string, limit: number, now: number): boolean {
		let window = this.windows.get(key);
		if (!window || window.expiresAt <= now) {
			if (this.windows.size >= this.limits.maxKeys) this.evictOldest();
			window = { startedAt: now, count: 0, expiresAt: now + this.limits.windowMs };
		}
		if (window.count >= limit) {
			this.windows.set(key, window);
			return false;
		}
		window.count++;
		this.windows.set(key, window);
		return true;
	}

	private prune(now: number) {
		for (const [key, value] of this.windows) if (value.expiresAt <= now) this.windows.delete(key);
	}

	private evictOldest() {
		let oldestKey: string | undefined,
			oldest = Number.POSITIVE_INFINITY;
		for (const [key, value] of this.windows)
			if (value.expiresAt < oldest) {
				oldest = value.expiresAt;
				oldestKey = key;
			}
		if (oldestKey) this.windows.delete(oldestKey);
	}
}

export class EventDeduplicator {
	private readonly events = new Map<string, number>();
	constructor(
		private readonly retentionMs = 30 * 24 * 60 * 60 * 1_000,
		private readonly maxEntries = 20_000,
		private readonly clock: () => number = Date.now,
	) {}
	accept(eventKey: string): boolean {
		const now = this.clock();
		for (const [key, expires] of this.events) if (expires <= now) this.events.delete(key);
		if (this.events.has(eventKey)) return false;
		if (this.events.size >= this.maxEntries) {
			const first = this.events.keys().next().value as string | undefined;
			if (first) this.events.delete(first);
		}
		this.events.set(eventKey, now + this.retentionMs);
		return true;
	}
}
