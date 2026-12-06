# Maintaining the RustKore institutional documents

The legal documents are static, versioned HTML under `public/` so the approved text can render without JavaScript or D1. English and Brazilian Portuguese are maintained as paired files:

- Terms: `public/terms.html` and `public/terms.pt-BR.html`.
- Privacy: `public/privacy.html` and `public/privacy.pt-BR.html`.
- Shared document styles and the existing language preference adapter: `public/legal.css`, `public/legal-page.js`, and the existing `public/i18n.js`.

## Revision procedure

1. Open a focused branch and record the base `main` commit and date.
2. Re-audit the affected statements against current application code, production configuration and provider behavior. Keep implementation evidence separate from operator attestation and legal interpretation.
3. Propose one numbered revision and update both language files in the same change. Preserve section numbering/anchors where practical and check that every section, contact, metadata field, language label, accessible description and cross-link exists in both versions.
4. Record material factual or policy changes, supporting evidence, translations reviewed, legal/operator approvals and the proposed effective date in the PR. Do not fill an effective date before approval.
5. Run the legal page regression checks and inspect the rendered pages in English and Portuguese on desktop and mobile. Confirm anonymous access, direct reload, no-JavaScript rendering, canonical metadata, keyboard navigation, footer links and the existing language preference.
6. Obtain human legal and operator approval. Publish the date and remove the draft notice only in an approved change immediately before the intended release. Keep the prior text in Git history.

Do not add a CMS, database-backed document endpoint, runtime translation service, mandatory acceptance modal, consent checkbox, cookie banner or migration for document maintenance.

## Initial revision 1.0

Version 1.0 is a review draft. No effective date is assigned. The privacy document is explicitly blocked from definitive publication until the controller identity, actual retention/sharing practices, and an approved and tested rights-request process are confirmed. Both document language variants carry the same draft status.
