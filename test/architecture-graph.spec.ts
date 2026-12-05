import { describe, expect, it } from "vitest";
import { architectureGraphGeometry, initialArchitectureScale, inspectArchitectureGeometry, inspectRenderedArchitectureGeometry, layoutArchitectureGraph, renderArchitectureGraph, updateArchitectureMarkerScale } from "../public/architecture-graph.js";
import { orderArchitectureElements, relationshipMeaningSummary } from "../public/architecture-presentation.js";

const element = (id: string, name: string, parentId: string | null = "runtime") => ({
	id,
	name,
	parentId,
	type: "component",
	definitionState: "proposed",
	implementationState: "not_implemented",
	decisionIds: [],
});

class SvgFixtureNode {
	attributes = new Map<string, string>();
	children: SvgFixtureNode[] = [];
	listeners = new Map<string, (event: any) => void>();
	textContent = "";
	tagName: string;
	constructor(tagName: string) { this.tagName = tagName; }
	setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
	getAttribute(name: string) { return this.attributes.get(name) ?? null; }
	append(...children: SvgFixtureNode[]) { this.children.push(...children); }
	addEventListener(type: string, listener: (event: any) => void) { this.listeners.set(type, listener); }
	dispatchEvent(type: string, event: Record<string, unknown> = {}) { this.listeners.get(type)?.({ preventDefault() {}, ...event }); }
	replaceChildren(...children: SvgFixtureNode[]) { this.children = [...children]; }
	querySelectorAll(selector: string): SvgFixtureNode[] {
		const matches: SvgFixtureNode[] = [];
		const visit = (node: SvgFixtureNode) => {
			if (selector === "marker[markerUnits='userSpaceOnUse']" && node.tagName === "marker" && node.getAttribute("markerUnits") === "userSpaceOnUse") matches.push(node);
			for (const child of node.children) visit(child);
		};
		visit(this);
		return matches;
	}
}

function descendants(node: SvgFixtureNode): SvgFixtureNode[] {
	return node.children.flatMap((child) => [child, ...descendants(child)]);
}

