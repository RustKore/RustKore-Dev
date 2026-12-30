import { taskDashboardStateSql } from './task-state.js';
import { publicTaskReleaseReasonsJsonSql } from './task-release.js';

export const PUBLIC_TASK_ACTIVITY_ACTIONS = [
	'task.created',
	'task.claimed',
	'task.released',
	'task.submitted',
	'submission.accepted',
	'submission.revalidated',
	'submission.rejected',
	'task.integrated',
	'task.updated',
	'task.cancelled',
] as const;
export const PUBLIC_TIMELINE_ACTIVITY_ACTIONS = [
	'task.claimed',
	'task.submitted',
	'submission.accepted',
	'submission.revalidated',
	'submission.rejected',
	'task.integrated',
] as const;

/** The public equivalent of MCP get_progress; shared with deterministic BOT queries. */
export async function readPublicTaskStatusSummary(db: D1Database) {
	const state = taskDashboardStateSql('t');
	const [tasks, recentActivitySummary] = await Promise.all([
		db
			.prepare(
				`SELECT CASE state WHEN 'available' THEN 'open' WHEN 'blocked' THEN 'open'
			WHEN 'reserved' THEN 'claimed' WHEN 'in_review' THEN 'submitted' WHEN 'approved' THEN 'accepted' ELSE state END AS status,
			state,COUNT(*) AS count FROM (SELECT ${state} AS state FROM tasks t) GROUP BY state`,
			)
			.all(),
		db
			.prepare(
				`SELECT action,COUNT(*) AS count FROM (
			SELECT action FROM activity WHERE action IN (${PUBLIC_TASK_ACTIVITY_ACTIONS.map(() => '?').join(',')})
			ORDER BY created_at DESC,id DESC LIMIT 500
		) GROUP BY action ORDER BY count DESC LIMIT 20`,
			)
			.bind(...PUBLIC_TASK_ACTIVITY_ACTIONS)
			.all(),
	]);
	return { tasks: tasks.results, recentActivitySummary: recentActivitySummary.results };
}

/** Existing public task detail read model, including bounded dependencies and submission history. */
export async function readPublicTaskDetail(db: D1Database, taskId: string) {
	const state = taskDashboardStateSql('t');
	const task = await db
		.prepare(
			`SELECT t.id,t.title,t.module,t.description,t.acceptance_criteria AS acceptanceCriteria,t.priority,t.complexity,t.created_at AS createdAt,
        ${publicTaskReleaseReasonsJsonSql('t')} AS releaseReasonsJson,
		CASE WHEN EXISTS(SELECT 1 FROM integrations i WHERE i.task_id=t.id) THEN 'integrated' WHEN t.status='claimed' AND t.lease_until<=unixepoch() THEN 'open' ELSE t.status END AS status,
		${state} AS state,CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN a.name END AS agentName,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN c.github_login END AS assignee,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN t.lease_until END AS leaseUntil
		FROM tasks t LEFT JOIN agents a ON a.id=t.assignee_agent_id LEFT JOIN collaborators c ON c.id=a.collaborator_id WHERE t.id=?`,
		)
		.bind(taskId)
		.first<any>();
	if (!task) return null;
	const [dependencies, dependents, submissions, activity] = await Promise.all([
		db
			.prepare(
				`SELECT parent.id,parent.title,${taskDashboardStateSql('parent')} AS state FROM task_dependencies d JOIN tasks parent ON parent.id=d.depends_on_id WHERE d.task_id=? ORDER BY parent.created_at,parent.id LIMIT 100`,
			)
			.bind(taskId)
			.all<any>(),
		db
			.prepare(
				`SELECT child.id,child.title,${taskDashboardStateSql('child')} AS state FROM task_dependencies d JOIN tasks child ON child.id=d.task_id WHERE d.depends_on_id=? ORDER BY child.created_at,child.id LIMIT 100`,
			)
			.bind(taskId)
			.all<any>(),
		db
			.prepare(
				`SELECT s.id,s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl,s.summary,s.created_at AS createdAt,
			CASE WHEN i.id IS NOT NULL THEN 'integrated' ELSE s.status END AS status,r.decision AS reviewDecision,r.created_at AS reviewedAt,
			rc.github_login AS reviewer,i.merge_commit_sha AS mergeCommitSha,i.integrated_at AS integratedAt
			FROM submissions s LEFT JOIN reviews r ON r.submission_id=s.id LEFT JOIN collaborators rc ON rc.id=r.reviewer_id LEFT JOIN integrations i ON i.submission_id=s.id
			WHERE s.task_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 25`,
			)
			.bind(taskId)
			.all<any>(),
		db
			.prepare(
				`SELECT a.id,a.action,a.created_at AS createdAt,c.github_login AS actor,
			s.commit_sha AS commitSha,s.pull_request_url AS pullRequestUrl
			FROM activity a JOIN collaborators c ON c.id=a.actor_id
			LEFT JOIN submissions s ON s.id=json_extract(a.details_json,'$.submissionId')
			WHERE a.task_id=? AND a.action IN (${PUBLIC_TASK_ACTIVITY_ACTIONS.map(() => '?').join(',')})
			ORDER BY a.created_at DESC,a.id DESC LIMIT 50`,
			)
			.bind(taskId, ...PUBLIC_TASK_ACTIVITY_ACTIONS)
			.all<any>(),
	]);
	const { releaseReasonsJson, ...publicTask } = task;
	return {
		...publicTask,
		releaseReasons: JSON.parse(releaseReasonsJson),
		dependencies: dependencies.results,
		dependents: dependents.results,
		submissions: submissions.results,
		activity: activity.results,
	};
}

