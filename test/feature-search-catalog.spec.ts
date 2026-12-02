import { describe, expect, it, vi } from "vitest";
import { createFeatureCatalogLoader } from "../public/feature-search-catalog.js";

describe("localized Roadmap catalog cache", () => {
	it("deduplicates concurrent loads and reuses the completed catalog", async () => {
		let release!: (value: string[]) => void;
		const load = vi.fn(() => new Promise<string[]>((resolve) => { release = resolve; }));
		const catalog = createFeatureCatalogLoader(load);
		const first = catalog.load("actual"), second = catalog.load("actual");
		await Promise.resolve();
		expect(load).toHaveBeenCalledTimes(1);
		release(["F01", "F02"]);
		await expect(Promise.all([first, second])).resolves.toEqual([["F01", "F02"], ["F01", "F02"]]);
		await expect(catalog.load("actual")).resolves.toEqual(["F01", "F02"]);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it("keeps scenario catalogs separate and invalidates stale in-flight results", async () => {
		let finishOld!: (value: string[]) => void;
		const load = vi.fn((scenario: string) => scenario === "actual"
			? new Promise<string[]>((resolve) => { finishOld = resolve; })
			: Promise.resolve(["demo-feature"]));
		const catalog = createFeatureCatalogLoader(load);
		const stale = catalog.load("actual");
		catalog.invalidate();
		await expect(catalog.load("demo")).resolves.toEqual(["demo-feature"]);
		finishOld(["stale-actual"]);
		await expect(stale).resolves.toEqual(["stale-actual"]);
		await expect(catalog.load("demo")).resolves.toEqual(["demo-feature"]);
		expect(load).toHaveBeenCalledTimes(2);
	});
});
