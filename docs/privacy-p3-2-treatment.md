# P3.2 — Local personal-data treatment foundation

This document records the P3.2 treatment contract and P4 restricted operator workflow implemented in `src/privacy-treatment.ts`, `src/index.ts`, and the Administration interface. It builds on the P1 coverage contract and P3.1 operational-closure marker. It is not a self-service portal, automated deletion schedule, retention schedule, legal-compliance determination, or authorization to process real accounts before operational/legal approval.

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

The plan exposes counts, actions, blocked reason codes, limitations, and a fingerprint. It does not disclose the subject’s identity values or snapshot contents. The restricted operator route requires admin capability, a CSRF-protected request, an explicit approval field, a valid non-identifying case reference, and the current plan fingerprint. The admin web session is checked again by an assertion in the same D1 batch as the treatment. The lifecycle snapshots and predicates are also checked in that batch. D1 batches execute statements in order within a transaction; a statement or commit failure rolls back the batch. A retry after a committed treatment is a verified no-op.

The operation preserves collaborator and agent IDs so historical foreign keys remain valid. Clearing the GitHub ID means later OAuth authentication can create a new collaborator row; it will not reconnect the new account to the treated row’s agents or history. A treated row cannot be operationally reopened because it has no GitHub identity. These measures prevent automatic reassociation; they do not guarantee anonymity. GitHub URLs, commit hashes, public contribution records, and remaining internal references can still identify a person.

Treatment is blocked while `suspended_at` is set. This matters because clearing the GitHub ID on a suspended row would otherwise allow the same provider identity to register a fresh, unsuspended collaborator. There is no permanent identifier tombstone. A request involving a suspended account therefore requires an explicit administrative decision before any treatment can proceed; do not clear suspension merely to make the treatment button available.

Personal data embedded in free text, JSON, URLs, snapshots, or external services is not scanned or removed. Such content requires item-level review; automated redaction cannot reliably distinguish the subject from third parties or preserve technical meaning.

## P4 restricted operating procedure

The initial operator is the single Core Team member. Requests use `contact@rustkore.dev`; the operator confirmed that this address receives messages and routes them to the responsible operator. Do not disclose or record a personal forwarding address. This confirms operational intake, not mailbox retention, access controls, or the legal controller. Do not place identity documents, credentials, exports, or unnecessary request details in the workflow. Use an opaque case reference matching the interface's format. If the requester cannot access GitHub, identity verification remains manual through the institutional email channel and must be recorded only to the degree needed to justify the decision.

1. Receive the request at `contact@rustkore.dev`; assign a non-identifying case reference.
2. Verify the requester proportionally against GitHub identity and the requested authority. If GitHub access is unavailable, do not rely on the checkbox alone; document the manual verification basis in the restricted case thread.
3. In Administration → Collaborators → Privacy workflow, mark identity verified and inspect the bounded inventory. Its envelope distinguishes page, category, inventory and content completeness. For an incomplete category, select that category and continue at `nextOffset`. Never treat a first page as a complete inventory.
4. Generate an export candidate only when requested. It always has `readyForDelivery: false`; inspect withheld, pending-review, third-party, private, truncated and omitted content. Only deliver after human review, using a separately approved secure channel. The server does not store or send the file; the browser downloads it to the operator's device, so use a restricted device and remove the local copy after approved delivery. Device backup/sync behavior is not controlled by this application.
5. If appropriate, close access using the existing P3.1 operation. It revokes local MCP tokens, invalidates web sessions, cancels Discord linking flows and releases active reservations. It preserves history and does not perform data treatment.
6. Build a treatment plan after closure. Review each action, the plan fingerprint, protected categories, unresolved submissions and limitations. Administrative suspension blocks treatment pending a separate decision.
7. Approve only the displayed plan when the environment reports treatment enabled: type the fingerprint-bound confirmation and confirm the irreversible action. The server also requires the explicit `PRIVACY_TREATMENT_ENABLED="true"` configuration; a missing or different value blocks execution even for an authorized administrator with a current approved plan. The repository default is `false`. The server compares the full current fingerprint and rechecks state, the operator session, and lifecycle conditions atomically with the writes. A stale plan is rejected. This technical switch does not authorize treatment of real accounts; tests enable it only for synthetic local fixtures.
8. Verify the post-treatment checks. If any check fails, stop; do not report completion. The batch is atomic, so a failed batch commits no treatment writes.
9. Keep a minimal restricted case note: case reference, operator, time, policy version, actions/categories and verification outcome. The interface shows a note template after success but does not persist it. Do not put snapshots, credential hashes, credentials, export contents or plan fingerprints in logs or case notes. The current operational trail is the restricted institutional email thread; access and storage safeguards need human confirmation.

