# RustKore APP bot roadmap

This roadmap records the approved sequence. BOT-M0, BOT-M1, and BOT-M2 are complete locally; BOT-M3 is the current implementation scope. Later milestones are not implemented here.

| Milestone | Scope                                                                           |
| --------- | ------------------------------------------------------------------------------- |
| BOT-M0    | Audit infrastructure, knowledge sources, and cost feasibility                   |
| BOT-M1    | Foundation, contracts, security, and budget                                     |
| BOT-M2    | Deterministic queries                                                           |
| BOT-M3    | Discord HTTP interactions (`/ask` and message commands)                         |
| BOT-M4    | Public documentation and code retrieval                                         |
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
- Architecture answers come only from the public question index and public C4 model; discussion, approved definition, and implementation state remain distinct.
- GitHub questions use the verified local public issue/release snapshot and report its observation time. Pull request listings are unavailable because no authorized PR cache exists; each request does not trigger a GitHub call.
- MCP responses describe the existing command catalog and lifecycle requirements. They never execute a command or grant permission to do so.
- The query module does not call an AI provider. Ambiguous questions remain structured as ambiguous for a later milestone.

### BOT-M2 deterministic inventory

| Intention                                                                      | Read source                                              | Public response boundary                                                                                                                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project purpose, language, repositories, website, participation, current state | RustKore and RustKore-DEV READMEs; canonical dashboard   | Static facts with repository or dashboard citation                                                                                                                        |
| Open architecture questions and `Dxx`                                          | Public architecture question index                       | At most 50 source rows and 8 listed questions, with 10 component and 10 task references per question; includes public Discord topic links                                 |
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
