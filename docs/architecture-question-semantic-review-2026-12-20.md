# Public architecture questions — semantic review pack (2026-12-20)

**Purpose and status.** This is a review package for the 53 public records only. It is not an approval, a source-of-truth replacement, or a publication command. The four private drafts were excluded from the query and are not named here. Every current source value and current English copy is quoted from the public D1 snapshot taken on 2026-12-20. Proposed copy is a draft for a real reviewer. No official record or Discord topic was changed.

**Editorial cleanup.** The generated Discord discussion copy omits statements that only report missing record fields (for example, that no separate motivation or closure unit is recorded) and generic prompts that merely restate a question. Those facts remain in the source snapshot and review evidence; they are not presented as technical context or architectural direction. Substantive source-backed context, recommendations, alternatives, evidence and prompts remain in the proposal. An empty discussion field is preferable to invented or repetitive filler.

**Source versions.** RustKore-DEV main at 3f47e0c93b16f9709888389074737cd278afbe41; RustKore client main at 06bd838a279fcab0bbc0d4e7c62782b4ac59e950, baseline RK-MVP-2026-12-15-r1.2 / specification v0.8.0 / SHA-256 8e97ab8b96b647cc4c853f951c537cf8088c85f59cfd489eab5fad8fb844b7aa. Source comparison rechecked 2026-12-21; the baseline labels itself a candidate.

**Publication model gap.** The current Worker copy schema accepts only title, question, discussion prompt, conclusion and alternative titles; the Discord embed renders those sections and status. It cannot retain a reviewed context, unapproved recommendation, evidence, alternative trade-offs, spec references or milestone field. The packages below include those distinctions for review, but the canonical publisher needs a separately reviewed schema/template change before they can be stored and rendered.

**Review vocabulary.** “Approved unit” is a formally approved closure unit, not an overall decision. A recommendation remains proposed unless its unit is approved. “Not recorded” means no corresponding source field exists. A horizon of “not assigned” is intentional, not a guess.

## Coverage

- Public records in snapshot: 53. Private drafts: not queried for this package. Current state: 53 open, 0 closed.
- Every record below has one current official URL and one direct existing Discord topic URL; links are preserved.
- Every proposed copy awaits review by an authorized human; no approval identity or authorization reference is fabricated.

## D01 — Recorte Prototype/MVP

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-cc385f76-e2aa-458f-8206-3057c78b1710)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584261710318145588)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Prototype / Alpha / MVP scope is explicitly described; exact feature acceptance is separate.
- **Formal units:** **scope — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D01 · scope; evidence E01 v0.5: escopo funcional aprovado; validar a correspondência dos critérios antes de cada entrega.).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:13](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L13) defines the milestone boundaries; [docs/architecture.md:15](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L15) distinguishes MVP and later scope. Neither line identifies D01 directly; this is contextual source evidence, not an explicit record mapping.

### Official record snapshot

- Source title: Recorte Prototype/MVP
- Problem: O que caracteriza Prototype, MVP e primeiro produto útil? Sem isso, escopo e aceite divergem.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Prototype and MVP scope
- **Question:** What defines the Prototype, MVP, and first useful product? Without this, scope and acceptance can diverge.
- **Discussion:** Discuss how the distinctions in this question affect scope and acceptance.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Prototype, Alpha and MVP scope
- **Question:** Which documented capabilities distinguish the Prototype, Alpha, and MVP, and what is the first useful product? Without these boundaries, scope and acceptance may diverge.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** The `scope` unit records the functional scope as approved; the mapping of acceptance criteria must still be checked before each delivery.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** The approved `scope` unit and client baseline define the Prototype as login through repeated combat, Alpha as a local hunt and recovery cycle, and MVP as inter-map and logistics flows with control modes, diagnostics and safe stopping. Which scope boundary, if any, remains unresolved in D01?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Proposed PT-BR question:** Quais capacidades documentadas distinguem Prototype, Alpha e MVP, e qual é o primeiro produto útil? Sem essas fronteiras, o escopo e os critérios de aceite podem divergir.
- **Change and rationale:** Restores the source record's consequence that unclear phase boundaries can cause scope and acceptance to diverge in both languages. Keeps D01 focused on phase scope and leaves D61's detailed acceptance criteria separate. The overall question remains open; no unit, contract, or architectural decision is changed.

## D02 — Objetivos, tarefas e ações

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-372102a2-2895-42d8-a546-9e3984e01f51)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584234020504342549)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **task-model — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D02 · task-model).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:54](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L54), [docs/feature-roadmap.md:374](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/feature-roadmap.md#L374), [docs/desktop.md:73](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L73).

### Official record snapshot

- Source title: Objetivos, tarefas e ações
- Problem: Como representar objetivos, políticas, tarefas e ações? Evitar filas opacas e duplicação de lógica.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Goals, tasks, and actions
- **Question:** How should goals, policies, tasks, and actions be represented without opaque queues or duplicated logic?
- **Discussion:** Discuss how these concepts should relate while keeping their responsibilities distinct.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Goals, tasks, and actions
- **Question:** How should goals, policies, tasks, and actions be represented without opaque queues or duplicated logic?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how these concepts should relate while keeping their responsibilities distinct.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D03 — Arbitragem e preempção

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-4ea98bb1-482b-41d3-80d9-b5be0fb82d7d)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584239054298284244)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **action-arbitration — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D03 · action-arbitration).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:54](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L54), [docs/desktop.md:73](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L73).

### Official record snapshot

- Source title: Arbitragem e preempção
- Problem: Como arbitrar conflitos, prioridade e preempção? Não perder progresso nem interferir em ações em curso.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Arbitration and preemption
- **Question:** How should conflicts, priority, and preemption be arbitrated without losing progress or interfering with actions already in progress?
- **Discussion:** Discuss how arbitration should account for priority, in-flight work, and retained progress.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Arbitration and preemption
- **Question:** How should conflicts, priority, and preemption be arbitrated without losing progress or interfering with actions already in progress?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how arbitration should account for priority, in-flight work, and retained progress.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D04 — When should the AI be evaluated?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D04)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095416357855264)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **decision-loop — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D04 · decision-loop).
- **Proven links:** C4 Policies & Objectives, Scheduler; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:54](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L54), [docs/desktop.md:73](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L73).

### Official record snapshot

- Source title: When should the AI be evaluated?
- Problem: When should the AI evaluate goals and policies?
- Motivation: Full polling spends CPU while idle; evaluating on every packet risks event storms and reentrancy.
- Recommendation (not necessarily approved): Reactive hybrid with timers and bounded work budget.
- State note: open · proposed recommendation
- Evidence: “Measure idle CPU, burst handling, p99 decision latency, and delay for urgent operations.”; “Use controlled clock, ordered input, and replayable event sequences.”
- Registered alternatives: **Fixed tick** — Predictable cadence; pays idle cost.; **Pure events** — Reactive; risks reentrancy and packet-driven storms.; **Hybrid** — Timers and event grouping; adds scheduling policy.

### Previous English Discord copy (exact snapshot)

- **Title:** When should the AI be evaluated?
- **Question:** When should the AI evaluate goals and policies?
- **Discussion:** The current proposal is a reactive hybrid with timers and a bounded work budget; the question remains open. How should this balance idle CPU cost, burst handling, and p99 decision latency? Which controlled-clock and replay tests would best provide that evidence?
- **Conclusion:** none
- **Alternatives:** Fixed tick; Pure events; Hybrid
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Quando a IA deve ser avaliada?
- **Proposed PT-BR question:** Quando a IA deve avaliar objetivos e políticas?

- **Title:** When should the AI be evaluated?
- **Question:** When should the AI evaluate goals and policies?
- **Context:** Full polling spends CPU while idle; evaluating on every packet risks event storms and reentrancy.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Reactive hybrid with timers and bounded work budget.
- **Alternatives and trade-offs:** **Fixed tick** — Predictable cadence; pays idle cost.; **Pure events** — Reactive; risks reentrancy and packet-driven storms.; **Hybrid** — Timers and event grouping; adds scheduling policy.
- **Evidence:** Measure idle CPU, burst handling, p99 decision latency, and delay for urgent operations.; Use controlled clock, ordered input, and replayable event sequences.
- **Discussion prompt:** The current proposal is a reactive hybrid with timers and a bounded work budget; the question remains open. How should this balance idle CPU cost, burst handling, and p99 decision latency? Which controlled-clock and replay tests would best provide that evidence?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D05 — Evidência, retry e cancelamento

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-ac401eb9-287a-4f2f-9009-86cf5d5e03ed)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584247861028069618)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **operation-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D05 · operation-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:56](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L56), [docs/desktop.md:48](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L48), [docs/desktop.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L74), [docs/desktop.md:118](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L118).

### Official record snapshot

