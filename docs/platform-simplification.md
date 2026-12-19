# Platform and community operating model

The current platform boundary and Discord publishing contract are documented in [the Discord operating model](discord-operating-model.md).

RustKore-DEV remains authoritative for tasks, reservations, task lifecycle, architectural records, formal review, approvals, and intervention records. GitHub remains authoritative for issues, pull requests, reviews, CI, commits, and releases. Discord carries public information and independent community discussion only.

The formal architecture workflow on RustKore-DEV remains preserved separately from Discord. Its legacy feature gate stays off until an explicit product decision and reviewed deployment. M4 comment synchronization has been removed from the active Worker and Gateway paths; comment-sync migrations and stored records remain for compatibility and historical traceability. Discord OAuth, identity linking, and account association remain intact.

The task/event publishers use the existing Worker Cron, outbox, association records, retry handling and reconciliation. They do not depend on a resident Gateway. The optional read-only conversation experiment and deterministic Worker interaction endpoint remain disabled and are not part of publication activation. No Discord action can mutate source records.

The current data-source gaps in architecture records and the absence of a canonical independent worker/human-intervention request entity are tracked separately from delivery. They do not block the other public informational streams.
