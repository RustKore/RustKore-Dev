# Architecture specification traceability

The reconciliation package is a preparation artifact, not an approval or an update to an official decision. `integrations/discord/architecture-spec-traceability.json` binds each public Dxx to the exact specification paragraphs reviewed for the `RK-MVP-2026-12-15-r1.2` / v0.8.0 baseline. Each paragraph is stored as a SHA-256 selector, with explicit versus contextual relationship recorded per reference.

## Check for source drift

Run from this repository with a clean checkout of the RustKore client repository:

```sh
npm run architecture:spec-drift -- --client-root /path/to/RustKore
```

The check reports only Dxx entries whose mapped paragraphs changed, disappeared, or changed occurrence count. A new source commit by itself does not flag all questions. Unmapped paragraphs are not attributed automatically; a changed specification still requires a human to decide whether new references should be added. The JSON output is available with `--json`.

Exit codes: `0` means no mapped paragraph drift; `1` means invalid input/manifest; `2` means one or more Dxx records need review. A drift result is a review signal only. It does not alter an official record, approve editorial content, change a decision state, create an outbox event, or publish to Discord.

## Updating the trace

When the client specification changes, the responsible reviewer must:

1. Inspect the changed source paragraphs at the client repository commit and note the source version, commit and observed content.
2. Identify only the Dxx records substantively affected by those paragraphs. Do not map every question to the document-wide digest.
3. Add or revise exact paragraph selectors for those records. Mark a reference `explicit` only when the source itself names the Dxx; otherwise use `contextual` and explain the relationship in the question review package.
4. Prepare corresponding official-record and Discord-copy changes for human review. Do not approve decisions or editorial copies automatically because a selector changed.
5. Update the manifest baseline only after a real authorized reviewer has reviewed the new source and its affected Dxx entries. Record the actual reviewer and source revision through the official editorial workflow.

The manifest currently covers all 53 public questions with 139 source references. It excludes the four private drafts. It is intentionally scoped to reviewed paragraphs, so unrelated edits to the MVP specification do not create indiscriminate review alerts. Reviewers must still inspect unreferenced changed paragraphs for newly relevant mappings.

## Approval and publication boundary

Preparing a draft, changing a selector, or running the drift check is not an approval. A real authorized reviewer must approve each editorial copy through RustKore-DEV. Any official record update must use its canonical review and history mechanism. Discord changes must then flow through the existing approval, outbox, association and publisher paths; no direct SQL writes or topic recreation are part of this process.

The editorial audit keeps the authenticated account that performed an operation separate from the preparation origin, the human reviewer, and the account that applies an approved proposal. Versioned-package preparation is recorded as a package declaration, with its digest; this records what the package says about its origin and does not independently attest who or what produced it. An authenticated browser session is recorded as such and does not claim whether a human or a tool initiated the interaction.

The provenance migration is additive. It does not rewrite or backfill prior history. Events without provenance remain explicitly unannotated; existing batch import metadata and original event rows are preserved. New review and application events retain the authenticated account, action role, operation ID, proposal/source revisions and hashes, and authorization reference. No account may be represented as having personally reviewed content unless that authenticated account actually performed the review. Delegated review remains unsupported and must not be simulated through another person’s session.
