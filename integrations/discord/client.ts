export const DISCORD_API_BASE = 'https://discord.com/api/v10';

export type DiscordClientOptions = {
	token: string;
	fetcher?: typeof fetch;
	timeoutMs?: number;
	maxRetries?: number;
	sleep?: (ms: number) => Promise<void>;
};

export class DiscordApiError extends Error {
	public readonly status: number;
	public readonly route: string;
	public readonly retryAfterMs?: number;
	constructor(status: number, route: string, message = `Discord API returned HTTP ${status}`, retryAfterMs?: number) {
		super(message);
		this.status = status;
		this.route = route;
		this.retryAfterMs = retryAfterMs;
		this.name = 'DiscordApiError';
	}
}

export class DiscordRequestUncertainError extends Error {
	public readonly route: string;
	public readonly status?: number;
	public readonly failure: 'network' | 'http_server' | 'invalid_json' | 'unknown';
	public readonly transportCode?: string;
	constructor(
		route: string,
		status?: number,
		failure: 'network' | 'http_server' | 'invalid_json' | 'unknown' = 'unknown',
		transportCode?: string,
	) {
		super(`The result of ${route} is uncertain; reconcile before retrying`);
		this.route = route;
		this.status = status;
		this.failure = failure;
		this.transportCode = transportCode && /^[A-Z0-9_]{1,40}$/.test(transportCode) ? transportCode : undefined;
		this.name = 'DiscordRequestUncertainError';
	}
}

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
		this.fetcher = options.fetcher ?? fetch;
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
			try {
				response = await this.fetcher(`${DISCORD_API_BASE}${route}`, {
					method,
					redirect: 'manual',
					signal: AbortSignal.timeout(this.timeoutMs),
					headers: {
						Authorization: `Bot ${this.options.token}`,
						...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
					},
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				});
			} catch (error) {
				if (retryable && attempt < this.maxRetries) {
					await this.sleep(250 * 2 ** attempt++);
					continue;
				}
				const code =
					error &&
					typeof error === 'object' &&
					'cause' in error &&
					error.cause &&
					typeof error.cause === 'object' &&
					'code' in error.cause &&
					typeof error.cause.code === 'string'
						? error.cause.code
						: undefined;
				if (!retryable) throw new DiscordRequestUncertainError(safeRoute, undefined, 'network', code);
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
			if (response.status >= 500 && !retryable) throw new DiscordRequestUncertainError(safeRoute, response.status, 'http_server');
			if (!response.ok) throw new DiscordApiError(response.status, safeRoute);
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
