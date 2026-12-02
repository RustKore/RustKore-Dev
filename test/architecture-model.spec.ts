import { describe, expect, it } from "vitest";
import architectureMigration from "../migrations/0017_architecture_workspace.sql?raw";
import protocolContentMigration from "../migrations/0019_architecture_protocol_content.sql?raw";
import contextOwnershipMigration from "../migrations/0021_architecture_context_and_ownership.sql?raw";
import { elementsAtLevel, isElementVisibleAtLevel, relationshipMeaningSummary } from "../public/architecture-presentation.js";

const elementRows = [...architectureMigration.matchAll(/INSERT INTO architecture_elements\([^\n]+\) VALUES \('([^']+)','([^']+)','([^']+)',(NULL|'[^']+')/g)];
const relationshipRows = [...architectureMigration.matchAll(/INSERT INTO architecture_relationships\([^\n]+\) VALUES \('([^']+)','([^']+)','([^']+)','([^']+)','([^']+)','([^']+)','([^']+)','([^']+)'\)/g)];
const decisionRows = [...architectureMigration.matchAll(/INSERT INTO architecture_decisions\([^\n]+\) VALUES \('([^']+)','([^']+)','([^']+)','([^']+)'/g)];
const seededElements = new Map(elementRows.map(([, id, name, kind, parent]) => [id, { name, kind, parent: parent === "NULL" ? null : parent.slice(1, -1) }]));
const seededDecisions = new Set(decisionRows.map(([, id]) => id));

describe("persistent public architecture baseline", () => {
	it("seeds unique stable element, relationship, and selected decision IDs", () => {
		for (const ids of [[...seededElements.keys()], relationshipRows.map(([, id]) => id), [...seededDecisions]]) expect(new Set(ids).size).toBe(ids.length);
		expect(seededElements.size).toBe(21); expect(relationshipRows).toHaveLength(25);
		expect([...seededDecisions]).toEqual(["D04", "D06", "D07", "D14", "D49", "D50", "D51", "D52", "D53", "D54", "D55", "D56"]);
	});

	it("keeps one shared C4 hierarchy and validates every seeded reference", () => {
		expect(new Set([...seededElements.values()].map((entry) => entry.kind))).toEqual(new Set(["softwareSystem", "person", "externalSystem", "container", "dataStore", "component"]));
		for (const [id, item] of seededElements) if (item.parent) expect(seededElements.has(item.parent), `${id} parent ${item.parent}`).toBe(true);
		for (const [, id, from, to, kind, stage, purpose, meaning] of relationshipRows) {
			expect(seededElements.has(from), `${id} source`).toBe(true); expect(seededElements.has(to), `${id} target`).toBe(true);
			expect(["structural", "operational", "contract", "dependency"]).toContain(kind); expect(["external", "facts", "decisions", "shared"]).toContain(stage);
			expect(purpose.length).toBeGreaterThan(3); expect(meaning.includes("→") || meaning.includes("↔")).toBe(true);
		}
		for (const [, decisionId, , , ,] of decisionRows) expect(seededDecisions.has(decisionId)).toBe(true);
		for (const match of architectureMigration.matchAll(/INSERT INTO architecture_decision_elements\(decision_id,element_id\) VALUES \('([^']+)','([^']+)'\)/g)) {
			expect(seededDecisions.has(match[1])).toBe(true); expect(seededElements.has(match[2])).toBe(true);
		}
		for (const match of architectureMigration.matchAll(/INSERT INTO architecture_decision_links\(decision_id,related_decision_id,relation\) VALUES \('([^']+)','([^']+)','([^']+)'\)/g)) {
			expect(seededDecisions.has(match[1])).toBe(true); expect(seededDecisions.has(match[2])).toBe(true);
		}
	});

	it("preserves the Scheduler, Configuration, and Navigation discussion paths", () => {
		expect(architectureMigration).toContain("'D04-A1','D04','Fixed tick'");
		expect(architectureMigration).toContain("'D04-A2','D04','Pure events'");
		expect(architectureMigration).toContain("'D04-A3','D04','Hybrid'");
		expect(architectureMigration).toContain("'D14-A1','D14','Restricted YAML'");
		expect(architectureMigration).toContain("'D14-A2','D14','TOML'");
		for (const id of ["D49", "D50", "D51", "D52", "D53", "D54", "D55", "D56"]) expect(architectureMigration).toContain(`'D14','${id}','related'`);
		expect(architectureMigration).toContain("'D06','D07','related'");
		expect(architectureMigration).toContain("'D07','D06','related'");
	});

	it("keeps the protocol architecture update public while excluding private decision payloads", () => {
		expect(protocolContentMigration).toContain("'Protocol','component'");
		expect(protocolContentMigration).toContain("'runtime-transport'");
		expect(protocolContentMigration).not.toMatch(/INSERT(?: OR IGNORE)? INTO architecture_decisions/i);
		expect(protocolContentMigration).not.toMatch(/INSERT(?: OR IGNORE)? INTO architecture_alternatives/i);
		expect(protocolContentMigration).not.toMatch(/INSERT(?: OR IGNORE)? INTO architecture_decision_(?:elements|links)/i);
	});

	it("reframes C2 without asserting physical topology and retains prior identities for archival", () => {
		expect(contextOwnershipMigration).toContain("'RustKore Headless Application'");
		expect(contextOwnershipMigration).toContain("does not decide process, thread, service, or crate topology");
		expect(contextOwnershipMigration).toContain("'cli-presentation','CLI / Presentation','component','cli-container'");
		expect(contextOwnershipMigration).toContain("WHERE id IN ('runtime-container','resource-store','observability-output')");
		expect(contextOwnershipMigration).toContain("'runtime-resources','runtime-diagnostics','telemetry-output'");
		expect(contextOwnershipMigration).toContain("'seed-model-0021','model','architecture'");
	});

	it("includes the operator and authorized server in C2 while deriving C4 levels from shared elements", () => {
		const model = [
			{ id: "rustkore", level: "C1", type: "softwareSystem" },
			{ id: "operator", level: "C1", type: "person" },
			{ id: "server", level: "C1", type: "externalSystem" },
			{ id: "app", level: "C2", type: "container" },
			{ id: "configuration", level: "C2", type: "dataStore" },
			{ id: "api", level: "C3", type: "component" },
		];
		expect(elementsAtLevel(model, "C1").map((item) => item.id)).toEqual(["rustkore", "operator", "server"]);
		expect(elementsAtLevel(model, "C2").map((item) => item.id)).toEqual(["operator", "server", "app", "configuration"]);
		expect(elementsAtLevel(model, "C3").map((item) => item.id)).toEqual(["api"]);
		expect(isElementVisibleAtLevel(model[1], "C2")).toBe(true);
	});

	it("removes a duplicated canonical endpoint prefix from localized relationship descriptions", () => {
		const summary = relationshipMeaningSummary(
			"Player / operator → RustKore. Utiliza a direção da aplicação headless/CLI.",
			["Player / operator", "Jogador / operador"],
			["RustKore"],
		);
		expect(summary).toBe("Utiliza a direção da aplicação headless/CLI.");
		expect(relationshipMeaningSummary("A → Different target. Keep this description.", ["A"], ["B"])).toBe("A → Different target. Keep this description.");
		expect(relationshipMeaningSummary("Typed facts are delivered to the state owner.", ["Protocol"], ["Reducer"])).toBe("Typed facts are delivered to the state owner.");
	});
});
