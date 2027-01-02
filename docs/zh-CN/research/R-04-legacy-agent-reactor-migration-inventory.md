---
reactor: false
translation_of: "docs/research/R-04-legacy-agent-reactor-migration-inventory.md"
kind: research
phase: stone
observed_at: "2027-01-02"
method: "对照前代 agent-reactor 决策文档（D-00..D-07）与调研文档（R-01..R-11）全文，核对 reactor-ts v0.1.0（S-01/S-02/R-03/I-01..I-03）现状与发布/工作区审计结论"
scope: "前代 agent-reactor 能力迁移清点（已实现、可迁移与已废弃项）、Core/内建/外置插件三层落位表，以及 v0.1.0 发布与资产审计结论"
sources:
  - "agent-reactor@main:docs/decisions/D-00..D-07"
  - "agent-reactor@main:docs/research/R-01..R-11"
  - "reactor-ts@v0.1.0:docs/research/R-03-v12-light-header-and-toon-contracts.md"
  - "reactor-ts@v0.1.0:docs/specs/S-01-reactor-core-microkernel.md"
  - "reactor-ts@v0.1.0:docs/specs/S-02-m1-demo-linter-and-ledger-spec.md"
  - "reactor-ts@v0.1.0:docs/issues/I-01-demo-mvp-and-evolution-roadmap.md"
  - "reactor-ts@v0.1.0:docs/issues/I-02-git-reactor-ontology-limits.md"
  - "reactor-ts@v0.1.0:docs/issues/I-03-m1-execution-and-cutover-plan.md"
---
# R-04 · 前代 `agent-reactor` 迁移清点与既有结论归档

> 语言：[English](../../research/R-04-legacy-agent-reactor-migration-inventory.md) | **简体中文**

> 对照 `reactor-ts` `v0.1.0` 全量盘点前代 Rust 仓库 `agent-reactor` 的全部决策（`D-00..D-07`）与调研（`R-01..R-11`），区分已实现、可迁移与已废弃能力，并固化发布与工作区审计结论。

## 1. 前代决策（`D-00`..`D-07`）迁移矩阵

下表将 `agent-reactor` 的每项架构决策映射到其在 `reactor-ts` `v0.1.0` 中的落地状态与目标分层。 ^r04-dec-matrix

| 前代编号 | 前代决策核心摘要 | 在 `reactor-ts`（`v0.1.0`）中的状态 | 目标分层 / 处置方式 |
| :--- | :--- | :--- | :--- |
| `D-00` | 废弃 `Lean 4` 双栈形式化发射器与 `docs/*.md` 隐式全量捕获 | **已固化为负向知识** | **已废弃**：永不恢复 `docs/` 隐式捕获或双形式化栈，坚持严格布尔 `reactor: true` 显式接入。 |
| `D-01` | Git 原生无状态 CLI、真实工作区原地编辑、只读不可变 `RepoSnapshot`（`Worktree`/`Index`/`Commit`） | **已实现**（`P-05`、`S-01`、`S-02`） | `@reactor/core`（`Snapshot` 边界）+ `@reactor/builtins`（`input-git`/`input-fs` 输入适配器）+ `@reactor/cli`。 |
| `D-02` | 正交 `kind × phase` 本体（`chaos < exploring < stone < lattice` + `archived`）、单向边与严格 frontmatter 白名单 | **部分演进**（`I-02`、`S-02`） | `@reactor/builtins`：保留严格 `reactor: true`、`phase` 生命周期、`archived` 与单向边；按 `D-07` 极简头废除 V1.1 硬编码 `subkind` 与前提无出边限制。 |
| `D-03` | 双模 CLI（默认 Human、`REACTOR_AGENT=1`/`--format toon` 输出 TOON v4.4、`--format json`）与 10 个子命令 | **TOON 已内化 / CLI 已收窄**（`reactor-ts R-03`、`S-02`） | `@reactor/cli`：已内化 TOON v4.4 与退出码（`0/1/2/3`）；10 命令面收窄为极薄 5 命令壳（`init`/`status`/`inspect`/`check`/`sync`）。`query`/`radar`/`adopt`/`rule`/`formal` 留作插件门控候选项。 |
| `D-04` | Git 契约真相源、暂存区快照（`GIT_INDEX_FILE`）、`core.commentChar` 剪刀线、禁止 Agent 自豁免、四合一强单调棘轮 | **部分演进**（`P-07`、`S-02`） | `@reactor/builtins`：已实现暂存区校验与外置 `.reactor/ledger.toml`（取代文档内 `ack:` 与本地 SQLite）；按 `D-07` 软化硬棘轮；`commit-msg` 剪刀线钩子与 `Reactor-Override` 守卫留作可迁移运维工具。 |
| `D-05` | 正文治理快慢双轨：快轨确定性 AST/锚点 `check`（`<1s`）+ 慢轨永不阻断（`exit 0`）可插拔 `radar` 语义 Linter | **快轨已实现 / 慢轨可迁移**（`P-06`、`I-01`） | 快轨归 `@reactor/builtins`；慢轨 `radar` 阶段及临时探针（`bm25-coupling`、`normative-slot`）归外置插件（`packages/<name>`）。 |
| `D-06` | 内容寻址纯提取、6 个 `.reactor/rules/` 声明式算子（`require_structure`、`forbid_ast`、`edge_constraint`、`cardinality`、`diff_ratchet`、`table_align`）、实验性 `Bend 2` 形式化槽位 | **部分可迁移（延至 M4）**（`reactor-ts R-03`、`Q-02`、`I-01`） | 内容寻址哈希已入 `@reactor/builtins`；`@reactor/core` 零规则 DSL；M4 声明式规则引擎（`analyze-rules`）归 `@reactor/builtins`，离线形式化验证器（`packages/formal-lean` 或可选后端）严格外置。 |
| `D-07` | 语境化句向量（Late Chunking）语义命名空间、默认固态正文、V1.2 极简头、外置 `ack` 账本、行内 `[basis::]`/`[anchors::]` | **V1.2 契约已实现 / Late Chunking 可迁移**（`reactor-ts R-03`、`S-02`、`#4`） | 极简头、单行 `^slug-id`、行内关系与 `.reactor/ledger.toml` 已在 `@reactor/builtins` 落地；Late Chunking 语义去重探针归独立外置包 `@reactor/probe-late-chunking`（Issue `#4`）。 |

