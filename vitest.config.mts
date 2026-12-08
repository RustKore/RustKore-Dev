import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		cloudflareTest({
			remoteBindings: false,
			wrangler: { configPath: './test/wrangler.jsonc' },
		}),
	],
	test: {
		include: ['test/**/*.spec.ts'],
	},
});
