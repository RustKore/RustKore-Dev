# C-04 — Runtime-supervised reservations

Investigation date 2026-12-28 UTC. Scope and acceptance are tracked in
[#96](https://github.com/RustKore/RustKore-Dev/issues/96) and
[#97](https://github.com/RustKore/RustKore-Dev/issues/97). Both were open at
investigation time. The documentation-only [PR 95](https://github.com/RustKore/RustKore-Dev/pull/95)
was closed without merging. Its head was `091c97580223de0bf03d3bbc7deb082f2412330e`.
The initial coordinator baseline was RustKore/RustKore-Dev `main` at
`b9933e9088738e90c45bd80da8d39649ffd4b4c5`. During validation, `main`
advanced to `cb541b64d873f74b89cc9574876caecc60dfda51`. The commits were
rebased on that revision, and the real-runtime scenarios and automated checks
were repeated against the updated Worker and migrations.

## Findings

The historical Codex pilot in #96 ran for 239 seconds without a heartbeat
despite a 123-second recommended interval. Its lease was released before
expiry. That demonstrates an omitted client call, not a failed D1 renewal.
PR 95 also explains why an early `renewed:false` is a valid no-op.

For F01, the MCP activity history records a claim at 16:38:59 UTC on
2026-12-28 and a successful submission at 16:43:43 UTC for commit
`9ede603ce4659629f63029f81b3dc56ec83e2835`. The current task record reports
`submitted`, with the original lease deadline 16:48:59 UTC. PR 4 was
subsequently updated at 17:02 UTC, with head
`301d62fd3eb0e5eebbd1a6277a7c6fcb3731c7c4`. The recorded successful
submission is for the earlier commit. Once submitted, a task is no longer
`claimed` and heartbeat and submit must reject that lease even before its
timestamp expires. The available activity API does not record individual
heartbeat requests or their responses. The reported failed calls and any
earlier expired reservation cannot be timed or attributed conclusively from
these records. Worker request traces or client logs would be needed to
distinguish expiry from the post-submission state change for each failure.

## Boundaries

In `src/index.ts`, `mcp` handles stateless POST requests. `callTool` checks
the exact agent, task, lease, expiry, maximum lifetime, release requirements
and live credential in the conditional D1 update. `credentialCommitGuard`
rechecks authorization at commit time. The Worker does not schedule client
heartbeats. MCP transport availability cannot establish agent activity.
Neither a model's decisions nor an open process reliably schedules a call.
No Worker or D1 defect was established by the available F01 records.

The installed Codex CLI 0.172.0 exposes `turn.started` and terminal events
through `exec --json`. Claude Code 2.1.358 exposes hook responses and a
terminal result through `--print --output-format stream-json`. The adapter
uses the successful UserPromptSubmit hook response and the result for the
same session. These are scoped, one-turn execution signals. Interactive
approvals are disabled in the headless modes. A direct MCP connection,
existing IDE session or hosted agent does not gain supervision automatically.

## Implementation

`integrations/agent-supervisor/` owns the local turn, lease and shutdown.
The supervisor claims through the existing MCP tools and schedules renewal
outside the model's process. The adapter establishes activity from runtime
events, and stops renewal at the terminal event. A guardian watches Node IPC
and terminates the runtime when the supervisor disappears. On POSIX it
includes descendants in separate process groups. Windows uses taskkill.
The Worker remains authoritative. Renewal is conditional, early no-op
responses are accepted, and retries respect Retry-After and the local expiry
margin. Definitive rejection stops the runtime. Local checkpoints and
submission artifacts survive failure. An explicit resume revalidates the
lease. Expired work requires a fresh authorized claim.

The local run has a 24-hour cap, and the server's existing maximum lifetime
still applies. A live turn is not proof of development progress. The CLI
cannot distinguish every external wait. An intentionally reparented process
can escape ordinary process-tree cleanup. Untrusted workloads need OS
containment. Windows, interactive and hosted environments remain unverified.
Installation and recovery instructions are in
`integrations/agent-supervisor/README.md`.

## Validation

The real-runtime harness uses installed CLIs, a local Wrangler Worker and
isolated local D1. GitHub PR verification alone is a synthetic fixture.
Heartbeat calls come from the supervisor. The harness checks actual workload
completion and D1 submission state. Fault cases exercise a loopback transport
and real expiry followed by a new claim. No production resources are used.

The following checks ran on macOS 27.3.1, Apple M5, Node.js 26.13.1,
Codex CLI 0.172.0 and Claude Code 2.1.358. The integration tests use real
authenticated CLI processes and a local Worker/D1, with synthetic task data and
GitHub verification. They do not establish production deployment behavior.

| Scenario | Evidence |
| --- | --- |
| 1. Continuous execution beyond the lease | Both CLIs completed a 3,620-second blocking workload with repeated server renewals. |
| 2. Blocking command beyond heartbeat interval | The same workloads ran while the independent supervisor renewed. |
| 3. Prolonged work without model MCP calls | The workload made no MCP calls. Lifecycle supervision remained active. Model inference alone was not timed separately. |
| 4. Transient communication failure | A loopback 503 was retried during a real Codex run. Renewal and submission succeeded. |
| 5. Normal exit | Completed turns stopped renewal and submitted or released the lease. |
| 6. Abrupt process death | Killing the supervisor stopped the blocking tool. The lease expired. |
| 7. Definitive lease loss | A denied heartbeat stopped the runtime and its blocking tool. The local checkpoint remained. |
| 8. Concurrent agents | Two Claude runs with separate identities and worktrees submitted to the same local Worker/D1. |
| 9. Submission after prolonged execution | The 3,620-second Claude run submitted successfully. Codex validation is recorded below. |
| 10. Authorized recovery | After both crash and denial, the old lease was rejected and a fresh claim obtained a different lease ID. |

On the updated base, the final Codex run recorded 162 heartbeat responses and
26 effective renewals. Claude recorded 152 responses and 30 effective renewals.
Both ended with one persisted submission and a `submitted` task in local D1.
Each completed 3,613 workload iterations. The runs used a 3,620-second workload
and a local 235-second effective lease. An earlier Codex run renewed successfully
but returned empty submission fields. The fixture prompt was clarified to
authorize its synthetic PR explicitly, and the full 3,620-second Codex run then
passed. Empty or invalid submissions remain rejected by the supervisor.

`npm run lint`, `npm run format:check`, TypeScript checking, `npm test` and
`git diff --check` passed. The test suite included 745 Vitest tests and six
supervisor tests. Git on this host required the Command Line Tools executable
on PATH because the system shim reported an unaccepted Xcode license.

The separate local load harness claimed and heartbeated 1, 10, 50 and 100
distinct identities. At 100, claim took 308 ms and heartbeat took 163 ms for
the concurrent batches. Local D1 reported 34,498 rows read and 1,500 written
for claims, and 799 read and 400 written for heartbeats. These are local
measurements, not production latency or billing estimates.
