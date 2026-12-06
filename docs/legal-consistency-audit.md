# Legal documents: implementation consistency audit

**Repository:** `https://github.com/RustKore/rustkore-dev`
**Branch reviewed:** `main`
**Exact commit reviewed:** `60b48455315159a8fdfdc2e10e77f6ca0b3888f2`
**Observation date:** 2026-12-06
**Scope:** read-only review of this commit's source and checked-in configuration. This does not prove that the same code or settings are deployed in production.

Status meanings: **CONFIRMED** means supported by the reviewed source/configuration; **PARTIAL** means only part of the statement is supported; **PLANNED** means expressly future-facing; **UNSUPPORTED** means no evidence was found; **CONTRADICTED** means the implementation conflicts with the statement; **MANUAL VERIFICATION** means deployment, operator, provider or human evidence is required.

## Claim/evidence matrix

| Document statement | Code/configuration evidence | State | Observation |
|---|---|---|---|
| RustKore is an independent community project and not an official OpenKore successor | Project description and repository context; no code can establish affiliation | MANUAL VERIFICATION | Governance/operator must approve the representation. |
| GitHub login uses limited profile access | `src/index.ts`: `startGitHubLogin` requests `read:user`; `completeGitHubLogin` reads `/user` and stores GitHub ID, login, name and avatar URL. `migrations/0006_github_identity_credentials.sql` | CONFIRMED | OAuth client/provider and deployed configuration still require operator verification. The access token is used for identity lookup; source does not persist it as the web session. |
| GitHub authorization also checks organization/team access | `src/index.ts`: `githubOrganizationRequest`, `authorizeCapability`, `requiredTeams`, `privilegedTeamIds`; `wrangler.jsonc` names the configured repository | PARTIAL | Privileged checks use a configured GitHub API token and team membership. Verify live token permissions, organization/team membership and OAuth Portal settings. |
| Authentication gives no automatic admin authority | `src/index.ts`: session identity, `capabilitiesForWeb`, `authorizeCapability`; role/scope checks on admin/API routes | CONFIRMED | Admin authority is capability-gated and includes live organization authorization checks. |
| Users can optionally link Discord with `identify` only | `src/index.ts`: `startDiscordLink`, `completeDiscordLink`, `confirmDiscordLink`; `integrations/discord/identity-linking.md`; `migrations/0023_discord_identity_linking.sql`, `0024_discord_flow_lifecycle.sql` | CONFIRMED | Source constructs Discord authorization for identity linking and retrieves the current user. Verify the registered application's production scope configuration. |
| Discord identity data includes user ID, username, display name and avatar identifier | `external_identities` schema and Discord identity handlers in `src/index.ts` | CONFIRMED | Stored fields are provider user ID, username, display name, avatar hash, linked/updated timestamps. These are not all the same as an image URL. |
| Temporary Discord token is revoked and linking only succeeds if revocation is confirmed | Discord exchange/revoke path in `src/index.ts`; `integrations/discord/identity-linking.md` | PARTIAL | The handler attempts token revocation and does not finish link confirmation after an unconfirmed revoke. Verify external Discord behavior and operational logs without exposing credentials. |
| Discord link flow expires after ten minutes and is cleaned up | `DISCORD_FLOW_TTL_SECONDS = 600`; `migrations/0024_discord_flow_lifecycle.sql`; `scheduled` handler in `src/index.ts`; cron `*/5 * * * *` in `wrangler.jsonc` | CONFIRMED | Applies to transient flow rows. This is not a general retention schedule. Whether the configured cron is active in the target environment is MANUAL VERIFICATION. |
| Unlinking removes the active Discord identity | `unlinkDiscord` in `src/index.ts`; `external_identities` and `account_identity_audit` in `migrations/0023_discord_identity_linking.sql` | CONFIRMED | Unlink deletes the active identity row and records a linked/unlinked event with collaborator ID and timestamp. It does not erase the account, activity or other records. |
| Users can delete their RustKore account or request effective erasure/correction through an established process | No account deletion or privacy-request workflow found in `src/index.ts`, migrations or public UI. Operator confirms `contact@rustkore.dev` receives and forwards messages. | CONTRADICTED | The contact inbox works, but no effective request-handling procedure is implemented or evidenced. This blocks definitive Privacy Policy publication until the controller establishes and tests a process. No destructive account deletion was added. |
| Suspension and credential revocation stop current access without erasing project history | `src/index.ts`: collaborator suspension handler, `revokeCredential`, logout and session checks; `migrations/0003_github_dashboard.sql`, `0006_github_identity_credentials.sql`, `0014_github_organization_authorization.sql`, `0016_credential_lease_security.sql` | PARTIAL | Suspension revokes active tokens and web sessions and releases active reservations, but linked identity, submissions, activity and other records remain. This is an access-control action, not account erasure. |
| Sessions are cookie-based and last seven days | `cookie`, `startGitHubLogin`, `getWebIdentity`, login/logout handlers in `src/index.ts`; `web_sessions` schema in `migrations/0006_github_identity_credentials.sql` | CONFIRMED | Cookies are HttpOnly, SameSite=Lax, Secure on HTTPS; the session cookie carries a 604800-second max age. Storage/deployment behavior still requires production confirmation. |
| Request IP addresses are used for rate limiting | `anonymousRateLimited`, `requestAdmission` in `src/index.ts` read `cf-connecting-ip` and pass it as part of a bucket key to `API_RATE_LIMITER`; no IP persistence in D1 was identified | CONFIRMED | Cloudflare necessarily receives network address information. Provider-side processing and retention require MANUAL VERIFICATION. |
| Browser storage remembers language preference | `public/i18n.js`: `rustkore.locale` localStorage key and `bindSelect` | CONFIRMED | This is an interface preference. The proposed legal pages use static language variants so content remains available without JavaScript. |
| MCP credential data includes hashes, scope, role, owner and lifecycle metadata | `authenticate`, `issueAgentCredential`, `revokeCredential`; `migrations/0001_initial.sql`, `0006_github_identity_credentials.sql`, `0014_github_organization_authorization.sql`, `0016_credential_lease_security.sql` | CONFIRMED | Raw credentials are returned at issuance and not stored in the token table; SHA-256 hashes and revocation/expiry/use timestamps are stored. Verify Cloudflare secret and backup handling separately. |
| MCP agents can access only assigned/authorized information | MCP dispatch and authenticated API paths in `src/index.ts`; task credential scope checks | PARTIAL | Scopes/capabilities are enforced, but each endpoint's data visibility must be reviewed against the exact issued credential. Avoid the blanket promise “only assigned data”. |
| Profiles, public activity and contributions can be public | `publicActivityPage`, `publicContributionPage`, public API allowlist in `src/index.ts`; `public/app.js` | PARTIAL | Public APIs expose contributor login/name, task activity, submissions/PR references, reviews and integrated contribution records. This is not a promise that every discussion or profile field is public. |
| Private/restricted data is not public | Admin/API authorization and `public` response serializers in `src/index.ts`; architecture visibility checks in `src/architecture.ts` | PARTIAL | Credential values and private administrative operations are access-controlled. Verify each public serializer and architecture visibility path; source alone does not prove operational confidentiality. |
| Official Discord application publishes institutional posts, not general conversation archives | `integrations/discord/README.md`, `channels.json`, `publish.ts`, `client.ts`, six content JSON files | CONFIRMED | The local publisher uses the Discord REST API, has no Gateway connection, does not start automatically, and is limited to configured messages/channels. Configuration and deployed use must be MANUAL VERIFICATION. |
| Discord messages will later be synchronized or analyzed by agents | No synchronizer or message archive found; publisher is write-only for institutional posts | PLANNED | No message synchronization, private-message collection or AI transfer is implemented by the reviewed code. Any future feature needs separate authorization, design and disclosure. |
| Data is shared with Cloudflare, GitHub and Discord | `wrangler.jsonc` bindings/observability; GitHub and Discord OAuth/API fetch paths in `src/index.ts`; Discord publisher | PARTIAL | Provider use is supported by code/config, but actual production region, subprocessor settings and provider-side retention require MANUAL VERIFICATION. |
| Request/operational logs and monitoring are limited as described | `wrangler.jsonc` enables observability, disables invocation logs and traces, samples head logs at 0.05 and redacts query strings; `src/index.ts` emits selected failure/request fields | PARTIAL | Workers observability and log retention/export configuration are external to this repository. Do not state a log-retention period or complete redaction without provider verification. |
| Data is not sold or used for advertising | No sales/advertising integration found in reviewed source | PARTIAL | Negative code search is not evidence about every operator or provider practice. Operator must confirm. |
| Cross-border transfers and processing locations | Workers deployment and external provider integrations are configured | MANUAL VERIFICATION | No evidence establishes actual processing locations or transfer safeguards. Do not name a region or guarantee a mechanism before provider/operator review. |
| Security controls described in the draft are implemented | TLS is implied by canonical HTTPS; credential hashing, cookie controls, rate limiting, CSRF/origin checks and scoped authorization appear in code | PARTIAL | No certification or independent security assessment was found. The page must not imply certification or absolute security. |
| `contact@rustkore.dev` is an operational contact channel | DNS lookup on 2026-12-06 returned Cloudflare MX (`route1/2/3.mx.cloudflare.net`) and SPF including `_spf.mx.cloudflare.net`; the project operator confirmed in this task that messages are received and forwarded to their personal email | CONFIRMED | No verification email was sent. The receiving personal address is intentionally not recorded here. A working channel does not establish that a complete privacy request procedure is operational or staffed to applicable deadlines. |
| Retention periods beyond OAuth/session flow expiry are defined | Only session/temporary Discord flow expiries are explicit. No general log, activity, backup or account retention schedule found. | UNSUPPORTED | Do not publish invented periods. Establish and document schedules with operators/providers. |
| Policy effective date can be set now | Draft says date awaits publication; no legal/operator approval supplied | MANUAL VERIFICATION | Omit effective date from the pre-approval page. Set it only after human approval immediately before publication. |

