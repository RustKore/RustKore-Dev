# Autonomous heartbeat investigation

Date: 2026-12-18 (UTC)

Repository: `RustKore/RustKore-Dev`

Branch: `claude/autonomous-heartbeat`

Base inspected: `origin/main` at `f4999844b92165039bf0c42d85da5036083269cf`

## Decision

**C-04 remains BLOCKED.** The platform can renew an eligible lease atomically, and D1 expiry/reassignment bounds an abandoned reservation. The current clients and transport do not provide a portable, deadline-bound activity signal that can invoke renewal while the model is processing without a tool call. No platform-side change can safely infer that signal from an open connection, an MCP `ping`, a live helper process, a Cron invocation, or elapsed time.

The acceptance criterion is unchanged. This investigation does not mark the prolonged 60-minute scenario as passed, and does not claim a new real-client 60-minute test. The report retains the previously recorded real Codex observations as evidence of the client omission. Claude and Codex CLI are installed locally (`Claude Code 2.1.339`, `Codex CLI 0.172.0`), but an isolated, real-client, 60-minute run was not performed because the present integration has no autonomous renewal path to validate. Running a timer or sending periodic MCP calls just to satisfy the criterion would be an invalid test.

## Reproduced failure and timeline

The failure under C-04 is omission of autonomous client renewal during active work, not a failed D1 renewal. The historical real-client pilot in `docs/functional-acceptance-report.md` records a direct reproduction with a local Worker and isolated D1:

| UTC | Observation |
|---|---|
| 2026-12-05 19:36:18 | Real Codex CLI claimed a disposable task. D1 recorded `status=claimed`, one agent and lease ID, initial `lease_until=19:46:18`; `claim_task` returned `heartbeatIntervalSeconds=123`. |
| 19:36:18–19:40:17 | Codex performed active local implementation and test work for 239 seconds, exceeding the returned 123-second interval. Worker trace had no `heartbeat` call. The lease fields did not change and no renewal was attempted. |
| 2026-12-05 19:40:17 | Codex called `release_task`; Worker returned `released:true`; D1 cleared assignee/lease fields and recorded `task.released`. |

This reproduces the missing autonomous call while the reservation remains valid. It does not reproduce a valid renewal failing, nor prove that the same client can maintain a lease for 60 minutes. Separately, prior real Codex runs recorded effective `renewed:true` responses when the model did call after the renewal threshold. Deterministic Worker/D1 tests also cover repeated renewals, maximum lifetime, expiry, stale/foreign leases, revocation and retryable storage errors; those tests establish coordinator behavior, not client autonomy.

An earlier 139-second `renewed:false` observation was originally misclassified as a failure. The lease's 300-second renewal threshold explains that response: before the threshold, `renewed:false` is the expected no-op. This was an acceptance interpretation defect and is not the C-04 root cause.

## Lifecycle and security findings

### Session, credential and lease are separate

- The platform's web session is used for browser authorization and credential issuance. It is not the MCP agent's runtime session.
- MCP credentials are bearer tokens. `authenticate()` in `src/index.ts` checks token hash, revocation, expiration, collaborator suspension/closure and identity. The lease mutation also rechecks these conditions in D1 at commit time through `credentialCommitGuard()`.
- An agent identity is bound to its credential's `agent_id`. Heartbeat additionally requires the exact task ID and lease ID, `status='claimed'`, matching `assignee_agent_id`, a live lease and live maximum lifetime.
- A legitimate heartbeat only confirms a caller with current authorization still owns that specific lease. It does not prove task progress. The worker's atomic conditional `UPDATE` does not revive an expired, released, revoked, reassigned or maximum-expired reservation; duplicate or too-early calls are no-ops.
- The MCP transport session, if a client has one, is not the D1 reservation. The current Worker returns no `MCP-Session-Id`, only accepts POST at `/mcp`, and has no persistent transport-session table. Its `ping` is a single JSON-RPC request, not an ongoing presence guarantee.
- A live AI process, an open terminal, a TCP/SSE connection and a live supervisor are each weaker than an explicit runtime activity signal. None is treated here as proof that an agent remains active. Task progress remains a separate property from both presence and reservation ownership.

### Cause classification

| Layer | Finding |
|---|---|
| Coordinator / D1 | No heartbeat defect was reproduced. Conditional ownership and expiry checks make renew, expire, release, revoke and reassignment safe against stale ownership. Existing tests cover state transitions and concurrency. |
| MCP transport | Structural limitation. Requests are client initiated. This Worker does not retain a stream or session and has no timer callback attached to an agent. Standard MCP `ping` checks protocol responsiveness when called; it does not schedule a client request or attest agent activity. |
| Codex client | Directly observed omission during the 239-second active turn despite the 123-second recommended interval. Codex lifecycle hooks are event driven. Current hooks include per-model-request events, but they are not a periodic timer and no hook can interrupt an in-flight request with a renewal deadline guarantee. |
| Claude Code client | Hooks are event driven (session, turn, and tool events). They do not provide a portable periodic callback during an arbitrarily long model request. Session hooks can support best-effort cleanup, not guaranteed renewal. |
| Acceptance procedure | It correctly requires effective renewals and prolonged real work. The earlier `renewed:false` interpretation was wrong; the later active-work omission is real. The required 60-minute real-client case remains untested and must remain so in the status. |
| Environment | This task ran on a local isolated branch. No production Worker, D1, credentials, integrations or deployments were accessed. A 60-minute external model run was not started. |

## Why candidate fixes were rejected

