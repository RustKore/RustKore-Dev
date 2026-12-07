# Maintaining the RustKore institutional documents

The legal documents are static, versioned HTML under `public/` so the approved text can render without JavaScript or D1. English and Brazilian Portuguese are maintained as paired files:

- Terms: `public/terms.html` and `public/terms.pt-BR.html`.
- Privacy: `public/privacy.html` and `public/privacy.pt-BR.html`.
- Shared document styles and the existing language preference adapter: `public/legal.css`, `public/legal-page.js`, and the existing `public/i18n.js`.

## Revision procedure

1. Open a focused branch and record the base `main` commit and date.
2. Re-audit the affected statements against current application code, production configuration and provider behavior. Keep implementation evidence, operator-reported dashboard observations, operator statements, provider documentation and legal interpretation separate. A checked-in configuration file does not prove the live deployment state.
3. Propose one numbered revision and update both language files in the same change. Preserve section numbering/anchors where practical and check that every section, contact, metadata field, language label, accessible description and cross-link exists in both versions.
4. Record material factual or policy changes, supporting evidence, translations reviewed, legal/operator approvals and the proposed effective date in the PR. Do not fill an effective date before approval.
5. Run the legal page regression checks and inspect the rendered pages in English and Portuguese on desktop and mobile. Confirm anonymous access, direct reload, no-JavaScript rendering, canonical metadata, keyboard navigation, footer links and the existing language preference.
6. Obtain human legal and operator approval. Publish the date and remove the draft notice only in an approved change immediately before the intended release. Keep the prior text in Git history.

Do not add a CMS, database-backed document endpoint, runtime translation service, mandatory acceptance modal, consent checkbox, cookie banner or migration for document maintenance.

## Initial revision 1.0

Version 1.0 is a complete review draft; no effective date is assigned. RustKore is an independent community, volunteer and open-source project governed by its Core Team, currently one member. That member handles privacy requests operationally through the confirmed institutional address `contact@rustkore.dev`. This governance/operations fact does not identify the legal controller. Do not disclose or record the private email destination used by the confirmed forwarding route. The current remaining legal decisions are the actual controller identity and applicable contact role, and the lawful mechanisms/disclosures for international transfers. P1–P4 now provide a restricted inventory, candidate export with mandatory human review, operational closure and local selective treatment; irreversible treatment remains disabled by default; this update does not enable the production setting. The runbook describes the single-operator process without assuming an independent reviewer. Both language versions remain drafts pending approval.

The 2026-12-06 audit records operator-reported Cloudflare and Discord observations separately from code and provider documentation. Cloudflare’s reported seven-day D1 Time Travel is provider-managed recovery, not a general application retention period; no manual or external D1 backup/export was reported. The Discord publisher’s explicit reconciliation can read configured-channel history for its own markers, although it does not maintain a general message archive. Reconfirm mutable dashboard/portal observations before effective publication. Proposed 180-day and 12-month review points are not automatic deletion periods and require approval.
