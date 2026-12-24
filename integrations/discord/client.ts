export const DISCORD_API_BASE = 'https://discord.com/api/v10';

export type DiscordClientOptions = {
	token: string;
	fetcher?: typeof fetch;
	timeoutMs?: number;
	maxRetries?: number;
	sleep?: (ms: number) => Promise<void>;
	executionContext?: string;
};

export type DiscordRequestDiagnostic = {
	method: string;
	durationMs: number;
	responseReceived: boolean;
	httpStatus?: number;
	signalAborted: boolean;
	executionContext: string;
	exceptions: Array<{ name: string; message: string; code?: string }>;
};

function safeDiagnosticText(value: unknown): string {
	return String(value ?? 'unknown')
		.replace(/https?:\/\/[^\s"']+/gi, '[url]')
		.replace(/(?:Bot|Bearer)\s+[^\s]+/gi, '[credential]')
		.replace(/(authorization|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
		.slice(0, 240);
}

function exceptionChain(error: unknown): DiscordRequestDiagnostic['exceptions'] {
	const chain: DiscordRequestDiagnostic['exceptions'] = [];
	let current = error;
	for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
		const item = current as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
		const entry: DiscordRequestDiagnostic['exceptions'][number] = {
			name: safeDiagnosticText(item.name ?? (current instanceof Error ? current.constructor.name : 'Error')),
			message: safeDiagnosticText(item.message ?? 'No error message'),
		};
		if (typeof item.code === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(item.code)) entry.code = item.code;
		chain.push(entry);
		current = item.cause;
	}
	if (!chain.length) chain.push({ name: typeof error, message: safeDiagnosticText(error) });
	return chain;
}

export class DiscordApiError extends Error {
	public readonly status: number;
	public readonly route: string;
	public readonly retryAfterMs?: number;
	public readonly discordCode?: number;
	constructor(status: number, route: string, message = `Discord API returned HTTP ${status}`, retryAfterMs?: number, discordCode?: number) {
		super(message);
		this.status = status;
		this.route = route;
		this.retryAfterMs = retryAfterMs;
		this.discordCode = Number.isSafeInteger(discordCode) ? discordCode : undefined;
		this.name = 'DiscordApiError';
	}
}

export class DiscordRequestUncertainError extends Error {
	public readonly route: string;
	public readonly status?: number;
	public readonly failure: 'network' | 'http_server' | 'invalid_json' | 'unknown';
	public readonly transportCode?: string;
	public readonly diagnostic?: DiscordRequestDiagnostic;
	constructor(
		route: string,
		status?: number,
		failure: 'network' | 'http_server' | 'invalid_json' | 'unknown' = 'unknown',
		transportCode?: string,
		diagnostic?: DiscordRequestDiagnostic,
	) {
		super(`The result of ${route} is uncertain; reconcile before retrying`);
		this.route = route;
		this.status = status;
		this.failure = failure;
		this.transportCode = transportCode && /^[A-Z0-9_]{1,40}$/.test(transportCode) ? transportCode : undefined;
		this.diagnostic = diagnostic;
		this.name = 'DiscordRequestUncertainError';
	}
}

// A local guard rejected the request before the transport was invoked.
export class DiscordRequestNotIssuedError extends Error {}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retrySeconds(value: unknown): number | undefined {
	if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) return undefined;
	const seconds = typeof value === 'number' ? value : Number(value);
	return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

async function rateLimitWaitMs(response: Response): Promise<number | undefined> {
	const headerSeconds = retrySeconds(response.headers.get('retry-after'));
	let seconds = headerSeconds;
	if (seconds === undefined) {
		try {
			seconds = retrySeconds(((await response.clone().json()) as { retry_after?: unknown }).retry_after);
		} catch {
			/* Invalid body is handled as missing retry metadata. */
		}
	}
	if (seconds === undefined) return undefined;
	const waitMs = seconds * 1000;
	return Number.isFinite(waitMs) && Number.isSafeInteger(Math.ceil(waitMs / 1000)) ? waitMs : undefined;
}

export class DiscordClient {
	private readonly fetcher: typeof fetch;
	private readonly timeoutMs: number;
	private readonly maxRetries: number;
	private readonly sleep: (ms: number) => Promise<void>;
	private readonly options: DiscordClientOptions;

	constructor(options: DiscordClientOptions) {
		this.options = options;
		if (!options.token.trim()) throw new TypeError('DISCORD_BOT_TOKEN is required');
		// workerd's global fetch requires the global receiver; invoking it through a stored
		// class property can otherwise throw "Illegal invocation" before any HTTP request.
		this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
		this.timeoutMs = options.timeoutMs ?? 15_000;
		this.maxRetries = options.maxRetries ?? 2;
		this.sleep = options.sleep ?? defaultSleep;
	}

	private async request<T>(method: string, route: string, body?: unknown): Promise<T> {
		const safeRoute = route.split('?')[0];
		const retryable = method === 'GET';
		let attempt = 0;
		while (true) {
			let response: Response;
			const startedAt = performance.now();
			const signal = AbortSignal.timeout(this.timeoutMs);
			try {
				response = await this.fetcher(`${DISCORD_API_BASE}${route}`, {
					method,
					redirect: 'manual',
					signal,
					headers: {
						Authorization: `Bot ${this.options.token}`,
						...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
					},
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				});
			} catch (error) {
				if (error instanceof DiscordRequestNotIssuedError) throw error;
				if (retryable && attempt < this.maxRetries) {
					await this.sleep(250 * 2 ** attempt++);
					continue;
				}
				const chain = exceptionChain(error);
				const code = chain.find((entry) => entry.code)?.code;
				if (!retryable)
					throw new DiscordRequestUncertainError(safeRoute, undefined, 'network', code, {
						method,
						durationMs: Math.round(performance.now() - startedAt),
						responseReceived: false,
						signalAborted: signal.aborted,
						executionContext: this.options.executionContext ?? 'unspecified',
						exceptions: chain,
					});
				throw new Error(`Network request to ${safeRoute} failed`, { cause: error });
			}

			if (response.status === 429) {
				const retryMs = await rateLimitWaitMs(response);
				if (attempt >= this.maxRetries) throw new DiscordApiError(429, safeRoute, undefined, retryMs);
				if (retryMs === undefined || retryMs > 120_000)
					throw new DiscordApiError(
						429,
						safeRoute,
						'Discord rate limit has no valid Retry-After value within the 120-second automatic wait bound',
						retryMs,
					);
				await this.sleep(retryMs);
				attempt++;
				continue;
			}
			if (response.status >= 500 && retryable && attempt < this.maxRetries) {
				await this.sleep(250 * 2 ** attempt++);
				continue;
			}
			if (response.status >= 500 && !retryable)
				throw new DiscordRequestUncertainError(safeRoute, response.status, 'http_server', undefined, {
					method,
					durationMs: Math.round(performance.now() - startedAt),
					responseReceived: true,
					httpStatus: response.status,
					signalAborted: signal.aborted,
					executionContext: this.options.executionContext ?? 'unspecified',
					exceptions: [],
				});
			if (!response.ok) {
				let discordCode: number | undefined;
				try {
					const payload = (await response.clone().json()) as { code?: unknown };
					if (typeof payload?.code === 'number' && Number.isSafeInteger(payload.code)) discordCode = payload.code;
				} catch {
					/* HTTP status remains authoritative when the error body is not JSON. */
				}
				throw new DiscordApiError(response.status, safeRoute, undefined, undefined, discordCode);
			}
			if (response.status === 204) return undefined as T;
			try {
				return (await response.json()) as T;
			} catch {
				if (!retryable) throw new DiscordRequestUncertainError(safeRoute, undefined, 'invalid_json');
				throw new Error(`Discord returned invalid JSON for ${safeRoute}`);
			}
		}
	}

	get<T>(route: string): Promise<T> {
		return this.request<T>('GET', route);
	}
	post<T>(route: string, body: unknown): Promise<T> {
		return this.request<T>('POST', route, body);
	}
	patch<T>(route: string, body: unknown): Promise<T> {
		return this.request<T>('PATCH', route, body);
	}
	put(route: string): Promise<void> {
		return this.request<void>('PUT', route);
	}
	delete(route: string): Promise<void> {
		return this.request<void>('DELETE', route);
	}
}