This single-person process has no independent approval or segregation of duties. For privileged accounts, the last available administrator, uncertain identity, disputed history, suspended accounts, failed verification, unresolved shared content, or any restore discrepancy, stop for explicit Core Team review and continuity planning. Do not close the only usable administrator account. The application rejects self-closure and accounts with a live local admin credential, but cannot establish the remaining GitHub organization-owner roster.

### Proposed retention and provider boundaries

The following are review proposals only and do not schedule or authorize deletion:

| Data | Proposed review | Compatibility / current behavior |
|---|---|---|
| Security audit evidence | Review after 180 days, retaining longer only where a documented need is approved | `activity` combines security/lifecycle events with technical history and has no per-category expiry. Do not run a global TTL or delete mixed history automatically. |
| Minimum privacy-request evidence | Review after 12 months; restrict access | No application table or automatic expiry stores P4 case notes. The single operator handles requests through the confirmed institutional address. The 12-month point is a proposal for review, not an adopted expiry. |
| D1 Time Travel | Provider's configured seven-day restore window, as confirmed by the operator | This is a recovery window, not a retention promise or erasure guarantee. No external/manual D1 backup was reported by the operator. A restore may reinstate earlier state and needs isolated reconciliation before reopening service. |
| Workers logs / provider records | No additional export or service proposed | Operator confirmed Workers Logs and dashboard persistence enabled, Invocation Logs disabled, no Logpush job identified, and no OpenTelemetry destination configured. These account settings are operator-verified facts, separate from repository configuration. Provider-side records are outside this treatment transaction. |
| Discord and GitHub data | No automated provider deletion here | Local unlink/removal does not establish provider-side deletion. Do not claim that the publisher never reads messages: its publication reconciliation can read authorized channel history; the application does not synchronize general messages or enable message-content intents. |

No automatic deletion is enabled for these proposals. D1's seven-day Time Travel window can retain older data during recovery even after a committed treatment. Before a restored database is reopened, isolate it, identify privacy operations after the restore point from the restricted case evidence, reconcile those suppressions, verify profile/credential/session/provider-link state and foreign keys, then obtain human approval to reopen the environment. P4 tests only this sequence with a synthetic local snapshot; no actual backup was restored.

Cloudflare documents current D1 limits as 2,000,000 bytes for a row/string/BLOB, 100,000 bytes per SQL statement, 100 bound parameters per query, 50 MB maximum query result, and 30 seconds maximum query duration. This implementation caps each treatment snapshot at 1,000,000 UTF-8 bytes, the collected snapshot state at 4,000,000 bytes, and each snapshot category at 2,000 records; SQL limits remain far below the statement and parameter caps. When a cap is reached, planning/apply fails closed and asks for a controlled investigation; treatment does not silently truncate. `EXPLAIN QUERY PLAN` confirms the activity lookup uses the existing `activity_public_page` index by action and filters to closure/reopen events before matching the collaborator JSON field; it does not scan the global activity table. No new index or migration was justified. These bounds protect result accumulation, not every internal provider cost; production-sized data and D1 timings still require observation. See [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [D1 batch transaction behavior](https://developers.cloudflare.com/d1/worker-api/d1-database/).

### Backup restore simulation

The local-only regression creates a synthetic closed account, applies treatment, restores selected pre-treatment rows for that subject in an isolated local D1 fixture, then builds a fresh plan and reapplies treatment before verifying the restored subject. This is a deterministic fixture simulation, not an actual D1 backup/Time Travel restore or proof of provider behavior. It does not create an external evidence service or save permanent identity hashes. Production restore reconciliation remains a manual stop-and-review procedure; no restored environment should serve requests before an operator identifies affected cases, verifies credentials and identities, reapplies approved suppressions, and checks referential integrity.

## Human decisions still required

1. Approve the purpose and retention period, if any, for identity-link audit records, contribution and review attribution, activity, recognition, and privacy-treatment evidence.
2. Decide which specific historical content may be redacted after evaluating technical provenance, third-party information, public GitHub references, and visibility.
3. Determine how backups, Cloudflare logs, exported copies, and provider-held Discord/GitHub data should be handled and communicated; this code cannot reconcile or erase them.
4. Confirm the legal controller, applicable legal bases and exceptions, and final legal wording through the project’s human review process.

No decision above is made by this implementation. There is no persisted treatment audit record because its retention and access rules have not been approved. A restricted administrative operator route and interface exist, but irreversible execution fails closed unless `PRIVACY_TREATMENT_ENABLED` is exactly `true`; the checked-in Wrangler default is disabled. The setting is a technical safeguard, not approval for real-data use. Only isolated synthetic tests enable it in this stage. Production use remains unauthorized pending the human and legal decisions above.
