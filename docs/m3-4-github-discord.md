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

## Forum permissions

Before writing, the Worker checks bot identity, guild, forum type and the bot's effective access. Discord's forum-create endpoint uses `SEND_MESSAGES` to create a forum post and explicitly ignores `CREATE_PUBLIC_THREADS`; therefore the synchronized forum contract denies `SEND_MESSAGES` to ordinary members while allowing `SEND_MESSAGES_IN_THREADS`. The Worker checks the effective `@everyone` permissions and fails closed if any ordinary role or non-bot member overwrite grants `SEND_MESSAGES`; roles with Discord's `ADMINISTRATOR` permission keep their inherent exception. This implementation does not change any live permission.

The current audit found that `@everyone` can create posts in the existing `#issues` and `#tasks` forums, so both fail the new bot-only creation contract and must be corrected by an administrator before activation. The Worker preflight fails closed until it sees the required policy. Topic-level messages from the community remain enabled.

### Read-only Discord inventory (2026-12-17)

| Channel | ID | Observed tags / permissions | Prepared change |
|---|---:|---|---|
| `#architecture` | `1578604680479641600` | Forum with existing architectural discussions | Keep all 12 topics and their RustKore-DEV links; no channel or tag migration |
| `#discussions` | `1578604747609481287` | Forum for open technical discussion | Keep as the free discussion space |
| `#decision-requests` | `1578604819868946542` | Separate forum with no canonical task or architecture-link dependency identified | Retire only after inventorying its posts; preserve channel history and links, then make read-only through a separately authorized permission change |
| `#tasks` | `1578604882296840242` | `Available` (`1578608279687274618`), `In Progress` (`1578608293767544842`), `Blocked` (`1578608306530943076`), `Review` (`1578608319042691182`), `Completed` (`1578608333391265792`), `Cancelled` (`1578608347232604312`); community can create posts | Add distinct `Approved` and `Integrated` tags. Do not map both states to the existing `Completed` tag. Reconcile existing bot topics against canonical task states before any deliberate activation; preserve the existing tags and history until that review is complete. Keep `Cancelled` because it has no official task-state counterpart today. |
| `#issues` | `1578605271092170822` | `Bug` (`1578605843706937405`), `Regression` (`1578606012104056862`), `Performance` (`1578606102935765192`), `Compatibility` (`1578606110783307837`), `Investigating` (`1578606118433722469`), `Confirmed` (`1578606131750903859`), `Resolved` (`1578606145189445742`); community can create posts | Add `Open` and `Closed`; map `Resolved` to the existing `Resolved` tag. The bot applies one state tag on create/update, preserves unrelated moderator tags, archives closed posts and changes the tag when re-opened. |
| `#pull-requests` | Not created | No live channel or tag IDs exist | Create a forum under `DEVELOPMENT` with `Draft`, `Open`, `Changes Requested`, `Approved`, `Merged` and `Closed` tags. Configure these names in `DISCORD_PULL_REQUESTS_TAGS`; set the verified forum ID only after creation. Do not enable Discord’s Require Tags flag. |
| `#github` | `1578604531934298174` | Text channel in `PROJECT ACTIVITY` | Retire only after the impact review; keep its messages and channel, with a separately approved read-only/redirect change. |
| `#workers` | `1578604475990671562` | Text channel in `PROJECT ACTIVITY` | Retire only after the impact review; preserve messages and channel. Official work and progress stay in RustKore-DEV. |
| `#releases` | `1578604606991372357` | Announcement channel | Keep as the automated feed for official GitHub releases. |
| `#announcements` | `1578594107280859166` | Announcement channel | Keep for institutional announcements and important service/project changes; do not duplicate release notes. |

