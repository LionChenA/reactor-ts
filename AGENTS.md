# AGENTS.md

本仓库为 `reactor-ts`（TypeScript 极简可插拔 `@reactor/core` 与插件体系，CLI 与默认插件以 Bun 为基线）。

- **历史参考**：`/Users/lion/agent-reactor`（`archive/v0-final` 与 `v1.2-demo-freeze`）仅为只读参考，严禁修改原仓或将 V1.2 重型单体假设照搬进本仓核心。
- **包与目录组织（极轻 Bun Workspaces）**：`packages/core`（`@reactor/core` 纯 TS 零平台 API，唯一 pin `cordis`）、`packages/builtins`（`@reactor/builtins` 轻量零重依赖内置插件）、`packages/cli`（薄壳）；**异构运行时或重依赖插件单列 `packages/<name>`**；课程评测数据集与论文外置，不混入本仓；`docs/` 由本仓自研 `reactor` 自举治理（`reactor: true` + `.reactor/ledger.toml`），`.wayfinder/` 为已归档本地决策追踪器（不写 `reactor: true`）。
- **硬护栏**：严禁插件与 CLI 直接 `import "cordis"`；严禁在 `packages/core/src` 引入平台 API；未经当前会话用户明确指令严禁执行 `git commit`。

## GitHub Workflow

GitHub Issues and pull requests drive task and decision tracking for this repository:

- New tasks and decisions go to GitHub Issues (labels `type:feature` / `type:bug` / `type:design` / `type:chore`); `.wayfinder/` is archived historical context — do not open new tickets there.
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