## D1 migration inventory relevant to personal, collaboration and derived data

All 24 migration files present on the reviewed `main` commit were inspected. The inventory below identifies data/authorization effects relevant to this audit; migrations are not evidence that the matching schema is deployed in production.

| Migration | Relevant records or change |
|---|---|
| `0001_initial.sql` | Core collaborators, agents, credential hashes, tasks, dependencies, submissions, reviews, activity, project context, integrations and initial indexes/triggers. Establishes contributor-linked and historical records with relational references. |
| `0002_submission_integrity.sql` | Submission transition trigger changes task and submission state as linked work progresses. |
| `0003_github_dashboard.sql` | Adds GitHub user ID/login/avatar, reviewer flag and suspension timestamp; adds contributor identity snapshots to submissions and dashboard/module fields. |
| `0004_normalized_contribution_uniqueness.sql` | Adds normalized commit/pull-request uniqueness checks; no erasure workflow. |
| `0005_active_token_limit.sql` | Enforces an active-credential limit. |
| `0006_github_identity_credentials.sql` | Revokes legacy credentials lacking verified GitHub identity; creates GitHub-bound credential rules, web session/OAuth state records and session-related indexes. Revocation preserves audit rows. |
| `0007_task_complexity_recognition.sql` | Adds task complexity and collaborator recognition records, including rationale, awarding person and time. |
| `0008_public_history_indexes.sql` | Adds indexes supporting public activity, submission and review-history queries. |
| `0009_activity_timeline_indexes.sql` | Adds actor/timeline indexes that support contributor activity queries. |
| `0010_collaborator_public_login_index.sql` | Adds an index for public GitHub-login lookups. |
| `0011_feature_roadmap.sql` | Adds roadmap milestones, categories/features, change history, task relationships and catalog-import records. |
| `0012_feature_roadmap_refined_catalog.sql` | Refines seeded roadmap catalog and import history; no user-request deletion mechanism. |
| `0013_release_acceptance_status.sql` | Adds release acceptance criteria/history, evidence URLs and verifier/author references. |
| `0014_github_organization_authorization.sql` | Adds credential scopes and constraints; existing credential hashes/revocation state are preserved. |
| `0015_reservation_contribution_integrity.sql` | Adds reservation/contribution consistency and uniqueness rules. |
| `0016_credential_lease_security.sql` | Adds credential name, expiry and last-use timestamps and lease-window controls; existing credentials are bounded, not erased. |
| `0017_architecture_workspace.sql` | Adds architecture elements, relationships, decisions, alternatives, comments, revisions/history, evidence, work links and apply assertions. These can contain authored discussion and supporting content. |
| `0018_architecture_display_order.sql` | Adds display ordering for architecture elements. |
| `0019_architecture_protocol_content.sql` | Updates curated architecture content and revision metadata. |
| `0020_architecture_comment_visibility.sql` | Adds public/private comment visibility and preserves private draft comments. |
| `0021_architecture_context_and_ownership.sql` | Updates architecture model descriptions and owner/author references. |
| `0022_architecture_history_visibility.sql` | Adds visibility to architecture history and retains private decision revisions when proposals are published. |
| `0023_discord_identity_linking.sql` | Adds Discord external identity records and linked/unlinked audit events; active identity rows cascade with collaborator deletion, but there is no collaborator-deletion endpoint. Adds temporary link-flow records. |
| `0024_discord_flow_lifecycle.sql` | Recreates short-lived Discord OAuth-flow state with explicit stages, expiry, session/origin references and cleanup index. |

