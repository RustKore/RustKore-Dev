# GitHub organization migration

**Observation date:** 2026-11-27
**Upstream reference:** `https://github.com/OpenKore/openkore`, moving branch `master`, inspected commit `db621f04681948b8b89f34e86b84b775e7a34525`. The relevant upstream path is `src/AI/CoreLogic.pm`, symbol `processAutoSkillUse`; no upstream code was used or imported for this platform authorization change.

## Diagnosis

Before this change, repository identity defaulted to the former personal owner and validated PR references against that name. Administrative and review authority was split across `RUSTKORE_ADMIN_GITHUB_IDS`, `RUSTKORE_REVIEWER_GITHUB_IDS`, `reviewer_enabled`, stored D1 roles, MCP token roles, and separate checks in the Worker and dashboard. That made promotion and revocation inconsistent and did not model the new organization teams. PR identity also relied on a repository name rather than the immutable software repository ID.

The platform already had hashed, individually revocable MCP credentials, OAuth sessions, CSRF protection, collaborator suspension, independent review checks, and GitHub merge verification. These remain in use. The platform does not currently have a workflow to recognize integrated PRs that were never attached to a platform task and submission.

## Repository and contribution identity

The platform now pins the software repository to `RustKore/RustKore` (repository ID `1472554035`). A PR reference using either the current owner or the legacy `boscv` owner is accepted only after querying GitHub and validating the base repository ID and full name, PR head SHA, linked GitHub author, and commit author. New D1 rows store the canonical current URL. Migration `0014` makes duplicate detection compare the old and new owner URL forms without rewriting submissions or audit history. The platform repository is `RustKore/RustKore-Dev` (ID `1472413946`) and is not a contribution target.

Organization membership is resolved from GitHub, by immutable organization ID `361817169`, current numeric user ID, and current login. Maintainers is pinned to team ID `20908865`; Release Managers is pinned to team ID `20908882`. For each privileged team, the Worker requires the exact name and pinned ID, `privacy: closed`, and `parent: null`; it uses the numeric team ID for membership lookup. Here `closed` means visible to organization members; `secret` restricts visibility to team members and Owners. `parent: null` means the privileged team has no parent; it does not mean it has no child teams. GitHub's team-member endpoints include people inherited from child teams, so an active membership response alone is not proof of direct membership. The Worker now also checks the paginated member list and grants a team-derived capability only when the matching GitHub user ID and login has `inherited: false`. A child-team member therefore does not inherit the parent team's RustKore capability. Recreating either team under the same name cannot restore its privileges. Developers has collaboration-only authority and does not grant extra capabilities. Duplicate, absent, mismatched, hidden, nested, or incomplete required-team metadata suppresses only that team's capabilities; a failed lookup for one team's membership also suppresses only that team's capability. Another correctly identified and directly verified required team can still grant its own capabilities. An unavailable or malformed organization/team directory fails closed for all team-derived capabilities. Other teams, including teams named `Administrators` or `Contributors`, are not authorization sources and do not grant capabilities. Organization Owners are resolved before loading the team directory, so a missing team or failed team-list request does not remove Owner access.

The IDs were supplied from Ruleset bypass lists, but the initial migration environment did not have a PAT capable of reading the organization's actual team directory. Unauthenticated requests to GitHub's team endpoints returned `401`, and the public team page returned `404`; therefore that original migration could not independently confirm the live name-to-ID mapping. The Worker compares live team objects against the pinned IDs and required metadata on every privileged refresh. Organization Owners are resolved from active organization membership before the team-directory request and retain Owner capabilities during a team-directory outage. A missing or pending individual team membership grants no capability from that team. A membership lookup failure, missing inherited flag, or inherited membership also denies only that team's capability; the other team is evaluated independently. Regression coverage for these cases is in `test/index.spec.ts` (`resolves live organization permissions and intersects them with issued credential scope`; `denies team-derived capabilities when a privileged team is hidden or nested`; `denies a team capability when required team metadata is missing`; `does not inherit privileged capabilities from child-team membership`; `fails closed per privileged team when membership metadata or one lookup is incomplete`; `keeps Owner administration available when the team directory is unavailable`).

## Effective permission matrix

