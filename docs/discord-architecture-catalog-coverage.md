# Discord architectural decision coverage audit

> Historical audit snapshot. Its 2026-12-19 counts, migration status, and statements that D57/D59/D25/D36 are absent are superseded by the [2026-12-20 reconciliation](architecture-catalog-reconciliation-2026-12-20.md). Those identifiers now resolve to private drafts; their contents remain intentionally excluded.

## Scope and evidence

- Read-only production D1 inspection on 2026-12-19: 53 public `architecture_decisions`, all in `discussion`; four private drafts were counted but their content was not accessed. No official record was written.
- Read-only authenticated Discord API inspection on 2026-12-19: 12 active bot-owned topics in `#architecture`; their starter IDs match the public `discord_topic_url` values below. No post, reply, tag, or channel was changed.
- Product-scope evidence inspected: `RustKore/RustKore-MVP-Client`, branch `codex/mvp-baseline-r12-client` at `c57027e3602a8c5be78d093e0420f97e5868a1ea` (2026-12-15), especially `docs/architecture.md`, `docs/desktop.md`, and `docs/feature-roadmap.md`. This is a candidate specification branch, not `main`; it labels scope separately from implementation and technical approval. Treat its contents as constraints and evidence for review, not as proof that a formal DEV decision was approved.
- Current client repository check: `RustKore/RustKore`, `main` at `4019e9d0a7292fc669bf8a56d9996291ed05e117` (checked 2026-12-19), read-only. Its current `docs/` contains `roadmap.md` and `feature-roadmap.md`, but not the candidate `architecture.md` or `desktop.md`; no client files were changed. The earlier software-code inspection at `06bd838a279fcab0bbc0d4e7c62782b4ac59e950` (2026-12-15) is historical evidence, not a current-main pin.
- The existing architecture review records the OpenKore research source actually inspected: `https://github.com/OpenKore/openkore`, branch `master`, commit `46e91b7e90ae19a6a7a1e6a5020460a6d37f6c43`, observed 2026-12-17. The branch ref was rechecked on 2026-12-19 and still points to that commit; no OpenKore source paths were needed for this publication audit, and no upstream source was imported.

## Summary

