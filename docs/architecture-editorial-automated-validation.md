# Automated editorial validation

The editorial queue records automated source validation separately from human
editorial review and from formal architectural approval.

`POST /api/architecture/editorial-review/automated-validate` is restricted to
accounts authorized to review and requires an authenticated write session, an
authorization reference, the exact proposal hashes, and a unique operation ID.
It records the authenticated operator, validator ID and policy version, source
revision and hash, proposal hash, per-item result, and hashed validation
evidence. Repeating an identical operation is idempotent; reusing its ID with a
different payload conflicts.

The current validator checks that the proposal matches each current canonical
source field, the reviewed English translation is current, Discord text does not
add unsupported material, mapped alternatives match the official alternatives
in order, and no unverified horizon, formal-unit summary, rationale, or evidence
is added. These checks establish source fidelity only. They do not establish
that independently stored Portuguese and English texts mean the same thing.

Therefore automated source validation alone does not approve a proposal. A
current explicit bilingual semantic-equivalence attestation is required for a
`validated` result. No such attestation is currently read or written by this
endpoint; proposals without one remain `requires_human`. The validator does not
change proposal review state, official records, formal units, contracts,
visibility, question state, publication copies, or Discord. Human review and
application continue through the existing authorized workflow.

A read-only production query on 2026-12-21 found 53 public queue proposals and
53 public records, all proposals still pending. The canonical English
translation table had no current-revision row for any of the 53 records. This
means the current database cannot establish the bilingual pair needed by the
validator; the endpoint correctly returns `requires_human` until canonical
English source content and an explicit equivalence attestation exist. The query
performed no writes.

An approval or closure of an architectural decision is outside editorial
validation and cannot be produced by this endpoint.
