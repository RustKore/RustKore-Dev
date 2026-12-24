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
| Public architecture questions and approved editorial snapshots | RustKore-DEV | `#decisions` | One associated topic per question. An official closure publishes and pins a separate approval message; reopening reuses the topic and retains decision history. |
| Human-intervention requests | RustKore-DEV, when represented by an eligible official record | `#decision-requests` | Informational routing only. No independent request entity or publisher exists yet; manual moderator triage is not authoritative. |
| Issues | GitHub | `#issues` | One associated topic per issue; close archives it and reopening reuses it. |
| Pull requests | GitHub | `#pull-requests` | One associated topic per PR; draft/review/check state is summarized, close or merge archives it, and reopening reuses it. |
| Releases | GitHub | `#announcements` | Official release notice is updated/reconciled in its existing announcement destination. |

Automated technical content is canonical English. Posts link directly to source records and summarize only relevant public information. They do not mirror comments, commits, or individual CI runs as separate messages.

## Discussion preservation and lifecycle

Bot posts are edited in place and linked to source identities. Outbox delivery, association records, checkpoints, bounded reconciliation, retries, and idempotency protect publication. Topic closure follows official source state. Reopening reuses a bot-associated topic. The publisher does not delete topics, starter posts, or community replies, and it holds ambiguous or moderator-managed topics for review.

For architectural questions, a transition to `closed` with an official conclusion creates an approval identity from the existing architecture history. The publisher freezes the approved English and Portuguese copies against that identity, posts the decision in the existing topic, pins it, updates the starter link and `Resolved` tag, then archives without locking. The shared embed renderer and the existing Portuguese interaction serve the corresponding revision. The content is limited to the approved copy: missing conclusions or translations are not synthesized. A closed question's normative conclusion must be changed by reopening and recording a new closure. Editorial corrections update the same approval message; a later closure gets a new message. Previous messages and replies remain, and only a verified bot-managed pin is removed.

An archived topic reactivated by a member remains active; the `closed` state alone does not trigger another archive. A verified bot-owned archive may be temporarily opened to refresh it. Restoration is limited to that archive and is skipped when new discussion appeared. Locked or unrecognized moderator archives are held for review. The publisher never locks a topic or removes unrelated pins. Discord's normal auto-archive configuration is unchanged.

### Approval delivery and existing closures

Migration `0064_discord_decision_approval_messages.sql` adds delivery checkpoints and bilingual snapshots linked to existing architecture history. It does not create architectural approvals or change contracts. The `sending` checkpoint is persisted before posting. A lost response is recovered using the bot's correlation marker; if the bounded search cannot establish identity, delivery stops rather than posting again. Pending stages remain in the existing outbox and resume on later runs. Historical staged approvals are delivered in order and never pinned as current.

The bot needs the existing forum permissions plus effective **Pin Messages** in `#decisions`; check it in the forum's effective permissions. No administrator permission or channel changes are required by the code. The publisher reports `permissions` if pinning is unavailable. A missing approved bilingual copy or unverified closure history blocks the affected record, not the entire catalog.

After an authorized migration and deployment, use an authorized same-origin admin session with CSRF protection to POST to `/api/admin/discord/architecture/approvals/reconcile`. Start with `{"action":"dry_run","dIds":["D02","D03","D04","D05","D13","D58","D60"]}`. The response lists `planned`, `already_current` and `conflict` per ID and a `planSha256`. Review conflicts and the plan before sending `{"action":"enqueue","dIds":[...],"planSha256":"..."}` with the same IDs and hash. Batches contain at most ten IDs. A changed plan must be read again. This queues existing records through the existing outbox; it does not approve decisions or contracts. Inspect the outbox and repeat the read-only plan after delivery. Verify the decision message, pin, starter link, tags and archive directly in Discord. Do not clear checkpoints or replay unrelated records. No production action is performed by the dry-run.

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
