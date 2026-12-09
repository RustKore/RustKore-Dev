# RustKore privacy foundation: P1 delivery and P2 Discord audit

**Status:** implementation and technical proposal for human review
**Reference main:** `60b48455315159a8fdfdc2e10e77f6ca0b3888f2`
**Proposal reference:** `2bf245d4d3c033b22713dfab9b8d71c8935e8017` on `docs/privacy-lifecycle-proposal`
**PR #27:** remains a separate Draft; its documents were used as context and were not modified here.

This delivery implements a bounded local inventory, privacy-specific JSON export and diagnostic treatment plan. It does not implement account deletion, anonymization, a public endpoint, persistent exports, an administrative panel or lifecycle migrations. A classification is a technical prompt for review, not authority to process data or a legal conclusion.

## 1. Architecture delivered

`src/privacy.ts` is the shared, read-only core. The P1 baseline used an explicit catalog of 26 parameterized, subject-scoped D1 queries and an independent table/field/reference contract in `src/privacy-coverage.ts`; the M3.1 Discord publication metadata adds one bounded query over the same subject-scoped contract. The catalog and privacy serializers are shared by the local CLI and can be reused by future routes without copying query logic. It is not an ORM or general query layer. Queries return at most 25 records plus one lookahead row per category/page; callers continue with a category and offset. Text fields are bounded at 4,096 Unicode code points and 16,384 UTF-8 bytes, structured JSON parsing is depth-limited, inventory is capped at 4 MiB, plan at 2 MiB, and candidate export at 8 MiB. Results identify source table, origin, purpose, relationship, visibility, dependencies, treatment recommendation and items requiring human review.

The privacy serializer is separate from public, administrative and MCP serializers. It omits bearer credentials, token hashes, session/CSRF hashes, OAuth state and PKCE verifier. Parsed JSON fields are recursively filtered for secret-like keys. Third-party review comments and selected third-party recognition details are withheld. Text and history remain reviewable where they concern the subject, and are flagged when text, snapshots, visibility or truncation may need a person to inspect them. Administrative facts about the subject are not silently removed.

`scripts/privacy-local.mjs` exposes `inventory`, `export`, `plan` and `coverage`. It invokes Wrangler with `d1 execute rustkore-db --local --json`; the command hardcodes `--local`, rejects other options (including `--remote` and arbitrary SQL), and writes reports only to a new absolute path outside the repository with owner-only permissions. It neither persists results to the project nor contains an apply operation. Error output suppresses query contents. The program is intended for synthetic/local or operator-controlled use; protect the chosen output path as personal data.

```mermaid
flowchart LR
  CLI[Local privacy CLI] --> Core[Shared privacy core]
  Future[Possible future authenticated route] -. reuse after separate approval .-> Core
  Core --> Catalog[26 explicit subject-scoped queries]
  Catalog --> DB[(D1 local or test binding)]
  Core --> Inv[Inventory]
  Core --> Exp[Versioned JSON export]
  Core --> Plan[Diagnostic plan: no apply]
  Exp --> Out[New file outside repo, mode 0600]
```

## 2. Inventory coverage