/** Counts currently valid reservations and distinct public workers without exposing identities or leases. */
export async function readPublicReservationSummary(db: D1Database) {
	const row = await db
		.prepare(
			`WITH active AS (
		SELECT t.module,a.id AS worker_id
		FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id JOIN collaborators c ON c.id=a.collaborator_id
		WHERE t.status='claimed' AND t.lease_until>unixepoch() AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL
	)
	SELECT COUNT(*) AS activeReservations,COUNT(DISTINCT worker_id) AS distinctWorkers,
		COALESCE((SELECT json_group_array(json_object('module',module,'reservations',reservationCount)) FROM (
			SELECT module,COUNT(*) AS reservationCount FROM active GROUP BY module ORDER BY reservationCount DESC,module ASC LIMIT 20
		)), '[]') AS distributionJson FROM active`,
		)
		.first<{ activeReservations: number; distinctWorkers: number; distributionJson: string }>();
	let distribution: Array<{ module: string; reservations: number }> = [];
	try {
		distribution = JSON.parse(row?.distributionJson ?? '[]');
	} catch {
		/* Invalid legacy JSON is omitted. */
	}
	return { activeReservations: Number(row?.activeReservations ?? 0), distinctWorkers: Number(row?.distinctWorkers ?? 0), distribution };
}

/** Aggregate public contribution states without returning collaborator or submission identifiers. */
export async function readPublicContributionSummary(db: D1Database) {
	const result = await db
		.prepare(
			`SELECT
		COUNT(*) AS total,
		SUM(CASE WHEN i.id IS NOT NULL THEN 1 ELSE 0 END) AS integrated,
		SUM(CASE WHEN i.id IS NULL AND s.status='pending' THEN 1 ELSE 0 END) AS inReview,
		SUM(CASE WHEN i.id IS NULL AND s.status='accepted' THEN 1 ELSE 0 END) AS approved,
		SUM(CASE WHEN i.id IS NULL AND s.status='rejected' THEN 1 ELSE 0 END) AS rejected
		FROM submissions s JOIN agents a ON a.id=s.agent_id JOIN collaborators c ON c.id=a.collaborator_id
		LEFT JOIN integrations i ON i.submission_id=s.id`,
		)
		.first<any>();
	return {
		total: Number(result?.total ?? 0),
		integrated: Number(result?.integrated ?? 0),
		inReview: Number(result?.inReview ?? 0),
		approved: Number(result?.approved ?? 0),
		rejected: Number(result?.rejected ?? 0),
	};
}