- Source title: Evidência, retry e cancelamento
- Problem: Qual o contrato de evidência, retry e cancelamento? Ack não equivale a efeito.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Evidence, retries, and cancellation
- **Question:** What is the contract for evidence, retries, and cancellation? An acknowledgement is not the same as an effect.
- **Discussion:** Discuss how evidence should distinguish an acknowledged request from a confirmed effect.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Evidence, retries, and cancellation
- **Question:** What is the contract for evidence, retries, and cancellation? An acknowledgement is not the same as an effect.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how evidence should distinguish an acknowledged request from a confirmed effect.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D06 — How should local and future global navigation be structured?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D06)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095419235278879)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **global-navigation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D06 · global-navigation); **navigation-contract — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D06 · navigation-contract).
- **Proven links:** C4 Navigation; direct work links none; task contract requirements none; related public decisions D07 (related).
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: How should local and future global navigation be structured?
- Problem: How should local and future global navigation be structured?
- Motivation: Avoid rewriting Route/MapRoute while keeping responsibility boundaries clear.
- Recommendation (not necessarily approved): Separate planning, stepwise execution, and progress monitoring. A* remains a candidate; verify arrival from observed state, and add global transitions only when needed.
- State note: open · proposed recommendation
- Evidence: “Validate an obstructed path and explicit unreachable result without an infinite loop.”; “Verify observed arrival, cancellation/map-change safety, stale-result rejection, and bounded replan.”; “Keep planning pure: it returns a path/reason and sends no actions.”
- Registered alternatives: **Monolithic routine** — Fast at first; couples planning, execution, and progress.; **Separate planning and execution** — Reusable boundary; requires a clear result/progress contract.; **Universal graph framework** — Premature breadth and framework cost.

### Previous English Discord copy (exact snapshot)

- **Title:** How should local and future global navigation be structured?
- **Question:** How should local and future global navigation be structured?
- **Discussion:** The current direction separates planning, stepwise execution, and progress monitoring. A* remains a candidate, and global transitions should be added only when needed. What result/progress contract and tests best validate this boundary across unreachable paths, observed arrival, cancellation, stale results, and bounded replanning?
- **Conclusion:** none
- **Alternatives:** Monolithic routine; Separate planning and execution; Universal graph framework
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como estruturar a navegação local e a futura navegação global?
- **Proposed PT-BR question:** Como organizar o planejamento de rotas locais e a futura navegação global?

- **Title:** How should local and future global navigation be structured?
- **Question:** How should local and future global navigation be structured?
- **Context:** Avoid rewriting Route/MapRoute while keeping responsibility boundaries clear.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Separate planning, stepwise execution, and progress monitoring. A* remains a candidate; verify arrival from observed state, and add global transitions only when needed.
- **Alternatives and trade-offs:** **Monolithic routine** — Fast at first; couples planning, execution, and progress.; **Separate planning and execution** — Reusable boundary; requires a clear result/progress contract.; **Universal graph framework** — Premature breadth and framework cost.
- **Evidence:** Validate an obstructed path and explicit unreachable result without an infinite loop.; Verify observed arrival, cancellation/map-change safety, stale-result rejection, and bounded replan.; Keep planning pure: it returns a path/reason and sends no actions.
- **Discussion prompt:** The current direction separates planning, stepwise execution, and progress monitoring. A* remains a candidate, and global transitions should be added only when needed. What result/progress contract and tests best validate this boundary across unreachable paths, observed arrival, cancellation, stale results, and bounded replanning?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D07 — Which navigation data, cost, and algorithms are needed?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D07)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095422204846294)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **local-routing — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D07 · local-routing).
- **Proven links:** C4 Navigation; direct work links none; task contract requirements none; related public decisions D06 (related).
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: Which navigation data, cost, and algorithms are needed?
- Problem: Which map data, costs, and navigation algorithms are useful?
- Motivation: The shortest path may not be the most useful; cost, constraints, and uncertainty affect the result.
- Recommendation (not necessarily approved): Start with a simple baseline and compact maps. Decide cost semantics and caching before advanced navigation.
- State note: open · proposed recommendation
- Evidence: “Benchmark obstacles, disconnected components, and dynamic restrictions.”; “Compare search time, allocations, cache size, path quality, and observed execution cost.”; “Exercise invalid destination, no progress, changed map, cancellation, and stale calculation results.”
- Registered alternatives: **Conventional A*** — Simple baseline; optimizes its configured path cost only.; **Precomputed connectivity** — Can speed global reachability; needs data generation and maintenance.; **Cache or hierarchy** — Can reduce repeated work; consumes memory and needs invalidation.; **Resource-weighted planner** — Can reflect resource constraints; adds policy and cost semantics.

### Previous English Discord copy (exact snapshot)

- **Title:** Which navigation data, cost, and algorithms are needed?
- **Question:** Which map data, costs, and navigation algorithms are useful?
- **Discussion:** The current proposal starts with a simple baseline and compact maps, with cost semantics and caching decided before advanced navigation. Which measurements should show whether connectivity preprocessing, caching, hierarchy, or resource-weighted costs justify their data and maintenance costs?
- **Conclusion:** none
- **Alternatives:** Conventional A*; Precomputed connectivity; Cache or hierarchy; Resource-weighted planner
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Quais dados, custos e algoritmos de navegação são necessários?
- **Proposed PT-BR question:** Quais dados de mapa, custos e algoritmos de navegação são úteis?

- **Title:** Which navigation data, cost, and algorithms are needed?
- **Question:** Which map data, costs, and navigation algorithms are useful?
- **Context:** The shortest path may not be the most useful; cost, constraints, and uncertainty affect the result.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Start with a simple baseline and compact maps. Decide cost semantics and caching before advanced navigation.
- **Alternatives and trade-offs:** **Conventional A*** — Simple baseline; optimizes its configured path cost only.; **Precomputed connectivity** — Can speed global reachability; needs data generation and maintenance.; **Cache or hierarchy** — Can reduce repeated work; consumes memory and needs invalidation.; **Resource-weighted planner** — Can reflect resource constraints; adds policy and cost semantics.
- **Evidence:** Benchmark obstacles, disconnected components, and dynamic restrictions.; Compare search time, allocations, cache size, path quality, and observed execution cost.; Exercise invalid destination, no progress, changed map, cancellation, and stale calculation results.
- **Discussion prompt:** The current proposal starts with a simple baseline and compact maps, with cost semantics and caching decided before advanced navigation. Which measurements should show whether connectivity preprocessing, caching, hierarchy, or resource-weighted costs justify their data and maintenance costs?
- **Official conclusion:** None (preserve the question's open state; no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D08 — Runtime de rede

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-f1d7cd3d-31ed-4656-9e86-30d3c5daba24)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584257940343234682)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **runtime-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D08 · runtime-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / runtime-baseline (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:19](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L19).

### Official record snapshot

- Source title: Runtime de rede
- Problem: Qual runtime de rede e modelo de concorrência?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Network runtime
- **Question:** Which network runtime and concurrency model should RustKore use?
- **Discussion:** Discuss the runtime and concurrency considerations relevant to this question.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Network runtime
- **Question:** Which network runtime and concurrency model should RustKore use?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the runtime and concurrency considerations relevant to this question.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D09 — Modelo de processo

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-1ef26259-88cb-4bbb-8ab6-20050d566818)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584225209894965309)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **session-topology — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D09 · session-topology).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / session-topology (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:19](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L19), [docs/desktop.md:40](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L40), [docs/desktop.md:120](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L120).

### Official record snapshot

- Source title: Modelo de processo
- Problem: Um processo, múltiplos ou híbrido? Compartilhamento versus contenção de falhas.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Process model
- **Question:** Should sessions use one process, multiple processes, or a hybrid model? Balance shared state against fault containment.
- **Discussion:** What trade-offs should guide the choice between a single process, multiple processes, and a hybrid model?
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Process model
- **Question:** Should sessions use one process, multiple processes, or a hybrid model? Balance shared state against fault containment.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** What trade-offs should guide the choice between a single process, multiple processes, and a hybrid model?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D10 — Filas, limites e workers

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-73bb841f-a806-46ea-94dc-7ca0e0c8b52e)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584237794316787713)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **bounded-runtime — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D10 · bounded-runtime).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / bounded-runtime (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/desktop.md:119](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L119).

### Official record snapshot

- Source title: Filas, limites e workers
- Problem: Como limitar filas, workers e cache?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Queues, limits, and workers
- **Question:** How should queues, workers, and cache be bounded?
- **Discussion:** Discuss which limits and resource boundaries need to be made explicit.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Queues, limits, and workers
- **Question:** How should queues, workers, and cache be bounded?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss which limits and resource boundaries need to be made explicit.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D11 — Perfil inicial rAthena

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-d3ff965b-24b7-4e9e-ac47-06610ca05a5c)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584260444489519272)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **initial-profile — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D11 · initial-profile).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:9](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L9), [docs/architecture.md:50](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L50), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/roadmap.md:86](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L86).

### Official record snapshot

- Source title: Perfil inicial rAthena
- Problem: Qual primeiro perfil de protocolo e servidor? Sem alvo fixo não há fixtures reproduzíveis.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Initial rAthena profile
- **Question:** Which protocol and server profile should be targeted first? Without a fixed target, fixtures cannot be reproducible.
- **Discussion:** Discuss what a fixed initial target needs to identify so test fixtures can be reproduced.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Initial rAthena profile
- **Question:** Which protocol and server profile should be targeted first? Without a fixed target, fixtures cannot be reproducible.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what a fixed initial target needs to identify so test fixtures can be reproduced.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D12 — Parada e reconexão

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-0e0f2d70-1f7f-48ba-b18e-223749d8b995)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584213890172985465)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **reconnect-lifecycle — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D12 · reconnect-lifecycle).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:48](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L48) requires reconnect to invalidate stale data and distinguish transient from permanent failure. The line does not identify D12 directly; this is contextual source evidence, not an explicit record mapping.

### Official record snapshot

