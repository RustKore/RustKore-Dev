# Automated editorial validation and delegated approval

The editorial workflow keeps deterministic verification, grounded semantic
assessment, authorized editorial approval, application, and formal architectural
approval as separate operations.

## Deterministic verification

`POST /api/architecture/editorial-review/automated-validate` remains the
source-exact validator introduced by migration 0059. It checks hashes, current
source revisions, exact text correspondence, alternative mappings, and whether
the proposal introduces unsupported summaries. It does not infer meaning and
does not approve content. Existing operation rows and results are immutable and
remain available as historical evidence.

## Grounded semantic assessment

`POST /api/architecture/editorial-review/semantic-assess` records an evaluation
for exact proposal hashes. Each item must include `sourceBundleSha256`, the
`currentSourceBundleSha256` returned by the review queue for the exact source
snapshot the evaluator inspected. The endpoint compares it with the current
public source and stored English translation; a mismatch is recorded as a
conflict and cannot become eligible for approval. The accepted item is bound to
that source revision, source hash, and source-bundle hash. The operation records
the authenticated operator, authorization reference, policy version, evaluator
identity, tool/model labels, assessment classifications, cited source revisions
and hashes, findings, and their digest.

Evaluator and model labels supplied by the authenticated operator are explicitly
marked `operator_asserted`; they are not treated as independently verified
identities. The result is marked as a semantic assessment, not as deterministic
proof or human review. A proposal may be assessed without an earlier canonical
English translation. The assessment itself must still evaluate the proposed
PT-BR and EN pair against cited official material.

An item becomes `ready_for_editorial_approval` only when the recorded assessment
finds the pair equivalent, the proposal faithful to sources, the Discord copy
consistent, and no human-review reason. Otherwise it is `requires_human`.
Changed proposal/source/translation hashes result in `conflict`. The translation
snapshot is checked transactionally when approval is recorded and again when an
authorized automated approval is applied, so English-only edits cannot reuse a
stale assessment. Assessments never change the proposal review state or official
records.

## Explicit delegated approval

`POST /api/architecture/editorial-review/authorized-automated-approve` requires
the maintainer capability, a fresh authenticated write session, the semantic
assessment operation ID, and exact item hashes. The authenticated maintainer
request itself is the scoped authorization: it binds the operator, one operation,
the selected D-IDs, proposal hashes, assessment, and policy. The text
`authorizationReference` is audit context only; it grants no authority and its
reuse cannot bypass authentication, capability checks, or the per-operation
payload binding. The server rechecks proposal state, current public source
revision and hash, the exact evaluated translation snapshot, and the
maintainer's active session in the same transaction that records approval. The
application transaction rechecks those conditions before changing official
editorial fields.

The authenticated account remains the recorded authorizer. The proposal and
audit trail identify the method as `authorized_automation`; they do not claim a
human reviewer performed the semantic assessment. The delegated approval is
separate from both the evaluator's assessment and application to official
records. Application still requires the existing maintainer action and writes
through the established transaction/outbox path. No delegated approval changes
formal units, contracts, visibility, or question state, and it cannot publish
directly to Discord.

Operation IDs are idempotent and bound to their payload hashes. Reusing an ID
with different content conflicts. A proposal or source edit invalidates the
assessment for approval because its exact hashes/revision no longer match.

## Human intervention

Human review remains required for conflicting sources, uncertainty, scope
changes, unresolved architectural judgment, or any assessment that cannot
faithfully represent the official record. Editorial automation cannot approve
decision units, contracts, or the architectural question itself.

Migration `0060_editorial_semantic_assessment_and_delegated_approval.sql` adds
append-only assessment and approval-operation records. Earlier validation
operations and proposal history are not rewritten. No production migration or
deployment is part of this change.
