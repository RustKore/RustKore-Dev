/** Shared task eligibility and public-state SQL used by the platform and integrations. */
export const taskCanBeClaimedSql = (alias: string) =>
	`(${alias}.cancelled_at IS NULL AND (${alias}.status='open' OR (${alias}.status='claimed' AND ${alias}.lease_until<=unixepoch())))`;
export const taskDependenciesSatisfiedSql = (alias: string) => `NOT EXISTS (
	SELECT 1 FROM task_dependencies d JOIN tasks parent ON parent.id=d.depends_on_id
	WHERE d.task_id=${alias}.id AND NOT EXISTS (SELECT 1 FROM integrations i WHERE i.task_id=parent.id)
)`;
/** Missing or revoked versions fail closed. A closed question alone is insufficient. */
export const taskReleaseRequirementsSatisfiedSql = (alias: string) => `(
  NOT EXISTS (
    SELECT 1 FROM task_contract_requirements r
    WHERE r.task_id=${alias}.id AND NOT EXISTS (
      SELECT 1 FROM decision_contract_revisions c
      WHERE c.decision_id=r.decision_id AND c.closure_key=r.closure_key
        AND c.contract_version=r.contract_version AND c.state='approved'
        AND c.evidence_ref IS NOT NULL AND c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL
    )
  ) AND NOT EXISTS (
    SELECT 1 FROM task_release_holds h
    WHERE h.task_id=${alias}.id AND h.state='active' AND h.severity='hard'
  )
)`;
export const taskClaimEligibleSql = (alias: string) =>
	`(${taskCanBeClaimedSql(alias)} AND ${taskDependenciesSatisfiedSql(alias)} AND ${taskReleaseRequirementsSatisfiedSql(alias)})`;
export const taskDashboardStateSql = (alias: string) => `CASE
	WHEN EXISTS (SELECT 1 FROM integrations i WHERE i.task_id=${alias}.id) THEN 'integrated'
	WHEN ${alias}.cancelled_at IS NOT NULL THEN 'cancelled'
	WHEN ${alias}.status='accepted' THEN 'approved'
	WHEN ${alias}.status='submitted' THEN 'in_review'
	WHEN ${alias}.status='claimed' AND ${alias}.lease_until>unixepoch() THEN 'reserved'
	WHEN ${taskClaimEligibleSql(alias)} THEN 'available'
	ELSE 'blocked' END`;
