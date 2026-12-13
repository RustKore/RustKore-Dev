# RustKore APP — grounded recovery proof results

**Outcome: stopped after two real GPT-OSS-20B invocations.** The proof did not pass. Recovery supplied relevant evidence, but the provider returned free-form prose outside the requested response contract twice. The first output had resolvable footnotes; the second used inline labels and unsupported detail. Both were rejected by the application, and the runner correctly stopped. No third invocation was made.

## Scope and isolation

- Branch: `codex/bot-grounded-generation-experiment`.
- HEAD before this task: `7152fef190dc0bc80c9bef142bfe5027bcb06631`.
- RustKore snapshot: `RustKore/RustKore`, `main`, `4019e9d0a7292fc669bf8a56d9996291ed05e117`.
- RustKore-DEV snapshot: `RustKore/RustKore-Dev`, `main`, `7152fef190dc0bc80c9bef142bfe5027bcb06631`.
- OpenKore research reference recorded for the project: `OpenKore/openkore`, `master`, `b51aefa29f7051473877627607f4fba6e2fea123`, observed 2026-12-12. This evaluation did not import or rely on OpenKore implementation source.
- All five prevalidation contexts were frozen before inference. Freeze SHA-256: `053474a851f39e5e70eb7f0e3eff90d40881139ed6ccef5c5e0886afc8b401b5`.
- The pilot used Wrangler's native `env.AI` binding, a disposable local D1 containing a copy of the preserved ledger, synthetic Discord requests, a local HMAC secret, and the fixed model `@cf/openai/gpt-oss-20b`. No production D1, endpoint, Discord credential, or deployment was used.
- The Cloudflare dashboard showed Workers **Free**. The daily meter showed `151.45 / 10k`; its model chart separately showed `285.75` for the selected view. To avoid relying on the lower display, the harness used `285.75` as the observed account-usage value. The harness confirmed only the native binding was present in the pilot config: no AI Gateway ID, external endpoint, paid fallback, or alternate provider.
- Cloudflare documents a 10,000-Neuron daily Free allocation, reset at 00:00 UTC, and rejection/failure of further inference after the applicable Free limit; overage billing applies to Paid plans. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/). Dashboard usage can lag, so this is evidence for the reviewed instant, not a guarantee about unrelated consumers afterward.

## Frozen prevalidation contexts

These are the evidence units actually assembled by `collectInitialGroundedSources` and serialized by `previewGroundedMessages`. They were local, pinned or public C4 data; no private architecture question/decision records were read. Fixture-backed operational queries, where relevant, were explicitly synthetic. No arbitrary URL, SQL, shell, or mutation tool was exposed.

| Case                         | Evidence delivered and relevant facts                                                                                                                                                                                                                                                                                                                                                                                                                                | Context size / hash                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Project purpose              | `foundation:rustkore` and `foundation:rustkore_dev`. RustKore README says it is an independent community-driven Rust reimplementation of OpenKore; goals include correctness, performance, resource use, maintainability through measurement. RustKore-DEV README says the platform coordinates contributions and is not the software itself.                                                                                                                        | 9,401 serialized bytes; `e6a5de12949add002bdd45bfc6091d02a3820a1dee921798907134490c243af0` |
| Movement                     | Both foundations, `c4:navigation` and `rustkore:docs/feature-roadmap.json:navigation.movement`. C4 records a `NavigationPlan` contract and says a send/start confirmation does not prove arrival; C4 has no attached implementation evidence and records implementation state as not implemented. Roadmap says the current position remains the last server-confirmed location until acknowledgment, and rejection, timeout, or map change cancels the pending step. | 11,907 bytes; `ebb29b75536f3c3eda7cb6be6831093b4eb9328c092d388f63247430f9faa5e7`           |
| Heartbeat                    | Both foundations; `rustkore_dev:src/index.ts:mcp-heartbeat-lifecycle`; public contracts for `heartbeat`, `claim_task`, and related task operations. Code's update predicate requires claimed status, matching agent and lease ID, and both `lease_until` and `lease_max_until` to remain in the future. The MCP contract says an expired/missing/foreign lease is terminal and a heartbeat does not prove progress.                                                  | 20,135 bytes; `002bef571d4adfab4958e2fc5da7f24261ec4a821a438515eaf00e18774bbb1a`           |
| Project/platform distinction | The two README foundations plus public architecture/documentation sections. The RustKore repository contains software and planning; RustKore-DEV contains the coordination platform (Worker, D1, dashboard, OAuth, MCP).                                                                                                                                                                                                                                             | 16,916 bytes; `ad5b737271f17eed583f7955261fdca2efd5656e7d5b2ac3fd6bb9e7e941fb08`           |
| Discord integration          | Both foundations; public Discord integration README, `integrations/discord/correlation.ts`, and outbox documentation. The context distinguishes the persistent task-event outbox from the institutional publisher and describes the `rk1` fragment correlation format.                                                                                                                                                                                               | 14,505 bytes; `4ad3cbb58b82681a3329b67510cbacb4796f5930c2a7e9dd8ac6141f56d39f73`           |