- Source title: Parada e reconexão
- Problem: Como parar, reconectar e recuperar sessão?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Shutdown and reconnection
- **Question:** How should RustKore stop, reconnect, and recover a session?
- **Discussion:** Discuss the expected behavior during shutdown, after a disconnect, and when session state is restored.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Shutdown and reconnection
- **Question:** How should RustKore stop, reconnect, and recover a session?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the expected behavior during shutdown, after a disconnect, and when session state is restored.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D13 — Estado, ordem e relógios

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-fa5f750c-c1b8-4e00-b793-59e67e6ee5a9)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584267993934991533)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **session-state — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D13 · session-state).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/desktop.md:44](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L44), [docs/desktop.md:117](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L117), [docs/desktop.md:138](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L138).

### Official record snapshot

- Source title: Estado, ordem e relógios
- Problem: Qual contrato de tempo, ordem e consistência do mundo?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** State, ordering, and clocks
- **Question:** What contract should govern time, ordering, and world consistency?
- **Discussion:** Discuss how time, event ordering, and world consistency relate in the system.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** State, ordering, and clocks
- **Question:** What contract should govern time, ordering, and world consistency?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how time, event ordering, and world consistency relate in the system.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D14 — Which text format fits modular configuration?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D14)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095425069547592)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **yaml-format — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D14 · yaml-format; evidence Escolha YAML aprovada; não implica biblioteca, subset ou schema.).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D49 (related), D50 (related), D51 (related), D52 (related), D53 (related), D54 (related), D55 (related), D56 (related).
- **Client evidence:** [docs/architecture.md:64](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L64), [docs/desktop.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L78).

### Official record snapshot

- Source title: Which text format fits modular configuration?
- Problem: Which textual format best serves the agreed modular configuration direction?
- Motivation: Manual editing should remain simple, including lists of rules.
- Recommendation (not necessarily approved): Restricted YAML is the preferred candidate, with TOML as the main comparison. This remains open; close the format before publishing a schema.
- State note: open · preferred candidate, not approved
- Evidence: “Compare equivalent representative rule sets across candidate formats.”; “Evaluate localized errors, comments, round-trip behavior, parser maintenance, and portability.”
- Registered alternatives: **Restricted YAML** — Readable hierarchy; indentation and ambiguity risks.; **TOML** — Clear types; nested lists can be more verbose.; **JSON** — Interoperable; no standard comments.; **Purpose-built DSL** — Potentially ergonomic; creates parser and maintenance cost.

### Previous English Discord copy (exact snapshot)

- **Title:** Which text format fits modular configuration?
- **Question:** Which textual format best serves the agreed modular configuration direction?
- **Discussion:** Restricted YAML is the preferred candidate and TOML is the main comparison; the format remains open until representative rule sets are compared. Which trade-offs in readability, localized errors, comments, round-trip behavior, parser maintenance, and portability should guide the choice before a schema is published?
- **Conclusion:** none
- **Alternatives:** Restricted YAML; TOML; JSON; Purpose-built DSL
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Formato nativo de configuração em YAML
- **Proposed PT-BR question:** YAML foi aprovado como formato nativo do RustKore. Quais decisões ainda estão em aberto sobre parser, subconjunto suportado, esquema, valores padrão, precedência, composição, validação e edição visual?

- **Title:** Native YAML configuration format
- **Question:** YAML is approved as RustKore’s native configuration-file format. Which implementation details remain open: parser, supported subset, schema, defaults, precedence, composition, validation, and visual editing?
- **Context:** Manual editing should remain simple, including lists of rules.
- **Established direction:** The `yaml-format` unit approves YAML as the native format, without selecting a library, subset or schema.
- **Superseded recommendation and alternatives:** The source record still contains a proposed restricted-YAML candidate and the historical alternatives Restricted YAML, TOML, JSON, and Purpose-built DSL. They are preserved in the official revision history, not presented as current format choices: the subsequently approved `yaml-format` unit selects YAML. Whether to support a restricted YAML subset, and the parser, schema, defaults, precedence, composition, validation, and visual editor, remain separate implementation questions.
- **Evidence:** The approved unit records the YAML choice and explicitly excludes a library, subset or schema from that approval. The older format-comparison evidence remains historical and does not reopen the approved format choice.
- **Discussion prompt:** Which parser, supported YAML subset, schema, defaults, precedence, file composition, validation and visual-editing details should be addressed next? These are outside the approved format unit and must not be inferred from it.
- **Proposed unit-scoped conclusion (requires an authorized official-record update):** “The `yaml-format` unit is approved: YAML is RustKore’s native configuration-file format. This conclusion is limited to format selection and does not approve a parser library, YAML subset, schema, defaults, precedence, file composition or visual editor.” It is not an existing overall decision conclusion.
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** Removes obsolete alternatives from the current editorial presentation while retaining their source history. It states only the approved `yaml-format` unit and proposes a unit-scoped conclusion. The question remains open until an authorized reviewer updates the official record; no broader architecture choice is implied.

## D15 — Níveis de automação

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-0b1139e9-1685-45a8-ab94-411d6daed570)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584218920930508911)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **automation-levels — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D15 · automation-levels; evidence Configuração nativa no MVP; macros oficiais opcionais pós-MVP independentes dos plugins.); **native-macro-design — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D15 · native-macro-design).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/feature-roadmap.md:844](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/feature-roadmap.md#L844).

### Official record snapshot

- Source title: Níveis de automação
- Problem: Quais níveis de automação oferecer e para quem?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Automation levels
- **Question:** Which levels of automation should RustKore offer, and for whom?
- **Discussion:** Discuss the user needs and safeguards that should distinguish each level.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Automation levels
- **Question:** Which levels of automation should RustKore offer, and for whom?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** Native configuration is in MVP scope; optional official macros are post-MVP and independent of plugins.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the user needs and safeguards that should distinguish each level.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D16 — Linguagem e extensões

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-5c62ded0-288b-43ba-990f-013558a9d0c5)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584236529629266138)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Post-MVP (explicit in the current client specification).
- **Formal units:** **extension-system — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D16 · extension-system).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/desktop.md:110](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L110), [docs/desktop.md:124](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L124), [docs/desktop.md:144](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L144).

### Official record snapshot

- Source title: Linguagem e extensões
- Problem: Qual linguagem e modelo de extensões externas? O módulo oficial de macros (D15) não depende desta decisão.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Language and extensions
- **Question:** Which language and external extension model should RustKore use? The official macro module (D15) does not depend on this decision.
- **Discussion:** Discuss the language and extension model while keeping the stated independence from D15 clear.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Language and extensions
- **Question:** Which language and external extension model should RustKore use? The official macro module (D15) does not depend on this decision.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the language and extension model while keeping the stated independence from D15 clear.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D17 — API semântica e CLI

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-5b5221a8-0827-43a3-9058-ab5ff485d509)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584232775731384485)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **application-api — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D17 · application-api).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:19](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L19), [docs/architecture.md:68](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L68), [docs/desktop.md:40](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L40), [docs/desktop.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L74), [docs/desktop.md:76](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L76), [docs/desktop.md:117](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L117), [docs/desktop.md:138](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L138), [docs/desktop.md:158](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L158).

### Official record snapshot

- Source title: API semântica e CLI
- Problem: Como as interfaces do próprio programa controlam as sessões e o gameplay sem duplicar lógica?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Semantic API and CLI
- **Question:** How should RustKore's own interfaces control sessions and gameplay without duplicating logic?
- **Discussion:** Discuss how the CLI and other program interfaces can share the same underlying behavior.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Semantic API and CLI
- **Question:** How should RustKore's own interfaces control sessions and gameplay without duplicating logic?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how the CLI and other program interfaces can share the same underlying behavior.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D18 — Experiência de interface

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-3d343ac6-f351-4973-8e53-f0a104def8b6)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584230238060286075)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** The initial client is headless/CLI; desktop-specific scope remains under discussion.
- **Formal units:** **cli-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D18 · cli-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:68](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L68), [docs/desktop.md:116](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L116).

### Official record snapshot

- Source title: Experiência de interface
- Problem: Qual experiência de interface pretendemos?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Interface experience
- **Question:** What interface experience should RustKore aim to provide?
- **Discussion:** Discuss what users should be able to understand and accomplish through the interface.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Interface experience
- **Question:** What interface experience should RustKore aim to provide?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what users should be able to understand and accomplish through the interface.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D19 — Reload

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-5b3ccefc-203a-4435-8ba5-28897df85805)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584231496737095721)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Post-MVP (explicit in the current client specification).
- **Formal units:** **reload — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D19 · reload).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:96](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L96), [docs/architecture.md:96](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L96), [docs/desktop.md:98](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L98), [docs/desktop.md:122](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L122).

### Official record snapshot

- Source title: Reload
- Problem: Como recarregar configuração e extensões?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Reload behavior
- **Question:** How should configuration and extensions be reloaded?
- **Discussion:** Discuss which changes should take effect on reload and what state should be preserved.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Reload behavior
- **Question:** How should configuration and extensions be reloaded?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss which changes should take effect on reload and what state should be preserved.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D20 — Migração de usuários

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-c704e7a1-b411-41d4-9691-83559a686628)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584244094224568363)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Legacy configuration conversion is Post-MVP. No separate milestone is assigned to the broader user-migration design.
- **Formal units:** **converter-design — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D20 · converter-design); **migration-scope — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D20 · migration-scope; evidence Conversor pós-MVP e familiaridade conceitual sem compatibilidade legada obrigatória.).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:15](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L15) places a legacy converter outside MVP and describes a future preview/loss-diagnostics direction. The line does not identify D20 directly; this is contextual source evidence, not an explicit record mapping.

