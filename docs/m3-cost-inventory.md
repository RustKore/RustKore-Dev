# M3 request cost inventory

This inventory describes the consolidated M1–M3 implementation. Statement counts are Worker-issued D1 statements, not D1 rows read or written. A D1 `batch()` contains several statements but is one binding call. Local `workerd` does not expose reliable `rows_read`/`rows_written` or CPU/memory metrics.

## Request path and measured costs

`handleFetch` checks request metadata and method, validates endpoint content types, performs a location-scoped Cloudflare admission check for MCP, admin bearer and web API traffic, checks declared body length, and then consumes the body stream only until the endpoint limit. It reconstructs a bounded request for downstream parsing. MCP requests are capped at 64 KiB, ordinary requests at 1 MB, and roadmap imports at 8 MiB. MCP protocol metadata, JSON-RPC structure and tool argument limits are validated before credential lookup when possible.

After admission, MCP authentication hashes the bearer token and performs one indexed token lookup. Invalid credentials therefore issue one D1 lookup after passing admission; blocked admission, malformed JSON, bad content negotiation, unsupported versions and oversized requests issue none. Last-use persistence is best effort and limited to one write per token per 15 minutes per isolate. The in-memory write gate is bounded to 10,000 entries.

| Operation or endpoint | D1 work and upstream calls |
| --- | --- |
| MCP initialize, discovery, ping, notifications | 0 D1; early IP admission. JSON parse/response work remains. |
| `tools/list` | 1 authentication SELECT; rate check after authentication. |
| `list_tasks` | Authentication SELECT + 1 paginated task SELECT. |
| `claim_task` success or repeated claim | Authentication SELECT + one 3-statement batch. Repeated claims return the existing reservation without extending its lease. Empty/cap/race outcomes add one state SELECT. |
| `heartbeat` | Authentication SELECT + conditional UPDATE. A redundant/capped heartbeat falls back to one indexed lease SELECT; it does not write or invalidate dashboard cache. Effective renewal invalidates the local dashboard cache. |
| `release_task` | Authentication SELECT + one 3-statement conditional batch. |
| `submit_task` | Authentication SELECT + lease SELECT + conditional submission INSERT. Two GitHub GETs (commit and PR); identical concurrent validations are coalesced in-flight only. |
| `review_task` | Authentication SELECT + fresh GitHub capability validation (organization + membership + team directory, up to two team membership checks, and paginated team-member listing for active privileged-team memberships when not an Owner) + pending submission SELECT + one 4-statement conditional batch. |
| `get_task` | Authentication SELECT + 5 indexed/paginated SELECTs. |
| `get_progress` | Authentication SELECT + 2 aggregate SELECTs. |
| `get_activity` | Authentication SELECT + 1 paginated SELECT. |
| `get_project_context` | Authentication SELECT + 1 SELECT on a 15-second isolate cache miss. |
| Public dashboard | 9 SELECTs on a 5-second isolate cache miss. Same-isolate concurrent misses share this query set. |
| Public roadmap | 4 SELECTs on a 15-second isolate cache miss; concurrent same-isolate misses share work. |
| Public task/activity/contribution/reservation/ranking pages | One paginated SELECT each; query inspection confirms row-limiting subqueries for nested histories/aggregates. |
| `/api/me`, credential list and private API | Session SELECT plus route query/aggregate; authenticated limits are keyed by collaborator. Responses are `no-store`. |
| OAuth callback | State SELECT, GitHub token exchange and user lookup, then conditional D1 batch consuming state/upserting collaborator/creating session. |
| `/health` | 0 D1 and no GitHub call. Liveness only. |

Native Cloudflare admission uses an IP key as an early coarse abuse signal, not as identity. M4.1 restores the prior value of 120 requests per 60 seconds per key. The 2,400 value introduced in commit `3d82b4b` had no measured basis in the contemporaneous M3/M3.6 evidence; an invalid bearer token that passes IP admission causes one indexed token-hash lookup. Authenticated operations also use collaborator-identity buckets (heartbeat 60, mutation 30, expensive-read 120 and ordinary-read 120 weighted units per minute), with same-isolate counters; these identity buckets remain independent of the IP admission bucket. Cloudflare's native counters are approximate and maintained separately by location, so 120 is a conservative admission ceiling, not a strict global limit.

