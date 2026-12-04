# RustKore-Dev functional acceptance report

Observed 2026-12-04 against the isolated worktree at `e463dd748a3a686f79e237063ce9b6220d1ab6eb` (the observed `origin/main`). This is a scoped acceptance run and its matrix intentionally leaves unexercised features visible as `NOT TESTED`; it is not a claim that the full platform acceptance criterion is complete.

## Environment and boundaries

- Main Worker ran locally under Wrangler on `127.0.0.1:8791`, with an isolated local D1 store and migrations applied. Demo task and Roadmap data were seeded only into that store. The actual Worker and D1 handled all RustKore API operations exercised here.
- Seven local session fixtures represented visitor, two independent ordinary collaborators, Developer, Maintainer, Release Manager, Owner, and suspended user. Session cookies and CSRF values were hashed into D1 and the Worker used its ordinary session, CSRF, Origin, and authorization paths. These were representative fixtures, not OAuth identities.
- A separate local Worker represented GitHub organization/team authorization and selected REST responses. Only those external GitHub responses were simulated. No real GitHub OAuth, GitHub PR write, production D1 write, or production credential operation was made.
- The earlier contributor-journey record remains in [collaborator-journey-validation.md](collaborator-journey-validation.md). Its Codex and SDK results are historical evidence for that recorded revision; this run did not repeat the Codex pilot or claim a new real Codex session.
- A real browser rendered the visitor dashboard and the authenticated Maintainer Roadmap. After the Roadmap retest, Chrome CDP began timing out on navigation and accessibility-tree requests. No further browser areas or responsive breakpoints are counted as tested.
- The disposable local test environment and processes were stopped and removed after recording the results. The existing editorial checkout and stash were not accessed or changed.

## Roadmap CSRF reproduction and correction

The Maintainer opened Roadmap, selected `Networking & Protocol → Prototype → Authentication`, changed its state to `developing`, and saved through the interface. Before changing code, the browser request used `x-rustkore-csrf`; the Worker requires `x-csrf-token` and returned HTTP 403, which the page surfaced as “Your account does not have permission to do this.” D1 remained `planned`, with no status mutation.

The cause was the Roadmap `request()` helper supplying the legacy header. `public/roadmap.js` now supplies `x-csrf-token`. The same UI operation then returned HTTP 200 and displayed “Feature state updated.” On reload, the summary showed one `developing` requirement; reopening the category showed Authentication as `Developing`. D1 stored `developing`, the Maintainer identity, and the reason; a `feature.state_changed` history row was present. Origin, session, CSRF, and JSON checks in the Worker were not weakened.

Regressions added:

- `test/controls.spec.ts` checks the Roadmap client uses the Worker's CSRF header and not the old name.
- `test/index.spec.ts` sends the pre-fix browser-shaped request to the real Worker and asserts 403 plus no D1 mutation, then sends the corrected request and asserts 200 plus the persisted state and actor.

## Acceptance inventory and matrix

Inventory basis: the three public HTML pages (`index.html`, `roadmap.html`, `architecture.html`); the interactive page scripts and their static/dynamic controls (195 controls/handlers counted in the initial source scan); Worker routes in `src/index.ts` and `src/architecture.ts`; the ten MCP tools registered by the Worker; and test cases in the current `test/` suite. Rows below are operation groups, not a claim that each control within an untested group was individually exercised. Status distribution across the 39 tracked operation groups: **PASS 2, FAIL 0, BLOCKED 2, NOT TESTED 35**. A previous test or report is cited as context but does not upgrade an unobserved current browser flow to PASS.

