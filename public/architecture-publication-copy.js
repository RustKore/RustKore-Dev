// Shared, source-matched translations for the public architecture questions.
// The English side is canonical; Discord rendering never reads the UI locale.
export const architectureDecisionTranslations = {
  D04: { title: ["When should the AI be evaluated?", "Quando a IA deve ser avaliada?"], question: ["When should the AI evaluate goals and policies?", "Quando a IA deve avaliar metas e políticas?"] },
  D06: { title: ["How should local and future global navigation be structured?", "Como estruturar a navegação local e a futura navegação global?"], question: ["How should local and future global navigation be structured?", "Como estruturar a navegação local e a futura navegação global?"] },
  D07: { title: ["Which navigation data, cost, and algorithms are needed?", "Quais dados, custos e algoritmos de navegação são necessários?"], question: ["Which map data, costs, and navigation algorithms are useful?", "Quais dados de mapa, custos e algoritmos de navegação são úteis?"] },
  D14: { title: ["Which text format fits modular configuration?", "Qual formato de texto atende à configuração modular?"], question: ["Which textual format best serves the agreed modular configuration direction?", "Qual formato textual atende melhor à direção modular de configuração já acordada?"] },
  D49: { title: ["What canonical files and responsibilities should users see?", "Quais arquivos canônicos e responsabilidades devem ser apresentados aos usuários?"], question: ["Which files and responsibility boundaries should be canonical?", "Quais arquivos e limites de responsabilidade devem ser canônicos?"] },
  D50: { title: ["What defaults and templates should be delivered?", "Quais padrões e modelos devem ser fornecidos?"], question: ["Which defaults and templates should ship, and how will users discover options?", "Quais padrões e modelos devem ser incluídos, e como os usuários descobrirão as opções?"] },
  D51: { title: ["How should conditions, targets, units, and language be expressed?", "Como expressar condições, alvos, unidades e linguagem?"], question: ["What grammar should represent conditions, targets, units, and language?", "Qual gramática deve representar condições, alvos, unidades e linguagem?"] },
  D52: { title: ["How should priorities and overlapping rules be resolved?", "Como resolver prioridades e regras sobrepostas?"], question: ["How should priorities, overlapping rules, and conflicts between files be resolved?", "Como resolver prioridades, regras sobrepostas e conflitos entre arquivos?"] },
  D53: { title: ["How should profiles, absence, disablement, lists, and overrides work?", "Como devem funcionar perfis, ausência, desativação, listas e substituições?"], question: ["How should users reuse profiles and represent absent, disabled, list, and override values?", "Como os usuários devem reutilizar perfis e representar valores ausentes, desativados, listas e substituições?"] },
  D54: { title: ["How should config evolve without losing preferences?", "Como evoluir a configuração sem perder preferências?"], question: ["How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?", "Como versionar, validar, diagnosticar e atualizar a configuração sem perder preferências do usuário?"] },
  D55: { title: ["Optional visual configuration", "Configuração visual opcional"], question: ["How could optional visual editing use the same configuration model?", "Como uma edição visual opcional poderia usar o mesmo modelo de configuração?"] },
  D56: { title: ["How will configuration usability be demonstrated?", "Como demonstrar a usabilidade da configuração?"], question: ["What evidence will show that configuration is genuinely user friendly?", "Quais evidências demonstrarão que a configuração é realmente fácil de usar?"] },
};

