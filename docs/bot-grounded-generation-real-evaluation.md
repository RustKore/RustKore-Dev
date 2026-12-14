# Grounded generation: real evaluation record

**Status: stopped after two provider invocations.** This is a partial exploratory run, not a model-quality comparison. The evaluation stopped when the GPT-OSS-120B response could not be decoded and its usage became uncertain. Its 200-Neuron reservation remains uncertain in the isolated ledger. No retry or later case was run.

## Scope and frozen inputs

- Branch: `codex/bot-grounded-generation-experiment`; HEAD at start: `7152fef190dc0bc80c9bef142bfe5027bcb06631`.
- RustKore public source snapshot: `4019e9d0a7292fc669bf8a56d9996291ed05e117`. This is documentation/governance only; it contains no program source.
- RustKore-DEV knowledge index snapshot: `4875d44f34de13836045424fcdc1891faa9ffb4e`; it contains selected entries, not an index of the repository.
- Public C4 snapshot: `https://rustkore.dev/api/architecture/model`, observed `2026-12-13T19:00:53.251Z`; SHA-256 `bd4214be70a45d8fb4db9a823b54439e3fa6f869d1c9aec6a28b70942bf92794`; 20 public elements and 30 public relationships. Architecture decisions, questions, work links, comments, and private identity fields were excluded.
- The existing lexical index contains 27 entries. It is a selected catalog, not comprehensive repository indexing. Operational queries used only a disposable local D1; any fixture values are synthetic.
- The six questions, expected facts, disallowed claims, source scope, rubric, output caps, and reasoning settings were frozen before inference. Freeze SHA-256: `29ef2b567e0be3c6064286f34d40309f96612775171424013d25a87f0807ecd2`.

| Case                   | Frozen question                                                                                                                | Initial evidence IDs                                                                                                            | Initial retrieval |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| purpose                | O que é o RustKore e por que estamos desenvolvendo esse projeto?                                                               | none                                                                                                                            | no evidence       |
| difference             | Quais são as principais diferenças entre RustKore e OpenKore, considerando nossos objetivos arquiteturais?                     | `c4:rustkore`; `rustkore:README.md:# RustKore`; `rustkore:README.md:## Development`                                             | 3 sources         |
| movement               | Como deverá funcionar a movimentação de um personagem e como saberemos que ele realmente chegou ao destino?                    | none                                                                                                                            | no evidence       |
| lease-heartbeat        | Se um worker perder sua reserva de tarefa, o que acontece? O heartbeat consegue recuperá-la?                                   | `rustkore_dev:src/index.ts:mcp-heartbeat-lifecycle`; `rustkore_dev:src/task-state.ts`; `rustkore_dev:README.md:## Architecture` | 3 sources         |
| implemented-vs-defined | Which components are already implemented, which are only architecturally defined, and what evidence supports that distinction? | `c4:arbitration-execution`                                                                                                      | 1 source          |
| platform-discord       | Analise como a integração entre RustKore-DEV e Discord funciona e identifique uma limitação técnica relevante.                 | `rustkore_dev:integrations/discord/correlation.ts:correlation-marker-protocol`                                                  | 1 source          |

All six were frozen, but only `purpose` reached either model. The provider had no tool calls. The original 20B and 120B request for `purpose` received the same empty initial evidence and the same prompt settings: input reservation `3,278` tokens (2,766 UTF-8 bytes plus 512-byte margin), output cap 1,400, reasoning `medium`. No history was included.

## Actual provider results

### GPT-OSS-20B — `purpose`

Provider metrics: 599 input tokens, 210 output tokens; reasoning-token detail not separately returned. Ledger estimated 98 Neurons and settled 17. The usage-derived ceiling `ceil((599×18,182 + 210×27,273)/1,000,000)` is 17 Neurons.

Raw provider text, verbatim:

```json
{
	"kind": "answer",
	"status": "insufficient",
	"answer": "Não dispomos de fontes públicas que descrevam o que é o RustKore ou os motivos para seu desenvolvimento."
}
```

The backend rejected this as `invalid_model_plan`: its contract requires `kind`, `status`, `answer`, and `citations`, including an empty citations array for an insufficiency response. The answer is cautious in substance but was not accepted or shown as a valid grounded answer. It omitted the permitted knowledge search and there were no citations. This is an output-contract failure layered on a retrieval gap; it is not evidence that the fact is absent from all public sources.

The next 120B attempt at 19:05:19.587Z was rejected at admission as a duplicate before reaching the provider. That was a harness bug: `endsWith("20b")` classified `120b` as `20b`, producing identical actor and request identifiers. This rejection did not invoke the model and is not counted as an inference.

### GPT-OSS-120B — `purpose`

After fixing model identity and preserving the first attempt, the provider was invoked at 19:09:05.309Z. The adapter returned `invalid_provider_response`; the model response text and usage were not preserved. The application fallback was `Não foi possível concluir uma resposta fundamentada agora.` That fallback is backend text, not a model answer.

The adapter accepts a non-streaming Responses result with `status: "completed"`, numeric `usage.input_tokens` / `usage.output_tokens`, and decodable output text. The exact field that failed was not retained: the grounded caller discarded the adapter's sanitized diagnostic, and it records provider calls only after successful decoding. Therefore this is a provider/adapter decoding failure with unknown usage, not an evaluable 120B answer and not a proven model-quality failure.

The ledger retains the 200-Neuron estimate as `uncertain`, with no actual usage. It was not released. The evaluation stopped there; no other question or tool was submitted.

## Financial and ledger accounting