| ID | Functionality / area | Profile | Method and expected result | Observed result and evidence | Defect / retest | Status |
|---|---|---|---|---|---|---|
| P-01 | Visitor dashboard first render and navigation | Visitor | Real browser, rendered page, links to platform areas | Dashboard rendered on local Worker; prior journey report also records visitor guidance inspection | No new defect observed | PASS |
| P-02 | Overview metrics, refresh, empty/error/recovery states | Visitor | Browser with Worker/D1; visible metrics track persisted records and recover after outage | Only initial render was inspected; refresh/outage recovery not exercised here | — | NOT TESTED |
| P-03 | Project Map modules, dependencies, expand/select/task navigation | Visitor | Browser controls and matching task catalogue data | Source inventory and existing `project-map.spec.ts`; no current browser interaction | — | NOT TESTED |
| P-04 | Tasks list, search, individual details and direct links | Visitor | Browser filters/search/details and compare with Worker data | No current browser interaction | — | NOT TESTED |
| P-05 | Task filter combinations, clear, pagination, dependencies and acceptance criteria | Visitor | Browser form actions; results and cursors match API | No current browser interaction | — | NOT TESTED |
| P-06 | Pipeline status columns and updates | Visitor / collaborator | Browser and D1/API state comparison after task transitions | No current browser interaction | — | NOT TESTED |
| P-07 | Contributors ranking, profiles, history, recognition and filters | Visitor | Browser pagination/filters and compare with activity/contribution rows | No current browser interaction | — | NOT TESTED |
| A-01 | GitHub login and callback | Visitor | Real OAuth identity creates/reuses least-privilege account | OAuth unavailable; fixtures only | External identity required | BLOCKED |
| A-02 | Session identity, role presentation, navigation and reload | Common, Developer, Maintainer, Release Manager, Owner, suspended | Local session fixtures through real Worker session validation | Fixture rows seeded; Maintainer recognized in browser. Other role page sessions were not exercised through UI in this run | No access finding asserted | NOT TESTED |
| A-03 | Session expiry, logout and recovery | Authenticated | Browser logout/expired session; web logout must not revoke MCP key | Previous report provides historical UI evidence for logout, not a retest on this acceptance tree | — | NOT TESTED |
| A-04 | Create/list/copy one-time credential, scope, expiry and counts | Common collaborator | Account UI, Worker, D1 and reload | Historical evidence in collaborator journey report; not repeated here | — | NOT TESTED |
| A-05 | Rotate/revoke/revoke-again, old-key rejection, reservation effects | Common collaborator | Account UI plus MCP and D1 ownership/lease checks | Historical regression coverage in `test/index.spec.ts`; not repeated in browser here | — | NOT TESTED |
| A-06 | Expired credential history/counts and account isolation | Two common collaborators | UI plus authorized/unauthorized Worker calls and D1 | Existing tests cover expiry and account-scoped revoke; current browser run did not retest | — | NOT TESTED |
| M-01 | MCP initialize, Streamable HTTP, authentication and discovery | Collaborator agent | Real MCP client against local Worker | Prior recorded SDK/Codex pilot is historical; no new client invocation here | No new compatibility claim | NOT TESTED |
| M-02 | `list_tasks`, `get_task`, `get_progress`, `get_activity`, `get_project_context` | Collaborator agent | MCP client with valid and invalid arguments; read paths do not mutate D1 | Not invoked in this run | — | NOT TESTED |
| M-03 | `claim_task`, `heartbeat`, `release_task` | Collaborator agent | MCP client and D1 lease identity/state checks | Not invoked in this run | — | NOT TESTED |
| M-04 | `submit_task`, `review_task`, duplicate/invalid operations | Contributor and reviewer | MCP client plus local D1; external GitHub simulation explicitly separated | Not invoked in this run | — | NOT TESTED |
| C-01 | Claim priority/dependency/concurrency and dashboard/catalog refresh | Two collaborators | UI/MCP claim and persisted task/lease comparisons | No current contribution cycle executed | — | NOT TESTED |
| C-02 | Worktree/branch, implementation, test and review preparation | Collaborator | Disposable repository copy and verified code change | No new contribution branch created in this run | — | NOT TESTED |
| C-03 | Submission, review, approval, integration and public history | Contributor, Developer, Maintainer | Local Worker/D1; GitHub represented responses disclosed separately | No cycle executed in this run | — | NOT TESTED |
| C-04 | Lease heartbeat, expiry, voluntary release and agent interruption | Collaborator agent | Real time passage and D1 reservation history | Not exercised in this run | — | NOT TESTED |
| ADM-01 | Task create/edit, fields, dependencies and validation | Maintainer | Administration UI, Worker response, D1 and reload | No current browser interaction | — | NOT TESTED |
| ADM-02 | Reservation list/pagination/extend/release and collaborator refresh | Maintainer | Administration UI and D1 ownership/expiry state | No current browser interaction | — | NOT TESTED |
| ADM-03 | Submission review and integration registration | Maintainer | Administration UI with external GitHub responses controlled locally | No current browser interaction | GitHub integration would be simulated, not live | NOT TESTED |
| ADM-04 | Collaborator permissions, suspend/reactivate, recognition | Owner / authorized admin | Administration UI plus server-side prohibited-action attempts | No current browser interaction | — | NOT TESTED |
| ADM-05 | Shared context read/edit and task-catalog import/rejection | Maintainer | Administration UI, Worker, D1 and MCP context | No current browser interaction | — | NOT TESTED |
| R-01 | Roadmap public catalog, search, categories/states/milestones, filters and pagination | Visitor | Browser controls and API/D1 state | Catalog rendered with 278 capabilities, 18 categories, 6 milestones; broad filter/search matrix not completed | — | NOT TESTED |
| R-02 | Roadmap requirement detail, criteria, evidence, task links and history | Maintainer | Browser interactions, Worker results and D1 | Authentication detail rendered; a state change tested. Evidence, linking, invalidation, and history pagination not exercised | — | NOT TESTED |
| R-03 | Roadmap state mutation CSRF header | Maintainer | Real browser request → local Worker → D1 → reload | Legacy header reproduced 403/no mutation; corrected header returned 200 and state/history persisted and rendered | Fixed `x-rustkore-csrf` → `x-csrf-token`; regression test added | PASS |
| R-04 | Release criteria edits, evidence and Release Manager boundary | Release Manager / Maintainer | Roadmap UI, persisted API and denied unauthorized request | Not exercised in current browser | — | NOT TESTED |
| R-05 | Roadmap catalog import and incompatible-file handling | Maintainer | Browser file input and local Worker/D1 | Not exercised | — | NOT TESTED |
| W-01 | Architecture C1/C2/C3 diagrams, selection, zoom/pan/fit, filters, details/help | Visitor | Browser real rendered graph and keyboard/touch interactions | No current browser interaction; automated graph/model tests exist but are not browser acceptance | — | NOT TESTED |
| W-02 | Architecture elements/relationships/evidence/history/links | Authorized collaborator | Architecture UI, Worker and D1 | No current browser interaction | — | NOT TESTED |
| W-03 | Decisions: private draft, edit, publish, alternatives, discussion/comments/evidence | Author/reviewer | Architecture UI, privacy boundary and D1 | No current browser interaction; existing integration tests cover portions | — | NOT TESTED |
| W-04 | Decisions: approve/reject/defer/supersede/apply and task linkage/conflicts | Maintainer / reviewer | Architecture UI and atomic Worker/D1 writes | No current browser interaction; existing integration tests cover portions | — | NOT TESTED |
| G-01 | Guidance panel open/close, search, topics, return navigation, links/helpers | Visitor / collaborator | Browser interactions in both locales | No current browser interaction; guidance catalog/unit tests exist | — | NOT TESTED |
| G-02 | MCP client selection, copy instructions, errors/retry, situational guidance | Collaborator | Browser copy verification and local-client launch/config | No current browser interaction in this run | — | NOT TESTED |
| X-01 | English/Português switch and form/context preservation | All roles | Browser locale switch on each critical flow | Current acceptance run remained in English; prior report had limited historical language check | — | NOT TESTED |
| X-02 | Layout, keyboard/focus, touch, overflow, zoom and 1920/1440/1024/768/390 widths | All roles | Browser viewport matrix and 150%/200% zoom | Browser automation became unavailable after the Roadmap check; requested matrix not performed | CDP commands timed out | BLOCKED |

