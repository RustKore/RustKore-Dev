import { BOT_ADMISSION, BOT_BUDGET, BOT_MODEL_RATES, maximumInferenceNeurons, type BotAdmissionLimits, type BotModelId } from './config';
import type { ProviderUsage } from './inference';

export type D1DatabaseLike = Pick<D1Database, 'prepare' | 'batch'>;
export type LedgerErrorCode =
	'account_limited' | 'invalid_input' | 'request_timeout' | 'provider_rejected' | 'provider_uncertain' | 'usage_unavailable';
export type ReservationResult =
	| { status: 'reserved'; estimate: number }
	| { status: 'duplicate' }
	| { status: 'active_user' }
	| { status: 'uncertain_cooldown' }
	| { status: 'attempt_limit' }
	| { status: 'budget_exhausted'; used: number }
	| { status: 'provider_limited' }
	| { status: 'request_not_active' }
	| { status: 'storage_error' };

export type BudgetSnapshot = {
	dayUtc: string;
	usedNeurons: number;
	reservedNeurons: number;
	availableNeurons: number;
	providerLimited: boolean;
};
export type InteractionAdmission = 'created' | 'duplicate' | 'actor_limited' | 'global_limited' | 'storage_error';
export type UtcClock = () => Date;
export type CumulativeInferenceCaps = { maxAttempts: number; maxNeurons: number; additionalActorKeys?: string[] };
export type InferenceTokenLimits = { maxInputTokens: number; maxOutputTokens: number };

