# Persistent Discord Gateway relay

This is an independent, single-process service. It connects to Discord Gateway only when `M4_COMMENT_SYNC_ENABLED=true` and the bot token, signed Worker URL, and HMAC secret are configured. The default is disabled. It has no D1, GitHub, OAuth, or domain database credentials.

The service uses `@discordjs/core`, `@discordjs/ws`, and `@discordjs/rest`. It requests only `Guilds`, `GuildMessages`, and the privileged `MessageContent` intent. The Worker supplies the explicit public decision-topic allowlist. The service drops all events except ordinary, non-bot, non-webhook, text-only messages in those threads before queueing them.

## Local process and Docker

Copy `.env.example` to `.env` only for an authorized private test bot. Keep `.env` out of version control. Local health-only mode needs no credentials and stays disabled:

```sh
docker compose -f compose.yaml up --build
curl http://localhost:8080/healthz
```

The Docker volume contains only operational state: Gateway resume session metadata, bounded pending delivery payloads, and per-thread message cursors for recovery. The queue has event, byte, and age limits. On expiry or persistence failure, the service clears its resume checkpoint and requires a fresh authorized reconciliation instead of silently advancing. The Worker/D1 remains the only canonical comment store.

For an authorized private sandbox, set `M4_COMMENT_SYNC_ENABLED=true`, `DISCORD_BOT_TOKEN`, `DISCORD_SYNC_WORKER_URL` (HTTPS outside localhost), and `DISCORD_SYNC_HMAC_SECRET` (at least 32 random bytes) in an untracked `.env`. This service can only use the Worker’s narrow signed comment endpoints; it does not receive GitHub or D1 credentials. Do not add general, internal, or private channels to the Worker allowlist.

## Recovery and delivery

`@discordjs/ws` owns Gateway heartbeats, reconnects, sequence handling, and Resume. Session updates are staged in memory and committed to SQLite in the same transaction as each eligible event payload; non-eligible events advance the checkpoint transactionally. A delivery is removed only after the Worker returns a terminal `accepted`, `duplicate`, or `ignored` status. A failed request stays in the bounded SQLite queue with exponential backoff. On a fresh Identify after resume failure, REST is used only to page messages after the last acknowledged per-thread cursor; a first-run thread is baselined at its latest message so old history is not imported. REST history does not prove deletions and is not used for edit/delete reconciliation.

The Worker authenticates service requests with HMAC-SHA256 over method, path, timestamp, nonce, and exact body. It rejects timestamps outside five minutes and atomically consumes nonces for writes. The immutable Discord message ID is the idempotency key. Worker-side authorization, account state, capability checks, canonical comments, and D1 receipts remain authoritative.

## Diagnostics and local tests

`GET /healthz` reports enabled/disabled/degraded status, Gateway state, allowlist freshness, queue size, resume/reconcile counts, Worker latency/failures, and retained-event count. Logs are newline-delimited JSON and omit message text, tokens, HMAC secrets, and usernames.

```sh
npm ci
npm test
npm run check
```

The tests use synthetic Gateway payloads and a local SQLite file. They do not authenticate to Discord or establish production operation. Use a private test server for API-level validation only after the bot intent, permissions, and Worker test secrets are separately approved.

## Hosting comparison (USD list prices observed 2026-12-10)

| Option | Published minimum for always-on process | Operational notes |
| --- | ---: | --- |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | $0 within current Always Free allowance | ARM VM suitable for a Docker container, but capacity/eligibility and account availability vary. Free-tier capacity is not a service-level commitment; manage OS updates, disk, firewall, and backups. |
| [Fly.io shared CPU](https://www.fly.io/docs/about/pricing/) | $3.32/month at 512 MiB in the lowest-priced regions; storage and bandwidth extra | Metered per second; persistent volume and machine are separate operational resources. No app-level SLA at this size. |
| [Render background worker](https://render.com/pricing) | $7/month for 0.5 CPU / 512 MiB | Managed deploys and service metrics; persistent disk adds $0.25/GB-month. Render Free is for web services, not always-on background workers; Free web services can spin down and lose local disk. |
| [Hetzner Cloud CX23](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) | $6.49/month before VAT and IPv4 in listed EU regions | General-purpose VM with more headroom than needed; self-managed updates, monitoring, firewall, disk, and backup. |
| Existing local machine | $0 incremental hosting charge | Useful for development, but uptime, power, networking and disk reliability depend on the operator’s machine and connection. |

Prices can change and may vary by region, VAT, bandwidth, disk, and account terms. No provider or plan is selected or purchased. A single Gateway process remains a single point of failure; the production decision should compare an inexpensive VM plus operator-managed restart/backups against a managed worker’s higher minimum cost and operational support. Measure real workload before sizing above these examples.
