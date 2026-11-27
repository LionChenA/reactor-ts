# AGENTS.md

本仓库为 `reactor-ts`（TypeScript 极简可插拔 `reactor-core` 与插件体系，CLI 与默认插件以 Bun 为基线）。

- **历史参考**：`/Users/lion/agent-reactor`（`archive/v0-final` 与 `v1.2-demo-freeze`）仅为只读参考，严禁修改原仓或将 V1.2 重型单体假设照搬进本仓核心。
- **目录分工**：`docs/` 为 V1.2 `git-reactor` 受控设计文档（带 `reactor: true`）；`.wayfinder/` 为 Wayfinder 本地 Markdown 决策追踪器（不带 `reactor: true`）。
- **硬护栏**：未经当前会话用户明确指令严禁执行 `git commit`；当前阶段以 Wayfinder 决策规划为主（Plan, don't do），在架构规格拍板前不写业务源码。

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
