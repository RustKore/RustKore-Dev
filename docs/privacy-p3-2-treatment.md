# P3.2 — Local personal-data treatment foundation

This document records the local, diagnostic treatment contract implemented in `src/privacy-treatment.ts`. It builds on the P1 coverage contract and the P3.1 operational-closure marker. It is not a public request workflow, a production operator tool, a retention schedule, or a legal-compliance determination.

## Treatment map

Treatment runs only after operational closure, when no active credential, reservation, or Discord linking flow remains. Each run requires explicit approval of the current plan fingerprint. The plan is rechecked at the write boundary, and the changes run in one D1 batch. Protected categories remain visible in the plan and are not modified by this operation.

| P1 category | P3.2 treatment | Status / boundary |
|---|---|---|
| `profile` | Clear GitHub ID, login, avatar and display name; turn off reviewer capability | Automated pseudonymization; preserve internal ID and closure marker for foreign keys. Human retention decision remains. |
| `external-identities` | Delete local Discord identity row | Automated after closure; does not delete Discord-side data, backups or provider logs. |
| `external-identity-audit` | Preserve | Retention purpose and period need human decision. |
| `external-oauth-flows` | Delete canceled/transient local flow rows | Automated after closure; active flows block treatment. |
| `sessions` | Delete web-session rows | Automated; P3.1 already invalidates them. |
| `agents` | Replace names with `former-agent:<internal ID>` | Automated pseudonymization; preserve IDs and ownership relations. |
| `credential-metadata` | Delete token rows, including revoked metadata | Automated after the plan verifies there are no active credentials. No secret or hash is exported. |
| `tasks` | Preserve | Titles, descriptions and criteria may contain subject or third-party data; item-level review required. |
| `task-dependencies` | Preserve | Keep project structure and foreign-key integrity; linked content remains subject to review. |
| `reservations` | Require no active reservation | P3.1 must release leases. Historical task records remain. |
| `submissions` | Clear submitted GitHub ID/login snapshots | Automated narrow-field removal; preserve contribution, PR URL, SHA and summary for review. |
| `reviews-authored` | Preserve | Review content and technical provenance need item-level review. |
| `reviews-on-submissions` | Preserve | Do not alter another reviewer’s contribution; review relationship and visibility manually. |
| `integrations` | Preserve | Direct integrator attribution is retained pending purpose and retention decision. |
| `activity-authored` | Preserve | JSON and free text may contain incidental personal or third-party information. |
| `recognition-received` | Preserve | Retention and aggregate-metric implications need decision. |
| `recognition-authored` | Preserve | Preserve administrative provenance pending review. |
| `roadmap-authorship` | Preserve | Reasons, snapshots and evidence URLs require item-level review. |
| `release-authorship` | Preserve | Preserve release history; review linked evidence and attribution. |
| `architecture-decisions` | Preserve | Preserve decision history; text and visibility require review. |
| `architecture-comments-authored` | Preserve | Review shared context, third-party impact and snapshots before any later redaction. |
| `architecture-elements-and-links` | Preserve | Keep structural relationships; descriptions and evidence need review. |
| `architecture-supporting-records` | Preserve | Preserve support records; inspect snapshots and inherited visibility manually. |
| `architecture-history` | Preserve | Preserve revisions and actor references pending a justified policy. |
| `project-context` | Preserve | Shared text may contain incidental personal data; no automatic rewrite. |
| `roadmap-linked-records` | Preserve | Keep shared task/feature links; descriptions and imported references need review. |

The category policy is exhaustive against `PRIVACY_REQUIRED_CATEGORIES`; it does not imply exhaustive discovery of personal data. Provider data, logs, backups, exports, URLs, Git history, and incidental text are outside automated detection.

## Operation and guarantees

The plan exposes counts, actions, blocked reason codes, limitations, and a fingerprint. It does not disclose the subject’s identity values or record content. The treatment function requires `approved: true` plus the fingerprint of the current plan. The same lifecycle predicates are checked in every D1 write statement, including the final profile update. D1 batches execute statements in order within a transaction; a statement or commit failure rolls back the batch. A retry after a committed treatment is a verified no-op.

The operation preserves collaborator and agent IDs so historical foreign keys remain valid. Clearing the GitHub ID means later OAuth authentication can create a new collaborator row; it will not reconnect the new account to the treated row’s agents or history. A treated row cannot be operationally reopened because it has no GitHub identity. These measures prevent automatic reassociation; they do not guarantee anonymity. GitHub URLs, commit hashes, public contribution records, and remaining internal references can still identify a person.

Personal data embedded in free text, JSON, URLs, snapshots, or external services is not scanned or removed. Such content requires item-level review; automated redaction cannot reliably distinguish the subject from third parties or preserve technical meaning.

## Human decisions still required

1. Approve the purpose and retention period, if any, for identity-link audit records, contribution and review attribution, activity, recognition, and privacy-treatment evidence.
2. Decide which specific historical content may be redacted after evaluating technical provenance, third-party information, public GitHub references, and visibility.
3. Determine how backups, Cloudflare logs, exported copies, and provider-held Discord/GitHub data should be handled and communicated; this code cannot reconcile or erase them.
4. Confirm the legal controller, applicable legal bases and exceptions, and final legal wording through the project’s human review process.

No decision above is made by this implementation. There is no persisted treatment audit record because its retention and access rules have not been approved. Execution is limited to synthetic local D1 tests in this stage; no production operator entry point is exposed.
