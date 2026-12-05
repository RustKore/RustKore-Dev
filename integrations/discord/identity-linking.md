# Discord identity linking (M2)

Discord linking is an optional connection for a user who already has a valid GitHub-authenticated RustKore-DEV session. GitHub remains the primary identity. The flow requests only Discord's `identify` scope, confirms the fetched account in Account, stores no OAuth tokens, and does not grant platform capabilities.

## Configuration

Use the existing RustKore Discord application. Do not create a second application or use the M1 bot token.

1. In the [Discord Developer Portal](https://discord.com/developers/applications), open the existing RustKore application and select **OAuth2 → General**.
2. Add the exact redirect URI for the environment, for example `https://rustkore.dev/auth/discord/callback`. Development must use its own explicit local redirect URI, such as `http://localhost:8787/auth/discord/callback`; add that URI only to the development application/environment if permitted. Do not use wildcards, query strings, or fragments.
3. In Cloudflare, open **Workers & Pages → rustkore → Settings → Variables and Secrets**. Add `DISCORD_OAUTH_CLIENT_ID` as a non-secret variable, `DISCORD_OAUTH_CALLBACK_URL` as the exact redirect URI variable, and `DISCORD_OAUTH_CLIENT_SECRET` as a Worker secret. Save a new version only through the normal deployment procedure after separate authorization.
4. For local Wrangler development, put those three values in an ignored local `.dev.vars` file beside `wrangler.jsonc`; never commit the file. Keep the Client Secret out of `vars`, source, command arguments, logs and fixtures.
5. No Bot Token, Gateway intent, bot permission, server installation or extra OAuth scope is needed. Do not configure a client secret in this worktree or in the production Worker as part of this PR.

The callback is fixed to `/auth/discord/callback`; the Worker rejects non-HTTPS public callback URLs, non-matching request origins, and redirect URLs with query strings or fragments. For localhost-only development, HTTP is accepted by the callback validator and the dedicated flow cookie is not marked `Secure`; production cookies are `Secure`, `HttpOnly`, `SameSite=Lax`, host-only (no `Domain`), use `Path=/` so Account can read the pending flow, and expire after ten minutes. Each authorization has its own opaque flow ID and cookie name, so a late response for one tab cannot erase another flow's cookie.

## Authorization flow

The signed-in user selects **Connect Discord** in Account. The Worker applies the existing session, same-origin, CSRF and rate-limit checks, stores a one-use, ten-minute state bound to the collaborator, current web session and start origin, and redirects the browser to Discord with authorization-code grant and PKCE S256. Discord redirects to the exact registered callback. The Worker requires `iss=https://discord.com`, consumes the state atomically before code exchange, exchanges the code server-side, and reads `/api/v10/users/@me` with the short-lived bearer token. The grant is revoked immediately after identity lookup. It is never persisted; if revocation fails, the identity is not offered for confirmation.

The profile shows the fetched Discord display name and `@username` together for explicit confirmation. The callback keeps the original ten-minute deadline; confirmation does not extend it. Confirmation is a same-origin, CSRF-protected POST and jointly validates the opaque flow ID, that flow's HttpOnly cookie (which contains the OAuth state), current session, collaborator, origin, stage and expiry. The OAuth state is transitioned atomically from `authorize` to `exchanging` before token exchange. Cancellation, logout, suspension, starting a replacement flow, or disconnect invalidates an in-flight exchange; its completion can only transition `exchanging` to `confirm` and cannot restore an invalidated flow. The flow table permits only one active flow per collaborator. A D1 batch rechecks session validity and suspension, writes the unique external identity and private audit record atomically, and consumes the confirmation flow. A unique-identity conflict returns a generic message and does not disclose the other collaborator. Disconnect requires a separate confirmation and invalidates the collaborator's pending flows across sessions. Neither operation changes GitHub identity, MCP scopes, suspension or authorization capabilities. A five-minute scheduled cleanup deletes expired flow rows; cookie and database expiry both start at authorization initiation and last ten minutes.

Snowflake IDs remain decimal strings in D1 and throughout the Worker; they are never converted to JavaScript numbers. `/api/me` returns only the signed-in collaborator's linked display fields and link status. Public profiles, public activity, MCP, and Discord M1 publication do not expose the association or Discord User ID.

## Discord task catalog

The M1 publisher documentation records that no Discord M1 task exists in the MCP task list. This M2 does not synthesize or seed a task, Foundation item, or Roadmap feature. The project currently has no checked-in authoritative Discord task catalog to amend; task records are created through the existing restricted Administration task workflow. Keep the M2 scope in its approved issue/PR and use that existing task workflow only when maintainers explicitly register a real follow-up. This PR does not alter the task catalog.

## Acceptance matrix

| Area | Evidence type | Result |
|---|---|---|
| Migration and identity uniqueness | Local D1 migration plus Worker integration tests | PASS |
| OAuth start, PKCE parameters, state binding, session, CSRF and origin checks | Worker integration tests; Discord endpoints controlled in test | PASS |
| Callback validation, one-use authorize→exchange transition, current-user lookup and grant revocation | Worker integration tests; Discord endpoints controlled in test | PASS |
| Explicit confirmation bound to opaque flow ID + matching per-flow cookie, session, collaborator, origin, stage and expiry | Worker/D1 integration tests and real-browser controlled OAuth | PASS |
| Stale-tab mismatch and late callbacks after replacement/cancellation | Worker/D1 integration tests; browser multi-tab scenario | PASS |
| Cookie Path, HttpOnly, SameSite, bounded expiry, confirmation and cancellation removal | Real Chromium with controlled OAuth; production Secure/host-only attributes also checked by HTTPS Worker integration test | PASS |
| Explicit identity display (`display name` and `@username`), reload, confirm and cancel | Real Chromium with controlled OAuth in English and Portuguese | PASS |
| Disconnect, pending-flow invalidation across sessions, logout and suspension during an exchange | Worker/D1 integration tests; browser disconnect/logout | PASS |
| Expired flow cleanup | Scheduled handler plus local D1 dry-run/integration check | PASS |
| GitHub-primary session and MCP compatibility | Worker/D1 suite with controlled GitHub responses; browser uses a fixture-backed authenticated common collaborator | PASS |
| Live GitHub OAuth and live Discord OAuth | No real account or credentials were used in this acceptance run | NOT TESTED |
| Account UI desktop/mobile width, OAuth redirect return and no horizontal overflow | Real Chromium, fixture-backed web session, controlled Discord OAuth | PASS |
| Authorization with a real Discord account and production application credentials | No credentials were supplied and no Discord/Cloudflare configuration was changed | NOT TESTED |

Worker tests call the real Worker and isolated D1 and assert persisted state. The browser suite launches the real local Worker and isolated Wrangler D1, and uses Playwright Chromium with a fixture-backed web session and a local controlled Discord service binding; browser navigation enforces real cookie Path and expiry rules. GitHub OAuth was not performed: the session represents an already authenticated common collaborator. Discord HTTP responses and authorization redirect are controlled, so these tests do not prove live Discord authorization. No production credential, OAuth code, access token, refresh token or Bot Token was used. The browser harness and mock Worker are test-only and are not added to production Worker bindings.

## References

- [Discord OAuth2 documentation](https://discord.com/developers/docs/topics/oauth2) — authorization code, PKCE, state, issuer, scopes, token exchange and revocation.
- [Discord User resource](https://discord.com/developers/docs/resources/user) — current-user identity returned by `/users/@me`.
- [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) — production secrets and local `.dev.vars` handling.
- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/) — local/production D1 constraints.
