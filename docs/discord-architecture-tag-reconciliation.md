# Discord architecture tag reconciliation

The authenticated admin endpoint `POST /api/admin/discord/architecture-tags/reconcile` supports the one-time reconciliation of existing public architecture posts without changing architecture history or calling the Discord REST API from a local shell.

Requests are limited to 10 canonical D-IDs. The Worker uses its existing Discord bot secret and the shared publisher preflight; the secret is never returned. Normal web-session authentication, the `admin` capability, same-origin validation, and the existing CSRF token are required.

Run a read-only preview for each batch:

```json
{"action":"dry_run","dIds":["D01","D02"]}
```

The response includes the current and expected tags, topic identities, moderation conflicts, counts, and a `planSha256`. Review every batch before requesting an enqueue with its exact hash:

```json
{"action":"enqueue","dIds":["D01","D02"],"planSha256":"<hash returned by dry_run>"}
```

The enqueue re-reads Discord and rejects a stale plan. It refreshes only the latest fully published outbox row for each eligible public question, increments its aggregate revision, and leaves architecture history untouched. The scheduled publisher applies tags and the current approved publication to the existing association. Unmanaged tags are preserved by the shared tag planner. Locked topics, moderator archives, invalid associations, stale outbox revisions, and rate limits are reported without being overridden. Batches are capped so Discord reads stay within a bounded Worker request budget.

Repeat previews after delivery to confirm `already_current`; inspect `/api/admin/discord/outbox` for pending or blocked events. Do not retry a batch that reports a changed plan or conflict without reviewing the returned details.