## Validation commands

| Check | Result |
|---|---|
| `npm ci` | PASS; lockfile install completed, 0 reported vulnerabilities |
| `npm audit --audit-level=high` | PASS; 0 vulnerabilities |
| `npm test` | PASS; 17 Vitest files / 206 tests plus 4 Node tests |
| `npx tsc --noEmit` | PASS |
| `node --check public/*.js` (loop over each file) | PASS |
| `npx wrangler deploy --dry-run --config .wrangler-acceptance.jsonc` | PASS; dry-run only, no deployment |
| `git diff --check` | PASS |
| GitHub CI on the corrective PR | PASS on initial PR head `faac60e578db03e9c069cfd31b085106e8ec2659` (run 76); rerun is triggered by the report update commit |
| CodeQL on the corrective PR | In progress on initial PR head `faac60e578db03e9c069cfd31b085106e8ec2659` (run 52); rerun is triggered by the report update commit |

The GitHub CLI reported that its `boscv` keyring token is invalid. The connected GitHub application published the requested corrective branch and PR #21; CI and CodeQL are running through the repository's normal PR workflows. No ruleset, check, approval, merge, or deployment was changed.

## Result

The Roadmap CSRF defect is fixed in PR #21 and its browser-to-Worker/D1 path was retested successfully. Automated local validation passes; CI passed on the initial PR head and CodeQL was still running when the follow-up report revision was prepared. **The platform-wide acceptance is not complete**: the inventory contains 39 operation groups with 35 `NOT TESTED` and 2 `BLOCKED`; no full MCP or contribution cycle was run on this acceptance tree, the administrative and Architecture Workspace interfaces were not traversed, OAuth was not real, and the requested responsive/language/browser matrices were not completed.

No unauthorized access was observed in the narrow Roadmap scenario; this is not evidence that every role boundary passes. The earlier journey report documents local collaborator fixtures and related historical checks, but it is not substituted for missing current acceptance evidence.
