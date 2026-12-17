# Platform community and architecture operating model

## Current operation

RustKore-DEV is the operational source of truth for tasks and dependencies. GitHub remains authoritative for Issues, pull requests and releases. Discord is the community discussion space. The Architecture page keeps C4 C1/C2/C3 as its main view and shows a small public index of architectural questions; discussion and conclusions happen in the linked Discord topic. Maintainers update the question index and architecture model manually.

Community participation does not require a RustKore-DEV account, development experience, or an AI worker. The page links discussion and suggestions to the verified Discord forum channel, reports to the separate RustKore software and RustKore-DEV platform issue trackers, and development tasks/worker setup to existing platform guidance. A public Discord invite has not been verified or authorized; no invite URL is published. The current direct links point to the verified server and forum channel IDs configured for the project.

## Preserved but inactive architecture workflows

Proposal, alternative, comment, review, approval, change-set, history, and Discord synchronization code, migrations, and stored records are retained. The existing tables remain the archival source; the simplified question index reuses `architecture_decisions`, `architecture_decision_elements`, `architecture_work_links`, and `architecture_history`. Migration `0040_architecture_question_index.sql` adds nullable `question_state` and `discord_topic_url`; it backfills only public non-draft records that already have a valid persisted discussion-topic link. Private drafts and unlinked historical decisions stay out of the public index.

Formal proposal/comment API writes return `410` while `ARCHITECTURE_DELIBERATION_ENABLED` is not exactly `true`. M4 inbound/outbound comment handling also requires `M4_COMMENT_SYNC_ENABLED=true`; both values default to false, and production `wrangler.jsonc` sets them false. The Discord event outbox continues to handle operational task, Issue and release events. Decision events are neither generated nor claimed while the architecture flag is off; legacy rows remain untouched and are not delivered.

### Public open decisions awaiting community topics

A read-only query of the production D1 database on 2026-12-11 found the following public decisions in `discussion` state without an existing linked Discord topic. They remain in the legacy decision records and are not automatically copied, closed, or published elsewhere. A maintainer should create/link an appropriate community topic and then record each in the question index manually.

| ID | Title | Related components | Current state |
| --- | --- | --- | --- |
| D04 | When should the AI be evaluated? | Policies & Objectives; Scheduler | discussion (open) |
| D06 | How should local and future global navigation be structured? | Navigation | discussion (open) |
| D07 | Which navigation data, cost, and algorithms are needed? | Navigation | discussion (open) |
| D14 | Which text format fits modular configuration? | Configuration | discussion (open) |
| D49 | What canonical files and responsibilities should users see? | Configuration | discussion (open) |
| D50 | What defaults and templates should be delivered? | Configuration | discussion (open) |
| D51 | How should conditions, targets, units, and language be expressed? | Configuration | discussion (open) |
| D52 | How should priorities and overlapping rules be resolved? | Configuration | discussion (open) |
| D53 | How should profiles, absence, disablement, lists, and overrides work? | Configuration | discussion (open) |
| D54 | How should config evolve without losing preferences? | Configuration | discussion (open) |
| D55 | Optional visual configuration | RustKore Headless Application; Configuration | discussion (open) |
| D56 | How will configuration usability be demonstrated? | Configuration | discussion (open) |

### Deliberate reactivation conditions

There is no site control for reactivation. A future change requires an explicit maintainer decision, code review and deployment change that:

1. Reviews the legacy private/public proposal, comment, snapshot, history, outbox and Discord-link records and confirms visibility boundaries and retention treatment.
2. Audits the authorization checks and current GitHub organization/team capability mapping for every API mutation.
3. Reviews legacy pending/uncertain Discord decision events and old comment events before enabling delivery, including destinations, bot permissions and idempotency/reconciliation state.
4. Enables `ARCHITECTURE_DELIBERATION_ENABLED` deliberately. Comment synchronization additionally requires the signed gateway configuration and explicit `M4_COMMENT_SYNC_ENABLED=true`.
5. Restores a reviewed interface/help entry point and runs the proposal/comment/sync security, privacy, migration and integration suites.

Do not enable only a UI control; backend and event delivery remain independently gated. Do not replay legacy rows until their remote side effects are reconciled. PR #71 (M4.3) remains Draft and is not accepted, merged, deployed or used to activate any feature.

## Preserved operational integrations

The architecture flag does not gate GitHub OAuth, Discord/GitHub identity linking, task reservations/submissions/reviews/integrations, task dependency release, GitHub Issues on either repository, GitHub release discovery, operational Discord notifications, functional roadmap, or MCP task distribution. The Gateway implementation remains preserved as an isolated experiment and is disabled; the operational forum publisher uses the existing Worker Cron. GitHub write access is not expanded by this change.

## Future priorities (documented, not implemented)

Prioritize simple reuse of current mechanisms for: useful operational Discord bot commands; task/dependency/progress/Issue lookup; Issue-to-task association; simplified question recording; progressive planning of development stages; and architectural context supplied to workers through MCP. These are planning topics, not autonomous decision or architecture-update behavior.
