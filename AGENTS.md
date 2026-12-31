# RustKore-DEV agent instructions

## Institutional responsibilities

- Own the complete assigned objective. Treat explicit criteria as the minimum and identify indispensable implicit work within the authorized scope. Do not take over dependent tasks.
- Deliver a concrete, verifiable artifact usable by downstream work. Match evidence to the nature and risk of the work. Record limitations, uncertainty and real blockers.
- Before submission, compare the delivered artifact with the objective and criteria. Check for omissions, inconsistencies and unsupported claims.
- Independent reviewers assess the artifact against the original objective, actively seek missing work and record evidence and reasons for their decision. Reject incomplete work with actionable findings.
- Follow the Definition of Done and the applicable authorization and governance rules. Commits, PRs, passing tests and automated reviews alone do not establish completion.
- Protect credentials and private data. Respect authorized scope, approvals and security boundaries throughout development, release, production and maintenance.

## Sources and responsibilities

- This file contains permanent engineering and contribution rules. Architectural documents and decisions define technical contracts.
- RustKore-DEV and its MCP coordinate RustKore software tasks, dependencies, leases, submissions and reviews. Follow the repository-specific workflow below.
- Individual configuration supplies credentials and local tools. Keep secrets outside version control and do not use local preferences to override project rules.


## Repository scope and workflow

This repository contains RustKore-DEV, the coordination platform. Changes to this platform are coordinated independently through the maintainer's direct instructions and GitHub: use an isolated branch or worktree, run the applicable local checks, prepare a pull request, and wait for independent review. The RustKore software repository's task reservation workflow through the RustKore MCP applies only to work on that software; do not register RustKore-DEV maintenance as a RustKore software task or claim a software task for platform work. Platform changes must preserve the MCP service's existing authorization, task, reservation, review, and integration behavior unless a separately approved platform change explicitly requires otherwise.

STOP. Your knowledge of Cloudflare Workers APIs and limits may be outdated. Always retrieve current documentation before any Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, AI, or Agents SDK task.

## Docs

- https://developers.cloudflare.com/workers/
- MCP: `https://docs.mcp.cloudflare.com/mcp`

For all limits and quotas, retrieve from the product's `/platform/limits/` page. eg. `/workers/platform/limits`

## Commands

| Command | Purpose |
|---------|---------|
| `npx wrangler dev` | Local development |
| `npx wrangler deploy` | Deploy to Cloudflare |
| `npx wrangler types` | Generate TypeScript types |

Run `wrangler types` after changing bindings in wrangler.jsonc.

## Local Explorer (Debugging & Inspection)

When running `npx wrangler dev`, a Local Explorer API is available for inspecting and debugging local Workers, bindings, and storage state. The API base URL is printed in the terminal when the dev server starts.

Key endpoints (relative to the dev server URL):

| Endpoint | Description |
|----------|-------------|
| `GET /cdn-cgi/local/explorer/api/local/workers` | List local Workers and their bindings |
| `GET /cdn-cgi/local/explorer/api/storage/kv/namespaces` | List KV namespaces |
| `GET /cdn-cgi/local/explorer/api/d1/database` | List D1 databases |
| `GET /cdn-cgi/local/explorer/api/r2/buckets` | List R2 buckets |
| `GET /cdn-cgi/local/explorer/api/workers/durable_objects/namespaces` | List Durable Object namespaces |
| `GET /cdn-cgi/local/explorer/api/workflows` | List Workflows |
| `POST /cdn-cgi/local/explorer/api/local/observability/query` | Run a read-only SQL query (SELECT/WITH only) over captured request traces and console logs. Tables: `spans`, `logs` (read attributes via `json(attributes)`). Example: `curl -X POST <base>/cdn-cgi/local/explorer/api/local/observability/query -H 'Content-Type: application/json' -d '{"sql":"SELECT service, name, outcome, duration_ms FROM spans WHERE parent_id IS NULL LIMIT 20"}'` |
| `POST /cdn-cgi/local/explorer/api/local/observability/clear` | Clear all captured traces and logs |

If the routes above don't cover what you need, fetch the full OpenAPI schema (large - use only as a last resort): `GET /cdn-cgi/local/explorer/api`

Use the Local Explorer to debug issues by inspecting storage state (KV keys, D1 rows, R2 objects, DO storage), viewing Worker bindings, and querying request traces and logs captured during the dev session.

## RustKore project constraints

- The Worker is the task coordinator and stateless MCP Streamable HTTP endpoint. Keep authoritative task and lease transitions in D1.
- Run `npx wrangler d1 migrations apply rustkore-db --local` and `npm test` for local validation. Never use `--remote` or deploy as part of validation.
- Keep credentials in Workers secrets or local `.dev.vars`; never commit credentials, source patches, or agent logs to D1.
- Preserve conditional/batched D1 writes around claim, submission, and review so quota or database errors cannot leave partial task transitions.
- Keep queries indexed and paginated. Respect Free limits even when testing Paid compatibility; load tests must use local D1.

## Stable loading as a platform requirement

- Keep page structure, headings, navigation, and controls stable from the first render. Resolve locale before translated content is exposed, without withholding unrelated static content.
- Reserve responsive space using the same layout rules as the final content. Loading placeholders must not show invented counts, states, roles, or permissions and must transition cleanly to success, empty, error, and retry states.
- Mark async regions with `aria-busy` while loading, keep decorative placeholders hidden from assistive technology, and respect `prefers-reduced-motion`. Do not block the full page behind a splash screen or overlay.
- Start independent public requests in parallel where practical. Never put private or authorization-dependent responses in a shared public cache; preserve the freshness of operational state.
- For changes to loading or page geometry, add browser regression coverage using `PerformanceObserver` and target viewports 320, 390, 768, 1280, and 1470 px in English and Portuguese. Include relevant delayed, failed, and authenticated states, and keep controlled CLS at or below 0.02 with no horizontal overflow.
- Compare LCP with the same browser, viewport, cache state, network profile, route, and data between baseline and changed builds. Record the configuration and results; do not claim a performance improvement from uncontrolled measurements.

## Node.js Compatibility

https://developers.cloudflare.com/workers/runtime-apis/nodejs/

## Errors

- **Error 1102** (CPU/Memory exceeded): Retrieve limits from `/workers/platform/limits/`
- **All errors**: https://developers.cloudflare.com/workers/observability/errors/

## Product Docs

Retrieve API references and limits from:
`/kv/` · `/r2/` · `/d1/` · `/durable-objects/` · `/queues/` · `/vectorize/` · `/workers-ai/` · `/agents/`

## Best Practices (conditional)

If the application uses Durable Objects or Workflows, refer to the relevant best practices:

- Durable Objects: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Workflows: https://developers.cloudflare.com/workflows/build/rules-of-workflows/

## Submission review and integration
- A submission retains its original SHA and PR URL. The PR may advance while the task remains submitted or approved.
- Independently inspect the current PR head and pass its full SHA as `reviewedCommitSha` when accepting with `review_task`. Record the evidence and reasons in the comment.
- If the original history was rewritten, verify the PR identity and rewritten artifact before explicitly setting `regularizeHistory` with a justification. Review the new head again after any approval becomes stale.
- Integration requires the merged PR head to match the latest independently approved SHA. Preserve earlier review events and never review your own submission.
