// Instrumentation for the local load test only. Never deploy this entry point.
import worker from '../../src/index.ts';
const metrics = { statements: 0, rowsRead: 0, rowsWritten: 0, missingMeta: 0 };
function record(result) {
	metrics.statements++;
	if (typeof result?.meta?.rows_read !== 'number' || typeof result?.meta?.rows_written !== 'number') metrics.missingMeta++;
	metrics.rowsRead += result?.meta?.rows_read || 0;
	metrics.rowsWritten += result?.meta?.rows_written || 0;
	return result;
}
function statement(inner) {
	return {
		inner,
		bind(...args) {
			return statement(inner.bind(...args));
		},
		async first(column) {
			const result = record(await inner.all());
			const row = result.results?.[0] ?? null;
			return column ? (row?.[column] ?? null) : row;
		},
		async all() {
			return record(await inner.all());
		},
		async run() {
			return record(await inner.run());
		},
	};
}
export default {
	async fetch(request, env, ctx) {
		if (new URL(request.url).pathname === '/__local_metrics') return Response.json(metrics);
		const db = {
			prepare(sql) {
				return statement(env.rustkore_db.prepare(sql));
			},
			async batch(statements) {
				const results = await env.rustkore_db.batch(statements.map((s) => s.inner));
				results.forEach(record);
				return results;
			},
		};
		return worker.fetch(request, { ...env, rustkore_db: db }, ctx);
	},
};
