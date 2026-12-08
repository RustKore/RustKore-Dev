import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './e2e',
	fullyParallel: false,
	workers: 1,
	reporter: 'list',
	timeout: 20_000,
	use: {
		baseURL: process.env.RK_ACCEPTANCE_BASE_URL ?? 'http://127.0.0.1:8798',
		browserName: 'chromium',
		viewport: { width: 1280, height: 900 },
	},
});
