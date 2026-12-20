# Discord operating model

**Discord is an informational and community discussion layer. RustKore-DEV and GitHub remain the authoritative systems for technical operations.**

## Platform ownership and direction

Information flows in one direction:

- RustKore-DEV publishes official task and architecture snapshots to Discord.
- GitHub publishes issue, pull request, and release snapshots to Discord.
- Discord users can discuss those snapshots in their threads. Discussion remains in Discord and does not update, resolve, approve, reserve, close, merge, or otherwise mutate a source record.
- A participant with the appropriate access records any resulting work or decision directly in RustKore-DEV or GitHub. The publisher later reflects the official source state.

Discord OAuth account linking remains an identity feature. It does not grant technical write authority to Discord commands or roles.

## Published records

| Record | Authoritative source | Discord destination | Update behavior |
| --- | --- | --- | --- |
| Tasks and official task states | RustKore-DEV | `#tasks` | One associated post per task; updates reuse it. |
| Public architecture questions and approved editorial snapshots | RustKore-DEV | `#decisions` | Every public question has one associated post. Editorial review is required before an English snapshot is published; a pending copy is shown as awaiting publication. Closed questions archive the associated post and reopening reuses it. |
| Human-intervention requests | RustKore-DEV, when represented by an eligible official record | `#decision-requests` | Informational routing only. No independent request entity or publisher exists yet; manual moderator triage is not authoritative. |
| Issues | GitHub | `#issues` | One associated topic per issue; close archives it and reopening reuses it. |
| Pull requests | GitHub | `#pull-requests` | One associated topic per PR; draft/review/check state is summarized, close or merge archives it, and reopening reuses it. |
| Releases | GitHub | `#announcements` | Official release notice is updated/reconciled in its existing announcement destination. |

Automated technical content is canonical English. Posts link directly to source records and summarize only relevant public information. They do not mirror comments, commits, or individual CI runs as separate messages.

## Discussion preservation and lifecycle

Bot posts are edited in place and linked to source identities. Outbox delivery, association records, checkpoints, bounded reconciliation, retries, and idempotency protect publication. Topic closure follows official source state. Reopening reuses a bot-associated topic. The publisher does not delete topics, starter posts, or community replies, and it holds ambiguous or moderator-managed topics for review.

Discord replies are independent community discussions. No Discord message is imported into RustKore-DEV or GitHub; no site or GitHub comment is copied to Discord. Historical imported rows and their migrations remain in D1 for archival compatibility, but the active Worker has no comment-sync route or Cron processor.

## Bot boundaries and access

The bot's channel-scoped `Manage Posts` permission is limited to `#decisions`, `#tasks`, `#issues`, and `#pull-requests`; it exists only to maintain official associated posts. The preserved private test forum retains its pre-existing test-only overwrite. The bot has no `Administrator`, `Manage Channels`, or `Manage Roles` grant. Community discussion and Maintainer moderation remain governed by Discord channel permissions.

The Worker publisher uses the existing five-minute Cron, outbox, associations and reconciliation. A bounded scan queues public architecture records whose latest public history is missing from the outbox; it does not create a second queue or checkpoint. Editorial approval is tied to source wording and its alternatives, so lifecycle-only changes do not invalidate a valid translation. It does not require the Gateway, IA, M4, or formal-deliberation switches. The optional Gateway conversation experiment is separately disabled and read-only; it is not part of publication, request routing, or activation. The signed Worker interaction endpoint is also disabled by default and supports informational queries only. No component accepts Discord commands to run platform or GitHub operations.

Private records must not be included in public publication. The queue and publisher both recheck public visibility. The public-question API currently has no public-to-private transition. Discord public forum posts cannot be made private while retaining their community replies; if a future supported workflow permits that transition, it needs an explicit moderator policy for the existing public thread before the source visibility can change. Historical schema and records are retained; no destructive migration removes comment-sync tables.

## Request routing limitation

`#decision-requests` remains a restricted manual information area. The current model has no canonical independent entity/event for worker or human-intervention requests. Existing task, dependency, block and architecture records can be linked where they already represent the situation; creating a durable standalone request workflow needs a separately approved RustKore-DEV domain change. This limitation does not block issue, PR, task, architecture-question, or release publication.

## Activation and safe stop

1. Integrate the reviewed publication, release/configuration, catalog-audit, institutional-content, and simplification changes in dependency order; run checks between integrations.
2. Confirm remote D1 migration state, outbox/checkpoints, source cursors, channel IDs/tags, effective channel permissions, and encrypted secrets. Never reset cursors or delete pending work to force reconciliation.
3. Apply required migrations sequentially after a fresh remote state check. Deploy with event delivery and backfill disabled; keep IA, Gateway, M4, and formal deliberation disabled.
4. Run health, configuration and permission preflight. Update institutional posts in place using their stable publisher keys, preserving message IDs.
5. Reconcile existing associations and ambiguous pending/uncertain events before enabling delivery. Verify each source-to-destination mapping and moderator-managed topic state.
6. Enable one informational source at a time, inspect outbox failures and duplicate counts, then run a small bounded open-record backfill only after reconciliation is clean. Do not publish closed historical records in bulk.
7. To stop delivery, set `DISCORD_EVENT_DELIVERY_ENABLED=false`, verify the Worker health and outbox/checkpoints remain intact, and stop widening the canary. Do not clear queues or cursors. Roll back only to a reviewed build compatible with the applied schema; preserve forward migrations and historical records.

Versioned configuration is not proof of deployed configuration. Read and verify effective production variables separately during an authorized activation; this repository change performs no remote migration, deployment, flag activation, or production publication.
