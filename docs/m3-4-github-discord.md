# GitHub records in Discord

GitHub remains authoritative for issues, pull requests and releases in `RustKore/RustKore`; public issues are also read from `RustKore/RustKore-Dev`. RustKore-DEV remains authoritative for tasks, reservations, progress, roadmap and architecture records. Discord carries a bot-maintained summary and the community discussion. Comments are not synchronized.

## Implementation and activation state

The Cloudflare Worker Cron uses the existing poll sources, GitHub snapshots and events, `discord_event_outbox`, `discord_entity_links`, leases and reconciliation. No second event queue or continuously running Gateway is required. The five-minute Cron spends delivery budget before GitHub discovery and stores each bounded page plus its cursor in one D1 batch. Repository names, numeric IDs, public visibility and canonical endpoint URLs are checked before content is rendered.

In the checked-in `wrangler.jsonc`, `BOT_ENABLED`, `BOT_AI_ENABLED`, `BOT_GATEWAY_ENABLED`, `DISCORD_EVENT_DELIVERY_ENABLED`, `DISCORD_INITIAL_BACKFILL_ENABLED`, `M4_COMMENT_SYNC_ENABLED` and `ARCHITECTURE_DELIBERATION_ENABLED` are all explicitly `false`. No Discord or GitHub credentials are versioned. Do not treat code that is implemented as deployed or operational: delivery remains inactive until a separate, reviewed activation updates the Worker configuration and supplies encrypted secrets. No production Discord write, deployment or production flag change was part of this implementation.

### Published Worker configuration, read 2026-12-17

The Cloudflare dashboard's `rustkore` **Production** settings were inspected read-only. Published `BOT_ENABLED`, `BOT_AI_ENABLED`, `BOT_GATEWAY_ENABLED`, `DISCORD_EVENT_DELIVERY_ENABLED`, `M4_COMMENT_SYNC_ENABLED`, `ARCHITECTURE_DELIBERATION_ENABLED` and `PRIVACY_TREATMENT_ENABLED` are all `false`, matching the checked-in safety flags. The published environment still has the legacy `DISCORD_TASKS_TAG_IDS` mapping, where `approved` and `integrated` share tag ID `1578608333391265792`; the new `DISCORD_TASKS_TAGS` name mapping and `DISCORD_INITIAL_BACKFILL_ENABLED` are absent. Gateway-specific channel/server variables and the Workers AI `AI` binding also remain published while their versioned flags/binding are removed. The encrypted values of secrets were not opened or copied.

This is an observed configuration drift, not evidence that event delivery or inference is active. Correct it only in a separately reviewed production change: preserve all safety flags as `false`, replace the legacy task-tag mapping only after the distinct forum tags and existing topic states are reconciled, remove unused Gateway variables and the `AI` binding only after confirming the preserved experiments no longer depend on them, add the explicit backfill flag as `false`, and set a PR forum ID only after that forum is created and verified. No dashboard value was changed in this work.

## Issues

Public issues from both repositories use one bot-created topic per stable repository-and-issue-number key. The starter is updated in place with the current title, bounded body, labels and state. A GitHub `state_reason=completed` is shown as **Resolved**; other closures are shown as **Closed · other reason**. A closed issue with an existing topic archives that same topic; reopening updates and reuses it. Discussions remain in Discord. Issue comments are not fetched or synchronized, and no discussion is automatically deleted.

A new source baseline queues no historical closed records. When `DISCORD_INITIAL_BACKFILL_ENABLED` is deliberately enabled, initialized production sources receive separate durable, bounded reconciliation cursors for current open issues and PRs. The Worker processes incremental source pages first, so observed close and merge events continue through their existing checkpoints; one open-only reconciliation page runs afterward when the shared budget allows. The scanner never resets or deletes the poll watermarks and skips entities that already have a record or association. It does not enqueue the closed historical backlog. Turning the flag off pauses the reconciliation cursors; turning it back on resumes them.

