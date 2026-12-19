# BOT-M6.1 — Hybrid evidence selection

The Discord HTTP flow keeps the deterministic BOT-M2 query first. If it cannot answer, BOT-M4 retrieves public evidence through the static index and the public C4 read model. When AI is enabled, the provider now returns only an evidence-selection object: `intent`, `evidenceIds`, `presentation`, `needsClarification`, and `knowledgeInsufficient`.

The selection has no text, citation, URL, state, revision, or source fields. The backend validates the exact schema and every ID against the evidence in that request. Evidence may declare `requiredEvidenceIds`; selection fails closed if a required companion is missing. The backend resolves the selected records, keeps each source separate, adds its recorded knowledge state, revision, freshness and limitations, and constructs citation links from the trusted records. Oversized output is rejected as insufficient instead of being truncated.

Question text and excerpts remain untrusted data. The model has no tools. Malformed or incomplete selections do not fall back to free-form generation. The previous text-generation provider remains in the code only for historical compatibility and is not called by the Discord interaction path.

Social acknowledgements and operational/current queries stay deterministic. Selection mode is a presentation hint only; it cannot alter a fact. If a source has no localized factual representation, the backend preserves the source wording and localizes only status labels, wrapper text, limitations and references. This can produce mixed-language replies but avoids model translation of protected technical claims.

The local selector tests use synthetic output and prove the contract boundary, not model comprehension. No real inference is required to run them.

## BOT-M6.2 — Gateway conversation

The optional Node Gateway conversation experiment has an independent `BOT_ENABLED && BOT_GATEWAY_ENABLED` mode. It is read-only and disabled; it is not an event publisher or technical operations interface.

The event filter accepts ordinary human messages only when they directly mention the bot or reply to a bot message in the explicitly configured guild and channel IDs. Replies are resolved by one exact message ID in the same channel. The Gateway keeps at most three message snippets per participant, channel, and reply chain in process memory for ten minutes, caps a snippet at 300 characters, and limits the number of cached conversations. It does not query channel history or persist this context. A context reset, Gateway restart, or disconnected Worker may lose a response; duplicate message IDs are admitted once in-process and are also deduplicated by the shared D1 request ledger. Delivery is not exactly-once.

The Gateway forwards a signed, bounded event to `/api/internal/discord/bot/messages`. The Worker verifies HMAC and timestamp, checks the exact configured guild/channel allowlist and BOT/Gateway switches, then uses the existing request ledger, M2 query, M4 retrieval, selector, and backend composer. No chat transcript is written. The request carries no interaction token and gives the model no tools. The Gateway sends one reply with mentions disabled. A failure is not retried automatically. The HTTP `/ask` and message-context command path does not depend on this process.

The Gateway requests `Guilds`, `GuildMessages`, `MessageContent`, and `GuildMessageReactions` only in conversational mode. `MessageContent` is privileged and must be approved in the Discord application settings. No Guild Members or Presence intent is requested. The configured bot requires View Channel and Read Message History for an explicit public channel, Send Messages, and optionally Add Reactions; this change does not alter remote permissions.

The default remains disabled in both `wrangler.jsonc` and the Gateway example environment. Do not put private, internal, or administrative channels in `BOT_GATEWAY_CHANNEL_IDS`. The Gateway service can run locally for development. Cloudflare Workers cannot host this resident Gateway process; a $0 Oracle Always Free VM is conditional on region capacity and can be reclaimed, so it is not a reliable no-cost production guarantee. A continuously powered operator machine is also $0 incremental but has no uptime guarantee. The existing Gateway README records hosting options and their limits.

Tests use a synthetic Gateway client, a local Worker/D1 binding, and a simulated AI binding. They do not connect to Discord or invoke Workers AI remotely.
# Historical read-only Gateway experiment

> The Gateway is disabled and not part of official Discord publication. Its former M4 comment relay was removed; this document's references to M4 queues are historical only. See the [current operating model](discord-operating-model.md).