Capabilities are cumulative. OAuth sessions use the current GitHub grant; MCP credentials additionally intersect that grant with the immutable scope recorded when the credential was issued.

| Identity / active membership | Collaborate | Review | Maintain tasks, integrations, roadmap | Release acceptance | Full administration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Organization Owner (`membership.role=admin`) | Yes | Yes | Yes | Yes | Yes |
| Maintainers | Yes | Yes | Yes | — | — |
| Release Managers | Yes | — | — | Yes | — |
| Developers | Yes | — | — | — | — |
| External authenticated user | Yes | — | — | — | — |
| Suspended platform user | No | No | No | No | No |

An active team membership is required; pending memberships grant no team capability. A user's permissions combine all active team memberships. Organization Owners are recognized by GitHub's native organization membership role, not repository access or team membership. Stored D1 roles and `reviewer_enabled` do not grant authority. Legacy token roles are mapped to a credential scope during migration; a collaborator-scoped token does not become privileged after its owner is promoted. Privileged MCP operations require both the current GitHub capability and the original token scope.

## Runtime and Cloudflare configuration

Ordinary MCP operations, including claims, reads, and heartbeats, authenticate locally against token hashes and D1 suspension/revocation state. They do not call GitHub's organization API. Privileged dashboard reads use a per-isolate cache with a maximum 60-second lifetime. Mutating privileged actions, review decisions, and privileged token issuance force a fresh GitHub check. If privilege cannot be confirmed, the privileged operation fails closed with a temporary response; normal collaboration remains available.

The Cloudflare secret used for GitHub API calls is the existing `GITHUB_API_TOKEN`, with organization Members read access and the existing repository Contents, Pull requests, and Metadata read access. Do not add write, administration, or OAuth user scopes. Preserve the existing `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_CALLBACK_URL`. The Worker name/domain and OAuth callback remain unchanged by design. Set `GITHUB_REPOSITORY=RustKore/RustKore` and `GITHUB_REPOSITORY_ID=1472554035` as non-secret Worker variables.

The Owner completed authenticated production validation: `/api/me` returned all five capabilities and `teams: ["Organization Owners"]`, and `GET /api/admin/collaborators?limit=1` returned collaborator data. After that confirmation, this cleanup removes `RUSTKORE_ADMIN_GITHUB_IDS` and `RUSTKORE_REVIEWER_GITHUB_IDS` from active Cloudflare/project configuration. The Worker has no legacy allowlist or `reviewer_enabled` authorization fallback. Prior configuration remains in deployment and repository history solely for historical analysis; it is not an approved rollback policy after 0016.

## Migration and rollback

The numbered steps below are a historical record of the completed 0014 rollout. **Do not execute them against the current repository or production database.** The current publication and recovery procedure is [M4.4.1](m4-4-1-publication-runbook.md).

The initial migration and Worker deployment are complete. Before this cleanup, the active Worker version was `cc1efa2f-9429-4e04-b3a8-455ecf223fb5`; the previous pre-migration Worker version is `d2b09e39-9e80-4ae1-9dab-bb3d6bb516cd`. The Owner confirmed the production capabilities before the legacy configuration was removed. The cleanup deployment is `7bf42478-d41b-474d-b447-f204cb04bb9e`.

1. Back up the D1 database to a private path outside the repository. Wrangler's remote export is read-only. For example:

   ```sh
   umask 077
   mkdir -p /private/tmp/rustkore-deploy-backup
   npx wrangler d1 export rustkore-db --remote --output=/private/tmp/rustkore-deploy-backup/rustkore-db-pre-0014.sql
   ```

   Also save the current `wrangler.jsonc` and record the active Worker deployment version. Treat the SQL export as sensitive data; retain it only in approved protected storage. Historical allowlists are evidence of the former policy, not rollback credentials to reactivate.

2. Confirm the existing **secret** `GITHUB_API_TOKEN` has Members read access for `RustKore` and the existing repository Contents, Pull requests, and Metadata read permissions. Do not broaden permissions. Use the read-only check below to confirm effective endpoint access and the organization/team identity before deployment.

