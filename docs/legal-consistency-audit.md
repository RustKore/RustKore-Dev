# Legal documents: implementation consistency audit

**Repository:** `https://github.com/RustKore/RustKore-Dev`
**Reference main commit:** `6bdc2ec85b1ba8a5d26890f6e6af9da2162c7569` (PR #31 merge)
**Audit date:** 2026-12-06
**Scope:** read-only review of checked-in source/configuration, P1–P4 implementation, operator-reported evidence and current official references. This does not attest that the same code/settings are deployed or certify legal compliance.

Status meanings: **CONFIRMED** = source-backed; **PARTIAL** = supported with limitations; **PLANNED** = future/not enabled; **UNSUPPORTED** = no evidence; **MANUAL VERIFICATION** = provider, production or human confirmation required.

## Claim/evidence matrix

| Document statement | Evidence | State | Limitation |
|---|---|---|---|
| Independent community project, voluntary and open-source; Core Team governs/administers | Operator decision; project/repository structure | CONFIRMED (institutional decision) | Project has no separate legal personality; Core Team governance is described separately from the natural-person controller identified only in the Privacy Policy. |
| GitHub identity and authorization | `src/index.ts`, `migrations/0006`, `0014`; OAuth requests `read:user`; privileged checks use configured GitHub API access | PARTIAL | Verify current production OAuth/app credentials and team configuration. |
| Optional Discord identity link | `src/index.ts`, migrations `0023`–`0024`; `identify` scope; identity and transient-flow records | PARTIAL | Source attempts temporary-token revocation; external provider behavior and live Portal config are operator/provider matters. |
| Discord unlink removes current local identity | `unlinkDiscord`, `external_identities`, `account_identity_audit` | CONFIRMED | A minimal linked/unlinked event may remain; it does not erase provider copies, logs or incidental historical references. P2 found no demonstrated need to change unlink. |
| Institutional publisher is write-only / never reads messages | `integrations/discord/publish.ts`, configured channels | CONTRADICTED | Manual reconciliation can read up to 5,000 history records per each of six configured channels to locate its own stable markers. It does not retain a general message archive. |
| Discord message sync, AI routing or general agent access exists | No such implementation in reviewed branch | PLANNED | Publication does not authorize it. No message-content intent, scope or permission was added. |
| Public profile/activity/contribution fields | Public serializers and handlers in `src/index.ts`; `src/architecture.ts` | PARTIAL | Visibility is endpoint/record-specific; public GitHub references can identify contributors outside RustKore. |
| P1 privacy inventory and candidate export | `src/privacy.ts`, restricted admin workflow and synthetic tests | PARTIAL | Inventory is restricted. Export is a candidate requiring human review; it does not automatically deliver or guarantee detection of incidental text/third-party information. |
| P3.1 operational closure | lifecycle code and migration in main; closure verification and concurrency tests | CONFIRMED | Revokes access/releases incompatible active resources; preserves history; is not erasure. Reopening requires new authentication and does not restore revoked credentials. |
| P3.2 local treatment | `src/privacy-treatment.ts`, `src/index.ts`, P3.2 migration, fingerprint/cycle approval and tests | PARTIAL | Local selective treatment and profile pseudonymization exist, but irreversible apply is rejected unless `PRIVACY_TREATMENT_ENABLED="true"`; default/missing is disabled; production settings were not changed or attested in this audit. Not an automatic service. |
| Preservation of technical history and integrity | P3.2 treatment plan/transaction and foreign-key/regression tests | PARTIAL | Selected history remains; free text, shared snapshots, public URLs and third-party copies require human review and may remain identifiable. |
| No exposure of credential secrets in privacy outputs | P1 serializers and endpoint error handling; P4 review/tests | CONFIRMED within tested implementation | Does not cover provider dashboards, arbitrary operator screenshots or unreviewed third-party logs. |
| Session/Discord flow expiries | `src/index.ts`, migrations `0006`, `0024`, cron in `wrangler.jsonc` | CONFIRMED in source | Session max-age is seven days; Discord flow TTL ten minutes, cleanup schedule every five minutes. Live cron must be verified independently. |
| Public, no-JS legal pages | Static `public/terms*.html`, `privacy*.html`, worker assets routing and legal tests | CONFIRMED locally | Production response and external portal links require live post-approval check. |

## Treatment by data category

| Category | Current treatment and visibility | Retention/treatment direction |
|---|---|---|
| GitHub account identity | Login, user ID, name/avatar support account authentication; selected profile fields may be public | Correct from GitHub source. Approved local treatment removes/masks account identifiers as planned; GitHub copies remain provider-controlled. |
| Discord identity | Optional `identify` link; active local row is restricted | Unlink deletes the active row; minimal audit event may remain. Provider records are separate. |
| Sessions, OAuth flows, credentials | Cookies/transient state and hashed credential metadata are restricted | Expire/revoke operationally; remove residual local credentials/sessions in approved plan. Never export secrets/hashes. |
| Agents/reservations | Owner/agent metadata and active leases support authorized work | Closure terminates authorization/releases incompatible reservations. Agent records are treated according to plan; no cascade default. |
| Technical contributions and reviews | Submissions, commit/PR references, reviews and decisions; visibility varies | Preserve justified provenance/history. Evaluate personal identifiers and free-text content individually; pseudonymization is not anonymity. |
| Activity/audit/security evidence | Operational history and actor references | Proposed 180-day review for security evidence, not auto-delete. Purpose/legal basis and actual retention need controller approval. |
| Snapshots, comments, JSON and URLs | May combine requester/third-party information and public references | Human review; automated discovery/redaction is incomplete. Do not promise complete removal. |
| Provider/network data and public Git history | Cloudflare, GitHub, Discord and copies/forks | Separate provider requests and lawful transfer/retention assessment; local RustKore treatment cannot erase independent copies. |
| Privacy-request evidence | Minimal case reference/decision/action/verification in restricted operational record | Proposed necessity review after 12 months, not auto-delete; actual records must be minimized and access-limited. |

## Operational evidence register (operator-reported 2026-12-06)

| Evidence class | Observation | Limitation |
|---|---|---|
| Cloudflare dashboard report | Workers Free; Workers Logs and dashboard persistence enabled; Invocation Logs disabled; no Logpush jobs identified; D1 Eastern North America, Jurisdiction None, read replication disabled, seven-day Time Travel | Operator-reported, not checked by this repository review. |
| Operator statements | No OpenTelemetry destination; no manual/external D1 backup or export | Does not negate Cloudflare-managed Time Travel recovery. |
| Checked-in `wrangler.jsonc` | Worker observability config and D1 binding; no proof of remote location, jurisdiction, logs or deployed revision | Repository config is not remote configuration evidence. |
| Discord Portal report | Guild Install enabled; User Install/Public Client disabled; callback `https://rustkore.dev/auth/discord/callback`; `identify`; Presence, Server Members and Message Content intents off; no listed high-impact management permissions; no webhook/followed channel/Twitch/YouTube integration reported | Operator-reported. Channel permission overrides can change effective access. The publisher reads history during explicit reconciliation as described above. |

Cloudflare documents a seven-day D1 Time Travel window for Workers Free; this is provider-managed recovery, not a manual/external backup or a general deletion guarantee. See [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Workers and D1 provider behavior may change; current documentation and account configuration must be checked separately.

## Adopted purpose and legal-basis text for review

The public Privacy Policy adopts legitimate interests under LGPD article 7(IX) for ordinary non-sensitive operations: account authentication and operation, collaboration requested by participants, authorization/security, Discord identity linking initiated by the user, project governance and technical provenance, and minimum operational evidence of privacy requests. The concrete interests are operating a voluntary open-source collaboration platform, protecting account and project integrity, coordinating participant-requested work, and preserving provenance needed for continuity. Apply necessity, reasonable expectations, balancing against rights and freedoms, access/visibility controls and data-subject rights. Article 7(II) applies only to a specific legal duty that actually requires processing or retention; article 7(VI) applies only where necessary in an actual proceeding. OAuth action is not asserted as LGPD consent. Sensitive data must be handled separately under article 11. The controller is to approve the public wording; this record does not certify legal compliance. See official [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm), [ANPD legitimate-interest guide](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_orientativo_hipoteses_legais_tratamento_de_dados_pessoais_legitimo_interesse), [ANPD Resolution 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024), and [ANPD small-agent Resolution 2/2022](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022).

## Remaining decisions before effective publication

1. **Cloudflare international transfer instrument.** Cloudflare’s public DPA says it forms part of self-service agreements and its Brazil LGPD FAQ describes safeguards. The published DPA separately identifies EU/UK/Swiss SCCs and Global PRP; public materials do not show that Brazil’s ANPD Annex II clauses apply to the project’s US D1 transfer. Obtain the applicable self-service agreement/account record and the incorporated, unmodified Brazilian standard clauses, or documented evidence of another currently valid LGPD article 33 mechanism. Without that instrument, do not claim this transfer is regularized; this is the concrete legal publication blocker.
2. **Final approval and effective date.** Approve both language versions, including the adopted basis and the stated limits, and set the effective date. Controller identity is no longer pending. No date is assigned in this draft.

This audit records evidence and proposals only. It is not a legal opinion, production attestation or statement of LGPD/Discord compliance.

## Official references

- [LGPD consolidated text](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD Resolution 19/2024 — international transfers](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
- [ANPD Resolution 2/2022 — small processing agents](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022)
- [ANPD — data-subject petitions](https://www.gov.br/anpd/pt-br/canais_atendimento/cidadao-titular-de-dados/denuncia-peticao-de-titular-referente-lgpd)
- [Discord Developer Terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383)
- [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327)
- [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