## Tasks

Tasks continue through the existing task activity and outbox. The forum post summarizes official task fields and links to the RustKore-DEV task. A reservation is presented as a reservation; it does not claim that work is being executed. `Approved` is mapped to its own forum tag and is distinct from `Integrated`, which is set only after the platform confirms integration. Integration archives the topic. The task lifecycle currently has no official cancellation state, so the bot does not invent one.

The bot changes its configured state tags while preserving unrelated moderator tags. The configured mapping names are `Available`, `Blocked`, `In Progress`, `Review`, `Approved` and `Integrated`; each name must resolve to exactly one tag in the destination forum. The live `#tasks` forum currently needs separate, human-reviewed tag and permission preparation before activation.

An archived or locked task topic is not reopened by routine updates. The bot may reopen only a topic it previously archived for an integrated task, if the authoritative platform state later ceases to be integrated. This preserves moderation actions; an archived topic whose origin cannot be established is held for review. No cancellation or topic deletion is performed.

The optional task backfill is a bounded cursor scan into the shared outbox. It selects current non-integrated tasks with an eligible source activity, skips tasks already linked or queued, and is off by default. It does not turn reservations into activity evidence or enqueue private/unsupported history.

## Pull requests

Public pull requests from both repositories use the same poll source and outbox as issues, with a distinct `pull_requests` destination. The bot creates one topic, then updates that starter for changes to draft/readiness, title, body, head revision, review summary and aggregated CI status. Review and CI summaries are bounded and explicitly report unavailable or incomplete API data. A later `COMMENTED` review does not erase that reviewer’s prior approval or change request; dismissals remove that reviewer’s dismissed decision. `Approved (reviewer decision)` means at least one current reviewer approval was observed; it does not claim all merge requirements are met. Zero reported checks is **No checks reported**, never **Passing**. Incomplete check pages are labeled incomplete, and partial failures remain visibly failing. Commits and individual checks do not create messages. PR discussion stays in the topic, and comments are not synchronized.

Opening creates the topic with the configured state tag (`Draft`, `Open`, `Changes Requested`, `Approved`, `Merged` or `Closed`). Draft-to-ready, review, requested changes, approval, merge, close and re-open update the existing state tag while preserving unrelated moderator tags. A merge or other close updates the starter and archives the topic. Reopening reuses the association and unarchives only when the bot's own closure marker proves that it archived the post. An uncertain create is reconciled against the existing forum before another create can occur. A missing, locked, moderator-archived or ambiguous topic is held for review; the bot does not create a replacement that would discard the discussion association.

## Releases

The existing official-release path remains in place: a published release from the software repository creates or updates one bot-authored message in the verified announcements destination. Release notes, the official tag and validated asset links are bounded and rendered as untrusted text. Draft releases are excluded. The existing release association and reconciliation logic prevent duplicate messages after uncertain writes.

## Human decision and worker requests

The current platform has no independent worker-request or decision-request record, event, outbox destination or publisher. `decision-requests` is moderator-only and is not an automated intake queue. The existing `architecture_decisions` question lifecycle is the supported route for a public architectural question; its canonical record and approved English publication belong in RustKore-DEV, and its synchronized discussion belongs in `#decisions`. Task states and activity events can expose official task progress in `#tasks`, but no modeled `task.blocked`, cancellation or reopen event carries a worker-authored intervention request. A reservation release is not cancellation or proof that work ran.

For now, moderators can use `#decision-requests` for staff triage while linking back to the official task or decision; no request status should be treated as official there. If automated, auditable worker escalation is required, it needs a product-approved extension to the task/decision workflow before implementation. A candidate contract is a narrowly scoped escalation attached to an existing task or public decision (no free-standing Discord-owned record), with authorized actor and source revision, an idempotent outbox event, explicit states `requested → triaged → linked/answered → resolved` or `withdrawn`, correlation to the source record, retry/reconciliation behavior, and a moderator-only Discord projection. Community comments remain unsynchronized. This is a proposal, not an approved product decision or implemented feature.

