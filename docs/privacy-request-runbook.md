# Privacy request handling runbook (proposed; not yet operational)

**Status:** proposed operating procedure, not yet a demonstrated end-to-end service. The operator confirms that `contact@rustkore.dev` receives messages forwarded to the operator's personal email. The Core Team currently has one member, who accepts operational responsibility for intake. This assignment does not identify the legal controller or establish a legal contact role. The application still lacks a complete access-delivery, correction and erasure workflow.

## 1. Readiness gate

Before representing that requests can be fulfilled, the project operator must:

- Name the legal data controller and assign an accountable privacy contact.
- Keep the confirmed contact route monitored and document who has operational responsibility. There is currently one Core Team handler and no confirmed backup or second reviewer; do not imply otherwise.
- Approve a secure request intake and case-record location, with least-privilege access and an audit trail.
- Define applicable response/retention deadlines with qualified counsel and the current law and Discord rules. Do not invent or copy a deadline without determining applicability.
- Confirm production D1, Cloudflare observability, GitHub, Discord and backup access/retention procedures.
- Rehearse this runbook on synthetic data; no production deletion or migration is part of the rehearsal.

Requests may be sent to `contact@rustkore.dev`; the current Core Team member receives them through forwarding. Receipt is confirmed, but the current implementation and this proposed runbook do not yet establish that every request can be completed. Publication of the definitive Privacy Policy remains blocked while the legal controller, applicable duties and effective fulfillment process are unresolved.

## 2. Intake and case logging

1. Assign a unique case ID. Record received time, requester contact, requested rights/actions, affected account identifiers supplied by the requester, and applicable jurisdiction. Keep case notes separate from the application database.
2. Acknowledge receipt through the verified return channel. Do not ask for passwords, OAuth tokens, MCP credentials, full payment data, or unnecessary identity documents.
3. Explain the scope of the request and ask only for information needed to locate the correct record. If identity is uncertain, use a proportionate verification step tied to the account (for example, confirmation through the already authenticated account). Do not send a response to a GitHub or Discord identity solely because a requester names it.
4. Restrict case material to the assigned handler. Record each access, decision, action, external request and completion evidence in an approved case record. Do not call a single-operator record tamper-evident or independently reviewed. Do not put secrets or unnecessary personal data into issue trackers, public repository commits, MCP task results or general application logs.
5. Determine the controller, processor/provider roles, jurisdiction, request type, legal basis, applicable exception/retention duties and due date with the accountable operator/counsel. Notify the requester of any clarification or lawful limitation and its reason.

## 3. Locate and classify records

Use read-only queries and provider consoles first. Export a case-scoped inventory and record the query/operator, time, environment and record counts. Do not run a broad delete or cascade.

| Record class | Source/evidence to inspect | Notes for a request |
|---|---|---|
| GitHub identity and public profile | `collaborators` (GitHub ID/login/name/avatar fields); GitHub profile and public repository data | Distinguish RustKore copies from data controlled by GitHub and from public repository history. |
| Sessions and authorization | `web_sessions`, `oauth_states`, cookies; OAuth provider settings | Logout deletes the current web session; source does not establish deletion of all session/audit rows or provider records. |
| MCP credentials and agents | `tokens` hashes/scope/expiry/revocation/use fields; `agents`; issued raw credentials exist only at issuance and may also exist in clients under their control | Revoke active credentials when authorized. Revocation is not erasure and can release active reservations/create activity records. Never retrieve or copy raw tokens into the case. |
| Tasks, submissions, reviews, integrations | `tasks`, `submissions`, `reviews`, `integrations`, dependencies and foreign keys | Preserve repository-integrity and contribution provenance. Assess correction, de-identification or restricted display separately; do not delete a task/account as an unreviewed cascade. |
| Activity and recognition | `activity`, `collaborator_recognitions`, public APIs | Includes derived and audit history, sometimes with actor IDs and event details. Determine whether correction, minimization or restriction is possible without corrupting project history. |
| Discord linked identity | `external_identities`; `account_identity_audit`; transient `discord_link_flows` | Existing unlink removes the active linked profile and writes a linked/unlinked audit event. Check current Discord API requirements before retaining or erasing API data. A request to unlink is not equivalent to deleting all RustKore records. |
| Architecture and discussions | `architecture_*` tables and visibility/history rules | Check public/private visibility, comments, evidence links, author references and revision history. Avoid exposing private drafts while investigating. |
| Roadmap and derived records | `roadmap_*`, aggregates, caches and generated catalogs | Identify links and aggregates derived from the requester; invalidate/rebuild caches after an approved correction/erasure where applicable. |
| Logs, traces, backups and exports | Cloudflare observability settings and consoles; provider exports/backups; local operational exports | Repository configuration samples/disables some Workers logs but does not specify external retention, backups, exports or restoration behavior. Obtain provider/operator evidence and record separate action/exception. |
| GitHub/Discord/provider copies | Provider dashboards/API and submitted content | The project cannot represent that deleting its own record deletes provider data, public forks, caches or other users' copies. Route provider-specific requests as appropriate and tell the requester the scope. |

