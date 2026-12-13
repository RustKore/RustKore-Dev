# RustKore APP bot roadmap

This roadmap records the approved sequence. BOT-M0 through BOT-M5 are complete locally on `codex/bot-m1-foundation`; BOT-M5 remains gated by the disabled BOT/AI switches and has not invoked the provider. BOT-M6 and later milestones are not implemented here.

| Milestone | Scope                                                                           |
| --------- | ------------------------------------------------------------------------------- |
| BOT-M0    | Audit infrastructure, knowledge sources, and cost feasibility                   |
| BOT-M1    | Foundation, contracts, security, and budget                                     |
| BOT-M2    | Deterministic queries                                                           |
| BOT-M3    | Discord HTTP interactions (`/ask` and message commands)                         |
| BOT-M4    | Pinned public documentation and code retrieval                                  |
| BOT-M5    | Workers AI integration, only if the zero-additional-cost gate remains satisfied |
| BOT-M6    | Gateway, conversation context, and reactions                                    |
| BOT-M7    | Cache, efficiency, evaluations, and security hardening                          |
| BOT-M8    | Pilot and deployment                                                            |
| BOT-M9    | Worker coordination and communication                                           |

## BOT-M1 contracts

- HTTP and Gateway adapters must normalize into the same `BotRequest` and pass an explicitly authorized public context. Neither transport exists in M1.
- Kill switches (`BOT_ENABLED`, `BOT_AI_ENABLED`, `BOT_GATEWAY_ENABLED`) default to disabled and only the literal value `true` enables a mode. Gateway availability is independent from HTTP planning.
- The single D1 table `bot_request_ledger` stores HMAC-SHA-256 request/actor keys, UTC day, bounded attempt number, state, token-derived neuron estimates, and timestamps. It never stores message text, raw Discord IDs, URLs, or personal data. Receipts have a 30-day TTL; each accepted request deletes at most 16 expired rows so cleanup work is bounded. This is lazy cleanup and may extend physical retention during quiet periods. Unresolved reservations continue consuming that UTC day's budget and cannot be retried during that day.
- `reserveInference` uses one conditional insert statement; the daily budget check and unique active-actor index are enforced by D1, across isolates. The request receipt actor must match the reservation actor. The internal limit is 8,000 neurons/day, preserving the requested 2,000-neuron margin against the documented 10,000-neuron free allocation. A reservation remains consumed if provider outcome or usage is uncertain. Only provider code `3036` with HTTP 429 marks the UTC-day allocation circuit breaker. Other HTTP 429 responses are classified as temporary rate limits and keep the reservation uncertain; release is allowed only when the provider explicitly confirms that billable inference did not start.
- Estimated and effective usage use the current `gpt-oss-20b` rates (18,182 input and 27,273 output neurons per million tokens). The provider usage contract requires billable completion usage to include reasoning tokens; absent or invalid usage leaves the estimate reserved. The estimate reserves 95 neurons at the 4,000 input / 800 output maxima.
- Admission limits in memory are only early per-isolate controls. They do not replace D1's global budget/concurrency constraints. No AI binding, provider implementation, real inference, or background inference is enabled by this milestone.
- Prompt input is serialized as untrusted data; only citations pre-authorized in the request context can be supplied as evidence. The future model contract has no tools. M1 includes only a provider interface for simulation/contract testing.
- Metrics accept fixed event names and counters only. Do not log request/context objects, user IDs, message text, evidence excerpts, or provider bodies.
- Reactions are typed; participant feedback is separate from bot output and never launches inference. Operational bot reactions require a verified state.
- The HMAC secret is not configured in M1 and must be provisioned as a Workers secret before any adapter uses the ledger. Never rotate it in a rolling deployment: the current key schema has no dual-key bridge. Disable all BOT switches, stop admissions, retain the prior key while in-flight requests settle, then wait for the 30-day receipt horizon to expire before switching keys and re-enabling. A shorter or emergency rotation needs a reviewed versioned-key migration; do not silently reset actor/request hashes.

### Module map

- `src/bot/contracts.ts`: normalized request/context, validation, and privacy-preserving ledger keys.
- `src/bot/config.ts` and `policy.ts`: versioned behavior and fail-closed switches plus fixed budget parameters.
- `src/bot/planner.ts`: pure scope/result routing with deterministic and evidence-first paths.
- `src/bot/budget.ts`: sole D1-backed global budget, deduplication receipt, and concurrency reservation contract.
- `src/bot/limits.ts`: bounded in-isolate rate and event replay guard; transport adapters still must enforce their shared edge limit.
- `src/bot/inference.ts`: untrusted prompt envelope, output usage/error contract, and provider interface only.
- `src/bot/reactions.ts` and `metrics.ts`: typed reactions and privacy-safe fixed counters.
- `src/bot/discord-http.ts`: signed HTTP interactions, strict guild/channel checks, normalization, ledger admission, and deterministic query adaptation.

### Budget boundary

