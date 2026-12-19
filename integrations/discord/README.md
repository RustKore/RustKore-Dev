# RustKore Discord Institutional Publisher

This local command publishes the six versioned institutional messages in `content/` through the official Discord REST API v10. It uses the bot identity already installed in the RustKore server. It has no Gateway connection, user OAuth, webhooks, hosting dependency or automatic startup behavior.

## Safety defaults

- `preview`, `validate`, `check`, `plan` and `verify` do not write to Discord. `preview` and `validate` do not read credentials or call Discord.
- `apply` refuses to run without the explicit `--confirm` argument. Review `plan` output immediately before using it.
- The publisher accepts only channel IDs from `channels.json`; the channel names in content are labels, not routing inputs.
- Every write preflights the authenticated bot, configured application ID, guild, all configured channel IDs and types, and effective per-channel permissions through Discord's current member-permissions endpoint.
- Effective permissions are read from `GET /channels/{channel.id}/permissions/member/{user.id}`. Pinning uses the current `PUT /channels/{channel.id}/messages/pins/{message.id}` endpoint.
- Message mentions are disabled with `allowed_mentions: { parse: [] }`.
- Creates use Discord's `nonce` and `enforce_nonce` only for short-window duplicate protection. Explicit HTTP 429 responses receive bounded retries using `Retry-After` or `retry_after`; a final definite 4xx rejection restores the prior registry entry. A timeout, network failure, invalid write response or 5xx leaves the create pending for reconciliation and is never retried blindly. Current posts carry stable identity in the embed footer's versioned `icon_url`; Link Buttons carry navigation only. Legacy technical footer markers and legacy Link Button correlation remain readable.
- Missing registered messages, unregistered candidates, ambiguous matches, invalid correlations and incomplete history scans are blocked unless an explicitly reviewed `--recover KEY` operation applies. A pending create left by an uncertain response can automatically adopt one candidate that passes all identity, content and destination checks.
- History scans classify complete absence, a unique candidate, multiple candidates and incomplete searches. A potential candidate with an invalid or conflicting new correlation is blocked; it cannot fall through to a legacy marker. Unrelated messages and arbitrary third-party footer icons are ignored. Creation is allowed only after the bounded scan establishes absence.
- Before editing or pinning, a registered message must match its exact ID, allowlisted channel, bot author, non-webhook status, guild/channel correlation and message revision. A registry mismatch is blocked; use explicit `--recover KEY` only after reviewing the unique candidate.
- `check` reports an empty registry as `UNPUBLISHED` with success, while invalid identity, missing messages, ownership mismatches, content differences and pin differences have distinct diagnostics. `plan` exits nonzero for any `BLOCKED` row. `verify` exits successfully only when all six publications are fully verified.
- A message configured with `pin: false` that is already pinned is reported as `BLOCKED`; the publisher never unpins automatically. Remove the pin manually, if appropriate, before verifying again.
- Only `apply` accepts `--confirm`, `--key` and `--recover`. Other commands reject options, and duplicate or incomplete options fail.
- An exclusive lock file prevents two publisher runs from writing concurrently. The registry is written through a synced temporary file and atomic rename.

## Message correlation contract

All new institutional and M3 messages use the shared, versioned `rk1` value in the URL fragment of the original embed `footer.icon_url`, shaped as `rk1.<kind>.<entity-type>.<entity-id>.<revision>.<source-id>.<event>`. The asset base is `https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png`. Publication identity is a stable publication key plus content hash and guild/channel IDs. M3 identity uses task/decision UUIDs or GitHub repository/remote-number pairs, a positive aggregate revision, source activity/history/GitHub event UUID and a validated event code. It contains no credentials, private content or authorization data. The format validator accepts only documented kind/type/event combinations and canonical encoding.

This versioned PNG URL is a permanent compatibility contract. Keep it public and stable even if the site logo, favicon or current Discord footer icon changes. Correlation is parsed from the original `icon_url`; `proxy_icon_url` is Discord-generated presentation metadata and is never used for identity. Recovery does not request the image over HTTP, so image/CDN unavailability does not affect correlation.

Navigation and correlation are separate. Buttons are present only for useful navigation, and their URLs contain no correlation parameters. The Worker and publisher continue reading the two earlier formats: correlation in Link Button URLs and technical footer markers. A present but invalid, duplicate or conflicting `rk1` value is authoritative failure and blocks recovery; neither legacy format can override it.