export function utcDay(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export class BotBudgetLedger {
	constructor(
		private readonly db: D1DatabaseLike,
		private readonly clock: UtcClock = () => new Date(),
	) {}

	async beginRequest(requestKey: string, actorKey: string): Promise<'created' | 'duplicate'> {
		const now = Math.floor(this.clock().getTime() / 1_000),
			day = utcDay(new Date(now * 1_000));
		const results = await this.db.batch([
			this.db
				.prepare(
					'DELETE FROM bot_request_ledger WHERE rowid IN (SELECT rowid FROM bot_request_ledger WHERE expires_at<=? ORDER BY expires_at LIMIT 16)',
				)
				.bind(now),
			this.db
				.prepare(
					`INSERT OR IGNORE INTO bot_request_ledger(request_key,attempt_no,day_utc,actor_key,record_kind,status,estimated_neurons,actual_neurons,error_code,created_at,updated_at,expires_at)
				VALUES(?,0,?,?,'request','processing',0,0,NULL,?,?,?)`,
				)
				.bind(requestKey, day, actorKey, now, now, now + BOT_BUDGET.ledgerRetentionDays * 86_400),
		]);
		return (results[1]?.meta.changes ?? 0) === 1 ? 'created' : 'duplicate';
	}

	/** Atomic daily admission limits backed by the existing receipt ledger, shared across Worker isolates. */
	async beginInteractionRequest(
		requestKey: string,
		actorKey: string,
		limits: BotAdmissionLimits = {
			dailyRequests: BOT_ADMISSION.defaultDailyRequests,
			dailyRequestsPerActor: BOT_ADMISSION.defaultDailyRequestsPerActor,
		},
	): Promise<InteractionAdmission> {
		const now = Math.floor(this.clock().getTime() / 1_000),
			day = utcDay(new Date(now * 1_000));
		try {
			const results = await this.db.batch([
				this.db
					.prepare(
						'DELETE FROM bot_request_ledger WHERE rowid IN (SELECT rowid FROM bot_request_ledger WHERE expires_at<=? ORDER BY expires_at LIMIT 16)',
					)
					.bind(now),
				this.db
					.prepare(
						`INSERT OR IGNORE INTO bot_request_ledger(request_key,attempt_no,day_utc,actor_key,record_kind,status,estimated_neurons,actual_neurons,error_code,created_at,updated_at,expires_at)
				SELECT ?,0,?,?,'request','processing',0,0,NULL,?,?,? WHERE
					(SELECT COUNT(*) FROM bot_request_ledger WHERE day_utc=? AND record_kind='request') < ? AND
					(SELECT COUNT(*) FROM bot_request_ledger WHERE day_utc=? AND actor_key=? AND record_kind='request') < ?
				ON CONFLICT(request_key,attempt_no) DO NOTHING`,
					)
					.bind(
						requestKey,
						day,
						actorKey,
						now,
						now,
						now + BOT_BUDGET.ledgerRetentionDays * 86_400,
						day,
						limits.dailyRequests,
						day,
						actorKey,
						limits.dailyRequestsPerActor,
					),
			]);
			if ((results[1]?.meta.changes ?? 0) === 1) return 'created';
			const existing = await this.db
				.prepare('SELECT 1 AS found FROM bot_request_ledger WHERE request_key=? AND attempt_no=0')
				.bind(requestKey)
				.first<{ found: number }>();
			if (existing) return 'duplicate';
			const actor = await this.db
				.prepare("SELECT COUNT(*) AS count FROM bot_request_ledger WHERE day_utc=? AND actor_key=? AND record_kind='request'")
				.bind(day, actorKey)
				.first<{ count: number }>();
			return Number(actor?.count ?? 0) >= limits.dailyRequestsPerActor ? 'actor_limited' : 'global_limited';
		} catch {
			return 'storage_error';
		}
	}

	async reserveInference(
		requestKey: string,
		actorKey: string,
		attempt: number,
		cumulativeCaps?: CumulativeInferenceCaps,
		model: BotModelId = BOT_BUDGET.modelId,
		tokenLimits: InferenceTokenLimits = BOT_BUDGET,
	): Promise<ReservationResult> {
		if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > BOT_BUDGET.maxInferencesPerRequest) return { status: 'attempt_limit' };
		if (
			cumulativeCaps &&
			(!Number.isSafeInteger(cumulativeCaps.maxAttempts) ||
				cumulativeCaps.maxAttempts < 1 ||
				!Number.isSafeInteger(cumulativeCaps.maxNeurons) ||
				cumulativeCaps.maxNeurons < 1 ||
				(cumulativeCaps.additionalActorKeys?.length ?? 0) > 3 ||
				(cumulativeCaps.additionalActorKeys ?? []).some((key) => typeof key !== 'string' || key.length < 1))
		)
			return { status: 'attempt_limit' };
		if (
			!Number.isSafeInteger(tokenLimits.maxInputTokens) ||
			tokenLimits.maxInputTokens < 1 ||
			tokenLimits.maxInputTokens > 128_000 ||
			!Number.isSafeInteger(tokenLimits.maxOutputTokens) ||
			tokenLimits.maxOutputTokens < 1 ||
			tokenLimits.maxOutputTokens > 16_000
		)
			return { status: 'attempt_limit' };
		const cumulativeActorKeys = [...new Set([actorKey, ...(cumulativeCaps?.additionalActorKeys ?? [])])];
		const cumulativeActorPlaceholders = cumulativeActorKeys.map(() => '?').join(',');
		const now = Math.floor(this.clock().getTime() / 1_000),
			day = utcDay(new Date(now * 1_000)),
			estimate = maximumInferenceNeurons(tokenLimits.maxInputTokens, tokenLimits.maxOutputTokens, model, tokenLimits),
			maxCumulativeAttempts = cumulativeCaps?.maxAttempts ?? 0,
			maxCumulativeNeurons = cumulativeCaps?.maxNeurons ?? 0;
		try {
			const result = await this.db
				.prepare(
					`INSERT INTO bot_request_ledger(request_key,attempt_no,day_utc,actor_key,record_kind,status,estimated_neurons,actual_neurons,error_code,created_at,updated_at,expires_at)
				SELECT ?,? ,?,?,'inference','reserved',?,NULL,NULL,?,?,?
				WHERE EXISTS(SELECT 1 FROM bot_request_ledger WHERE request_key=? AND attempt_no=0 AND actor_key=? AND status='processing')
				AND NOT EXISTS(SELECT 1 FROM bot_request_ledger WHERE request_key=? AND record_kind='inference' AND attempt_no>=?)
				AND (?=1 OR EXISTS(SELECT 1 FROM bot_request_ledger WHERE request_key=? AND attempt_no=? AND status IN ('settled','released')))
				AND NOT EXISTS(SELECT 1 FROM bot_request_ledger WHERE day_utc=? AND status='provider_limited')
				AND NOT EXISTS(SELECT 1 FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference' AND status='reserved')
				AND NOT EXISTS(SELECT 1 FROM bot_request_ledger
					WHERE actor_key=? AND record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable'
					AND updated_at > ? - CASE (SELECT COUNT(*) FROM bot_request_ledger
						WHERE actor_key=? AND record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable' AND updated_at > ? - 86400)
						WHEN 1 THEN 300 WHEN 2 THEN 600 WHEN 3 THEN 1200 ELSE 3600 END)
				AND COALESCE((SELECT SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE actual_neurons END)
					FROM bot_request_ledger WHERE day_utc=? AND record_kind='inference' AND status IN ('reserved','uncertain','settled','settled_over_budget')),0)+?<=?
				AND (?=0 OR (SELECT COUNT(*) FROM bot_request_ledger WHERE actor_key IN (${cumulativeActorPlaceholders}) AND record_kind='inference')<?)
				AND (?=0 OR COALESCE((SELECT SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE COALESCE(actual_neurons,0) END)
					FROM bot_request_ledger WHERE actor_key IN (${cumulativeActorPlaceholders}) AND record_kind='inference'),0)+?<=?)
				ON CONFLICT(request_key,attempt_no) DO NOTHING`,
				)
				.bind(
					requestKey,
					attempt,
					day,
					actorKey,
					estimate,
					now,
					now,
					now + BOT_BUDGET.ledgerRetentionDays * 86_400,
					requestKey,
					actorKey,
					requestKey,
					attempt,
					attempt,
					requestKey,
					attempt - 1,
					day,
					actorKey,
					actorKey,
					now,
					actorKey,
					now,
					day,
					estimate,
					BOT_BUDGET.internalDailyNeurons,
					maxCumulativeAttempts,
					...cumulativeActorKeys,
					maxCumulativeAttempts,
					maxCumulativeNeurons,
					...cumulativeActorKeys,
					estimate,
					maxCumulativeNeurons,
				)
				.run();
			if ((result.meta.changes ?? 0) === 1) return { status: 'reserved', estimate };
			return this.explainReservationDenial(requestKey, actorKey, attempt, day, model, tokenLimits);
		} catch {
			try {
				return await this.explainReservationDenial(requestKey, actorKey, attempt, day, model, tokenLimits);
			} catch {
				return { status: 'storage_error' };
			}
		}
	}

	private async explainReservationDenial(
		requestKey: string,
		actorKey: string,
		attempt: number,
		day: string,
		model: BotModelId,
		tokenLimits: InferenceTokenLimits = BOT_BUDGET,
	): Promise<ReservationResult> {
		const now = Math.floor(this.clock().getTime() / 1_000);
		const [provider, existing, active, cooldown, snapshot, request] = await Promise.all([
			this.db
				.prepare("SELECT 1 AS found FROM bot_request_ledger WHERE day_utc=? AND status='provider_limited' LIMIT 1")
				.bind(day)
				.first<{ found: number }>(),
			this.db
				.prepare('SELECT status FROM bot_request_ledger WHERE request_key=? AND attempt_no=?')
				.bind(requestKey, attempt)
				.first<{ status: string }>(),
			this.db
				.prepare("SELECT 1 AS found FROM bot_request_ledger WHERE actor_key=? AND record_kind='inference' AND status='reserved' LIMIT 1")
				.bind(actorKey)
				.first<{ found: number }>(),
			this.db
				.prepare(
					`SELECT 1 AS found FROM bot_request_ledger
					 WHERE actor_key=? AND record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable'
					 AND updated_at > ? - CASE (SELECT COUNT(*) FROM bot_request_ledger
						 WHERE actor_key=? AND record_kind='inference' AND status='uncertain' AND error_code IS NOT 'usage_unavailable' AND updated_at > ? - 86400)
						 WHEN 1 THEN 300 WHEN 2 THEN 600 WHEN 3 THEN 1200 ELSE 3600 END LIMIT 1`,
				)
				.bind(actorKey, now, actorKey, now)
				.first<{ found: number }>(),
			this.snapshot(day),
			this.db
				.prepare('SELECT actor_key,status FROM bot_request_ledger WHERE request_key=? AND attempt_no=0')
				.bind(requestKey)
				.first<{ actor_key: string; status: string }>(),
		]);
		if (provider) return { status: 'provider_limited' };
		if (existing)
			return existing.status === 'reserved' || existing.status === 'uncertain' ? { status: 'active_user' } : { status: 'attempt_limit' };
		if (active) return { status: 'active_user' };
		if (cooldown) return { status: 'uncertain_cooldown' };
		if (!request || request.actor_key !== actorKey || request.status !== 'processing') return { status: 'request_not_active' };
		if (
			snapshot.usedNeurons +
				snapshot.reservedNeurons +
				maximumInferenceNeurons(tokenLimits.maxInputTokens, tokenLimits.maxOutputTokens, model, tokenLimits) >
			BOT_BUDGET.internalDailyNeurons
		)
			return { status: 'budget_exhausted', used: snapshot.usedNeurons + snapshot.reservedNeurons };
		return { status: 'attempt_limit' };
	}

	async settle(
		requestKey: string,
		attempt: number,
		usage: ProviderUsage,
		model: BotModelId = BOT_BUDGET.modelId,
		tokenLimits: InferenceTokenLimits = BOT_BUDGET,
	): Promise<'settled' | 'over_budget' | 'uncertain' | 'not_reserved'> {
		if (
			!Number.isSafeInteger(usage.inputTokens) ||
			usage.inputTokens < 0 ||
			!Number.isSafeInteger(usage.outputTokens) ||
			usage.outputTokens < 0
		) {
			await this.markUncertain(requestKey, attempt, 'usage_unavailable');
			return 'uncertain';
		}
		const rates = BOT_MODEL_RATES[model];
		const weightedTokens = usage.inputTokens * rates.input + usage.outputTokens * rates.output;
		if (!Number.isSafeInteger(weightedTokens)) {
			await this.markUncertain(requestKey, attempt, 'usage_unavailable');
			return 'uncertain';
		}
		const actual = Math.ceil(weightedTokens / 1_000_000);
		const now = Math.floor(this.clock().getTime() / 1_000);
		const updated = await this.db
			.prepare(
				`UPDATE bot_request_ledger SET actual_neurons=?,status='settled',updated_at=?
			WHERE request_key=? AND attempt_no=? AND status='reserved'`,
			)
			.bind(actual, now, requestKey, attempt)
			.run();
		if ((updated.meta.changes ?? 0) !== 1) {
			const current = await this.db
				.prepare('SELECT status FROM bot_request_ledger WHERE request_key=? AND attempt_no=?')
				.bind(requestKey, attempt)
				.first<{ status: string }>();
			return current?.status === 'settled' || current?.status === 'settled_over_budget' ? 'settled' : 'not_reserved';
		}
		const day = await this.db
			.prepare('SELECT day_utc AS dayUtc FROM bot_request_ledger WHERE request_key=? AND attempt_no=?')
			.bind(requestKey, attempt)
			.first<{ dayUtc: string }>();
		if (!day) return 'uncertain';
		const snapshot = await this.snapshot(day.dayUtc);
		if (
			usage.inputTokens > tokenLimits.maxInputTokens ||
			usage.outputTokens > tokenLimits.maxOutputTokens ||
			actual > maximumInferenceNeurons(tokenLimits.maxInputTokens, tokenLimits.maxOutputTokens, model, tokenLimits) ||
			snapshot.usedNeurons + snapshot.reservedNeurons > BOT_BUDGET.internalDailyNeurons
		) {
			await this.db
				.prepare(
					"UPDATE bot_request_ledger SET status='settled_over_budget',error_code=NULL,updated_at=? WHERE request_key=? AND attempt_no=? AND status='settled'",
				)
				.bind(now, requestKey, attempt)
				.run();
			return 'over_budget';
		}
		return 'settled';
	}

	async release(requestKey: string, attempt: number, code: LedgerErrorCode): Promise<boolean> {
		const now = Math.floor(this.clock().getTime() / 1_000);
		const result = await this.db
			.prepare(
				"UPDATE bot_request_ledger SET status='released',error_code=?,updated_at=? WHERE request_key=? AND attempt_no=? AND status='reserved'",
			)
			.bind(code, now, requestKey, attempt)
			.run();
		return (result.meta.changes ?? 0) === 1;
	}

	async markUncertain(requestKey: string, attempt: number, code: LedgerErrorCode): Promise<boolean> {
		const now = Math.floor(this.clock().getTime() / 1_000);
		const result = await this.db
			.prepare(
				"UPDATE bot_request_ledger SET status='uncertain',error_code=?,updated_at=? WHERE request_key=? AND attempt_no=? AND status='reserved'",
			)
			.bind(code, now, requestKey, attempt)
			.run();
		return (result.meta.changes ?? 0) === 1;
	}

	async markProviderLimited(requestKey: string, attempt: number): Promise<boolean> {
		const now = Math.floor(this.clock().getTime() / 1_000);
		const result = await this.db
			.prepare(
				"UPDATE bot_request_ledger SET status='provider_limited',error_code='account_limited',updated_at=? WHERE request_key=? AND attempt_no=? AND status='reserved'",
			)
			.bind(now, requestKey, attempt)
			.run();
		return (result.meta.changes ?? 0) === 1;
	}

	async finishRequest(requestKey: string, status: 'completed' | 'rejected' | 'failed'): Promise<void> {
		const now = Math.floor(this.clock().getTime() / 1_000);
		await this.db
			.prepare("UPDATE bot_request_ledger SET status=?,updated_at=? WHERE request_key=? AND attempt_no=0 AND status='processing'")
			.bind(status, now, requestKey)
			.run();
	}

	async snapshot(day = utcDay(this.clock())): Promise<BudgetSnapshot> {
		const rows = await this.db
			.prepare(
				`SELECT
			COALESCE(SUM(CASE WHEN status IN ('reserved','uncertain') THEN estimated_neurons ELSE 0 END),0) AS reservedNeurons,
			COALESCE(SUM(CASE WHEN status IN ('settled','settled_over_budget') THEN actual_neurons ELSE 0 END),0) AS usedNeurons,
			MAX(CASE WHEN status='provider_limited' THEN 1 ELSE 0 END) AS providerLimited
			FROM bot_request_ledger WHERE day_utc=? AND record_kind='inference'`,
			)
			.bind(day)
			.first<{ reservedNeurons: number; usedNeurons: number; providerLimited: number }>();
		const reservedNeurons = Number(rows?.reservedNeurons ?? 0),
			usedNeurons = Number(rows?.usedNeurons ?? 0);
		return {
			dayUtc: day,
			usedNeurons,
			reservedNeurons,
			availableNeurons: Math.max(0, BOT_BUDGET.internalDailyNeurons - usedNeurons - reservedNeurons),
			providerLimited: rows?.providerLimited === 1,
		};
	}
}