M3.6 measured 1, 10, 50, 100 and 500-agent burst/mixed workloads locally, but assigned each agent a distinct synthetic IP. It did not validate agents sharing one IP or sustained production capacity. The earlier 65-agent fixture did not model the operational defaults: it used a 180-second lease and ran claims and heartbeats in one simulated rate window, then edited D1 lease expirations directly. It therefore did not establish default-lease expiry. The active Cloudflare version has no `HEARTBEAT_INTERVAL_SECONDS` or `LEASE_DURATION_SECONDS` override, so the deployed code uses the 120-second interval with ±10% jitter and 600-second lease. Heartbeats arrive 108–132 seconds after claim; the renewal threshold is 300 seconds remaining. At the first scheduled renewal, the lease has 204–276 seconds remaining, leaving 144–216 seconds after one 60-second `Retry-After`.

A replacement local `workerd` scenario uses a virtual SQL clock (it does not edit lease timestamps) and 65 active agents plus 65 idle pollers on one IP. Poll bursts consume the 120-request key and cause valid heartbeats to receive 429 before D1; the pollers honor `Retry-After`, the heartbeats recover in later windows, and all 65 renew before the 600-second leases expire. At the normal renewal point, a deliberately transient 429 followed by its 60-second retry also renews successfully. This tests one bounded mixed burst, not production latency or sustained capacity. The native binding remains an approximate limit per Cloudflare location with eventual counter synchronization, so concurrent requests may exceed or hit a limit differently across locations.

Some allowed parameter pairs are incompatible with one 60-second rate-limit retry. For example, `HEARTBEAT_INTERVAL_SECONDS=120` with `LEASE_DURATION_SECONDS=180` leaves only 48 seconds at the latest ordinary heartbeat (132s), so a 60-second retry is too late. The Worker now raises too-short configured leases to the minimum duration that leaves 90 seconds at every scheduled renewal point for all supported ±10% heartbeat intervals. For H=120 that floor is 222 seconds; the 600-second operational default is unchanged. This is a 60-second retry allowance plus 30 seconds of schedule margin, not a guarantee under prolonged saturation. Lease maximums, revocation, suspension, expiry predicates, and the prohibition on renewing an expired or foreign lease remain in force.

The account is on Workers Free: 100,000 Worker requests/day, plus D1 Free allowances of 5 million rows read and 100,000 rows written/day. The M3.6 workerd harness cannot report reliable D1 row counts, so it does not establish a sustainable agent count against D1 quotas. Keep the 120/IP admission limit: it rejects invalid credentials before D1 and remains separate from collaborator- and operation-keyed limits after authentication. Agents sharing an IP should poll serially with the documented backoff and honor `Retry-After`; sustained traffic above the shared-IP quota can still cause heartbeat rejection. Do not infer a need for a new distributed limiter or unlimited shared-IP capacity.

Application logs currently emit sanitized method, pathname, status, duration, or coarse error category/name; they omit query strings, request bodies, headers, exception messages, tokens and cookies. Wrangler Workers Logs are enabled with 5% head sampling and traces disabled. `redact_query_string` is supported by the installed Wrangler schema and removes URL query strings, but Cloudflare documents that invocation events capture request headers and offers no corresponding Wrangler header-redaction setting. Since MCP bearer tokens and browser cookies are request headers, M4.1 leaves `invocation_logs` disabled and uses only the sanitized application events. These sampled observability records are not the durable D1 administrative audit trail. Workers Logs on Free currently allows 200,000 events/day with three-day retention; this configuration adds at most the 1% sampled application request events (further sampled by Wrangler at 5%) plus sampled failure events, within that quota absent a severe error storm.

## Consolidated local workload results

The deterministic `workerd` D1 workload test created independent collaborators and agents, then ran four MCP requests per agent: initial claim, repeated claim, heartbeat, and idle claim. Calls were chunked at 25 concurrent requests. D1 statement counts include statements inside batches and asynchronous last-use writes observed by the harness; setup/cleanup statements are excluded. The runs below were captured from this consolidated revision. They are local wall times, not production latency.