The institutional content hash covers message content and normalized embed content, including the friendly footer, but excludes only the `footer.icon_url` value. That avoids a circular dependency because the fragment carries the revision hash. Readers retain compatibility with the persisted local registry and previously stored embed-only hashes; Discord-normalized `proxy_icon_url` is ignored when comparing REST responses.

For publisher recovery, candidates are identified from the exact legacy marker, the publication-specific friendly footer, a correlation naming the publication, or a bot-authored exact content/embed fingerprint. Candidate discovery tolerates footer damage; adoption then checks uniqueness, authorship, webhook status, channel, guild, correlation revision, full content and pin state. Multiple candidates, invalid/conflicting identity, history API errors, invalid pagination or reaching the 5,000-message bound return `BLOCKED`; only a complete scan with no candidates establishes absence. For uncertain M3 topic creation, the exact title sent is checkpointed before POST and both current and attempted names are scanned; starter correlation must then match. Uncertain notifications and release messages require a unique correlated bot-authored match; absence or invalid identity blocks retry rather than proving the POST failed. Long release tags keep their original GitHub URL in the entity snapshot; if that navigation URL exceeds Discord's 512-character Link Button limit, the button opens the repository's official Releases listing without truncating the tag or embedding correlation metadata. See the [Discord Message resource](https://docs.discord.com/developers/resources/message) and [Channel resource](https://docs.discord.com/developers/resources/channel). No Gateway or privileged Message Content intent is used.

## Requirements and configuration

- Node.js 22.18 or newer. Native `fetch`, Node's TypeScript type stripping and JSON import attributes are used; there are no additional packages.
- `DISCORD_BOT_TOKEN`: bot token, supplied only to the local process through the environment.
- `DISCORD_APPLICATION_ID`: the expected application/bot ID as a string. Obtain it from the Discord Developer Portal; do not guess it. The authenticated bot ID must match.
- Optional `RUSTKORE_DISCORD_REGISTRY`: local registry path. The default is `~/.rustkore/discord/publications.json` (under the current user's home directory on each OS). The file and lock are created with owner-only permissions. The registry contains no credentials.

### Wrangler source of truth

`wrangler.jsonc` is the source of truth for non-secret Worker configuration. The verified application, task, architecture-discussion, issue, pull-request and release destination IDs are versioned there. The pull-request forum is `1583275018392043650`. `DISCORD_TASKS_TAGS`, `DISCORD_ISSUES_TAGS` and `DISCORD_PULL_REQUESTS_TAGS` are JSON maps from state keys to exact Discord tag **names**, not IDs. Each map is checked against the destination forum before delivery; task `Approved` and `Integrated` resolve to different tags. Issues require `Open`, `Resolved` and `Closed`; pull requests require `Draft`, `Open`, `Changes Requested`, `Approved`, `Merged` and `Closed`. `BOT_ENABLED`, `BOT_AI_ENABLED`, `BOT_GATEWAY_ENABLED`, `DISCORD_EVENT_DELIVERY_ENABLED`, `DISCORD_INITIAL_BACKFILL_ENABLED`, `M4_COMMENT_SYNC_ENABLED` and `ARCHITECTURE_DELIBERATION_ENABLED` are all explicitly `false` in the checked-in configuration. `PRIVACY_TREATMENT_ENABLED` is also `false`.

Secrets (`DISCORD_BOT_TOKEN`, `DISCORD_OAUTH_CLIENT_SECRET`, `GITHUB_API_TOKEN` and `GITHUB_OAUTH_CLIENT_SECRET`) stay in Cloudflare's encrypted secret store and must never be added to `vars`, source, local committed files, command arguments or logs. Dashboard-only non-secret values are not an alternate source of truth: Wrangler deploys reconcile variables from this checked-in configuration. Do not use global `keep_vars` or temporary deployment overlays to preserve application configuration.

The latest read-only production audit found the active deployment at `bdf25635-1f02-4b12-a2d9-f664eda6bbde` (2026-12-17 18:24 UTC); the current PR has not been merged or deployed. Production has migrations `0050_discord_topic_archive_state.sql` through `0053_discord_github_reconciliation_scan.sql` pending. The versioned event delivery, AI, Gateway, M4 and initial-backfill flags remain `false`. The published Worker configuration previously differed from source, so read and reconcile the effective non-secret variables during the approved rollout; this preparation did not change production configuration.

Do not put the token in command arguments, shell history, source files, logs or a committed `.dev.vars` file. The publisher never prints request headers or API response bodies.

## Task event delivery (M3.1 + M3.2)

The persistent task publisher reuses `discord_event_outbox` and `discord_entity_links`. `DISCORD_EVENT_DELIVERY_ENABLED` remains `false` in Wrangler and the Worker fails closed when it is absent. While disabled, task mutations do not enqueue new Discord work and the scheduled handler does not call Discord. This integration does not change the M1 institutional publisher or M2 OAuth identity linking.

## Public architectural decision delivery (M3.3)

Public architecture decisions use the same outbox, association table, leases, bounded batch scheduler, retry/reconciliation and checkpoints as tasks. Their existing logical link key remains `discussions` to preserve stored correlations, but the physical destination is configured only by `DISCORD_DECISIONS_FORUM_CHANNEL_ID`; it points to the existing `#architecture` forum (`1578604680479641600`), which is intended to be renamed `#decisions`. The separate open-discussion forum remains `DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID` (`1578604747609481287`) and is not a fallback. The configured decision destination must be a type-15 forum in the already authorized guild. Missing or invalid configuration leaves the queued event pending without an outbound request. Keep `DISCORD_EVENT_DELIVERY_ENABLED=false` and `PRIVACY_TREATMENT_ENABLED=false` unless separately authorized in a controlled environment.

`architecture_history` is the event source. Public creation or publication creates a topic; public edits and alternatives update the existing topic; approval, rejection, replacement and model application update and notify. Public question-record events (`question_recorded`, `question_updated`) are accepted by the same visibility check. Private draft creation/editing creates no delivery row. Comments and private/admin history are excluded. The public starter contains the English question, option names when useful, a concise discussion invitation, and the live source-record state. It omits decision classes, administrative rationale, task links, empty fields, and member-specific locale. D14 reflects the native-YAML MVP baseline instead of advertising obsolete format alternatives; D55 is labeled Post-MVP; D56 is phrased as an MVP validation criterion. Titles/questions/options use the shared, source-matched translation catalog to normalize known Portuguese source text to canonical English regardless of UI locale. Unknown source text is preserved and remains subject to English authoring in the official record.

The `Architecture reference` Link Button opens the permanent `https://rustkore.dev/architecture.html#decision=Dxx` page without tracking parameters. Correlation in the versioned footer icon carries the stable decision ID, revision, source-history ID and public operation. The visible footer is `RustKore · Architecture`; history snapshots are never copied. The worker rechecks current public visibility before every Discord API request, including retries and reconciliation. Legacy markers and Link Button correlations remain readable; uncertain creation is reconciled from the bot-authored starter's original footer icon before another create is allowed.

The bot archives a question after the official `question_state` becomes `closed` and records `archive_state='closed_by_bot'`. A later official reopen may unarchive and reuse that same topic only when that marker proves the bot performed the archive. A moderator archive with no bot marker is preserved. Updating a decision patches its starter and topic name in place; it never replaces community replies.

When enabled in a controlled environment, eligible activity and its outbox row are committed in the same D1 batch as the task transition. The logical destination is `tasks`, mapped at runtime only to the public `DISCORD_TASKS_FORUM_CHANNEL_ID` in `wrangler.jsonc`. The ID must identify a type-15 `GUILD_FORUM` in the existing authorized guild. Creation uses `POST /channels/{id}/threads` to create the topic and initial message together. New topics use the task title as their name; immediately before the POST, the exact attempted name is saved in `discord_event_outbox.attempted_topic_name` with the reconciliation intent. This allows recovery to match a topic created before its response was lost even if the title changes again before the retry. The name is cleared atomically when the topic link is committed. A style-5 Link Button opens the permanent task page; its URL contains navigation only. The footer icon carries the entity ID, aggregate revision, source-activity ID and event action. The visible footer is `RustKore · Development Tasks`; old `rk-task`, `rk-snapshot` and `rk-event` markers remain accepted during upgrade and reconciliation. The initial embed is a compact English summary built from public task serializer fields: title, a bounded description excerpt, module, priority, size, official state, public assignee when reserved and dependencies. The button supplies the task link, so it is not repeated in the description. Acceptance criteria, submission summaries, review comments, administrative reasons, activity history and private data are not copied. Mentions are disabled.

The queue covers task creation and edits, claims and releases, reservation expiration, submission, acceptance/rejection and integration. It excludes heartbeats, lease renewals, authentication and administrative-only events. Silent events update the topic name/summary; consecutive silent snapshots may be consolidated into the next eligible delivery, but notification events remain ordering barriers and are never discarded. Submission, review and integration append one topic-local notification, correlated by the footer icon independently of its navigation button. A notification is reconciled independently from the summary update. Repeated delivery does not create a second topic or notification. The task activity remains the event source; there is no second event history. The existing public task view has no visibility flag, so tasks exposed by the public task endpoints are eligible; the publisher rechecks that the task and source activity still exist before writing.

The initial task backfill is opt-in and uses a bounded cursor in D1 to queue current public, non-integrated tasks through the shared outbox. It skips records that already have an association or outbox history. The flag remains false by default. A task with a prior delivery but no association is blocked for review; an uncertain topic creation must reconcile, and a stored association is never silently recreated if the forum topic disappears.

The five-minute Cron processes queue entries one at a time, up to 10 per invocation. Before each delivery it checks that the run still has room for a worst-case delivery: 12 Discord REST calls out of 48 (Workers Free allows 50 external subrequests), 30 D1 queries out of 50 (Workers Free allows 50 D1 queries, a batch counts as one, the run spends 2 before delivering, and the costliest path, a notification on an archived legacy topic, uses about 24 plus its failure write), and 10 seconds out of a 60-second wall budget. It stops early on an empty queue, a rate limit, or an outcome that points at a shared problem (Discord, storage, configuration or permissions); event-specific outcomes do not stop the run. A delivery has a 10-second wall budget, 45-second lease, at most 12 REST calls, at most 1.5 seconds per operation bounded by remaining time, and at most 12 attempts. On Workers Free the D1 budget is the binding limit: a typical first publication uses about 13 D1 queries, so a run delivers 2 events, a theoretical ceiling of about 24 events/hour in an uninterrupted healthy run. On Workers Paid (1,000 D1 queries, 10,000 subrequests) the 10-event cap applies, about 120 events/hour. These are queue-delay estimates, not measured production throughput; Discord rate limits, retries and blocked items can extend delivery time. D1 and total CPU were exercised only locally, not under live load.

For the synchronized forums `#decisions`, `#tasks`, `#issues` and `#pull-requests`, the bot requires effective `VIEW_CHANNEL`, `SEND_MESSAGES`, `SEND_MESSAGES_IN_THREADS`, `EMBED_LINKS`, `READ_MESSAGE_HISTORY` and `MANAGE_THREADS` (Manage Posts in the Discord UI). Grant Manage Threads as channel-scoped bot overwrites on those four public forums; do not grant it at guild role level. The separate private `#bot-testing-forum` in INTERNAL retains its pre-existing validation overwrite unchanged. Do not grant Administrator, Manage Channels or Manage Roles. Discord's forum post endpoint uses `SEND_MESSAGES` and ignores `CREATE_PUBLIC_THREADS`. The Worker only updates, archives and reopens topics that it has validated against an official entity association; it has no automatic topic deletion path. Keep community replies enabled. For synchronized forums, the preflight requires `@everyone` to be denied `SEND_MESSAGES` and allowed `SEND_MESSAGES_IN_THREADS`, and fails closed if an ordinary role/member overwrite allows post creation; Discord roles with inherent `ADMINISTRATOR` permission are exempt. Before activation, administrators must review all effective permission paths. Task state names map to existing forum tags and each configured name is resolved uniquely against `available_tags`; unrelated tags are preserved. If Discord requires a tag, publication is blocked until every official state has a configured tag.

HTTP 429 responses persist `Retry-After`; the Worker does not sleep for rate limits. Topic creation with an uncertain result is reconciled against bounded active and archived forum topics and the authored starter marker. Summary edits are idempotent and can be repeated. Notification posts carry a stable event marker; after an uncertain result, the Worker searches up to 100 recent thread messages. A unique bot-authored match with valid footer correlation completes the event. No match does not prove the write failed because messages may have been removed or lie outside the bounded search, so inconclusive results block for review; the Worker never blindly reposts an uncertain notification. Every new write checks the current lease immediately before sending. An archived task topic is not reopened unless the bot's archive marker proves it archived the topic for an integrated task. Issues and pull requests reopen only when the bot's closure marker is present. Moderator-archived, locked, deleted or invalidly associated topics are held for review; discussion and replacement posts are never removed or silently recreated. Integrated task threads are archived by the bot.

An authenticated administrator can inspect bounded queue metadata and a read-only dry-run at `GET /api/admin/discord/outbox`. The endpoint performs no Discord requests and does not mutate queue state. It omits content, bot tokens and response bodies. It is diagnostic only, not an activation workflow.

Before future activation, first verify the effective permissions for all synchronized forums, add distinct `Approved` and `Integrated` tags, create and authorize the `#pull-requests` forum, and configure its verified ID. Store required tokens only as encrypted Worker secrets. Inspect poll cursors, links, pending/uncertain/blocked outbox rows and reconciliation state; enable the open-record initial backfill only if it is deliberately approved. Then activate the Worker event flag and observe a small canary through the existing outbox diagnostic. AI, Gateway, M4 and architecture-deliberation flags remain off. No channel, message, permission, production setting or deployment is changed here. The Cron may record an expired reservation into the shared task activity/outbox; it does not treat a reservation as proof of actual execution.

Task event metadata, associations and Discord snowflakes remain in the restricted subject inventory and are subject to the existing manual privacy review. D1 does not copy Discord message bodies; Discord controls its own message retention. Automated deletion remains disabled.

## GitHub issues, pull requests and releases

GitHub discovery shares the existing five-minute Worker Cron, poll-source checkpoints and delivery outbox. It reads public issues from both configured repositories, public pull requests from both repositories, and official releases from the RustKore software repository. Issues and pull requests each have at most one bot-owned forum topic per source record; their current snapshot replaces the prior starter contents. Issue close reasons distinguish completed work from other closures. PR snapshots include draft/readiness, head SHA, a bounded paginated review summary and aggregated check-run counts when the GitHub API makes them available. Comments do not erase a reviewer's prior approval or change request; dismissals are honored. Reviewer approval does not assert that all merge requirements are met. Empty checks report “No checks reported”; incomplete API pages are never presented as passing. No commit, check or comment is emitted as a separate Discord message. Merge/close archives the associated PR topic; reopening reuses that same topic only when the bot's archive marker confirms ownership of the closure. Releases retain their existing single-message destination and in-place update/reconciliation flow.

`DISCORD_INITIAL_BACKFILL_ENABLED` is an explicit, default-off gate for controlled initial publication. Initialized issue and PR poll sources receive separate durable open-only reconciliation cursors; incremental polling continues first and keeps its existing checkpoints, so closes and merges are not blocked. One reconciliation page runs after incremental sources when the shared budget allows. The scanner skips records already observed or associated and never bulk-publishes closed history. Eligible non-integrated public tasks use their existing bounded task backfill. AI inference, Gateway operation, M4 comment synchronization and event delivery remain disabled in versioned configuration. See [the current GitHub-to-Discord contract](../../docs/m3-4-github-discord.md) for the pre-activation ACL and outbox checklist.

## Exact commands

Run from the RustKore-DEV repository root:

```sh
# Content preview; no token and no API calls
npm run discord -- preview

# Local content, configuration and Discord embed-limit validation
npm run discord -- validate

# Read-only server identity, guild, channel, permission and registry checks
# An empty registry is a valid UNPUBLISHED state; invalid configuration exits nonzero.
npm run discord -- check

# Read-only operation plan; first run may list CREATE for all six keys.
# Any BLOCKED row makes the command exit nonzero.
npm run discord -- plan

# Publish/update all six only after reviewing the plan
npm run discord -- apply --confirm

# Publish/update one stable key
npm run discord -- apply --confirm --key rules

# Inspect and explicitly recover/adopt one missing or unregistered publication
npm run discord -- apply --confirm --recover rules

# Verify all six registered message IDs, markers, content, authorship, channels and pin states.
# Success exit status means every expected publication was verified.
npm run discord -- verify
```

`--key` and `--recover` take only these stable keys: `rules`, `community_roles`, `welcome`, `introductions`, `project_status`, `announcements`. Arbitrary destination IDs are not accepted.

`community_roles` is published in the existing `#roles` channel (`1580267878089887946`). The prior bot-authored role post in `#rules` is not deleted. After the new post is reviewed and verified, edit the old post to a short redirect and unpin it, retaining its message ID and discussion history so replies and moderation context remain intact. Suggested redirect: “Role responsibilities are now described in #roles. This earlier post remains for its discussion history.”

The other five stable publication keys retain their registered IDs and are edited in place. New institutional posts use friendly footers (`RustKore · Community Rules`, `RustKore · Community Roles`, `RustKore · Welcome`, `RustKore · Introductions`, `RustKore · About RustKore`, `RustKore · Community Updates`) with the versioned PNG correlation icon. No self-link button is used. The existing `rk:official:<key>` markers and earlier Link Button correlations remain readable for recovery.

To provide the token without placing its value in the command line, export it in the local shell first, then run the commands above. For a one-shot local session, read it from a protected prompt or your local secret manager into the environment; never paste it into chat.

## First publication procedure

1. Set `DISCORD_APPLICATION_ID` and `DISCORD_BOT_TOKEN` in the local process environment.
2. Run `npm run discord -- validate` and inspect `npm run discord -- preview`.
3. Run `npm run discord -- check`. This confirms the live identity and server configuration; with an empty registry it will report that no publications are registered.
4. Run `npm run discord -- plan`. Confirm that each intended key shows `CREATE`, and that there are no `BLOCKED` rows.
5. Only after the owner has reviewed that output, run `npm run discord -- apply --confirm`.
6. Run `npm run discord -- verify`. Treat the work as published only when this verifies all six messages and their configured pins.

The `community_roles` migration uses `npm run discord -- transfer --confirm` after `plan` has been reviewed. It verifies and publishes the new post in #roles, then updates the registry without deleting the former #rules message. The old message needs the redirect above and must be unpinned manually after verification; this implementation does not remove it.

If the history scan reaches 5,000 messages, the publisher blocks creation rather than assuming that no older copy exists. Investigate the channel and recover/adopt the unique marked message explicitly before continuing.

## Updates and recovery

Edit the JSON for the stable key, then run `validate`, `preview`, `check` and `plan`. An existing message is edited in place; its Message ID is preserved. A registered message that has disappeared or whose ID/marker association differs is blocked until an operator explicitly uses `apply --confirm --recover KEY`. The recovery scan must find exactly one bot-authored, non-webhook message with the matching publication marker; otherwise the publisher stops for manual resolution. `check` and `verify` separately report a missing message, a wrong author/webhook, content mismatch, marker mismatch and pin mismatch.

When a create request times out after Discord may have accepted it, the local registry retains a `pending` entry. Run `check` and `plan` to reconcile by marker before trying again. If the message is found, its ID is recorded on the next explicitly authorized `apply`; if it cannot be found, use `--recover KEY` only after inspecting the channel.

## Permissions

Grant only the capabilities required in the relevant allowlisted text channels:

- Read-only `check`/`verify`: `VIEW_CHANNEL`, `READ_MESSAGE_HISTORY`.
- `plan`/`apply`: the read-only permissions above plus `SEND_MESSAGES` and `EMBED_LINKS`.
- `PIN_MESSAGES` in `rules`, `roles`, `general`, `introductions` and `project-status`, because their publications are configured to pin. The `announcements` publication is not pinned.

No Administrator, Manage Roles, Manage Channels, Manage Messages, Manage Webhooks, or gateway intents are used. The publisher reports the channel and missing capability when effective permissions do not satisfy the preflight.

## Versioned publications and channels

The content and execution order are:

| Order | Key | Destination | Title | Pin |
|---:|---|---|---|---|
| 1 | `rules` | `rules` | Community rules | Yes |
| 2 | `community_roles` | `roles` | Community roles | Yes |
| 3 | `welcome` | `general` | Welcome to RustKore | Yes |
| 4 | `introductions` | `introductions` | Say hello (if you like) | Yes |
| 5 | `project_status` | `project-status` | About RustKore | Yes |
| 6 | `announcements` | `announcements` | Build RustKore in the open | No |

Institutional embeds use copper `#C67446`, matching the RustKore-DEV accent already used in `public/styles.css`. Community-role references use Discord role IDs and the current role names/colors from the guild; the message publisher does not duplicate role colors. `allowed_mentions.parse` stays empty so those references do not notify members. Welcome channel links use configured Discord channel IDs. Automatic M3 embeds use event-semantic colors and a compact title, summary, metadata and state layout with one primary entity-navigation button and no repeated body permalink.

## Validation and acceptance record

### PR #62 message-design update

- Local validation on the PR worktree: `npm test` passed (391 Vitest tests and 20 Node tests), `npm run lint`, `npx tsc --noEmit`, `npm run format:check`, `git diff --check`, and local D1 migration inspection passed (no migrations pending).
- The preview page renders 15 representative M3 snapshots and notifications at 375, 768, 1280 and 1920 pixels in light and dark themes. Browser inspection found no horizontal overflow; samples contain navigation buttons only when useful. This is a layout preview, not a Discord client screenshot.
- Historical unit fixtures verify navigation payloads, identity/revision/source/action checks, legacy markers, and uncertain-create recovery. A separate authorized Discord REST POC later confirmed original footer-icon URL persistence and retrieval after creation and edit in private text and forum channels; that POC did not run the local Worker scheduler against Discord.
- No Discord messages or channels were changed. `DISCORD_EVENT_DELIVERY_ENABLED=false` and `PRIVACY_TREATMENT_ENABLED=false` remain in Wrangler configuration.

### Automated validation

- At M1 head `ae1a94ace64e50664885253dd4c965ccf7bb5934`, `npx tsc --noEmit` passed.
- `npm test` passed: 18 Vitest files / 228 tests, plus 6 Node tests. These tests use mocked Discord API responses; they do not contact the official server.
- Discord Message and Component API references checked 2026-12-09: [Message Resource](https://docs.discord.com/developers/resources/message), [Button component reference](https://docs.discord.com/developers/components/reference#button), [Channel Resource](https://docs.discord.com/developers/resources/channel), [Message Content Intent](https://docs.discord.com/developers/events/gateway#message-content-intent), and [native Markdown subtext](https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline). Link Buttons store navigation in `url`, exclude `custom_id` and do not generate interactions; the Discord REST POC confirmed footer `icon_url` fragment persistence on bot-authored messages. Fixture-based scheduler validation remains separate from that live REST evidence.
- Cloudflare Workers documentation and limits checked 2026-12-09: [Workers overview](https://developers.cloudflare.com/workers/) and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). No runtime limits or Worker behavior were changed in this visual update.
- RustKore-DEV `main` at `e463dd748a3a686f79e237063ce9b6220d1ab6eb` was inspected before implementation. The official OpenKore research reference was `master` at `a7cfa512f7cda4d71f404ded71c9e1ccf2978a2d` on 2026-12-05; no OpenKore source was imported or changed.

### Operational acceptance reported by the project owner

The owner reports that live Discord API authentication, guild/channel identity and permissions all passed. The authorized apply preserved the original pinned `rules` message and created the five remaining publications. A live `verify` returned six `UNCHANGED` results, and the subsequent `plan` reported no further changes.

| Key | Channel | Message ID | Accepted state |
|---|---|---:|---|
| `rules` | `rules` | `1578854938094608458` | Preserved original; pinned; `UNCHANGED` |
| `community_roles` | `rules` | `1578857445768298662` | Created; pinned; `UNCHANGED` |
| `welcome` | `general` | `1578857451724345466` | Created; pinned; `UNCHANGED` |
| `introductions` | `introductions` | `1578857456828678266` | Created; pinned; `UNCHANGED` |
| `project_status` | `project-status` | `1578857461383954605` | Created; pinned; `UNCHANGED` |
| `announcements` | `announcements` | `1578857467339612182` | Created; not pinned; `UNCHANGED` |

This is owner-reported live operational evidence, separate from the automated, mocked test results above. No live API request or publication was performed while recording this documentation.

### MCP task catalog

The RustKore MCP task catalog has no Discord M1 entry. Record this as an organizational catalog-maintenance pending item; no unrelated Foundation task was reserved. The separate M2 identity-linking implementation and operational setup are documented in [identity-linking.md](identity-linking.md); this publisher remains independent of that feature.

## Limitations

Recovery is bounded to the latest 5,000 messages per destination channel; reaching that limit blocks automatic create/recovery. Future content or configuration changes should be validated with `validate`, reviewed with `plan`, and confirmed through `verify` after an explicitly authorized apply.
