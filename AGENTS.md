# AGENTS.md

This repository houses `reactor-ts`, a minimal pluggable `@reactor/core` microkernel and plugin ecosystem targeting Bun for its CLI and built-in plugins.

- **Historical Reference**: Essential contracts from the predecessor `agent-reactor` prototypes (`archive/v0-final` and `v1.2-demo-freeze`) are internalized in `docs/research/R-03-v12-light-header-and-toon-contracts.md`; never carry legacy V1.2 monolithic assumptions into `@reactor/core`.
- **Workspace Layout (Bun Workspaces)**: `packages/core` (`@reactor/core`, pure platform-free TypeScript pinning only `cordis`), `packages/builtins` (`@reactor/builtins`, zero-heavy-dependency built-in plugins), and `packages/cli` (thin 5-command shell); **plugins requiring heterogeneous runtimes or heavy dependencies live in standalone `packages/<name>` packages**; external benchmark datasets live outside this repository; `docs/` is self-hosted by `reactor` (`reactor: true` + `.reactor/ledger.toml`), while `docs/zh-CN/` provides 1:1 Simplified Chinese mirrors (`reactor: false`).
- **Hard Guardrails**: Plugins and the CLI must never `import "cordis"` directly; `packages/core/src` must never import platform APIs; never run `git commit` without explicit user instruction in the current turn.

## GitHub Workflow

GitHub Issues and pull requests drive task and decision tracking for this repository:

- New tasks and decisions go to GitHub Issues (labels `type:feature` / `type:bug` / `type:design` / `type:chore`).
- Never push directly to `main`. Branch from `main` as `feat|fix|docs|chore/<issue-id>-<slug>`, open a PR linked to its issue (`Closes #<id>`), wait for green CI, and land changes via squash merge.

<!-- reactor-ts:begin -->
## reactor-ts Self-Hosting Workspace Governance

This repository governs `.md` documents whose YAML frontmatter sets strict boolean `reactor: true` (unmarked `.md` files are ignored) against the external `.reactor/ledger.toml` dual-hash ledger.
- Skill reference & mandatory 4-step closure protocol: `skills/reactor-ts/SKILL.md`.
- Binary resolution: `reactor` on `PATH` (or `bun packages/cli/src/index.ts` in local workspace checks).
- Always set `REACTOR_AGENT=1` for compact TOON v4.4 output.
- Discover graph & sync state: `REACTOR_AGENT=1 reactor status` and `REACTOR_AGENT=1 reactor inspect <uri|uri#^block-id>`.
- In-flight edits: bare `reactor check` on `worktree` is non-blocking (`exit 0`) unless a `- [ ] -> - [x]` flip or `state -> done` transition auto-triggers closure.
- Closure gate: before finishing any turn that closes tasks, edits anchored slices, or prepares a commit, run `REACTOR_AGENT=1 reactor check --close` (or `--staged`).
- Paired Anchor Diff review: whenever `check --close` emits `paired_diffs`, audit every card through a fresh, context-isolated Reviewer Subagent before advancing `.reactor/ledger.toml` via `REACTOR_AGENT=1 reactor sync <target...|--reviewed>`, then re-run `REACTOR_AGENT=1 reactor check --close` (`exit 0`).
<!-- reactor-ts:end -->
