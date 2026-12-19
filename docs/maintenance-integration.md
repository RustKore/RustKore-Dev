# Controlled integration and recovery

This procedure is a proposal for a separately authorized production operation. It does not authorize deployment, database changes, task release or Discord publication. See the [integration runbook](mvp-integration-runbook.md) for the baseline and governance.

## Writer inventory and containment boundary

| Writer | Required treatment |
| --- | --- |
| MCP /mcp | Stop claim, heartbeat, release, submit and review traffic. Notify agents to checkpoint and stop polling. |
| HTTP /api and /admin | Suspend mutations, including administrative task, decision, catalog, privacy, account and release operations. Include login, OAuth callbacks and logout, which can write through GET or POST. |
| GitHub and Discord integrations | Suspend inbound webhooks, internal comment endpoints, gateway requests and external publishers. Drain requests and checkpoint outbox items before the cutover. |
| Scheduled Worker | Pause cron delivery and drain active scheduled invocations. It writes cleanup records and can send Discord messages or poll GitHub. |
| Gateway and external operators | Stop gateway processing and standalone publishing jobs. Coordinate all direct D1 writers, migration runners, deployment pipelines and manual administration. |

The database guard covers INSERT, UPDATE and DELETE on the application tables, including tables used by the previous Worker. It also catches statements prepared before activation when they execute afterward. It does not prevent DDL by a privileged database operator, a writer with direct access to the guard table, or external effects already in flight. Exclusive operator control, ingress suspension, external sender suspension and confirmed drain are mandatory. A running Worker may already have read an outbox item before the guard was installed. Do not proceed if its external effect cannot be accounted for. Do not revoke credentials indiscriminately.

## Preparation and cutover

1. Obtain explicit approval of the exact commits, operator, maintenance interval and recovery authority. Inspect the deployed versions, migration history, live writers and deployment integrations. Confirm there is no automatic deploy on push or merge outside the approved sequence. Record configuration without secrets.
2. Coordinate active leases and submissions. Checkpoint work and record pending external operations with their correlation identifiers. Stop admission and external senders using the platform's authorized operational controls. Verify drain and reconcile uncertain sends. An expired lease is not active work. Preserve submissions and integrated history.
3. Record a private backup and Time Travel bookmark where supported. Verify retention, storage generation, recovery permissions and an isolated restore. Capture the actual schema and row counts. Never place exports or secrets in Git.
4. Activate the temporary guard using the reviewed operator adapter for `scripts/maintenance-window.ts`. Its single D1 batch installs triggers on the complete application table inventory. Verify coverage and rejection of old-Worker writes. Do not expose these functions as HTTP or MCP endpoints. Exclude D1 system tables only. Verify the adapter's batch atomicity and request limits in an authorized isolated environment before production use.
5. Apply 0046–0049 in order through the exclusive operator while the guard remains active. Record each migration in the same protected batch as its statements. New tables must be guarded in that batch. Do not modify applied migrations. Install the candidate Worker only after its schema is available, with traffic and external senders still suspended. Verify all serving versions and prevent old versions from receiving traffic.
6. Reconcile reviewed identity mappings, exact closure revisions, task dependencies and the catalog. Use `reconcileIdentities`, `reconcileReleasePlan` and `approveReviewedUnits` only with independently reviewed inputs. The latter approves only explicitly evidenced units. D14 permits YAML format only. Preserve existing UUIDs and discussions. Unknown task bindings and visibility require review. No research task may depend on its own conclusion.
7. Verify foreign keys, counts, history, C4, catalog digest, task eligibility, Worker behavior and MCP context. Test rejected claims, renewals and submissions against incompatible work. Confirm no active old Worker can bypass the new gates. With separate approval, remove the guard atomically, then resume writers in stages. Verify each stage before proceeding. Release work only under the approved operational procedure.

## Recovery

Stop on any mismatch. Keep ingress and external senders suspended and verify the guard before every recovery action. Record completed batches and external effects. Retry only idempotent reviewed reconciliation or use a reviewed forward correction. A failed D1 batch rolls back its permit and writes. Do not roll back to an unguarded older Worker. Time Travel overwrites the database in place and may discard later writes. Restoration requires separate authorization, a verified bookmark and reconciliation of subsequent records and external effects. Restore in isolation first where possible. Validate schema, foreign keys, migrations, histories, task eligibility and MCP before reopening traffic.

## Evidence and limits

`npx vitest run test/maintenance-rehearsal.spec.ts` exercises a local D1 upgrade with synthetic preexisting records, frozen writes, identity and release reconciliation, idempotence, rollback and release. `node scripts/rehearse-local-backup.mjs` exports and imports a separate local D1 database and checks data, migrations, triggers and foreign keys. These exercises do not establish production Time Travel recovery, external ingress suspension, drain, or REST adapter behavior. Those remain operational prerequisites.

Discord announcements and public links follow verified application and separate approval. Reuse verified existing links, check destination and message identity, and avoid publishing private decisions. The formal site workflow remains independent; M4 comment synchronization is retired and absent from the active runtime.

The catalog importer is exercised with 278 entries and a replay check by
`npx vitest run test/index.spec.ts -t "rehearses catalog classification import"`.
For an exact cross-repository rehearsal, temporarily place the reviewed product
catalog at `test/fixtures/roadmap-rehearsal-local.json` and remove it after the
test. The file must remain untracked. Without it the test uses a derived
fixture. Compare the imported fields and retain the previous import history.
