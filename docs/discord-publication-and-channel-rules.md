# Discord publication and channel rules

## Canonical copy and language

- Keep institutional message copy in `integrations/discord/content/`.
- Keep architecture decision copy with its authoritative RustKore-DEV record and publish updates through the existing outbox/editorial workflow.
- Write all official copy in English, including automated post previews and state summaries. Do not mix Portuguese and English in one post. Add translations only through an explicit localization design.
- Edit a published message through its canonical source and publisher; do not make a Discord-only copy that can drift from the repository.

## Channel responsibilities

- `#project-status` is the single canonical explanation of what RustKore is, its milestones, and official project links.
- `#general` is a short orientation with links to `#rules`, `#project-status`, and `#announcements`. Do not repeat the complete channel list or task-system explanation there.
- `#roles` has one embed with a concise introduction and one section each for Core Team, Maintainer, and Contributor. Use each role's actual Discord mention inside the embed, with no repeated role-name heading; disable mention notifications with `allowed_mentions: { parse: [] }`.
- `#introductions` invites each person to post one brief introduction. Further conversation is optional.
- `#announcements` carries institutional announcements and official releases.
- `#discussions` is for open technical conversation. `#decisions` is for official architecture records and their individual discussions.
- `#tasks`, `#issues`, and `#pull-requests` mirror their authoritative RustKore-DEV or GitHub records; do not create a parallel task or issue system in Discord.

## Architecture decision posts

- Give each independent decision its own forum post and discussion thread. Never combine separate decisions in one post.
- Link each post to its authoritative record. State only context, alternatives, rationale, and outcomes present in that record; do not invent missing analysis.
- Keep domain tags separate from the shared state tags: `Pending`, `Investigating`, `Blocking`, `Resolved`, and `Cancelled`. Do not introduce duplicate state labels such as `Open` or `Decided`.
- An open discussion is not an approved decision. Mark a decision resolved only when its authoritative record says so.