## Forum permissions

Before writing, the Worker verifies bot identity, guild, forum type and effective access. Ordinary members are denied `Create Posts` (`SEND_MESSAGES`) on all four synchronized forums; community replies remain allowed with `Send Messages in Posts`. The `@everyone` channel overwrite also denies public/private thread creation and polls. The Core Team's native Discord Administrator exception remains. No persistent Gateway is required.

### Applied Discord inventory (2026-12-17)

| Channel | ID | Final tags and permissions | Decision |
|---|---:|---|---|
| `#decisions` (formerly `#architecture`) | `1578604680479641600` | Existing architecture forum | Preserve all 12 topics, discussions and RustKore-DEV links. |
| `#discussions` | `1578604747609481287` | Open technical discussion forum | Preserve as the free discussion space. |
| `#decision-requests` | `1578604819868946542` | Moderator-only forum | Preserve as manual moderator triage/discussion only. No canonical request entity, event, outbox destination or Worker publisher currently targets it; keep authoritative records in RustKore-DEV and link them here when needed. Preserve existing posts; do not create a parallel request system. |
| `#tasks` | `1578604882296840242` | Available `1578608279687274618`; In Progress `1578608293767544842`; Blocked `1578608306530943076`; Review `1578608319042691182`; Integrated `1578608333391265792` (renamed from Completed); Approved `1583278805643165808` | Approved and Integrated are distinct. Legacy Cancelled was removed because cancellation is not an official task state. The bot has channel-scoped Manage Posts for the synchronized lifecycle. |
| `#issues` | `1578605271092170822` | Bug `1578605843706937405`; Regression `1578606012104056862`; Performance `1578606102935765192`; Compatibility `1578606110783307837`; Open `1583277112289132575`; Resolved `1578606145189445742`; Closed `1583277201481273396` | Legacy classification tags retained. Investigating and Confirmed were removed after finding no dependent public posts. Bot changes lifecycle tags and preserves moderator classifications. |
| `#pull-requests` | `1583275018392043650` | Draft `1583275283501547529`; Open `1583275432839749844`; Changes Requested `1583275614985785487`; Approved `1583275857278017607`; Merged `1583276084512817163`; Closed `1583276217841361090` | New forum under DEVELOPMENT. Require Tags remains off. |
| `#github` | `1578604531934298174` | Text channel; public View Channel denied | Retired and hidden. Historic message retained; topic directs issue/PR discussion to their forums. |
| `#workers` | `1578604475990671562` | Text channel; public View Channel denied | Retired and hidden. Historic message retained; topic directs official task/progress to RustKore-DEV. |
| `#announcements` | `1578594107280859166` | Existing announcement channel | Institutional announcements and official releases share this channel. The legacy `#releases` channel (`1578604606991372357`) is to be hidden from public navigation with its history preserved; do not delete it. |
| `#bot-testing-forum` | `1583234386122514532` | Private in INTERNAL | Preserve its synthetic lifecycle topic, community reply and pre-existing channel-scoped Manage Posts overwrite for isolated validation; no permission or content change was made there. |

In the four synchronized forums, `@everyone` has Create Posts denied and Send Messages in Posts, View Channel and Read Post History allowed. Contributors and maintainers do not override the create denial. Core Team has the native Administrator exception. The four public synchronized forums grant the bot Manage Posts (API `MANAGE_THREADS`) through channel-scoped overwrites, in addition to View Channel, Send Messages, Embed Links, Read Message History and Send Messages in Posts. The private `#bot-testing-forum` in INTERNAL retains its pre-existing channel-scoped Manage Posts validation overwrite; it was not modified. The bot has no guild-level Administrator, Manage Channels, Manage Roles or Manage Threads grant. The Worker validates the official association before modifying a topic and does not delete posts. Keep community replies enabled. The live effective-permissions preflight must pass for each destination before delivery activation.

