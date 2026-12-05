import { describe, expect, it } from "vitest";
import { articles, byId, categories, domainLoaders, searchArticles } from "../public/guidance/catalog.mjs";
import indexHtml from "../public/index.html?raw";
import roadmapHtml from "../public/roadmap.html?raw";
import architectureHtml from "../public/architecture.html?raw";
import guidanceSource from "../public/guidance.js?raw";
import appSource from "../public/app.js?raw";
import i18nSource from "../public/i18n.js?raw";
import workerSource from "../src/index.ts?raw";

const html = [indexHtml, roadmapHtml, architectureHtml].join("\n");
const routeTargets = new Set([
	"/roadmap.html", "/architecture.html", ...[...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((match) => `/#${match[1]}`),
]);

describe("guidance catalog", () => {
	it("searches both locales, aliases, and accent-insensitive text", () => {
		expect(searchArticles("decision classes").map(item => item.id)).toContain("architecture.classes");
		expect(searchArticles("decisao").map(item => item.id)).toContain("architecture.classes");
		expect(searchArticles("pré-requisito").map(item => item.id)).toContain("tasks.dependencies");
		expect(searchArticles("prerequisite").map(item => item.id)).toContain("tasks.dependencies");
	});
	it("uses unique stable IDs, existing categories, and valid cross-references", () => {
		const ids = articles.map((article) => article.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const article of articles) {
			expect(article.id).toMatch(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/);
			expect(article.group in categories, article.id).toBe(true);
			for (const related of article.related) expect(byId.has(related), `${article.id} → ${related}`).toBe(true);
			expect(article.route.startsWith("/#") ? routeTargets.has(article.route) : routeTargets.has(article.route), `${article.id} route ${article.route}`).toBe(true);
		}
	});

	it("loads localized procedures on demand with complete EN and PT-BR fields", async () => {
		const visited = new Set<string>();
		for (const [domain, load] of Object.entries(domainLoaders)) {
			const module = await load();
			for (const [id, topic] of Object.entries(module.topics)) {
				expect(visited.has(id), `duplicate article ${id}`).toBe(false);
				visited.add(id);
				expect(byId.get(id)?.group, id).toBe(domain);
				for (const key of ["explanation", "steps", "pitfalls"] as const) {
					expect(topic[key]?.en, `${id}.${key}.en`).toBeTruthy();
					expect(topic[key]?.["pt-BR"], `${id}.${key}.pt-BR`).toBeTruthy();
				}
				expect((topic.sources || []).length, `${id} source references`).toBeGreaterThan(0);
				for (const source of topic.sources || []) {
					expect(source.href, `${id} source`).toMatch(/^https:\/\/|^#/);
				}
			}
		}
		expect([...visited].sort()).toEqual(articles.map((article) => article.id).sort());
	});

	it("keeps contextual entry points and translation keys attached to real topics", () => {
		const references = [...html.matchAll(/data-guidance-(?:open|inline)="([^"]+)"/g)].map((match) => match[1]);
		expect(references.length).toBeGreaterThan(0);
		for (const id of references) expect(byId.has(id), `missing helper topic ${id}`).toBe(true);
		for (const [key, value] of Object.entries({
			"guidance.context.tasks": "How task selection works",
			"guidance.context.pipeline": "Understand the task states",
			"guidance.context.roadmap": "How to read the Roadmap",
			"guidance.context.c4": "Understand the C4 levels",
			"guidance.context.decisions": "Participate in a decision",
			"guidance.context.credentials": "Credential safety and scopes",
			"guidance.context.admin": "Preconditions and effects",
		})) expect(i18nSource).toContain(`"${key}": "${value}"`);
		expect(guidanceSource).toContain("data-guidance-inline");
	});

	it("explains MCP and architecture classes in both locales", async () => {
		const credentials = (await domainLoaders.account()).topics["account.credentials"];
		expect(credentials.explanation.en).toContain("Model Context Protocol");
		expect(credentials.explanation["pt-BR"]).toContain("Model Context Protocol");
		const decision = (await domainLoaders.architecture()).topics["architecture.decisions"];
		for (const phrase of ["product direction", "reversible, testable contract", "experiment or data", "non-blocking question"]) expect(decision.explanation.en).toContain(phrase);
		for (const phrase of ["direção e princípios", "contrato reversível", "experimento ou dados", "não bloqueia o trabalho"]) expect(decision.explanation["pt-BR"]).toContain(phrase);
	});

	it("keeps task dependency guidance aligned with the coordinator eligibility rule", async () => {
		const eligibility = workerSource.slice(workerSource.indexOf("const taskDependenciesSatisfiedSql"), workerSource.indexOf("const taskClaimEligibleSql"));
		expect(eligibility).toContain("integrations i WHERE i.task_id=parent.id");
		expect(appSource).toContain('filter(item => item.state !== "integrated")');
		expect(i18nSource).toContain('"admin.dependenciesHelp": "A task becomes eligible when every dependency is integrated."');
		expect(i18nSource).toContain('"admin.dependenciesHelp": "Uma tarefa fica elegível quando todas as dependências são integradas."');
		const { topics } = await domainLoaders.administration();
		expect(topics["admin.operations"].steps.en[0]).toContain("until every prerequisite is integrated");
		expect(topics["admin.operations"].steps["pt-BR"][0]).toContain("cada pré-requisito seja integrado");
		const lifecycle = (await domainLoaders.collaboration()).topics["tasks.lifecycle"];
		expect(byId.get("tasks.lifecycle")?.terms).toContain("dependency");
		expect(byId.get("tasks.lifecycle")?.terms).toContain("prerequisite");
		expect(lifecycle.example.en).not.toContain("claim_task({");
		const verification = (await domainLoaders["getting-started"]()).topics["connection.verify"].example;
		expect(verification.en).toContain("status='open'");
		expect(verification["pt-BR"]).toContain("status='open'");
		expect(verification.en).not.toContain("status='available'");
		expect(verification["pt-BR"]).not.toContain("status='available'");
		expect(verification.en).not.toContain("claim_task({");
	});

	it("explains submission and reservation finalization in both locales", async () => {
		const { topics } = await domainLoaders.collaboration();
		const submission = topics["tasks.submission"];
		expect(submission.steps.en.join(" ")).toContain("confirm `submit_task` succeeded");
		expect(submission.steps.en.join(" ")).toContain("call `release_task` while the lease is active");
		expect(submission.steps["pt-BR"].join(" ")).toContain("confirme que `submit_task` teve sucesso");
		expect(submission.steps["pt-BR"].join(" ")).toContain("chame `release_task` enquanto a reserva estiver ativa");
		expect(submission.pitfalls.en.join(" ")).toContain("A final status message does not submit or release a task");
		expect(submission.pitfalls["pt-BR"].join(" ")).toContain("Uma mensagem final de status não submete nem libera uma tarefa");
	});
});