### Official record snapshot

- Source title: Migração de usuários
- Problem: Como lidar com migração de usuários OpenKore?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** User migration
- **Question:** How should migration for OpenKore users be handled?
- **Discussion:** Discuss what user data or configuration migration needs to account for.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** User migration
- **Question:** How should migration for OpenKore users be handled?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** The converter is post-MVP; conceptual familiarity does not require legacy compatibility.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what user data or configuration migration needs to account for.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D21 — Licença e atribuição

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-af31f4df-7fc8-4a8a-924f-0d0dd8cae731)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584249118446850169)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **license — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D21 · license).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / license (RK-MVP-2026-12-15-r1.2); F06 — Minimal Rust workspace and CI / license (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:7](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L7), [docs/architecture.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L72), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/roadmap.md:84](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L84), [docs/desktop.md:108](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L108), [docs/desktop.md:123](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L123), [docs/desktop.md:143](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L143).

### Official record snapshot

- Source title: Licença e atribuição
- Problem: Licença, atribuição e origem dos dados/código.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Licensing and attribution
- **Question:** How should licensing, attribution, and the provenance of data and code be handled?
- **Discussion:** Discuss the provenance and attribution questions raised for project data and code.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Licensing and attribution
- **Question:** How should licensing, attribution, and the provenance of data and code be handled?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the provenance and attribution questions raised for project data and code.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D22 — Foundation e entregas

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-d3133e64-7a6c-48bf-928b-7994399f1e68)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584255410179936268)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **release-plan — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D22 · release-plan).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / release-plan (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L78), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/feature-roadmap.md:1044](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/feature-roadmap.md#L1044), [docs/roadmap.md:66](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L66), [docs/roadmap.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L80).

### Official record snapshot

- Source title: Foundation e entregas
- Problem: Como organizar F01–F06 e as entregas?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Foundation and deliveries
- **Question:** How should F01–F06 and the deliveries be organized?
- **Discussion:** Discuss how the foundation items and their deliveries should be related and tracked.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Foundation and deliveries
- **Question:** How should F01–F06 and the deliveries be organized?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how the foundation items and their deliveries should be related and tracked.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D23 — Estratégia de testes

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-280a9c91-8feb-4d1e-b190-d10c5e1a0fc1)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584226470232850544)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **test-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D23 · test-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / test-baseline (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L74).

### Official record snapshot

- Source title: Estratégia de testes
- Problem: Como provar correção e comparar com OpenKore?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Test strategy
- **Question:** How should correctness be demonstrated and compared with OpenKore?
- **Discussion:** Discuss what evidence and comparisons would make a correctness claim reproducible.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Test strategy
- **Question:** How should correctness be demonstrated and compared with OpenKore?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what evidence and comparisons would make a correctness claim reproducible.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D26 — Observabilidade

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-a5ccf2f7-4e58-4c6c-8f9f-9f2d82287a87)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584245356030464009)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** MVP diagnostics are required; specific observability contract remains open.
- **Formal units:** **diagnostics-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D26 · diagnostics-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L72), [docs/desktop.md:75](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L75), [docs/desktop.md:77](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L77), [docs/desktop.md:119](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L119).

### Official record snapshot

- Source title: Observabilidade
- Problem: Qual observabilidade e diagnóstico padrão?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Default observability
- **Question:** What observability and diagnostics should be provided by default?
- **Discussion:** Discuss which default diagnostic information would help explain system behavior.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Default observability
- **Question:** What observability and diagnostics should be provided by default?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss which default diagnostic information would help explain system behavior.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D27 — Recursos, mapas e overlays

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-f8d90782-3501-40fa-8c75-5393b4fa4916)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584266728827781241)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **resource-boundaries — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D27 · resource-boundaries).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: Recursos, mapas e overlays
- Problem: Como organizar dados compartilhados, mapas e overlays?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Resources, maps, and overlays
- **Question:** How should shared data, maps, and overlays be organized?
- **Discussion:** Discuss how these resource categories should be organized and related.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Resources, maps, and overlays
- **Question:** How should shared data, maps, and overlays be organized?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how these resource categories should be organized and related.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D28 — Portabilidade

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-9c2cdfbe-6a54-47c7-99dd-4dad790d8fed)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584252895434645706)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **initial-targets — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D28 · initial-targets); **target-homologation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D28 · target-homologation).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / initial-targets (RK-MVP-2026-12-15-r1.2); F06 — Minimal Rust workspace and CI / initial-targets (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:9](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L9), [docs/architecture.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L72), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/roadmap.md:86](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L86), [docs/desktop.md:96](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L96), [docs/desktop.md:121](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L121), [docs/desktop.md:140](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L140), [docs/desktop.md:188](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L188).

### Official record snapshot

- Source title: Portabilidade
- Problem: Como assegurar portabilidade e distribuição inicial?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Portability
- **Question:** How should RustKore ensure portability and initial distribution?
- **Discussion:** Discuss the portability expectations and distribution considerations relevant to the initial release.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Portability
- **Question:** How should RustKore ensure portability and initial distribution?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the portability expectations and distribution considerations relevant to the initial release.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D29 — Metas de desempenho

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-c9857b57-f0c6-44b0-993f-51b88320cb7b)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584265472788930712)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **performance-acceptance — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D29 · performance-acceptance); **performance-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D29 · performance-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / performance-baseline (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L74), [docs/desktop.md:77](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L77), [docs/desktop.md:125](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L125).

### Official record snapshot

- Source title: Metas de desempenho
- Problem: O que significa desempenho aceitável?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Performance targets
- **Question:** What does acceptable performance mean?
- **Discussion:** Discuss what evidence would be needed to evaluate performance acceptability.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Performance targets
- **Question:** What does acceptable performance mean?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what evidence would be needed to evaluate performance acceptability.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D30 — Contratos e versões

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-b41e4b7a-85b3-4c49-9e97-f3cd2d77e8af)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584242820443537439)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **engineering-contracts — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D30 · engineering-contracts).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / engineering-contracts (RK-MVP-2026-12-15-r1.2); F06 — Minimal Rust workspace and CI / engineering-contracts (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L72), [docs/desktop.md:40](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L40), [docs/desktop.md:110](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L110), [docs/desktop.md:120](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L120), [docs/desktop.md:144](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L144).

### Official record snapshot

- Source title: Contratos e versões
- Problem: Como versionar contratos e prevenir drift?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Contracts and versioning
- **Question:** How should contracts be versioned and drift prevented?
- **Discussion:** Discuss how changes to contracts can remain traceable and avoid unnoticed drift.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Contracts and versioning
- **Question:** How should contracts be versioned and drift prevented?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how changes to contracts can remain traceable and avoid unnoticed drift.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D31 — Público e fluxos prioritários

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-086b3c5f-0a2d-45fc-be35-d40ce383780f)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584222694461669508)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **audience — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D31 · audience; evidence E01: usuário comum prioritário, preparar/automatizar/supervisionar.).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:7](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L7) explicitly names common automation users as primary, advanced users as secondary, and prepare/automate/supervise as the agreed workflows. This line does not identify D31 directly; it is contextual source evidence, not an explicit record mapping.

### Official record snapshot

- Source title: Público e fluxos prioritários
- Problem: Para quem construímos e qual problema resolvemos primeiro? A escolha orienta configuração, interface e prioridades funcionais.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Primary audience and priority workflows
- **Question:** Who are we building RustKore for, and which problem should it solve first? This choice shapes configuration, interface, and functional priorities.
- **Discussion:** Discuss which users and first workflows should guide those priorities.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Primary audience and priority workflows
- **Question:** Who is RustKore built for, and which user workflows should guide the first useful product?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** The `audience` unit prioritizes common users and the prepare, automate and supervise workflows.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** The approved audience unit records common automation users as the primary audience, advanced users as secondary, and preparing, automating and supervising as priority workflows. Does D31 contain any unresolved audience or first-problem scope beyond that approved direction?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** States the approved audience direction and leaves the overall question open; whether the single approved unit is enough to close D31 remains a human decision.

## D32 — Paridade por capacidade

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-38a9d8ba-52ea-45e6-9ac3-defd5db58ee1)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584235290795581572)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **coverage-inventory — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D32 · coverage-inventory); **functional-ambition — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D32 · functional-ambition; evidence E01: equivalência por resultado e cobertura igual ou superior no longo prazo.).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / coverage-inventory (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:7](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L7) sets the long-term goal as functional capability comparable to or better than OpenKore; [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80) distinguishes approved direction from remaining contract units. Neither line identifies D32 directly; this is contextual source evidence, not an explicit record mapping.

### Official record snapshot

- Source title: Paridade por capacidade
- Problem: Qual a ambição funcional de longo prazo e o que significa paridade?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Capability-based parity
- **Question:** What is the long-term functional ambition, and what does parity mean?
- **Discussion:** Discuss how functional parity should be described and assessed without assuming a specific conclusion.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Capability-based parity
- **Question:** What is the long-term functional ambition, and what does parity mean?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** The `functional-ambition` unit establishes outcome equivalence and equal-or-greater capability coverage as a long-term ambition.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how functional parity should be described and assessed without assuming a specific conclusion.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D34 — Distribuição e suporte

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-94268318-3c08-4e9d-8c97-91808a577619)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584254158838435954)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Before public launch; not an MVP implementation blocker.
- **Formal units:** **public-distribution — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D34 · public-distribution).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L78), [docs/roadmap.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L80), [docs/desktop.md:121](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L121), [docs/desktop.md:140](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L140).

