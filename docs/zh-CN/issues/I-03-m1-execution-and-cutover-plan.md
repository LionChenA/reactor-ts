---
reactor: false
translation_of: "docs/issues/I-03-m1-execution-and-cutover-plan.md"
kind: issue
subkind: todo
state: done
phase: exploring
---
# I-03 · M1 Demo 阶段分波次开发、Subagent 审核与 E2E 验收计划

> 语言：[English](../../issues/I-03-m1-execution-and-cutover-plan.md) | **简体中文**

> **执行边界与硬门禁声明**：本计划是 2026-12-13 规划会话定稿的完整工程开发与自举切换计划。
> **双重硬验收铁律（2026-12-13 人类拍板）**：① **每一开发波次收尾必须通过独立 Subagent 代码与规格审核门禁**（零上下文污染核对 `S-01 / S-02` 契约）；② **M1 交付与换代前必须 100% 通过真实临时 Git 仓库 6 大场景 E2E 测试套件（`bun test` 单次运行全绿，严禁固定 `sleep` 与跳过断言）**。
> **零治理真空铁律**：严禁在 Wave 3 E2E 全绿及 Wave 4 新全局二进制实机核验通过前提前清理旧版 `~/.cargo/bin/git-reactor` 或剥离现行文档头部。
> 上游基线：[basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[S-01-reactor-core-microkernel#^s01f10]]] · [basis:: [[S-02-m1-demo-linter-and-ledger-spec#^s02f10]]] · [basis:: [[I-01-demo-mvp-and-evolution-roadmap#^7e4a90]]] · [basis:: [[I-02-git-reactor-ontology-limits#^e204b7]]]

---

## Wave 0 · 历史规范内化与源码白盒差集摸底

- [x] **历史设计内化迁移**：将原仓 `agent-reactor/docs/` 中本仓仍引用的承重结论（`D-07 / Q-12` 极简头与每行一句词法边界、`D-06` 规则算子模式、`Q-09 / R-09` 健康度判据）提炼内化入本仓 `docs/research/R-03-v12-light-header-and-toon-contracts.md`，摆脱跨仓文档依赖。
- [x] **现有源码只读差集审计**：盘点 `package.json`、`packages/core`、`packages/builtins` 与 `packages/cli` 既有代码，列出相对 `S-02` 的精确文件级映射清单（严守 `@reactor/core` 零平台 API 与零改动冻结基线）。
- [x] **Subagent 门禁 G0**：派生独立 Reviewer Subagent 核查文件级改动映射表，确认无任何插件直连 `cordis`、无突破 `S-01` 三阶段只读管道边界。

## Wave 1 · 极简头准入、同一行 `^slug-id` 提取与可插拔关系注册表

- [x] **极简轻头准入插件（`S-02` §1）**：支持 `reactor: true`、`phase`（默认 `exploring`）及 `.reactor/` 可配置词表的可选 `kind / subkind / tags / aliases`；以规范化相对路径（或唯一文件名干）寻址，不再要求头部 `id / depends_on / ack`。
- [x] **同一行单句 `^slug-id` 与五类关系提取插件（`S-02` §3）**：实现可插拔关系注册表（默认 `basis / anchors / plans / supersedes / mentions`）；对行尾 `^slug-id` **严格只截取同一物理行**剥离标签计算 `block_digest` 并记录精确行号；实现代码注释 `TODO(Doc#^slug-id)` 注释感知只读反查插件。
- [x] **Subagent 门禁 G1**：单元测试覆盖单行摘要邻行修改隔离、各类行内语法边界与注释反查；由独立 Reviewer Subagent 逐条对照 `S-02` §1/§3 审核通过。

## Wave 2 · `.reactor/ledger.toml` 双哈希账本、四象限引擎与成对 Diff 对账卡

- [x] **防自指双哈希外置账本（`S-02` §2.1）**：实现 `.reactor/ledger.toml` 稳定字典序读写，维护 `(base_doc_tree, base_code_tree)` 内容树哈希、边级 `{ from_digest, to_digest }` 与可选 `parent_git_rev` 参考。
- [x] **四象限状态机与方案 3 闭合分析插件（`S-02` §2.2）**：实现 `ALIGNED (0,0)`、`DOC_AHEAD (Δ,0)`、`CODE_AHEAD (0,Δ)` 与 **`CO_MODIFIED_UNVERIFIED (Δ,Δ)`** 四象限判态；实现 `worktree` 途中免扰（恒 `exit 0`）vs 闭合模式（`--staged` / `--close` / Git Diff `- [ ] → - [x]` 跃迁）、`basis` 无环与 1-hop `stale` 阻尼。
- [x] **成对差分对账卡生成器（Paired Anchor Diff）**：对未对齐与并发未审的 `anchors` 边，确定性抽取“左侧单行 `^slug-id` 前后 Diff ⇄ 右侧锚定代码片段 Git Diff”并排对账结构。
- [x] **Subagent 门禁 G2**：单测覆盖四象限（重点验证 `(Δdoc, Δcode)` 绝不假绿放行）与 1-hop 阻尼；独立 Reviewer Subagent 审核账本原子提交无自指悖论、无静默盲签漏洞。

## Wave 3 · 五命令 CLI、Harness 独立审校协议与 6 场景全真 E2E 测试套件

- [x] **CLI 装配与双模渲染（`S-02` §4）**：在 `packages/cli` 落地 `init / status / inspect / check / sync` 五子命令、`--help`、`human` 与紧凑 `agent`（TOON/JSON）渲染器及退出码策略（`sync` 须指定目标或 `--reviewed`）。
- [x] **Agent Harness 闭合审校协议（`SKILL.md`）**：固化“途中按图索骥免扰 → 闭合跑 `check --close` → 凡出成对差分对账卡必派零历史噪音的独立 Reviewer Subagent 核查单句↔代码语义对齐及测试结果 → 审过再 `sync`”的标准工作流。
- [x] **全真临时 Git 仓库 E2E 测试矩阵（`bun test` 实跑 CLI 进程与真实 Git 提交，6 项全绿）**：
  1. **E2E-1 单行引用零误报隔离**：`init` + `sync` 后修改同篇 `.md` 上下相邻非锚定行，`check --close` 必须 `exit 0` 零告警；
  2. **E2E-2 途中免扰与闭合拦截**：`worktree` 修改锚定代码未同步文档时，普通 `check` 恒 `exit 0` 输出导航，`check --close` 报 `CODE_AHEAD` 并 `exit 1`；
  3. **E2E-3 `(Δdoc, Δcode)` 非预期并发漂移拦截**：同时改动 `doc#^slug-id` 单行与锚定代码（模拟修改中漂移），`check --close` 必须报 `CO_MODIFIED_UNVERIFIED`（`exit 1`）并完整输出单行⇄代码成对 Diff 对账卡；显式 `sync --reviewed` 后恢复 `exit 0`；
  4. **E2E-4 规划待办完结闭合**：Git Diff 将 `- [ ]` 改为 `- [x]` 但未转化为 `anchors` 或消解时，`check` 自动触发闭合拦截 `exit 1`；
  5. **E2E-5 多跳链 1-hop 阻尼防雪崩**：`A#^id ← B#^id ← C` 链中修改 `A#^id` 并同步 `A`，仅 1-hop 的 `B` 标 `stale`，2-hop 的 `C` 不发生连坐阻断雪崩；
  6. **E2E-6 性能与契约异常边界**：实测单次离线快轨 `<1s`；非法配置/断链/成环准确返回对应 `exit 1 / exit 2 / exit 3`。
- [x] **Subagent 门禁 G3（QA + 代码双盲终审）**：独立 Subagent 审校通过，PR #7 与 PR #8（PR-B1）均已通过 CI 并合入 `main`。

## Wave 4 · 全局工具编译换代、旧版 `git-reactor` 清理与本仓文档自举重构

- [x] **全局工具编译与旧版退役**：已用 Bun 编译安装 `~/.bun/bin/reactor` 并实机冒烟通过；PR #9、PR #11 与 PR #12 合入 `main` 并复验自举全绿后，已按人类确认通过 `cargo uninstall reactor-cli` 彻底卸载旧版 `~/.cargo/bin/{git-reactor,reactor}`（前序原型仓 `agent-reactor` 保持只读不动）。
- [x] **本仓现行文档新语法重构与自举**：按 `S-02` 将本仓 `docs/` 重构为“极简头（保留 `phase` 与 `kind/subkind`）+ 单行块标识 + 行内双链（补回 `P-08 → P-07` 推导边并闭合 `I-02`）+ `.reactor/ledger.toml`”，清理旧 `.reactor/rules/` 与旧 Git Hooks，更新根 `AGENTS.md` 与文档导航，跑通本仓自举 `check --close` 全绿并经独立 Subagent 终审签收。
