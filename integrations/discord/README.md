# RustKore Discord Institutional Publisher

This local command publishes the six versioned institutional messages in `content/` through the official Discord REST API v10. It uses the bot identity already installed in the RustKore server. It has no Gateway connection, user OAuth, webhooks, hosting dependency or automatic startup behavior.

## Safety defaults

- `preview`, `validate`, `check`, `plan` and `verify` do not write to Discord. `preview` and `validate` do not read credentials or call Discord.
- `apply` refuses to run without the explicit `--confirm` argument. Review `plan` output immediately before using it.
- The publisher accepts only channel IDs from `channels.json`; the channel names in content are labels, not routing inputs.
- Every write preflights the authenticated bot, configured application ID, guild, all configured channel IDs and types, and effective per-channel permissions through Discord's current member-permissions endpoint.
- Effective permissions are read from `GET /channels/{channel.id}/permissions/member/{user.id}`. Pinning uses the current `PUT /channels/{channel.id}/messages/pins/{message.id}` endpoint.
- Message mentions are disabled with `allowed_mentions: { parse: [] }`.
- Creates use Discord's `nonce` and `enforce_nonce`. Explicit HTTP 429 responses receive bounded retries using `Retry-After` or `retry_after`; a final definite 4xx rejection restores the prior registry entry. A timeout, network failure, invalid write response or 5xx leaves the create pending for reconciliation and is never retried blindly. A later `plan` reconciles a unique message carrying the stable footer marker.
- Missing registered messages and unregistered marker candidates require `--recover KEY`. Multiple matching messages and incomplete history scans are blocked.
- Before editing or pinning, a registered message must match its exact ID, allowlisted channel, bot author, non-webhook status and publication-specific footer marker. A registry marker mismatch is blocked; use explicit `--recover KEY` only after reviewing the unique matching candidate.
- `check` reports an empty registry as `UNPUBLISHED` with success, while invalid identity, missing messages, ownership mismatches, content differences and pin differences have distinct diagnostics. `plan` exits nonzero for any `BLOCKED` row. `verify` exits successfully only when all six publications are fully verified.
- A message configured with `pin: false` that is already pinned is reported as `BLOCKED`; the publisher never unpins automatically. Remove the pin manually, if appropriate, before verifying again.
- Only `apply` accepts `--key` and `--recover`; `apply` and `relocate-roles` require explicit `--confirm`. Other commands reject options, and duplicate or incomplete options fail.
- An exclusive lock file prevents two publisher runs from writing concurrently. The registry is written through a synced temporary file and atomic rename.

## Requirements and configuration

