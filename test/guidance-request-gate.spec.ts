import { describe, expect, it } from "vitest";
import { closeHelpForInternalRoute, createRequestGate, findGuidanceActionTarget } from "../public/guidance/request-gate.mjs";

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
	return { promise, resolve, reject };
}

function element(attributes: string[] = [], parentElement: ReturnType<typeof element> | null = null) {
	const names = new Set(attributes);
	return { parentElement, hasAttribute: (name: string) => names.has(name) };
}

describe("guidance topic request gate", () => {
	it("closes help and hands focus to an in-page destination", () => {
		const actions: string[] = [];
		const handled = closeHelpForInternalRoute(new URL("https://example.test/#tasks"), new URL("https://example.test/"), {
			close: () => actions.push("close dialog"),
			focus: destination => actions.push(`focus ${destination.hash}`),
		});
		expect(handled).toBe(true);
		expect(actions).toEqual(["close dialog", "focus #tasks"]);
	});

	it("leaves cross-page navigation to the browser", () => {
		const actions: string[] = [];
		const handled = closeHelpForInternalRoute(new URL("https://example.test/roadmap.html"), new URL("https://example.test/"), {
			close: () => actions.push("close"), focus: () => actions.push("focus"),
		});
		expect(handled).toBe(false);
		expect(actions).toEqual([]);
	});

	it("does not let an older lazy topic load replace results after navigation", async () => {
		const gate = createRequestGate();
		const delayedTopic = deferred<string>();
		const rendered: string[] = [];
		const pending = gate.run(() => delayedTopic.promise, value => rendered.push(value), () => rendered.push("error"));
		gate.invalidate(); // renderResults() invalidates the actual topic-view gate.
		delayedTopic.resolve("old topic");
		expect(await pending).toBe(false);
		expect(rendered).toEqual([]);
	});

	it("shows a current load failure and allows a later retry to render", async () => {
		const gate = createRequestGate();
		const rendered: string[] = [];
		await gate.run(() => Promise.reject(new Error("domain import failed")), value => rendered.push(String(value)), error => rendered.push(`visible error: ${(error as Error).message}`));
		await gate.run(() => Promise.resolve("topic loaded on retry"), value => rendered.push(value), () => rendered.push("error"));
		expect(rendered).toEqual(["visible error: domain import failed", "topic loaded on retry"]);
	});

	it("delegates clicks from nested content to topic retry, short-help retry, and results actions", () => {
		for (const attribute of ["data-guidance-retry", "data-guidance-hint-retry", "data-guidance-results"]) {
			const button = element([attribute]);
			const child = element([], button);
			expect(findGuidanceActionTarget(child)).toBe(button);
		}
		expect(findGuidanceActionTarget(element())).toBeNull();
	});

	it("keeps only the newest topic when a user changes subjects mid-load", async () => {
		const gate = createRequestGate();
		const slow = deferred<string>();
		const rendered: string[] = [];
		const first = gate.run(() => slow.promise, value => rendered.push(value), () => rendered.push("error"));
		await gate.run(() => Promise.resolve("new topic"), value => rendered.push(value), () => rendered.push("error"));
		slow.resolve("stale topic");
		await first;
		expect(rendered).toEqual(["new topic"]);
	});
});
