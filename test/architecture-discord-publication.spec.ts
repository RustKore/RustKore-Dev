import { describe, expect, it } from "vitest";
import { decisionEmbed, desiredDecisionForumTags, planDecisionForumTags, resolveDecisionTopicCorrelation, reviewedAlternativeSubsetIsValid } from "../src/discord-events.js";
import { architecturePublicationDigest, architecturePublicationIsApproved } from "../integrations/discord/architecture-publication-approval.js";
import { architectureThemeTagLabels } from "../integrations/discord/architecture-tags.js";

const row = { entityType: "decision", entityId: "decision-11111111-1111-4111-8111-111111111111", aggregateRevision: 2, sourceActivityId: "22222222-2222-4222-8222-222222222222" } as any;

describe("official architecture Discord publication", () => {
	it("replaces only managed theme and state tags and maps the canonical question lifecycle", () => {
		const statusTags = { pending:"p",investigating:"i",blocking:"b",resolved:"r",cancelled:"c" }, themeTags = { configuration:"cfg",quality_testing:"qa",navigation:"nav" };
		expect(desiredDecisionForumTags({questionState:"open",primaryTheme:"configuration",secondaryTheme:"quality_testing"},["manual","p","nav"],statusTags,themeTags)).toEqual(["manual","p","cfg","qa"]);
		expect(desiredDecisionForumTags({questionState:"closed",primaryTheme:"navigation",secondaryTheme:null},["manual","p","cfg"],statusTags,themeTags)).toEqual(["manual","r","nav"]);
		expect(()=>desiredDecisionForumTags({questionState:"open",primaryTheme:"gameplay",secondaryTheme:null},[],statusTags,themeTags)).toThrow("architecture_tag_not_configured");
	});
	it("leaves formal decisions outside question-only classification and state tag management", () => {
		expect(planDecisionForumTags({questionState:null,primaryTheme:null,secondaryTheme:null},["manual-tag"],{},{})).toEqual({managed:false,tagIds:["manual-tag"]});
		expect(planDecisionForumTags({questionState:"open",primaryTheme:"configuration",secondaryTheme:null},["manual-tag"],{pending:"pending-tag"},{configuration:"configuration-tag"})).toEqual({managed:true,tagIds:["manual-tag","pending-tag","configuration-tag"]});
	});
	it("keeps every managed theme label within Discord's 20-character limit", () => {
		expect(Object.values(architectureThemeTagLabels).every((label) => label.length <= 20)).toBe(true);
	});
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

	it("publishes approved unique subsets in the editorially reviewed order", () => {
		const ids = ["yaml", "toml", "json"];
		expect(reviewedAlternativeSubsetIsValid([{ id: "yaml", title: "YAML" }, { id: "json", title: "JSON" }], ids)).toBe(true);
		expect(reviewedAlternativeSubsetIsValid([], ids)).toBe(true);
		expect(reviewedAlternativeSubsetIsValid([{ id: "json", title: "JSON" }, { id: "yaml", title: "YAML" }], ids)).toBe(true);
		expect(reviewedAlternativeSubsetIsValid([{ id: "yaml", title: "YAML" }, { id: "yaml", title: "Duplicate" }], ids)).toBe(false);
		expect(reviewedAlternativeSubsetIsValid([{ id: "not-official", title: "Invented" }], ids)).toBe(false);
	});
	it("preserves only the approved Markdown subset in English and Portuguese discussions", () => {
		const snapshot = {
			id: row.entityId, publicId: "D07", title: "Navigation", problem: "Which route?", decisionClass: "B",
			state: "discussion", questionState: "open", conclusion: null, alternatives: [],
			discussion: "**Context** uses `safe_inline`.\n- First option\n* Second option\n1. Third option\n[link](https://untrusted.example) ||spoiler|| ~~strike~~ # heading > quote @everyone <@12345678901234567>\n***triple emphasis*** and ```fenced code```",
		} as any;
		const english = decisionEmbed(snapshot, row);
		const portuguese = decisionEmbed(snapshot, row, {
			locale: "pt-BR",
			content: { title: "Navegação", problem: "Qual rota?", discussion: "**Contexto** usa `safe_inline`.\n- Primeira opção\n* Segunda opção\n1. Terceira opção\n[link](https://untrusted.example) ||spoiler|| ~~strike~~ # título > citação @everyone <@12345678901234567>\n***ênfase tripla*** e ```código cercado```", conclusion: null, alternatives: [] },
		});
		for (const [embed, heading, bullet, headingText, quoteText] of [[english, "**Context**", "- First option", "heading", "quote"], [portuguese, "**Contexto**", "- Primeira opção", "título", "citação"]] as const) {
			expect(embed.description).toContain(heading);
			expect(embed.description).toContain("`safe_inline`");
			expect(embed.description).toContain(bullet);
			expect(embed.description).toContain("\\[link\\]\\(https://untrusted\\.example\\)");
			expect(embed.description).toContain("\\|\\|spoiler\\|\\|");
			expect(embed.description).toContain("\\~\\~strike\\~\\~");
			expect(embed.description).toContain(`\\# ${headingText}`);
			expect(embed.description).toContain(`\\> ${quoteText}`);
			expect(embed.description).toContain("@\u200beveryone");
			expect(embed.description).toContain("@\u200b12345678901234567");
			expect(embed.description).not.toContain("**triple emphasis**");
			expect(embed.description).not.toContain("**ênfase tripla**");
			expect(embed.description).not.toContain("```fenced code```");
			expect(embed.description).not.toContain("```código cercado```");
		}
		expect(english.description).toContain("* Second option");
		expect(english.description).toContain("1. Third option");
		expect(portuguese.description).toContain("* Segunda opção");
		expect(portuguese.description).toContain("1. Terceira opção");
	});

	it("keeps literal technical asterisks inside approved bold spans without widening Markdown", () => {
		const snapshot = {
			id: row.entityId,
			publicId: "D07",
			title: "Navigation",
			problem: "Which algorithm?",
			decisionClass: "B",
			state: "discussion",
			questionState: "open",
			conclusion: null,
			alternatives: [],
			discussion: "**A* conventional**\n**Conventional A***\n**Context** uses `yaml-format`.\n- First item\n\\*literal escaped star\\*\n**malformed * emphasis",
		} as any;
		const description = decisionEmbed(snapshot, row).description;
		const portuguese = decisionEmbed(snapshot, row, {
			locale: "pt-BR",
			content: {
				title: "Navegação",
				problem: "Qual algoritmo?",
				discussion: "**A* convencional**\n**Conventional A***\n**Context** usa `yaml-format`.\n- Primeiro item\n\\*asterisco escapado literal\\*\n**ênfase * malformada",
				conclusion: null,
				alternatives: [],
			},
		});

		expect(description).toContain("**A\\* conventional**");
		expect(description).toContain("**Conventional A\\***");
		expect(description).toContain("**Context** uses `yaml-format`\\.");
		expect(description).toContain("- First item");
		expect(description).toContain("\\*literal escaped star\\*");
		expect(description).toContain("\\*\\*malformed \\* emphasis");
		expect(description).not.toContain("**Conventional A***");
		expect(portuguese.description).toContain("**A\\* convencional**");
		expect(portuguese.description).toContain("**Conventional A\\***");
		expect(portuguese.description).toContain("**Context** usa `yaml-format`\\.");
	});
});