No migration creates a complete account deletion, correction request, backup erasure or privacy case-management mechanism. Cascading foreign keys on some dependent tables do not make a supported or safe account deletion procedure.

## Publication blockers and review items

1. **Blocker:** identify the legal person/entity controlling each processing purpose; determine whether a named privacy contact/encarregado is required or whether a valid exception applies.
2. **Blocker:** establish, test and staff an access/correction/deletion request process. The proposed runbook is not evidence that it is operational.
3. Confirm ongoing monitoring and backup coverage for the `contact@rustkore.dev` mailbox; the operator attests that it receives and forwards messages to their personal email.
4. Confirm actual production OAuth scopes, Discord application behavior, Cloudflare settings, observability destinations/retention, backups, international processing and third-party sharing.
5. Review factual statements about public visibility, data retention, deletion, security, legal bases and children's information with the responsible operator and qualified counsel.
6. Approve both language versions, establish the effective date, and only then remove the draft status for a production publication.

This audit is a code/configuration review, not a legal opinion, production attestation, or certification of LGPD/Discord compliance.

## Legal and platform references reviewed

- [Discord Developer Terms of Service](https://support-dev.discord.com/hc/en-us/articles/8562894815383)
- [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327)
- [Lei Geral de Proteção de Dados Pessoais — consolidated text](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — rights of data subjects](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares)
- [ANPD — official authority portal](https://www.gov.br/anpd/)

These materials were checked on 2026-12-06 for the draft review. They are sources for human review, not a substitute for legal advice or a final legal-basis assessment.
