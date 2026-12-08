# Security baseline reconciliation

This file records the migration and policy decisions needed to operate the consolidated M1–M3 baseline. It is not a deployment authorization.

## Reconciliation map

| Guarantee | Source | Consolidated implementation | Regression coverage |
| --- | --- | --- | --- |
| Organization and repository identity; capability intersection; OAuth and host protections | Organization/domain baseline | Existing centralized GitHub capability and host validation paths | Organization membership, owner, capability, canonical/legacy host tests |
| Atomic agent claim; no lease extension on repeated claim; integration-gated dependencies; PR target and revision integrity | M1 | `claim_task`, submission validation, migration 0015 trigger | Claim concurrency, lease stability, dependencies, URL/revision and target tests |
| Credential expiry, rotation, last-use tracking, revocation and suspension; per-collaborator cap; bounded leases; admin lease controls | M2 | Migration 0016 and credential/reservation paths in `src/index.ts` | Credential lifecycle, shared-agent cap, bounded heartbeat, admin release and suspension tests |
| Early request/rate protections, bounded input, heartbeat efficiency, query and cache protections, upstream resilience | M3 | `handleFetch`, MCP admission, collaborator-keyed rate buckets, bounded caches and upstream validation paths in `src/index.ts`; no M3 schema migration | Adversarial admission/error tests, no-op heartbeat and dashboard coalescing tests, 1/10/50/100/500 local workload profiles and independent claim bursts |

## Credential policy

New credentials receive a configurable expiration. Defaults are 90 days for `collaborate`, 30 days for `review`, `maintain`, and `release`, and 7 days for `admin`. The shorter privileged windows reduce the impact of misplaced high-authority tokens; ordinary agent credentials receive a longer working window. Overrides are bounded to one hour through one year.

Migration 0016 preserves token hashes, scope, revocation state, and active reservations. Existing active credentials receive a transition window starting when the migration is applied: 90 days for collaboration scope, 30 days for review/maintain/release, and 7 days for admin. Already revoked tokens remain revoked. Existing sessions are untouched. Credential rotation revokes the prior token and inserts a replacement for the same agent and scope in one D1 batch, so an authorized live reservation continues under that agent. Revoke and suspension release affected reservations; suspension also revokes every active credential and deletes web sessions. Restoring an account does not restore tokens.

Last-use timestamps are updated at most once per token per 15 minutes per Worker isolate. The in-memory write gate is bounded to 10,000 entries; the SQL update remains conditional on the credential still being active and unexpired. Authentication itself performs one indexed token lookup. A missed best-effort timestamp update does not affect authorization.

## Reservation policy

Each collaborator account may hold one active reservation at a time by default, for new and established accounts alike. `MAX_RESERVATIONS_PER_COLLABORATOR` can raise it, from one to 25. The limit applies across that collaborator’s agents; the database claim statement checks it atomically. Different collaborators remain independent. One active reservation per agent and idempotent repeated claims remain enforced.

Default maximum lifetime from initial claim is one day for `small`, three days for `medium` and unassessed, fourteen days for `large`, and twenty-one days for `extra_large`. Configurable values are bounded to one hour through 90 days. The ordinary heartbeat duration remains ten minutes by default and cannot cross the maximum lifetime. Maintainers and Owners may extend the maximum in a reasoned administrative action by one hour to thirty days per request. Extension is audited. Heartbeat is a communication signal, not proof of progress.

## Migration and rollback procedure

Migration 0014 is deployed and immutable. Apply only forward migrations 0015 and 0016 after verifying the production migration ledger and taking the normal D1 backup. Test both against a production-schema clone and a clean local database first. Do not edit applied migration files.

The Worker code depends on the new columns and triggers. After 0016, schema compatibility alone does not authorize restoration of an earlier Worker: legacy triggers constrain selected writes but cannot make old authentication reject expired credentials or apply current organization permissions. Keep the forward schema and recover with a security-equivalent version proven against the actual bundle and configuration; the unknown-source deployed bundle is not such a version. If a migration fails, confirm the ledger and schema before retrying. Do not manually drop or rewrite production objects. This repository contains no automatic destructive rollback migration. See the [M4.4.1 runbook](m4-4-1-publication-runbook.md).

Production migration, deployment, OAuth configuration, and credential changes remain pending separate authorization and operational verification.

The endpoint statement inventory, local workload measurements, Cloudflare limits and measurement limitations are recorded in [the M3 cost inventory](m3-cost-inventory.md). It explicitly distinguishes local measurements from production capacity evidence.

## M4.1 continuation notes

The candidate restores the native IP-keyed rate limit to 120 requests per 60 seconds and keeps admission before authentication. A corrected virtual-clock fixture uses the active 120/600-second defaults and 65 active agents plus 65 idle pollers sharing one IP; early poll saturation returns 429 before D1, but compliant retries renew leases before expiry. The prior 120/180-second fixture and direct lease timestamp edits did not establish a default failure. Since 180 seconds is a permitted but incompatible override for H=120, the Worker now clamps short durations to a floor that leaves one native retry plus 30 seconds of schedule margin. This remains bounded local peak evidence, not a guarantee under sustained saturation or a Cloudflare global counter measurement.

Wrangler Workers Logs remain enabled with 5% head sampling and traces disabled. Query-string redaction is enabled, but invocation logs are disabled because Cloudflare documents automatic request-header capture and the Wrangler schema has no matching sensitive-header redaction option. Sanitized application logs contain only method, pathname, status, duration, and coarse error category/name. Neither observability stream replaces the persistent D1 administrative audit records.

## M4.2 follow-up

- Validate the production GitHub API endpoints used by direct team-membership checks against a real organization and repository, read-only where possible.
- Confirm returned membership fields (`id`, `login`, `inherited`, and role/state fields) against the API version in use and fail-closed behavior for missing or changed fields.
- Measure pagination cost and behavior at realistic team sizes, including page boundaries, renamed users, and partial API failures; record request count and latency without changing authorization policy absent evidence.