## 2. 前代调研（`R-01`..`R-11`）知识与基准留存矩阵

前代 `agent-reactor` 的 11 篇实证与文献调研继续构成 `reactor-ts` 设计边界与评测体系的核心证据基座。 ^r04-res-matrix

| 前代编号 | 核心实证结论 | 在 `reactor-ts` 中的状态 | 消费里程碑 / 轨道 |
| :--- | :--- | :--- | :--- |
| `R-01` | V0（24.5k LOC、6 crates）在 247/253 测试通过下仍存在 4 类静默假闭环 Bug，且摘要省略引发级联失真 | **已内化为设计护栏** | `P-01`、`P-02`、`S-02`（成对锚点 Diff + 上下文隔离 Subagent 审校防止静默假闭环）。 |
| `R-02` | 非对称只读 TOON v4.4 在同构标量表上较 Pretty JSON 省 58.7% Token、较 Compact JSON 省 35.2% | **已内化** | `reactor-ts R-03`、`S-02`、`@reactor/cli` TOON v4.4 序列化器。 |
| `R-03` | Git 钩子/索引底层时序（`GIT_INDEX_FILE`、`commit-msg` 剪刀线、同 UID PTY 伪造）；2026 Rust 解析栈实查 | **Git 事实保留 / Rust 栈已替代** | Git 事实服务 `@reactor/builtins` 运维工具；Rust crate 选型已由 Bun/TS 栈替代（`reactor-ts R-01`）。 |
| `R-04` | `Bend 2.0.40` 缺 I/O、FFI、类型推导与策略系统；纯稠密向量漏检数值/极性反转，本地 NLI 不可作 `exit 1` 硬门禁 | **已固化为硬边界** | `P-06`（`<1s` 零 ML 快轨）、`Q-02`（M4 形式化边界）、慢轨 `radar` 恒定 `exit 0`。 |
| `R-05` | 顶会文献：Agent 上下文文件高频小增量演进（*Agent READMEs* TOSEM 2026）、63.2% AI PR 改码不改文档（APSEC 2026）、指令漂移（COLM 2024）及长程评测空缺 | **保留为问题动机** | `P-01..P-03`、Issue `#10`（评测框架设计）。 |
| `R-06` | `S1–S5` 漂移分类法映射至 *ContractNLI*、*VitaminC*、*README-Drift*（7,992 条声明）及 `peps`/`keps`/`madr` 真实 Git 语料 | **可迁移评测资产** | Issue `#10`（外置基准评测框架；外部数据集保持在仓库之外）。 |
| `R-07` | ASE 2026：73.8% 已提交 `.md` 配置在首次提交后再未更新；建议引入原子事实验证（*FActScore*）度量 `Score(Index \| State)` | **保留为评测指标依据** | `P-02`、`Q-01`、Issue `#10`。 |
| `R-08` | Agent 长期记忆架构综述；否决纯个人知识库 `.md` 作为唯一真值靶标（缺可执行 `State`），锚定 Coding Agent 仓（`State=Code, Index=.md`） | **已内化为范围边界** | `P-01`、`P-06`、`P-07`。 |
| `R-09` | Luhmann 卡片盒区分三类链接（`Folgezettel`/`Nahverweise`/`Fernverweise`）；原子性 = 可寻址性；防收藏家谬误 | **已内化** | `P-08`、`reactor-ts R-03`、`Q-03`（5 类有类型关系隔离契约边与普通散文 `mentions`）。 |
| `R-10` | 原始模块度 `Q` 在小图（20–100 节点）存在分辨率极限；提出基于归一化二维结构熵压缩率与 Git 共变审计的 `S_emerge` | **可迁移指标（M2/M3）** | `Q-01`、`Q-03`、Issue `#10`（外置图健康度/评测插件）。 |
| `R-11` | 建立三步腐化因果链（无链近重复 → Top-k 槽位挤占 → LLM 频次偏置），论证基于 8K 多语编码器（`mGTE`/`bge-m3`/`jina-embeddings-v3`）的 Late Chunking 去重 | **可迁移慢轨探针** | Issue `#4`（`@reactor/probe-late-chunking` 外置独立包）。 |