- Public source records: **53**. Discord topics with official URL: **12**. Public source records without a Discord URL: **41**.
- All 53 are marked `discussion`. The 12 published records have individual review notes and draft copy in the [architecture publication review on PR #93](https://github.com/RustKore/RustKore-Dev/blob/03fff4e2b3000ed921e6ae96fd828b7456818acd/docs/architecture-discord-publication-review.md); that copy is not an architectural approval.
- The other 41 records each have a title and central problem/question, but no motivation, recommendation, evidence, alternatives, related-decision links, element links, work links, or community comments. Their record text is Portuguese. They are not safe candidates for official English posts until canonical content is reviewed and approved in RustKore-DEV.
- Four additional decision identifiers referenced by the MVP candidate—D59, D57, D25, and D36—were not found among the 53 public records. Four private drafts exist; their content was intentionally not inspected, so this is a public-catalog gap, not proof that no private draft exists.
- No missing topic was created. PR #93 provides the dynamic English-copy review workflow, but its migration and code are not deployed; production `discord_topic_url` adoption/correlation reconciliation is therefore still pending.

## Individual coverage matrix

| DEV record | Public title | State | Discord topic | Audit disposition |
|---|---|---|---|---|
| `D04` | When should the AI be evaluated? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095416357855264) | Keep open; narrow the question to scheduler timing/triggers. The MVP requires bounded evaluation but does not select a fixed cadence. Preserve its thread and replies. |
| `D06` | How should local and future global navigation be structured? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095419235278879) | Keep open; inter-map navigation is now in MVP. Focus the topic on planning, execution, progress and route context; preserve its thread and replies. |
| `D07` | Which navigation data, cost, and algorithms are needed? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095422204846294) | Keep open; MVP requires valid transitions and explicit failure handling but does not settle data, costs, caching or algorithms. Preserve its thread and replies. |
| `D14` | Which text format fits modular configuration? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095425069547592) | Source-state divergence: the MVP candidate says native YAML is approved under D14, while the public DEV record remains `discussion`. Preserve the topic; do not change official state until the record is reconciled. |
| `D49` | What canonical files and responsibilities should users see? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095428458283019) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D50` | What defaults and templates should be delivered? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095431344099369) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D51` | How should conditions, targets, units, and language be expressed? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095436616204289) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D52` | How should priorities and overlapping rules be resolved? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095440219250819) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D53` | How should profiles, absence, disablement, lists, and overrides work? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095443234951260) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D54` | How should config evolve without losing preferences? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095446208585902) | Review/update the existing topic in place using the individual PR #93 review; preserve its thread and replies. |
| `D55` | Optional visual configuration | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095460179943495) | Classify as Post-MVP per the candidate scope. This does not approve a GUI, toolkit or visual editor. Preserve the topic and replies. |
| `D56` | How will configuration usability be demonstrated? | `discussion` | [existing topic](https://discord.com/channels/1578496950393639105/1581095463090786366) | Treat the candidate-scope user-test requirements as validation criteria, not a separate approved design choice. Preserve traceability; reconcile the official question state before closure/archive. |
| `decision-086b3c5f-0a2d-45fc-be35-d40ce383780f` | Público e fluxos prioritários | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-0b1139e9-1685-45a8-ab94-411d6daed570` | Níveis de automação | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-0e0f2d70-1f7f-48ba-b18e-223749d8b995` | Parada e reconexão | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-146bd37e-16e2-484f-9ecb-39e22dd4c1a9` | Codecs e variantes | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-1c8abf22-fe67-475b-977c-7c37ce8c5e98` | Validação em camadas | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-1ef26259-88cb-4bbb-8ab6-20050d566818` | Modelo de processo | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-2122ac8e-7f3f-4b93-ab6f-f64c804d8402` | Combate e habilidades | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-27862e2e-cce0-496b-b18e-d93c9e883b98` | Inventário e itens | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-280a9c91-8feb-4d1e-b190-d10c5e1a0fc1` | Estratégia de testes | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-33248121-de0c-4373-96a0-4dd8b7b78a29` | Aceite reproduzível | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-372102a2-2895-42d8-a546-9e3984e01f51` | Objetivos, tarefas e ações | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-38a9d8ba-52ea-45e6-9ac3-defd5db58ee1` | Paridade por capacidade | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-3962599b-763e-497d-8fee-f375da268acf` | Prontidão e invalidação | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-3d343ac6-f351-4973-8e53-f0a104def8b6` | Experiência de interface | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-4ea98bb1-482b-41d3-80d9-b5be0fb82d7d` | Arbitragem e preempção | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-5b3ccefc-203a-4435-8ba5-28897df85805` | Reload | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-5b5221a8-0827-43a3-9058-ab5ff485d509` | API semântica e CLI | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-5c62ded0-288b-43ba-990f-013558a9d0c5` | Linguagem e extensões | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-627c9044-330a-487a-8e2b-58a46f82945e` | NPC e quests | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-73bb841f-a806-46ea-94dc-7ca0e0c8b52e` | Filas, limites e workers | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-7c33cbd6-7cd5-417c-bab5-91873468ffa8` | Autoridade e modos | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-93a63958-ca30-4134-a4f5-b3edd8e1b951` | Cooperação, party, guilda e troca | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-94268318-3c08-4e9d-8c97-91808a577619` | Distribuição e suporte | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-9afdb9b2-1ec1-4f82-9738-804af44fdabb` | Garantias do scheduler | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-9c2cdfbe-6a54-47c7-99dd-4dad790d8fed` | Portabilidade | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-a5ccf2f7-4e58-4c6c-8f9f-9f2d82287a87` | Observabilidade | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-ac401eb9-287a-4f2f-9009-86cf5d5e03ed` | Evidência, retry e cancelamento | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-af31f4df-7fc8-4a8a-924f-0d0dd8cae731` | Licença e atribuição | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-b41e4b7a-85b3-4c49-9e97-f3cd2d77e8af` | Contratos e versões | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-c704e7a1-b411-41d4-9691-83559a686628` | Migração de usuários | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-c9857b57-f0c6-44b0-993f-51b88320cb7b` | Metas de desempenho | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-cc385f76-e2aa-458f-8206-3057c78b1710` | Recorte Prototype/MVP | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-ccf193d5-eb78-4c2c-a522-355e1c612428` | Cobertura e releases | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-d3133e64-7a6c-48bf-928b-7994399f1e68` | Foundation e entregas | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-d3ff965b-24b7-4e9e-ac47-06610ca05a5c` | Perfil inicial rAthena | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-d43a5d06-3c61-4aeb-b86a-ae5da4003525` | Regras e variações de servidor | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-f1a624da-c7d4-4fdb-9ace-e974d0e895b5` | Recuperação e segurança de gameplay | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-f1d7cd3d-31ed-4656-9e86-30d3c5daba24` | Runtime de rede | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-f2dc8cd6-0083-424a-9d92-f6c9d3eb1535` | Proveniência de dados e assets | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-f8d90782-3501-40fa-8c75-5393b4fa4916` | Recursos, mapas e overlays | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |
| `decision-fa5f750c-c1b8-4e00-b793-59e67e6ee5a9` | Estado, ordem e relógios | `discussion` | — | Not ready to publish: canonical English copy and supporting decision content are absent; enrich/review the official record first. |

