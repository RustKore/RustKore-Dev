import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./e2e",
	testMatch: "visual-stability.spec.ts",
	fullyParallel: false,
	workers: 1,
	reporter: "list",
	timeout: 30_000,
	use: {
		baseURL: "http://rk-visual.test:8798",
		browserName: "chromium",
		viewport: { width: 1280, height: 900 },
		launchOptions: { args: ["--host-resolver-rules=MAP rk-visual.test 127.0.0.1"] },
	},
});