## 3. 架构落位表：Core × 内建插件 × 外置插件

遵循工作区布局契约（`AGENTS.md`、`I-01`），全部已实现与可迁移能力严格按三层包边界划分。 ^r04-placement

| 架构层级 | `v0.1.0` 已实现能力 | 前代 `agent-reactor` 可迁移能力 | 明确排除 / 已废弃项 |
| :--- | :--- | :--- | :--- |
| **核心微内核**（`@reactor/core`） | 纯平台无关 TypeScript 内核，仅锁定 `cordis`：4 纯数据原语（`Node`/`Location`/`Edge`/`Diagnostic`）与对称三阶段只读管道（`Snapshot → RunInput → RunResult`）。 | 无——微内核保持冻结（`S-01`），任何规则 DSL、机器学习或平台 I/O 均不得进入 Core。 | 硬编码本体（`D-02`）、声明式规则算子（`D-06`）、SQLite 索引（`D-04`）、形式化证明器（`D-00`/`D-06`）。 |
| **内建插件**（`@reactor/builtins`） | 零重依赖内建插件：极简 frontmatter 与单行 `^slug-id` 解析、5 类关系（`basis`/`anchors`/`plans`/`supersedes`/`mentions`）、`.reactor/ledger.toml` 双哈希四象限引擎、成对锚点 Diff、1 跳 `basis` 陈旧阻尼，以及 5 命令 CLI（`@reactor/cli`）。 | 可选 Git 钩子辅助（`D-04` 的 `commit-msg` 剪刀线与 `REACTOR_AGENT=1` 自豁免守卫）、账本合并冲突恢复（Issue `#10`）、双层图 `G_contract × G_ref`（Issue `#5`）、M4 声明式规则引擎（`analyze-rules`，`D-06`/`Q-02`/`I-01`），以及经 `Q-03` 验证后的可选 `query`/`adopt` 人体工学能力。 | `docs/*.md` 隐式捕获（`D-00`）、文档内 `ack:`/`depends_on:`/`anchors:` 账本（`D-02`/`D-04`）、静默改写散文正文（前代 `R-01`）。 |
| **外置插件**（`packages/<name>`） | 架构接缝已就绪（`P-08`、`reactor-ts R-02`）；外部基准数据集严格留在仓库之外。 | `packages/ast-contract` AST 符号契约外壳（Issue `#5`/`Q-01`/`Q-02`，引入 TS Compiler API 或 Tree-sitter 时独立分包）、`@reactor/probe-late-chunking`（Late Chunking 语义去重 + Query 级 Z-Score 凸融合，`D-07`/前代 `R-11`/Issue `#4`）、`radar` 慢轨临时探针（`D-05`）、`S_emerge` 结构熵与共变评测框架（前代 `R-06`/`R-07`/`R-10`/Issue `#10`）、M4 离线形式化验证插件（`packages/formal-lean` 或可选后端，`D-06`/`Q-02`/`I-01`）。 | 本地 NLI 或稠密向量 `exit 1` 硬门禁（前代 `R-04`）、`Lean 4` 双栈发射器（`D-00`）、V0 封闭 DSL 与 `tx` 沙箱（前代 `R-01`）。 |

## 4. 既有发布、分支与工作区审计结论

开源前与发布后的工作区审计确立了以下四项持久结论，用于指导后续维护。 ^r04-audit-conclusions

- **干净的 `v0.1.0` 单根快照**：`main`（`v0.1.0`）是干净的单根 orphan 快照（128 个文本文件、736.52 KiB），无二进制文件且无本机路径泄露，无需重做 `main` 提交历史。

- **开源前分支隔离**：历史分支 `feat/probe-late-chunking` 与 `main` 无共同祖先且提交历史包含开源前本机路径，已从公开远端删除；后续 Late Chunking 开发须从 `main` 重新切出干净分支（跟踪于 Issue `#4`）。

- **外部测试环境与数据集边界**：多仓联调测试环境（如本地 federation 测试环境）及外部 NLP/软工评测语料均严格保留在 `reactor-ts` 仓库之外，以维持轻量工作区边界。

- **前代编译产物可安全清理**：前代 Rust 仓库中的 Cargo 编译缓存（`target/`）不含任何源码或文档，本地磁盘吃紧时可直接清理而不损失任何归档资产。