| Option | Result |
|---|---|
| Worker Cron or scheduled server writes `lease_until` | Rejected. This would be unilateral server renewal and falsely equate task age or a credential row with agent presence. It could keep abandoned work reserved. |
| Increase lease duration | Rejected. It masks missed renewal and delays safe reassignment; it does not provide autonomous presence or solve indefinitely abandoned reservations. |
| MCP `ping`, open transport/session, or SSE keepalive | Rejected. The current endpoint is stateless and POST-only. Even where a client holds an MCP transport session, transport responsiveness is not agent presence or progress. |
| Prompt reminders or periodic model calls | Rejected. They make the model responsible for infrastructure and are not deterministic. They would invalidate the requested no-model-intervention criterion. |
| Per-client lifecycle hooks alone | Rejected as a guarantee. Claude and Codex expose event hooks, but no common heartbeat timer contract. Hooks also depend on client configuration/trust and can fail or be unavailable in hosted surfaces. |
| Local process supervisor / MCP relay | Not implemented. It could bridge an explicit client busy/idle signal to the existing heartbeat API, retain the existing credential and exact lease identity, interrupt work on definitive lease loss, and fall back to server expiry on outage. Today no supported, cross-client busy/idle contract lets such a process distinguish active reasoning from a waiting, hung, orphaned or otherwise inactive session. Process liveness alone is explicitly insufficient. A relay also adds installation, secret handling, process management, and support cost, so it needs an approved interface and client-surface scope first. |

## Required architecture to unblock C-04

The missing interface is an authenticated client-runtime activity contract, not a new server timer. A future client integration must provide explicit transitions such as `active`, `waiting`, `idle`, `interrupted`, and `ended`, tied to the exact authenticated agent and current lease. A small local adapter may then use the returned interval with bounded retries and jitter; it must stop at expiry, on revocation, on lease mismatch, or when the runtime reports idle/end. The server remains authoritative and every heartbeat continues through the existing D1 conditional update.

Before implementation, select and verify a supported integration path for both Claude and Codex surfaces. It must specify how busy state survives long inference, approval waits and external operations; how an orphaned adapter is detected without treating a persistent client process as an active agent; how the credential reaches the adapter without being logged or copied to another agent; and what happens when hooks, networking, or the host restart. MCP alone does not define these client runtime semantics. Until those contracts are available and independently validated, an implementation would either remain best effort or violate the presence/security requirements.

## Operational estimate for a future timer (not measured)

The current default recommended interval is 120 seconds, with per-claim jitter. If a client adapter made one Worker call at that cadence, the call estimate is `agents × 30 heartbeats/hour`. Based on the existing 600-second lease and 300-second renewal threshold, a continuously eligible lease would need roughly 12 effective lease updates/hour after the first renewal window. These are estimates from configuration, not benchmark or production measurements. Each heartbeat request also executes authentication and the conditional D1 mutation path; early heartbeat requests are no-op updates. No additional Worker, D1 database, table or scheduled invocation is needed if a client adapter can call the existing tool.

| Simultaneous agents | Worker requests/hour | D1 authentication reads/hour (estimate) | Effective lease writes/hour (estimate) | Worker requests/day |
|---:|---:|---:|---:|---:|
| 1 | 30 | 30 | 12 | 720 |
| 10 | 300 | 300 | 120 | 7,200 |
| 50 | 1,500 | 1,500 | 600 | 36,000 |
| 100 | 3,000 | 3,000 | 1,200 | 72,000 |

The 100-agent estimate alone is below the currently documented Workers Free allowance of 100,000 requests/day, but it excludes every other platform request and other account Workers. The current Workers Standard plan includes 10 million requests/month; a 100-agent timer alone is approximately 2.16 million requests/month. D1 storage/compute cost and production latency are not measured here. Cloudflare currently documents that D1 reads/writes execute under Worker CPU/memory limits, and its rough query guidance is under a millisecond for indexed reads and several milliseconds for writes; actual latency depends on load and should be measured before any capacity claim. A 120-second per-agent cadence stays below the existing per-collaborator heartbeat rate bucket; distributed starts require jitter, and retries must honor `Retry-After`, stop before `lease_until`, and use capped exponential backoff plus jitter.

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [Codex hooks](https://developers.openai.com/codex/hooks/), [Claude Code hooks](https://code.claude.com/docs/en/hooks), [MCP transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

## Validation and disposition

- Confirmed current lease implementation and public MCP descriptions in `src/index.ts`, MCP helper contracts in `src/mcp-tools.ts`, current D1 schema/migrations, cron configuration in `wrangler.jsonc`, and historical C-04 evidence in `docs/functional-acceptance-report.md` and `docs/operational-simulated-acceptance.md`.
- Confirmed both real client executables are installed. No 60-minute real-client test was run, and no simulated-time result is substituted for one.
- Local validation on this documentation-only branch: `npm ci` (0 reported vulnerabilities), `npm run lint`, `npm run format:check`, `npx tsc --noEmit`, `npm audit --audit-level=high`, `npm test` (663 Vitest and 89 Node tests), `npm run test:discord-browser`, `npm run test:acceptance` (51/51 local migrations, 663/663 Vitest, 89/89 Node, 52/52 rendered Chromium), `npx wrangler d1 migrations apply rustkore-db --local`, `npx wrangler deploy --dry-run`, and `git diff --check` passed. The automated acceptance report retains real autonomous-agent heartbeat as not run and C-04's prior result; this addendum classifies the current structural limitation as BLOCKED. On PR #95, CI `validate` and both CodeQL PR analyses passed; CodeQL's `main` analysis was skipped as expected for a pull request.
- No code, schema, client configuration, credential, production resource or acceptance criterion was changed.
- Final C-04 disposition for this investigation: **BLOCKED**, with the previous observed Codex heartbeat omission retained as evidence. Re-open implementation when a real, authenticated client activity signal and cross-client lifecycle scope are available. The existing D1 expiry safety remains active.