3. In Cloudflare Workers & Pages → `rustkore` → Settings → Variables and Secrets, set or confirm `GITHUB_REPOSITORY=RustKore/RustKore` and `GITHUB_REPOSITORY_ID=1472554035`. Leave `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_CALLBACK_URL` unchanged. Keep `RUSTKORE_ADMIN_GITHUB_IDS` and any configured `RUSTKORE_REVIEWER_GITHUB_IDS` through initial deployment; the new Worker ignores both.

4. Confirm the migration is pending, then apply it before deploying code that reads `credential_scope`:

   ```sh
   npx wrangler d1 migrations list rustkore-db --remote
   npx wrangler d1 migrations apply rustkore-db --remote
   ```

   The migration is additive and compatible with the previous Worker. It leaves hashes, sessions, submissions, and audit records untouched. The post-insert compatibility trigger also maps `admin`/`reviewer` rows created by the previous Worker during the migration-to-deploy window to their bounded credential scopes.

5. Review the deployment diff and run `npx wrangler deploy --dry-run`. After the backup, PAT, identity checks, and dry-run are confirmed, deploy with `npx wrangler deploy`. The organization migration deployed as `cc1efa2f-9429-4e04-b3a8-455ecf223fb5`; the post-validation configuration cleanup deployed as `7bf42478-d41b-474d-b447-f204cb04bb9e`.

6. Sign in through the existing OAuth app as a real Organization Owner. Confirm `/api/me` returns `admin`, `maintain`, `release`, and `review`, then request `GET /api/admin/collaborators?limit=1` and confirm HTTP 200. Confirm live Maintainers ID `20908865` and Release Managers ID `20908882`, their names/slugs, and the exact visible, independent team directory. Stop rollout if these do not match. Validate Maintainers, Release Managers, Developers, external users, and a suspended user against the matrix.

7. After the Owner checks and team-ID mapping pass, remove `RUSTKORE_ADMIN_GITHUB_IDS` and any configured `RUSTKORE_REVIEWER_GITHUB_IDS` from Cloudflare and all active project configuration; then deploy that cleanup configuration. **Completed:** version `7bf42478-d41b-474d-b447-f204cb04bb9e` has no allowlists in its active configuration. The code has no fallback to these values. Do not restore them as an authorization bypass if GitHub is unavailable.

Historical rollback instructions above applied to the 0014 rollout only. After 0016, **do not restore** `cc1efa2f-9429-4e04-b3a8-455ecf223fb5`, `d2b09e39-9e80-4ae1-9dab-bb3d6bb516cd`, or any other earlier version automatically. Schema compatibility and the 0016 triggers do not prove equivalent authentication or authorization: the pre-baseline `authenticate()` ignores `expires_at`, and the pre-organization Worker uses historical allowlists or `reviewer_enabled`. An earlier version is eligible only after its actual bundle and configuration have been shown to enforce the baseline's current security guarantees against schema 0016. The currently deployed bundle has no proven Git SHA and is not a validated rollback target. Preserve D1 and recover forward; if that is unavailable, follow the fail-closed containment procedure in [M4.4.1](m4-4-1-publication-runbook.md). Time Travel or full database restore requires an explicit disaster-recovery decision and reconciliation of intervening writes.

### Non-destructive PAT verification

`scripts/verify-github-organization.mjs` sends only `GET` requests to `api.github.com`, refuses redirects, and prints a sanitized report. The report includes the exact organization/team/repository metadata required by the Worker, membership response fields, direct versus inherited membership, endpoint statuses, required permissions reported by GitHub, call count, page count, latency, and rate-limit counters. It omits user logins and IDs from the identity matrix, response bodies, and all request headers. Exit code `0` means every check passed; `1` means a check failed; `2` means a required identity, permission fact, or API response was inconclusive.

For Owner/Maintainer/Release Manager/Developer samples, set the corresponding optional login variables: `RUSTKORE_OWNER_GITHUB_LOGIN`, `RUSTKORE_MAINTAINER_GITHUB_LOGIN`, `RUSTKORE_RELEASE_MANAGER_GITHUB_LOGIN`, and `RUSTKORE_DEVELOPER_GITHUB_LOGIN`. `RUSTKORE_INHERITED_GITHUB_LOGIN` can name an identity expected to be an active inherited member of Maintainers, to verify that inherited membership is denied the team-derived capability. If no Owner login is supplied, the tool checks the PAT actor and marks the Owner check inconclusive when that actor is not an Owner.

