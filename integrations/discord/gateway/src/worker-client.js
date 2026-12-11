import { createHmac, randomUUID } from 'node:crypto';

export function signWorkerRequest(method, pathname, body, secret, nowMs = Date.now(), nonce = randomUUID()) {
	const timestamp = Math.floor(nowMs / 1000).toString();
	const bodyText = body === undefined ? '' : JSON.stringify(body);
	const signed = `rk-m4-v1\n${method.toUpperCase()}\n${pathname}\n${timestamp}\n${nonce}\n${bodyText}`;
	const signature = createHmac('sha256', secret).update(signed).digest('hex');
	return {
		bodyText,
		headers: {
			'x-rk-timestamp': timestamp,
			'x-rk-nonce': nonce,
			'x-rk-signature': signature,
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
		},
	};
}

export class WorkerClient {
	constructor({ baseUrl, secret, fetcher = fetch, timeoutMs = 5000 }) {
		this.baseUrl = new URL(baseUrl);
		if (this.baseUrl.username || this.baseUrl.password || this.baseUrl.search || this.baseUrl.hash || this.baseUrl.pathname !== '/')
			throw new Error('Worker URL must be an HTTPS origin without embedded credentials or path');
		if (this.baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(this.baseUrl.hostname))
			throw new Error('Worker URL must use HTTPS outside localhost');
		if (!secret || Buffer.byteLength(secret) < 32) throw new Error('DISCORD_SYNC_HMAC_SECRET must contain at least 32 bytes');
		this.secret = secret;
		this.fetcher = fetcher;
		this.timeoutMs = timeoutMs;
	}

	async request(pathname, body) {
		const { bodyText, headers } = signWorkerRequest('POST', pathname, body, this.secret);
		const response = await this.fetcher(new URL(pathname, this.baseUrl), {
			method: 'POST',
			redirect: 'manual',
			headers,
			...(body === undefined ? {} : { body: bodyText }),
			signal: AbortSignal.timeout(this.timeoutMs),
		});
		if (response.status >= 300 && response.status < 400) throw new Error('Worker redirects are not followed');
		const result = await response.json().catch(() => null);
		if (!response.ok || !result || typeof result.status !== 'string')
			throw new Error(`Worker request failed with HTTP ${response.status}`);
		return result;
	}

	async listTopicPage(cursor = null) {
		const result = await this.request('/api/internal/discord/comments/topics', { cursor });
		if (result.status !== 'ok' || !Array.isArray(result.topics) || !Array.isArray(result.revokedThreadIds) || !(result.nextCursor === null || /^\d{17,20}$/.test(result.nextCursor))) throw new Error('Worker returned an invalid topic allowlist page');
		if (!result.revokedThreadIds.every((threadId) => /^\d{17,20}$/.test(threadId))) throw new Error('Worker returned an invalid revoked topic list');
		return result;
	}

	async ingest(envelope) {
		const result = await this.request('/api/internal/discord/comments/events', envelope);
		if (!['accepted', 'duplicate', 'ignored'].includes(result.status)) throw new Error('Worker did not return a terminal ingestion status');
		return result;
	}

	async architectureAction(envelope) {
		const path = '/api/internal/discord/architecture/actions';
		const { bodyText, headers } = signWorkerRequest('POST', path, envelope, this.secret);
		const response = await this.fetcher(new URL(path, this.baseUrl), {
			method: 'POST', redirect: 'manual', headers, body: bodyText,
			signal: AbortSignal.timeout(this.timeoutMs),
		});
		if (response.status >= 300 && response.status < 400) throw new Error('Worker redirects are not followed');
		const result = await response.json().catch(() => null);
		if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error(`Worker returned an invalid architecture response (HTTP ${response.status})`);
		return { httpStatus: response.status, body: result };
	}

	async ingestLifecycle(envelope) {
		const result = await this.request('/api/internal/discord/comments/lifecycle', envelope);
		if (!['updated', 'deleted', 'duplicate', 'ignored', 'conflict'].includes(result.status)) throw new Error('Worker did not return a terminal lifecycle status');
		return result;
	}

	async listLifecycleMessagePage(topic, cursor = null) {
		const result = await this.request('/api/internal/discord/comments/lifecycle/links', { guildId: topic.guildId, forumChannelId: topic.forumChannelId, threadId: topic.threadId, cursor });
		if (result.status !== 'ok' || !Array.isArray(result.messages) || !result.messages.every((row) => row && /^\d{17,20}$/.test(row.messageId ?? '')) || !(result.nextCursor === null || /^\d{17,20}$/.test(result.nextCursor))) throw new Error('Worker returned an invalid lifecycle reconciliation page');
		if (result.nextCursor !== null && (!result.messages.length || result.nextCursor !== result.messages.at(-1).messageId)) throw new Error('Worker lifecycle cursor does not match its page');
		return result;
	}
}
