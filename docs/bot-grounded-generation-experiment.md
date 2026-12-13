# Grounded generation experiment

This experiment routes in-scope Discord HTTP questions through the native Workers AI binding and lets the model compose natural-language answers from public evidence. BOT-M2 results, pinned repository knowledge, public C4 data, and bounded read-only tools are evidence sources; they are not fixed answer templates. Obvious social and out-of-scope requests remain deterministic. When AI is disabled, existing deterministic and source-only behavior remains available.

## Provider and budget

- Model: `@cf/zai-org/glm-4.7-flash`, through `env.AI.run`.
- Request shape: `messages`, `stream: false`, `max_completion_tokens`, and `chat_template_kwargs: { enable_thinking: false }`. The adapter does not send `reasoning_effort` to GLM.
- Maximum context: 96,000 conservative token-equivalent units, calculated from serialized UTF-8 bytes plus framing margin for each call. This is a reservation bound, not tokenizer output.
- Maximum output: 1,700 tokens per call. Two calls can occur only when a bounded read-only tool is needed and the deferred execution deadline leaves enough time.
- At both maximums, the model's configured rates reserve at most 590 Neurons per call and 1,180 for two calls. The existing shared daily ledger and admission limits remain authoritative.
- No AI Gateway, paid fallback, retry loop, new database, or migration is used.

## Discord execution window

The handler returns the deferred acknowledgement within its existing 2.7-second admission deadline. Grounded processing uses `waitUntil()` with an internal 29-second deadline, below the platform's 30-second post-response allowance. Each inference timeout is bounded by the remaining time minus 1.5 seconds; the model call is capped at 27 seconds. A tool call is not started when less than five seconds remain, and a second inference is not reserved when fewer than four seconds remain. The original-response edit has a two-second timeout.

The last measured GLM call took 26.223 seconds. That observed duration fits this path narrowly, but local mocks cannot establish production completion reliability. A runtime cancellation or timeout does not prove provider cancellation; its reservation remains conservative. If private-channel measurements show that the remaining settlement and response-edit margin is insufficient, the next step is to evaluate a durable asynchronous transport, not to raise these timeouts.

## Evidence and output safety

The model receives only request-scoped short evidence labels. The backend resolves valid labels to allowlisted source links. An unknown label is never converted into a link; it is removed from citation syntax and explicitly marked as unverified in the reply. Untrusted URLs are removed and called out. The presence of a valid citation does not certify a claim's factual correctness.

Messages are kept within Discord's 1,900-character application limit. Oversized answers are shortened only at complete sentence boundaries with a disclosure; when no whole sentence fits, the backend sends a concise narrowing prompt rather than cutting a claim mid-sentence. Mention parsing stays disabled.

## Validation boundary

The automated provider and Discord tests use simulated bindings and local D1. This change does not execute an inference, change production configuration, deploy a Worker, or publish to Discord. Production AI and Gateway switches remain controlled by their existing environment configuration.