describe("Architecture graph geometry", () => {
	it("makes each diagram relationship selectable by pointer and keyboard", async () => {
		const source = element("source", "Source");
		const target = element("target", "Target");
		const relationship = { id: "source-target", fromId: source.id, toId: target.id, kind: "operational", meaning: "Sends a bounded update" };
		const model = await layoutArchitectureGraph([source, target], [relationship]);
		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const selected: string[] = [];
			const root = new SvgFixtureNode("root");
			const rendered = renderArchitectureGraph(root as any, model, {
				selectedRelationshipId: relationship.id,
				relationshipAriaLabel: () => "Source to Target. Sends a bounded update. Select to inspect this relationship.",
				onSelectRelationship: (id) => selected.push(id),
			});
			const control = descendants(rendered.svg as any).find((node) => node.getAttribute("class") === "architecture-relationship");
			const hitTargets = descendants(rendered.svg as any).filter((node) => node.getAttribute("class") === "architecture-edge-hit");
			expect(control?.getAttribute("role")).toBe("button");
			expect(control?.getAttribute("tabindex")).toBe("0");
			expect(control?.getAttribute("aria-pressed")).toBe("true");
			expect(control?.getAttribute("aria-label")).toContain("Select to inspect");
			expect(hitTargets.length).toBeGreaterThan(0);
			expect(hitTargets.every((node) => Number(node.getAttribute("width")) >= 12 && Number(node.getAttribute("height")) >= 12)).toBe(true);
			control?.dispatchEvent("click");
			let prevented = false;
			control?.dispatchEvent("keydown", { key: "Enter", preventDefault: () => { prevented = true; } });
			expect(selected).toEqual([relationship.id, relationship.id]);
			expect(prevented).toBe(true);
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("keeps a readable initial scale without unboundedly zooming into large graphs", () => {
		expect(initialArchitectureScale("C1", 1)).toBe(1.06);
		expect(initialArchitectureScale("C2", 1)).toBe(1.02);
		expect(initialArchitectureScale("C3", 1)).toBe(1.12);
		expect(0.55 * initialArchitectureScale("C3", 0.55)).toBeCloseTo(0.78);
	});

	it("uses a localized compact caption while keeping full relationship meaning in its accessible title", async () => {
		const operator = { ...element("operator", "Player / operator", null), level: "C1", type: "person" };
		const rustkore = { ...element("rustkore", "RustKore", null), level: "C1", type: "softwareSystem" };
		const relation = {
			id: "operator-application",
			fromId: operator.id,
			toId: rustkore.id,
			kind: "operational",
			label: "operates the headless application through validated presentation inputs",
			meaning: "Player / operator → RustKore. Validated CLI input invokes semantic operations and shows the result.",
		};
		const edgeLabel = () => "opera";
		const model = await layoutArchitectureGraph([operator, rustkore], [relation], {
			level: "C1",
			relationshipEdgeLabel: edgeLabel,
			relationshipLabel: () => relation.label,
		});
		expect(model.layout.edges[0].label).toBe("opera");
		expect(model.layout.edges[0].labels[0].width).toBeLessThan(80);

		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const rendered = renderArchitectureGraph(new SvgFixtureNode("root") as any, model, {
				relationshipEdgeLabel: edgeLabel,
				relationshipLabel: () => relation.label,
				relationshipTitle: () => relation.meaning,
			});
			const nodes = descendants(rendered.svg as any);
			expect(nodes.find((node) => node.getAttribute("class") === "architecture-edge-label")?.textContent).toBe("opera");
			expect(nodes.some((node) => node.tagName === "title" && node.textContent === relation.meaning)).toBe(true);
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("renders localized endpoint names and relationship descriptions into the final SVG title", async () => {
		const operator = { ...element("operator", "Player / operator", null), level: "C1", type: "person" };
		const rustkore = { ...element("rustkore", "RustKore", null), level: "C1", type: "softwareSystem" };
		const relation = { id: "operator-cli", fromId: operator.id, toId: rustkore.id, kind: "operational", meaning: "Player / operator → RustKore. Utiliza a direção da aplicação headless/CLI." };
		const model = await layoutArchitectureGraph([operator, rustkore], [relation], { level: "C1" });
		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const root = new SvgFixtureNode("root");
			const rendered = renderArchitectureGraph(root as any, model, {
				levelLabel: "Contexto",
				visibleRelations: [relation],
				relationshipTitle: (_relation: any, from: any, to: any) => {
					const summary = relationshipMeaningSummary(relation.meaning, [from.name, "Jogador / operador"], [to.name]);
					return `${from.name === operator.name ? "Jogador / operador" : from.name} para ${to.name}. ${summary}`;
				},
			});
			const title = descendants(rendered.svg as any).find((node) => node.tagName === "title" && node.textContent.includes("Utiliza a direção"));
			expect(title?.textContent).toBe("Jogador / operador para RustKore. Utiliza a direção da aplicação headless/CLI.");
			expect(title?.textContent).not.toContain("Player / operator");
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("keeps independently identified parallel, reciprocal, cyclic, and long-labeled edges legible", async () => {
		const elements = [
			element("runtime", "Runtime container", null),
			element("scheduler", "Scheduler with a deliberately long descriptive component name"),
			element("state", "World State & Reducer"),
			element("gateway", "Session Gateway"),
			element("unused", "Isolated component"),
		];
		const relationships = [
			{ id: "scheduler-state", fromId: "scheduler", toId: "state", kind: "structural", purpose: "Uses the state reducer" },
			{ id: "scheduler-state-flow", fromId: "scheduler", toId: "state", kind: "operational", purpose: "Sends an especially long operational label that should be shortened for the diagram" },
			{ id: "state-scheduler", fromId: "state", toId: "scheduler", kind: "operational", purpose: "Returns reconciled observations" },
			{ id: "state-gateway", fromId: "state", toId: "gateway", kind: "dependency", purpose: "Reads session capability" },
			{ id: "gateway-scheduler", fromId: "gateway", toId: "scheduler", kind: "operational", purpose: "Delivers ordered facts" },
		];
		const result = await layoutArchitectureGraph(elements, relationships);
		const geometry = inspectArchitectureGeometry(result);
		expect(result.layout.edges).toHaveLength(relationships.length);
		expect(result.layout.edges.map((edge: any) => edge.id)).toEqual(relationships.map((rel) => rel.id));
		expect(geometry.nodeOverlaps).toEqual([]);
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.edgesThroughHeaders).toEqual([]);
		expect(geometry.nonOrthogonalSegments).toEqual([]);
		expect(geometry.endpointErrors).toEqual([]);
		expect(geometry.labelNodeCollisions).toEqual([]);
		expect(geometry.labelLabelCollisions).toEqual([]);
		expect(geometry.labelEdgeCollisions).toEqual([]);
		expect(geometry.outOfBoundsLabels).toEqual([]);
		expect(geometry.sharedEdgeSegments).toEqual([]);
		expect(geometry.groupPaddingViolations).toEqual([]);
		expect(geometry.groupHeaderNodeCollisions).toEqual([]);
		expect(geometry.groupBorderNodeCollisions).toEqual([]);
		expect(geometry.markerAnchorErrors).toEqual([]);
		expect(geometry.zeroLengthSegments).toEqual([]);
		expect(geometry.shortSegments).toEqual([]);
		expect(geometry.redundantTurns).toEqual([]);
		expect((result.layout.children ?? []).find((node: any) => node.id === "unused")).toBeDefined();
		const longLabel = result.layout.edges.find((edge: any) => edge.id === "scheduler-state-flow").label;
		expect(longLabel.length).toBeLessThan(30);
	});

	it("bundles same-source relationships through shared junctions and inter-group lanes", async () => {
		const elements = [
			{ ...element("application-api", "Application API"), level: "C3" },
			{ ...element("session-runtime", "Session Runtime"), level: "C3" },
			{ ...element("session-gateway", "Session Gateway"), level: "C3" },
			{ ...element("transport-protocol", "Transport & Protocol"), level: "C3" },
			{ ...element("world-state", "World State & Reducer"), level: "C3" },
			{ ...element("scheduler", "Scheduler"), level: "C3" },
			{ ...element("arbitration-execution", "Arbitration & Action Execution"), level: "C3" },
			{ ...element("observability", "Observability"), level: "C3" },
		];
		const targets = ["session-gateway", "transport-protocol", "scheduler", "arbitration-execution", "observability", "world-state"];
		const relationships = targets.map((toId, index) => ({ id: `runtime-${toId}`, fromId: "session-runtime", toId, kind: "structural", stage: index % 2 ? "shared" : "decisions", purpose: "Provides a bounded session capability" }));
		const result = await layoutArchitectureGraph(elements, relationships, { level: "C3" });
		const routes = result.layout.edges.filter((edge: any) => edge.bundleId);
		const geometry = inspectArchitectureGeometry(result);
		const appGroup = result.layout.groups.find((group: any) => group.id === "application-lifecycle");
		const communicationGroup = result.layout.groups.find((group: any) => group.id === "communication-state");
		const sharedLane = (appGroup.x + appGroup.width + communicationGroup.x) / 2;
		const gateway = result.layout.edges.find((edge: any) => edge.id === "runtime-session-gateway");
		const protocol = result.layout.edges.find((edge: any) => edge.id === "runtime-transport-protocol");
		expect(routes.map((edge: any) => edge.id)).toEqual(relationships.map((relationship) => relationship.id));
		expect(new Set(routes.map((edge: any) => edge.bundleId)).size).toBe(1);
		expect(result.layout.bundles.find((bundle: any) => bundle.id === routes[0].bundleId)?.stage).toBe("mixed");
		expect(routes.every((edge: any) => edge.points[0].x === routes[0].points[0].x && edge.points[0].y === routes[0].points[0].y)).toBe(true);
		expect(gateway.points.some((point: any) => Math.abs(point.x - sharedLane) < 0.001)).toBe(true);
		expect(protocol.points.some((point: any) => Math.abs(point.x - sharedLane) < 0.001)).toBe(true);
		expect(geometry.bundledEdgeSegments.length).toBeGreaterThan(0);
		expect(geometry.sharedEdgeSegments).toEqual([]);
		expect(geometry.edgesThroughUnrelatedGroups).toEqual([]);
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.nonOrthogonalSegments).toEqual([]);
		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const root = new SvgFixtureNode("root");
			const rendered = renderArchitectureGraph(root as any, result, { levelLabel: "Components" });
			const renderedGeometry = inspectRenderedArchitectureGeometry(result, rendered.svg as any, 1);
			expect(renderedGeometry.missingRenderedEdges).toEqual([]);
			expect(renderedGeometry.missingRenderedBundles).toEqual([]);
			expect(renderedGeometry.bundleSegmentErrors).toEqual([]);
			expect(renderedGeometry.renderedEndpointErrors).toEqual([]);
			expect(renderedGeometry.pathOrthogonalityErrors).toEqual([]);
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("keeps localized C3 branches in the gaps between responsibility groups", async () => {
		const names = new Map([
			["cli-presentation", "CLI / Apresentação"],
			["application-api", "API da aplicação"],
			["supervisor", "Supervisor"],
			["session-runtime", "Runtime da sessão"],
			["session-gateway", "Gateway de sessão"],
			["transport-protocol", "Transporte"],
			["protocol", "Protocolo"],
			["world-state", "Estado do mundo e redutor"],
			["policies-objectives", "Políticas e objetivos"],
			["scheduler", "Agendador"],
			["arbitration-execution", "Arbitragem e execução de ações"],
			["navigation", "Navegação"],
			["configuration", "Configuração"],
			["shared-resources", "Registro de recursos compartilhados"],
			["observability", "Observabilidade"],
		]);
		const elements = [...names].map(([id, name], displayOrder) => ({
			...element(id, name, "cli-container"),
			level: "C3",
			displayOrder: displayOrder * 100,
		}));
		const relationships = [
			{ id: "runtime-arbiter", fromId: "session-runtime", toId: "arbitration-execution", kind: "structural", stage: "decisions", label: "coordena a autoridade de ação" },
			{ id: "runtime-scheduler", fromId: "session-runtime", toId: "scheduler", kind: "structural", stage: "decisions", label: "coordena trabalho limitado de decisão" },
			{ id: "runtime-world", fromId: "session-runtime", toId: "world-state", kind: "structural", stage: "shared", label: "é responsável pelo estado mutável da sessão" },
		];
		const groupNames = new Map([
			["application-lifecycle", "Aplicação e ciclo de vida"],
			["communication-state", "Comunicação e estado"],
			["decision-execution", "Decisão e execução"],
			["supporting-resources", "Recursos de suporte"],
		]);
		const relationshipCaptions = new Map([
			["runtime-arbiter", "autoriza"],
			["runtime-scheduler", "coordena"],
			["runtime-world", "mantém"],
		]);
		const result = await layoutArchitectureGraph(elements, relationships, {
			level: "C3",
			groupLabel: (group: any) => groupNames.get(group.id.split(":").at(-1)) ?? group.name,
			relationshipEdgeLabel: (relationship: any) => relationshipCaptions.get(relationship.id),
		});
		const decisionBundle = result.layout.bundles.find((bundle: any) => bundle.sourceId === "session-runtime");
		const relationshipIds = relationships.map((relationship) => relationship.id).sort();
		const routes = result.layout.edges.filter((edge: any) => relationshipIds.includes(edge.id));
		const groups = new Map(result.layout.groups.map((group: any) => [group.id, group]));
		const application = groups.get("application-lifecycle") as any;
		const communication = groups.get("communication-state") as any;
		const decision = groups.get("decision-execution") as any;
		const applicationCommunicationLane = (application.x + application.width + communication.x) / 2;
		const communicationDecisionLane = (communication.x + communication.width + decision.x) / 2;
		const geometry = inspectArchitectureGeometry(result);
		const crossesVerticalLane = (points: any[], lane: number) => points.slice(1).some((point: any, index: number) => {
			const start = points[index];
			return Math.abs(start.y - point.y) < 0.001 && lane >= Math.min(start.x, point.x) - 0.001 && lane <= Math.max(start.x, point.x) + 0.001;
		});

		expect(decisionBundle).toBeDefined();
		expect([...decisionBundle.relationshipIds].sort()).toEqual(relationshipIds);
		expect(decisionBundle.stage).toBe("mixed");
		expect(decisionBundle.sharedSegmentOwners.some((segment: any) => segment.relationshipIds.length === 3)).toBe(true);
		expect(decisionBundle.sharedSegmentOwners.some((segment: any) => segment.relationshipIds.includes("runtime-scheduler") && segment.relationshipIds.includes("runtime-arbiter") && !segment.relationshipIds.includes("runtime-world"))).toBe(true);
		expect(routes.every((edge: any) => edge.bundleId === decisionBundle.id)).toBe(true);
		expect(routes.every((edge: any) => crossesVerticalLane(edge.points, applicationCommunicationLane))).toBe(true);
		for (const id of ["runtime-scheduler", "runtime-arbiter"]) {
			expect(routes.find((edge: any) => edge.id === id).points.some((point: any) => Math.abs(point.x - communicationDecisionLane) < 0.001)).toBe(true);
		}
		expect(geometry.edgesThroughUnrelatedGroups).toEqual([]);
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.nonOrthogonalSegments).toEqual([]);
	});

	it("does not highlight a shared route just because its source neighbors the selected element", async () => {
		const elements = [
			{ ...element("supervisor", "Supervisor"), level: "C3" },
			{ ...element("session-runtime", "Session Runtime"), level: "C3" },
			{ ...element("application-api", "Application API"), level: "C3" },
			{ ...element("session-gateway", "Session Gateway"), level: "C3" },
			{ ...element("transport-protocol", "Transport & Protocol"), level: "C3" },
			{ ...element("world-state", "World State & Reducer"), level: "C3" },
			{ ...element("scheduler", "Scheduler"), level: "C3" },
			{ ...element("arbitration-execution", "Arbitration & Action Execution"), level: "C3" },
			{ ...element("observability", "Observability"), level: "C3" },
		];
		const relationships = [
			{ id: "supervisor-runtime", fromId: "supervisor", toId: "session-runtime", kind: "structural", purpose: "Manages session handles" },
			{ id: "runtime-gateway", fromId: "session-runtime", toId: "session-gateway", kind: "structural", purpose: "Owns session connection" },
			{ id: "runtime-protocol", fromId: "session-runtime", toId: "transport-protocol", kind: "structural", purpose: "Owns session connection" },
			{ id: "runtime-world-state", fromId: "session-runtime", toId: "world-state", kind: "structural", purpose: "Owns session connection" },
			{ id: "runtime-scheduler", fromId: "session-runtime", toId: "scheduler", kind: "structural", purpose: "Owns session connection" },
			{ id: "runtime-arbitration", fromId: "session-runtime", toId: "arbitration-execution", kind: "structural", purpose: "Owns session connection" },
			{ id: "runtime-observability", fromId: "session-runtime", toId: "observability", kind: "structural", purpose: "Owns session connection" },
		];
		const model = await layoutArchitectureGraph(elements, relationships, { level: "C3" });
		expect(model.layout.bundles?.some((bundle: any) => bundle.sourceId === "session-runtime")).toBe(true);
		const arbitrationRoute = model.layout.edges.find((edge: any) => edge.id === "runtime-arbitration");
		const longestUniqueRoute = arbitrationRoute.renderSegments.reduce((best: any[], points: any[]) => {
			const length = (candidate: any[]) => candidate.slice(1).reduce((sum: number, point: any, index: number) => sum + Math.hypot(point.x - candidate[index].x, point.y - candidate[index].y), 0);
			return length(points) > length(best) ? points : best;
		}, arbitrationRoute.renderSegments[0]);
		expect(arbitrationRoute.labelPoints).toEqual(longestUniqueRoute);
		expect(arbitrationRoute.labelPoints).not.toEqual(arbitrationRoute.points);
		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const root = new SvgFixtureNode("root");
			const rendered = renderArchitectureGraph(root as any, model, {
				selectedId: "supervisor",
				neighbors: new Set(["session-runtime"]),
				visibleRelations: relationships,
			});
			const children = descendants(rendered.svg as any);
			const bundleClass = "architecture-edge architecture-edge-bundle";
			const sharedRoutes = children.filter((child) => child.getAttribute("class") === bundleClass);
			const relationshipPaths = children.filter((child) => child.getAttribute("class") === "architecture-edge" && child.getAttribute("data-relationship-id"));
			expect(sharedRoutes.length).toBeGreaterThan(1);
			expect(sharedRoutes.every((path) => path.getAttribute("data-related") === "false")).toBe(true);
			for (const path of relationshipPaths) {
				expect(path.getAttribute("data-related")).toBe(path.getAttribute("data-relationship-id") === "supervisor-runtime" ? "true" : "false");
			}

			const observabilityRoot = new SvgFixtureNode("root");
			const observabilityRender = renderArchitectureGraph(observabilityRoot as any, model, {
				selectedId: "observability",
				neighbors: new Set(["session-runtime"]),
				visibleRelations: relationships,
			});
			const observabilityChildren = descendants(observabilityRender.svg as any);
			const observabilitySharedRoutes = observabilityChildren.filter((child) => child.getAttribute("class") === bundleClass);
			const selectedOwners = observabilitySharedRoutes.filter((path) => path.getAttribute("data-relationship-ids")?.split(" ").includes("runtime-observability"));
			const unrelatedOwners = observabilitySharedRoutes.filter((path) => !path.getAttribute("data-relationship-ids")?.split(" ").includes("runtime-observability"));
			expect(selectedOwners.length).toBeGreaterThan(0);
			expect(unrelatedOwners.length).toBeGreaterThan(0);
			expect(selectedOwners.every((path) => path.getAttribute("data-related") === "true")).toBe(true);
			expect(unrelatedOwners.every((path) => path.getAttribute("data-related") === "false")).toBe(true);
			for (const path of observabilityChildren.filter((child) => child.getAttribute("class") === "architecture-edge" && child.getAttribute("data-relationship-id"))) {
				expect(path.getAttribute("data-related")).toBe(path.getAttribute("data-relationship-id") === "runtime-observability" ? "true" : "false");
			}
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("distributes independent vertical routes through a shared inter-group corridor", async () => {
		const names = [
			["application-api", "Application API"], ["supervisor", "Supervisor"], ["session-runtime", "Session Runtime"],
			["session-gateway", "Session Gateway"], ["transport-protocol", "Transport & Protocol"], ["world-state", "World State & Reducer"],
			["policies-objectives", "Policies & Objectives"], ["scheduler", "Scheduler"], ["arbitration-execution", "Arbitration & Action Execution"], ["navigation", "Navigation"],
			["configuration", "Configuration"], ["shared-resources", "Shared Resource Registry"], ["observability", "Observability"],
		] as const;
		const elements = names.map(([id, name], displayOrder) => ({ ...element(id, name), displayOrder, level: "C3" }));
		const relationships = [
			{ id: "world-state-scheduler", fromId: "world-state", toId: "scheduler", kind: "structural", purpose: "Supplies bounded facts" },
			{ id: "world-state-arbitration", fromId: "world-state", toId: "arbitration-execution", kind: "structural", purpose: "Supplies bounded facts" },
		];
		const { layout } = await layoutArchitectureGraph(elements, relationships, { level: "C3" });
		const communication = layout.groups.find((group: any) => group.id === "communication-state");
		const decision = layout.groups.find((group: any) => group.id === "decision-execution");
		const lowerLane = communication.x + communication.width + 8;
		const upperLane = decision.x - 8;
		const verticalRuns = layout.edges.map((edge: any) => edge.points.slice(1).flatMap((point: any, index: number) => {
			const prior = edge.points[index];
			return Math.abs(point.x - prior.x) < 0.001 && Math.abs(point.y - prior.y) >= 20 && point.x >= lowerLane && point.x <= upperLane ? [point.x] : [];
		}).filter((value: number, index: number, values: number[]) => values.indexOf(value) === index));
		expect(layout.edges.every((edge: any) => !edge.bundleId)).toBe(true);
		expect(verticalRuns.every((lanes: number[]) => lanes.length === 1)).toBe(true);
		const laneCoordinates = verticalRuns.map((lanes: number[]) => lanes[0]);
		const corridorCenter = (communication.x + communication.width + decision.x) / 2;
		expect(new Set(laneCoordinates).size).toBe(2);
		expect(laneCoordinates.every((coordinate: number) => Math.abs(coordinate - corridorCenter) <= architectureGraphGeometry.routeLaneGap)).toBe(true);
		expect(Math.abs(laneCoordinates[0] - laneCoordinates[1])).toBeGreaterThanOrEqual(architectureGraphGeometry.routeLaneGap);
		const geometry = inspectArchitectureGeometry({ layout, metrics: new Map(), elements, relationships });
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.edgesThroughUnrelatedGroups).toEqual([]);
		expect(geometry.sharedEdgeSegments).toEqual([]);
	});

	it("routes cross-row relationships through a responsibility-group corridor", async () => {
		const elements = [
			{ ...element("application-api", "Application API", "container-a"), parentName: "Runtime A", parentDisplayOrder: 0, displayOrder: 0, level: "C3" },
			{ ...element("transport-protocol", "Transport & Protocol", "container-a"), parentName: "Runtime A", parentDisplayOrder: 0, displayOrder: 1, level: "C3" },
			{ ...element("supervisor", "Supervisor", "container-b"), parentName: "Runtime B", parentDisplayOrder: 1, displayOrder: 0, level: "C3" },
			{ ...element("session-gateway", "Session Gateway", "container-b"), parentName: "Runtime B", parentDisplayOrder: 1, displayOrder: 1, level: "C3" },
			{ ...element("world-state", "World State & Reducer", "container-b"), parentName: "Runtime B", parentDisplayOrder: 1, displayOrder: 2, level: "C3" },
			{ ...element("scheduler", "Scheduler", "container-b"), parentName: "Runtime B", parentDisplayOrder: 1, displayOrder: 3, level: "C3" },
		];
		const relationships = [{ id: "cross-row", fromId: "application-api", toId: "session-gateway", kind: "structural", purpose: "Delegates a bounded request" }];
		const { layout } = await layoutArchitectureGraph(elements, relationships, { level: "C3" });
		const applicationGroup = layout.groups.find((group: any) => group.id === "container-a:application-lifecycle");
		const communicationGroup = layout.groups.find((group: any) => group.id === "container-a:communication-state");
		const expectedLane = (applicationGroup.x + applicationGroup.width + communicationGroup.x) / 2;
		const verticalLanes = layout.edges[0].points.slice(1).flatMap((point: any, index: number) => {
			const prior = layout.edges[0].points[index];
			return Math.abs(point.x - prior.x) < 0.001 && Math.abs(point.y - prior.y) >= 60 ? [point.x] : [];
		});
		expect(layout.edges[0].bundleId).toBeFalsy();
		expect(verticalLanes).toContain(expectedLane);
		const geometry = inspectArchitectureGeometry({ layout, metrics: new Map(), elements, relationships });
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.edgesThroughHeaders).toEqual([]);
		expect(geometry.edgesThroughUnrelatedGroups).toEqual([]);
	});

	it("places the operator, application, authorized server, and configuration in an intuitive C2 flow", async () => {
		const elements = [
			{ ...element("operator", "Player / operator", null), type: "person", level: "C1", displayOrder: 0 },
			{ ...element("cli-container", "RustKore Headless Application"), type: "container", level: "C2", displayOrder: 0 },
			{ ...element("authorized-game-server", "Authorized game server", null), type: "externalSystem", level: "C1", displayOrder: 0 },
			{ ...element("configuration-files", "User configuration files", "rustkore"), type: "dataStore", level: "C2", displayOrder: 0 },
		];
		const relationships = [
			{ id: "operator-application", fromId: "operator", toId: "cli-container", kind: "operational", purpose: "Operates application" },
			{ id: "application-server", fromId: "cli-container", toId: "authorized-game-server", kind: "operational", purpose: "Sends authorized traffic" },
			{ id: "server-application", fromId: "authorized-game-server", toId: "cli-container", kind: "operational", purpose: "Returns observations" },
			{ id: "runtime-config", fromId: "configuration-files", toId: "cli-container", kind: "operational", purpose: "Loads validated settings" },
		];
		const { layout } = await layoutArchitectureGraph(elements, relationships, { level: "C2" });
		const byId = new Map(layout.children.map((node: any) => [node.id, node]));
		const app = byId.get("cli-container"), operator = byId.get("operator"), server = byId.get("authorized-game-server"), config = byId.get("configuration-files");
		expect(operator.x + operator.width / 2).toBeLessThan(app.x + app.width / 2);
		expect(app.x + app.width / 2).toBeLessThan(server.x + server.width / 2);
		expect(config.x + config.width / 2).toBe(app.x + app.width / 2);
		expect(config.y).toBeGreaterThan(app.y);
		const directionalPair = layout.edges.filter((edge: any) => ["application-server", "server-application"].includes(edge.rel.id));
		expect(directionalPair.every((edge: any) => ["left", "right"].includes(edge.sourceAnchor.side) && ["left", "right"].includes(edge.targetAnchor.side))).toBe(true);
		const geometry = inspectArchitectureGeometry({ layout, metrics: new Map(), elements, relationships });
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.edgesThroughUnrelatedGroups).toEqual([]);
		expect(geometry.endpointErrors).toEqual([]);
	});

	it("keeps the final SVG layer order, marker scale, and opaque relationship labels coherent", async () => {
		const elements = [element("source", "Source"), element("target", "Target")];
		const relationships = [{ id: "source-target", fromId: "source", toId: "target", kind: "operational", label: "Sends a bounded update" }];
		const model = await layoutArchitectureGraph(elements, relationships);
		const priorDocument = (globalThis as any).document;
		(globalThis as any).document = { createElementNS: (_namespace: string, tag: string) => new SvgFixtureNode(tag) };
		try {
			const root = new SvgFixtureNode("root");
			const rendered = renderArchitectureGraph(root as any, model, { levelLabel: "Components" });
			const svg = rendered.svg as unknown as SvgFixtureNode;
			const layers = svg.children.map((child) => child.getAttribute("class"));
			expect(layers.indexOf("architecture-container-groups")).toBeLessThan(layers.indexOf("architecture-edges"));
			expect(layers.indexOf("architecture-edges")).toBeLessThan(layers.indexOf("architecture-container-captions"));
			expect(layers.indexOf("architecture-container-captions")).toBeLessThan(layers.indexOf("architecture-nodes"));
			const children = descendants(svg);
			const edgePath = children.find((child) => child.getAttribute("class") === "architecture-edge");
			expect(edgePath?.getAttribute("marker-end")).toBe("url(#architecture-arrow-operational)");
			expect(edgePath?.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
			expect(children.filter((child) => child.getAttribute("class") === "architecture-edge-label-bg")).toHaveLength(model.layout.edges.filter((edge: any) => edge.labels.length).length);
			const markers = svg.querySelectorAll("marker[markerUnits='userSpaceOnUse']");
			expect(markers).toHaveLength(3);
			for (const scale of [0.77, 1, 1.5, 2, 2.5]) {
				const markerSize = updateArchitectureMarkerScale(svg as any, scale);
				expect(markerSize * scale).toBeCloseTo(architectureGraphGeometry.markerPixels, 6);
				expect(Number(markers[0].getAttribute("markerWidth")) * scale).toBeCloseTo(architectureGraphGeometry.markerPixels, 6);
				const renderedGeometry = inspectRenderedArchitectureGeometry(model, svg as any, scale);
				expect(renderedGeometry.missingRenderedEdges).toEqual([]);
				expect(renderedGeometry.pathOrthogonalityErrors).toEqual([]);
				expect(renderedGeometry.renderedEndpointErrors).toEqual([]);
				expect(renderedGeometry.markerKindErrors).toEqual([]);
				expect(renderedGeometry.markerScaleErrors).toEqual([]);
				expect(renderedGeometry.layerOrderErrors).toBe(false);
				expect(renderedGeometry.opaqueLabelErrors).toEqual([]);
				expect(renderedGeometry.reportedEffectiveScale).toBeCloseTo(scale, 6);
			}
		} finally {
			if (priorDocument === undefined) delete (globalThis as any).document;
			else (globalThis as any).document = priorDocument;
		}
	});

	it("scales dimensions for long names without relying on fixed diagram card sizes", async () => {
		const short = element("short", "API");
		const long = element("long", "Configuration resolution and validation responsibility boundary for future formats");
		const result = await layoutArchitectureGraph([short, long], [
			{ id: "short-long", fromId: "short", toId: "long", kind: "structural", purpose: "Passes validated configuration values" },
		]);
		const dims = new Map((result.layout.children ?? []).map((node: any) => [node.id, node]));
		expect(dims.get("long").height).toBeGreaterThan(dims.get("short").height);
		expect(inspectArchitectureGeometry(result).nodeOverlaps).toEqual([]);
	});

	it("keeps a larger cyclic model routable through element and relationship changes", async () => {
		const elements = Array.from({ length: 24 }, (_, index) => ({
			...element(`component-${index}`, index === 3 ? "Configuration and dependency resolution with a deliberately long component name" : `Component ${String(index).padStart(2, "0")}`, index < 12 ? "group-a" : "group-b"),
			parentName: index < 12 ? "Runtime group A" : "Runtime group B",
		}));
		const relationships: any[] = [];
		for (let index = 0; index < elements.length - 1; index++) relationships.push({
			id: `chain-${index}`, fromId: elements[index].id, toId: elements[index + 1].id, kind: "structural",
			purpose: index === 5 ? "Carries a deliberately long relationship label to verify shortening and placement" : "Delegates bounded work",
		});
		relationships.push(
			{ id: "parallel-a", fromId: "component-2", toId: "component-9", kind: "dependency", purpose: "Provides shared configuration" },
			{ id: "parallel-b", fromId: "component-2", toId: "component-9", kind: "operational", purpose: "Publishes a bounded update" },
			{ id: "reciprocal", fromId: "component-9", toId: "component-2", kind: "operational", purpose: "Returns current observations" },
			{ id: "cycle-a", fromId: "component-23", toId: "component-1", kind: "operational", purpose: "Requests an updated plan" },
			{ id: "cycle-b", fromId: "component-8", toId: "component-0", kind: "dependency", purpose: "Shares a bounded event" },
			{ id: "hub-a", fromId: "component-4", toId: "component-18", kind: "operational", purpose: "Sends an independent event" },
			{ id: "hub-b", fromId: "component-4", toId: "component-20", kind: "operational", purpose: "Sends another independent event" },
		);
		const added = { ...element("component-added", "New component replacing a removed element", "group-b"), parentName: "Runtime group B" };
		const changedElements = [...elements.filter((item) => item.id !== "component-0"), added];
		const changedRelationships = [
			...relationships.filter((relationship) => relationship.fromId !== "component-0" && relationship.toId !== "component-0"),
			{ id: "added-link", fromId: added.id, toId: "component-1", kind: "structural", purpose: "Connects the replacement component" },
		];
		const result = await layoutArchitectureGraph(changedElements, changedRelationships);
		const geometry = inspectArchitectureGeometry(result);
		const changedNodeIds = result.layout.children.map((node: any) => node.id);
		const changedEdgeIds = result.layout.edges.map((edge: any) => edge.id);
		expect(result.layout.edges).toHaveLength(changedRelationships.length);
		expect(geometry.nodeOverlaps).toEqual([]);
		expect(geometry.nonOrthogonalSegments).toEqual([]);
		expect(geometry.edgesThroughNodes).toEqual([]);
		expect(geometry.edgesThroughHeaders).toEqual([]);
		expect(geometry.shortSegments).toEqual([]);
		expect(geometry.endpointErrors).toEqual([]);
		expect(geometry.labelNodeCollisions).toEqual([]);
		expect(geometry.labelLabelCollisions).toEqual([]);
		expect(geometry.labelEdgeCollisions).toEqual([]);
		expect(geometry.outOfBoundsLabels).toEqual([]);
		// Dense cyclic graphs can need short shared junctions. Long shared runs make independent edges indistinguishable.
		expect(geometry.sharedEdgeSegments.every(([, , length]: [string, string, number]) => length <= 24)).toBe(true);
		expect(changedNodeIds).toContain(added.id);
		expect(changedNodeIds).not.toContain("component-0");
		expect(changedNodeIds).toHaveLength(elements.length);
		expect(changedEdgeIds).toContain("added-link");
		expect(changedEdgeIds).not.toContain("chain-0");
		expect(changedEdgeIds).not.toContain("cycle-b");
		expect(changedEdgeIds).toEqual(changedRelationships.map((relationship) => relationship.id));
	}, 20_000);

	it("uses one canonical order for the C3 tree and diagram and keeps positions across relationship filters", async () => {
		const elements = [
			{ ...element("scheduler", "Scheduler"), level: "C3", displayOrder: 2 },
			{ ...element("application-api", "Application API"), level: "C3", displayOrder: 1 },
			{ ...element("navigation", "Navigation"), level: "C3", displayOrder: 1 },
			{ ...element("session-runtime", "Session Runtime"), level: "C3", displayOrder: 3 },
			{ ...element("policies-objectives", "Policies & Objectives"), level: "C3", displayOrder: 1 },
		];
		const relationships = [
			{ id: "runtime-scheduler", fromId: "session-runtime", toId: "scheduler", kind: "structural", purpose: "Runs bounded work" },
			{ id: "navigation-scheduler", fromId: "navigation", toId: "scheduler", kind: "operational", purpose: "Requests a plan" },
		];
		const orderedIds = orderArchitectureElements(elements, "C3").map((item) => item.id);
		const all = await layoutArchitectureGraph(elements, relationships, { level: "C3" });
		const filtered = await layoutArchitectureGraph(elements, relationships.filter((relationship) => relationship.kind === "structural"), { level: "C3" });
		const positions = (model: any) => new Map(model.layout.children.map((node: any) => [node.id, [node.x, node.y, node.width, node.height]]));
		expect(all.layout.children.map((node: any) => node.id)).toEqual(orderedIds);
		expect(positions(filtered)).toEqual(positions(all));
		const app = all.layout.children.find((node: any) => node.id === "application-api");
		const runtime = all.layout.children.find((node: any) => node.id === "session-runtime");
		const scheduler = all.layout.children.find((node: any) => node.id === "scheduler");
		expect(app.x).toBeLessThan(scheduler.x);
		expect(app.y).toBeLessThan(runtime.y);
		expect(runtime.x).toBe(app.x);
	});

	it("keeps the separated Transport and Protocol adjacent in the shared C3 order", async () => {
		const elements = [
			{ ...element("world-state", "World State & Reducer"), level: "C3", displayOrder: 600 },
			{ ...element("protocol", "Protocol"), level: "C3", displayOrder: 550 },
			{ ...element("transport-protocol", "Transport"), level: "C3", displayOrder: 500 },
			{ ...element("session-gateway", "Session Gateway"), level: "C3", displayOrder: 400 },
		];
		const orderedIds = orderArchitectureElements(elements, "C3").map((item) => item.id);
		const model = await layoutArchitectureGraph(elements, [], { level: "C3" });
		expect(orderedIds).toEqual(["session-gateway", "transport-protocol", "protocol", "world-state"]);
		expect(model.layout.children.map((node: any) => node.id)).toEqual(orderedIds);
	});

	it("orders C3 responsibility groups within their parent containers", async () => {
		const elements = [
			{ ...element("configuration", "Configuration", "container-b"), level: "C3", parentName: "Container B", parentDisplayOrder: 2, displayOrder: 2 },
			{ ...element("scheduler", "Scheduler", "container-b"), level: "C3", parentName: "Container B", parentDisplayOrder: 2, displayOrder: 1 },
			{ ...element("navigation", "Navigation", "container-a"), level: "C3", parentName: "Container A", parentDisplayOrder: 1, displayOrder: 2 },
			{ ...element("application-api", "Application API", "container-a"), level: "C3", parentName: "Container A", parentDisplayOrder: 1, displayOrder: 1 },
		];
		const orderedIds = orderArchitectureElements(elements, "C3").map((item) => item.id);
		const model = await layoutArchitectureGraph(elements, [], { level: "C3" });
		expect(orderedIds).toEqual(["application-api", "navigation", "scheduler", "configuration"]);
		expect(model.layout.children.map((node: any) => node.id)).toEqual(orderedIds);
		expect(model.layout.groups.map((group: any) => group.parentName)).toEqual(["Container A", "Container A", "Container B", "Container B"]);
	});

	it("aligns C1 and C2 group placement with their shared navigation order", async () => {
		const c1 = [
			{ ...element("game-server", "Authorized game server", null), type: "externalSystem", level: "C1" },
			{ ...element("rustkore", "RustKore", null), type: "softwareSystem", level: "C1" },
			{ ...element("operator", "Player / operator", null), type: "person", level: "C1" },
		];
		const c1Model = await layoutArchitectureGraph(c1, [], { level: "C1" });
		const c1Order = orderArchitectureElements(c1, "C1").map((item) => item.id);
		expect(c1Model.layout.children.map((node: any) => node.id)).toEqual(c1Order);
		expect(c1Model.layout.children.map((node: any) => node.x)).toEqual([...c1Model.layout.children.map((node: any) => node.x)].sort((a: number, b: number) => a - b));

		const c2 = [
			{ ...element("server", "Authorized game server", null), type: "externalSystem", level: "C1", displayOrder: 0 },
			{ ...element("config", "User configuration files", "rustkore"), type: "dataStore", level: "C2", displayOrder: 0 },
			{ ...element("cli", "RustKore Headless Application", "rustkore"), type: "container", level: "C2", displayOrder: 0 },
			{ ...element("operator", "Player / operator", null), type: "person", level: "C1", displayOrder: 0 },
		];
		const c2Model = await layoutArchitectureGraph(c2, [], { level: "C2" });
		const c2Order = orderArchitectureElements(c2, "C2").map((item) => item.id);
		const byId = new Map(c2Model.layout.children.map((node: any) => [node.id, node]));
		expect(c2Model.layout.children.map((node: any) => node.id)).toEqual(c2Order);
		expect(byId.get("operator").x + byId.get("operator").width / 2).toBeLessThan(byId.get("cli").x + byId.get("cli").width / 2);
		expect(byId.get("server").x + byId.get("server").width / 2).toBeGreaterThan(byId.get("cli").x + byId.get("cli").width / 2);
		expect(byId.get("config").x + byId.get("config").width / 2).toBe(byId.get("cli").x + byId.get("cli").width / 2);
		expect(byId.get("config").y).toBeGreaterThan(byId.get("cli").y);
	});
});
