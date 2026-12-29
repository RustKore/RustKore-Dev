/** Stateless RustKore MCP client. Credentials never appear in diagnostics. */
export class McpError extends Error {
	constructor(message, { definitive = false, retryAfter = 0 } = {}) {
		super(message);
		this.definitive = definitive;
		this.retryAfter = retryAfter;
	}
}

export class McpClient {
	constructor(endpoint, token, { timeoutMs = 15000, fetchImpl = fetch } = {}) {
		const url = new URL(endpoint);
		if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
			throw new Error('MCP endpoint must use HTTPS or loopback HTTP');
		}
		if (url.username || url.password || url.search || url.hash || !token) throw new Error('Invalid MCP configuration');
		this.endpoint = url.href;
		this.token = token;
		this.timeoutMs = timeoutMs;
		this.fetch = fetchImpl;
		this.sequence = 0;
	}

	async call(name, args = {}, signal) {
		let response;
		try {
			response = await this.fetch(this.endpoint, {
				method: 'POST',
				redirect: 'error',
				headers: {
					authorization: `Bearer ${this.token}`,
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json',
				},
				body: JSON.stringify({ jsonrpc: '2.0', id: ++this.sequence, method: 'tools/call', params: { name, arguments: args } }),
				signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs),
			});
		} catch {
			throw new McpError('MCP communication failed');
		}
		const retryAfter = Math.max(0, Number(response.headers.get('retry-after')) || 0);
		if (!response.ok)
			throw new McpError(`MCP HTTP ${response.status}`, {
				definitive: [400, 401, 403].includes(response.status),
				retryAfter,
			});
		let body;
		try {
			body = await response.json();
		} catch {
			throw new McpError('Invalid MCP response');
		}
		if (body.error) throw new McpError('MCP request failed', { retryAfter: Number(body.error.data?.retryAfterSeconds) || 0 });
		if (body.result?.isError) {
			// Tool errors include authorization, invalid ownership and expired leases.
			throw new McpError('MCP tool rejected the request', { definitive: true, retryAfter });
		}
		if (!body.result?.structuredContent || typeof body.result.structuredContent !== 'object') throw new McpError('Invalid MCP tool result');
		return body.result.structuredContent;
	}
}
