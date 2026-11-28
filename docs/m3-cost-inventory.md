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
| `review_task` | Authentication SELECT + fresh GitHub capability validation (organization + membership + team directory and up to two team membership checks when not an Owner) + pending submission SELECT + one 4-statement conditional batch. |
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

Native Cloudflare admission uses IP only as an early coarse abuse signal. It is not identity. Authenticated buckets use collaborator identity, with separate heartbeat, mutation, expensive-read and ordinary-read budgets. Native limits are approximate and location-scoped; they are not globally exact. Routine request logs are sampled in application code at 1%; Wrangler observability head sampling is configured at 5%; failure response logs contain method/path/status but no request body or exception detail.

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