### Official record snapshot

- Source title: Distribuição e suporte
- Problem: Como disponibilizar versões do próprio RustKore e declarar suporte?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Distribution and support
- **Question:** How should RustKore releases be distributed, and how should support be declared?
- **Discussion:** Discuss what users need to know about obtaining a release and its support status.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Distribution and support
- **Question:** How should RustKore releases be distributed, and how should support be declared?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss what users need to know about obtaining a release and its support status.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D37 — Proveniência de dados e assets

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-f2dc8cd6-0083-424a-9d92-f6c9d3eb1535)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584264226506145813)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **logistics-data — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D37 · logistics-data); **minimum-data — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D37 · minimum-data).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / minimum-data (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L72), [docs/roadmap.md:84](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L84), [docs/desktop.md:108](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L108), [docs/desktop.md:123](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L123), [docs/desktop.md:143](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L143).

### Official record snapshot

- Source title: Proveniência de dados e assets
- Problem: Quais dados de jogo e recursos de apresentação são necessários, e de onde podem vir?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Data and asset provenance
- **Question:** Which game data and presentation assets are needed, and where may they come from?
- **Discussion:** Discuss the kinds of data and presentation assets involved and their source constraints.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Data and asset provenance
- **Question:** Which game data and presentation assets are needed, and where may they come from?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the kinds of data and presentation assets involved and their source constraints.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D38 — Regras e variações de servidor

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-d43a5d06-3c61-4aeb-b86a-ae5da4003525)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584262954268758189)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **initial-rules — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D38 · initial-rules).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: Regras e variações de servidor
- Problem: Como representar e evoluir regras do jogo e variantes de servidor?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Server rules and variants
- **Question:** How should game rules and server variants be represented and evolved?
- **Discussion:** Discuss how the representation should accommodate rules and variations across servers.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Server rules and variants
- **Question:** How should game rules and server variants be represented and evolved?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how the representation should accommodate rules and variations across servers.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D41 — Combate e habilidades

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-2122ac8e-7f3f-4b93-ab6f-f64c804d8402)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584220172292726830)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **combat-contract — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D41 · combat-contract).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62), [docs/desktop.md:72](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L72).

### Official record snapshot

- Source title: Combate e habilidades
- Problem: Como estruturar combate, seleção de alvos e uso de habilidades? O mesmo ataque pode depender de alcance, linha de visão, SP, cast, cooldown, estado e regras do servidor.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Combat and skills
- **Question:** How should combat, target selection, and skill use be structured? An attack can depend on range, line of sight, SP, cast time, cooldown, state, and server rules.
- **Discussion:** Discuss how target selection and skill use should account for these constraints without duplicating combat logic.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Combat and skills
- **Question:** How should combat, target selection, and skill use be structured? An attack can depend on range, line of sight, SP, cast time, cooldown, state, and server rules.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how target selection and skill use should account for these constraints without duplicating combat logic.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D42 — Inventário e itens

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-27862e2e-cce0-496b-b18e-d93c9e883b98)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584223946679787733)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **inventory-contract — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D42 · inventory-contract).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/desktop.md:71](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L71).

### Official record snapshot

- Source title: Inventário e itens
- Problem: Como representar inventário, equipamentos, itens utilizáveis e logística? IDs de catálogo não identificam necessariamente instâncias ou slots; estados incompletos podem provocar decisões erradas.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Inventory and items
- **Question:** How should inventory, equipment, usable items, and logistics be represented? Catalog IDs do not necessarily identify instances or slots, and incomplete state can lead to incorrect actions.
- **Discussion:** Discuss which distinctions the model needs to preserve so item decisions use sufficiently complete state.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Inventory and items
- **Question:** How should inventory, equipment, usable items, and logistics be represented? Catalog IDs do not necessarily identify instances or slots, and incomplete state can lead to incorrect actions.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss which distinctions the model needs to preserve so item decisions use sufficiently complete state.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D43 — Recuperação e segurança de gameplay

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-f1a624da-c7d4-4fdb-9ace-e974d0e895b5)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584259190434693347)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** MVP requires safe stop after death; automatic respawn/return remains unresolved.
- **Formal units:** **recovery-policy — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D43 · recovery-policy).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:13](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L13), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/roadmap.md:86](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/roadmap.md#L86).

### Official record snapshot

- Source title: Recuperação e segurança de gameplay
- Problem: Como representar recuperação, morte, retorno e condições de segurança operacional? Essas políticas interrompem combate e navegação.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Gameplay recovery and safety
- **Question:** How should recovery, death, return, and operational safety conditions be represented? These policies interrupt combat and navigation.
- **Discussion:** Discuss how these conditions should be represented so their effects on combat and navigation are clear.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Gameplay recovery and safety
- **Question:** How should recovery, death, return, and operational safety conditions be represented? These policies interrupt combat and navigation.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how these conditions should be represented so their effects on combat and navigation are clear.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D44 — NPC e quests

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-627c9044-330a-487a-8e2b-58a46f82945e)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584228988237385782)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **npc-logistics — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D44 · npc-logistics).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: NPC e quests
- Problem: Como modelar diálogo, serviços de NPC e quests sem repetir rotinas de navegação e inventário?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** NPCs and quests
- **Question:** How should NPC dialogue, services, and quests be modeled without repeating navigation and inventory routines?
- **Discussion:** Discuss how NPC and quest flows can use shared navigation and inventory behavior.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** NPCs and quests
- **Question:** How should NPC dialogue, services, and quests be modeled without repeating navigation and inventory routines?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how NPC and quest flows can use shared navigation and inventory behavior.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D45 — Cooperação, party, guilda e troca

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-93a63958-ca30-4134-a4f5-b3edd8e1b951)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584251634970665092)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Post-MVP (explicit in the current client specification).
- **Formal units:** **cooperation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D45 · cooperation).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: Cooperação, party, guilda e troca
- Problem: Como tratar party, guilda, comércio e cooperação entre personagens? Essas interações exigem identidade, permissões e sincronização sem compartilhar estado mutável.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Cooperation, parties, guilds, and trading
- **Question:** How should parties, guilds, trading, and cooperation between characters be handled? These interactions require identity, permissions, and synchronization without sharing mutable state.
- **Discussion:** Discuss the identity, permission, and synchronization concerns raised by these interactions.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Cooperation, parties, guilds, and trading
- **Question:** How should parties, guilds, trading, and cooperation between characters be handled? These interactions require identity, permissions, and synchronization without sharing mutable state.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the identity, permission, and synchronization concerns raised by these interactions.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D46 — Codecs e variantes

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-146bd37e-16e2-484f-9ecb-39e22dd4c1a9)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584216405925044245)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **initial-codec — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D46 · initial-codec).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:50](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L50).

### Official record snapshot

- Source title: Codecs e variantes
- Problem: Como manter perfis e adaptar diferenças de protocolo sem replicar toda a implementação? Um opcode ou campo pode variar por fase/versão, assim como as capacidades semânticas.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Protocol codecs and variants
- **Question:** How can protocol profiles accommodate differences without duplicating the entire implementation? An opcode or field can vary by phase or version, as can semantic capabilities.
- **Discussion:** Discuss how protocol-specific variation can be represented while keeping shared behavior reusable.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Protocol codecs and variants
- **Question:** How can protocol profiles accommodate differences without duplicating the entire implementation? An opcode or field can vary by phase or version, as can semantic capabilities.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how protocol-specific variation can be represented while keeping shared behavior reusable.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D47 — Autoridade e modos

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-7c33cbd6-7cd5-417c-bab5-91873468ffa8)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584250378483146753)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **control-modes — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D47 · control-modes).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:68](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L68), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80), [docs/desktop.md:48](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L48), [docs/desktop.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L74), [docs/desktop.md:118](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L118), [docs/desktop.md:138](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L138), [docs/desktop.md:181](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L181).

### Official record snapshot

- Source title: Autoridade e modos
- Problem: Quais modos de operação e controles manuais precisam existir? CLI e automação podem disputar a mesma ação; pausa e parada têm efeitos diferentes.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Authority and operating modes
- **Question:** Which operating modes and manual controls are needed? The CLI and automation can compete for the same action, and pause and stop have different effects.
- **Discussion:** Discuss how operating modes and manual controls should address competing actions and the distinction between pausing and stopping.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Authority and operating modes
- **Question:** Which operating modes and manual controls are needed? The CLI and automation can compete for the same action, and pause and stop have different effects.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how operating modes and manual controls should address competing actions and the distinction between pausing and stopping.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D48 — Cobertura e releases

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-ccf193d5-eb78-4c2c-a522-355e1c612428)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584256669251145820)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **catalog-reconciliation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D48 · catalog-reconciliation); **vertical-delivery — approved** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D48 · vertical-delivery; evidence E01: fatias verticais; catálogo e aceite por fluxo, sem percentual como prova.).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / catalog-reconciliation (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L78) describes milestone/catalog traceability and identifies public distribution as a D34 gate. It does not identify D48 directly; the cited line is relevant context, not proof of a D48 mapping.

### Official record snapshot

