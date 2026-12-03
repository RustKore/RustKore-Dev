import { describe, expect, it } from "vitest";
import { hasUnintegratedAcceptedContributions } from "../public/guidance/context.mjs";

describe("situational contribution guidance", () => {
	it("reports only accepted contributions that the existing API does not mark integrated", () => {
		expect(hasUnintegratedAcceptedContributions([{ effectiveStatus: "accepted" }])).toBe(true);
		expect(hasUnintegratedAcceptedContributions([{ effectiveStatus: "integrated" }])).toBe(false);
		expect(hasUnintegratedAcceptedContributions([{ effectiveStatus: "pending" }])).toBe(false);
		expect(hasUnintegratedAcceptedContributions([])).toBe(false);
		expect(hasUnintegratedAcceptedContributions(null)).toBe(false);
	});
});