export const architectureAlternativeTranslations = {
  "D04-A1": { name: ["Fixed tick", "Tick fixo"] }, "D04-A2": { name: ["Pure events", "Somente eventos"] }, "D04-A3": { name: ["Hybrid", "Híbrido"] },
  "D06-A1": { name: ["Monolithic routine", "Rotina monolítica"] }, "D06-A2": { name: ["Separate planning and execution", "Planejamento e execução separados"] }, "D06-A3": { name: ["Universal graph framework", "Framework universal de grafos"] },
  "D07-A1": { name: ["Conventional A*", "A* convencional"] }, "D07-A2": { name: ["Precomputed connectivity", "Conectividade pré-calculada"] }, "D07-A3": { name: ["Cache or hierarchy", "Cache ou hierarquia"] }, "D07-A4": { name: ["Resource-weighted planner", "Planejador ponderado por recursos"] },
  "D14-A1": { name: ["Restricted YAML", "YAML restrito"] }, "D14-A2": { name: ["TOML", "TOML"] }, "D14-A3": { name: ["JSON", "JSON"] }, "D14-A4": { name: ["Purpose-built DSL", "Linguagem específica de domínio"] },
  "D49-A1": { name: ["File per function", "Um arquivo por função"] }, "D49-A2": { name: ["File per entity", "Um arquivo por entidade"] }, "D49-A3": { name: ["Many files per detail", "Vários arquivos por detalhe"] },
  "D50-A1": { name: ["Everything populated", "Tudo preenchido"] }, "D50-A2": { name: ["Overrides only", "Somente substituições"] }, "D50-A3": { name: ["Essentials active, advanced options commented", "Essenciais ativos, opções avançadas comentadas"] },
  "D51-A1": { name: ["Typed predicates", "Predicados tipados"] }, "D51-A2": { name: ["Text expressions", "Expressões textuais"] }, "D51-A3": { name: ["Full DSL", "DSL completa"] },
  "D52-A1": { name: ["First matching rule", "Primeira regra correspondente"] }, "D52-A2": { name: ["Explicit priority and tie-break", "Prioridade e desempate explícitos"] }, "D52-A3": { name: ["Policy arbitration", "Arbitragem de políticas"] },
  "D53-A1": { name: ["No profiles", "Sem perfis"] }, "D53-A2": { name: ["Partial profiles", "Perfis parciais"] }, "D53-A3": { name: ["Implicit inheritance", "Herança implícita"] },
  "D54-A1": { name: ["Regenerate everything", "Regenerar tudo"] }, "D54-A2": { name: ["Explicit migration/diff", "Migração/diff explícito"] }, "D54-A3": { name: ["Localized editing", "Edição localizada"] },
  "D55-A1": { name: ["Assisted text editor", "Editor de texto assistido"] }, "D55-A2": { name: ["Form per area", "Formulário por área"] }, "D55-A3": { name: ["Independent UI model", "Modelo de interface independente"] },
  "D56-A1": { name: ["Developer opinion", "Opinião de desenvolvedores"] }, "D56-A2": { name: ["Representative tasks across formats", "Tarefas representativas entre formatos"] }, "D56-A3": { name: ["Extensive usability study", "Estudo amplo de usabilidade"] },
};

export const architectureDiscussionTitles = {
  D04: "Scheduler evaluation timing",
  D06: "Navigation responsibilities",
  D07: "Navigation data and algorithms",
  D14: "Configuration format",
  D49: "Configuration file organization",
  D50: "Configuration defaults and templates",
  D51: "Configuration rule language",
  D52: "Rule precedence and conflicts",
  D53: "Profiles and value overrides",
  D54: "Configuration updates",
  D55: "Visual configuration",
  D56: "Configuration usability criterion",
};

export const architectureDiscussionQuestions = {
  D04: "What scheduler cadence or event triggers should the MVP use to evaluate goals and policies?",
  D06: "How should planning, execution, progress, and route context be organized for inter-map navigation?",
  D07: "Which map data, cost model, cache strategy, and pathfinding algorithms are needed for MVP inter-map navigation?",
  D55: "How could visual configuration use the same canonical configuration model after MVP?",
};

export function architectureDiscussionQuestion(id, sourceQuestion) {
  return architectureDiscussionQuestions[id] ?? architectureEnglishText("decision", id, "question", sourceQuestion);
}

export function architectureDiscussionTitle(id, sourceTitle) {
  const withoutDecisionPrefix = String(sourceTitle ?? "").replace(new RegExp(`^${id}\\s*[·:]\\s*`, "i"), "");
  const normalized = architectureEnglishText("decision", id, "title", withoutDecisionPrefix);
  const canonical = architectureDecisionTranslations[id]?.title?.[0];
  return canonical === normalized ? architectureDiscussionTitles[id] : normalized;
}

export function architectureEnglishText(kind, id, field, value) {
  const entry = (kind === "decision" ? architectureDecisionTranslations[id] : kind === "alternative" ? architectureAlternativeTranslations[id] : undefined)?.[field];
  const translate = (source) => {
    if (Array.isArray(entry) && entry[1] === source) return entry[0];
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      for (const [english, localized] of Object.entries(entry)) if (localized === source) return english;
    }
    return source;
  };
  return Array.isArray(value) ? value.map(translate) : translate(value);
}
