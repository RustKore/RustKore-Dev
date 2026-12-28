# Institutional agent instructions

Each repository owns its root `AGENTS.md`. The intended shared section is **Institutional responsibilities**. Keep that section verbatim in both repositories when the client update is authorized. Coordinate subsequent changes across both repositories. Repository-specific sections preserve their distinct engineering and governance responsibilities.

Architecture documents own technical contracts and approved decisions. RustKore-DEV owns operational task state and exposes it through MCP. Individual configuration owns local tools and credentials. Do not copy operational task state or secrets into permanent instructions.

Codex documents discovery of `AGENTS.md` from the project root to the working directory, subject to overrides and size limits. Claude Code documents an `@AGENTS.md` import in a root `CLAUDE.md`. The import keeps the instructions in one file per repository. Client settings can override discovery. Check the loaded context in the agent session when diagnosing an issue.

- [Codex instruction discovery](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Claude Code project memory and imports](https://code.claude.com/docs/en/memory)

The institutional responsibilities align with the MCP quality instructions. MCP remains responsible for operational controls and independent review. Instruction files guide judgment and cannot guarantee semantic correctness.

## Validation and outstanding client work

The platform instructions preserve the existing Cloudflare, data integrity, security and loading requirements. No MCP implementation was changed. The quality guidance in the proposed MCP change was checked against the institutional section.

On the platform worktree, the Codex `debug prompt-input` output contained the institutional section. Claude Code `/context all` listed both `CLAUDE.md` and `AGENTS.md` as project memory files. A local structural check verified the import and required responsibilities. These checks establish discovery in the tested environment, not universal behavior under every client configuration.

The client update requires an active reservation through MCP. The corresponding task is registered and awaits selection by the existing priority queue. Until the client change is submitted, cross-repository consistency remains unverified.

The upstream reference inspected for this documentation task was OpenKore/openkore, branch `master`, commit `37031d69499f6ba9f063a2ca8bf435b1529bc86d`, observed 2026-12-28. Only the repository README identity was checked. No upstream code was incorporated.