- Source title: Cobertura e releases
- Problem: Como assegurar cobertura funcional suficiente sem congelar os 278 IDs nem reduzir o produto ao MVP?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Coverage and releases
- **Question:** How can sufficient functional coverage be ensured without freezing the 278 IDs or reducing the product to the MVP?
- **Discussion:** Discuss how coverage and releases can be considered without treating the 278 IDs as fixed or the MVP as the whole product.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Coverage and releases
- **Question:** How can sufficient functional coverage be ensured without freezing the 278 IDs or reducing the product to the MVP?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** The `vertical-delivery` unit establishes vertical slices, with a capability catalogue and acceptance by workflow; a percentage alone is not evidence.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how coverage and releases can be considered without treating the 278 IDs as fixed or the MVP as the whole product.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D49 — What canonical files and responsibilities should users see?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D49)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095428458283019)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **yaml-files — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D49 · yaml-files).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D50 (related), D51 (related), D52 (related), D53 (related), D54 (related), D55 (related), D56 (related).
- **Client evidence:** [docs/architecture.md:64](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L64), [docs/desktop.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L78).

### Official record snapshot

- Source title: What canonical files and responsibilities should users see?
- Problem: Which files and responsibility boundaries should be canonical?
- Motivation: Avoid a monolithic file and duplicated policy.
- Recommendation (not necessarily approved): Propose an initial split by capability area. Validate the boundaries with representative tasks and allow the file list to evolve.
- State note: open · proposed recommendation
- Evidence: “Try locating and editing representative configuration without duplicating policy.”
- Registered alternatives: **File per function** — Easy to locate; requires agreement on capability boundaries.; **File per entity** — Entity cohesion; can fragment policies across files.; **Many files per detail** — Fine grained; raises discovery and maintenance complexity.

### Previous English Discord copy (exact snapshot)

- **Title:** What canonical files and responsibilities should users see?
- **Question:** Which files and responsibility boundaries should be canonical?
- **Discussion:** The current proposal is an initial split by capability area, with boundaries tested against representative tasks and allowed to evolve. Which configuration tasks would show that users can locate settings without duplicating policy across files?
- **Conclusion:** none
- **Alternatives:** File per function; File per entity; Many files per detail
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Quais arquivos canônicos e responsabilidades os usuários devem conhecer?
- **Proposed PT-BR question:** Quais arquivos e limites de responsabilidade devem ser canônicos?

- **Title:** What canonical files and responsibilities should users see?
- **Question:** Which files and responsibility boundaries should be canonical?
- **Context:** Avoid a monolithic file and duplicated policy.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Propose an initial split by capability area. Validate the boundaries with representative tasks and allow the file list to evolve.
- **Alternatives and trade-offs:** **File per function** — Easy to locate; requires agreement on capability boundaries.; **File per entity** — Entity cohesion; can fragment policies across files.; **Many files per detail** — Fine grained; raises discovery and maintenance complexity.
- **Evidence:** Try locating and editing representative configuration without duplicating policy.
- **Discussion prompt:** The current proposal is an initial split by capability area, with boundaries tested against representative tasks and allowed to evolve. Which configuration tasks would show that users can locate settings without duplicating policy across files?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D50 — What defaults and templates should be delivered?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D50)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095431344099369)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **safe-defaults — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D50 · safe-defaults).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D51 (related), D53 (related), D54 (related), D56 (related).
- **Client evidence:** [docs/architecture.md:68](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L68), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80).

### Official record snapshot

- Source title: What defaults and templates should be delivered?
- Problem: Which defaults and templates should ship, and how will users discover options?
- Motivation: Balance visibility and useful onboarding against volume and obscure overrides.
- Recommendation (not necessarily approved): Maintain a canonical definition for defaults and schema, with generated or verified templates. Avoid overwriting user edits.
- State note: open · proposed recommendation
- Evidence: “Test discovery and first-run setup, including behavior when some files already exist.”
- Registered alternatives: **Everything populated** — Visible and discoverable; can be noisy.; **Overrides only** — Compact; hides available configuration.; **Essentials active, advanced options commented** — Balanced; needs clear canonical defaults/schema.

### Previous English Discord copy (exact snapshot)

- **Title:** What defaults and templates should be delivered?
- **Question:** Which defaults and templates should ship, and how will users discover options?
- **Discussion:** The current direction keeps canonical defaults and schema, with generated or verified templates that do not overwrite user edits. How should first-run discovery balance visible essentials against advanced options, including when some files already exist?
- **Conclusion:** none
- **Alternatives:** Everything populated; Overrides only; Essentials active, advanced options commented
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Quais padrões e modelos devem ser fornecidos?
- **Proposed PT-BR question:** Quais configurações padrão e modelos devem ser incluídos, e como os usuários descobrirão as opções?

- **Title:** What defaults and templates should be delivered?
- **Question:** Which defaults and templates should ship, and how will users discover options?
- **Context:** Balance visibility and useful onboarding against volume and obscure overrides.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Maintain a canonical definition for defaults and schema, with generated or verified templates. Avoid overwriting user edits.
- **Alternatives and trade-offs:** **Everything populated** — Visible and discoverable; can be noisy.; **Overrides only** — Compact; hides available configuration.; **Essentials active, advanced options commented** — Balanced; needs clear canonical defaults/schema.
- **Evidence:** Test discovery and first-run setup, including behavior when some files already exist.
- **Discussion prompt:** The current direction keeps canonical defaults and schema, with generated or verified templates that do not overwrite user edits. How should first-run discovery balance visible essentials against advanced options, including when some files already exist?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D51 — How should conditions, targets, units, and language be expressed?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D51)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095436616204289)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **condition-model — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D51 · condition-model); **logistics-conditions — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D51 · logistics-conditions).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D50 (related), D52 (related), D53 (related), D54 (related), D56 (related).
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62).

### Official record snapshot

- Source title: How should conditions, targets, units, and language be expressed?
- Problem: What grammar should represent conditions, targets, units, and language?
- Motivation: Avoid hundreds of incompatible parameters while keeping configuration understandable.
- Recommendation (not necessarily approved): Use common typed predicates and explicit operators. Define handling of unknown values, bounds, and target scope without prescribing a grammar.
- State note: open · proposed direction
- Evidence: “Test representative predicates, unknown values, target scope, units, and explicit logical operators.”
- Registered alternatives: **Typed predicates** — Simple and extensible; requires a defined vocabulary.; **Text expressions** — Compact; adds a parser and expression semantics.; **Full DSL** — Expressive; raises power and maintenance cost.

### Previous English Discord copy (exact snapshot)

- **Title:** How should conditions, targets, units, and language be expressed?
- **Question:** What grammar should represent conditions, targets, units, and language?
- **Discussion:** The current direction uses common typed predicates and explicit operators. Handling of unknown values, bounds, and target scope remains to be defined without prescribing a full grammar. Which representative predicates should the initial configuration express?
- **Conclusion:** none
- **Alternatives:** Typed predicates; Text expressions; Full DSL
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como expressar condições, alvos, unidades e linguagem?
- **Proposed PT-BR question:** Qual gramática deve representar condições, alvos, unidades e linguagem?

- **Title:** How should conditions, targets, units, and language be expressed?
- **Question:** What grammar should represent conditions, targets, units, and language?
- **Context:** Avoid hundreds of incompatible parameters while keeping configuration understandable.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Use common typed predicates and explicit operators. Define handling of unknown values, bounds, and target scope without prescribing a grammar.
- **Alternatives and trade-offs:** **Typed predicates** — Simple and extensible; requires a defined vocabulary.; **Text expressions** — Compact; adds a parser and expression semantics.; **Full DSL** — Expressive; raises power and maintenance cost.
- **Evidence:** Test representative predicates, unknown values, target scope, units, and explicit logical operators.
- **Discussion prompt:** The current direction uses common typed predicates and explicit operators. Handling of unknown values, bounds, and target scope remains to be defined without prescribing a full grammar. Which representative predicates should the initial configuration express?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D52 — How should priorities and overlapping rules be resolved?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D52)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095440219250819)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **rule-conflicts — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D52 · rule-conflicts).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D51 (related), D53 (related), D54 (related).
- **Client evidence:** [docs/architecture.md:62](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L62), [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80).

### Official record snapshot

- Source title: How should priorities and overlapping rules be resolved?
- Problem: How should priorities, overlapping rules, and conflicts between files be resolved?
- Motivation: Keep evaluation deterministic and separate configuration precedence from action arbitration.
- Recommendation (not necessarily approved): Separate configuration precedence from action priority; choose deterministic tie-break, hysteresis, and an explanation for each resolution.
- State note: open · proposed recommendation
- Evidence: “Exercise overlapping rules with different priorities and shared resource claims; verify deterministic resolution.”
- Registered alternatives: **First matching rule** — Simple; sensitive to file/order changes.; **Explicit priority and tie-break** — Predictable; requires more fields and a deterministic rule.; **Policy arbitration** — Useful for action conflicts; should not replace config precedence.

### Previous English Discord copy (exact snapshot)

- **Title:** How should priorities and overlapping rules be resolved?
- **Question:** How should priorities, overlapping rules, and conflicts between files be resolved?
- **Discussion:** The current proposal separates configuration precedence from action priority and calls for deterministic tie-breaks, hysteresis, and an explanation for each resolution. How should tests distinguish file-order precedence from arbitration over shared resource claims?
- **Conclusion:** none
- **Alternatives:** First matching rule; Explicit priority and tie-break; Policy arbitration
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como resolver prioridades e regras sobrepostas?
- **Proposed PT-BR question:** Como resolver prioridades, regras sobrepostas e conflitos entre arquivos?

