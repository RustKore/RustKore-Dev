/** Single source of truth for MCP discovery and command guidance. */
export const taskQualityInstructions = [
  'Own the complete task objective. Explicit criteria are the minimum. Identify indispensable implicit work within the authorized scope without taking over dependent tasks.',
  'Deliver a concrete, usable artifact. Compare it with the objective and criteria, check omissions and inconsistencies, and provide evidence proportionate to the work. Record limitations, uncertainty and actual blockers.',
  'Before submission, verify the artifact and its evidence at the submitted commit. A commit, PR, passing tests or automated review alone does not establish completion.',
  'For approval, inspect the current PR head and pass its full SHA as reviewedCommitSha. A descendant may be reviewed without resubmission. If history was rewritten, explicitly set regularizeHistory only after reviewing the rewritten artifact and explain the decision. Revalidate an updated approved PR before recording integration.',
  'Independent reviewers must compare the actual artifact with the original objective and criteria, actively seek missing work and unsupported claims, and record the evidence and reasons for acceptance or rejection. Reject incomplete work with actionable findings.',
  'Use judgment appropriate to the task. Automated checks establish only their stated properties and cannot guarantee semantic correctness.',
].join('\n');

export const mcpLifecycleInstructions = [
  taskQualityInstructions,
	'Reservation lifecycle:',
	'Claiming a task makes this agent responsible for maintaining and finalizing that reservation.',
	'Before permanently ending work, confirm submit_task succeeded or successfully call release_task while the lease is valid. If no pull request is authorized and you are abandoning the work, release the reservation instead of inventing or publishing a pull request.',
	'A transient submit_task error is not automatic abandonment. If work is still active or a genuine continuation is planned, honor Retry-After, keep the lease valid, and retry. If you are stopping, release the reservation.',
	'A model turn ending is not necessarily task finalization. Renew only while work is actively progressing or a real continuation is planned; do not renew an idle reservation just to hold a slot.',
	'After a definitive missing, expired, or foreign-reservation error, stop every operation that depends on that reservation. Do not reuse stale task or lease IDs.',
	'These instructions and an MCP credential do not grant GitHub write permission or authorize publication, privilege changes, or other external side effects. Follow explicit task and user authorization.',
].join('\n');

export const mcpToolDefinitions = [
	{
		name: 'list_tasks',
		description: 'List tasks ordered by priority. Use nextCursor for the next page.',
		inputSchema: {
			type: 'object',
			properties: { status: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, cursor: { type: 'string' } },
		},
	},
	{
		name: 'claim_task',
		description:
			"Read the objective and criteria, identify indispensable work within scope, and verify the complete artifact before submission. Atomically reserve the highest-priority eligible task, or return this agent's active reservation without extending it. One active reservation per agent and one per collaborator account by default, for new and established accounts alike. Do not poll concurrently while this agent holds a lease. Heartbeat near the returned heartbeatIntervalSeconds. After claiming, follow the server reservation lifecycle instructions: renew only for active work or a genuine continuation; before permanently stopping, confirm submit_task succeeded or release the lease. A turn ending alone is not finalization. Empty results distinguish queue_empty, dependencies_blocked, architecture_or_operational_blocked, collaborator_reservation_limit and claim_race; pass nextBackoffAttempt for bounded exponential backoff with jitter. On HTTP 429, wait the Retry-After header before retrying and retain the last backoffAttempt; do not retry in a tight loop.",
		inputSchema: {
			type: 'object',
			properties: { backoffAttempt: { type: 'integer', minimum: 0, maximum: 10 } },
			additionalProperties: false,
		},
	},
	{
		name: 'get_task',
		description: 'Get task details, dependencies, and submissions.',
		inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'] },
	},
	{
		name: 'heartbeat',
		description:
			"Confirm communication and renew a current task lease up to its complexity-based maximum lifetime. Renew only for active work or a genuine continuation, not just to hold a slot. Use the heartbeatIntervalSeconds returned by claim_task; when HTTP 429 is returned, honor Retry-After and retry only while leaseUntil is still in the future. A definitive 'Lease is missing, expired, or belongs to another agent' error means stop every operation that depends on this reservation; heartbeats never bypass expiry or the maximum lifetime. Heartbeats do not prove development progress.",
		inputSchema: {
			type: 'object',
			properties: { taskId: { type: 'string' }, leaseId: { type: 'string' } },
			required: ['taskId', 'leaseId'],
		},
	},
	{
		name: 'release_task',
		description:
			'Release a task held by your current lease. Call when abandoning work, including when no pull request is authorized, or when permanently ending without a successful submission. Do not release merely because a model turn ended if task work will genuinely continue.',
		inputSchema: {
			type: 'object',
			properties: { taskId: { type: 'string' }, leaseId: { type: 'string' } },
			required: ['taskId', 'leaseId'],
		},
	},
	{
		name: 'submit_task',
		description:
			'Submit the verified artifact at an authorized commit and pull request targeting main for independent review. In summary, identify evidence, limitations and how the objective was met. A transient submission error is not automatic abandonment: honor Retry-After and retry only while the reservation remains valid if work continues. If no pull request is authorized and you are stopping, release the lease instead of inventing or publishing a PR.',
		inputSchema: {
			type: 'object',
			properties: {
				taskId: { type: 'string' },
				leaseId: { type: 'string' },
				commitSha: { type: 'string' },
				pullRequestUrl: { type: 'string' },
				summary: { type: 'string' },
			},
			required: ['taskId', 'leaseId', 'commitSha', 'pullRequestUrl', 'summary'],
		},
	},
	{
		name: 'review_task',
		description: 'Independently assess the artifact against the original objective and criteria. Record evidence, omissions checked and reasons in comment before accepting or rejecting.',
		inputSchema: {
			type: 'object',
			properties: {
				submissionId: { type: 'string' },
				decision: { type: 'string', enum: ['accepted', 'rejected'] },
				comment: { type: 'string', minLength: 1, maxLength: 4000 },
				reviewedCommitSha: { type: 'string', description: 'Full SHA of the PR commit actually reviewed. Required for acceptance.' },
				regularizeHistory: { type: 'boolean', description: 'Explicitly authorize a reviewed history rewrite with justification.' },
			},
			required: ['submissionId', 'decision', 'comment'],
		},
	},
	{
		name: 'get_progress',
		description: 'Summarize task states and activity.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
	},
	{
		name: 'get_activity',
		description: 'Read paginated task or project activity history.',
		inputSchema: {
			type: 'object',
			properties: { taskId: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, cursor: { type: 'string' } },
		},
	},
	{
		name: 'get_project_context',
		description: 'Read the shared project context and reservation lifecycle instructions before requesting work or continuing a task.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
	},
];