## Review of the twelve existing posts

| Decision | Current evidence and MVP comparison | Required publication treatment |
|---|---|---|
| **D04** | Open; scheduler timing is not fixed by the MVP. The candidate requires bounded, non-blocking work. | Keep open; ask about cadence/triggers without asserting a cadence. |
| **D06** | Open; inter-map navigation is in MVP, while planning/execution/progress contracts still need evidence. | Keep open; remove stale “future global” wording. |
| **D07** | Open; MVP requires global navigation but does not settle map data, cost, cache, or algorithm choices. | Keep open; present only alternatives supported by the record. |
| **D14** | Source conflict: DEV record remains discussion while the MVP candidate specifies native YAML as approved. | Do not announce file-format selection as open or change state in Discord. Reconcile the official record first. |
| **D49** | Open configuration file and responsibility boundaries. | Keep independent; focus on organization. |
| **D50** | Open defaults, templates, and discoverability. | Keep independent; no empty/admin fields. |
| **D51** | Open condition, target, unit, and language semantics. | Keep independent; avoid inventing a DSL. |
| **D52** | Open priorities and deterministic conflict handling. | Keep independent; separate config precedence from action arbitration. |
| **D53** | Open profile and override composition. | Keep independent; retain explicit composition trade-offs. |
| **D54** | Open schema evolution and safe updates. | Keep independent; preserve user configuration. |
| **D55** | DEV state is discussion; MVP candidate places visual configuration after MVP. | Retain the topic and label Post-MVP; do not imply MVP commitment. |
| **D56** | DEV state is discussion; candidate treats usability as validation evidence/criterion. | Reframe as a validation criterion only after the official record is reconciled; do not silently close it. |

## Public records without Discord topics

All entries below are public `discussion` records with the common completeness gap above. These are listed individually so they cannot be mistaken for already-published topics. No source text was rewritten and no state was changed.

