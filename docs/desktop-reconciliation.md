# Desktop reconciliation runbook

**State — prepared for review, unpublished.** This platform runbook describes the candidate changes only. The product specification belongs in [RustKore Desktop](https://github.com/RustKore/RustKore/blob/main/docs/desktop.md) and the general architecture in the product repository. The link is the intended permanent location after publication. D1 remains authoritative for operational task, decision, blocker and evidence states. Git holds technical contracts and the reviewed migration and import inputs.

## Architecture and decisions

Migration `0048_candidate_desktop_c4.sql` adds proposed logical Desktop boundaries and relationships, with Visual World marked future. Every new element is not implemented. The adapter uses the existing Application API boundary. This model does not approve a process, IPC, toolkit or plugin ABI. The migration preserves history and checks the expected parent revisions before inserting. If the guard fails, inspect the live model and revise the migration in a new reviewed change before applying it.

Review the following amendments against the existing decision records and their closure units. Preserve their IDs, history, evidence and actual states. These are proposed applications of existing decisions, and do not close any decision.

| Decisions | Proposed application | Evidence or remaining gate |
| --- | --- | --- |
| D18 | Modular Desktop, workspaces and initial operation scope | Review direction and usability; toolkit remains open |
| D17, D13, D58 | Common semantic API, session and generation identity, read-only projections | Approved Core contract units and stale-reference tests |
| D05, D57, D47 | Correlated outcomes and common manual/automation authority | Operation and mode contract evidence |
| D10, D26, D29 | Bounded consumers, diagnostics and measured cost | Approved retention and budgets with comparable workloads |
| D09, D30 | Logical boundaries and shared contracts | Physical topology and extension contracts remain open |
| D25, D28, D34 | Visual layout persistence and platform qualification | Recovery, supported targets and distribution evidence |
| D55, D19 | Optional visual editor and explicit configuration reload | Schema and conflict handling before editor work |
| D21, D37 | Toolkit and visual asset provenance | License review before reuse or distribution |
| D16, D36 | Optional external extensions and authority | Concrete use cases and security review |
| D56, D61 | Usability and acceptance | Reviewed task tests and criteria evidence |

## Planning references

The product [catalog](https://github.com/RustKore/RustKore/blob/main/docs/feature-roadmap.json) retains existing feature IDs. Import through the existing reviewed roadmap importer after authorization. The seven Desktop-only entries remain optional. Their existing release grouping is for catalog navigation and does not gate headless milestones.

| Reference | Existing catalog relationship | Dependency and release condition |
| --- | --- | --- |
| UI-00 | ui.graphical-interface | Isolated authorized audit of Playground, compatibility and license evidence |
| UI-01 | ui.graphical-interface | UI-00 and authorized test environment; compare toolkit/layout alternatives |
| UI-02 | ui.graphical-interface | UI-01 and experimental direction; optional simulated instances and workspaces |
| UI-03 | ui.session-management, ui.visual-map | MVP qualification, D13/D17/D47/D58 contract units and start approval |
| UI-04 | ui.route-view, ui.equipment-view, ui.skills-view, ui.dialogue-view | UI-03 and available semantic capabilities |
| UI-05 | ui.graphical-interface | UI-04, platform and distribution evidence under D28/D34 |
| UI-E1 | ui.graphical-interface | Independent need and platform study for advanced layout/windows |
| UI-E2 | ui.graphical-interface | D55/D19 and canonical schema, persistence and conflict tests |
| UI-E3 | ui.visual-map | D21/D37, authorized assets and bounded renderer evidence |
| UI-E4 | ui.graphical-interface | D16/D36/D30, concrete use cases and security evidence |

These keys do not create tasks or milestones. Before creating or linking a task, inspect the live registry for existing work. Record the affected task, reason, decision/contract/dependency, release evidence, current state and investigation link through the existing workflow. Keep blocked work unclaimable. Research resolving a decision must not depend on that decision closing. Desktop-only work must never block Foundation, Prototype, Alpha or MVP. UI-AC01–UI-AC17 remain unverified until evidence is reviewed.

## Authorized publication sequence

1. Review product and platform changes together, including the Playground audit, candidate decision amendments and current live revisions. Reconcile any drift before approval. Preserve private records and existing closure units.
2. Obtain authorization for the appropriate PRs and subsequent publication. After approval, record the actual product commit and catalog digest. Back up D1 through the established operational procedure before applying migrations. Apply the reviewed migration and import the matching catalog through the existing authenticated mechanisms. Recheck counts, IDs, history, dependencies and blocked-state enforcement. Stop on drift or partial failure and record the discrepancy.
3. Through the existing authorized context editor, reconcile the MCP context with the published revisions. Proposed wording describes Desktop as post-MVP, shared semantic API only, no toolkit or topology approved, optional isolated investigations and unchanged Foundation dependencies. Record actual published links and revisions only after verification.
4. After consolidation and approval, prepare a public Discord announcement linking the published product specification and relevant existing discussions. Describe the candidate direction and remaining questions. Do not expose private drafts or imply that discussion approves a decision. Preserve existing synchronization and deliberation settings. Do not reactivate disabled mechanisms.
5. Verify the published Git, C4, roadmap, task dependency, decision, MCP and Discord views independently. Record evidence and outstanding differences. Use reviewed forward corrections if needed. Prepared local changes do not establish remote publication or completion.

## Publication checks and discussion

After authorized task creation or discovery, use the existing architecture work-link workflow to associate the actual task with the relevant element, decision and feature. Use the roadmap task association workflow for feature progress. Do not create placeholder tasks or links to nonexistent IDs. Review the current Discord topic links for D18 and related public questions before posting. Where no suitable public discussion exists, request approval for a new one through the existing communication workflow.

Suggested public announcement after publication and approval

> RustKore Desktop is being planned as a post-MVP, modular native interface for session operation and supervision. The proposal uses the shared semantic Application API and read-only state projections. It keeps headless operation independent and leaves toolkit, physical topology and advanced extensions open for evaluation. The product specification and the relevant architecture discussions will carry the reviewed scope and remaining questions. Feedback on workflows, accessibility and resource budgets is welcome.

Attach the verified published specification and existing public discussion links when available. This text is a draft. It does not approve D18, a toolkit or any closure unit.

## Existing closure units to preserve

The candidate baseline identifies the following units. Confirm their live revisions and evidence before any authorized update. The Desktop addendum must preserve each unit's original scope and release gate.

| Decision | Existing unit keys | Desktop review boundary |
| --- | --- | --- |
| D18 | cli-baseline | Retain the CLI baseline. Review the Desktop direction separately without closing the CLI unit |
| D17, D13, D58 | application-api, session-state, readiness-baseline, inventory-readiness | UI-03 uses approved semantic contracts; UI-04 respects inventory readiness |
| D05, D57, D47 | operation-baseline, send-boundary, control-modes | UI-03 controls use the same authority and outcomes |
| D10, D26 | bounded-runtime, diagnostics-baseline | Validate presentation load and diagnostics independently |
| D09, D30 | session-topology, engineering-contracts | No physical topology or external ABI is selected |
| D25, D28, D34 | secret-storage, initial-targets, target-homologation, public-distribution | Layout storage excludes secrets. Platform and distribution qualification remain separate |
| D55, D19 | visual-config, reload | UI-E2 requires schema and reload review |
| D21, D37 | license, minimum-data, logistics-data | Review toolkit and asset provenance for the applicable scope |
| D16, D36 | extension-system, security-baseline | UI-E4 requires its own threat and capability evidence |
| D29, D56, D61 | performance-baseline, performance-acceptance, config-usability, acceptance-foundation, acceptance-prototype, acceptance-alpha, acceptance-mvp | Set Desktop-specific budgets and usability evidence without changing MVP gates |

Unit keys above are grouped by decision in the listed order. Candidate baseline units remain pending until the authorized workflow records sufficient evidence. No Desktop-only unit is a prerequisite for the headless milestones.

For controlled MVP and Desktop rollout, see [the integration runbook](mvp-integration-runbook.md).
