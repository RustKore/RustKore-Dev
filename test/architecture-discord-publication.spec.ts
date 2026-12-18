import { describe, expect, it } from "vitest";
import { decisionEmbed } from "../src/discord-events.js";

const correlationRow = (id: string) => ({
	entityType: "decision",
	entityId: "decision-11111111-1111-4111-8111-111111111111",
	aggregateRevision: 2,
	sourceActivityId: "22222222-2222-4222-8222-222222222222",
} as any);

describe("public architecture Discord template", () => {
	it("uses the MVP YAML baseline without offering obsolete formats", () => {
		const embed = decisionEmbed({ id: "D14", title: "Qual formato de texto atende à configuração modular?", problem: "Qual formato textual é adequado?", decisionClass: "B", state: "discussion", questionState: "open", alternatives: [{ title: "TOML", advantages: [], disadvantages: [], tradeoffs: [] }] }, correlationRow("D14"));
		expect(embed.title).toBe("D14 · Configuration format");
		expect(embed.description).toContain("native YAML");
		expect(embed.description).toContain("D49–D54 and D62");
		expect(embed.description).not.toContain("TOML");
		expect(embed.description).toContain("Open discussion");
	});

	it("classifies visual configuration as Post-MVP", () => {
		const embed = decisionEmbed({ id: "D55", title: "Configuração visual opcional", problem: "Como poderia funcionar?", decisionClass: "D", state: "discussion", questionState: "open", alternatives: [] }, correlationRow("D55"));
		expect(embed.title).toBe("D55 · Visual configuration");
		expect(embed.description).toContain("How could visual configuration use the same canonical configuration model after MVP?");
		expect(embed.description).toContain("Post-MVP");
		expect(embed.description).toContain("Open discussion");
	});

	it("presents D56 as the MVP usability acceptance criterion", () => {
		const embed = decisionEmbed({ id: "D56", title: "Como demonstrar a usabilidade da configuração?", problem: "Quais evidências?", decisionClass: "A/C", state: "discussion", questionState: "open", alternatives: [] }, correlationRow("D56"));
		expect(embed.title).toBe("D56 · Configuration usability criterion");
		expect(embed.description).toContain("MVP validation criterion");
		expect(embed.description).toContain("complete routine, recovery, conflicts, and diagnostics");
		expect(embed.description).toContain("Open discussion");
	});

	it("removes stale future-global wording from the inter-map navigation question", () => {
		const embed = decisionEmbed({ id: "D06", title: "How should local and future global navigation be structured?", problem: "How should local and future global navigation be structured?", decisionClass: "B", state: "discussion", questionState: "open", alternatives: [] }, correlationRow("D06"));
		const rendered = embed.description.replaceAll("\\", "");
		expect(rendered).toContain("How should planning, execution, progress, and route context be organized for inter-map navigation?");
		expect(rendered).not.toContain("future global");
	});
});