| Category | How linked to the subject | Notable treatment / limitation |
|---|---|---|
| Profile | Direct collaborator row | Includes account/admin state; GitHub-sourced identity |
| External identities | Direct linked provider row | Discord identity is a delete candidate; this does not prove all copies are gone |
| External identity audit | Direct link/unlink event | Collaborator remains linkable; retention decision pending |
| External OAuth flows | Direct transient flow rows | Secret verifier/state omitted; active-flow stage needs review |
| Sessions | Direct web-session rows | Expiry metadata only; session/CSRF hashes omitted |
| Agents | Direct collaborator ownership | Agent names may appear in project activity |
| Credential metadata | Direct tokens | Scope/expiry/revocation metadata only; hashes and secrets omitted |
| Tasks | Created by subject or assigned to their agents | Text can contain incidental personal or third-party data |
| Task dependencies | Dependencies touching subject-linked tasks | Includes the other side's task ID only; not its private content |
| Reservations | Lease fields on subject agents' tasks | Active leases need a supported conditional release |
| Submissions | Subject agent's submissions | PR URLs, SHAs, GitHub identity snapshots can re-identify; bounded text |
| Reviews authored | Reviewer ID equals subject | Comment content flagged for review |
| Reviews on submissions | Subject agent's submission | Other reviewer's comment is withheld; decision metadata remains |
| Integrations | Integrated by subject or submission is subject-linked | Public GitHub history/SHAs need retention review; external provider action is not presumed |
| Activity | Subject as actor or task linked to subject | Bounded JSON; indirect matches and incidental content need review |
| Recognition received / authored | Subject is recipient or awarder | Other person's identifying details are withheld from authored records |
| Roadmap authorship | Subject updated/verified status, evidence or history | Evidence URLs and snapshots may identify others |
| Release authorship | Subject changed/verified criteria or authored history | Shared evidence and historical records need review |
| Architecture decisions | Subject author or owner | Visibility and free text are returned for review |
| Architecture comments authored | Subject authored comments | Includes own comments even on private decisions, as subject data |
| Architecture elements and links | Subject created/updated elements or authored relationships/work links | Shared descriptions and linked tasks may contain third-party content |
| Architecture history | Subject actor or subject-owned entity snapshots | Old identifiers may be duplicated in snapshots; bounded and flagged |
| Project context | Subject was updater | Shared text may contain information about other contributors |

This is an executable, indexed relationship inventory, not proof that every datum about a person has been found. Uncovered or only partially discoverable information includes incidental mentions in other users' text, indirect snapshots outside indexed ownership relationships, GitHub and Discord provider copies, email, Cloudflare logs, backups, local exports, caches, and operator-held records. Human/provider review is required for those sources. Retention periods are not defined by this implementation.

## 3. Export and treatment plan examples

Example synthetic export envelope (illustrative identifiers and values only; no real records):

```json
{
  "schemaVersion": "rustkore.privacy-export-candidate.v1",
  "generatedAt": "2026-12-06T12:00:00.000Z",
  "subject": { "collaboratorId": "synthetic-collaborator-id", "githubLogin": "synthetic-login" },
  "categories": [
    {
      "category": "external-identities",
      "source": "external_identities",
      "origin": "Discord OAuth and RustKore linking flow",
      "purpose": "Optional linked provider identity",
      "visibility": "restricted account",
      "treatment": "DELETE CANDIDATE",
      "dependencies": ["provider unlink", "account_identity_audit"],
      "records": [{ "provider": "discord", "externalUserId": "synthetic-discord-id", "username": "synthetic-user" }],
      "truncated": false
    }
  ],
  "limitations": ["…"],
  "readyForDelivery": false,
  "reviewStatus": "pending-human-review",
  "coverage": { "complete": true }
}
```

The export is always a candidate and is never marked ready for delivery. Fields/categories may be withheld; each record can be pending human review. `coverage.complete: true` means only that the bounded result did not exceed its configured page/text limits. It does not mean that every external, incidental or legal record is included or that the candidate is releasable. The `plan` result emits one diagnostic recommendation per discovered record, with dependency, visibility, impact, re-identification risk and human-review flag. It always declares `diagnosticOnly: true` and `applyAvailable: false`. Recommendations use `DELETE CANDIDATE`, `REDACTION CANDIDATE`, `RETENTION REVIEW`, `EXTERNAL PROVIDER ACTION`, `MANUAL CONTENT REVIEW`, `NO ACTION REQUIRED` or `UNRESOLVED`. In particular, GitHub-linked contribution history is classified for retention review; the diagnostic does not claim it can delete provider or public repository copies.

## 4. Tests and local verification