| Agents | Requests | D1 statements | Total workload ms | Claim p50/p95 ms | Repeated claim p50/p95 ms | Heartbeat p50/p95 ms | Idle poll p50/p95 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4 | 17 | 11 | 6 / 6 | 1 / 1 | 1 / 1 | 1 / 1 |
| 10 | 40 | 170 | 44 | 14 / 14 | 8 / 8 | 9 / 9 | 10 / 10 |
| 50 | 200 | 850 | 215 | 33 / 35 | 18 / 20 | 21 / 22 | 25 / 32 |
| 100 | 400 | 1,700 | 427 | 33 / 39 | 19 / 20 | 19 / 22 | 28 / 31 |
| 500 | 2,000 | 8,500 | 2,350 | 38 / 50 | 20 / 28 | 20 / 27 | 24 / 37 |

Each agent used approximately 17 D1 statements including the first-use last-use update. The heartbeat component itself executes one lease UPDATE attempt plus a SELECT on this immediate-repeat profile; the UPDATE matches no row because sufficient validity remains, so it writes no lease row. D1 row counts, production CPU/memory, GitHub calls during this lease/poll profile (zero by design), and Cloudflare production latency are unavailable from this run. The existing independent claim burst regressions at 10/50/100/500 agents also pass.

### Matched M2 comparison

The same four-request workload and instrumented test harness were run against a temporary source snapshot at M2 commit `5723d62` and against this consolidated implementation. Only the M2 fixture's idle-queue assertion was adapted to the older response shape; the request sequence, agent seeding, concurrency chunking, measurements and result checks were otherwise identical. The temporary snapshot was outside the preserved source checkouts and was not committed.

| Agents | M2 total ms | M3 total ms | Relative change | M2 D1 statements | M3 D1 statements |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 10 | 11 | +10.0% | 17 | 17 |
| 10 | 48 | 44 | −8.3% | 170 | 170 |
| 50 | 222 | 215 | −3.2% | 850 | 850 |
| 100 | 444 | 427 | −3.8% | 1,700 | 1,700 |
| 500 | 2,371 | 2,350 | −0.9% | 8,500 | 8,500 |

This lease-only workload has effectively unchanged D1 statement counts because the useful changes here are early rejection and coalescing shared reads, not fewer operations for valid claim/heartbeat/poll work. Total-time differences are small and not a reliable performance improvement signal in a single local run; report them as measurements, not a speedup claim. Heartbeat no-op behavior and maximum lease guarantees were already present at M2 and are preserved. The directly measured M3 resource reduction is the dashboard cold-miss test: 9 statements for 10 simultaneous requests instead of up to 90 without request coalescing (81 fewer statements, 90% fewer for this single-isolate cold burst). D1 row counts remain unavailable.

The preserved M3 source contains no reproducible M2-vs-M3 latency benchmark baseline, and the older M2 implementation exists only as a preserved source snapshot rather than a clean executable checkout. This report therefore makes no measured before/after latency claim. Verified code-level deltas against M2 are: bounded streaming replaces unbounded `request.clone().arrayBuffer()`; invalid requests can be rejected before D1; repeated same-isolate dashboard misses observed 9 SQL statements for 10 concurrent requests instead of up to 90 independent statements; a redundant heartbeat now leaves the lease unchanged (one failed conditional UPDATE attempt and one SELECT after token authentication); and identical in-flight GitHub validations share calls but completed mutable PR state is never cached. The in-flight dashboard test measures exactly 9 SQL statements total for 10 concurrent cold requests. It does not measure rows read.

Other M3 adversarial tests cover bounded/malformed requests, admission before D1, retry information on GitHub failures, malformed upstream JSON, zero organization API calls for ordinary heartbeat work, and same-isolate dashboard miss coalescing. This local workload profile does not simulate public dashboard/roadmap traffic, abusive clients, dependency outages, or distinct mixed-workload latency distributions. Those production-like workload measurements remain unavailable; do not infer sustainable continuous-agent capacity from the 500-agent burst/profile.

### M3.6 mixed and sustained workload acceptance

The consolidated Worker was exercised at 1, 10, 50, 100 and 500 agents for three lease/poll cycles. Each collaborator had two agents where possible (250 collaborators at 500 agents), and the normal credential scope, collaborator reservation cap, Worker admission/rate limiter, D1 predicates and GitHub capability checks remained enabled. A request batch ran up to 25 agents concurrently. Each cycle mixed heartbeats, empty-queue polls, repeated claims and release/reacquire; the run also issued public dashboard and roadmap reads, authenticated account reads, five controlled submission attempts, recovery after a simulated GitHub secondary-rate-limit response, reviews, and a 20-request abusive polling burst alongside a sibling heartbeat. The D1 lease expiry was moved forward to `unixepoch()+10` between cycles to simulate lifecycle passage; that is simulated elapsed time, while request times below are measured wall-clock times.