All five had zero missing required source IDs and zero missing required evidence text. In this run, only `project purpose` and `movement` were sent to the model. The runner did not infer that the other three were evaluated merely because their contexts were prevalidated.

### Exact excerpts behind the prevalidation

- RustKore README: “An independent, community-driven Rust reimplementation of OpenKore”; goals include “Improve correctness, performance, resource consumption and maintainability through measurement”. [Pinned README](https://github.com/RustKore/RustKore/blob/4019e9d0a7292fc669bf8a56d9996291ed05e117/README.md)
- RustKore-DEV README: “The platform coordinates contributions; it is not the software itself”. [Pinned README](https://github.com/RustKore/RustKore-Dev/blob/7152fef190dc0bc80c9bef142bfe5027bcb06631/README.md)
- C4 Navigation: `NavigationPlan: origin, destination, map revision, and constraints → plan or reason`; “send confirmation and movement start do not prove arrival”. Public model observed at [the C4 model endpoint](https://rustkore.dev/api/architecture/model), with its content hash recorded in the ignored local freeze.
- Movement roadmap: “current position remains the last server-confirmed location until acknowledgment”; rejection, timeout, or map change cancels the pending step. [Pinned roadmap](https://github.com/RustKore/RustKore/blob/4019e9d0a7292fc669bf8a56d9996291ed05e117/docs/feature-roadmap.json)
- Heartbeat source: SQL update requires `status='claimed'`, `assignee_agent_id`, `lease_id`, `lease_until>unixepoch()` and `lease_max_until>unixepoch()`. [Pinned source](https://github.com/RustKore/RustKore-Dev/blob/7152fef190dc0bc80c9bef142bfe5027bcb06631/src/index.ts)
- Heartbeat public contract: an expired/missing/foreign lease means stop operations depending on that reservation; heartbeats do not prove development progress. [Pinned MCP tools](https://github.com/RustKore/RustKore-Dev/blob/7152fef190dc0bc80c9bef142bfe5027bcb06631/src/mcp-tools.ts)
- `rk1`: internal `Correlation` serializes as `rk1.kind.entityType.entityId.revision.sourceId.event` and is carried as a URL fragment on the stable Discord icon URL. This is platform code, not a RustKore gameplay feature. [Pinned source](https://github.com/RustKore/RustKore-Dev/blob/7152fef190dc0bc80c9bef142bfe5027bcb06631/integrations/discord/correlation.ts)

## Real invocations

Execution was sequential; no retry, fallback, or complementary tool call occurred. The provider returned usage for both completed calls, so both reservations were settled even though the content validator rejected both answers.

### 1 — Project purpose

- Question: `O que é o RustKore e por que estamos desenvolvendo esse projeto?`
- Evidence sent: the two README foundation units listed above; 9,401 serialized bytes.
- Tool calls: none.
- Reasoning: medium. Output cap: 1,600 tokens.
- Provider usage: 2,043 input; 749 output; reasoning token metric not returned.
- Estimated reserve: 224 Neurons. Actual settlement: 58 Neurons. Receipt: `settled`.
- Provider latency: not captured by this route version. Do not infer it from worker end-to-end timing.
- Parser/validator outcome: rejected as `invalid_model_plan`. The exact response was completed and metered; the response was saved verbatim before rejection.

Raw model output, verbatim:

```text
**O que é o RustKore?**
RustKore é uma re‑implementação em Rust, totalmente independente e conduzida por comunidade, do OpenKore ‑ o cliente e framework de automação para o jogo Ragnarok Online. Ele mantém a interface, a configuração e o formato de dados familiares do OpenKore sempre que possível, mas busca melhorar a correção, desempenho, consumo de recursos e mantenibilidade por meio de testes determinísticos e de medição¹.

**Por que o projeto está sendo desenvolvido?**
- **Preservar o comportamento reconhecido** do OpenKore, mas **corrigir bugs** e eliminar falhas de engenharia (p. ex., problemas de concorrência e inconsistência).
- **Melhorar desempenho** e reduzir o consumo de recursos em comparação à versão atual do OpenKore.
- **Suportar múltiplos sistemas operacionais** (macOS, Linux, Windows, incluindo Apple Silicon).
- **Separar a lógica de jogo da interface e da infraestrutura de colaboração**, permitindo mais flexibilidade.
- **Construir o cliente de forma incremental**, com testes determinísticos e limites claros de compatibilidade, o que facilita a entrega de recursos confiáveis.
- **Capacitar uma comunidade de desenvolvedores** a contribuir de forma coordenada através da plataforma RustKore‑DEV, que fornece tarefas, revisão e integração de código via GitHub OAuth e outras ferramentas².

¹ Fundação RustKore (README do repositório).
² Fundação RustKore‑DEV (README da plataforma colaborativa).
```

Assessment: Portuguese was readable, but the response was long and included unsupported claims: that the project intends to fix OpenKore concurrency faults, that the interface is familiar, and an unmeasured performance/resource comparison against current OpenKore. The sources support behavior/config/data-format compatibility as a goal, measurement-led quality goals, and the platform/software distinction; they do not support those stronger claims. The backend did not show this text because the adapter rejected it. Before the parser correction, the footnote labels did not satisfy the JSON contract. After the correction, a local test shows those two uniquely identified README footnotes can map to the supplied sources; the already-produced real response was not retroactively reprocessed or counted as accepted.

### 2 — Movement

- Question: `Como deverá funcionar a movimentação de um personagem?`
- Evidence sent: both README foundations, public C4 Navigation, and the pinned functional roadmap Movement unit; 11,907 serialized bytes.
- Tool calls: none.
- Reasoning: high. Output cap: 1,800 tokens.
- Provider usage: 2,565 input; 1,166 output; reasoning token metric not returned.
- Estimated reserve: 275 Neurons. Actual settlement: 79 Neurons. Receipt: `settled`.
- Provider latency: 8,944 ms; end-to-end local proof handler: 8,996 ms.
- Parser/validator outcome: rejected as `invalid_model_plan`; the provider gave source labels in prose, not the required JSON nor resolvable numbered citations. The proof runner stopped immediately afterward.

Raw model output, verbatim:

```text
**Como deve funcionar a movimentação de personagem no RustKore?**

|
| O movimento é desenhado como **um conjunto de três responsabilidades separadas** (C4 – Navigation):

| **Planner** | Retorna um *route* ou um motivo de falha. Ele **não** envia nenhum comando ao servidor; apenas calcula o caminho de forma definida pela lógica do jogo e pelas restrições do mapa. |
| **Executor** | Quando recebe o *route* do Planner, pode enviar **apenas um passo semântico" limitado** (por exemplo, “mover para a próxima coordenada”) ao servidor, coordenado pelo Scheduler. |
| **Progress Monitor** | Usa as observações do servidor para relatar: chegada, bloqueio, divergência ou necessidade de replanejamento. O monitor **não** faz suposições; ele apenas confirma o que foi realmente recebido. |

> *“Separates route planning, bounded step execution, and progress monitoring based on observations.”* (C4 Navigation – **Estado de Discussão**)

---

### Passos concretos que devem ser seguidos (feature‑roadmap – *Navigation.Movement*)

1. **Chamada de passo**
   - Só é enviada quando a posição atual do jogador e as *movement constraints* permitem o movimento (ex.: o campo está livre, não há bloqueios, etc.).
   - O jogador não pode enviar passos arbitrários; precisam ser “legais” no contexto atual do campo.

2. **Enfileiramento e envio**
   - O Executor envia um único passo “boundário” ao servidor, presumindo que ele será confirmado ou rejeitado.

3. **Confirmação do servidor**
   - A posição do personagem mantém o **último local confirmado** pelo servidor até que o passo seja confirmado.
   - Se o servidor confirma, a posição é atualizada para a nova coordenada.
   - Se o passo for rejeitado, houver timeout ou ocorrer uma mudança de mapa, o passo pendente é cancelado e a posição permanece a última confirmada.

4. **Monitoramento**
   - Após a confirmação, o Progress Monitor pode então notificar que o comando foi executado, que a posição mudou ou que o caminho precisa ser replanejado.

> *“A requested step is sent only when it is legal... current position remains the last server‑confirmed location until acknowledgment.”* (RustKore docs – **Planejado**)

### Estado atual

- **C4 Architecture** mostra a intenção de dividir a lógica em *Planner, Executor, Monitor* (*discussion*).
- O **roadmap** indica que a funcionalidade de “mensagem de passo, confirmação e cancelamento em caso de erro” está **planejada** mas ainda não implementada.

> *The current state of implementation is “planned” (feature‑roadmap) and “not implemented” (C4 Navigation).*

Em resumo, a movimentação no RustKore deve:

1. **Planejar** o caminho sem enviar nada ao servidor.
2. **Executar** apenas um passo legal por vez, garantido pelo scheduler.
3. **Confirmar** a posição apenas quando o servidor responder.
4. **Monitorar** e ajustar com base nas observações recebidas.

Até o momento, isso permanece como proposta arquitetural e não há código funcional publicado.
```

Assessment: it correctly conveyed the server-confirmed position and the planned nature of the roadmap, but it invented or over-specified implementation details (a Scheduler guaranteeing movement steps, field-free checks, executor workflow, notifications, and a specific decomposition as settled design). It also stated “not implemented” by combining roadmap `planned` with C4 metadata; the correct phrasing is that the roadmap plans the behavior and the public C4 snapshot records an implementation state, while this retrieval did not inspect RustKore implementation code (the pinned RustKore snapshot has no client code). The public README independently says there is no working client at that revision. These issues are factual-support/model interpretation failures in addition to the response-format failure.

## Ledger and account consumption

- Two real provider invocations, zero tool continuations, zero retries, zero fallback calls.
- Settled Neurons: `58 + 79 = 137`. Provider reported `2,043 + 2,565 = 4,608` input tokens and `749 + 1,166 = 1,915` output tokens. Reasoning-token detail was absent.
- Reservations were `224 + 275 = 499`; actual usage reconciled to 137. Both receipts are `settled`; no new uncertainty was created.
- A read-only SQLite query after stopping confirmed 26 historical settled inference receipts (747 Neurons) and 5 uncertain receipts (580 Neurons) remain. For 2026-12-12, the ledger has 521 settled + 95 held; for 2026-12-13, it has 226 settled + 485 held. The earlier 95-Neuron uncertain reserve is still present; no historic row was cleared or modified.
- The preserved local D1 started this UTC day at 89 liquidated + 485 reserved Neurons. After the two calls, its exact totals are 226 liquidated + 485 reserved = 711 committed under the 8,000-Neuron internal daily ceiling, leaving 7,289.
- The proof-specific actor shows 2 calls and 137 liquidated Neurons; there is no `finalLedger` footer because the harness stopped on the second response rejection, but the second response includes the ledger's 2-call/137-Neuron total and a settled receipt.
- Account meter/chart disagreed (151.45 daily meter vs 285.75 in the selected model chart). The pre-call guard used the larger 285.75 value. Even with the remaining pilot ceiling of 1,363 Neurons and the protected 2,000-Neuron margin, this was below the 10,000 Free daily allowance. No billing or plan setting changed. The invocation itself is through Free Workers AI and the platform documents hard failure after its Free limit.

## Code changes and verification

The implementation is isolated to the experimental branch. It adds unconditional README foundation evidence, 305 selected public index entries, pinned public-source discovery/read allowlists, bounded public C4 and BOT-M2 reads, dynamic semantic snippets for authorized repository symbols, input-proportional Neuron reservations, and safe provider diagnostics. The catalog is still a selected allowlist, not complete indexing. Public repository reads are restricted to listed repository/path/symbol entries and fixed SHAs. No access to private Dxx records, shell, arbitrary SQL, credentials, or mutable MCP tools was added.

Between the two calls, only the local parser was adjusted to resolve uniquely labeled supplied-source footnotes; no prompt or evidence context changed. After the second call, the prompt and runtime behavior were left unchanged; one existing diagnostic assertion was aligned with the newly specific `unexpected_fields` reason. The targeted grounded-generation module passed 15/15 tests; the native simulated HTTP integration target passed its selected proof case. Index reproducibility passed with 305 entries/11 source files (402.1 KiB index, 19.6 KiB catalog), and both remote revision checks matched their pins. TypeScript, lint, Node suite (63/63), dry-run, and `git diff --check` passed. Full Vitest did not pass: 587/596 passed and 9 failed in legacy routing/Gateway/comparison-harness expectations. The entire suite is not green.

The pre-existing historical pilot report was not overwritten. Raw local proof results, context freeze, D1, and HMAC remain in ignored `.bot-pilot/` / `.wrangler/` directories and were not staged.

## Conclusion

The corrected retrieval passed its content prevalidation; the failure was not caused by absent evidence for these two questions. It is not yet a working assistant: GPT-OSS-20B twice ignored the strict JSON envelope, and the movement prose contained unsupported specifics. The local footnote decoder change safely supports uniquely identifiable footnotes, but it did not solve the second response style. No third call was used after the repeated format failure.

Do not connect this path to the test channel yet. Keep the deployed deterministic route/configuration unchanged. The immediate blocker is provider-contract compatibility plus factual overreach, not lack of the five prevalidated sources. The 120B was not evaluated in this task; its prior uncertain receipt remains preserved.
