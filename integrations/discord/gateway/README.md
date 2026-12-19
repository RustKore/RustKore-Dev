# Optional Discord conversation Gateway

This separate Node process is an optional, disabled experiment for read-only project questions. It is not the Worker event publisher and is not required for tasks, architecture snapshots, issues, pull requests or releases. Public technical operations remain in RustKore-DEV and GitHub.

The Gateway does not import, edit, delete, or forward messages/comments to RustKore-DEV or GitHub. It listens only for addressed bot conversation messages in an explicit allowlist and may read public repository sources. The message-content and reaction intents are required only if this experiment is explicitly run. No operational buttons, commands, task claims, decisions, issue actions, pull request actions, or comment-sync API are provided by this service.

Both `BOT_ENABLED` and `BOT_GATEWAY_ENABLED` must be explicitly `true` for the experiment to connect. Versioned configuration keeps them `false`. `BOT_AI_ENABLED` is independently false; Gateway conversation is not an activation dependency for official Discord publication. Credentials belong only in local secret storage or encrypted Worker secrets and must not be committed.

The former persistent comment relay, message edit/delete listeners, local text queue, topic reconciliation and M4 Worker client have been removed. The old `integrations/discord/lab` M4 runner is retired; its `status` and `stop` actions remain available to clean up any old local process. Historical migration files and records are preserved.

Run these checks from this directory if changing the optional conversation experiment:

```sh
npm ci
npm test
npm run check
```

These tests are local synthetic tests. They do not enable the Gateway or establish production operation.
