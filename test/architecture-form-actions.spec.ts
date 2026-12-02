import { describe, expect, it, vi } from "vitest";
import { bindClickWithoutEvent, bindFormSubmission } from "../public/architecture-form-actions.js";

class TestButton {
	disabled = false;
	listener?: (event?: unknown) => unknown;

	addEventListener(type: string, listener: (event?: unknown) => unknown) {
		if (type === "click") this.listener = listener;
	}

	click(event: unknown = { type: "click" }) {
		return this.listener?.(event);
	}
}

class TestForm {
	readonly button = new TestButton();
	listener?: (event: { currentTarget: TestForm; preventDefault: () => void }) => Promise<unknown>;

	querySelector(selector: string) {
		if (selector !== '[type="submit"]') throw new Error(`Unexpected selector: ${selector}`);
		return this.button;
	}

	addEventListener(type: string, listener: TestForm["listener"]) {
		if (type === "submit") this.listener = listener;
	}

	async submit() {
		const preventDefault = vi.fn();
		await this.listener?.({ currentTarget: this, preventDefault });
		return preventDefault;
	}
}

describe("Architecture form actions", () => {
	it("opens the element creation dialog without forwarding the click event", () => {
		const button = new TestButton();
		const openElementDialog = vi.fn();
		bindClickWithoutEvent(button, openElementDialog);

		button.click({ type: "click", target: button });

		expect(openElementDialog).toHaveBeenCalledOnce();
		expect(openElementDialog.mock.calls[0]).toHaveLength(0);
	});

	it.each(["element", "relationship", "decision"] as const)("re-enables a reused %s form after successful saves", async formKind => {
		const form = new TestForm();
		let saved = 0;
		bindFormSubmission(form, async event => {
			expect(event.currentTarget).toBe(form);
			expect(form.button.disabled).toBe(true);
			await Promise.resolve();
			saved += 1;
		});

		const firstSubmit = await form.submit();
		expect(firstSubmit).toHaveBeenCalledOnce();
		expect(form.button.disabled).toBe(false);
		const secondSubmit = await form.submit();
		expect(secondSubmit).toHaveBeenCalledOnce();
		expect(form.button.disabled).toBe(false);
		expect(saved).toBe(2);
		expect(formKind).toMatch(/^(element|relationship|decision)$/);
	});

	it("re-enables the submit button after a rejected save", async () => {
		const form = new TestForm();
		bindFormSubmission(form, async () => {
			throw new Error("save failed");
		});

		await expect(form.submit()).rejects.toThrow("save failed");
		expect(form.button.disabled).toBe(false);
	});
});
