# Consolidated architecture editorial review

The architecture editorial queue is part of the existing authenticated architecture administration surface. It is a review and application workflow; it is not an architectural decision workflow.

## Lifecycle

1. An authorized maintainer imports the versioned, public-only semantic package. Import is resumable and idempotent. Each proposal records its package identity, source revision and hash, proposal hash, and automated or human preparation label. Import creates pending proposals only.
2. Authorized reviewers compare the current PT-BR and EN official record, the proposed bilingual record, and the English Discord copy. They can edit a proposal, select items individually or in a batch, and approve, reject, or request changes. Each result is audited per proposal with the authenticated server-side reviewer identity, timestamp, content hash, authorization reference, rationale, and shared batch operation ID.
3. A maintainer applies editorially approved proposals. The application transaction writes the official translations and permitted public editorial fields, preserves the formal question state, visibility, decision units and contracts, writes history, and enqueues an update through the existing Discord outbox. The existing publisher updates the associated topic; it does not create a parallel publisher or synchronize discussion replies.
4. Publication status is read from the existing outbox. Transient Discord failures remain recoverable through the established retry and reconciliation path.

## Integrity and privacy

- Reviewer identity is derived from the authenticated server context. Client-supplied reviewer IDs are ignored.
- Review and maintenance permissions remain separate. A reviewer may approve editorial content; only a maintainer may apply it.
- Source and proposal hashes plus expected revisions guard against stale and concurrent changes. Editing a reviewed proposal returns it to pending review.
- Batch operations produce an individual success, conflict, or failure result and append an audit entry for every affected proposal. Repeated operation IDs are idempotent.
- Public visibility is checked during import and again before application. The queue query excludes non-public records. The importer does not contain private draft payloads.
- Editorial approval does not approve decision units or contracts, change visibility, or close/reopen a question.
- Existing Discord topic IDs, first-message IDs, replies, and entity associations are retained. No comments are copied between platforms.

## Prepared package and local validation

The public package is generated from `docs/architecture-question-semantic-review-2026-12-20.md` by `npm run architecture:editorial-pack:build`. The generator validates the public canonical-ID set and omits the four private drafts. A changed source document changes the package digest; proposals whose source snapshot no longer matches are marked stale and require reconciliation before approval.

Use `node --test scripts/architecture-editorial-review-pack.test.mjs` for package checks and the normal Worker/D1, Node, browser, lint, typecheck, and migration suites for the application. Production import, review, application, migrations, and Discord publication are separate operational steps and are not performed by the package build.
