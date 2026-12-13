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

The handler returns the deferred acknowledgement within its existing 2.7-second admission deadline. Grounded processing uses `waitUntil()` with a deadline anchored before scheduling and capped at 29.5 seconds, leaving 500 ms inside the platform's 30-second post-response allowance. Every inference window is recalculated immediately before the provider call, after its D1 reservation. The calculation preserves 1 second for ledger settlement, 2 seconds for editing the Discord original response, and 500 ms of runtime margin; the resulting provider timeout is capped at 26 seconds. If D1 reservation consumes time, that time is deducted. A not-yet-started reservation is released if the remaining window is too short. A timeout after the provider call begins remains financially uncertain and keeps its conservative reservation. Tool continuations are skipped unless time remains for the bounded read, a minimum inference window, settlement, delivery, and runtime margin.

The last measured GLM call took 26.223 seconds, which is slightly longer than the 26-second maximum provider window derived from the explicit settlement, delivery, and runtime reserves. This HTTP/`waitUntil()` path therefore cannot guarantee delivery for a call with the previously observed duration: it will time out locally, and its reservation remains uncertain because local abort does not prove provider cancellation. This patch keeps the timeout bounded rather than sacrificing the post-inference work margin. The private pilot must determine whether actual calls complete inside the window; if not, assess a durable asynchronous transport separately, without raising the Worker deadline.

## Evidence and output safety

The model receives only request-scoped short evidence labels. The backend resolves valid labels to allowlisted source links. An unknown label is never converted into a link; it is removed from citation syntax and explicitly marked as unverified in the reply. Untrusted URLs are removed and called out. The presence of a valid citation does not certify a claim's factual correctness.

Messages are kept within Discord's 1,900-character application limit. Oversized answers are shortened only at complete sentence boundaries with a disclosure; when no whole sentence fits, the backend sends a concise narrowing prompt rather than cutting a claim mid-sentence. Mention parsing stays disabled.

## Validation boundary

The automated provider and Discord tests use simulated bindings and local D1. This change does not execute an inference, change production configuration, deploy a Worker, or publish to Discord. Production AI and Gateway switches remain controlled by their existing environment configuration.
