# RustKore APP bot roadmap

This roadmap records the approved sequence. Only BOT-M1 is in scope for the current implementation; later milestones are not implemented here.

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

### Budget boundary

The Workers AI free allocation is shared at Cloudflare account level. The BOT ledger caps only BOT reservations; it cannot reserve or observe neurons consumed by unrelated account workloads. Workers Free rejects requests after its free AI allocation is exhausted (`3036`/429), so no paid fallback is part of this design. Keep the account on Workers Free and do not enable Paid billing, AI Gateway credits, or a commercial provider. Confirm account plan and other Workers AI usage before BOT-M5. The same shared-account caveat applies to Workers requests and D1 rows: free-tier exhaustion causes errors and can affect the existing application, so BOT-M2 must measure D1 row reads/writes and preserve headroom before any activation.

On current published Workers Free limits, the account has 100,000 Worker requests/day, 10 ms CPU/request, and 50 subrequests/request. D1 Free includes 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage. These are shared limits; the code-level budget is not a cap on deterministic requests or total platform usage. The D1 ledger adds one receipt insert per accepted request, plus one inference reservation and one settlement update for each provider attempt, with indexes adding row writes. No production usage baseline was available in this local implementation, so it does not claim that operational headroom has been measured.

### BOT-M2 entry criteria

1. BOT-M1 tests pass, including parallel reservations, duplicate events, UTC rollover, uncertain outcomes, simulated provider failures, and both independent kill switches.
2. A reviewed deterministic query inventory identifies each public source, response fields, freshness, and citation format; every query is parameterized and bounded.
3. The exact source allowlist and authorized Discord contexts are documented, including how replies, threads, and references are resolved without reading unrelated conversation history.
4. D1 row-read/write and Worker CPU/subrequest budgets are measured against the existing operational traffic and shown not to threaten it.
5. The production HMAC secret lifecycle and migration approval path are documented; all bot switches remain off until separately authorized.