- **Title:** How should priorities and overlapping rules be resolved?
- **Question:** How should priorities, overlapping rules, and conflicts between files be resolved?
- **Context:** Keep evaluation deterministic and separate configuration precedence from action arbitration.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Separate configuration precedence from action priority; choose deterministic tie-break, hysteresis, and an explanation for each resolution.
- **Alternatives and trade-offs:** **First matching rule** — Simple; sensitive to file/order changes.; **Explicit priority and tie-break** — Predictable; requires more fields and a deterministic rule.; **Policy arbitration** — Useful for action conflicts; should not replace config precedence.
- **Evidence:** Exercise overlapping rules with different priorities and shared resource claims; verify deterministic resolution.
- **Discussion prompt:** The current proposal separates configuration precedence from action priority and calls for deterministic tie-breaks, hysteresis, and an explanation for each resolution. How should tests distinguish file-order precedence from arbitration over shared resource claims?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D53 — How should profiles, absence, disablement, lists, and overrides work?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D53)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095443234951260)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **profile-composition — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D53 · profile-composition).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D50 (related), D51 (related), D52 (related), D54 (related).
- **Client evidence:** [docs/architecture.md:80](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L80).

### Official record snapshot

- Source title: How should profiles, absence, disablement, lists, and overrides work?
- Problem: How should users reuse profiles and represent absent, disabled, list, and override values?
- Motivation: Support useful reuse without accidental or implicit inheritance.
- Recommendation (not necessarily approved): Start with defaults plus control; define partial profiles and explicit composition before implementation. Lists replace by default; list addition remains a hypothesis.
- State note: open · proposed direction
- Evidence: “Test removals, nulls, empty lists, and overrides for profile composition.”
- Registered alternatives: **No profiles** — Minimal semantics; repeats settings.; **Partial profiles** — Reusable; needs explicit composition.; **Implicit inheritance** — Flexible; adds complexity.

### Previous English Discord copy (exact snapshot)

- **Title:** How should profiles, absence, disablement, lists, and overrides work?
- **Question:** How should users reuse profiles and represent absent, disabled, list, and override values?
- **Discussion:** The current direction starts with defaults plus control and requires explicit composition for partial profiles. Lists replace by default; list addition remains a hypothesis. How should absent, null, disabled, empty-list, and override values behave during profile composition?
- **Conclusion:** none
- **Alternatives:** No profiles; Partial profiles; Implicit inheritance
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como devem funcionar perfis, ausência, desativação, listas e substituições?
- **Proposed PT-BR question:** Como os usuários devem reutilizar perfis e representar valores ausentes, desativados, listas e substituições?

- **Title:** How should profiles, absence, disablement, lists, and overrides work?
- **Question:** How should users reuse profiles and represent absent, disabled, list, and override values?
- **Context:** Support useful reuse without accidental or implicit inheritance.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Start with defaults plus control; define partial profiles and explicit composition before implementation. Lists replace by default; list addition remains a hypothesis.
- **Alternatives and trade-offs:** **No profiles** — Minimal semantics; repeats settings.; **Partial profiles** — Reusable; needs explicit composition.; **Implicit inheritance** — Flexible; adds complexity.
- **Evidence:** Test removals, nulls, empty lists, and overrides for profile composition.
- **Discussion prompt:** The current direction starts with defaults plus control and requires explicit composition for partial profiles. Lists replace by default; list addition remains a hypothesis. How should absent, null, disabled, empty-list, and override values behave during profile composition?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D54 — How should config evolve without losing preferences?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D54)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095446208585902)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **schema-version — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D54 · schema-version).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D50 (related), D51 (related), D52 (related), D53 (related), D55 (related), D56 (related).
- **Client evidence:** [docs/architecture.md:64](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L64), [docs/desktop.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L78).

### Official record snapshot

- Source title: How should config evolve without losing preferences?
- Problem: How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?
- Motivation: Regeneration can overwrite edits; localized edits and migrations carry different costs.
- Recommendation (not necessarily approved): Provide schema validation and localized errors early, create only missing files, and define a safe update approach before incompatible changes.
- State note: open · proposed recommendation
- Evidence: “Test ambiguous references, unknown fields, updates, existing-file preservation, and localized diagnostics.”
- Registered alternatives: **Regenerate everything** — Easy to implement; risks losing preferences.; **Explicit migration/diff** — Safer; takes more implementation effort.; **Localized editing** — Preserves comments; may require a specialized library.

### Previous English Discord copy (exact snapshot)

- **Title:** How should config evolve without losing preferences?
- **Question:** How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?
- **Discussion:** The current proposal prioritizes schema validation and localized errors, creates only missing files, and calls for a safe update approach before incompatible changes. Which ambiguous references, unknown fields, existing files, and user edits should acceptance tests cover?
- **Conclusion:** none
- **Alternatives:** Regenerate everything; Explicit migration/diff; Localized editing
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como evoluir a configuração sem perder preferências?
- **Proposed PT-BR question:** Como versionar, validar, diagnosticar e atualizar a configuração sem perder as preferências dos usuários?

- **Title:** How should config evolve without losing preferences?
- **Question:** How should configuration be versioned, validated, diagnosed, and updated without losing user preferences?
- **Context:** Regeneration can overwrite edits; localized edits and migrations carry different costs.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Provide schema validation and localized errors early, create only missing files, and define a safe update approach before incompatible changes.
- **Alternatives and trade-offs:** **Regenerate everything** — Easy to implement; risks losing preferences.; **Explicit migration/diff** — Safer; takes more implementation effort.; **Localized editing** — Preserves comments; may require a specialized library.
- **Evidence:** Test ambiguous references, unknown fields, updates, existing-file preservation, and localized diagnostics.
- **Discussion prompt:** The current proposal prioritizes schema validation and localized errors, creates only missing files, and calls for a safe update approach before incompatible changes. Which ambiguous references, unknown fields, existing files, and user edits should acceptance tests cover?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D55 — Optional visual configuration

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D55)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095460179943495)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** Post-MVP (explicit in the current client specification).
- **Formal units:** **visual-config — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D55 · visual-config).
- **Proven links:** C4 RustKore Headless Application, Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D54 (related), D56 (related).
- **Client evidence:** [docs/desktop.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L78), [docs/desktop.md:98](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L98), [docs/desktop.md:122](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L122), [docs/desktop.md:142](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L142).

### Official record snapshot

- Source title: Optional visual configuration
- Problem: How could optional visual editing use the same configuration model?
- Motivation: A separate UI model can diverge from the actual user files.
- Recommendation (not necessarily approved): Treat visual editing as a future option. If considered, it should use the same model and preserve data it does not display.
- State note: open · future evolution
- Evidence: “Evaluate round-trip behavior, preservation of unedited values, and concurrent changes before enabling writes.”
- Registered alternatives: **Assisted text editor** — Low cost; relies on text fluency.; **Form per area** — Accessible; must round-trip the same model.; **Independent UI model** — Can diverge from user files and validation.

### Previous English Discord copy (exact snapshot)

- **Title:** Optional visual configuration
- **Question:** How could optional visual editing use the same configuration model?
- **Discussion:** Visual editing is a future option. If considered, it should use the same model and preserve data it does not display. What round-trip, preservation, and concurrent-change evidence would be needed before enabling writes?
- **Conclusion:** none
- **Alternatives:** Assisted text editor; Form per area; Independent UI model
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Configuração visual opcional
- **Proposed PT-BR question:** Como uma edição visual opcional poderia usar o mesmo modelo de configuração?

- **Title:** Optional visual configuration
- **Question:** How could optional visual editing use the same configuration model?
- **Context:** A separate UI model can diverge from the actual user files.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Treat visual editing as a future option. If considered, it should use the same model and preserve data it does not display.
- **Alternatives and trade-offs:** **Assisted text editor** — Low cost; relies on text fluency.; **Form per area** — Accessible; must round-trip the same model.; **Independent UI model** — Can diverge from user files and validation.
- **Evidence:** Evaluate round-trip behavior, preservation of unedited values, and concurrent changes before enabling writes.
- **Discussion prompt:** Visual editing is a future option. If considered, it should use the same model and preserve data it does not display. What round-trip, preservation, and concurrent-change evidence would be needed before enabling writes?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D56 — How will configuration usability be demonstrated?

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=D56)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1581095463090786366)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** MVP validation criterion; required user-test evidence has not been collected.
- **Formal units:** **config-usability — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D56 · config-usability).
- **Proven links:** C4 Configuration; direct work links none; task contract requirements none; related public decisions D14 (related), D49 (related), D50 (related), D51 (related), D52 (related), D53 (related), D54 (related), D55 (related).
- **Client evidence:** [docs/architecture.md:64](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L64), [docs/desktop.md:125](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L125).

### Official record snapshot

- Source title: How will configuration usability be demonstrated?
- Problem: What evidence will show that configuration is genuinely user friendly?
- Motivation: Developer opinion is quick but biased; representative tasks provide observable evidence.
- Recommendation (not necessarily approved): Compare representative tasks across formats. Set criteria in advance and measure completion time, errors, and requests for help.
- State note: open · evidence required; usability validation is the agreed direction
- Evidence: “Compare representative edits across candidate formats.”; “Test error recovery, existing values, and localization of diagnostics.”; “Measure task completion time, errors, and requests for assistance.”
- Registered alternatives: **Developer opinion** — Low cost; high bias.; **Representative tasks across formats** — Relevant comparison; requires a prepared test and participants.; **Extensive usability study** — Broader evidence; higher time and cost.

### Previous English Discord copy (exact snapshot)

