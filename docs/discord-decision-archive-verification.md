# Architectural decision archive verification

## Observation on 2026-12-27

The public questions endpoint at https://rustkore.dev/api/architecture/questions
returned 53 questions, seven closed. Read-only Discord channel and message
requests were made for all seven linked topics. The Resolved forum tag
(1583676393273954436) was present on every topic. Each was unlocked and
active. The latest message was a bot-generated type 6 pin notification
referencing the pinned bot decision. No later community message was present
in the returned histories (three messages for six topics, five for D02).
The starter embed linked to the pinned message in each of the seven topics.

| Decision | Discord topic | Last archive-state change (UTC) |
| --- | --- | --- |
| D02 | [1584234020504342549](https://discord.com/channels/1578496950393639105/1584234020504342549) | 2026-12-24 17:59:37.429 |
| D03 | [1584239054298284244](https://discord.com/channels/1578496950393639105/1584239054298284244) | 2026-12-24 18:42:03.182 |
| D04 | [1581095416357855264](https://discord.com/channels/1578496950393639105/1581095416357855264) | 2026-12-24 16:36:26.940 |
| D05 | [1584247861028069618](https://discord.com/channels/1578496950393639105/1584247861028069618) | 2026-12-24 18:41:48.559 |
| D13 | [1584267993934991533](https://discord.com/channels/1578496950393639105/1584267993934991533) | 2026-12-24 18:42:15.946 |
| D58 | [1584240323733749942](https://discord.com/channels/1578496950393639105/1584240323733749942) | 2026-12-24 18:42:20.424 |
| D60 | [1584241569916133489](https://discord.com/channels/1578496950393639105/1584241569916133489) | 2026-12-24 18:42:27.389 |

The authenticated outbox inspection returned 133 published, 3 disabled,
and no inspectable pending, uncertain, processing or blocked events. It exposes
aggregate counts, so individual publication and archive checkpoints could not
be independently verified through that endpoint. Discord audit-log access
returned HTTP 403. The archive timestamp denotes the last status change and
does not identify its actor. The timestamps follow the latest messages.
The evidence does not establish who reactivated each topic or whether the
original archive request was effective. No production writes were made.

Discord documents [thread metadata](https://docs.discord.com/developers/resources/channel#thread-metadata-object)
and [message types](https://docs.discord.com/developers/resources/message#message-types).
PRs #129 and #130 and the main revision
`1bc47d9449eec4879dd3eb789beab304d2363251` were inspected.

## Implementation findings

The previous publisher marked the archive complete from the PATCH response
alone. Its approval checkpoint prevented subsequent refreshes from checking
the effective channel state. The administrative plan could report
`already_current` for an active topic, and a lost archive response could leave
a pending action that the publisher treated as a moderator archive. These are
reproducible gaps in the implementation. They do not establish the actor or
exact cause of the seven production reactivations.

The existing outbox now records the attempt before PATCH, verifies a
subsequent channel GET, and commits the confirmed checkpoint together with
the association. Recovery reuses the same topic and approval. A changed
message or archive timestamp holds the operation for review. A lost response
can establish that the channel is archived, but cannot establish bot ownership
without a matching recorded response.

The existing scheduled publisher checks one eligible completed archive per
run, with a 24-hour minimum interval for each checked topic. It queues a
repair through the existing outbox only when the effective state contradicts
the recorded timestamp and the last message still matches the verified
baseline. Legacy records without that baseline, changed timestamps and
new messages are preserved as external or unknown. No topic is archived
solely because its question is closed. Official reopening continues to use
the existing topic and managed pin handling.

## Rollout

Migration 0065 adds lifecycle checkpoints. Review and deploy the migration
and code together only after authorization. Existing records without proof
remain held for review. The administrative dry run reports an active topic
with an archive-completed checkpoint as a conflict. Audit-log evidence or
authorized moderator confirmation is needed to classify those cases further.
No decision content, contract units or Discord messages are changed by the
investigation.