## 4. Decision and execution controls

1. Prepare a record-by-record action plan: access copy, correction source of truth, unlink, credential revocation, restriction, deletion, justified retention, provider request, and backup/log treatment. Note dependencies, foreign keys and public-history effects.
2. For any material or destructive action, obtain review by an independent, authorized person outside the current one-member Core Team. If no such reviewer is available, defer the action, preserve state, document the limitation and tell the requester that review is pending. Do not treat the requester handler's own review as independent approval.
3. Use existing supported functions only after the exact account and side effects are confirmed. Currently, supported actions include session logout, token revocation/rotation, administrator suspension and Discord unlinking; none is a general account-erasure workflow.
4. Do not use direct SQL deletion, add a cascade, modify migrations, delete repository history, or alter Discord messages as part of this runbook without a separately approved change and tested rollback/restore plan.
5. For Discord API data, identify the data, source, permitted purpose and every copy/recipient. Apply the current Discord Developer Terms/Policy requirements for access, purpose limitation, disclosure, deletion and service-provider transfers. If data has been sent to a provider, document the provider and approved deletion request/confirmation. Never send Discord message content to AI services as part of this workflow.
6. For backups and immutable logs, identify actual copies, provider controls, expiry/rotation and restoration behavior. If immediate selective deletion is not supported, obtain counsel/operator approval for the exact restriction and eventual expiry process; ensure a restore cannot silently reintroduce a completed deletion. Do not promise deletion from a backup until verified.
7. After action, run scoped read-only checks and verify access behavior. Record before/after identifiers/counts, query or provider receipt, independent review where required, exceptions and any remaining retained data. Avoid storing the deleted content itself in the evidence log.
8. Respond through the verified channel with the outcome, scope, any retained record categories and reason, provider limitations, and available escalation/authority route. Record sent time and response evidence without unnecessary content.
9. Close only after required independent review has checked the evidence and scheduled any follow-up. If no reviewer is available, keep the case open and report the limitation. Keep the case file only under an approved case-retention schedule.

## 5. Evidence checklist

- [ ] Request identity was proportionately verified.
- [ ] Controller, jurisdiction, applicable right, legal basis/exception and deadline were reviewed.
- [ ] Data inventory covers D1, public records, OAuth/session and credentials, Discord, derived records, logs, backups, exports and relevant providers.
- [ ] Integrity/dependency and public-history impacts were assessed.
- [ ] Independent review exists for material or destructive actions; if no reviewer is available, the action remains deferred and the requester is informed.
- [ ] Every performed change has an actor, timestamp, scope, result and verification record.
- [ ] Discord-specific source, destination, recipients and deletion requirements were checked.
- [ ] Backup restoration and provider copies are accounted for or explicitly recorded as unresolved.
- [ ] Requester response and any escalation were documented.
- [ ] No credentials or unnecessary personal data were copied into repository history or public systems.

## 6. Current implementation boundary

This procedure is not connected to a case-management system, backup reconciliation tool or complete account erasure API. PR #28 proposes local diagnostic and candidate-export capabilities, but does not provide secure delivery of an approved export and has not yet been integrated. PR #29 proposes operational account closure only; it does not erase or anonymize personal data and remains a separate, stacked Draft PR. The current main branch has no user-facing account deletion route. The single current handler must not claim a second reviewer or backup operator. Do not tell users that a request has been completed until the applicable process is approved, executable and verified.