For `#tasks`, the pre-activation tag plan is to add the two distinct tags while retaining `Completed` and `Cancelled` until linked posts have been checked against official task states. Any rename/removal of legacy tags is a separate, reviewed Discord change because a tag rename changes how existing posts appear. For `#issues`, preserve existing classification tags, add the `Open` and `Closed` state tags, and let the bot manage only `Open`, `Resolved` and `Closed` while preserving unrelated moderator tags. `DISCORD_ISSUES_TAGS` must match the forum’s exact tag names.

On `#issues` and `#tasks`, deny `Create Posts` (`SEND_MESSAGES`) to `@everyone` and all ordinary roles/member overwrites. Continue to allow `Send Messages in Posts` (`SEND_MESSAGES_IN_THREADS`) for the community. Grant the bot `View Channel`, `Send Messages`, `Send Messages in Posts`, `Embed Links` and `Read Message History`; the bot-only post creation path does not require a persistent Gateway. Preserve Discord's inherent `ADMINISTRATOR` exception. On the new `#pull-requests` forum, apply the same policy from creation. Configure all six state tags before activation, but do not set `Require Tags`: the Worker checks tag mappings and applies state tags while allowing the forum to remain usable during setup. The implementation does not change any live permissions or tags.

## Limits and failure handling

GitHub polling continues on the existing five-minute Worker Cron. It validates the two repositories once per invocation and processes bounded pages for issues, pull requests and releases within shared REST, D1 and wall-clock budgets. Rate limits, malformed responses and identity uncertainty leave the source checkpoint unchanged for retry. Discord delivery is performed before discovery, so newly observed records can be delivered on the next Cron invocation.

Each stable record has at most one association keyed by entity type, source record and destination. The dispatcher uses leases, ordered aggregate revisions and snapshots in the existing outbox. Uncertain writes are reconciled before retry; missing associations after a previously processed revision, duplicate candidates, deleted messages, locked topics and moderator archives block rather than create a duplicate. Discussion messages are never deleted automatically. Local D1 migration and simulated API tests cover migration preservation, bounded polling, idempotence, state updates, moderation checks and retries; they do not constitute live Discord activation evidence.

## Activation sequence

1. Verify and prepare the existing task and issue forum permissions, including `Create Posts` denied to `@everyone` and all ordinary member roles, and `Send Messages in Posts` allowed to the community.
2. Inspect existing linked task topics and official states. Add distinct `Approved` and `Integrated` tags to `#tasks`; keep existing `Completed` and `Cancelled` tags until the legacy mapping and all affected posts are resolved. Preserve unrelated/manual tags.
3. Create `#pull-requests` as a forum after the channel-impact review. Set its verified ID as the Worker variable `DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID`; none is invented in the checked-in configuration.
4. Decide the final inventory and then retire `#github`, `#decision-requests` and `#workers` only through a separate server change. Preserve all 12 architecture topics and their current D1 links. No channel or message deletion is authorized by this implementation.
5. Review and publish the local institutional-content files through the existing explicit publisher workflow; no publisher was run here.
6. Before the first GitHub poll, inspect current poll cursors, event backlog, links, outbox failures and reconciliation state. Enable the open-only backfill deliberately if the initial publication is wanted; do not enqueue the closed history. If sources are already baselined, stop and prepare a bounded reconciliation instead of merely toggling the flag.
7. In a separately approved activation, provide secrets and verified channel IDs, then enable event delivery. Keep AI, Gateway and M4 disabled. Inspect the outbox dry-run and a small canary set before widening delivery.

## Product-scope reference

Client repository: `RustKore-MVP-Client`; branch: `codex/mvp-baseline-r12-client`; inspected commit: `c57027e3602a8c5be78d093e0420f97e5868a1ea`; observation date: 2026-12-17. `docs/architecture.md` SHA-256: `5ff3d0cf04b37ef16416a7d8db7a3efb41470617022e160fe2dc53c82ca29434`; scope baseline `RK-MVP-2026-12-15-r1.2`, specification v0.8.0. The channel description follows its headless/CLI boundary and MVP milestones. No client code or UI was changed.