| DEV record | Title | Publication decision |
|---|---|---|
| `decision-086b3c5f-0a2d-45fc-be35-d40ce383780f` | Público e fluxos prioritários | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-0b1139e9-1685-45a8-ab94-411d6daed570` | Níveis de automação | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-0e0f2d70-1f7f-48ba-b18e-223749d8b995` | Parada e reconexão | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-146bd37e-16e2-484f-9ecb-39e22dd4c1a9` | Codecs e variantes | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-1c8abf22-fe67-475b-977c-7c37ce8c5e98` | Validação em camadas | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-1ef26259-88cb-4bbb-8ab6-20050d566818` | Modelo de processo | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-2122ac8e-7f3f-4b93-ab6f-f64c804d8402` | Combate e habilidades | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-27862e2e-cce0-496b-b18e-d93c9e883b98` | Inventário e itens | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-280a9c91-8feb-4d1e-b190-d10c5e1a0fc1` | Estratégia de testes | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-33248121-de0c-4373-96a0-4dd8b7b78a29` | Aceite reproduzível | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-372102a2-2895-42d8-a546-9e3984e01f51` | Objetivos, tarefas e ações | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-38a9d8ba-52ea-45e6-9ac3-defd5db58ee1` | Paridade por capacidade | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-3962599b-763e-497d-8fee-f375da268acf` | Prontidão e invalidação | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-3d343ac6-f351-4973-8e53-f0a104def8b6` | Experiência de interface | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-4ea98bb1-482b-41d3-80d9-b5be0fb82d7d` | Arbitragem e preempção | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-5b3ccefc-203a-4435-8ba5-28897df85805` | Reload | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-5b5221a8-0827-43a3-9058-ab5ff485d509` | API semântica e CLI | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-5c62ded0-288b-43ba-990f-013558a9d0c5` | Linguagem e extensões | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-627c9044-330a-487a-8e2b-58a46f82945e` | NPC e quests | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-73bb841f-a806-46ea-94dc-7ca0e0c8b52e` | Filas, limites e workers | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-7c33cbd6-7cd5-417c-bab5-91873468ffa8` | Autoridade e modos | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-93a63958-ca30-4134-a4f5-b3edd8e1b951` | Cooperação, party, guilda e troca | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-94268318-3c08-4e9d-8c97-91808a577619` | Distribuição e suporte | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-9afdb9b2-1ec1-4f82-9738-804af44fdabb` | Garantias do scheduler | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-9c2cdfbe-6a54-47c7-99dd-4dad790d8fed` | Portabilidade | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-a5ccf2f7-4e58-4c6c-8f9f-9f2d82287a87` | Observabilidade | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-ac401eb9-287a-4f2f-9009-86cf5d5e03ed` | Evidência, retry e cancelamento | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-af31f4df-7fc8-4a8a-924f-0d0dd8cae731` | Licença e atribuição | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-b41e4b7a-85b3-4c49-9e97-f3cd2d77e8af` | Contratos e versões | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-c704e7a1-b411-41d4-9691-83559a686628` | Migração de usuários | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-c9857b57-f0c6-44b0-993f-51b88320cb7b` | Metas de desempenho | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-cc385f76-e2aa-458f-8206-3057c78b1710` | Recorte Prototype/MVP | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-ccf193d5-eb78-4c2c-a522-355e1c612428` | Cobertura e releases | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-d3133e64-7a6c-48bf-928b-7994399f1e68` | Foundation e entregas | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-d3ff965b-24b7-4e9e-ac47-06610ca05a5c` | Perfil inicial rAthena | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-d43a5d06-3c61-4aeb-b86a-ae5da4003525` | Regras e variações de servidor | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-f1a624da-c7d4-4fdb-9ace-e974d0e895b5` | Recuperação e segurança de gameplay | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-f1d7cd3d-31ed-4656-9e86-30d3c5daba24` | Runtime de rede | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-f2dc8cd6-0083-424a-9d92-f6c9d3eb1535` | Proveniência de dados e assets | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-f8d90782-3501-40fa-8c75-5393b4fa4916` | Recursos, mapas e overlays | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |
| `decision-fa5f750c-c1b8-4e00-b793-59e67e6ee5a9` | Estado, ordem e relógios | Hold: first establish the canonical English copy, current scope, and decision-specific alternatives/trade-offs in RustKore-DEV; then review eligibility. |

## Additional public-catalog gaps

| Candidate decision | Evidence in MVP candidate | Current DEV/Discord evidence | Treatment |
|---|---|---|---|
| D59 — Framing and message matrix | Referenced by `docs/architecture.md` transport/profile contract and feature acceptance. | No public decision found by this identifier or a verified cross-reference; no Discord topic. Private drafts were not inspected. | Keep as a candidate gap; do not create a Discord topic without an official public record and canonical copy. |
| D57 — Send commitment | Referenced by `docs/architecture.md` operation lifecycle and uncertain outcomes. | Same limitation. | Same. |
| D25 — Persistence and secrets | Referenced by the candidate’s persistence/secret-storage constraints. | Same limitation. | Same. |
| D36 — Security and privacy | Referenced by the candidate’s security/privacy requirements. | Same limitation. | Same. |

## Source-constrained decision review

The candidate specification was read as a product-scope proposal and checked against the public DEV state. It does not authorize changing any decision record. The source statements below are constraints that can sharpen future discussions; proposed wording in PR #93 remains editorial copy awaiting approval, not an architectural decision.

| Record(s) | Evidence in the candidate specification | What remains open or inconsistent | Treatment in this preparation |
|---|---|---|---|
| D04 | `docs/architecture.md`, “Operations and automation”: bounded scheduling; D02/D03/D04/D60 remain open. | Evaluation cadence/event triggers are not selected. | Keep open; scope the question to timing/triggers. Do not state a cadence as decided. |
| D06 | `docs/architecture.md`, “Gameplay and configuration”: inter-map navigation and local/global navigation constraints are in MVP; D06/D07 remain contract gates. | Planning, execution, route context, progress and failure behavior remain design questions. | Keep open; remove obsolete “future global navigation” wording. |
| D07 | Same section: valid known transitions, stale/inaccessible/blocked routes and forced movement are explicit constraints. | The candidate does not settle map data, cost, cache or pathfinding algorithm. | Keep open; present those trade-offs only as discussion alternatives. |
| D14 | `docs/architecture.md`, “Gameplay and configuration”: “Native YAML is approved under D14”; schema and semantics remain under D49–D54/D62. | Public DEV D14 still has state `discussion` and asks for a format. | Flag source-state divergence. Do not close D14 or alter the official state from code or Discord. |
| D49–D54, D62 | Same section: modular native YAML, typed preparation, explicit versions, deterministic composition, diagnosable conflicts, no silent preference overwrite; schema, parser, vocabulary, defaults, precedence and composition remain open. | These constraints do not choose a final file split or all override/list/profile semantics. | Existing public topics are suitable for focused discussion; keep each record and thread independent. |
| D55 | `docs/desktop.md` is labelled post-MVP; `docs/architecture.md` says visual configuration is later and shares the canonical model. | No GUI, toolkit, timing or implementation is approved by scope text. | Classify as Post-MVP in editorial copy only; preserve the source record and thread. |
| D56 | `docs/architecture.md`, “Gameplay and configuration”: usability requires tests for a complete routine, recovery, conflicts and diagnostics. `docs/feature-roadmap.md` defines configuration usability evidence. | The public record remains an open question; adoption of the candidate criterion is not recorded as an official DEV state change. | Present as a validation criterion for review, not an independent architecture decision. Archive only after the official question lifecycle is reconciled. |
| D59 | `docs/architecture.md`, “Runtime and protocol”: a profile matrix must cover phases, sources, fields, limits, failures and fixtures. | No public DEV record with a verified D59 mapping was found. | Record the public-catalog gap; do not create a Discord topic. |
| D57 | `docs/architecture.md`, “Operations and automation”: operation contracts cover authority, evidence, correlation, deadlines, cancellation, retries, reconciliation and unknown outcomes; uncertain non-idempotent sends must not be blindly repeated. | No public DEV record with a verified D57 mapping was found. | Record the public-catalog gap; do not create a Discord topic. |
| D25, D36 | `docs/architecture.md`, “Validation” and `docs/desktop.md`: persistence/secrets, least authority, topology/shared contracts and extension security are referenced. | No public records with verified D25/D36 identifiers were found; similar UUID titles are not a safe crosswalk. | Record the identifier gaps. Do not map by topic resemblance or expose private draft contents. |

For the 41 UUID-only public records, the catalog itself provides Portuguese title/problem text but no public D-number, motivation, recommendation, evidence, alternatives, related decisions, architecture-element links, work links or community comments. The candidate spec has broad constraints but no verified per-record UUID crosswalk. This means the missing information is not merely English phrasing: a public ID/source crosswalk and a decision-specific evidence link are required before specification facts can be attached to any one UUID. Until those are recorded in the official DEV workflow, the records remain incomplete and none is safe for automatic Discord publication.

## Cross-cutting source and delivery findings

- Production uses the pre-PR #91 schema (D1 migration ledger ends at `0049_decision_identity_associations.sql`; PR #91 contributes migrations `0050`–`0053`, and PR #93 contributes `0054`–`0055`). The current production public question endpoint returns authentication required, and the formal decision endpoint returns 410 while deliberation is disabled. Do not activate or infer new publication behavior from unmerged code.
- The twelve architecture records have `discord_topic_url`, but production `discord_entity_links` contains no `discussions` links. PR #93 implements cautious adoption/reconciliation; it is not yet operating in production. Preserve existing Discord IDs and replies when that change is later deployed.
- The 41 unlinked records have no approved canonical English copy. The PR #93 editorial workflow is the intended approval path; keep formal deliberation disabled and do not publish these records by bypassing that gate.
- The current public forum has 12 bot-owned active topics. `#discussions` has no active topic; this is not evidence of a broken pipeline because it is a community-created discussion forum, not a source-record feed.

## Activation conditions

1. After independent approval and authorized merges, apply migrations `0050`–`0055` in order (PR #91: `0050`–`0053`; PR #93: `0054`–`0055`), then deploy. This audit does not authorize merge or deploy.
2. Reconcile the canonical public records and English copy through the authorized RustKore-DEV workflow. Resolve D14 and D56 source-state differences explicitly. Do not convert editorial review into architectural approval.
3. Preserve the original 12 topic IDs and existing replies; let the shared outbox validate each official URL/correlation before in-place refresh.
4. Keep AI, Gateway, M4, delivery, backfill, and formal deliberation disabled until each is separately activated under the approved runbook. No closed-history backfill.