/** Public ranking metric; mirrors /api/ranking and deliberately omits account IDs. */
export async function readPublicRanking(db: D1Database, measure: 'integrated' | 'reviews' = 'integrated', limit = 5) {
	const boundedLimit = Math.max(1, Math.min(10, Math.trunc(limit) || 5));
	const score =
		measure === 'integrated'
			? `(SELECT COUNT(*) FROM integrations i JOIN submissions s ON s.id=i.submission_id JOIN agents a ON a.id=s.agent_id WHERE a.collaborator_id=c.id)`
			: `(SELECT COUNT(*) FROM reviews r WHERE r.reviewer_id=c.id)`;
	return db
		.prepare(
			`SELECT c.github_login AS login,${score} AS score
		FROM collaborators c WHERE c.github_user_id IS NOT NULL AND c.suspended_at IS NULL AND c.operationally_closed_at IS NULL
		GROUP BY c.id HAVING score>0 ORDER BY score DESC,c.github_login COLLATE NOCASE ASC LIMIT ?`,
		)
		.bind(boundedLimit)
		.all<{ login: string; score: number }>();
}

/** Recent public activity from the same allowlisted action set used by the public timeline. */
export async function readPublicRecentActivity(db: D1Database, limit = 5) {
	const boundedLimit = Math.max(1, Math.min(10, Math.trunc(limit) || 5));
	return db
		.prepare(
			`SELECT a.action,a.created_at AS createdAt,t.id AS taskId,t.title,t.module,c.github_login AS actor
		FROM activity a JOIN tasks t ON t.id=a.task_id JOIN collaborators c ON c.id=a.actor_id
		WHERE a.action IN (${PUBLIC_TIMELINE_ACTIVITY_ACTIONS.map(() => '?').join(',')})
		ORDER BY a.created_at DESC,a.id DESC LIMIT ?`,
		)
		.bind(...PUBLIC_TIMELINE_ACTIVITY_ACTIONS, boundedLimit)
		.all();
}

export async function readPublicRoadmapSummary(db: D1Database) {
	return db
		.prepare(
			`SELECT m.id,m.name,m.target_version AS targetVersion,m.status,m.position,
		COUNT(f.id) AS features,
		SUM(CASE WHEN COALESCE(s.state,'planned')='planned' THEN 1 ELSE 0 END) AS planned,
		SUM(CASE WHEN s.state='developing' THEN 1 ELSE 0 END) AS developing,
		SUM(CASE WHEN s.state='testing' THEN 1 ELSE 0 END) AS testing,
		SUM(CASE WHEN s.state='verified' THEN 1 ELSE 0 END) AS verified,
		MAX(s.updated_at) AS statusUpdatedAt
		FROM roadmap_milestones m LEFT JOIN roadmap_features f ON f.milestone_id=m.id AND f.active=1
		LEFT JOIN roadmap_feature_status s ON s.feature_id=f.id AND s.scenario='actual'
		GROUP BY m.id ORDER BY m.position LIMIT 50`,
		)
		.all();
}

export async function readPublicGithubEntities(db: D1Database, kind: 'issue' | 'release', limit = 5) {
	const boundedLimit = Math.max(1, Math.min(10, Math.trunc(limit) || 5));
	return db
		.prepare(
			`SELECT entity_type AS type,repository_name AS repository,entity_id AS id,issue_number AS issueNumber,
		state,title,url,tagName,published_at AS publishedAt,updated_at AS updatedAt,observed_at AS observedAt,revision
		FROM (
		SELECT entity_type,repository_name,entity_id,issue_number,state,
			json_extract(public_json,'$.title') AS title,json_extract(public_json,'$.url') AS url,
			json_extract(public_json,'$.tagName') AS tagName,
				published_at,updated_at,observed_at,revision
			FROM discord_github_entities WHERE entity_type=? AND active=1
				AND repository_id IN ('1472554035','1472413946')
				AND (entity_type='issue' OR repository_id='1472554035')
		) ORDER BY COALESCE(published_at,updated_at) DESC,entity_id DESC LIMIT ?`,
		)
		.bind(kind, boundedLimit)
		.all();
}
