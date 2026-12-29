# Local reservation supervisor

The supervisor runs one non-interactive Codex or Claude Code turn per reservation.
It claims through the existing RustKore MCP endpoint and renews only after a
runtime lifecycle event. The Worker and D1 retain all ownership and expiry
checks. No server timer, new binding, migration or deployment is required.

## Setup

Install Node.js 22 or later and the desired authenticated CLI. Run from a
trusted local checkout with the agent's normal permissions. The supervisor
requires an individual RustKore collaborate credential bound to the agent.
Set `RUSTKORE_MCP_URL` to the HTTPS MCP endpoint and inject
`RUSTKORE_MCP_TOKEN` through your secret manager. HTTP is accepted only on
loopback for local testing. Do not put tokens in command arguments, files
committed to Git, or logs.

```sh
node integrations/agent-supervisor/run.mjs --provider codex --cwd /path/to/worktree
node integrations/agent-supervisor/run.mjs --provider claude --cwd /path/to/worktree --claude-settings /path/to/settings.json
```

The default releases the reservation when the turn finishes and preserves local
work. Add `--submit` only when authorized to submit a PR. Both clients return
a structured result, which the supervisor saves locally. The Worker validates the PR,
commit, author, current lease and release requirements before accepting it.
A failed or ambiguous submission is reported and its checkpoint is retained.
Check task state before retrying an ambiguous submission.

Configure the CLI's permissions and repository access in the usual way.
Claude runs with permission prompts disabled and denies tools requiring
approval. Supply a trusted `--claude-settings` file for narrowly scoped
permissions if needed. Codex uses its workspace-write sandbox. Publication
permissions remain a separate operator responsibility. The supervisor does not
grant GitHub access. Use a separate credential and worktree for each agent.

## Recovery and boundaries

Checkpoints live under `.rustkore-agent/` in the worktree by default. The
directory must be private. `--state-dir` selects another private directory.
Checkpoints contain task and lease identifiers but never the bearer token.
A lock records the supervisor and guardian PIDs. After a crash, verify both
processes have stopped before removing the checkpoint's `.lock` directory.
Then use `--resume /path/to/checkpoint.json` with the same provider, worktree
and credential. Resume first asks the Worker to validate the exact lease.
Expired leases cannot be revived. For expired work, inspect the local changes
and start a new authorized claim with `--expect-task ID`. A different task
is released if selected. An existing reservation is never silently taken over.

The guardian watches the supervisor's IPC channel and terminates the runtime
on disconnect. On POSIX it also enumerates and terminates descendant processes
that may have separate process groups. On Windows it uses `taskkill /T`.
The guardian never renews leases. A failed renewal is retried with bounded
backoff and Retry-After while there is time before expiry. A definitive
rejection, stop request, or expiry safety margin stops the runtime. Normal
completion stops renewal and either submits or releases. The server's maximum
lease lifetime remains enforced. The supervisor also caps a run at 24 hours.

This supports supervised, local, non-interactive CLI runs. An existing
interactive IDE, hosted session or arbitrary direct MCP client is not
automatically supervised. Lifecycle events establish an in-flight turn.
They do not prove code progress or distinguish every external tool wait.
Interactive approvals are disabled in these modes. A tool that deliberately
detaches and reparents itself can escape ordinary process-tree cleanup;
use an OS sandbox or container for untrusted workloads. An orphaned
supervisor cannot renew beyond the server lifetime and local run deadline.
Windows and hosted surfaces require independent validation.

## Validation

The default test suite includes deterministic renewal and guardian tests.
The opt-in integration harness runs installed real CLIs against an isolated
local Wrangler Worker and local D1. It creates synthetic credentials and
replaces only GitHub PR verification with a local fixture. It never uses
production D1 or deploys.

```sh
node --test test/agent-supervisor/supervisor.test.mjs
node test/agent-supervisor/real-runtime.mjs --provider codex --seconds 3620
node test/agent-supervisor/real-runtime.mjs --provider claude --seconds 3620
node test/agent-supervisor/real-runtime.mjs --provider claude --seconds 15 --concurrent
node test/agent-supervisor/real-runtime.mjs --provider codex --seconds 140 --fault transient
node test/agent-supervisor/real-runtime.mjs --provider codex --seconds 140 --fault deny
node test/agent-supervisor/real-runtime.mjs --provider codex --seconds 140 --fault crash
```

The real tests consume model usage. The fault tests wait for actual lease
expiry and verify that a fresh claim has a new lease ID. The long tests require
a CLI allowed to run the fixture's blocking shell command. They use the
existing client permission mechanisms and do not bypass approvals.
