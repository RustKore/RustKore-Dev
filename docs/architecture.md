# RustKore Architecture Workspace

The Architecture page now presents the C4 model (C1/C2/C3) and an index of open/closed questions linked to Discord topics. The C4 model is public; the question index requires a signed-in RustKore session (`GET /api/architecture/questions` returns 401 to visitors). Community discussion is in Discord; authorized maintainers manually update the index and architecture model. Participation does not require platform sign-in. See [the current operating model and reactivation conditions](platform-simplification.md).

The formal proposal, alternative, comment, review and approval workflow belongs to RustKore-DEV and remains separate from Discord. Its existing site feature gate stays off unless changed through a separately reviewed product decision. Discord comment synchronization was removed from the active Worker and Gateway; its old migrations and records remain preserved for audit and compatibility. The simplified public question index does not surface private drafts. See the [current Discord operating model](discord-operating-model.md).

## Run locally

From the RustKore-Dev checkout:

```sh
npm ci
npx wrangler d1 migrations apply rustkore-db --local
npm run demo:local
npm run dev
```

Open `/architecture.html`. The local migration populates the public architecture baseline and the existing roadmap catalog. `demo:local` adds synthetic local task activity for Overview and task pages. No remote database is used by these commands.

For an isolated local database, pass the same Wrangler persistence directory to both migration and dev commands, for example:

```sh
npx wrangler d1 migrations apply rustkore-db --local --persist-to /tmp/rustkore-architecture
npx wrangler d1 execute rustkore-db --local --persist-to /tmp/rustkore-architecture --file=scripts/seed-local-demo.sql
npx wrangler dev --port 8790 --persist-to /tmp/rustkore-architecture
```

Writes use the existing authenticated GitHub session and organization capabilities. The local browser does not bypass sign-in or simulate privileges. API integration tests create synthetic users and stub the GitHub organization responses.

## Persistent model

Migration `0017_architecture_workspace.sql` creates:

- `architecture_elements` for software systems, people, external systems, containers, components, and data stores, with one parent hierarchy, responsibilities, boundaries, contracts, definition status, implementation status, revision, and archival timestamp.
- `architecture_relationships` for directed structural, operational, contract, and dependency relationships.
- `architecture_decisions`, `architecture_alternatives`, element and decision links, private/public visibility, discussions, proposed change sets, approval snapshots, and frozen content hashes.
- `architecture_history` and `architecture_evidence` for collaborative revisions and implementation evidence.
- `architecture_work_links` for many-to-many connections to existing tasks and roadmap features.

Migration `0021_architecture_context_and_ownership.sql` reframes the C2 as the candidate `RustKore Headless Application` container, places CLI / Presentation and runtime responsibilities inside it, and retains archived records for superseded containers or unsubstantiated storage boundaries. Process, thread, service, and crate topology remain undecided. The active C3 components keep their responsibility groups and stable IDs. The public migration set seeds only the 12 selected public decisions. Private proposals are created by an authorized collaborator through the existing workspace flow; private draft text is not seeded by repository migrations.

## Permissions

| Capability | Public | Collaborator | Maintainer | Organization Owner |
| --- | --- | --- | --- | --- |
| Read public architecture and discussion | Yes | Yes | Yes | Yes |
| Read own private draft | No | Yes | Yes | Yes |
| Propose and discuss | No | Yes | Yes | Yes |
| Edit/introduce/archive model elements and relationships | No | No | Yes | Yes |
| Review, approve, reject, defer, or supersede decisions | No | No | Yes | Yes |
| Apply approved model changes or create/link tasks | No | No | Yes | Yes |
| Extra architectural authority from Release Manager membership | No | No | No | No |

All mutations require same-origin CSRF validation and a current web session. Capability checks use the existing GitHub organization authorization. Suspended collaborators cannot create sessions; expired sessions fail at commit time. Private drafts, comments, related-element results, and work links are filtered before public response construction.

## Decision and implementation flow

Collaborators can prepare private drafts, publish proposals, describe alternatives and evidence, and discuss open decisions. Maintainers and Owners can record a conclusion tied to one selected alternative. Approval stores the reviewed content and a content hash. A later explicit apply action atomically applies the approved change set after checking model revisions. Approval alone does not change implementation status.

Maintainers can record HTTPS implementation evidence and update an element's implementation status separately. A decision can link to existing tasks or features; creating a task from an approved decision is explicit and uses the existing task creator and activity history. The database prevents multiple derived tasks for the same decision.

## Validation

Run the project suite and type check:

```sh
npm test
npx tsc --noEmit
```

The PNG files in `docs/architecture/` are historical visual references from an earlier architecture revision. They predate the current C2 candidate application boundary and CLI / Presentation component. Use the local preview to inspect the current C1, C2, and C3 model; the references are retained only to compare changes across revisions.

## Scope and limits

The interface remains a curated architecture workspace rather than a general graph editor. It does not add voting, persistent approvals outside the existing GitHub Maintainer/Owner capabilities, live multiuser synchronization, automatic task or roadmap mutations, or code dependency discovery. Approved model changes are an explicit bounded set of element and relationship operations; unsupported graph transformations require a follow-up implementation.

For the unpublished Desktop reconciliation and authorized rollout, see [Desktop reconciliation](desktop-reconciliation.md).