- Node.js 22.18 or newer. Native `fetch`, Node's TypeScript type stripping and JSON import attributes are used; there are no additional packages.
- `DISCORD_BOT_TOKEN`: bot token, supplied only to the local process through the environment.
- `DISCORD_APPLICATION_ID`: the expected application/bot ID as a string. Obtain it from the Discord Developer Portal; do not guess it. The authenticated bot ID must match.
- Optional `RUSTKORE_DISCORD_REGISTRY`: local registry path. The default is `~/.rustkore/discord/publications.json` (under the current user's home directory on each OS). The file and lock are created with owner-only permissions. The registry contains no credentials.

Do not put the token in command arguments, shell history, source files, logs or a committed `.dev.vars` file. The publisher never prints request headers or API response bodies.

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

To provide the token without placing its value in the command line, export it in the local shell first, then run the commands above. For a one-shot local session, read it from a protected prompt or your local secret manager into the environment; never paste it into chat.

## First publication procedure

1. Set `DISCORD_APPLICATION_ID` and `DISCORD_BOT_TOKEN` in the local process environment.
2. Run `npm run discord -- validate` and inspect `npm run discord -- preview`.
3. Run `npm run discord -- check`. This confirms the live identity and server configuration; with an empty registry it will report that no publications are registered.
4. Run `npm run discord -- plan`. Confirm that each intended key shows `CREATE`, and that there are no `BLOCKED` rows.
5. Only after the owner has reviewed that output, run `npm run discord -- apply --confirm`.
6. Run `npm run discord -- verify`. Treat the work as published only when this verifies all six messages and their configured pins.

If the history scan reaches 5,000 messages, the publisher blocks creation rather than assuming that no older copy exists. Investigate the channel and recover/adopt the unique marked message explicitly before continuing.

## Migration from the original publications

The registry keys and internal markers remain stable. New embeds use distinct human-readable RustKore footers. Both old and new footers are recognized for ownership and recovery, but only the new footer verifies as current content.

Community Roles now belongs in project-status. Discord cannot move a message between channels; only this publication receives a new Message ID. Use the original registry and existing bot credentials. Do not delete the registry or source manually.

1. Run validate, preview and plan. The legacy roles destination is intentionally BLOCKED.
2. Review the original roles message and destination, then run `npm run discord -- relocate-roles --confirm`. This checks both channel histories and the original registered identity, creates and pins the replacement, reads it back, and only then deletes the original bot-authored message. The original registry is retained until the old message is confirmed absent.
3. Run plan and then `npm run discord -- apply --confirm` to update the five other footers in place.
4. Run verify and plan; expect six UNCHANGED and one roles publication in project-status.

If interrupted, rerun the explicit relocation command to reconcile a unique destination candidate. A pending create with no matching destination is blocked for manual investigation; do not blindly retry or clear the pending flag. A missing original registry or ambiguous candidate also blocks the operation. No channel creation, permission changes, OAuth changes or arbitrary message deletion is involved.

## Updates and recovery

Edit the JSON for the stable key, then run `validate`, `preview`, `check` and `plan`. An existing message is edited in place; its Message ID is preserved. A registered message that has disappeared or whose ID/marker association differs is blocked until an operator explicitly uses `apply --confirm --recover KEY`. The recovery scan must find exactly one bot-authored, non-webhook message with the matching publication marker; otherwise the publisher stops for manual resolution. `check` and `verify` separately report a missing message, a wrong author/webhook, content mismatch, marker mismatch and pin mismatch.

When a create request times out after Discord may have accepted it, the local registry retains a `pending` entry. Run `check` and `plan` to reconcile by marker before trying again. If the message is found, its ID is recorded on the next explicitly authorized `apply`; if it cannot be found, use `--recover KEY` only after inspecting the channel.

## Permissions

Grant only the capabilities required in the relevant allowlisted text channels:

- Read-only `check`/`verify`: `VIEW_CHANNEL`, `READ_MESSAGE_HISTORY`.
- `plan`/`apply`: the read-only permissions above plus `SEND_MESSAGES` and `EMBED_LINKS`.
- `PIN_MESSAGES` in `rules`, `general`, `introductions` and `project-status`, because their publications are configured to pin. The `announcements` publication is not pinned.

No Administrator, Manage Roles, Manage Channels, Manage Messages, Manage Webhooks, or gateway intents are used. The publisher reports the channel and missing capability when effective permissions do not satisfy the preflight.

## Versioned publications and channels

The content and execution order are:

| Order | Key | Destination | Title | Pin |
|---:|---|---|---|---|
| 1 | `rules` | `rules` | Community Rules | Yes |
| 2 | `community_roles` | `project-status` | Community Roles | Yes |
| 3 | `welcome` | `general` | Welcome to RustKore! | Yes |
| 4 | `introductions` | `introductions` | Introduce yourself! | Yes |
| 5 | `project_status` | `project-status` | About RustKore | Yes |
| 6 | `announcements` | `announcements` | A new approach to open-source development | No |

The embed color `#C67446` matches the RustKore-DEV accent already used in `public/styles.css`. Welcome channel references are Discord channel mentions using their configured IDs; mention notifications remain disabled.

## Validation and acceptance record

### Automated validation

- At M1 head `ae1a94ace64e50664885253dd4c965ccf7bb5934`, `npx tsc --noEmit` passed.
- `npm test` passed: 18 Vitest files / 228 tests, plus 6 Node tests. These tests use mocked Discord API responses; they do not contact the official server.
- Discord API references checked 2026-12-05: [Message Resource](https://docs.discord.com/developers/resources/message), [Channel Resource](https://docs.discord.com/developers/resources/channel), [Guild Resource](https://docs.discord.com/developers/resources/guild), [Permissions](https://docs.discord.com/developers/topics/permissions), [Rate Limits](https://docs.discord.com/developers/topics/rate-limits).
- RustKore-DEV `main` at `e463dd748a3a686f79e237063ce9b6220d1ab6eb` was inspected before implementation. The official OpenKore research reference was `master` at `a7cfa512f7cda4d71f404ded71c9e1ccf2978a2d` on 2026-12-05; no OpenKore source was imported or changed.

### Historical operational acceptance reported by the project owner (before the footer/channel migration)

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