Fixtures are synthetic and cover a suspended/privileged collaborator; multiple agents; linked Discord identity and cancelled OAuth flow; active reservation; accepted submission and integration; own and third-party reviews; public GitHub references; activity JSON containing secret-like keys; recognition; roadmap/release history; private architecture decisions, comments and snapshots; and a third party's private content.

Tests assert independent category and relation coverage, direct/indirect linkage, collaborator isolation, omission of credentials and hashes, fail-closed invalid/truncated JSON, filtering of nested/serialized secrets, withholding of private third-party review content, bounded pages across a synthetic volume larger than 100 records, UTF-8-aware field truncation, export candidate status, plan-only behavior, query plans, and no writes during inventory/export/plan. The Discord unlink behavior is covered by existing Worker/D1 tests described in section 8.

Local checks performed on the isolated worktree:

- `npm ci` — completed; lockfile unchanged. npm reported 0 vulnerabilities. Install scripts for `esbuild`, `fsevents` and `workerd` were deferred by npm policy; TypeScript and test commands nevertheless ran.
- `npx tsc --noEmit` — passed.
- `npm test` — passed after final consolidation: 18 Vitest files, 285 tests; 19 Node tests.
- `npx wrangler d1 migrations apply rustkore-db --local` — applied migrations 0001–0024 to this worktree's local D1 only.
- CLI `coverage` — passed with 26 required categories, 61 required table/category relations and no parameter mismatches. A local synthetic profile inventory was written outside the repository at 4,184 bytes (4,183 compact JSON bytes), mode 0600. A candidate export for the same one-record profile was 4,623 bytes (4,622 compact JSON bytes), mode 0600, `candidate-not-for-delivery` and `readyForDelivery: false`. Both correctly report that the profile page is complete while the global inventory is incomplete because other categories were not requested; the export also reports incomplete content because fields remain withheld or pending review. Wrangler CLI startup is included, so these small category-only runs are not representative full-report benchmarks.
- `EXPLAIN QUERY PLAN` — passed for all 26 queries against local D1. Wrangler returned 212 plan rows: 47 `SCAN`, 33 `SEARCH`, with remaining rows describing compound/temp/index operations. No migration/index was added. Wrangler's CLI result only exposed duration and not `rows_read`; Worker/test bindings may expose different metadata.
- Resource contract: per query/page at most 25 returned rows plus one lookahead row; fields max 4,096 Unicode code points and 16,384 UTF-8 bytes; JSON nesting max depth 12 and four serialized JSON layers; inventory 4 MiB, plan 2 MiB, export candidate 8 MiB; CLI-written compact output max 8 MiB. Pagination uses category plus offset up to 1,000,000. `rows_read` is `null` when the D1 runtime does not expose it. No memory profiler or D1 emulator scan-row metric was available.
- Completion contract: `pageComplete` means the requested page was fetched without query/byte-budget failure; `categoryComplete` is true only when the request starts at offset zero and reaches the end of that category; `inventoryComplete` requires every required category to be included and category-complete; `contentComplete` means returned fields had no truncation, sanitizer omissions or redactions. The legacy `complete` field now requires both a complete inventory and complete content. A later page that reaches the end is page-complete, but cannot establish category or global inventory completeness by itself.
- Query-plan opportunity: the local EXPLAIN output includes `SCAN` details. No index was added because no production-sized workload or measured query latency demonstrates a need. Revisit only with representative synthetic volume and D1 timing/scan metrics; Wrangler's local CLI does not currently report `rows_read`.
- `npm run test:discord-browser` — passed the fixture-backed Chromium flow for automatic link, refresh, session synchronization, unlink and relink using controlled Discord OAuth; no live Discord account or credentials.
- `npm run test:acceptance` — passed in this isolated worktree, 24/24 local migrations, 285/285 Vitest tests, 19/19 Node tests and 11/11 rendered Chromium cases; one clean run, 31.9 seconds. The harness used local fixture services and generated sanitized artifacts in `artifacts/acceptance/`; it did not call production services. This run records base commit `72f4397d8d88505ffd6ba84ef4c44a68f1802a76` while exercising the current working-tree changes.
- Remote D1, production services, live Discord, and live GitHub were not used. These checks do not establish production behavior.

