import { describe, expect, it } from "vitest";
import { decisionAccess } from "../public/architecture-decision-access.js";

describe("architecture decision UI permissions", () => {
	it("honors the server-reported authorship flag without a raw collaborator ID", () => {
		const served = { id: "synthetic-served-decision", status: "discussion", visibility: "public", isAuthor: true };
		expect(decisionAccess(served, { collaborate: true }, null).canEdit).toBe(true);
		expect(decisionAccess({ ...served, isAuthor: false }, { collaborate: true }, null).canEdit).toBe(false);
	});

	it("limits proposal editing to its author or an authorized reviewer", () => {
		const discussion = { id: "synthetic-public-decision", status: "discussion", visibility: "public", author_id: "author-1" };
		expect(decisionAccess(discussion, { collaborate: true }, "author-1").canEdit).toBe(true);
		expect(decisionAccess(discussion, { collaborate: true }, "other-1").canEdit).toBe(false);
		expect(decisionAccess(discussion, { collaborate: true, review: true }, "other-1").canEdit).toBe(true);
	});

	it("keeps private draft controls with its author and authorized reviewers", () => {
		const draft = { id: "synthetic-private-decision", status: "draft", visibility: "private", author_id: "author-1" };
		expect(decisionAccess(draft, { collaborate: true }, "author-1")).toMatchObject({ canEdit: true, canReviewPrivateDraft: true });
		expect(decisionAccess(draft, { collaborate: true }, "other-1")).toMatchObject({ canEdit: false, canReviewPrivateDraft: false });
		expect(decisionAccess(draft, { collaborate: true, review: true }, "reviewer-1")).toMatchObject({ canEdit: true, canReviewPrivateDraft: true });
	});

	it("offers only valid supersession controls for approved and superseded decisions", () => {
		const approved = { id: "synthetic-approved-decision", status: "approved", visibility: "public", author_id: "author-1" };
		expect(decisionAccess(approved, { review: true, maintain: true }, "reviewer-1")).toMatchObject({
			canResolve: true,
			reviewOutcomes: ["superseded"],
			canApply: true,
		});
		const superseded = { ...approved, status: "superseded" };
		expect(decisionAccess(superseded, { collaborate: true, review: true, maintain: true }, "author-1")).toMatchObject({
			canEdit: false,
			canResolve: false,
			reviewOutcomes: [],
			canApply: false,
		});
	});
});
