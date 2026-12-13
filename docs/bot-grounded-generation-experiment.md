# RustKore APP grounded generation experiment

Status: local experiment only. It is not wired into Discord HTTP or Gateway and has not been deployed. A separately authorized recovery proof made two real GPT-OSS-20B calls through the isolated local Worker and native binding; both responses were rejected, and the runner stopped. See [the recovery proof results](bot-grounded-recovery-proof-results.md). The current product route and its production configuration are unchanged.

## Why this path exists

The deterministic lookup and hybrid evidence selector pilots did not establish that free-form technical answers are reliable. This experiment treats BOT-M2 and BOT-M4 as evidence sources, then lets a model interpret, relate, and explain that evidence in natural language. The model does not own database access, source URLs, permissions, or facts outside the retrieved records. Structural citation validation is not a factual-accuracy guarantee.

Unlike the current deterministic product route, the experiment does not use a phrase list to decide that an unfamiliar question is irrelevant and does not return a deterministic lookup as a way to avoid inference. Simple greetings and acknowledgements remain local social handling. Other requests enter the grounded path; the model may classify an unrelated request, request bounded evidence, ask for clarification, or compose an answer.

## Local flow

1. The caller admits and deduplicates the request through the existing BOT-M1 receipt and ledger.
2. The experiment gathers BOT-M2 public query results and BOT-M4 textual/C4 evidence. A supported deterministic result is included as evidence rather than returned as the final response.
3. The first model call interprets the request and either composes an answer or requests one to three named read-only lookups. At most one lookup may query public operational data.
4. The backend validates each lookup and runs only the existing public query/retrieval functions. No SQL, URL fetch, shell, MCP mutation, administrative API, or GitHub write surface is exposed.
5. When the model requested tools, one final model call composes an answer from the combined evidence. There are no retries, model fallbacks, or free-form fallback after validation failure.
6. The backend accepts only references that identify evidence actually supplied to the model, resolves their URLs from the trusted source records, enforces the message length, and records model-reported usage in the existing ledger. Unknown or uncertain provider outcomes retain conservative reservations.

The context resolver requires exact server, channel, conversation and actor-key agreement. It sends at most four bounded snippets; conversation text only resolves references and is never treated as verified project knowledge. Obvious Discord mentions, email addresses and phone-like strings are redacted from submitted question/context text. All user and retrieved content remains untrusted input.

## Quality-oriented limits

The experiment uses a 96,000-token hard input ceiling and 3,200-token maximum output per inference, with high reasoning. The models' published 128k windows are larger; 96k preserves headroom while supporting larger evidence sets and room for reasoning tokens. It allows at most two model calls and three distinct tool calls per question. These are per-request abuse and budget bounds, not a target throughput. D1 public-data reads are limited to one per request; knowledge retrieval may run up to three bounded searches. The existing global Neuron ledger remains authoritative for admission.

The pre-call reservation uses UTF-8 input bytes plus a 256-byte margin as a conservative upper bound on input tokens; it is not an exact tokenizer. Provider usage is reconciled after completion. If usage is missing or completion is uncertain, the existing conservative ledger behavior remains in force.

| Model                     | Neurons for one maximum-sized inference (96k input + 3.2k output) | Maximum two-call turn |
| ------------------------- | ----------------------------------------------------------------: | --------------------: |
| `@cf/openai/gpt-oss-20b`  |                                                             1,833 |                 3,666 |
| `@cf/openai/gpt-oss-120b` |                                                             3,273 |                 6,546 |

The existing internal daily cap remains 8,000 Neurons with a nominal 2,000-Neuron margin against the published 10,000-Neuron Workers Free allocation. A maximum-size two-call 120B turn fits inside that internal cap; multiple requests still compete atomically for the same daily pool. Other Workers AI consumers on the account are not represented in this app ledger.

Admission limits are proportional abuse controls, not inference-saving controls: global default 250/day (hard cap 500), actor default 40/day (hard cap 100), plus the existing early per-minute guard. The actor setting is raised from 10 to 40; global and Neuron ceilings remain. None of these limits imply that these request counts will be reached.

## Model options and financial boundary

Cloudflare's current model pages list GPT-OSS-20B and GPT-OSS-120B as hosted Workers AI models with 128k context, reasoning and function calling. GPT-OSS-20B is positioned for lower latency; 120B for higher-reasoning general purpose use. Published rates are 18,182/27,273 Neurons per million input/output tokens for 20B and 31,818/68,182 for 120B. This supports evaluating a larger model but does not establish that it answers RustKore questions better. Previous 20B free-form pilots had factual overreach; a prior 120B attempt failed adapter response validation, so neither establishes comparative answer quality. The later five-call approval was for constrained evidence selection, not free-form answer generation.

Other catalog entries may also merit later evaluation. For example, Cloudflare currently describes `@cf/zai-org/glm-4.7-flash` as multilingual, tool-capable and reasoning-capable with a 131k context; however, its compatibility with this adapter and its factual quality on RustKore have not been tested. It is not added as a fallback or selectable product model here. Deprecated models are excluded from consideration.

Workers AI's published plan rules state that Free includes 10,000 Neurons per UTC day and requests fail after that limit; Paid usage above the free allocation is billed, and AI Gateway unified billing/prepaid credits is another paid path. Local code review cannot verify the account's live plan, aggregate account consumption, or billing configuration. Therefore this experiment is not authorized for a real call yet: before any separately authorized pilot, verify the account is still Workers Free, confirm the native binding is the only path, confirm there is no Gateway/unified-credit path, and inspect aggregate daily usage. Never infer a zero-cost guarantee from a free allocation alone.

## Current evidence and limits

Local Vitest exercises answer composition with a fake provider, two bounded tool lookups, citations, invalid tools/citations, context isolation, budget estimates, and public-visibility behavior. These tests prove the backend contract and fail-closed behavior only. The recovery proof additionally demonstrated that the live GPT-OSS-20B binding returned prose rather than the required JSON twice; its movement answer included unsupported details. Neither the fake-provider suite nor those two outputs establish general model quality, production latency, or Cloudflare CPU use.

The generation adapter currently parses a strict JSON envelope from the model's text output. It does not rely on JSON Schema or native structured output; invalid JSON is rejected without a second corrective call. The existing Responses binding is reused. Local testing uses a provider stub because invoking a Workers AI binding from local Worker development can still make a remote inference call.

## Proposed real evaluation (separate authorization required)

The first recovery proof is complete and failed its output-contract/grounding criteria. Do not treat the older proposed 20B/120B comparison as currently authorized by this experiment. A future real run requires separate review and authorization after a concrete adapter/quality correction; do not repeat the same request/format failure. Preserve the old ledgers and uncertain reservations. Any later proof must use local D1, sequential execution, no retries/fallback, and stop on billing ambiguity, ledger inconsistency, protected-data exposure, or unsafe output.

Score factual correctness, evidence support, source identity, state distinctions, uncertainty, relevance, language naturalness, completeness and latency separately. Count invalid outputs and unsupported claims as failures. Review complete outputs, not only structural validation. Do not alter prompts or code during a frozen run.

## Files and operational boundary

The experimental service is `src/bot/grounded-generation.ts`; its tests are in `test/bot-grounded-generation.spec.ts`. The Workers AI native-binding text adapter is additive to `src/bot/workers-ai.ts`. Existing BOT-M1 budget defaults and the current Discord route remain intact. No migration, new service, dependency, production switch, Discord change, deploy, or real inference is part of this experiment.