The Workers AI free allocation is shared at Cloudflare account level. The BOT ledger caps only BOT reservations; it cannot reserve or observe neurons consumed by unrelated account workloads. Workers Free rejects requests after its free AI allocation is exhausted (`3036`/429), so no paid fallback is part of this design. Keep the account on Workers Free and do not enable Paid billing, AI Gateway credits, or a commercial provider. Confirm account plan and other Workers AI usage before BOT-M5. The same shared-account caveat applies to Workers requests and D1 rows: free-tier exhaustion causes errors and can affect the existing application, so BOT-M2 must measure D1 row reads/writes and preserve headroom before any activation.

On current published Workers Free limits, the account has 100,000 Worker requests/day, 10 ms CPU/request, and 50 subrequests/request. D1 Free includes 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage. These are shared limits; the code-level budget is not a cap on deterministic requests or total platform usage. The D1 ledger adds one receipt insert per accepted request, plus one inference reservation and one settlement update for each provider attempt, with indexes adding row writes. No production usage baseline was available in this local implementation, so it does not claim that operational headroom has been measured.

### BOT-M3 implementation record

The implementation uses `POST /api/bot/interactions`, native Ed25519 verification, the existing receipt ledger, and an additional partial index for bounded per-actor/day counts. Daily admission defaults are 10 per actor and 250 globally, configurable downward/upward through bounded Wrangler variables with hard caps of 20 per actor and 500 globally. At the default global cap, receipt creation/completion and worst-case lazy cleanup could write at most about 4,500 D1 rows/day; this is an estimate that excludes reads by deterministic queries and existing operational traffic. The feature switches remain off. No Discord endpoint configuration, command registration, deployment, or remote migration was performed. See `docs/discord-bot-interactions.md` for the local procedure and delivery limitations.

### BOT-M4 entry criteria

1. BOT-M1 through BOT-M3 tests, type checks, lint, formatting, and Wrangler validation pass; AI remains disabled and every HTTP answer stays deterministic.
2. The Ed25519 public key and separate `BOT_LEDGER_HMAC_SECRET` are provisioned only through the authorized configuration path; no HMAC key is reused for Discord signature verification.
3. Discord's guild-scoped command inventory and the local plan have been independently reviewed; any future registration update targets only the two managed command IDs and preserves unrelated commands.
4. The public context allowlist and forum-parent checks match the intended production channels, including a review of Discord channel privacy and thread semantics.
5. Local measurements and a production-safe observation plan bound D1 reads/writes, Worker CPU, latency, body size, and edge limits; production capacity is not inferred from local tests.
6. The remaining HTTP deadline and interruption behavior are accepted: D1 admission is at-most-once, not an exactly-once delivery guarantee. All three BOT switches stay off until a separately authorized pilot.

### BOT-M2 knowledge boundaries

- Public task and progress reads reuse existing query logic. A currently valid reservation is not evidence that work was performed.
- PR #73 restricts the architecture-question index to authenticated platform users. BOT does not query/reconstruct Dxx records, counts, linked tasks/components, conclusions, or topic links; it directs users to the signed-in Architecture page. Anonymous C4 queries retain only public model data and filter links tied to question records.
- GitHub questions use the verified local public issue/release snapshot and report its observation time. Pull request listings are unavailable because no authorized PR cache exists; each request does not trigger a GitHub call.
- MCP responses describe the existing command catalog and lifecycle requirements. They never execute a command or grant permission to do so.
- The query module does not call an AI provider. Ambiguous questions remain structured as ambiguous for a later milestone.

### BOT-M2 deterministic inventory

| Intention                                                                      | Read source                                              | Public response boundary                                                                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project purpose, language, repositories, website, participation, current state | RustKore and RustKore-DEV READMEs; canonical dashboard   | Static facts with repository or dashboard citation                                                                                                                        |
| Open architecture questions and `Dxx`                                          | Authentication required                                  | BOT returns the sign-in page link without reading question rows or associated links. Public C4 is a separate query.                                                       |
| C4 architecture                                                                | Existing public architecture model read                  | BOT reads at most 100 elements, 200 relationships, and 500 model links/evidence rows; output is capped at 25 elements and 40 relationships                                |
| Task state, detail, dependencies                                               | Shared task dashboard state and public task detail query | State summary is aggregate; detail reads at most 100 dependencies each way, 25 submissions, and 50 activity rows; identities and lease fields are removed from BOT output |
| Active reservations and worker distribution                                    | Public reservation state in D1                           | Counts and at most 20 module buckets; no worker, agent, task, or lease identifiers; reservation is not proof of work                                                      |
| Integrated contribution count                                                  | Public collaborator/submission/integration records       | Aggregate counts only; no collaborator or submission identifiers                                                                                                          |
| Ranking                                                                        | Existing public ranking read                             | At most 5 contributors; metric is integrated contribution count and is not presented as quality                                                                           |
| Recent activity                                                                | Existing public timeline action allowlist                | At most 5 events                                                                                                                                                          |
| Roadmap                                                                        | Actual feature status for active milestones              | At most 50 milestones; planned, developing, testing, and verified remain separate                                                                                         |
| GitHub issues and RustKore releases                                            | Verified local public snapshot table                     | At most 5 records; source observation time is returned and data older than 24 hours is marked stale                                                                       |
| Pull requests                                                                  | No authorized local PR listing source                    | Explicitly unavailable; no per-question GitHub request                                                                                                                    |
| MCP commands and worker guidance                                               | Shared MCP tool catalog and DEV README                   | Descriptive only; mutations are marked and `executionAuthorized` is always false                                                                                          |

