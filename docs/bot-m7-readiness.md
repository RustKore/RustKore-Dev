# BOT-M7 readiness review

Observation date: 2026-12-12. Branch: `codex/bot-m1-foundation`. The development branch was fetched from `origin`; its local head started 18 commits ahead and 4 behind. `origin/main` was `ef71f52` and includes the PR #74 merge. No push, remote merge, deploy, migration, Discord operation, or model inference was performed.

## BOT-M7.1 — consolidation

The four `origin/main` commits concern OAuth visitor error redirects, hiding collaborator IDs from decision responses, and related UI/API tests. The OAuth callback conflicted with the branch. The merge resolution keeps the newer localized redirect behavior and preserves deletion of OAuth state for suspended/closed accounts. The M6 Gateway endpoint, separate rate bucket, switches, HMAC check, and route-before-general-body-read behavior were retained. The latest public C4 API filters are preserved; BOT calls the same read-model helper with empty identity and reviewer=false, so protected question links remain excluded. Architecture question queries remain behind the authenticated route check.

The PR #74 merge also compacts/reformats most of `src/index.ts`; this is upstream content, not an additional BOT refactor. Integration was validated locally: Vitest passed 32 files / 552 tests, Node TAP passed 63 tests, and lint, TypeScript, the Gateway package checks, Wrangler dry-run, and formatting checks passed. The merge is recorded locally only; nothing was pushed.

## BOT-M7.2 — security review

**Finding fixed:** conversation snippets were keyed only by guild and channel. A second participant replying to a bot message could receive the first participant's previous message in the model context. Sessions are now scoped by guild, channel, and author. Replies by another participant remain eligible as fresh, addressed requests but do not inherit prior snippets. Feedback reactions still locate the bot message within the bounded channel session set and do not trigger inference.

Other controls found in code: HMAC-SHA256 signs method, route, timestamp, nonce, and raw body; timestamp age is bounded to five minutes; each Discord message ID is a D1 ledger idempotency key; request payload is capped at 24 KiB; message content and context are separately capped; context is limited to three snippets and 1,000 aggregate characters at the Worker boundary; sessions and seen-event caches are bounded and expire; Guild, channel/thread, and exact reply references are checked; bots, webhooks, DMs, and unrelated messages are ignored. The selector accepts only supplied evidence IDs and backend composition emits the factual text and citations.

The HMAC nonce is not stored as an independent replay receipt. Replay protection relies on the short timestamp window plus the immutable Discord message ID and the atomic D1 request ledger. This is adequate for the trusted single Gateway sender model; it is not an exactly-once delivery guarantee. A compromised Gateway secret could forge requests within the configured guild/channel allowlist. Rotate both matching secrets and disable the Gateway switch if that secret is exposed.

Public channel visibility is an operator-supplied allowlist, not inferred by code. Keep it empty by default and include only reviewed public channels or threads. Discord's `MessageContent` intent is privileged and still requires application-side enablement. No private-channel data should be configured.

## BOT-M7.3 — reproducible corpus

`docs/bot-m7-conversation-corpus.json` contains 23 fixed cases with PT-BR and English prompts, expected routes, source IDs where known, unsupported conclusions, and a nine-dimension rubric. One C4 conflict case explicitly marks its contradictory implementation-state metadata as synthetic. The corpus check is unit-tested and performs no inference. Existing tests exercise the simulated end-to-end route; those tests establish contract behavior, not naturalness or model comprehension.

The authorized hybrid evaluation is recorded in [`bot-m7-hybrid-evaluation.md`](bot-m7-hybrid-evaluation.md). It traversed all 23 cases but made only three real calls: all three selector responses were rejected and left 95-Neuron reservations uncertain. The other nine model-eligible cases were denied after per-actor uncertainty locks. The quality threshold was not met, so model quality remains a failure and BOT-M8 is not ready. Preserve the result snapshots and all three uncertain reservations; do not reset the pilot budget.

## BOT-M7.4 — resource assessment

Local tests can report process/test wall time, but there is no production measurement for Worker CPU, D1 rows, or Gateway RSS under this load. The Gateway has no per-stage telemetry for message parse, HMAC, ledger, retrieval, inference, and REST reply; shared BOT counters avoid message content but do not supply these timings. Add a bounded aggregate timer only if a later authorized activation needs it. Use Worker invocation CPU/wall metrics and D1 query metadata in a controlled environment; do not infer production capacity from Vitest or local Node durations.

The main obvious cost/latency path is a public C4 read-model query performed for architecture retrieval. It reads bounded elements/relationships and up to 500 evidence/work-link rows; it is not called for deterministic answers. The Worker and D1 quotas are shared with operational services, so headroom must be reviewed before any real activation. Current documented Workers Free limits include 100,000 requests/day, 10 ms CPU per HTTP request, 128 MB memory and 50 external subrequests. D1 Free includes 5 million rows read/day, 100,000 rows written/day and 5 GB total storage; exceeding daily limits causes queries to fail, not to transparently scale. Reconfirm limits at activation time.

## BOT-M7.5 — Gateway hosting