- Cloudflare dashboard: Workers Free, 10,000 Neurons/day; observed 109.28 used before the first inference, then 125.61 after the 20B call. The dashboard still showed 125.61 after the 120B invalid response and notes that usage reporting can lag; this does not prove the uncertain call consumed zero.
- AI Gateway unified credits were `$0.00`; no stored credit/debit card or auto-top-up was present. The harness uses only the native `env.AI` binding (`remote: true` in local Wrangler), local D1, and no Gateway, third-party API key, paid fallback, or provider selection fallback.
- Cloudflare's Free allocation plus hard-stop behavior prevents this native binding path from billing over the Free allowance. The account was far below 10,000 at the latest displayed reading. Because account usage is shared and may lag, the harness also preserves its own limits and reserves.
- Preserved ledger baseline: 75 rows; 973 Neurons reserved or settled across its history. For UTC day 2026-12-13, baseline was 72 used + 285 reserved = 7,643 available under the 8,000-Neuron internal ceiling.
- After this partial run, that day shows 89 used + 485 reserved = 7,426 available. The run-specific cumulative total is 17 settled + 200 uncertain = 217 of the 6,500-Neuron cap. The uncertain reservation remains outstanding; nominal run-cap remainder is 6,283, but the run is stopped and must not continue by bypassing the uncertainty.
- The local ledger retains the original rows and key. The original worktree was not changed by this evaluation; the separate local evaluation D1 contains the copied baseline and new receipts. No production D1, Discord, deployment, billing setting, or production switch was touched.

The dashboard increased by 16.33 between displayed readings while the ledger settled 17. These are not an exact reconciliation; dashboard timing/rounding and the later uncertain call prevent a precise account-level total. Provider-reported token counts and local Neuron estimates are recorded separately.

## Budget and latency

The reservation no longer assumes 96,000 input tokens per call. For each provider invocation it reserves the UTF-8 byte count of the exact serialized system/user messages plus 512 bytes as a conservative token proxy, plus that case's requested output-token cap. The proxy is explicitly not a tokenizer. Every continuation would resend and reserve the complete context again. In this run, only a 20B call's actual usage was returned. No token/usage measurement exists for 120B.

The harness did not time the provider call separately. For 20B, the first request began at `19:05:09.811Z` and the next model request began at `19:05:19.587Z`, giving a local end-to-end upper bound of about 9.8 seconds for the first response path, not a provider-only latency. For the failing 120B request, the local dispatch-to-persisted-result interval was about 1.55 seconds; provider latency is unknown. No latency comparison is supportable.

First-call reservations across the six frozen contexts summed to 839 Neurons for 20B and 1,679 for 120B (2,518 total). Any tool continuation would be separately charged using its full resent context. That estimate was below the 6,500 cap, but it does not justify proceeding while usage is uncertain.

## Coverage and failure attribution

- **Repository coverage:** 27 selected lexical entries; not exhaustive. RustKore's pinned snapshot has no implementation code. RustKore-DEV entries are pinned to an older snapshot and sample selected files only.
- **C4:** the current public snapshot was present in local D1, but lexical retrieval failed to select Navigation for the movement question. The architecture endpoint is a distinct authorized source; its presence did not guarantee relevant candidate selection.
- **Operational queries:** deterministic public query functions are available through a bounded read-only tool, but this run did not call them. Local fixture data must never be described as live production activity.
- **purpose:** evidence-selection failure (README source exists in the index but was not selected); model did not use its search tool; then a format validation rejection because `citations` was omitted.
- **movement:** known initial retrieval miss; not sent to a model, so no model conclusion was evaluated.
- **120B:** response decoder/adapter failure; raw output and safe diagnostic were not persisted, so the exact cause cannot be attributed more narrowly.
- **Other four questions:** frozen contexts exist, but were not sent. No answer quality can be scored.
- **Sources/tools consulted during actual model calls:** empty initial source list for `purpose`; no tool calls. The C4 and repository material listed in the table was frozen for later cases but never sent to a model.

## Conclusion

This is not a pass for either model. The one evaluable model text was cautious but rejected by the app's format contract and did not seek missing evidence. GPT-OSS-120B produced no reviewable response and left usage uncertain. There is no fair quality, speed, or cost comparison.

The main demonstrated limitation is the knowledge pipeline and harness, not proof that either model is intrinsically unsuitable: the initial retrieval missed relevant material; there is no comprehensive source index; the 20B did not request an available search; and the 120B response diagnostic was lost. Do not connect this generation path to `#bot-testing` yet. Keep the existing production path and switches unchanged. Before a separately authorized real run, inspect/reconcile the uncertain receipt through legitimate provider/account evidence, improve safe diagnostic persistence, and validate the adapter with captured non-sensitive provider metadata. Do not release the 200-Neuron reservation or repeat this 120B request merely to recover a response.

## Verification performed

- `npm test`: 584 Vitest tests and 63 Node tests passed.
- `npm run lint`: passed.
- `npx tsc --noEmit`: passed.
- `npx wrangler deploy --dry-run --config wrangler.bot-grounded-pilot.jsonc`: passed; local D1 and native AI binding shown, no deployment.
- `git diff --check`: passed.
- `node --check` for both pilot scripts: passed.

## Official pricing and model references

- [Workers AI pricing and Free allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [GPT-OSS-20B model contract](https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/)
- [GPT-OSS-120B model contract](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/)
- [Workers AI error codes, including account limit 3036](https://developers.cloudflare.com/workers-ai/platform/errors/)

The Cloudflare model pages list both GPT-OSS models with 128,000-token context windows, reasoning levels, and function calling. Their listed token prices correspond to the model-specific rates used by the reservation ledger. Pricing documentation says Free provides 10,000 Neurons per UTC day and further operations fail after the applicable free limit; Paid-plan excess is billed at `$0.011 / 1,000 Neurons`.
