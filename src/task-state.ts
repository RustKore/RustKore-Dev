/** Shared task eligibility and public-state SQL used by the platform and integrations. */
export const taskCanBeClaimedSql = (alias: string) =>
	`(${alias}.status='open' OR (${alias}.status='claimed' AND ${alias}.lease_until<=unixepoch()))`;
export const taskDependenciesSatisfiedSql = (alias: string) => `NOT EXISTS (
	SELECT 1 FROM task_dependencies d JOIN tasks parent ON parent.id=d.depends_on_id
	WHERE d.task_id=${alias}.id AND NOT EXISTS (SELECT 1 FROM integrations i WHERE i.task_id=parent.id)
)`;
export const taskClaimEligibleSql = (alias: string) => `(${taskCanBeClaimedSql(alias)} AND ${taskDependenciesSatisfiedSql(alias)})`;
export const taskDashboardStateSql = (alias: string) => `CASE
	WHEN EXISTS (SELECT 1 FROM integrations i WHERE i.task_id=${alias}.id) THEN 'integrated'
	WHEN ${alias}.status='accepted' THEN 'approved'
	WHEN ${alias}.status='submitted' THEN 'in_review'
	WHEN ${alias}.status='claimed' AND ${alias}.lease_until>unixepoch() THEN 'reserved'
	WHEN ${taskClaimEligibleSql(alias)} THEN 'available'
	ELSE 'blocked' END`;
