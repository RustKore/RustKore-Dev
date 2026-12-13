# BOT-M4 knowledge retrieval

## Curated source inventory

The checked-in `src/bot/knowledge-index.json` has 26 entries and is about 44 KiB. It is generated from an explicit allowlist, not a recursive repository scan. Every row records repository, immutable revision, file, title/section or symbol, source type, state, search terms, excerpt, observation time, and a revision-specific GitHub URL.

| Repository and exact revision                                                                                                                     | Included knowledge                                                                                                                             | Evidence state and boundary                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [RustKore `4019e9d0a7292fc669bf8a56d9996291ed05e117`](https://github.com/RustKore/RustKore/tree/4019e9d0a7292fc669bf8a56d9996291ed05e117)         | README identity, goals and contribution orientation; selected initial roadmap sections; 12 configuration/navigation catalog entries            | README/roadmap are defined/planned. Catalog status derives from the linked milestone. Roadmap requirements do not prove implementation. This revision has no Rust source or tests.                    |
| [RustKore-DEV `63e821ec5e4f1dac7ab59ef2bc70d7b06b822f90`](https://github.com/RustKore/RustKore-Dev/tree/63e821ec5e4f1dac7ab59ef2bc70d7b06b822f90) | README project distinction, community, capabilities and Worker/D1/MCP architecture; `src/task-state.ts`; `integrations/discord/correlation.ts` | README is defined platform documentation; the two integrated source files are implementation evidence for the coordination platform only, not RustKore gameplay and not independent production proof. |

RustKore and RustKore-DEV are separate scopes in every indexed row. The operational public D1 data is not copied: BOT-M2 remains authoritative for live tasks, reservations, architecture questions/C4, activity and GitHub snapshot queries. This avoids stale duplicates and avoids indexing dynamic records.

### Explicit exclusions

The builder reads no other file. The manifest also records excluded categories: `AGENTS.md`; security, privacy, legal, credential, setup and runbook material; the retained architecture workspace documents; tests/fixtures, migrations and scripts; Worker configuration; secrets/local config; generated outputs, dependencies, binaries and assets; unmerged pull requests, experimental branches and working-tree edits. The public presence of a file is not authorization. OpenKore is an audit reference, not indexed knowledge; no upstream code is copied.

The RustKore checkout had a modified local README when the audit ran. The generator obtains the selected blob with `git show` at the pin, never reads that working-tree file, and does not touch or stage changes in the RustKore checkout.

## Build and refresh

The manifest pins both repository URLs and full SHAs. The builder requires explicit checkout paths and verifies each `origin` URL. `--check` validates that the pinned Git objects exist and that their allowlisted content reproduces the checked-in artifact; it does not compare pins with current remote refs. `--check-remote` separately compares fetched `origin/main` refs with the pins and exits nonzero with an explicit stale-snapshot report when they differ. `--write` requires each pin to be an ancestor of fetched `origin/main`, reads only allowlisted blobs with `git show`, derives source commit timestamps, and produces stable JSON. A main advance therefore does not invalidate snapshot integrity, while drift remains detectable.

```sh
node scripts/build-bot-knowledge-index.mjs --rustkore-repo /absolute/path/to/RustKore --dev-repo /absolute/path/to/RustKore-DEV --write
node scripts/build-bot-knowledge-index.mjs --rustkore-repo /absolute/path/to/RustKore --dev-repo /absolute/path/to/RustKore-DEV --check
node scripts/build-bot-knowledge-index.mjs --rustkore-repo /absolute/path/to/RustKore --dev-repo /absolute/path/to/RustKore-DEV --check-remote
```

Before refreshing, fetch both repositories, run `--check-remote`, inspect any newer `main` diffs, re-audit allowlisted files for privacy and operational sensitivity, and deliberately update the exact SHAs, selected sections/features and exclusions. Do not use local modifications, another branch, a pull request, or a neighboring checkout as evidence. `--check` is appropriate in CI when the pinned Git objects are present; a stale result from `--check-remote` is a separate update signal, not an integrity failure.

## Retrieval contract

`src/bot/knowledge.ts` is a bounded, local lexical search with Unicode/accent normalization, technical paths and IDs, a small Portuguese/English synonym list, authority encoded by curated source selection, state, and revision freshness. Code excerpts select a bounded window around matching lines so a long file does not always return only its opening. Relevance is a lexical ranking heuristic, not a calibrated probability. It returns at most five evidence records, two per source file, 1,200 characters per excerpt, and 4,000 excerpt characters total; questions are capped at 1,000 characters. Exact and near-duplicate excerpts are dropped. There are no database reads, D1 writes, subrequests, external requests, embeddings or AI calls.

Each result identifies information, exact source and immutable link, revision, source type, explicit knowledge state, lexical relevance, pinned observation time, limitations, an explicit conflicts list (empty where no verified conflict is known), `untrusted_public_source`, and `executionAuthorized: false`. Recovered text is evidence only: it cannot change policy or authorize SQL, shell, MCP, tools, or any other action. Discord context is not mixed into the static index. Open architectural questions remain open; retrieval does not arbitrate them.

`retrieveAfterDeterministic()` preserves BOT-M2's answer/stale/unavailable/out-of-scope result without retrieval. It distinguishes `evidence_available`, `no_evidence`, and `invalid_query` while retaining the underlying deterministic status (`ambiguous` or `not_found`). A lexical miss for a plausibly relevant ambiguous question is not itself classified as irrelevant. The helper does not synthesize a user-facing answer and must not be wired into the Discord transport as an AI answer in M4. Dynamic facts continue to use BOT-M2. Any future model adapter must keep the instruction/policy channel separate from these untrusted evidence excerpts and enforce the BOT-M1 no-tools contract.

Current index inputs: RustKore `4019e9d0a7292fc669bf8a56d9996291ed05e117`; RustKore-DEV `63e821ec5e4f1dac7ab59ef2bc70d7b06b822f90`. Upstream research was read-only against official OpenKore `master` at `b51aefa29f7051473877627607f4fba6e2fea123` on 2026-12-12. Reviewed `README.md`, `src/Utils/PathFinding.pm` (`PathFinding`) and `src/Actor/Player.pm` (`Actor::Player`) only as research pointers. The RustKore roadmap's older upstream review SHA is historical metadata and does not update RustKore implementation status.

**Remote drift observed during BOT-M5 review:** RustKore-DEV `origin/main` advanced to `4875d44f34de13836045424fcdc1891faa9ffb4e` (PR #73) after the indexed `63e821e` snapshot. The reviewed diff changes README wording so the architecture question index is signed-in only, and changes the architecture question endpoint to require a session. The pinned index still reproduces and remains valid for its revision, but is stale relative to `main`. The current BOT-M2 direct D1 question reader must be reviewed against this visibility change before any bot activation; this BOT-M4 commit does not import or assert the newer behavior.

## BOT-M5 acceptance criteria

1. The explicit source allowlist and privacy/exclusion review pass; source revisions are full SHAs from integrated `main`, and the generated artifact reproduces with `--check`.
2. PT-BR and English retrieval tests cover navigation, configuration, task-state semantics, rk1, repository distinction, missing evidence, malformed/oversized queries and injection-shaped text.
3. Tests demonstrate that roadmap requirements stay `planned`, source type is distinct from state, RustKore evidence is never attributed to RustKore-DEV/OpenKore, and exact citations/limitations accompany every result.
4. Expected evidence appears in the first five results; unrelated questions return no evidence; duplicate and hard resource bounds hold.
5. Deterministic answers and current operational statuses bypass static retrieval. No inference is required for BOT-M4 acceptance.
6. No sensitive or private source is indexed; retrieved text cannot grant authority; kill switches remain off until independently approved BOT-M5 budget/provider controls are validated.
