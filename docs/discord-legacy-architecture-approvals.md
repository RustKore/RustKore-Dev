# Lote 01 legacy architectural approvals

The six Lote 01 questions D02, D03, D05, D13, D58 and D60 have a public
`question_updated` history snapshot at revision 2 with state `closed` and
the explicitly approved architectural direction. Their earlier imported
identity and editorial approval records do not contain an open question
snapshot. A transition-only lookup therefore cannot establish an approval.
D04 has an ordinary open-to-closed transition and uses the normal path.

The narrowly scoped evidence manifest
`integrations/discord/architecture-lote01-legacy-approvals.json` identifies
the existing history records and hashes their exact official conclusions.
The approved directions were explicitly authorized in the Lote 01 request.
The versioned `architecture-lote01-publication-updates.json` records the
corresponding bilingual publication copies and their hashes. The manifest
retains those original hashes for provenance, while the publisher separately
requires current approved, source-matching bilingual copies. Editorial
corrections do not create a new architectural approval identity.

The fallback requires the matching public canonical identity, history ID,
revision, recorded actor, closed snapshot, exact conclusion hash and current
closed conclusion. A later reopening or a different closed conclusion
invalidates this fallback. An ordinary later open-to-closed transition
retains its own history identity. A closed creation or editorial approval
alone is insufficient. No history is inserted or rewritten by this lookup.

For activation after the code is independently reviewed, merged and deployed,
use the existing authenticated approval reconciliation dry-run for the six
questions. Review conflicts and the plan hash before enqueueing. Allow the
existing publisher to deliver, then check the message, pin, original link,
translation and tags in Discord. Preserve moderation actions and do not
rearchive a topic solely because its question remains closed.

D04 has a recorded successful archive operation. The inspected Discord
thread currently displays the pinned decision and the bot's pin notification,
with no later community contribution visible in the inspected history. This
does not establish why the thread became active. No archive operation is
performed by this change. A later community reactivation must be preserved.
