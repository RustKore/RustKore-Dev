// Local test entry point only. Never deploy this fixture.
import worker from '../../src/index.ts';
const sha = 'a'.repeat(40);
export default {
	fetch(request, env, ctx) {
		const github_api = {
			async fetch(req) {
				const path = new URL(req.url).pathname;
				for (const [number, commit, user] of [
					[1, sha, 12345],
					[2, 'b'.repeat(40), 12346],
				]) {
					if (path === '/repos/RustKore/RustKore/commits/' + commit) return Response.json({ sha: commit, author: { id: user } });
					if (path === '/repos/RustKore/RustKore/pulls/' + number)
						return Response.json({
							state: 'open',
							merged: false,
							user: { id: user },
							base: { ref: 'main', repo: { id: 1472554035, full_name: 'RustKore/RustKore' } },
							head: { sha: commit },
						});
				}
				return new Response('Not found', { status: 404 });
			},
		};
		return worker.fetch(request, { ...env, github_api, GITHUB_REPOSITORY: 'RustKore/RustKore', GITHUB_REPOSITORY_ID: '1472554035' }, ctx);
	},
};