| Option                                              | Fit                                                                                                                                     | Cost/reliability conclusion                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing Node Gateway on operator hardware          | Best match; already uses Discord.js WebSocket, heartbeat, reconnect/resume                                                              | $0 incremental if hardware and internet already exist; no uptime guarantee and operator maintains secrets, updates, storage and restarts.                                                                                                                                                                                                                  |
| Cloudflare Durable Object outbound WebSocket client | Technically possible, but outbound sockets cannot use WebSocket hibernation; a live outbound socket keeps a single-object design active | Free allocation is 13,000 GB-s/day and 100,000 requests/day; one 128 MB object held active all day is roughly 10,800 GB-s/day before other account usage. Narrow headroom and account-shared limits make this an unattractive redesign for a zero-cost requirement. It also adds a DO class, session persistence/recovery code, and Discord gateway logic. |
| OCI Always Free VM                                  | Runs Node Gateway normally                                                                                                              | Capacity depends on home region; idle instances meeting Oracle's seven-day CPU/network/memory thresholds can be reclaimed. Self-managed security and recovery; not a dependable availability promise.                                                                                                                                                      |
| Render background worker                            | Runtime fit                                                                                                                             | Background workers are not offered on the free compute plan; minimum paid plan makes it incompatible with zero additional cost.                                                                                                                                                                                                                            |
| Fly Machine                                         | Runtime fit                                                                                                                             | Continuous machine pricing is metered (for example 256 MiB shared-cpu-1x listed at about $2.02/month before extras); incompatible with zero cost.                                                                                                                                                                                                          |
| Cloudflare ordinary Worker only                     | Not a resident Node process                                                                                                             | Event-driven HTTP requests do not provide a permanent Discord.js process. A WebSocket endpoint is not equivalent to maintaining an outbound Discord Gateway client.                                                                                                                                                                                        |

Recommendation: retain the existing Node architecture, disabled by default. Local host is suitable for development, not production availability. There is no validated, reliable always-on zero-cost host. Do not rewrite the gateway as a Durable Object under the current cost constraint.

## BOT-M7.6 — activation controls

Required before future activation: verify the Discord application ID and privileged `MessageContent` intent; grant only View Channel, Read Message History, Send Messages, and optionally Add Reactions in one explicitly approved public channel; configure matching Gateway/Worker HMAC secrets through secret stores; keep `BOT_GATEWAY_CHANNEL_IDS` narrowly allowlisted; review Worker/D1 account headroom; verify `BOT_ENABLED`, `BOT_GATEWAY_ENABLED`, and (separately) `BOT_AI_ENABLED` are false until approved.

Existing guards include per-user/global daily admission, per-isolate short-window limits, D1 global AI reservation and concurrency, provider-limit state for the daily limit, receipt deduplication, output limits, and three independent kill switches. There is no durable generic circuit breaker for repeated transient Gateway/provider/REST failures; the Gateway does not retry replies, while HTTP provider errors use existing conservative budget dispositions. Add no breaker until an operational failure threshold is measured.

Emergency order: set `BOT_GATEWAY_ENABLED=false` to stop resident message processing; set `BOT_AI_ENABLED=false` to stop inference while retaining deterministic answers; set `BOT_ENABLED=false` to disable all BOT paths. Verify the Worker and Gateway report disabled and inspect only aggregate error/ledger metrics. Rollback means reverting the local or approved release and restoring all three switches to false; no remote change is made by this review.

## Status summary

| Area                       | Status                | Basis                                                                                                                               |
| -------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| M7.1 local integration     | PASS                  | Local merge commit includes `origin/main` PR #74; 552 Vitest and 63 Node tests plus static/config checks pass.                      |
| M7.2 context privacy       | PASS after correction | Per-author session key and same-channel cross-user regression test.                                                                 |
| M7.2 transport controls    | PASS locally          | Signed HTTP/gateway path tests, bounded payloads, allowlist and concurrent receipt regression pass.                                 |
| M7.2 end-to-end safety     | PARTIAL               | Bounded local controls verified; Discord remote intent/configuration and production CPU/load remain untested.                       |
| M7.3 corpus                | PASS                  | Fixed JSON cases and unit checks; real model quality remains unmeasured.                                                            |
| M7.3 live model evaluation | FAIL                  | Three real hybrid selector outputs were all rejected; nine additional model cases were blocked by uncertain per-actor reservations. |
| M7.4 production efficiency | PARTIAL               | Local timings only; production Worker/D1 metrics unavailable in this task.                                                          |
| M7.5 free reliable hosting | FAIL                  | No option verified as both always-on reliable and $0 incremental; current Node Gateway remains simplest.                            |
| M7.6 operational readiness | PARTIAL               | Runbook and switches exist; activation criteria not met.                                                                            |

## Activation acceptance criteria

1. Full Vitest, Node, lint, type, formatting, Wrangler dry-run, and diff checks pass after local integration.
2. Cross-user same-channel replies cannot inherit snippets; cross-guild/channel/thread references remain rejected.
3. The hybrid selector returns only authorized evidence IDs and the backend composes every technical claim/citation.
4. Protected question records and identity fields are absent from retrieval and model input.
5. Current account plan, aggregate Workers AI usage, Worker/D1 headroom, and no-charge path are independently verified immediately before any inference.
6. Public channel, intent, minimum permissions, secret handling, and rollback are manually reviewed; production switches remain off until separate explicit activation approval.
7. The selector contract is corrected and a new separately authorized, human-scored hybrid pilot passes its predeclared criteria without changing the corpus or policy mid-run; preserve all prior uncertain reservations.
