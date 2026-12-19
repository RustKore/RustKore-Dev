# MVP and Desktop reconciliation runbook

See [controlled integration and recovery](maintenance-integration.md) for containment and the 0049 identity mapping.

This is a proposed operating procedure for the candidate changes. It grants no deployment or data access authority. The product repository owns the architecture, Desktop specification and catalog. D1 owns live decisions, task states, evidence and links.

## Preflight

1. Obtain independent review of both repository diffs and the product scope. Record the exact approved commits and catalog digest. Refresh both main revisions and migration lists. Stop on conflicts or unknown IDs.
2. With separate authorization, inventory the actual D1 binding, schema, migration history, C4 revisions, decision visibility and closure evidence, task dependencies, leases, submissions and integrations. Use approved private storage for exports. Match records by verified IDs and revisions. Do not infer identity from titles.
3. Check D1 storage version and recovery window. Record a Time Travel bookmark where supported and obtain an authorized SQL export if required by the recovery plan. Verify recovery in an isolated environment. Follow [Cloudflare recovery guidance](https://developers.cloudflare.com/d1/reference/time-travel/) and [export guidance](https://developers.cloudflare.com/d1/best-practices/import-export-data/). Keep exports private.
4. Arrange authorized containment of affected claims and writes. Coordinate active leases through checkpoint and release. Record any partial work and retain integrated history. Do not force-release or modify permissions.

## Apply after separate authorization

1. Rehearse on an authorized isolated copy with the exact Worker and migrations. Check foreign keys, migration guard failures, query plans, D1 limits and the existing catalog importer. The candidate migrations are 0046, 0047, 0048 and 0049. Never edit a migration already applied in production.
2. Coordinate product and platform publication. The new Worker requires the 0046 schema. Older Workers do not enforce the new release gates even if the additive schema is present. Keep affected claims contained until the new Worker is active and verified across the deployment. A partial rollout cannot release work safely.
3. Apply the guarded C4 migrations only against the expected revisions. On drift, stop and prepare a reviewed forward delta. Preserve history and implementation states. Import the matching product catalog using the authenticated importer and verify a repeat is idempotent.
4. Reconcile decision closure units, task IDs, actual prerequisites and holds through the existing authorized administration flows. Keep administrative preparation separate from software integration. Do not create links from logical planning keys alone. Independent research must not require its own conclusion. Require evidence and the applicable product approval before approving a contract.
5. Verify task eligibility, active lease stop guidance, rejection of blocked submissions, site views and MCP responses. Check the published product revision and hashes, then update the MCP context. Release only individually verified work.
6. Publish approved Discord announcements and public topic links last through the existing publisher. Verify actual message identities and links. Keep private records private. M4 comment synchronization is retired; the formal architecture workflow remains a site-only concern.

## Failure and recovery

Stop at the first mismatch. Record the last successful operation, affected records and current revisions. Keep affected claims contained. Prefer a reviewed forward correction. A previous Worker without release enforcement is an unsafe rollback. A Time Travel restore overwrites the database in place and may discard later writes. It requires explicit authorization, a verified bookmark and a plan for reconciling subsequent changes. Do not restore automatically.

## Post-application checks

Verify migration history, foreign keys and indexes, C4 links and histories, catalog IDs and evidence, decision unit versions, all hard blockers and task dependencies. Check visitor and authenticated views, MCP claim/heartbeat/submit behavior and Discord links without exposing private content. Record each surface as applied and verified only after observing it. Preserve the current security and delivery flags.
