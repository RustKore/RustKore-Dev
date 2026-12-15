# Bot source index maintenance

The index is a reproducible snapshot of three allowlisted repositories. The catalog stores paths, bounded symbol spans, line numbers, dependency names, revision IDs and content hashes; it does not store repository source bodies. At answer time, the Gateway resolves a discovered symbol to an exact repository revision, verifies the fetched bytes against the indexed hash, and passes the resulting excerpt to the final synthesis call.

## Current revision ledger

| Repository                                                        | Branch   | Initial research reference                 | Revision currently indexed                 |
| ----------------------------------------------------------------- | -------- | ------------------------------------------ | ------------------------------------------ |
| [OpenKore/openkore](https://github.com/OpenKore/openkore)         | `master` | `1171c20ba22649da9f2923ca7ef0ffe6e9db9c55` | `d5594be8a106666ab7b507390011df57cb357638` |
| [RustKore/RustKore](https://github.com/RustKore/RustKore)         | `main`   | Not applicable                             | `4019e9d0a7292fc669bf8a56d9996291ed05e117` |
| [RustKore/RustKore-DEV](https://github.com/RustKore/RustKore-DEV) | `main`   | Not applicable                             | `7152fef190dc0bc80c9bef142bfe5027bcb06631` |

The OpenKore initial reference records the upstream starting point used for the investigation. It is not a fixed product pin and must not be substituted for the latest indexed revision. The manifest's `upstreamResearch.initialRevision` stays unchanged as history; `upstreamResearch.revision`, `repositories.*.revision`, and generated metadata identify the current index snapshot. Record the observation date whenever the indexed snapshot changes.

## OpenKore source map verified at the current indexed revision

These are representative implementation entry points at OpenKore `master` revision `d5594be8a106666ab7b507390011df57cb357638` (observed 2026-12-14). They describe upstream OpenKore only.

- Startup and AI loop: [`openkore.pl::__start`](https://github.com/OpenKore/openkore/blob/d5594be8a106666ab7b507390011df57cb357638/openkore.pl#L25), [`AI::CoreLogic::iterate`](https://github.com/OpenKore/openkore/blob/d5594be8a106666ab7b507390011df57cb357638/src/AI/CoreLogic.pm#L50), and `AI::CoreLogic::processSkillUse`.
- Combat and pathfinding: [`AI::Attack::process` / `main`](https://github.com/OpenKore/openkore/blob/d5594be8a106666ab7b507390011df57cb357638/src/AI/Attack.pm#L46), `PathFinding::new` / `reset`, and native `PathFinding_run` / `PathFinding__reset` in [`PathFinding.xs`](https://github.com/OpenKore/openkore/blob/d5594be8a106666ab7b507390011df57cb357638/src/auto/XSTools/PathFinding/PathFinding.xs#L58).
- Network receive/send: `Network::ClientReceive::handleChat`, `Network::Receive::parse`, and `Network::Send::sendToServer`.
- Actors, maps, and inventory: `ActorList::add` / `getByID`, `Field::getBlock` / `isWalkable`, and `InventoryList::Inventory::onitemListStart`.
- Plugins and configuration: `Plugins::getPluginsFiles` / `callHook`; `control/config.txt` is a user configuration target. Tables, fields, plugins, packet handlers, and native XS are separate modules linked through these call paths, not one unified runtime subsystem.

The generated source catalog discovers symbols across all allowlisted files, including Perl and native XS; this short map is a reproducible set of navigation anchors, not an exhaustive symbol list.

## Incremental update procedure

1. Clone or update clean local checkouts of all three canonical remotes. Fetch `origin/main` for RustKore and RustKore-DEV, and `origin/master` for OpenKore. Do not use a working tree, an unmerged branch, a fork, or an unreviewed pull request as an index source.
2. Choose the exact full 40-character commit to index from each fetched branch. For OpenKore, retain `initialRevision` and update only the current revision. Confirm the chosen commit is an ancestor of its canonical branch. Review any changed files against the allowlist, exclusions, source provenance and applicable license notices; do not copy upstream source into this repository.
3. Update each `repositories.<name>.revision` and matching `revisionUrl` in `docs/bot-knowledge-sources.json`. For OpenKore also update `upstreamResearch.revision` and `observedOn`. Keep exclusions and permissions unchanged unless a separately reviewed source-scope change is intended.
4. Regenerate both checked-in indexes from those exact checkouts:

   ```sh
   node scripts/build-bot-knowledge-index.mjs --write \
     --rustkore-repo /path/to/RustKore \
     --dev-repo /path/to/RustKore-DEV \
     --openkore-repo /path/to/openkore
   ```

   `--write` verifies the remotes, commit objects, and ancestry against `origin/main` or `origin/master`, then writes `src/bot/knowledge-index.json` and `src/bot/public-source-catalog.json` deterministically. Source symbol extraction covers Perl, Rust, TypeScript/JavaScript, native XS/C/C++ and relevant text/configuration formats.

5. Confirm that the fetched branch tips equal the chosen revisions, then run the repository checks:

   ```sh
   node scripts/build-bot-knowledge-index.mjs --check-remote \
     --rustkore-repo /path/to/RustKore \
     --dev-repo /path/to/RustKore-DEV \
     --openkore-repo /path/to/openkore
   node scripts/build-bot-knowledge-index.mjs --check \
     --rustkore-repo /path/to/RustKore \
     --dev-repo /path/to/RustKore-DEV \
     --openkore-repo /path/to/openkore
   npm test
   npm run lint
   npx tsc --noEmit
   ```

   `--check-remote` requires each current branch tip to exactly match the manifest pin. `--check` verifies the generated files against the exact pinned commits. Review the resulting manifest and catalog diff for revision drift, excluded paths, source text, credentials, or unexpected scope before committing.

## Runtime retrieval budget

Discovery and source reading run between the existing two model calls: the first call can request bounded symbol/path searches and exact source reads; those excerpts are added to the second call's context before synthesis. No full repository is sent to the model. The current limits are two model calls, at most six tool operations and at most four source reads per request; source reads are demand-driven and no automatic inference retries are performed. Regression coverage verifies that source-reading output is available to the final call. If those limits are changed, update the budget tests and review the Workers Free usage cap first.
