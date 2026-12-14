# Technical Discord pilot observation

Use this procedure after the reviewed Worker version is integrated and deployed. Keep the existing Workers Free plan, production bindings, 5% Workers Logs sampling, and `invocation_logs: false`; do not enable paid logging or increase sampling for the pilot. `wrangler tail` is only for the live, manually scheduled observation window.

## One interaction at a time

1. Record the deployed Worker version ID and the `startup_time_ms` reported by the approved deployment. The deployment dry run is not a measurement of deployed startup time.
2. Before each manual technical Discord message in the authorized test channel, note its UTC time. Allow that request to finish before sending the next one. Do not run automatic retries. Observe the Gateway's existing health endpoint and structured logs for health, success/failure counters, HTTP status, safe stage/code, latency, and Discord publish/reaction outcomes.
3. During the observation window, inspect Workers & Pages → the existing Worker → Metrics. Record CPU time per execution, wall time per execution, memory quantiles, request outcomes, and resource-limit errors for the interval. These are aggregate measurements; correlate them with the single sequential interaction and deployment marker. Do not enable new telemetry sinks.
4. To inspect the existing bounded live diagnostics, stream the Worker only during the manual test window with the already authenticated Wrangler CLI. Keep output local, filter to fixed `rustkore_bot` and `bot_*` events, and record only event name, time, stage, safe reason, latency, tool/model call counts, evidence count, excerpt characters, and neuron counters. Never copy message text, provider bodies, signatures, tokens, URLs with credentials, or raw request objects into pilot notes.
5. After each interaction, query the existing D1 ledger with a read-only `SELECT`, limited to the observed UTC interval. Record only request/inference state, attempt number, reservation estimate, actual neurons, and safe error code. Do not select request or actor hashes and do not run any write, migration, cleanup, or settlement statement during observation. For example:

   ```sh
   npx wrangler d1 execute rustkore-db --remote --command \
     "SELECT record_kind, attempt_no, status, estimated_neurons, actual_neurons, error_code, created_at, updated_at FROM bot_request_ledger WHERE created_at BETWEEN <start_epoch> AND <end_epoch> ORDER BY created_at, attempt_no"
   ```

6. Assess symbol relevance and factual precision from the returned answer's compact source links: verify that the cited repository, file, symbol, and revision support the claim. Record a brief quality rating for factual precision, relevance, Portuguese/English naturalness, concision, and continuity with the immediately preceding Discord turn. Do not create synthetic Discord traffic for the evaluation.

## Report fields

For each real interaction, record: UTC time; deployment version; Worker CPU/wall time and memory quantiles for the observation interval; deployment `startup_time_ms`; Gateway health and counters; Worker HTTP status and end-to-end latency; retrieved source links/symbols and excerpt count/size; model and tool calls; actual neurons from the ledger; final state and safe failure reason if any; factuality, relevance, concision/naturalness, and context-continuity ratings. Omit the question text, user identity, raw Discord IDs, request/actor hashes, secrets and signatures.

Workers Free currently allows 10 ms CPU per request, 128 MB memory per isolate, and 1 second for startup. Worker metrics provide aggregate CPU, wall-time, memory and invocation outcomes; Wrangler's deployed startup output reports `startup_time_ms`. Consult Cloudflare's [Workers metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/), [startup limit and measurement](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time), and [Workers Free limits](https://developers.cloudflare.com/workers/platform/limits/) when recording those values.