- **Title:** How will configuration usability be demonstrated?
- **Question:** What evidence will show that configuration is genuinely user friendly?
- **Discussion:** The current direction compares representative configuration tasks across formats, sets criteria in advance, and measures completion time, errors, and requests for help. Which tasks and pre-set success criteria would make that comparison credible without relying on developer opinion?
- **Conclusion:** none
- **Alternatives:** Developer opinion; Representative tasks across formats; Extensive usability study
- **Current approval metadata:** approved; source revision 3; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Proposed PT-BR title:** Como demonstrar a usabilidade da configuração?
- **Proposed PT-BR question:** Que evidências demonstrariam que a configuração é realmente fácil de usar?

- **Title:** How will configuration usability be demonstrated?
- **Question:** What evidence will show that configuration is genuinely user friendly?
- **Context:** Developer opinion is quick but biased; representative tasks provide observable evidence.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** Compare representative tasks across formats. Set criteria in advance and measure completion time, errors, and requests for help.
- **Alternatives and trade-offs:** **Developer opinion** — Low cost; high bias.; **Representative tasks across formats** — Relevant comparison; requires a prepared test and participants.; **Extensive usability study** — Broader evidence; higher time and cost.
- **Evidence:** Compare representative edits across candidate formats.; Test error recovery, existing values, and localization of diagnostics.; Measure task completion time, errors, and requests for assistance.
- **Discussion prompt:** The current direction compares representative configuration tasks across formats, sets criteria in advance, and measures completion time, errors, and requests for help. Which tasks and pre-set success criteria would make that comparison credible without relying on developer opinion?
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D58 — Prontidão e invalidação

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-3962599b-763e-497d-8fee-f375da268acf)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584240323733749942)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **inventory-readiness — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D58 · inventory-readiness); **readiness-baseline — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D58 · readiness-baseline).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/desktop.md:44](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L44), [docs/desktop.md:117](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L117), [docs/desktop.md:138](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L138).

### Official record snapshot

- Source title: Prontidão e invalidação
- Problem: Como definir prontidão e invalidação de fatos do mundo por operação? Uma sessão conectada pode ter estado incompleto.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Readiness and invalidation
- **Question:** How should readiness and invalidation of world facts be defined for each operation? A connected session may still have incomplete state.
- **Discussion:** Discuss how operations should distinguish usable facts from incomplete or invalidated world state.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Readiness and invalidation
- **Question:** How should readiness and invalidation of world facts be defined for each operation? A connected session may still have incomplete state.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how operations should distinguish usable facts from incomplete or invalidated world state.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D60 — Garantias do scheduler

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-9afdb9b2-1ec1-4f82-9738-804af44fdabb)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584241569916133489)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **task-lifecycle — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D60 · task-lifecycle).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:54](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L54), [docs/feature-roadmap.md:374](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/feature-roadmap.md#L374), [docs/desktop.md:73](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L73).

### Official record snapshot

- Source title: Garantias do scheduler
- Problem: Quais garantias de término, deduplicação e recursos são exigidas do scheduler?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Scheduler guarantees
- **Question:** What guarantees for termination, deduplication, and resource use should the scheduler provide?
- **Discussion:** Discuss the guarantees that should be observable for scheduled work.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Scheduler guarantees
- **Question:** What guarantees for termination, deduplication, and resource use should the scheduler provide?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the guarantees that should be observable for scheduled work.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D61 — Aceite reproduzível

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-33248121-de0c-4373-96a0-4dd8b7b78a29)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584217660713865296)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **acceptance-alpha — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D61 · acceptance-alpha); **acceptance-foundation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D61 · acceptance-foundation); **acceptance-mvp — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D61 · acceptance-mvp); **acceptance-prototype — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D61 · acceptance-prototype).
- **Proven links:** C4 none; direct work links none; task contract requirements F05 — Architecture contract / acceptance-foundation (RK-MVP-2026-12-15-r1.2); related public decisions none.
- **Client evidence:** [docs/architecture.md:74](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L74), [docs/desktop.md:125](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L125).

### Official record snapshot

- Source title: Aceite reproduzível
- Problem: Qual o cenário exato de aceite do Prototype/MVP e como verificá-lo? Evitar concluir pela presença de módulos ou logs.
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Reproducible acceptance criteria
- **Question:** What exact acceptance scenario defines the Prototype/MVP, and how should it be verified? Do not infer success from the presence of modules or logs.
- **Discussion:** Discuss the observable steps needed to reproduce the acceptance result.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Reproducible acceptance criteria
- **Question:** What exact acceptance scenario defines the Prototype/MVP, and how should it be verified? Do not infer success from the presence of modules or logs.
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss the observable steps needed to reproduce the acceptance result.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## D62 — Validação em camadas

- **Official record:** [Open RustKore-DEV question](https://rustkore.dev/architecture.html#question=decision-1c8abf22-fe67-475b-977c-7c37ce8c5e98)
- **Existing discussion:** [Open the same Discord topic](https://discord.com/channels/1578496950393639105/1584227727882457119)
- **Official state:** question **open**; workflow **discussion**; conclusion: none recorded.
- **Horizon:** No specific milestone is assigned in the cited current source; do not infer one.
- **Formal units:** **config-validation — pending** (contract RK-MVP-2026-12-15-r1.2; ref RustKore docs/architecture.md · D62 · config-validation).
- **Proven links:** C4 none; direct work links none; task contract requirements none; related public decisions none.
- **Client evidence:** [docs/architecture.md:64](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/architecture.md#L64), [docs/desktop.md:78](https://github.com/RustKore/RustKore/blob/06bd838a279fcab0bbc0d4e7c62782b4ac59e950/docs/desktop.md#L78).

### Official record snapshot

- Source title: Validação em camadas
- Problem: Como validar configuração sem misturar erro de arquivo, conflito semântico e indisponibilidade momentânea?
- Motivation: not recorded
- Recommendation (not necessarily approved): not recorded
- State note: not recorded
- Evidence: none recorded
- Registered alternatives: none recorded

### Previous English Discord copy (exact snapshot)

- **Title:** Layered configuration validation
- **Question:** How should configuration validation distinguish file errors, semantic conflicts, and temporary unavailability?
- **Discussion:** Discuss how these failure categories should be distinguished and communicated to users.
- **Conclusion:** none
- **Alternatives:** none
- **Current approval metadata:** approved; source revision 1; hash freshness does not attest to semantic agreement with the client spec.

### Proposed English publication (draft; not approved)

- **Title:** Layered configuration validation
- **Question:** How should configuration validation distinguish file errors, semantic conflicts, and temporary unavailability?
- **Context:** The official record contains no separate motivation; no additional context is inferred.
- **Established direction:** No closure unit is approved in the current record.
- **Current recommendation (not an approval):** No recommendation is recorded.
- **Alternatives and trade-offs:** No alternatives are recorded.
- **Evidence:** No evidence is recorded.
- **Discussion prompt:** Discuss how these failure categories should be distinguished and communicated to users.
- **Official conclusion:** None (no architectural conclusion is recorded).
- **Discord status:** Open (unchanged; do not archive absent official closure).
- **Official record update:** Not applied; this is a review proposal.
- **Discord update result:** Not applied; the existing topic and discussion remain unchanged pending real editorial approval.
- **Change and rationale:** The current English copy is retained as the wording baseline; the proposed context/state block adds only source-backed distinctions and explicitly records missing material.

## Cross-record findings

- **D14:** one approved unit, zero pending closure units. Evidence states YAML selection does not imply library, subset or schema. Existing source recommendation/state note and four alternatives still describe format as open. Proposed copy removes those alternatives from the public discussion while retaining source history. Question state remains open in this pack; formal closure needs explicit human review of the record and conclusion.
- **D01:** one approved scope unit and no pending unit. The current client specification documents milestone boundaries, but the official record has no conclusion. The draft captures the documented direction and keeps closure open for reviewer confirmation.
- **D31:** one approved audience unit and no pending unit. The current client specification confirms common users, advanced users and three priority workflows. The draft records that direction and keeps closure open pending human confirmation that the entire question is resolved.
- **D16/D19/D45/D55:** Post-MVP; they remain public and discussable but do not block MVP implementation. **D34:** before public launch. **D56:** an MVP validation criterion with user evidence still missing.
- Records with no motivation, recommendation, evidence or alternatives remain explicit about those gaps. Existing implementation or task association was not used to invent approval or architectural rationale.

## Approval and publication status

- Every proposed copy in this package is **awaiting an authorized human reviewer**. This is separate from the existing approval state of the prior copy. No reviewer identity or authorization reference is supplied here.
- Current publisher/outbox can update existing topics without replacing them, but the current copy model cannot persist all context, evidence, trade-off and traceability fields above. A separately reviewed implementation must extend the model, editor, approval hash and rendering before these full drafts can be approved/published.
- After approval, updates must use the existing publisher/outbox and preserve the existing thread and starter-message IDs. No topic is recreated; no comments are synchronized.
- A semantic traceability check should map exact spec paragraphs containing each D-ID to a digest stored with the reviewed copy. A changed paragraph should mark only the D-IDs in that paragraph as needing review; no code path may alter decision state or approve editorial copy automatically.
- The current review endpoint records the authenticated collaborator in updated_by and reviewed_by; it has no explicit delegated-agent identity. Do not use the account of a human who did not review. Any delegated review model needs an authenticated agent identity plus scoped human delegation, exact content/spec digests, expiry and immutable audit history; it must not permit an agent to approve its own changes without human grant.
