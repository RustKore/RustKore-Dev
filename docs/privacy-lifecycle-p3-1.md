# P3.1 — Safe account lifecycle

This change depends on the P1 foundation in PR #28 (`a780d0881308a16e6a1dcd9a284723adea25d825`) and is intended to be reviewed as a stacked PR based on that branch. It does not include or alter PR #27.

## Operational model

`collaborators.operationally_closed_at` is a nullable operational marker, separate from administrative `suspended_at`. A non-null value blocks web and MCP authentication and is rechecked by guarded writes. It does not mean that personal data has been deleted, anonymized, or erased from provider systems.

```text
ACTIVE ── guarded administrative operation ──> OPERATIONALLY CLOSED
   ▲                                               │
   └── guarded recovery by a different admin ──────┘

Administrative suspension remains a separate control.
Neither operational state removes technical history or linked Discord identity.
```

The admin-only `POST /api/admin/collaborators/:id/operational-closure` operation commits the state change, audit event, MCP token revocation, web-session invalidation, pending Discord-link-flow cancellation, and active reservation release in one D1 batch. D1 batch transaction semantics ensure that an SQL failure rolls the batch back. Closed accounts with a live admin-scoped credential are rejected for human review; the organization role of the target and the availability of another GitHub organization owner must also be checked operationally before authorizing closure.

`POST /api/admin/collaborators/:id/operational-reopen` clears only the operational marker and writes an audit event. It does not restore sessions, tokens, reservations, or cancelled OAuth flows. The account must authenticate again; credentials are newly issued through existing flows.

The account's Discord identity and technical records remain linked and intact. Pending Discord flows are cancelled and their transient verifier/profile values are cleared. A Discord unlink remains a separate operation. GitHub OAuth states are intentionally not associated with a collaborator before provider callback; a callback identifying a closed or suspended account consumes its state and cannot create a session. An already-running callback also has a lifecycle condition at the final session insertion.

## Verification and recovery

Before authorizing closure, verify through the P1 local diagnostic tooling and trusted GitHub organization administration that another owner/administrator is available. The application cannot reliably determine who is the last organization administrator from its local D1 data. Do not close an account with an active admin-scoped credential; investigate the credential and administrative continuity first.

After closure, verify in the restricted local inventory that the lifecycle marker is set, no active sessions or tokens remain, no active reservations remain for the account's agents, Discord flows are cancelled, and technical history is preserved. Review the closure audit event. Do not use this operation as an account-erasure procedure.

If an operation is interrupted by a database error, D1 batch atomicity means the state change and dependent writes either all commit or none do. Check the marker and audit event before retrying. The closure endpoint is idempotent after a successful operation. If recovery is authorized before any later privacy treatment, a different administrator may reopen the operational state; fresh authentication is required and revoked credentials are never restored.

## Scope limits and outstanding decisions

- No personal data, linked identity, historical contribution, task, submission, review, integration, or architecture record is deleted or anonymized.
- OAuth state created before GitHub identifies the collaborator cannot be selectively revoked at closure time. It remains short-lived; the callback consumes it and refuses session issuance after identifying a closed account. Its provider code is not retained by RustKore.
- Local D1 atomicity does not prove production behavior or resolve external GitHub/Discord organization roles. Production operational review and legal approval remain required.
- Retention, controller identity, legal bases, deletion exceptions, backup/log handling, and privacy-request service levels remain human/legal decisions.
- The migration is local/test-only until separately approved. No remote migration or deployment was performed.

P2 remains technically audited: the existing Discord unlink flow did not show a demonstrated need for code changes. Production confirmation, audit/log and backup retention, and legal decisions remain open.
