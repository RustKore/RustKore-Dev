-- M1 reservation guarantees, reconciled with the deployed organization migration:
-- canonical and historical repository URLs identify the same GitHub pull request;
-- a PR remains bound to one task, but a rejected revision may be resubmitted there.
DROP TRIGGER submissions_no_reused_pull_request;
CREATE TRIGGER submissions_no_reused_pull_request
BEFORE INSERT ON submissions
WHEN NEW.pull_request_url IS NOT NULL AND EXISTS (
  SELECT 1 FROM submissions
  WHERE replace(lower(rtrim(pull_request_url, '/')), 'github.com/boscv/rustkore/', 'github.com/rustkore/rustkore/') =
    replace(lower(rtrim(NEW.pull_request_url, '/')), 'github.com/boscv/rustkore/', 'github.com/rustkore/rustkore/')
    AND (task_id <> NEW.task_id OR status <> 'rejected')
)
BEGIN
  SELECT RAISE(ABORT, 'pull request already belongs to another task or has a non-rejected submission');
END;

-- Commit identity remains global even when a rejected PR is resubmitted.
DROP TRIGGER submissions_no_reused_commit;
CREATE TRIGGER submissions_no_reused_commit
BEFORE INSERT ON submissions
WHEN EXISTS (SELECT 1 FROM submissions WHERE lower(commit_sha)=lower(NEW.commit_sha))
BEGIN
  SELECT RAISE(ABORT, 'commit has already been submitted');
END;

CREATE INDEX tasks_agent_active_leases
  ON tasks(assignee_agent_id, lease_until) WHERE status='claimed';
