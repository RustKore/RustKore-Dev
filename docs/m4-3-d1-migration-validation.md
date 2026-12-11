> **Current status:** This historical M4 implementation and its evidence are preserved for possible future reuse. Formal architecture deliberation and comment synchronization are inactive; M4.3 remains in Draft PR #71 and has not been accepted, merged, or deployed. See [the operating model](platform-simplification.md).

# M4.3 D1 migration validation

**Recorded:** 2026-11-29  
**Baseline:** `codex/m4-consolidated-baseline`, `fe6a63f641e0aaa37e2f1320bc5351fd721b2796`  
**Database:** `rustkore-db`  
**Scope:** read-only production inspection; all migration and fixture writes were confined to disposable local Wrangler D1 stores.

## Production inventory

Read-only Wrangler queries confirmed that production has migrations `0001`–`0014` in `d1_migrations`; `0015_reservation_contribution_integrity.sql` and `0016_credential_lease_security.sql` are pending. `wrangler d1 migrations list` and `wrangler d1 info` were used; no remote migration or data write was run.

The live `sqlite_schema` contained 67 user objects after excluding SQLite/Wrangler internals and the migration ledger. The schema generated locally through `0014` had exactly the same 67 object names and SQL definitions. No drift was found. The local candidate after `0016` has 75 objects: the expected four indexes and four compatibility triggers are added, `tasks` and `tokens` gain their security columns, and the reservation and token-limit trigger definitions change. No production-only object was missing locally.

Production checks returned aggregate counts only: 1 collaborator, 1 agent, 3 active and 7 revoked credentials, 0 claimed tasks, and 6 tasks with no complexity value. There were 0 duplicate case-folded commit groups, 0 duplicate PR groups under the `0015` owner/case/trailing-slash normalization, and 0 stored PR URLs using the former owner. No row content, token hashes, or personal identifiers were collected. Unspecified task complexity uses the Worker/migration `medium` fallback.

The latest 100% deployed Worker version reported by Wrangler is `3e2ce8ea-fe53-42d8-9642-109a34b73bd5`, with source `Unknown`; Cloudflare did not provide a source commit. I do not attribute that bundle to a Git SHA. The legacy write tests below use the pre-0016 SQL behavior visible in repository history, not a claimed reproduction of the unidentifiable production bundle.

## Local migration and preservation results

Wrangler `4.168.0` was used for both local paths:

1. **Clean install:** applied all 16 versioned migrations successfully to an isolated local D1 store.
2. **Upgrade:** applied `0001`–`0014`, seeded 31 synthetic rows across collaborators, suspensions, agents, credentials, sessions, tasks, dependencies, submissions, reviews, activity, integrations, project context, feature roadmap, and release-acceptance history; then applied `0015` and `0016` separately. Both migrations succeeded.

A read-only snapshot query of the synthetic source rows before and after the upgrade returned 31 rows on each side and identical serialized values (SHA-256 `5ee3537c96ba1c82b52c2663cc0521676e573969dbba189fc4ba6ac061de87b1`). Expiration and lease columns were checked separately. Active credentials retained hashes, revocation state, and mapped scope while receiving the scope duration; the revoked credential remained revoked and received no active expiry. Existing claimed-task lease identifiers and expirations remained intact while migration `0016` initialized the new start and maximum fields.

`0015` was exercised against the Wrangler D1 runtime. A new revision using a canonical URL was accepted after a rejected revision for the same task. Reuse of an accepted PR, reuse across tasks (including a rejected PR), and duplicate commits were rejected. The existing Worker test suite also races two duplicate submissions and asserts exactly one succeeds. A separate pair of concurrent Wrangler CLI processes could not reach the SQL assertion because the local SQLite persistence layer returned `SQLITE_BUSY_RECOVERY`; that process-level attempt is not counted as a passing concurrency test.

Failure/retry was tested through Wrangler's official migration mechanism. With `0015` applied, an intentionally malformed copy of `0016` failed. The ledger still contained `0015`, not `0016`, and neither `expires_at` nor `lease_max_until` remained in the schema. Restoring the valid migration file let Wrangler apply `0016` once; a subsequent migration listing reported no pending migrations. Cloudflare documents that a failed migration rolls back while previously successful migrations remain applied ([D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)).

## Confirmed compatibility defect and correction

Before the fix, legacy token inserts that omitted `expires_at` produced active credentials with `expires_at = NULL`, which the Worker authentication predicate accepts as unexpired. Legacy claims and heartbeats also omitted `lease_started_at` and `lease_max_until`; the candidate then could not renew or submit those reservations, and the old heartbeat had no maximum. This was reproduced locally against the original `0016` behavior.

Because `0015` and `0016` have not been applied in production, the correction adds compatibility triggers to the pending `0016` migration:

- A legacy active credential insert receives the same role-bounded lifetime as the Worker defaults (admin 7 days, reviewer 30 days, collaborator 90 days). Revoked rows remain revoked and are not reactivated.
- A legacy claim initializes the complexity maximum; reclaiming an expired lease under a new lease ID starts a fresh bounded window. Legacy heartbeat updates are capped at that maximum.
- Exiting a claimed state clears the lease window fields, including older release and submission paths.
- Candidate writes that provide explicit lease start/maximum values retain those values, including configured limits.

The regression test covers legacy credential expiry and role mapping, revoked credentials, legacy claim initialization, heartbeat capping, expired-lease reclaim, and field cleanup. The full suite also verifies candidate-specified maximums.

## Worker/schema compatibility

