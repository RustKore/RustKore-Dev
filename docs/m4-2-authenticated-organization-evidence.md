> **Current status:** This historical M4 implementation and its evidence are preserved for possible future reuse. Formal architecture deliberation and comment synchronization are inactive; M4.3 remains in Draft PR #71 and has not been accepted, merged, or deployed. See [the operating model](platform-simplification.md).

# M4.2 authenticated organization verification

**Recorded:** 2026-11-29  
**Evidence:** sanitized read-only report supplied as `echo.json`  
**Report SHA-256:** `f57382c74a190bc18c703e8649d8f72d10169204ef8b7bf6a881c60ddced6023`  
**Candidate branch head observed:** `codex/m4-consolidated-baseline` at `fe6a63f641e0aaa37e2f1320bc5351fd721b2796`  
**Capture time:** not present in the supplied report.

This record preserves the authenticated API observations without retaining credentials, authentication headers, cookies, response bodies, usernames, or unnecessary personal data. The report identifies the organization as `RustKore` (ID `361817169`), the software repository as `RustKore/RustKore` (ID `1472554035`), and the authenticated Organization Owner membership as active with role `admin`. It reports the expected IDs, names, slugs, `closed` visibility, and `parent: null` for Maintainers (`20908865`), Release Managers (`20908882`), and Developers (`20908872`).

The run made 10 GET requests; all returned HTTP 200. The team directory had one page. Total reported latency was 3,744 ms. The report records successful access to organization, team, repository metadata, commit, pull-request-list, and contents endpoints. It reports endpoint permission metadata for `contents=read`, `members=read`, `metadata=read`, and `pull_requests=read` where GitHub supplied the header. These observations confirm endpoint access for this run; they do not prove the complete grant set configured on the PAT.

## Inconclusive checks

| Check | Classification | Evidence and follow-up |
| --- | --- | --- |
| Maintainer, Release Manager, Developer identities | No real sample identities were supplied | The Owner was validated; these identities and their memberships were not queried. Validate existing identities when available. Do not create production users or memberships to satisfy the verifier. |
| Inherited child-team membership | No real inherited-member sample was available | The report did not query member pages for the teams. Mocked regression tests cover inherited membership behavior, but that is not live-organization evidence. Keep a future acceptance item to validate a real inherited member if one exists. Do not create a child team or membership for this check. |
| Pull-request detail endpoint | The software repository had no sample PR | Listing PRs returned HTTP 200 and exposed `pull_requests=read`; a detail request was not made. Validate against a legitimate PR if one becomes available. Do not create an artificial production PR. |
| `X-Accepted-GitHub-Permissions` on three responses | GitHub response-header limitation | The report says three successful responses omitted this header. This is missing endpoint-permission metadata, not a failed request. Use GitHub's endpoint documentation for those requirements; do not treat their absence as proof of PAT grants. |
| Effective fine-grained PAT grants | REST API does not expose the complete configured grant list | Successful calls demonstrate effective access to the endpoints exercised. The configured grants still require manual, read-only confirmation in GitHub token settings. Confirm they are limited to organization Members read and repository Contents, Pull requests, and Metadata read as applicable. The report has no grant attestation. |

None of these checks is marked failed in the supplied report. The report's overall status remains **inconclusive** and must not be promoted to passed. Cases covered only by mocks remain simulated evidence, distinct from the authenticated API observations above.

## Scope and acceptance

This artifact records organizational/API observations only. It does not establish behavior of a deployed Worker, prove the candidate code is running in production, or tie the API observation to a specific candidate SHA at capture time. The branch-head SHA above was checked when this record was prepared, not reported by the API run.

No Worker, verifier, infrastructure, or test code changed for this record. The existing baseline remains unchanged; no test suite was rerun. M4.2 is **partially completed**: there is no failed API check or confirmed authorization defect in this evidence, but live team-role samples, a real inherited-membership sample, and PR-detail access remain outstanding. The Owner later manually confirmed read-only grants for organization Members and repository Contents, Pull requests and Metadata. This confirmation does not independently attest the grants of the secret bound in Cloudflare. These scenarios can remain explicit future acceptance items where the corresponding real organization cases do not exist. No artificial production identities, teams, memberships, or PRs should be created for validation.

No concrete technical failure is evidenced here that by itself prevents beginning M4.3. If approval of M4.2 is a formal prerequisite, these evidence gaps must be accepted explicitly or closed before that gate is considered passed. The independent M4.1 review remains mandatory before merging PR #3. No merge, deployment, or remote migration is authorized by this record.
