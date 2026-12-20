import { describe, expect, it } from "vitest";
import { decisionEmbed, resolveDecisionTopicCorrelation, reviewedAlternativeSubsetIsValid } from "../src/discord-events.js";
import { architecturePublicationDigest, architecturePublicationIsApproved } from "../integrations/discord/architecture-publication-approval.js";

const row = { entityType: "decision", entityId: "decision-11111111-1111-4111-8111-111111111111", aggregateRevision: 2, sourceActivityId: "22222222-2222-4222-8222-222222222222" } as any;

describe("official architecture Discord publication", () => {
	it("does not treat URL and database correlations as independent permission to duplicate", () => {
		const url = "https://discord.com/channels/1578496950393639105/1580297512810717385";
		expect(resolveDecisionTopicCorrelation(null, null)).toEqual({ action: "create", threadId: null });
		expect(resolveDecisionTopicCorrelation(url, null)).toEqual({ action: "adopt", threadId: "1580297512810717385" });
		expect(resolveDecisionTopicCorrelation(null, "1580297512810717385")).toEqual({ action: "linked", threadId: "1580297512810717385" });
		expect(resolveDecisionTopicCorrelation(url, "1580297512810717385")).toEqual({ action: "linked", threadId: "1580297512810717385" });
		expect(resolveDecisionTopicCorrelation(url, "1580297512810717386")).toEqual({ action: "blocked", threadId: null });
		expect(resolveDecisionTopicCorrelation("https://discord.com/channels/1578496950393639106/1580297512810717385", null)).toEqual({ action: "blocked", threadId: null });
	});
	it("renders only the supplied record content and omits internal identifiers", () => {
		const embed = decisionEmbed({ id: row.entityId, publicId: "D49", title: "Configuration file organization", problem: "How should configuration files be organized?", decisionClass: "B", state: "discussion", questionState: "open", conclusion: null, alternatives: [{ id: "private-alt-uuid", title: "Separate by functionality", advantages: [], disadvantages: [], tradeoffs: [] }] } as any, row);
		expect(embed.title).toBe("D49 · Configuration file organization");
		expect(embed.description).toContain("How should configuration files be organized?");
		expect(embed.description).toContain("Separate by functionality");
		expect(embed.description).not.toContain("Classification");
		expect(embed.description).not.toContain(row.entityId);
		expect(embed.description).not.toContain("Open discussion");
	});

	it("lets a closed question override its administrative discussion state and presents its conclusion", () => {
		const embed = decisionEmbed({ id: row.entityId, publicId: null, title: "A question", problem: "The official question?", decisionClass: "B", state: "discussion", questionState: "closed", conclusion: "The official conclusion.", alternatives: [{ id: "a", title: "Option A", advantages: [], disadvantages: [], tradeoffs: [] }] } as any, row);
		expect(embed.description.replaceAll("\\", "")).toContain("The official conclusion.");
		expect(embed.description).toContain("Closed");
		expect(embed.description).not.toContain("Options under consideration");
		expect(embed.description).not.toContain("Share evidence");
		expect(embed.title).toBe("A question");
	});

	it("requires a reviewer-bound digest for canonical English publication and rejects stale approval", async () => {
		const source = { id: "synthetic-1", title: "Canonical title", problem: "Canonical question?", decisionClass: "B", conclusion: null, alternatives: [{ id: "a", title: "Option A" }] };
		const sourceSha256 = await architecturePublicationDigest(source);
		const snapshot = { ...source, sourceSha256 };
		expect(architecturePublicationIsApproved(snapshot, { version: 1, decisions: { "synthetic-1": { source_sha256: sourceSha256, reviewed_by: "reviewer", reviewed_at: "2026-12-17" } } })).toBe(true);
		expect(architecturePublicationIsApproved(snapshot, { version: 1, decisions: {} })).toBe(false);
		expect(architecturePublicationIsApproved(snapshot, { version: 1, decisions: { "synthetic-1": { source_sha256: "0".repeat(64), reviewed_by: "reviewer", reviewed_at: "2026-12-17" } } })).toBe(false);
		expect(architecturePublicationIsApproved(snapshot, { version: 1, decisions: { "synthetic-1": { source_sha256: sourceSha256, reviewed_by: "reviewer", reviewed_at: "2026-99-99" } } })).toBe(false);
	});

	it("publishes an approved subset of source alternatives in source order", () => {
		const ids = ["yaml", "toml", "json"];
		expect(reviewedAlternativeSubsetIsValid([{ id: "yaml", title: "YAML" }, { id: "json", title: "JSON" }], ids)).toBe(true);
		expect(reviewedAlternativeSubsetIsValid([], ids)).toBe(true);
		expect(reviewedAlternativeSubsetIsValid([{ id: "json", title: "JSON" }, { id: "yaml", title: "YAML" }], ids)).toBe(false);
		expect(reviewedAlternativeSubsetIsValid([{ id: "yaml", title: "YAML" }, { id: "yaml", title: "Duplicate" }], ids)).toBe(false);
		expect(reviewedAlternativeSubsetIsValid([{ id: "not-official", title: "Invented" }], ids)).toBe(false);
	});
});