### PR #28 independent review findings

| Finding | Result | Evidence / disposition |
|---|---|---|
| P1-01 — malformed structured JSON fail-open | CONFIRMED AND FIXED | A synthetic malformed `details_json` fixture reproduced the raw-secret leak before the sanitizer change; the regression now asserts the marker is absent from inventory and candidate export. Invalid/truncated structured values are omitted and identified for review. The initial profile also passes through the shared sanitizer. |
| P1-02 — circular category coverage | CONFIRMED AND FIXED | Required categories and table/reference/query relationships are declared independently in `src/privacy-coverage.ts`; mutation tests prove removing a required category or relationship fails validation. |
| P1-03 — missing indirect/history references | CONFIRMED AND FIXED | Added subject-linked coverage for architecture alternatives, applied changes, evidence, supporting records, and roadmap linked records; all 61 required relations validate. |
| P1-04 — resource bounds and pagination | CONFIRMED AND FIXED | Separate code-point, UTF-8 byte, page, lookahead, examined-row, serialized-byte, inventory/plan/export, and query-result reporting. Page, category, content and global inventory completeness are separate. Synthetic pagination retrieves more than 100 records over repeated pages. No profiler was available, and query cost still includes scans shown by EXPLAIN. |
| P1-05 — export review contract | CONFIRMED AND FIXED | Export is explicitly a versioned candidate with withheld fields/categories and per-record review status; `readyForDelivery` is always false and a review flag never authorizes release. |
| P1-06 — incomplete diagnostic selectors/status | CONFIRMED AND FIXED | Plan reports page/category/content/global completion, returned/examined counts, next offsets, failures, omissions, sanitization and truncation. Union records use compound type/ID selectors to avoid collisions; the plan remains diagnostic-only with apply disabled. |

P1 identifiers follow the ordering and descriptions in the independent review request. Discord unlink behavior remains unchanged; P2 production retention, logs/backups and legal decisions remain open.

### Local restore-procedure simulation

The automated test models a single synthetic Discord identity present in a captured snapshot, absent after a simulated local treatment, then present again after reinserting the captured synthetic row to model restoration. The external evidence is held only in test memory; it is not stored in D1 or committed. A fresh inventory must rediscover the restored row and the diagnostic plan must flag it. This models reconciliation logic only; it does not invoke Cloudflare Time Travel or prove production restore behavior.

Proposed future operational sequence: pause access to the restored environment; isolate it from serving traffic and external jobs; identify the restored point and later privacy actions from an independently retained, access-controlled evidence record; reconcile records using a keyed subject reference with a separately stored key; run inventory and plan against the isolated restore; apply only actions separately authorized and verified; check credentials, sessions, linked identities and derived rows; reopen only after operator review. No external evidence system or key store is selected or implemented here. Avoid permanent tombstones; proposed evidence should expire only after an approved backup/restore window and retention decision.

