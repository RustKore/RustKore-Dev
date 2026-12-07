# Legal documents: implementation consistency audit

**Repository:** `https://github.com/RustKore/RustKore-Dev`
**Reference main commit:** `6bdc2ec85b1ba8a5d26890f6e6af9da2162c7569` (PR #31 merge)
**Audit date:** 2026-12-06
**Scope:** read-only review of checked-in source/configuration, P1–P4 implementation, operator-reported evidence and current official references. This does not attest that the same code/settings are deployed or certify legal compliance.

Status meanings: **CONFIRMED** = source-backed; **PARTIAL** = supported with limitations; **PLANNED** = future/not enabled; **UNSUPPORTED** = no evidence; **MANUAL VERIFICATION** = provider, production or human confirmation required.

## Claim/evidence matrix

| Document statement | Evidence | State | Limitation |
|---|---|---|---|
| Independent community project, voluntary and open-source; Core Team governs/administers | Operator decision; project/repository structure | MANUAL VERIFICATION | Governance is not a legal-person/controller determination. No incorporated entity is confirmed. |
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

## Proposed purpose and legal-basis assessment

The proposed mapping appears in sections 4–5 of the Privacy Policy. It is not an adopted legal determination. The likely candidates for controller assessment are LGPD article 7(V) for genuinely requested contractual/pre-contract steps; article 7(IX) for necessary platform/security/community-provenance interests after a documented balancing assessment; article 7(I) only where valid, specific consent is actually used (optional Discord link is a candidate, not assumed); article 7(II) for actual legal duties; and article 7(VI) for actual legal claims. Sensitive data requires separate article 11 review. International transfers require the basis for the underlying processing plus a valid article 33 mechanism under ANPD Resolution 19/2024. See official [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm), [ANPD Resolution 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024), and [ANPD small-agent Resolution 2/2022](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022). The latter’s eligibility and any exception must be checked before relying on an encarregado exemption; the contact channel remains required where that exemption applies.

## Remaining human decisions before effective publication

1. **Controller identity and role.** Identify by legal name the natural person who actually determines purposes and essential means, if that is the real arrangement, and confirm whether the unincorporated project or another person participates as controller. Do not equate Core Team governance with controller identity. A natural person can be a controller under LGPD definitions; an informal community need not invent a company. Assess eligibility for any small-agent/encarregado dispensation under ANPD Resolution 2/2022 rather than assuming it.
2. **International transfers.** The operator must identify provider destinations/roles and the mechanism relied on for each applicable international transfer, and supply the disclosures required by the selected mechanism. The D1 location alone is not a safeguard. This is the remaining factual/legal publication blocker.
3. **Final approval and effective date.** Approve both language versions and then set the effective date. No date is assigned in this draft.

This audit records evidence and proposals only. It is not a legal opinion, production attestation or statement of LGPD/Discord compliance.

## Official references

- [LGPD consolidated text](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD Resolution 19/2024 — international transfers](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
- [ANPD Resolution 2/2022 — small processing agents](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022)
- [ANPD — data-subject petitions](https://www.gov.br/anpd/pt-br/canais_atendimento/cidadao-titular-de-dados/denuncia-peticao-de-titular-referente-lgpd)
- [Discord Developer Terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383)
- [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327)
- [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
