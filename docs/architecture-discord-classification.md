# Architecture question classification and Discord synchronization

The RustKore-DEV record remains authoritative. The Discord forum is a presentation of the record and its independently moderated discussion.

## Stored thematic classification

Migration `0063_architecture_discord_classification.sql` stores one primary and an optional complementary theme for each currently public question. Maintainers can edit them in the existing question editor. The publisher reads this persisted value; it does not classify from words in a title or description.

| D-ID | Primary | Complementary |
| --- | --- | --- |
| D01 | Product & UX | — |
| D02 | AI & Runtime | — |
| D03 | AI & Runtime | Security & Safety |
| D04 | AI & Runtime | Quality & Testing |
| D05 | AI & Runtime | Security & Safety |
| D06 | Navigation | — |
| D07 | Navigation | Quality & Testing |
| D08 | Network & Protocol | — |
| D09 | AI & Runtime | Platform & Distribution |
| D10 | AI & Runtime | Quality & Testing |
| D11 | Platform & Distribution | Network & Protocol |
| D12 | Network & Protocol | Security & Safety |
| D13 | AI & Runtime | Quality & Testing |
| D14 | Configuration | — |
| D15 | Product & UX | AI & Runtime |
| D16 | AI & Runtime | Platform & Distribution |
| D17 | Product & UX | AI & Runtime |
| D18 | Product & UX | — |
| D19 | Configuration | Platform & Distribution |
| D20 | Configuration | Platform & Distribution |
| D21 | Platform & Distribution | — |
| D22 | Platform & Distribution | Quality & Testing |
| D23 | Quality & Testing | — |
| D26 | Quality & Testing | AI & Runtime |
| D27 | Data & Resources | Navigation |
| D28 | Platform & Distribution | — |
| D29 | Quality & Testing | AI & Runtime |
| D30 | Network & Protocol | Quality & Testing |
| D31 | Product & UX | — |
| D32 | Product & UX | Quality & Testing |
| D34 | Platform & Distribution | Security & Safety |
| D37 | Data & Resources | Security & Safety |
| D38 | Network & Protocol | Gameplay |
| D41 | Gameplay | AI & Runtime |
| D42 | Gameplay | Data & Resources |
| D43 | Security & Safety | Gameplay |
| D44 | Gameplay | — |
| D45 | Gameplay | Network & Protocol |
| D46 | Network & Protocol | Data & Resources |
| D47 | Security & Safety | AI & Runtime |
| D48 | Quality & Testing | Platform & Distribution |
| D49 | Configuration | — |
| D50 | Configuration | Product & UX |
| D51 | Configuration | — |
| D52 | Configuration | AI & Runtime |
| D53 | Configuration | Product & UX |
| D54 | Configuration | Platform & Distribution |
| D55 | Product & UX | Configuration |
| D56 | Quality & Testing | Product & UX |
| D58 | Security & Safety | AI & Runtime |
| D60 | AI & Runtime | Quality & Testing |
| D61 | Quality & Testing | Product & UX |
| D62 | Quality & Testing | Platform & Distribution |

The inventory intentionally excludes the four private drafts. Primary and complementary values are stored against the internal decision ID and resolved to the existing `Dxx` identity association for display and editorial review.

## State tags and lifecycle

| Canonical question state | Managed Discord tag | Topic lifecycle |
| --- | --- | --- |
| `open` | `Pending` | Remains available; no forced archive |
| `closed` | `Resolved` | Remains available; no forced archive |
| Explicit `investigating`, `blocking`, or `cancelled` state | None currently defined in the RustKore-DEV question-state model | No tag is inferred |

Each delivery removes incompatible tags from the integration-managed theme and state sets, then adds the primary theme, optional complementary theme, and mapped state. Tags outside those managed sets are retained. Discord permits at most five tags on a forum post; if preserving manual tags plus the managed set would exceed that limit, delivery is blocked with `discord_tag_limit_exceeded` instead of silently removing a moderator tag. Reopening updates the same associated topic. An archive or lock established by a moderator is not cleared by the tag update. Pending contract units do not change the canonical question state.

## Bilingual editorial updates

The existing publication-copy editor accepts English and PT-BR together. Saving records the bilingual draft as requiring review; approval stores both copies, their source revision and hashes, the authenticated reviewer and authorization reference, then queues the normal outbox event in the same D1 batch. A translation whose reviewed source-copy hash does not match the approved English copy is not returned as current. Content edits do not require a migration.

The Discord publisher continues to use the existing English approved copy for the public starter message. The existing Portuguese button reads only a current, reviewed PT-BR translation. Missing or stale PT-BR content blocks that version from being presented; it does not fall back to an older translation.

## Read-only reconciliation

`npm run discord:architecture-tags` is a read-only REST dry-run. It reads the public question inventory and the configured forum, topic, and starter messages. It never sends a Discord write request. It checks 53 unique `Dxx` records and topic URLs, guild/forum/type, bot authorship, starter correlation, available tag labels and the computed tag set. Results are `planned`, `already_current`, or `conflict`; manual tags and archive state are reported and preserved by the subsequent outbox update.

Required environment variables are `DISCORD_BOT_TOKEN` and `DISCORD_DECISIONS_FORUM_CHANNEL_ID`. The command does not print the token. To target a staging RustKore-DEV API, set `RUSTKORE_API_BASE`.

The current `#decisions` forum configuration known to the project includes the `AI & Runtime`, `Navigation`, and `Configuration` theme tags and the state tags. Before enabling full delivery for the new classifications, the remaining theme tags (`Network & Protocol`, `Gameplay`, `Data & Resources`, `Security & Safety`, `Quality & Testing`, `Platform & Distribution`, and `Product & UX`) must exist in the forum. This change does not create or modify Discord tags or permissions. Until configured, the publisher blocks only records that require a missing tag and records the specific block reason. The read-only dry-run identifies these cases before any rollout.