## Activation sequence

1. Confirm the channel-scoped `MANAGE_THREADS` grants on all four public synchronized forums, preserve the existing private test-forum overwrite, and verify the bot has no guild-level Administrator, Manage Channels, Manage Roles or Manage Threads grant. Rerun effective-permission preflight for each forum before activation.
2. Complete independent review and integrate the prepared draft PRs in dependency order: #93 (architecture publisher and migrations), #99 (release routing and server config documentation), #100 (catalog coverage), then #101 (institutional publisher copy). PR #91 is already integrated; no merge is performed in this preparation.
3. After the approved PRs are integrated, apply the remote migrations in order: `0050_discord_topic_archive_state.sql`, `0051_discord_pull_requests.sql`, `0052_discord_initial_backfill.sql`, `0053_discord_github_reconciliation_scan.sql`, `0054_discord_decision_topic_lifecycle.sql`, and `0055_discord_architecture_publication_review.sql`. The latest read-only production migration check found all six pending. Do not merge the draft PRs or apply these migrations as part of this preparation. Do not clear or reset source cursors.
4. Deploy the merged Worker with `BOT_AI_ENABLED`, `BOT_GATEWAY_ENABLED`, `M4_COMMENT_SYNC_ENABLED`, `DISCORD_EVENT_DELIVERY_ENABLED` and `DISCORD_INITIAL_BACKFILL_ENABLED` set to `false`. Reconcile production non-secret variables with this versioned configuration and set `DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID=1583275018392043650`.
5. Verify `/health`, D1 migration status, poll checkpoints, event/outbox/link health, forum IDs/tags and effective permissions. Keep delivery disabled while discrepancies remain.
6. Prepare a small open-only reconciliation using existing checkpoints. Review proposed entities and outbox rows; do not enqueue historical closed issues or PRs. Keep backfill off until explicitly approved.
7. In a separately approved activation, enable event delivery and monitor the outbox and Worker health after each bounded canary. Keep AI, Gateway, M4 and broad backfill disabled.
8. To stop safely, set `DISCORD_EVENT_DELIVERY_ENABLED=false`, verify Worker health and that queued events/checkpoints remain intact, and stop widening the canary. Only then consider a code rollback. Never delete queued work or reset source cursors to stop delivery.

## Limits and failure handling

GitHub polling continues on the existing five-minute Worker Cron. It validates the two repositories once per invocation and processes bounded pages for issues, pull requests and releases within shared REST, D1 and wall-clock budgets. Rate limits, malformed responses and identity uncertainty leave the source checkpoint unchanged for retry. Discord delivery is performed before discovery, so newly observed records can be delivered on the next Cron invocation.

Each stable record has at most one association keyed by entity type, source record and destination. The dispatcher uses leases, ordered aggregate revisions and snapshots in the existing outbox. Uncertain writes are reconciled before retry; missing associations after a previously processed revision, duplicate candidates, deleted messages, locked topics and moderator archives block rather than create a duplicate. Discussion messages are never deleted automatically. Local D1 migration and simulated API tests cover migration preservation, bounded polling, idempotence, state updates, moderation checks and retries; they do not constitute live Discord activation evidence.

## Product-scope reference

Client repository: `RustKore-MVP-Client`; branch: `codex/mvp-baseline-r12-client`; inspected commit: `c57027e3602a8c5be78d093e0420f97e5868a1ea`; observation date: 2026-12-17. `docs/architecture.md` SHA-256: `5ff3d0cf04b37ef16416a7d8db7a3efb41470617022e160fe2dc53c82ca29434`; scope baseline `RK-MVP-2026-12-15-r1.2`, specification v0.8.0. The channel description follows its headless/CLI boundary and MVP milestones. No client code or UI was changed.
