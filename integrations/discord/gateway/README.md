# Persistent Discord Gateway relay

This is an independent, single-process service. It connects to Discord Gateway only when `M4_COMMENT_SYNC_ENABLED=true` or `M4_ARCHITECTURE_COMMANDS_ENABLED=true` and the bot token, signed Worker URL, and HMAC secret are configured. Both flags default to disabled. It has no D1, GitHub, OAuth, or domain database credentials.

The service uses `@discordjs/core`, `@discordjs/ws`, and `@discordjs/rest`. Architecture commands request only the `Guilds` intent and receive `INTERACTION_CREATE`; the ordinary-message relay separately adds `GuildMessages` and privileged `MessageContent`. The Worker supplies the explicit public decision-topic allowlist and a persisted per-topic `syncAfterMessageId`; live Gateway events at or before that Snowflake are rejected before queueing, and the Worker repeats this check atomically before canonical insertion. Topic allowlist pages are fetched incrementally, additions can be used immediately, and revocations are applied only after a complete snapshot. A failed or partial scan never replaces the current snapshot or purges queued messages. The service accepts ordinary human text `DEFAULT` and `REPLY` messages in those threads; attachments, stickers, polls, bots, system messages, webhooks, and non-allowlisted threads are excluded. A link preview embed does not make an otherwise textual message ineligible.

## Local process and Docker

Copy `.env.example` to `.env` only for an authorized private test bot. Keep `.env` out of version control. Local health-only mode needs no credentials and stays disabled:

```sh
docker compose -f compose.yaml up --build
curl http://localhost:8080/healthz
```

The Docker volume contains operational state: Gateway resume session metadata, bounded pending delivery payloads, a per-thread safe REST cursor, and an in-progress pagination checkpoint. The queue has event, actual UTF-8 byte, and age limits. On retention expiry, the safe cursor retreats before the expired message and a new REST reconciliation is required. A failed transaction does not advance the Gateway sequence. The Worker/D1 remains the only canonical comment store.

For an authorized private sandbox, set the applicable M4 flag, `DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID` when commands are enabled, `DISCORD_SYNC_WORKER_URL` (HTTPS outside localhost), and `DISCORD_SYNC_HMAC_SECRET` (at least 32 random bytes) in an untracked `.env`. The service can only use narrow signed Worker endpoints; it does not receive GitHub or D1 credentials. Architecture command registration is guild-scoped and never bulk-overwrites application commands.

## Recovery and delivery

`@discordjs/ws` owns Gateway heartbeats, reconnects, sequence handling, and Resume. Session updates are staged in memory and committed to SQLite in the same transaction as each eligible event payload; non-eligible events advance the sequence checkpoint only after the filter has completed. A delivery is terminal only after the Worker returns `accepted`, `duplicate`, or `ignored`. A failed request stays in the bounded SQLite queue with exponential backoff, and an older retry blocks later messages in that same thread while independent threads continue.

The Worker creates the topic activation boundary. Existing topics begin at the Snowflake cutoff captured on first authorized discovery; topics created later begin after their thread starter. The Gateway refreshes the narrow allowlist every second while finishing a multi-page snapshot, every 60 seconds when idle, and every five seconds after a failed request. Refreshes never overlap. Newly authorized topics immediately start reconciliation; the 60-second idle interval bounds discovery latency without weakening recovery. At one page, idle polling drops from 17,280 to 1,440 Worker requests and from 120,960 to 10,080 D1 statements per day (12× fewer); pagination adds short-lived requests only while a snapshot spans multiple pages. REST returns messages newest-to-oldest, max 100, so recovery pages backwards using `before`; each page and next-page cursor are committed atomically. The safe per-thread cursor advances only when the page walk has covered the complete interval through its fixed high-water mark. Page caps, queue saturation, malformed pages, and interrupted scans leave an explicit incomplete state and retry later. Gateway events arriving during a scan are deduplicated against the same durable queue.

An uncertain outbound POST is searched by exact bot user ID, guild, parent forum, thread, correlation type, decision, comment, revision, and uniqueness before it can be linked. Missing, ambiguous, or incomplete search results remain uncertain with backoff; they are never automatically resent based only on an empty response. The Gateway identifies the bot's own publications by author ID and does not relay bots or webhooks, preventing a site-to-Discord-to-site loop.