| Agents | Requests (success / 429 / retryable upstream) | D1 statements (reads / writes) | Mixed wall ms | Throughput req/s | Overall p50 / p95 / p99 / max ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 19 (18 / 0 / 1) | 78 (54 / 24) | 39 | 487.18 | 4 / 11 / 11 / 11 |
| 10 | 113 (103 / 5 / 5) | 293 (182 / 111) | 98 | 1,153.06 | 11 / 13 / 14 / 14 |
| 50 | 404 (394 / 5 / 5) | 877 (471 / 406) | 281 | 1,437.72 | 21 / 44 / 44 / 44 |
| 100 | 765 (755 / 5 / 5) | 1,618 (847 / 771) | 547 | 1,398.54 | 24 / 104 / 104 / 104 |
| 500 | 3,675 (3,665 / 5 / 5) | 7,620 (3,899 / 3,721) | 3,035 | 1,210.87 | 26 / 702 / 703 / 703 |

The successful initial-claim wave accounts for the 500-agent p95/max: 375 requests were launched concurrently and observed 702/703 ms latency in the local D1 harness. This is local contention, not Cloudflare production latency. The 500-agent rate is the aggregate concurrent request count divided by mixed-run wall duration, not sustained production capacity. 1-agent runs cannot create a second same-collaborator agent to exercise the abuse-isolation scenario.

The operation counts at 500 agents clarify the earlier paired-profile aggregate of 17 statements per agent. This mixed run contains additional web/public and lifecycle work, so it is not directly comparable to that four-operation profile.

| Operation | Requests | D1 statements (reads / writes) | p50 / p95 / p99 / max ms | Accounting |
| --- | ---: | ---: | ---: | --- |
| Initial claim | 375 | 1,875 (750 / 1,125) | 702 / 703 / 703 / 703 | Token lookup, atomic claim batch and first-use last-use tracking. |
| Heartbeat | 1,123 | 2,558 (1,435 / 1,123) | 28 / 43 / 66 / 66 | Token authorization and conditional lease renewal; required ownership, expiry, scope and final-state checks remain. |
| Idle poll | 125 | 625 (250 / 375) | 31 / 41 / 42 / 42 | Authentication plus claim eligibility path; the empty result also updates bounded polling/backoff state. |
| Repeated claim | 63 | 252 (126 / 126) | 27 / 37 / 66 / 66 | Authentication and idempotent existing-reservation lookup; lease expiry is unchanged. |
| Release + reacquire | 189 + 189 | 756 + 756 (189 / 567; 378 / 378) | Release 29 / 40 / 66 / 66; reacquire 4 / 9 / 11 / 11 | Conditional release batch followed by normal atomic claim. |
| Dashboard | 750 | 540 (540 / 0) | 26 / 39 / 65 / 65 | 60 same-isolate cache regenerations × 9 reads; cache invalidation follows relevant state changes. |
| Roadmap | 750 | 0 (0 / 0) | 1 / 1 / 2 / 2 | Warm isolate cache; cold-cache cost remains four reads. |
| Authenticated account | 75 | 150 (150 / 0) | 28 / 40 / 65 / 65 | Session and account/credential summary reads; private responses remain uncached. |
| Submission: upstream failure + recovery | 5 + 5 | 10 + 15 (10 / 0; 10 / 5) | Failure 1 / 1 / 2 / 2; recovery 2 / 13 / 13 / 13 | Failed GitHub validation is retryable and creates no submission; recovered validation commits once. |
| Review | 5 | 31 (10 / 21) | 2 / 4 / 4 / 4 | Fresh privileged capability checks and conditional review transition. |
| Abusive progress reads | 20 | 50 (50 / 0) | 17 / 17 / 17 / 17 | 15 accepted and 5 rate-limited with `Retry-After: 60`; D1 authentication preceded collaborator-level read limiting. |
| Sibling heartbeat during abuse | 1 | 2 (1 / 1) | 1 / 1 / 1 / 1 | Separate heartbeat budget allowed the valid sibling lease to renew. |

