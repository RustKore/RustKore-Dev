# Discord Developer Portal setup for legal links

This is a post-approval checklist. It records no external configuration changes and does not authorize new scopes, permissions, Gateway intents, message synchronization, or AI processing.

## Readiness gate

Do not enter these links as final public policy links until a human has:

- Identified and approved the legal data controller and the responsible privacy contact.
- Approved the P4 single-operator runbook and confirmed it is appropriate for actual requests, including Discord-specific handling in `privacy-request-runbook.md`.
- Reviewed and approved both the English and Brazilian Portuguese documents and their factual statements.
- Merged and deployed the approved pages with their effective date and without the draft notice; if the actual Brasília publication date changes, update the date before deployment.

The operator has already reported a Developer Portal review: Guild Install enabled; User Install and Public Client disabled; the production callback URI configured; Presence, Server Members and Message Content intents disabled; RustKore was the only app identified in the server; no webhook, followed channel, Twitch or YouTube integration identified; and no listed high-impact management permissions on the bot. The implementation requests `identify` for optional linking. Treat these as operator-reported observations, not a live verification performed by this checklist, and reconfirm before publication. Channel-level permission overwrites can change the bot's effective permissions. The institutional publisher can read history in configured channels during an explicit reconciliation to find its own stable markers; do not describe its API access as write-only or claim the application never reads messages.

Version 1.0 in both languages is approved with an effective date of December 7, 2026 (Brasília time). The release change removes the draft notice; until that release is deployed, production may continue to serve its previous version. If deployment occurs on another Brasília date, update the four public metadata fields first. P1–P4 supply restricted diagnosis and an operationally tested local workflow, but the export is a candidate requiring human review and irreversible treatment remains disabled by default. The Privacy Policy identifies the natural-person controller and explains the adopted, limited legal basis for transfers strictly necessary to the user-requested service. Its description of Cloudflare DPA safeguards does not claim Brazilian standard clauses were incorporated or that every provider flow is covered. After deployment, the operator may set the canonical public URLs in the Discord Developer Portal.

## Portal checklist after approval

1. Open the RustKore application in the Discord Developer Portal and confirm that it is the intended application and owner account.
2. Set the Terms of Service URL to `https://rustkore.dev/terms`.
3. Set the Privacy Policy URL to `https://rustkore.dev/privacy`.
4. Save the application profile and inspect the public-facing application profile or directory listing, if one is used, to confirm both links are displayed and open the canonical pages.
5. Verify each URL in a signed-out browser: HTTP 200, no redirect to the dashboard, no session cookie requirement, and no dependency on GitHub, Discord OAuth or D1. Check the default English document and select Portuguese (Brazil); verify direct links and refresh on both variants.
6. Record the operator, date, application identifier in the internal change record, and the observed URL checks. Do not put credentials in the record.
7. Recheck the current Discord Developer Terms and Developer Policy when making the change; platform requirements may change.

This checklist updates only the application's public legal-link metadata after the readiness gate. It does not require or authorize any OAuth scope, bot permission, Gateway intent, data synchronization, or messaging change.

## Official references

- [Discord Developer Terms of Service](https://support-dev.discord.com/hc/en-us/articles/8562894815383)
- [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327)
- [Discord App Directory application profile pages](https://support-dev.discord.com/hc/en-us/articles/6378525413143-App-Directory-App-profile-pages)