The site comment and its outbox obligation are committed in the same D1 batch. If no validated topic exists, the canonical public comment is stored with `awaiting_topic`; it becomes deliverable only after the M3 link is validated. A previously linked destination that changes or disappears blocks delivery rather than targeting a replacement thread. M3 remains ahead of this work in the scheduled delivery budgets. M4 processes at most four outbox items and 36 shared GitHub/Discord REST requests per five-minute cycle, bounded by the existing 48-request Worker ceiling after M3 and GitHub work. The static worst-case D1 count is seven statements per attempted item (including an empty selection): candidate selection (1), lease claim (1), uncertain transition batch (2), destination revalidation (1), and terminal transition batch (2). An uncertain history scan uses fewer D1 statements (at most two checkpoint updates plus one terminal state update after the candidate selection); GitHub authorization consumes the shared REST budget but performs no D1 query. The scheduler therefore reserves 7 D1 statements per attempt instead of 12, including a terminal empty queue check. Four items need at most 28 statements and 32 typical REST requests; the limit remains four per cycle. The ceiling is 48 comments/hour when the four-item and request budgets are available; it falls when M3/GitHub use the shared budget, membership pagination is needed, or uncertain sends require history reads. If fewer than eight REST requests remain, ordinary M4 delivery defers; uncertain reconciliation requires at least nine, leaving room for the authorization check, thread validation, and a history page. Due uncertain rows are considered after other eligible work so an inconclusive send does not block independent discussions.

The Worker authenticates service requests with HMAC-SHA256 over method, path, timestamp, nonce, and exact body. It rejects timestamps outside five minutes and atomically consumes nonces for writes. The immutable Discord message ID is the idempotency key. Worker-side authorization, account state, capability checks, canonical comments, and D1 receipts remain authoritative.

## Diagnostics and local tests

`GET /healthz` reports enabled/disabled/degraded status, Gateway state, allowlist freshness, queue size, resume/reconcile counts, Worker latency/failures, CPU and memory observations, and retained-event count. Logs are newline-delimited JSON and omit message text, tokens, HMAC secrets, and usernames. Pending message text is held locally for up to 168 hours by default; the expiry path erases text and retains an explicit reconciliation tombstone. A data minimization, retention, transparency, and deletion review is required before enabling M4 in production. `PRIVACY_TREATMENT_ENABLED` remains false.

```sh
npm ci
npm test
npm run lint
npx tsc --noEmit
npm run format:check
```

The tests use synthetic Gateway payloads and a local SQLite file. They do not authenticate to Discord or establish production operation. Use a private test server for API-level validation. Message Content is a privileged intent; request only the intent needed by this service. `Guild Members` and `Presence` are not requested.

## M4.2 edit/delete contract

The canonical lifecycle contract is documented in [`docs/discord-comment-lifecycle-m4.2.md`](../../../docs/discord-comment-lifecycle-m4.2.md). Comments remain canonical in Architecture Workspace/D1. A Discord edit changes the canonical record only for an already-correlated message whose linked collaborator, capabilities, account state, decision, and topic still validate. A site edit of a Discord-authored comment updates the canonical record and displays that the human-authored Discord message stayed unchanged; the bot does not impersonate the author or add correction messages. Site-origin bot messages receive a mapping only after the creation response validates the exact bot author and thread. Later edits/deletes revalidate the immutable mapping and current D1 authorization, mutate only that message ID, and never replace it with a new post after an uncertain response.

Deletion is represented as a canonical tombstone and an idempotency receipt. The bot never deletes a human-authored Discord message. A Workspace deletion can delete only a verified bot-authored message; Discord delete/bulk-delete events archive only exact correlated IDs. After a Resume failure, recovery obtains mapped IDs from the Worker and confirms each with an exact REST message read; partial history absence is never treated as deletion. Moderator deletion has no actor attribution because Discord's delete event does not include the deleter. Concurrent edits use explicit revisions and surface conflicts instead of last-write-wins. Private/closed destinations, lost topic access, revoked links, and suspended accounts stop updates and deliveries.

## Hosting comparison (USD list prices observed 2026-12-10)

| Option | Published minimum for always-on process | Operational notes |
| --- | ---: | --- |
| [Oracle Cloud Always Free A1](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | $0 within the allowance (up to 2 OCPUs / 12 GB RAM) | Capacity depends on home region; idle instances may be reclaimed. Self-managed OS, firewall, monitoring, disk, and backup. |
| [Fly.io shared CPU](https://www.fly.io/docs/about/pricing/) | $3.69/month for 512 MiB in the lowest-priced regions; volume and bandwidth extra | Metered by second. Add at least $0.15/GB-month for volume. Smallest always-on Machine is $2.19/month at 256 MiB. |
| [Render background worker](https://render.com/pricing) | About $6.91/month for 0.5 CPU / 512 MiB at continuous use | Managed deploys and metrics; persistent disk adds $0.25/GB-month. Background workers have no free always-on plan. |
| [Hetzner Cloud CX23](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) | $6.49/month before VAT and IPv4 in Germany/Finland | 2 vCPU / 4 GB exceeds expected needs; self-managed OS, firewall, monitoring, disk, and backup. |
| Existing local machine | $0 incremental hosting charge | Useful for development, but uptime, power, networking and disk reliability depend on the operator’s machine and connection. |

Prices are list prices observed 2026-12-10 and may vary by region, VAT, bandwidth, disk, and account terms. Oracle documents the free A1 allocation and possible reclamation of idle instances; Render’s 512 MiB worker price is calculated from its posted $0.00016/min rate. No provider or plan is selected or purchased. A single Gateway process remains a single point of failure; measure the connected workload before choosing a host or size.
