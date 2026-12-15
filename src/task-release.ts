/** Safe projections for task release requirements. Private records never expose their identifiers. */
export async function readTaskReleaseReasons(db: D1Database, taskId: string) {
  const [contracts, holds] = await Promise.all([
    db.prepare(`SELECT CASE WHEN d.visibility='public' THEN d.id END AS decisionId,
      CASE WHEN d.visibility='public' THEN r.closure_key END AS closureKey,
      CASE WHEN d.visibility='public' THEN r.contract_version END AS contractVersion
      FROM task_contract_requirements r JOIN architecture_decisions d ON d.id=r.decision_id
      WHERE r.task_id=? AND NOT EXISTS (
        SELECT 1 FROM decision_contract_revisions c WHERE c.decision_id=r.decision_id
          AND c.closure_key=r.closure_key AND c.contract_version=r.contract_version
          AND c.state='approved' AND c.evidence_ref IS NOT NULL
          AND c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL)
      ORDER BY d.id,r.closure_key LIMIT 100`).bind(taskId).all<{ decisionId: string | null; closureKey: string | null; contractVersion: string | null }>(),
    db.prepare(`SELECT kind,severity,
      CASE WHEN visibility='public' THEN title END AS title,
      CASE WHEN visibility='public' THEN resolution_action END AS action,
      CASE WHEN visibility='public' THEN owner_role END AS ownerRole
      FROM task_release_holds WHERE task_id=? AND state='active'
      ORDER BY CASE severity WHEN 'hard' THEN 0 ELSE 1 END,kind,id LIMIT 100`).bind(taskId).all<{ kind: string; severity: string; title: string | null; action: string | null; ownerRole: string | null }>(),
  ]);
  return [
    ...contracts.results.map(c => c.decisionId
      ? { type: 'architecture_decision', severity: 'hard', ...c, action: 'Review the required contract evidence and approve the scoped revision.' }
      : { type: 'restricted', severity: 'hard', action: 'Contact an authorized maintainer.' }),
    ...holds.results.map(h => h.title
      ? { type: h.kind, severity: h.severity, title: h.title, action: h.action, ownerRole: h.ownerRole }
      : { type: 'restricted', severity: h.severity, action: 'Contact an authorized maintainer.' }),
  ];
}

/** Public detail embeds only explicitly public reasons, without another D1 round trip. */
export const publicTaskReleaseReasonsJsonSql = (alias: string) => `(
  SELECT COALESCE(json_group_array(json(reason)), '[]') FROM (
    SELECT json_object('type','architecture_decision','decisionId',d.id,'closureKey',r.closure_key,
      'contractVersion',r.contract_version,'action','Review the required contract evidence and approve the scoped revision.') AS reason
    FROM task_contract_requirements r JOIN architecture_decisions d ON d.id=r.decision_id
    WHERE r.task_id=${alias}.id AND d.visibility='public' AND NOT EXISTS (
      SELECT 1 FROM decision_contract_revisions c WHERE c.decision_id=r.decision_id
      AND c.closure_key=r.closure_key AND c.contract_version=r.contract_version AND c.state='approved'
      AND c.evidence_ref IS NOT NULL AND c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL)
    UNION ALL
    SELECT json_object('type',h.kind,'severity',h.severity,'title',h.title,'action',h.resolution_action,'ownerRole',h.owner_role)
    FROM task_release_holds h WHERE h.task_id=${alias}.id AND h.state='active' AND h.visibility='public'
    UNION ALL
    SELECT json_object('type','restricted','severity','hard','action','Contact an authorized maintainer.')
    WHERE EXISTS (SELECT 1 FROM task_release_holds h WHERE h.task_id=${alias}.id AND h.state='active' AND h.severity='hard' AND h.visibility='private')
       OR EXISTS (SELECT 1 FROM task_contract_requirements r JOIN architecture_decisions d ON d.id=r.decision_id
          WHERE r.task_id=${alias}.id AND d.visibility<>'public' AND NOT EXISTS (
            SELECT 1 FROM decision_contract_revisions c WHERE c.decision_id=r.decision_id AND c.closure_key=r.closure_key
            AND c.contract_version=r.contract_version AND c.state='approved' AND c.evidence_ref IS NOT NULL
            AND c.reviewed_by IS NOT NULL AND c.reviewed_at IS NOT NULL))
    LIMIT 100
  )
)`;