| Worker/schema pair | Result | Evidence boundary |
| --- | --- | --- |
| Previous Worker + 0014 | Compatible with the schema observed in production | Local Wrangler 0014 schema exactly matches production. Full production bundle SHA is unavailable. |
| Previous Worker + 0015 | Compatible for tested legacy column writes; new submission guards apply | Wrangler D1 exercised reservation/submission inserts. Full prior bundle is unavailable. |
| Previous Worker + 0016 | Selected legacy writes remain schema-compatible; security equivalence is **not** established | Wrangler D1 tests covered old token inserts, claims, renewals, reclaims, and releases. The old authentication predicate does not check `expires_at`; the opaque deployed bundle was not reproduced byte-for-byte. |
| Candidate Worker + 0016 | Validated locally | Full Worker tests, TypeScript, Wrangler clean/upgrade migrations, and dry-run passed. Not deployed. |
| Previous Worker restored after candidate writes | **Not approved as a security-equivalent rollback** | Triggers bound selected writes, but cannot enforce expiration or organization authorization in old code. Production rollback was not executed. |

Migration `0016` is additive, and its triggers initialize expiration and maximum lease fields for selected old writes. They cannot change the old Worker's authentication predicate or its legacy authorization policy. An expired but unrevoked credential is still accepted by the pre-baseline Worker; suspension and explicit revocation remain checked by that code. Migration and deployment are separate operations, so use a controlled publication window and the [M4.4.1 containment procedure](m4-4-1-publication-runbook.md) if the candidate cannot be published promptly. Do not count the unknown-source deployed bundle as a validated rollback version.

## Validation commands

- `npm test` — **104/104 Vitest passed** (5 files), followed by **3/3 Node filesystem regression cases passed**.
- The Node regressions are deliberately run outside the Cloudflare Vitest runtime, which does not expose host filesystem mode/symlink semantics.
- `npx tsc --noEmit` — passed.
- `npm audit --audit-level=moderate` — 0 vulnerabilities.
- `npx wrangler deploy --dry-run` — passed; no deployment performed.
- `git diff --check` — passed.
- Wrangler D1 clean install and 0014→0015→0016 upgrade — passed in disposable local stores.
- Production reads reported `changed_db: false` and `rows_written: 0`.

## M4.4 backup and recovery preparation

No production backup, restore, or migration was performed as part of M4.3. Before M4.4:

1. Confirm the database backend and its current Time Travel retention. The D1 `info` output available in this Wrangler version did not expose the backend-version field; do not assume Time Travel eligibility until verified. Current Cloudflare documentation describes seven days of point-in-time retention on Workers Free and 30 days on Workers Paid ([D1 Time Travel and backups](https://developers.cloudflare.com/d1/reference/time-travel/)).
2. Record the current D1 bookmark and timestamp. Export the full database to an approved encrypted location outside all worktrees, restrict file permissions, verify the export, and record its checksum. Do not put the export in Git or attach it to a PR. Wrangler captures an automatic backup when applying migrations, but retain the separate pre-change artifact and bookmark.
3. Reconfirm the remote ledger/schema, pending migrations, active Worker version, and write/lease state immediately before the change. Use the corrected `0016` from this candidate.
4. Apply migrations with Wrangler's official mechanism and inspect the ledger after each stage. If a migration fails, keep successful prior migrations and fix forward/reapply only after confirming the failed migration left no partial schema.
5. If Worker publication is interrupted after migrations, contain all access paths and recover forward with a validated candidate while preserving D1 writes. Do not restore an earlier Worker automatically or overwrite newer legitimate operations with an old export.
6. Time Travel restore overwrites the database and cancels in-flight queries. Use it only under an incident decision after capturing current state and planning reconciliation of writes after the restore point; preserve the returned pre-restore bookmark so the restore can be undone if necessary ([restore behavior](https://developers.cloudflare.com/d1/reference/time-travel/)).

## Status and remaining gates

The source changes are limited to the pending `0016` migration's compatibility triggers, one migration-test parser fix, regression tests, a race-safe local token-file reader, and sanitized M4.2/M4.3 evidence. Production D1, Worker deployment, and migration ledger were not changed.

## CodeQL follow-up on the published candidate

CodeQL on remote SHA `70049d2694e343310db914898d4920f7c84b207d` reported one new high-severity alert at `scripts/verify-github-organization.mjs:442`: the CLI checked `.dev.vars` with `lstat` and then reopened it by path, leaving a symlink time-of-check/time-of-use window before reading the GitHub token. This is a confirmed local filesystem race in the authenticated verifier. The minimal fix opens with `O_NOFOLLOW`, checks permissions on that open file descriptor, and reads from the same descriptor; it fails closed where `O_NOFOLLOW` is unavailable. The regression covers private regular files, symlink rejection, and broad permissions. No token value is included in test output.

This security follow-up is outside D1 migration behavior but is within the published baseline's security scope. On the code-fix commit `a537880d283754f9aa0bfb94e5ce090a52583c99`, required `validate` passed ([run](https://github.com/RustKore/RustKore-Dev/actions/runs/46229969527)); the CodeQL workflow passed for Actions and JavaScript/TypeScript ([run](https://github.com/RustKore/RustKore-Dev/actions/runs/46229966306)); and the aggregate CodeQL check passed with **no new alerts** ([check](https://github.com/RustKore/RustKore-Dev/runs/141243444915)). All checks above identify that exact SHA. This evidence supersedes the earlier failing CodeQL result on `70049d2694e343310db914898d4920f7c84b207d`; any documentation-only successor commit still requires its own remote checks.

M4.1's independent review remains a separate pre-merge requirement. The Owner manually confirmed read-only PAT grants for Contents, Metadata, Pull requests and organization Members; this does not independently establish the grants of the secret currently bound in Cloudflare. The deployed Worker bundle SHA remains unknown. Do not interpret this report as a production deployment validation.
