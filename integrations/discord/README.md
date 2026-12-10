# RustKore Discord Institutional Publisher

This local command publishes the six versioned institutional messages in `content/` through the official Discord REST API v10. It uses the bot identity already installed in the RustKore server. It has no Gateway connection, user OAuth, webhooks, hosting dependency or automatic startup behavior.

## Safety defaults

- `preview`, `validate`, `check`, `plan` and `verify` do not write to Discord. `preview` and `validate` do not read credentials or call Discord.
- `apply` refuses to run without the explicit `--confirm` argument. Review `plan` output immediately before using it.
- The publisher accepts only channel IDs from `channels.json`; the channel names in content are labels, not routing inputs.
- Every write preflights the authenticated bot, configured application ID, guild, all configured channel IDs and types, and effective per-channel permissions through Discord's current member-permissions endpoint.
- Effective permissions are read from `GET /channels/{channel.id}/permissions/member/{user.id}`. Pinning uses the current `PUT /channels/{channel.id}/messages/pins/{message.id}` endpoint.
- Message mentions are disabled with `allowed_mentions: { parse: [] }`.
- Creates use Discord's `nonce` and `enforce_nonce` only for short-window duplicate protection. Explicit HTTP 429 responses receive bounded retries using `Retry-After` or `retry_after`; a final definite 4xx rejection restores the prior registry entry. A timeout, network failure, invalid write response or 5xx leaves the create pending for reconciliation and is never retried blindly. New posts carry their stable identity and revision in a style-5 Link Button URL; later REST reconciliation reads that URL from the bot-authored message. Legacy technical footer markers remain accepted.
- Missing registered messages and unregistered marker candidates require `--recover KEY`. Multiple matching messages and incomplete history scans are blocked.
- Before editing or pinning, a registered message must match its exact ID, allowlisted channel, bot author, non-webhook status and either the publication-specific legacy footer or its stable Link Button correlation. A registry mismatch is blocked; use explicit `--recover KEY` only after reviewing the unique matching candidate.
- `check` reports an empty registry as `UNPUBLISHED` with success, while invalid identity, missing messages, ownership mismatches, content differences and pin differences have distinct diagnostics. `plan` exits nonzero for any `BLOCKED` row. `verify` exits successfully only when all six publications are fully verified.
- A message configured with `pin: false` that is already pinned is reported as `BLOCKED`; the publisher never unpins automatically. Remove the pin manually, if appropriate, before verifying again.
- Only `apply` accepts `--confirm`, `--key` and `--recover`. Other commands reject options, and duplicate or incomplete options fail.
- An exclusive lock file prevents two publisher runs from writing concurrently. The registry is written through a synced temporary file and atomic rename.

