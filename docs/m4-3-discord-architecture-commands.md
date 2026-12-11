# M4.3 — Architecture commands in Discord

## Transport and boundary

The Gateway service already owns a persistent Discord Gateway connection. M4.3 receives `INTERACTION_CREATE` on that connection and sends acknowledgements and follow-up edits through Discord REST. It does not create a second long-running process, public interaction endpoint, or privileged interaction webhook. Discord requires an initial interaction response within three seconds; network-backed actions are deferred ephemerally before the Worker request. Native application commands need only the `GUILDS` Gateway intent. `MESSAGE_CONTENT` remains enabled only for the separate M4.1 ordinary-message relay.

Outgoing HTTP interactions remain a future option if the platform needs to receive commands without the Gateway process. They require a reachable HTTPS endpoint and Ed25519 request verification. REST polling cannot receive command interactions. The current Gateway therefore has the smallest operational change and supports this local-only test deployment without changing the production Developer Portal endpoint. See [Receiving and responding to interactions](https://docs.discord.com/developers/interactions/receiving-and-responding), [Gateway events](https://docs.discord.com/developers/events/gateway-events), and [application commands](https://docs.discord.com/developers/interactions/application-commands).

The Gateway forwards only the interaction ID, immutable Discord user/guild/channel IDs, operation, and bounded form values to `POST /api/internal/discord/architecture/actions`. The Worker validates the HMAC timestamp and nonce, exact guild, linked identity, active account, GitHub organization capabilities, and linked public topic. It has no user OAuth session, GitHub token, or direct D1 credentials. Guild command registration uses the single guild-scoped command route and patches only this application's `/architecture` command; it never bulk-overwrites commands or registers a global command.

## Domain operations

`/architecture propose` opens a native modal for title, problem, motivation, recommendation, and evidence. The required class and visibility are explicit slash-command choices; related Workspace elements can be selected by exact visible name without memorizing IDs. A private proposal remains a private draft and creates no M3 event. A public proposal uses the existing `architectureApi` creation contract and inserts its M3 delivery event in the same canonical D1 batch.

`/architecture view` reads the linked decision in the current topic or a public decision ID. `/architecture search` returns at most eight public matches and answers ephemerally. `/architecture alternative` and `/architecture edit` are available only in a currently linked public discussion topic. Both forms capture the current revision before opening; the mutation supplies `expectedRevision`, so a stale form receives a conflict instead of overwriting another edit. Publishing a private draft is an explicit `/architecture edit publish:true` action. M3 refreshes the existing topic from its normal outbox.

Discord roles are not consulted for authorization. The Worker joins the immutable Discord user ID to the voluntary M2 link and maps it to the collaborator's GitHub identity. It checks capabilities through the same GitHub authorization service as the Workspace. The canonical Architecture API applies decision state, author/reviewer restrictions, visibility, input validation, revision, history, and outbox behavior. Writes are guarded again in the D1 mutation batch by the active Discord link, account state, action receipt, and exact topic link.

Interaction callbacks are ephemeral, and published messages are still authored by the RustKore bot through M3. Every callback sets `allowed_mentions.parse=[]`. Modal state is held only in Gateway process memory until submission and expires on restart; a form from a different user or channel is rejected. No interaction token or full interaction payload is stored.

## Idempotency and retention

`discord_architecture_interaction_receipts` records interaction, Discord user, collaborator, guild, channel, operation, outcome, and timestamps. It deliberately stores no proposal text, interaction token, display name, or raw payload. Its primary key is the Discord interaction ID. Successful decision mutation, history/outbox mutation, and successful receipt completion share one D1 batch; a repeated interaction returns the recorded result. Failed mutations record only their bounded API result. Receipts older than 30 days are removed in batches of 100 during authenticated command requests.

Before production activation, the privacy inventory and notice must describe the Discord identity link, server/topic context, operation receipt, 30-day receipt retention, public proposal publication, and how unlinking, suspension, account closure, private drafts, and archived discussions affect these records. This implementation does not enable privacy treatment or change the published policy.

## Local lab

The reusable lab keeps Worker, D1, and Gateway local. `npm run discord:lab -- setup` reuses the existing local bot/HMAC/application settings, generates an HMAC secret only when absent, and verifies the forum's guild through a read-only Discord API request. `npm run discord:lab -- start` applies local migrations and starts the loopback Worker plus Gateway. The lab config enables M3 locally only to deliver public proposal events; it refuses to start if task, issue, or release destinations are configured, and requires a non-production discussions forum. Production `wrangler.jsonc` keeps M4.3 disabled and production M3 settings are unchanged.

Register only this guild's command after the local lab is configured:

```sh
npm run discord:architecture:register
```

No remote Worker, D1 migration, OAuth configuration, or production Discord command registration is part of this workflow.