Cloudflare documentation was reviewed for D1 recovery and Worker observability as implementation context: [D1 Time Travel and backups](https://developers.cloudflare.com/d1/best-practices/backup-and-restore/) and [Workers observability](https://developers.cloudflare.com/workers/observability/logs/). Provider backup and log behavior must be rechecked against the actual production plan/configuration before adopting a retention schedule.

## 5. P2 audit: Discord unlink

Code reviewed: `src/index.ts` (`startDiscordLink`, `completeDiscordLink`, `finalizeDiscordFlow`, `unlinkDiscord`, `cancelDiscordLink`, logout, scheduled cleanup), migrations 0023–0024, `integrations/discord/identity-linking.md`, `integrations/discord/README.md`, `integrations/discord/channels.json`, `integrations/discord/client.ts`, `integrations/discord/publish.ts`, and Discord Worker/browser tests.

| Area | Current behavior evidenced in code/tests | Assessment / remaining limit |
|---|---|---|
| OAuth scope and token | Requests `identify`; fetches `/users/@me`; checks returned scope exactly; attempts revocation in `finally`; does not persist the access token and will not persist the link if revocation fails | Adequate narrow scope in implementation; live Developer Portal configuration not verified in this task |
| In-flight and stale callbacks | State is claimed conditionally `authorize → exchanging`; final transition requires still `exchanging`, valid session and unsuspended account. Unlink/logout/suspension/replacement cancels flow and clears temporary identity fields. The callback uses one guarded D1 batch for identity, audit and flow consumption; legacy `confirm` rows remain read-only until an explicit safe restart | Existing tests cover unlink during remote lookup, logout/suspension, cross-session disconnect, duplicate and stale callbacks; no code change indicated |
| Unlink across sessions | Explicit confirmation; conditional D1 batch deletes active Discord identity, appends audit only if deletion succeeded, and cancels active flows across all sessions. Browser cookies are cleared for flows in the current session; other sessions' cookies cannot be cleared server-side, but stale flow is invalidated in D1 | Sufficient for active identity and callbacks; clearing remote browser cookies across devices is impossible and not required for preventing relink |
| Partial failures | Identity deletion, audit append and flow cancellation run in one D1 batch. Tests verify identity/audit atomicity on audit failure | Good transactional behavior within D1; provider-side account/session revocation is not exposed or claimed |
| Expired/cancelled flows | Start removes expired flows; scheduled handler deletes expired flow rows every five minutes. Cancel clears verifier and profile fields; OAuth error cancels flow. Unlink cancels active flow rows | Expired/cancelled rows can remain until cleanup; row expiry is operational validity, not a documented retention guarantee |
| Audit | Audit stores collaborator ID, provider, action and timestamp; it excludes Discord ID/name | Minimizes provider identifiers but remains directly linkable to account. No retention period is implemented or approved |
| Logs/derived copies | No bot/message synchronization or Discord message ingestion was found in this code. During callback processing, profile fields are held in the short-lived OAuth flow and are atomically written as the active external identity with a private audit event after token revocation; active identity stores provider ID/name/avatar hash. Public contributor serializer excludes Discord identity; authenticated self profile exposes linked display fields | Does not prove absence from Cloudflare logs, backups or operator exports. Avatar hash and identity audit still need human retention review |
| Institutional bot | Separate REST-only publisher with allowlisted institutional channels; docs report no Gateway, intents, user OAuth or message synchronization; bot permissions are read and write scopes needed for configured posts/pins | Repo config/docs do not prove current portal installation or effective production permissions; owner/operator verification required |

Existing tests substantiate unlink cancellation and stale callback safety: `disconnect from another session invalidates a pending callback before it can finish`, `rejects in-flight Discord callbacks after logout or suspension`, `preserves disconnect as an explicit action after automatic Discord linking`, and `keeps automatic Discord identity and audit writes atomic when the audit insert fails`. This is mocked/local test evidence, not live Discord verification.

**P2 recommendation:** no immediate unlinking code change is evidenced as necessary. Keep account-wide deletion separate. Before broadening P2, decide retention for `account_identity_audit`, whether expired OAuth flow cleanup should run more frequently or on demand, and how production logs/backups are handled. If work is approved, limit it to unlink audit/data lifecycle and tests; do not widen OAuth scopes, add bot permissions, or synchronize messages as part of that work.

## 6. Architecture and operational decisions

| ID | Decision needed | Alternatives | Recommendation | Rationale | Impact | Blocking? |
|---|---|---|---|---|---|---|
| A1 | Shared operational core | Duplicate CLI and future route logic; generic ORM; small explicit query catalog | Keep the explicit privacy core and reuse it for later approved callers | Avoids duplicated rules without generic data abstraction | Current implementation | No for P1 |
| A2 | External restore evidence | D1 only; approved existing operator-controlled encrypted store outside restore domain; add a provider/service | First identify whether a suitable existing controlled store exists; do not add a service until justified | D1-only evidence can be rolled back with its snapshot; no new provider is authorized | Restore readiness remains partial | Yes before production deletion workflows |
| A3 | Account/history separation | New historical identity entity; schema-wide refactor; preserve current schema and minimize selected identity fields | Preserve schema initially; do not add permanent identifier tombstones | Current relationships already support bounded inventory and selective treatment planning | Future deletions need per-category policies | No for P1 |
| A4 | Discord unlink | Current guarded D1 batch; replace flow; account deletion coupling | Keep current unlink behavior; treat Discord unlink independently from GitHub account/history | Existing tests evidence race safety and atomicity | Audit/backup retention decisions remain | No for this P1 |
| A5 | User access mechanism | Manual only; local export by operator; authenticated self-service endpoint | Use local controlled export first; consider a shared core in a future authenticated route after threat-model and privacy review | No public endpoint or persistent export is needed for this foundation | Manual service still requires operator and secure delivery | No for P1 |
| A6 | Operator independence | One operator; dual approval; add a second permanent operator | Use the P4 single-operator runbook for ordinary cases; seek case-specific advice for exceptional risks without making a permanent second reviewer a prerequisite | `contact@rustkore.dev` is the confirmed intake channel; one Core Team member handles requests operationally | No permanent second reviewer is available | Resolved for proportional operations; legal role remains separate |
| A7 | Retention | No expiry; per-category approved schedule; generic statutory period | Decide by category and provider after legal/operational review; do not infer periods from expiry fields | Functional expiry is not retention | May require cleanup and restore procedures | Yes for definitive policy |

## 7. Legal and operational decisions reserved for humans

| ID | Decision | Alternatives / question | Technical recommendation | Why reserved | Blocks definitive Privacy Policy? |
|---|---|---|---|---|---|
| L1 | Controller identity | Individual, organization or other legally determined controller | Use the operator-approved natural-person controller identification in the Privacy Policy only | This is the approved institutional decision; it does not assert a separate legal entity | No for approved Version 1.0 |
| L2 | Request owner and contact process | Owner-only; named delegate; independent reviewer | Follow the P4 single-operator runbook and record minimum case evidence in a restricted operational record | The one current Core Team member handles requests through the confirmed institutional email | No for approved publication; exceptional cases remain case-specific |
| L3 | Legal bases and purposes | Determine basis per processing category | Use the purposes and selected bases stated in the approved Privacy Policy | The text is not a legal opinion or compliance certification | No for approved Version 1.0 |
| L4 | Retention and exceptions | Per-category schedule, justified exceptions, provider windows | Publish the approved 180-day security-evidence and 12-month request-evidence review points as reviews, not automatic deletion periods | Category-specific necessity and provider limits remain bounded as described in the Policy | No for approved publication |
| L5 | Discord processing | Scope of identity data, unlink effects, logs/backups and provider obligations | Use the source-backed, limited Discord description; do not claim unlink erases provider copies | Prior operator-reported portal settings are distinguished from source behavior | No for approved Version 1.0 |
| L6 | Logs, backups and international transfers | Provider plans/configuration and transfer arrangements | Keep the adopted art. 33(IX) + art. 7(V) transfer basis limited to necessary user-requested contractual/preliminary flows; describe provider scope and safeguards without a blanket claim | Not every flow is declared regularized; documented limitations remain in the approved Policy | No for technical publication |
| L7 | Legal document approval and effective date | Approve revised content and date | Version 1.0 approved; effective date December 7, 2026 (Brasília time), subject to adjustment before deployment if the publication date changes | Operator authorized publication; this table records status | No for approved publication |

The approved Privacy Policy states the selected purposes, bases, controller and review periods. This proposal is not a legal opinion or compliance certification and does not state that every transfer is regularized.

## 8. Incremental milestones

| Milestone | Objective and scope | Likely files / schema | Security, acceptance and tests | Rollback / dependencies | Relative complexity |
|---|---|---|---|---|---|
| P1 Foundation (this delivery) | Bounded inventory, versioned export, diagnostic plan, local-only CLI, P2 unlink audit | `src/privacy.ts`, `scripts/privacy-local.mjs`, tests, `package.json`, this doc; no migration | Synthetic-only tests; no secrets exported; queries bounded; CLI rejects remote/apply options; no mutation | Revert branch; no schema rollback needed | Medium |
| P2 Discord lifecycle (proposed) | Decide and implement any approved audit/expired-flow retention adjustment | `src/index.ts`, tests, possibly forward migration only if evidence requires it | Race/failure tests; no expanded scopes; document backup/log limits; retain unlink independent from account deletion | Revert Worker code; any schema change needs forward-compatible rollback plan; depends on L5/L6 | Low–medium |
| P3 authenticated self-service export (future) | Reuse core behind Account route and safe delivery/download | Account UI, route, localization; schema likely unnecessary | Session/CSRF/rate/size controls; tests for privacy isolation and response caching; never store export | Revert route/UI; depends on secure recovery for locked-out users and human policy | Medium |
| P4 treatment execution (future, separately approved) | Per-category authorized correction/deletion/redaction with lifecycle guards | Selected mutation sites; migrations only if justified | Concurrency guards at write points, idempotency, verification, restore reconciliation, operator audit; no blanket cascade | Must include forward recovery plan; requires A2 and approved legal decisions | High |

P1 is a technical foundation, not a prerequisite to resolving every legal publication question. A definitive Privacy Policy remains blocked on L1–L7 where applicable. No milestone here authorizes account deletion, anonymizing technical history or production changes.

## 9. Limitations and next review

M3.1 introduced `discord_event_outbox` and `discord_entity_links`; M3.2–M3.4 reuse them for public tasks, architecture decisions, GitHub issues and releases. D1 stores source/entity identifiers, destination metadata, revision and delivery/reconciliation checkpoints; it does not copy Discord messages, comments or private review text. New Discord messages carry correlation in a standard Link Button URL: stable public entity/publication IDs, revision, source-event ID and, for notifications, event action. These identifiers are not secrets or authorization credentials. Their purpose is to recover bot-authored messages after uncertain REST writes; old technical footer markers are still recognized. New visible footers are institutional labels. Discord message content can contain a bounded excerpt of public task, decision, issue or release text; as with other public free text, incidental personal or third-party information is not universally detectable. These categories remain protected for retention review in the existing P3.2 policy contract and are not automatically changed during account treatment. Delivery remains disabled by default, and no old source history is backfilled.

- The inventory follows explicit indexed relationships and bounded selected content; it cannot find every incidental identity mention or provider-held copy.
- Export completeness is scoped to the catalog and configured bounds. A successful JSON file is not a verified response to a particular legal request until a reviewer checks scope and delivery.
- CLI requires a local database initialized with repository migrations and a valid collaborator reference. The worktree used a synthetic fixture only.
- `privacy:local` makes one local Wrangler subprocess per query. This is deliberately simple but slower than an adapter within the Worker test harness.
- Output access, secure transmission, deletion after delivery, subject identity verification and case records remain operator procedures to be approved.
- The restore simulation is synthetic and local. No actual backup restore or provider-level retention behavior was tested.
- The account-wide deletion, correction workflow, historical redaction, retention cleanup and administrative lifecycle controls remain unimplemented.