Link Button correlation uses only public identity metadata, never a secret or authorization token. Discord's message resource includes `components` in message objects and its create/read endpoints return message objects; style-5 buttons require a URL and do not send an interaction to the application. The publisher and Worker verify the returned button URL immediately after a write and read it back through the REST API during recovery. These documented shapes support the design, but mocked REST fixtures do not prove Discord's live persistence behavior; a controlled-channel POST/GET/timeout-recovery round-trip remains required before enabling delivery. See the [Discord Message resource](https://docs.discord.com/developers/resources/message), [Button component reference](https://docs.discord.com/developers/components/reference#button), and [Create Thread in Forum or Media Channel](https://docs.discord.com/developers/resources/channel#start-thread-in-forum-or-media-channel). No Gateway or `MESSAGE_CONTENT` intent is used; Discord documents that content in messages sent by an app is an exception to Message Content restrictions. Event labels use Discord's native `-#` subtext syntax so the event stays secondary to the embed title.

Event Link Buttons use a compact, versioned `rk` query value to keep the original official GitHub URL intact while correlating entity, revision, source event and action. Earlier expanded query values remain readable during recovery. Discord limits button URLs to 512 characters; when the complete official URL plus compact correlation still exceeds that limit, the event is blocked with `link_too_long`. The implementation never truncates a release tag, official link or correlation identity. Institutional links keep their named `rk_publication` and `rk_revision` parameters; their revision covers both message content and embed, while historical embed-only revisions and registry hashes remain accepted.

## Requirements and configuration

- Node.js 22.18 or newer. Native `fetch`, Node's TypeScript type stripping and JSON import attributes are used; there are no additional packages.
- `DISCORD_BOT_TOKEN`: bot token, supplied only to the local process through the environment.
- `DISCORD_APPLICATION_ID`: the expected application/bot ID as a string. Obtain it from the Discord Developer Portal; do not guess it. The authenticated bot ID must match.
- Optional `RUSTKORE_DISCORD_REGISTRY`: local registry path. The default is `~/.rustkore/discord/publications.json` (under the current user's home directory on each OS). The file and lock are created with owner-only permissions. The registry contains no credentials.

### Wrangler source of truth

`wrangler.jsonc` is the source of truth for all non-secret Worker configuration. Keep the following six Discord delivery values versioned there: `DISCORD_APPLICATION_ID`, `DISCORD_TASKS_FORUM_CHANNEL_ID`, `DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID`, `DISCORD_ISSUES_FORUM_CHANNEL_ID`, `DISCORD_RELEASES_CHANNEL_ID` and `DISCORD_TASKS_TAG_IDS`. These are public Discord application, channel and forum-tag identifiers; they are not credentials. The current values match the configuration recorded on Worker version 44. `DISCORD_EVENT_DELIVERY_ENABLED` and `PRIVACY_TREATMENT_ENABLED` remain explicitly `false`.

Secrets (`DISCORD_BOT_TOKEN`, `DISCORD_OAUTH_CLIENT_SECRET`, `GITHUB_API_TOKEN` and `GITHUB_OAUTH_CLIENT_SECRET`) stay in Cloudflare's encrypted secret store and must never be added to `vars`, source, local committed files, command arguments or logs. Dashboard-only non-secret values are not an alternate source of truth: Wrangler deploys reconcile variables from this checked-in configuration. Do not use global `keep_vars` or temporary deployment overlays to preserve application configuration.

The branding deploys that briefly activated Worker versions 42 and 43 omitted these six dashboard-managed values. Version 42 was active from 2026-12-09 23:54:29 to 2026-12-10 00:05:28 UTC; version 43 was active from 00:06:00 to 00:07:02 UTC. The event-delivery flag remained `false`, so the scheduler did not send Discord events during either interval. Discord OAuth's separate client ID and callback were already in the tracked configuration. The admin outbox diagnostic would have reported the delivery destinations as unconfigured during those intervals; no historical request-level evidence is available to establish whether an administrator viewed that diagnostic. Health checks recorded for the deployment remained successful, and version 41 was restored between both attempts.

Do not put the token in command arguments, shell history, source files, logs or a committed `.dev.vars` file. The publisher never prints request headers or API response bodies.

## Task event delivery (M3.1 + M3.2)

The persistent task publisher reuses `discord_event_outbox` and `discord_entity_links`. `DISCORD_EVENT_DELIVERY_ENABLED` remains `false` in Wrangler and the Worker fails closed when it is absent. While disabled, task mutations do not enqueue new Discord work and the scheduled handler does not call Discord. This integration does not change the M1 institutional publisher or M2 OAuth identity linking.

## Public architectural decision delivery (M3.3)

Public architecture decisions use the same outbox, association table, leases, bounded batch scheduler, retry/reconciliation and checkpoints as tasks. Their logical destination is `discussions`, configured only by the explicit `DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID`; it must be a type-15 forum in the already authorized guild. There is no fallback to the task forum or another channel. No ID is committed here. Missing or invalid configuration leaves the queued event pending without an outbound request. Keep `DISCORD_EVENT_DELIVERY_ENABLED=false` and `PRIVACY_TREATMENT_ENABLED=false` unless separately authorized in a controlled environment.

`architecture_history` is the event source. Public creation or publication creates a topic; public edits and alternatives update silently; approval, rejection, replacement and model application update and notify. Private draft creation/editing creates no delivery row. Comments and private/admin history are excluded. The public summary reads only title, problem, classification, state and alternative summaries. Its single Link Button opens the permanent decision page and carries the reference kind, entity type, entity ID, revision, source-history ID and (for notifications) public operation. The visible footer is `RustKore · Architecture`; history snapshots are never copied. The worker rechecks current public visibility before every Discord API request, including retries and reconciliation. Legacy markers remain valid; uncertain creation is reconciled by the bot-authored starter's button URL before another create is allowed.

When enabled in a controlled environment, eligible activity and its outbox row are committed in the same D1 batch as the task transition. The logical destination is `tasks`, mapped at runtime only to `DISCORD_TASKS_FORUM_CHANNEL_ID`; no forum ID is checked in. The ID must identify a type-15 `GUILD_FORUM` in the existing authorized guild. Creation uses `POST /channels/{id}/threads` to create the topic and initial message together. New topics use the task title as their name; immediately before the POST, the exact attempted name is saved in `discord_event_outbox.attempted_topic_name` with the reconciliation intent. This allows recovery to match a topic created before its response was lost even if the title changes again before the retry. The name is cleared atomically when the topic link is committed. Their one style-5 Link Button opens the permanent task page and carries the reference kind, entity type, entity ID, aggregate revision, source-activity ID and (for notifications) event action. The visible footer is `RustKore · Development Tasks`; old `rk-task`, `rk-snapshot` and `rk-event` markers remain accepted during upgrade and reconciliation. The initial embed is a compact English summary built from public task serializer fields: title, a bounded description excerpt, module, priority, size, official state, public assignee when reserved and dependencies. The button supplies the task link, so it is not repeated in the description. Acceptance criteria, submission summaries, review comments, administrative reasons, activity history and private data are not copied. Mentions are disabled.

The queue covers task creation and edits, claims and releases, reservation expiration, submission, acceptance/rejection and integration. It excludes heartbeats, lease renewals, authentication and administrative-only events. Silent events update the topic name/summary; consecutive silent snapshots may be consolidated into the next eligible delivery, but notification events remain ordering barriers and are never discarded. Submission, review and integration append one topic-local notification, correlated by its Link Button URL. A notification is reconciled independently from the summary update. Repeated delivery does not create a second topic or notification. The task activity remains the event source; there is no second event history. The existing public task view has no visibility flag, so tasks exposed by the public task endpoints are eligible; the publisher rechecks that the task and source activity still exist before writing.

There is no historical backfill. If delivery was previously disabled, the first eligible event for an existing task may create its topic on demand only when it has no prior outbox delivery or stored topic association. A task with a previous delivery but no association is blocked for review; an uncertain topic creation must reconcile, and a stored association is never silently recreated if the forum topic disappears.

The five-minute Cron processes queue entries one at a time, up to 10 per invocation. Before each delivery it checks that the run still has room for a worst-case delivery: 12 Discord REST calls out of 48 (Workers Free allows 50 external subrequests), 30 D1 queries out of 50 (Workers Free allows 50 D1 queries, a batch counts as one, the run spends 2 before delivering, and the costliest path, a notification on an archived legacy topic, uses about 24 plus its failure write), and 10 seconds out of a 60-second wall budget. It stops early on an empty queue, a rate limit, or an outcome that points at a shared problem (Discord, storage, configuration or permissions); event-specific outcomes do not stop the run. A delivery has a 10-second wall budget, 45-second lease, at most 12 REST calls, at most 1.5 seconds per operation bounded by remaining time, and at most 12 attempts. On Workers Free the D1 budget is the binding limit: a typical first publication uses about 13 D1 queries, so a run delivers 2 events, a theoretical ceiling of about 24 events/hour in an uninterrupted healthy run. On Workers Paid (1,000 D1 queries, 10,000 subrequests) the 10-event cap applies, about 120 events/hour. These are queue-delay estimates, not measured production throughput; Discord rate limits, retries and blocked items can extend delivery time. D1 and total CPU were exercised only locally, not under live load.

The bot requires effective `VIEW_CHANNEL`, `SEND_MESSAGES`, `SEND_MESSAGES_IN_THREADS`, `EMBED_LINKS` and `READ_MESSAGE_HISTORY`; no Administrator or Manage Threads permission is requested. If state tags are desired, configure `DISCORD_TASKS_TAG_IDS` as a JSON map from public task states (`available`, `blocked`, `reserved`, `in_review`, `approved`, `integrated`) to existing forum tag snowflakes. Every configured ID is validated against the forum's `available_tags`. Unconfigured tags are preserved; the publisher changes only tags it manages. If Discord requires a tag, publication is blocked until the current task state has a configured tag. No tag IDs are present in this repository and no real forum settings were changed.

HTTP 429 responses persist `Retry-After`; the Worker does not sleep for rate limits. Topic creation with an uncertain result is reconciled against bounded active and archived forum topics and the authored starter marker. Summary edits are idempotent and can be repeated. Notification posts carry a stable event marker; after an uncertain result, the Worker searches up to 100 recent thread messages. A unique bot-authored match completes the event. No match does not prove the write failed because messages may have been removed or lie outside the bounded search, so no-match, ambiguous, multiple-match and incompatible-author results block the event for review; the Worker never blindly reposts an uncertain notification. Every new write checks the current lease immediately before sending. A forum topic archived automatically and not locked is reopened before update; a locked topic is treated as a moderation decision and blocked. Deleted topics, removed starter messages, permission changes and invalid associations are blocked for operator review; moderation is not bypassed and deleted topics are not recreated. Integrated task threads are not archived or locked automatically.

An authenticated administrator can inspect bounded queue metadata and a read-only dry-run at `GET /api/admin/discord/outbox`. The endpoint performs no Discord requests and does not mutate queue state. It omits content, bot tokens and response bodies. It is diagnostic only, not an activation workflow.

Before any future activation, verify the authorized forum ID and effective permissions in the target environment, set `DISCORD_APPLICATION_ID` to the existing bot ID, set `DISCORD_TASKS_FORUM_CHANNEL_ID` to the verified forum snowflake, store `DISCORD_BOT_TOKEN` as a Worker secret, and explicitly enable `DISCORD_EVENT_DELIVERY_ENABLED=true`. No channel IDs, scopes, OAuth settings or Discord permissions are changed here. To deactivate, set the flag to `false`; an already running operation can finish. No historical task-created activity is backfilled. When enabled, the bounded Cron may record and enqueue a newly observed expired reservation so that the public topic follows the current task state. Inspect pending, uncertain and blocked rows before relying on delivery; do not manually reset an inconclusive item to pending.

Task event metadata, associations and Discord snowflakes remain in the restricted subject inventory and are subject to the existing manual privacy review. D1 does not copy Discord message bodies; Discord controls its own message retention. Automated deletion remains disabled.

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

`community_roles` is the only publication whose destination is being moved. Its destination is configured through `DISCORD_ROLES_CHANNEL_ID`, which must be set to the ID returned by Discord after the reviewed `#roles` channel is created. The publisher refuses to invent a channel ID or fall back to another channel.

## Community roles channel and message transfer

Create `#roles` immediately after `#rules` in the existing `INFORMATION` category. The channel should be readable by `@everyone`, while posting is restricted; configure only this channel. Grant the RustKore bot the channel-local permissions it needs to view history, send embeds and pin the institutional message. Do not change role permissions or global bot permissions. Set the resulting channel ID as `DISCORD_ROLES_CHANNEL_ID` in the local publisher environment.

The publisher's explicit transfer command is separate from `apply --recover`:

1. Review `community_roles` in the local registry and confirm it points to the known pinned bot-authored message in `#rules`.
2. Run `npm run discord -- transfer --confirm`. The command verifies the registered old channel, message ID, bot author, stable marker and pin; checks the new `#roles` destination and permissions; scans the destination for duplicate markers; posts and verifies the new message; and updates the registry only after verification.
3. If the create result is uncertain, run the same transfer command again. It adopts only one matching, verified `#roles` message. An incomplete scan, duplicate marker, changed original, or mismatched content blocks the transfer. The generic recovery command is never used for this channel move.
4. Run `npm run discord -- verify` and confirm `community_roles` resolves to `#roles`. The old pinned message remains in `#rules`. Only after the new message and registry association have been verified may an authorized human remove the old message by its recorded ID. The publisher never deletes it.

The other five stable publication keys retain their registered IDs and are edited in place. New institutional posts use friendly footers (`RustKore · Community Rules`, `RustKore · Community Roles`, `RustKore · Welcome`, `RustKore · Introductions`, `RustKore · About RustKore`, `RustKore · Community Updates`). A single style-5 button opens the configured channel and carries `rk_ref=official`, the stable publication key and a content revision. The existing `rk:official:<key>` footer remains recognized for older messages. No marker is placed in an embed URL or duplicated in the body.

To provide the token without placing its value in the command line, export it in the local shell first, then run the commands above. For a one-shot local session, read it from a protected prompt or your local secret manager into the environment; never paste it into chat.

## First publication procedure

1. Set `DISCORD_APPLICATION_ID` and `DISCORD_BOT_TOKEN` in the local process environment.
2. Run `npm run discord -- validate` and inspect `npm run discord -- preview`.
3. Run `npm run discord -- check`. This confirms the live identity and server configuration; with an empty registry it will report that no publications are registered.
4. Run `npm run discord -- plan`. Confirm that each intended key shows `CREATE`, and that there are no `BLOCKED` rows.
5. Only after the owner has reviewed that output, run `npm run discord -- apply --confirm`.
6. Run `npm run discord -- verify`. Treat the work as published only when this verifies all six messages and their configured pins.

If the history scan reaches 5,000 messages, the publisher blocks creation rather than assuming that no older copy exists. Investigate the channel and recover/adopt the unique marked message explicitly before continuing.

## Updates and recovery

Edit the JSON for the stable key, then run `validate`, `preview`, `check` and `plan`. An existing message is edited in place; its Message ID is preserved. A registered message that has disappeared or whose ID/marker association differs is blocked until an operator explicitly uses `apply --confirm --recover KEY`. The recovery scan must find exactly one bot-authored, non-webhook message with the matching publication marker; otherwise the publisher stops for manual resolution. `community_roles` is excluded from generic recovery and must use the explicit channel transfer above. `check` and `verify` separately report a missing message, a wrong author/webhook, content mismatch, marker mismatch and pin mismatch.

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
| 2 | `community_roles` | `roles` | How roles work here | Yes |
| 3 | `welcome` | `general` | Welcome to RustKore | Yes |
| 4 | `introductions` | `introductions` | Say hello (if you like) | Yes |
| 5 | `project_status` | `project-status` | About RustKore | Yes |
| 6 | `announcements` | `announcements` | Build RustKore in the open | No |

Institutional embeds use copper `#C67446`, matching the RustKore-DEV accent already used in `public/styles.css`. Community-role references use Discord role IDs and the current role names/colors from the guild; the message publisher does not duplicate role colors. `allowed_mentions.parse` stays empty so those references do not notify members. Welcome channel links use configured Discord channel IDs; the new roles link is resolved from `DISCORD_ROLES_CHANNEL_ID` at publish time. Automatic M3 embeds use event-semantic colors and a compact title, summary, metadata and state layout with one primary entity-navigation button and no repeated body permalink.

## Validation and acceptance record

### PR #62 message-design update

- Local validation on the PR worktree: `npm test` passed (391 Vitest tests and 20 Node tests), `npm run lint`, `npx tsc --noEmit`, `npm run format:check`, `git diff --check`, and local D1 migration inspection passed (no migrations pending).
- The preview page renders 15 representative M3 snapshots and notifications at 375, 768, 1280 and 1920 pixels in light and dark themes. Browser inspection found no horizontal overflow; each sample contains one primary Link Button. This is a layout preview, not a Discord client screenshot.
- Unit fixtures verify button URL payloads, identity/revision/source/action checks, legacy marker compatibility, and no duplicate topic after an uncertain create. The real Discord REST POST/GET and lost-response recovery round-trip remains NOT TESTED until the separately authorized M3-ACCEPTANCE run.
- No Discord messages or channels were changed. `DISCORD_EVENT_DELIVERY_ENABLED=false` and `PRIVACY_TREATMENT_ENABLED=false` remain in Wrangler configuration.

### Automated validation

- At M1 head `ae1a94ace64e50664885253dd4c965ccf7bb5934`, `npx tsc --noEmit` passed.
- `npm test` passed: 18 Vitest files / 228 tests, plus 6 Node tests. These tests use mocked Discord API responses; they do not contact the official server.
- Discord Message and Component API references checked 2026-12-09: [Message Resource](https://docs.discord.com/developers/resources/message), [Button component reference](https://docs.discord.com/developers/components/reference#button), [Channel Resource](https://docs.discord.com/developers/resources/channel), [Message Content Intent](https://docs.discord.com/developers/events/gateway#message-content-intent), and [native Markdown subtext](https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline). Link Buttons store their destination in `url`, exclude `custom_id` and do not generate interactions; message objects expose `components`, including for app-authored messages. These docs support URL-based recovery, but real REST persistence and recovery are NOT TESTED pending separate authorization to publish to the temporary acceptance channels.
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
