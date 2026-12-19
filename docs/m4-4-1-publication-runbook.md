# M4.4.1 publication and recovery gate

This runbook prepares a future authorized publication. It does not authorize merge, migration, deployment, or containment. Reconfirm the ledger, deployed version, routes, and checks immediately before use. The currently deployed Worker version `3e2ce8ea-fe53-42d8-9642-109a34b73bd5` has no proven Git SHA or byte-for-byte baseline comparison; it is **not** an approved rollback artifact.

## Owner confirmations and evidence boundaries

The Owner confirmed that Workers Builds has no connected repository, Preview URLs are disabled, `rustkore.dev` and `rustkore.boscv.workers.dev` are active, and the account uses Workers Free. The Owner also reported current production observability as invocation logs enabled at 100% sampling with traces disabled. The candidate `wrangler.jsonc` specifies 5% sampling, invocation logs disabled, query-string redaction, and traces disabled; these candidate settings take effect only after publication. The Owner manually confirmed read-only PAT grants for repository Contents, Metadata and Pull requests and organization Members. This is a human confirmation of grants, **not** independent proof of the permissions on the secret currently bound to the Worker. Recheck the deployed configuration without reading secret values before publication.

Workers Free supports the existing Worker and the temporary containment version below without another service or recurring product charge; its documented allowance is 100,000 requests per day, subject to other Free limits. Containment invocations still consume that allowance ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).

## Security rule for recovery

Schema compatibility does not imply equivalent security. Migration 0016 initializes expiry and lease fields for selected writes made by an old Worker and caps legacy lease renewal; triggers cannot make its `authenticate()` check `expires_at` or replace allowlist-based authorization. After 0016, never restore an earlier Worker automatically. A rollback target must be tied to its actual bundle and configuration and independently shown to enforce current token expiry, revocation, suspension, organizational capability and credential scope, and lease rules against schema 0016. No current earlier version satisfies that gate. Preserve D1 and prefer a corrected forward deployment. Do not restore a full export or invoke Time Travel except after an explicit disaster-recovery decision that accounts for writes since the restore point.

## Publication sequence and failure points

1. **Before migrations:** verify the exact integrated main SHA/tree, lockfile, Wrangler config, CI, CodeQL, independent review, PAT grant confirmation, two live hostnames, active Worker version/traffic, D1 binding and 0014 ledger/schema. Record a private export checksum and Time Travel bookmark. If any gate fails, stop; leave the existing Worker and D1 unchanged. Workers Builds has no connected repository, but recheck that no external deploy integration was added before merging.
2. **Migrations:** in the authorized window run `npx wrangler d1 migrations list rustkore-db --remote`, confirm only 0015 and 0016 are pending, then run `npx wrangler d1 migrations apply rustkore-db --remote` from the exact reviewed tree. Wrangler applies pending migrations in order. Confirm the ledger, schema and aggregate row counts afterward. If the command fails, inspect which migration committed. If 0016 did **not** commit, keep the existing Worker while repairing forward; if 0016 **did** commit, activate containment if the candidate cannot be published promptly. Do not manually rewrite schema.
3. **After 0016:** the still-running Worker is not proven security-equivalent to the candidate. Move promptly to the candidate deployment; do not expose the old Worker indefinitely on either hostname. If publication cannot proceed, activate containment below.
4. **Candidate publication:** deploy the exact integrated tree with `npx wrangler deploy`, record the produced Worker version and deployment traffic, then verify both hostnames and authenticated/unauthenticated MCP and administrative responses with existing approved identities. Verify expired/revoked/suspended denial, organization capability, claims/heartbeats, and D1 ledger without creating artificial production accounts or load. If publication fails or post-deploy checks fail, contain and correct forward. Do not use the unknown-source prior deployment as an automatic rollback.

The application of 0015 and 0016 is not a Worker publication. The actual ledger after any interrupted migration command determines which failure branch applies. Verify the installed Wrangler CLI and the reviewed tree before the authorized window.

## Emergency containment after 0016

Contain **all** Worker traffic, including ordinary MCP operations: the old Worker may accept expired credentials for claims and heartbeats as well as privileged requests. A zone-only WAF rule on `rustkore.dev` does not cover `rustkore.boscv.workers.dev`. Disabling only the legacy `workers.dev` route does not disable Version or Deployment URLs ([workers.dev routing](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)).

Preferred emergency action, **only with incident authorization**, is a fail-closed version of the **same** `rustkore` Worker. It needs no D1, PAT, OAuth, assets, or new Cloudflare service. Prepare these files outside every worktree, review them, and deploy with the same account as the existing Worker:

```sh
umask 077
mkdir -p /private/tmp/rustkore-containment
cat > /private/tmp/rustkore-containment/deny.mjs <<'EOF'
export default {
  fetch() {
    return new Response('Service temporarily unavailable', {
      status: 503,
      headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60' }
    });
  }
};
EOF
cat > /private/tmp/rustkore-containment/wrangler.jsonc <<'EOF'
{
  "name": "rustkore",
  "main": "./deny.mjs",
  "compatibility_date": "2026-11-23",
  "workers_dev": true,
  "preview_urls": false,
  "routes": [{ "pattern": "rustkore.dev", "custom_domain": true }]
}
EOF
npx wrangler deploy --dry-run --config /private/tmp/rustkore-containment/wrangler.jsonc
npx wrangler deploy --config /private/tmp/rustkore-containment/wrangler.jsonc
npx wrangler deployments list --name rustkore
```

Confirm 100% traffic uses the denial version. Probe `/health`, `/mcp`, `/api/me`, `/api/admin/collaborators`, `/auth/github` and `/auth/callback` on **both** hostnames; each must return 503 without reaching D1 or GitHub. Probe any known Version, Preview and Deployment URLs directly and inspect Domains & Routes for additional routes. `preview_urls: false` is intended to disable Version URLs, but verify the effective setting and responses ([Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)). If any old-code entry point remains reachable, containment is incomplete: disable that route/URL in Cloudflare and, if needed, remove the custom domain and disable the `workers.dev` route in **Settings → Domains & Routes** until probes are blocked. Do not leave an origin or alternate Worker serving `rustkore.dev` after removing its Custom Domain. Inventory incoming service bindings from other Workers; if present, verify that they also receive the denial response or disable their callers. Do not claim containment based only on hostname tests.

This denies all sessions and MCP credentials **without deleting them**. The D1 rows, migration ledger, audit trail, secrets and OAuth registration stay intact; a later forward deployment resumes normal checks. Preserve the containment version ID and timestamp, then publish a corrected candidate whose bundle and configuration are traceable to the approved main SHA. Recheck both hostnames and direct URLs before lifting containment. Do not restore the old Worker to regain availability. A full D1 restore or Time Travel is reserved for an explicitly approved disaster-recovery decision after capturing current state and reconciling intervening writes.
# Historical M4 runbook — retired

> This runbook describes a superseded bidirectional comment-sync feature. M4 has been removed from the active Worker and Gateway. Do not use these steps to activate a production integration. Follow the [current Discord operating model](discord-operating-model.md); historical migrations and records remain preserved.