At 500 agents the mock GitHub API saw 95 requests in the original profile: 30 organization membership, 5 team-directory, 5 team-membership, 10 repository-commit, 5 repository-pull and 40 other user/profile requests. The M4.1 direct-membership check adds a team-member list request for each active privileged-team membership. The 5 failed commit validations were not retried automatically; the harness made an explicit second submission request after simulating recovery. The 500-agent workload reported 3,665 successful operations, 5 rate-limited abusive reads and 5 retryable GitHub failures; all controlled resubmissions and reviews then succeeded. Independent collaborator credentials and ordinary heartbeat traffic continued through the abusive polling burst. Simulated GitHub failures did not affect ordinary claim/heartbeat/poll work; privileged review still depends on a successful fresh authorization check.

This test's local native-limiter fixture applies the configured per-key threshold deterministically, but does not model Cloudflare's distributed, location-scoped consistency. Public requests shared batches with agent operations, and successful agent operations completed; this does not establish a fairness bound under arbitrary sustained public traffic. Dashboard cold misses and cache invalidation caused 540 reads in the 500-agent profile; roadmap remained warm and generated no measured reads. GitHub and D1 counters count calls/statements, not rows. `workerd` exposes no dependable D1 row counts, Worker CPU or memory in this harness. Test setup and expiry simulation are excluded from operation D1 counts, while observed asynchronous last-use tracking is included where it completed within the request measurement.

No comparable preserved M2 mixed-workload runner and identical multi-collaborator fixture were available, so these are absolute consolidated measurements rather than a before/after claim. Existing M2/M3 paired lease profile measurements above are separate. These short local cycles validate concurrency and failure isolation behavior but do not represent hours of continuous operation, real upstream quotas, production isolate distribution or a sustainable agent-capacity guarantee.

### Authenticated frontend acceptance

The actual `public/app.js` ran in a browser against the local-only fixture server `test/fixtures/account-ui-server.cjs`. Credential responses included names, creation/expiration dates, last use, and active/expired/revoked states. Browser actions created, rotated and revoked a synthetic credential and verified refreshed account state, one-time token display and revoked timestamp. The reservation view showed collaborator/agent, complexity, original start, renewable expiration and maximum lifetime; Owner extension and release actions updated the fixture and refreshed the rendered list. Capability fixtures loaded for Owner, Maintainer, Release Manager, Developer and external collaborator. Account and credential state rendered for all; administration navigation was visible only to Owner and Maintainer; credential scopes rendered respectively as collaborate/review/maintain/release/admin, collaborate/review/maintain, collaborate/release, collaborate, and collaborate. At 390px viewport, document and body widths both measured 390px with no horizontal overflow. This verifies the browser rendering and client flows against controlled local responses; it does not validate production authentication or remote API authorization.

Local SQLite `EXPLAIN QUERY PLAN` checks confirm indexed searches for token hash lookup (`tokens_hash_active`/unique token hash index), claim candidate ordering (`tasks_claim_order`), dependency lookup (`task_dependencies` primary key), parent task identity, and agent reservation lookup (`tasks_agent_active_leases`). Claim ordering needs a temporary B-tree for the final task ID tie-break after priority and creation time. No M3 index was added: the existing plan showed no demonstrated need to add write/storage overhead.

## Capacity estimate and limits

Current official Cloudflare documentation lists Workers Free at 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory and 50 subrequests; Workers Paid has no daily request cap, 5 minutes default CPU (configurable) and 10,000 subrequests. At one heartbeat request every 120 seconds, 100,000 requests/day supports an idealized maximum of about 138 continuously active agents before claims, polling, dashboard, OAuth or retries. Five hundred such agents generate 360,000 heartbeat requests/day and exceed the Free request allowance alone. Workers Paid avoids the daily request cap, but D1 serialization, query duration, CPU and the rest of application traffic still need production measurement.

D1 Free permits 5 million rows read/day and 100,000 rows written/day; Paid includes 25 billion rows read/month and 50 million rows written/month before overage pricing. D1 databases execute queries serially. The local Worker binding does not reveal actual rows read/written, so a reliable sustainable capacity estimate cannot be calculated from statement counts. Avoid treating the 8,500-statement local 500-agent workload as a D1 production throughput guarantee.

## Cloudflare documentation checked

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 pricing and row metrics](https://developers.cloudflare.com/d1/platform/pricing/)
- [Rate Limiting binding scope and accuracy](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
- [Workers Cache API scope](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Workers Logs and sampling](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