To provide the existing read-only PAT locally without placing it in command history, chat, or tracked files, create the ignored `.dev.vars` with restrictive permissions and edit it locally:

```sh
umask 077
touch .dev.vars
chmod 600 .dev.vars
${EDITOR:-vi} .dev.vars
```

Add `GITHUB_API_TOKEN=<PAT>` and the identity login variables for samples available to validate. The tool refuses `.dev.vars` if it is a symlink or has group/other permissions. Run `node scripts/verify-github-organization.mjs`; remove the PAT line and file when done. Do not obtain the token from Cloudflare or paste it into a command line. No write or administration permission is needed.

Successful endpoint calls establish effective access to those read endpoints. `X-Accepted-GitHub-Permissions` reports endpoint requirements, not the token's complete grant list. `X-OAuth-Scopes`, when returned, is reported only as scope names for classic tokens. Fine-grained PAT grants are not exposed by these REST responses; inspect the PAT's configured grants in GitHub settings and confirm they are read-only: organization Members read, and repository Contents/Pull requests/Metadata read. Do not add write or administration permissions.

## External contributions

Direct GitHub contributions and platform-task contributions must remain distinct. The current platform contribution record requires a task, active lease, submission, independent review, and verified merge; it is not suitable for retroactively attaching an untracked PR without inventing platform activity. A separate external-contribution design should record a verified official-repository PR/merge identity, contributor GitHub user ID, merge commit, and the source as `direct_github`, with deduplication by repository ID and PR number. It should have its own verification/recognition workflow and must never complete a platform task without an explicit, verifiable association and appropriate review. This requires new data and workflow design, so it is intentionally proposed separately rather than added to this authorization migration.

## Validation evidence

The implementation adds controlled GitHub API mocks and D1-local regression coverage for immutable repo identity, legacy URL normalization, unrelated-repository rejection, current team membership and fixed team IDs, credential-scope intersection and legacy token-scope preservation, pending memberships, multiple teams, team removal, Owner demotion, Owner access while the team directory is unavailable, PAT expiry/missing configuration, rate limiting, outages, suspension, and heartbeat request counts.

Local validation on 2026-11-27:

- `npx wrangler types` — passed; refreshed `worker-configuration.d.ts` from the updated Wrangler configuration.
- `npx wrangler d1 migrations apply rustkore-db --local --persist-to=/private/tmp/rustkore-d1-review` — applied all 14 migrations, including `0014_github_organization_authorization.sql`, successfully to an isolated local D1 store.
- `npm test` — passed, 3 files and 58 tests.
- `npx tsc --noEmit` — passed.
- `node --check public/app.js && node --check public/roadmap.js` — passed.
- `npx wrangler deploy --dry-run` — passed and exited with `--dry-run` before the separately authorized production deployments.
- `node --check scripts/verify-github-organization.mjs` — passed; the read-only PAT-backed run returned `passed` before the PAT line was removed from `.dev.vars`.
- Authenticated production Owner validation — passed before cleanup: `/api/me` returned `authenticated: true`, `admin`, `maintain`, `release`, `review`, `teams: ["Organization Owners"]`, and `unavailable: false`; `GET /api/admin/collaborators?limit=1` returned collaborator data.
- Cleanup deployment — version `7bf42478-d41b-474d-b447-f204cb04bb9e`; active binding list no longer contains either legacy allowlist. `wrangler secret list` still contains `GITHUB_API_TOKEN` and `GITHUB_OAUTH_CLIENT_SECRET`.
- Post-cleanup smoke requests — `/health` 200, unauthenticated `/api/me` 200, and unauthenticated `/api/admin/collaborators?limit=1` 401. Authenticated Owner smoke validation after cleanup remains requested.
- Remote migration check — no migrations pending after deployment.
- Local PAT cleanup — removed only `GITHUB_API_TOKEN` from ignored `.dev.vars`; retained `RUSTKORE_OWNER_GITHUB_LOGIN` and its mode `0600`.
- `git diff --check` — passed.

Production migration `0014` and both deployments were authorized and executed. No OAuth, PAT, D1 content, session, or MCP credential was modified during the cleanup deployment. The final authenticated Owner check against the post-cleanup version is still requested; the preceding authenticated validation was before removal of the allowlists.
