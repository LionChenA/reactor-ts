# AGENTS.md

本仓库为 `reactor-ts`（TypeScript 极简可插拔 `reactor-core` 与插件体系，CLI 与默认插件以 Bun 为基线）。

- **历史参考**：`/Users/lion/agent-reactor`（`archive/v0-final` 与 `v1.2-demo-freeze`）仅为只读参考，严禁修改原仓或将 V1.2 重型单体假设照搬进本仓核心。
- **包与目录组织（极轻 Bun Workspaces）**：`packages/core`（`@reactor/core` 纯 TS 零平台 API，唯一 pin `cordis`）、`packages/builtins`（`@reactor/builtins` 轻量零重依赖内置插件）、`packages/cli`（薄壳）；**异构运行时或重依赖插件单列 `packages/<name>`**；课程评测数据集与论文外置，不混入本仓；`docs/` 受 V1.2 `git-reactor` 治理（`reactor: true`），`.wayfinder/` 为本地决策追踪器（不写 `reactor: true`）。
- **硬护栏**：严禁插件与 CLI 直接 `import "cordis"`；严禁在 `packages/core/src` 引入平台 API；未经当前会话用户明确指令严禁执行 `git commit`。

## GitHub Workflow

GitHub Issues and pull requests drive task and decision tracking for this repository:

- New tasks and decisions go to GitHub Issues (labels `type:feature` / `type:bug` / `type:design` / `type:chore`); `.wayfinder/` is archived historical context — do not open new tickets there.
- Never push directly to `main`. Branch from `main` as `feat|fix|docs|chore/<issue-id>-<slug>`, open a PR linked to its issue (`Closes #<id>`), wait for green CI, and land changes via squash merge.

<!-- git-reactor:begin -->
## git-reactor Workspace Governance

This repository governs `.md` specs whose YAML frontmatter sets `reactor: true` (unmarked `.md` files are ignored).
- Skill reference: `skills/agent-reactor/SKILL.md`.
- Binary resolution: `git-reactor` on `PATH`, else `./target/release/git-reactor` or `./target/debug/git-reactor`.
- Always set `REACTOR_AGENT=1` for compact TOON output.
- Discover graph & holes: `status`, `query --holes`, `inspect <id|path>`.
- Opt in `.md` files with `adopt <paths...>`; update digests with `ack --all`.
- Before finishing any turn that edits governed `.md` or anchored files, run `REACTOR_AGENT=1 git-reactor check --cohesion` (even without `git commit`).
- Never emit `Reactor-Override:` trailers when `REACTOR_AGENT=1`.
<!-- git-reactor:end -->
