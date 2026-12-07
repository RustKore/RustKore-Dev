# Privacy request runbook

**Status:** P4 procedure for the existing restricted workflow. This is an operational procedure, not a legal opinion or a promise that every provider-side action is available. The Core Team currently has one member who handles requests operationally. The confirmed institutional intake address is `contact@rustkore.dev`; do not record or disclose any personal forwarding address.

## 1. Scope and safeguards

Use this procedure for access/export, correction, Discord unlink, operational closure and approved local treatment requests. Rehearse only with synthetic data. Do not enable `PRIVACY_TREATMENT_ENABLED` in production without separate express operational and legal approval. It is absent or disabled by default. No step authorizes treatment of another person’s data or bypasses the backend feature gate.

The diagnostic inventory is restricted. An export is a candidate and must not be delivered until a human has reviewed third-party information, shared snapshots, administrative content, incidental text, completeness and provider limitations. A treatment plan remains diagnostic until reviewed and explicitly approved. Treatment is never automatic.

## 2. Intake and identity check

1. Receive the request at `contact@rustkore.dev`. Record a minimal case reference, receipt date, request type and response route in a restricted operational record. Do not create a public issue or put case materials in Git, D1 activity, MCP output or general logs.
2. Acknowledge the request and clarify only what is needed. Never request passwords, OAuth tokens, MCP secrets or unnecessary identity documents.
3. Verify identity proportionately against the account or source of truth. Use an authenticated session where possible. For a lost-account request, use a reasonable account-linked check or ask the provider for correction; a claimed GitHub/Discord identity alone is insufficient.
4. The single operator handles ordinary cases and records their own actions. No permanent second reviewer exists. Seek case-specific advice only for disputed identity, unclear legal exceptions, third-party conflicts, privileged-account continuity or unsupported provider/backup actions. Routine requests do not require an unavailable independent reviewer.

## 3. Inventory and candidate export

1. In an approved local or operational environment, use the P1 restricted inventory for the identified collaborator. Do not query unrelated accounts or broadly scan D1.
2. Inspect direct and indirect references: sessions, credentials, agents, reservations, tasks, submissions, reviews, integrations, activity, recognition, architecture, roadmap/workspace records, snapshots and Discord identity/audit records.
3. For access requests, use the P1 versioned JSON candidate export. It excludes raw secrets, credential hashes, cookies and OAuth state/verifiers. Human review must still remove or withhold private third-party/shared and restricted administrative content, assess incidental content and confirm coverage before delivery. Explain material omissions; never call an unrevised candidate a completed access response.
4. For corrections, identify the source of truth: GitHub profile, Discord profile or RustKore-managed record. Correct at the source where appropriate. Do not create editable identity fields that bypass authentication. For technical history, assess a correction note, restriction or selective treatment without falsifying provenance.

## 4. Operational closure and Discord unlink

1. If requested or needed before treatment, verify authority and use the P3.1 operational closure workflow. It blocks new operations, invalidates sessions and credentials, releases incompatible reservations and invalidates pending authentication/link flows while preserving technical history. Verify the result with P1 diagnostics.
2. Closure is reversible before treatment. Reactivation requires fresh authentication; revoked credentials are not restored.
3. Discord unlink is distinct. Verify the account, remove its active external identity and verify that none remains. A minimal linked/unlinked audit event may remain. Do not claim provider copies, logs or historical incidental mentions were erased.

## 5. Plan, approval and treatment

1. Generate the P3.2 diagnostic plan only after operational closure. Review the exact affected row set, fingerprint, closure cycle, categories, dependencies, shared/third-party content, provider actions, retention reasons and unresolved items.
2. Approve only the exact current plan and closure cycle after recording the requester’s explicit instruction and the operator’s decision. Unresolved or human-retention-review items remain protected.
3. The backend rejects treatment unless `PRIVACY_TREATMENT_ENABLED` is explicitly `true` in that environment. This revision does not enable production. Check the actual deployed setting before any attempt. If disabled, explain that treatment cannot execute there; never substitute direct SQL.
4. In an expressly approved and enabled environment, execute through the protected administrative workflow. It validates and mutates atomically; stale approvals are rejected. Do not run raw DELETE statements or treat a plan as an apply command.
5. On rejection or failure, verify that no destructive changes occurred, preserve state and do not retry using a stale approval.

## 6. Verify and respond

Use restricted inventory and verification after action. Confirm access is blocked as intended, sessions/credentials and incompatible reservations are absent, planned local identities are removed, technical history and foreign keys remain intact, and unresolved text/provider copies are recorded without copying their contents into case notes. Confirm no other collaborator was affected.

Respond through the verified route with completed actions, remaining data categories and reasons, public/provider limitations and any next step. Store only minimum evidence of the request, decision, action, verification and response in a restricted record. Do not put snapshots, secrets, fingerprints or unnecessary personal data in logs or reports.

## 7. Retention and restore

Proposed review points, not automatic deletion: review security evidence after 180 days and minimum privacy-request evidence after 12 months, with restricted access. Adopt these only after controller approval. Retain evidence only while necessary and lawful. The operator reports no manual/external D1 backup. D1 Time Travel is a provider-managed seven-day recovery window. After restore, isolate first, identify treatments completed after the restore point, reconcile approved suppressions, verify identities/credentials and referential integrity, then reopen only after validation. Do not claim provider copies or recovery points were erased without evidence.

## 8. Checklist

- [ ] Request and identity checked proportionately.
- [ ] Scoped inventory and candidate export reviewed as applicable.
- [ ] Third-party, shared, incidental and administrative content assessed.
- [ ] Source-of-truth corrections and provider actions identified.
- [ ] Operational closure and Discord unlink kept distinct from treatment.
- [ ] Exact current plan and closure cycle reviewed; unresolved items protected.
- [ ] Treatment gate checked; no production enablement made.
- [ ] Post-action state and referential integrity verified.
- [ ] Remaining data, provider limits and response recorded minimally.