The largest query families use five D1 statements for public task detail and four for the C4 model. Task status uses two statements; other database-backed intents use one, while static, ambiguous, and out-of-scope questions use none. Full aggregate counts still read rows from existing task or contribution tables, so row cost grows with project data. Local tests measured statement counts but do not expose production CPU or D1 row-consumption metrics. No HTTP subrequests or AI provider calls occur in BOT-M2.

### BOT-M3 local implementation record

BOT-M3 is committed locally as `f956f6f`. Review found that the proposed 10,000 daily request limit could generate up to roughly 20,000 receipt writes plus cleanup work, competing with operational D1 use. Admission is now 250/day by default (hard cap 500) and 10 per actor/day (hard cap 20). Each admitted request writes a receipt; completion is an update, and lazy cleanup deletes at most 16 expired receipts per request. At the global default, the conservative bound is about 4,500 D1 row write operations (250 inserts, up to 250 completion updates, and at most 4,000 lazy-cleanup deletions), plus reads and index work. This is an estimate, not a production measurement. The feature switches remain disabled.

### BOT-M4 source and retrieval contract

The allowlist is `docs/bot-knowledge-sources.json`; the generated artifact is `src/bot/knowledge-index.json`. The builder reads only `git show <pinned-sha>:<allowlisted-path>` and verifies the repository origin and exact `origin/main` SHA. To refresh, first fetch both repositories, review the changed sources, deliberately update the full revision pins and allowlist, then run:

```sh
node scripts/build-bot-knowledge-index.mjs --rustkore-repo /absolute/path/to/RustKore --dev-repo /absolute/path/to/RustKore-DEV --write
node scripts/build-bot-knowledge-index.mjs --rustkore-repo /absolute/path/to/RustKore --dev-repo /absolute/path/to/RustKore-DEV --check
```

The search is local, bounded lexical retrieval with a small bilingual synonym map. It has no D1 operations or subrequests. Deterministic answer, stale, unavailable, and out-of-scope results do not trigger static search. Evidence records keep source type separate from knowledge state, link to immutable revisions, mark source text untrusted, and cannot authorize execution. Roadmap status is derived from its referenced milestone metadata. A roadmap feature is not implementation evidence; integrated code does not by itself prove production availability. Current operational facts remain with BOT-M2's public D1 queries.

The pinned inputs for this index are RustKore `4019e9d0a7292fc669bf8a56d9996291ed05e117` and RustKore-DEV `63e821ec5e4f1dac7ab59ef2bc70d7b06b822f90`. Read-only upstream research used official OpenKore `master` at `b51aefa29f7051473877627607f4fba6e2fea123` on 2026-12-12, specifically `README.md`, `src/Utils/PathFinding.pm` (`PathFinding`), and `src/Actor/Player.pm` (`Actor::Player`). No OpenKore source is copied or indexed. The RustKore working tree contained a locally modified README during review; the builder intentionally reads only the pinned committed blob and leaves that file untouched.

### BOT-M5 entry criteria

1. BOT-M4 source allowlist, exact commit pins, generated index, and exclusion review are approved; generator `--check` reproduces the committed artifact.
2. Retrieval acceptance cases pass for PT-BR and English, including planned-vs-implemented state, source isolation, no-results, staleness, injection-shaped input, deduplication, and hard bounds.
3. Each evidence record carries an immutable citation, pinned revision, explicit state, limitations, an untrusted-source boundary, and `executionAuthorized: false`; no prompt or retrieved text can grant tools or permissions.
4. Deterministic BOT-M2 results bypass retrieval where already sufficient; no inference is introduced in M4, and all three BOT kill switches remain disabled.
5. A separate zero-additional-cost decision confirms current Cloudflare account plan, shared Workers AI allocation/use, effective spend ceiling, and provider/model limits before any BOT-M5 code can invoke inference.
6. Tests and the project's type, lint, format, and Wrangler checks pass. No live inference, billing change, deploy, or remote database change is required to meet these entry criteria.

### BOT-M5 implementation record

BOT-M5 adds the native Workers AI adapter, strict structured-output validation, evidence-bounded context, atomic reservation/settlement integration, and a deferred Discord path that edits the original response. The binding is declared in Wrangler, but all three BOT switches remain `false`; no real inference, deploy, remote command registration, migration, or Discord message was performed. Read-only Cloudflare dashboard inspection confirms the account's Free plan and shows recent Worker/D1 usage, but the Workers AI page did not expose aggregate Neurons for review; keep AI disabled until that usage can be confirmed. PR #73 makes the question index authenticated-only; the BOT stops Dxx/list requests before retrieval or inference and keeps C4 access limited to the public model with question-linked work filtered.
