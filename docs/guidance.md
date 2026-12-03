# Guidance content and maintenance

The help panel is an optional, searchable companion to the existing interface. Its content is local and versioned; it does not call a search or translation service. `public/guidance/catalog.mjs` holds stable topic IDs, translated titles and summaries, search terms, categories, related topics, and routes. `public/guidance/domains/*.mjs` holds the deeper EN/PT-BR explanation, steps, examples, common problems, and source links. The panel loads a domain module only when a user opens a topic in that domain.

## Knowledge inventory

| Subject | User need and likely misunderstanding | Verified source | Interface location and guidance |
| --- | --- | --- | --- |
| Project purpose and repositories | Distinguish the Rust client from this coordination platform; avoid presenting RustKore as OpenKore's official successor | Platform `README.md`; OpenKore master README | Get Started first step; project topic in the global panel |
| Identity, credentials, and scopes | Sign in, issue a one-time bearer credential, choose least privilege, rotate or revoke it; separate MCP scopes from GitHub access | `src/index.ts` OAuth, token, capability handlers; `public/index.html` Account | Get Started disclosures; Account contextual helper; credential and scope topics |
| MCP client setup | Follow the correct remote HTTP configuration for Codex, Claude Code, or VS Code Copilot without confusing clients or sharing secrets | Official Codex, Claude Code, and VS Code MCP documentation | Get Started client selection and copyable per-client examples |
| Connection diagnosis | Confirm authentication with read-only calls and distinguish client setup, credential, permissions, rate limit, and service availability | MCP handler/tool definitions in `src/index.ts`; each client's official troubleshooting docs | Get Started verification disclosure and copied read-only prompt |
| Tasks and dependencies | Understand filters, states, acceptance criteria, and claim selection; avoid assuming `claim_task` accepts a chosen ID | `taskClaimEligibleSql`, `claim_task`, dashboard state mapping in `src/index.ts` | Tasks helper, Get Started disclosure, task lifecycle article |
| Reservations and pipeline | Maintain an active lease, handle expiry/rate limits/release, and distinguish submission, independent review, approval, integration, and release | MCP handlers and dashboard state SQL in `src/index.ts`; task/lease migrations | Pipeline helper; reservations and pipeline articles |
| Contributors and activity | Interpret integrated work, review and reservation counts without inferring current human or agent productivity | Dashboard markup in `public/index.html`; dashboard queries in `src/index.ts` | Contributors topic and contextual knowledge panel |
| Functional Roadmap | Locate capabilities and criteria; separate functional coverage from cumulative release acceptance | `public/roadmap.js`, Roadmap endpoints in `src/index.ts`, feature/release migrations | Roadmap contextual helper and guide |
| Architecture Workspace | Read C1/C2/C3 and relationship views; formulate decisions while keeping private drafts, approval, application, and implementation distinct | `src/architecture.ts`, `public/architecture.js`, architecture migrations | C4 and decision helpers; two architecture topics |
| Administration and recovery | Understand preconditions and consequences for task edits, reservation actions, submissions, collaborators, imports, and shared context | Protected admin endpoints in `src/index.ts`; forms in `public/index.html`; `docs/feature-roadmap-admin.md` | Admin helper and administration reference; operational labels remain visible in forms |

## Add or update a topic

1. Add the stable semantic ID, category, route, related IDs, English/Portuguese title and summary, and English/Portuguese search aliases in `catalog.mjs`.
2. Add the topic body to the module named by the category in `domains/`. Keep operational identifiers, API names, commands, and code examples unchanged between locales.
3. Cite the platform source paths or official client documentation that supports operational claims. Do not add private drafts, credentials, or unverified client support claims.
4. Add `data-guidance-open="topic.id"` to a contextual button or `data-guidance-inline="topic.id"` to an optional Get Started disclosure when it belongs there. Avoid attaching help to every field.
5. Run `npm test` and the checks listed in the task report. The catalog suite checks duplicate IDs, missing topics and translations, dangling relationships, route targets, and helper references.

Recheck task eligibility, lease, permission, and state descriptions whenever `src/index.ts`, the related migrations, or protected forms change. Recheck client examples against the linked official docs before changing them. Operational duration values stay in server responses/configuration; guidance points readers to returned values instead of duplicating defaults.

## Research record for this delivery

- RustKore-DEV baseline: `origin/main`, commit `202ef7012709d93d8b783a5d97efdec291d1617f`, fetched and inspected 2026-12-03. Relevant contracts include `src/index.ts` (`taskClaimEligibleSql`, `claim_task`, `heartbeat`, `submit_task`, `review_task`, credential authorization, dashboard mapping, and protected administrative handlers), `src/architecture.ts` (decision classes and visibility), plus `public/index.html`, `public/app.js`, `public/roadmap.js`, and `public/architecture.js`.
- Required moving reference: official repository `https://github.com/OpenKore/openkore`, branch `master`, inspected commit `fdd91ac646b26d1629bed82156a75e91e68b8efc`, observation date 2026-12-03, path `README.md` (project description and official/non-affiliation boundary). No upstream code or data was incorporated.
- Client references checked 2026-12-03: [Codex MCP](https://developers.openai.com/codex/mcp/), [Claude Code MCP](https://code.claude.com/docs/en/mcp), [VS Code MCP configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), and [VS Code server management](https://code.visualstudio.com/docs/agents/run/manage-mcp-servers). The instructions are documentation-reviewed, not live-client connection tests.
