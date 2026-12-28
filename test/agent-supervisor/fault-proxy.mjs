import { createServer } from 'node:http';

// Loopback-only test transport. It never logs headers, bodies or credentials.
export async function faultProxy(target, fault, onFault) {
	let beats = 0;
	const server = createServer(async (request, response) => {
		try {
			const chunks = [];
			for await (const chunk of request) chunks.push(chunk);
			const body = Buffer.concat(chunks);
			const call = JSON.parse(body.toString());
			if (call.params?.name === 'heartbeat' && ++beats === 3) {
				onFault(fault);
				if (fault === 'transient' || fault === 'deny') {
					response.writeHead(fault === 'transient' ? 503 : 401, { 'content-type': 'application/json', 'retry-after': '2' });
					response.end('{}');
					return;
				}
			}
			const upstream = await fetch(target, {
				method: 'POST',
				headers: {
					authorization: request.headers.authorization,
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json',
				},
				body,
			});
			response.writeHead(upstream.status, {
				'content-type': 'application/json',
				...(upstream.headers.has('retry-after') ? { 'retry-after': upstream.headers.get('retry-after') } : {}),
			});
			response.end(await upstream.text());
		} catch {
			response.writeHead(503);
			response.end('{}');
		}
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	return { url: 'http://127.0.0.1:' + server.address().port + '/mcp', close: () => new Promise((resolve) => server.close(resolve)) };
}
