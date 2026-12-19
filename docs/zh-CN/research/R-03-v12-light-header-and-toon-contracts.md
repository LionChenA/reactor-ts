---
reactor: false
translation_of: "docs/research/R-03-v12-light-header-and-toon-contracts.md"
kind: research
phase: stone
observed_at: "2026-12-14"
method: "核验前序原型 agent-reactor（v1.2-demo-freeze）的冻结决策（D-03/D-06/D-07）与研究/问题记录（Q-09/Q-12/R-09），并对照本仓 S-01/S-02/Q-02 边界"
scope: "内化 V1.2 双模 CLI 与 TOON v4.4 编码、极简头与单行 ^slug-id 边界、算子与微内核解耦边界，以及类型化链接健康背景，为 M1 后续实现提供只读契约"
sources:
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-03-dual-mode-cli-and-toon.md"
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-06-merkle-graph-and-formal-slot.md"
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-07-contextual-embedding-namespace-and-default-solid-prose.md"
  - "agent-reactor@v1.2-demo-freeze:docs/questions/Q-09-authentic-eval-and-metrics.md"
  - "agent-reactor@v1.2-demo-freeze:docs/questions/Q-12-obsidian-native-line-graph-and-external-state.md"
  - "agent-reactor@v1.2-demo-freeze:docs/research/R-09-zettelkasten-origin-and-digital-evolution.md"
---
# R-03 · V1.2 极简头、单行边界与 TOON v4.4 契约内化

> 语言：[English](../../research/R-03-v12-light-header-and-toon-contracts.md) | **简体中文**

> 本研究节点将 V1.2 只读参考仓（`agent-reactor`）中与 M1 Demo 直接相关的四项契约内化为本仓可引用基线，避免后续波次跨仓隐式依赖。

## 1. V1.2 `D-03` 双模 CLI 与 TOON v4.4 编码契约

- **确定性双模路由**：默认输出面向人类的终端结构化视图；当环境变量 `REACTOR_AGENT=1` 或显式传入 `--format toon` 时，自动切换为面向 LLM 只读输入的 TOON v4.4 编码，保留 `--format json` 供脚本管道消费。
- **同构标量表编码**：每个子表列集合必须严格同构且仅含标量（`string | number | boolean`），缺失或空标量单元统一填 `"-"`，严禁混入嵌套数组或嵌套对象。 ^3b6e58
- **表头与空表语法**：空表固定编码为 `table: []`；非空表编码为 `table[N]{col1,col2,...}:` 后接每行两空格缩进的逗号分隔标量行 `  v1,v2,...`。
- **单元格转义与引号规则**：当字符串包含 `,` `:` `"` `\` `[` `]` `{` `}` `#`、首尾空白或换行 `\n` 时，必须加双引号并用 `\"`、`\\`、`\n` 转义，确保每条记录严格占单行物理输出。
- **四元组诊断与成对 Diff 映射**：每条诊断固定携带 `定位(file:line) + 差异(diff) + 原因(why) + 修复指引(hint)`，在 TOON 中映射为 `diagnostics{code,level,at,related,why,hint}` 与 `paired_diffs{from,line,to,state,from_before_digest,from_after_digest,to_before_digest,to_after_digest,doc_before,doc_after,code_diff}`（其中 `why` / `diff` 随规则与渲染器确定性填充）。

## 2. V1.2 `D-07` & `Q-12` 极简头与单行 `^slug-id` 边界

- **极简 Frontmatter 准入**：受控 `.md` 仅要求严格布尔值 `reactor: true`（`phase` 缺省为 `exploring`，开放 `kind`、`subkind`、`tags`、`aliases`、`title`、`state`）；废除正文顶部 `id`、`depends_on`、`anchors` 与 `ack` 机器账本。
- **Semantic Line Breaks 与块锚定**：正文遵循每行一句（Semantic Line Breaks），行尾可选附着单行块标识 `\s+\^([a-zA-Z0-9][a-zA-Z0-9-_]*)\s*$`。
- **零连坐单行摘要**：`block_digest = sha256_16(stmt)` 仅对剥离 `^slug-id` 后的该单行陈述句计算，实现 0% 邻行误报；外部内容树与块水位线统一存放在 `.reactor/ledger.toml`。

## 3. V1.2 `D-06` 算子与微内核解耦边界

- **核心零规则原则**：`signature_cutoff`、`closure_ratchet`、`bounded_cascade` 与 `phase_monotonicity` 等声明式规则算子严禁进入 `@reactor/core`（`S-01`）。
- **M1 落地形态**：通用声明式规则 DSL 延期至 M4（`Q-02`）；M1 阶段在 `@reactor/builtins` 中以具体 TypeScript 插件实现（如 `closureAnalyzerPlugin`、`graphServicePlugin`）。

## 4. V1.2 `Q-09` & `R-09` 类型化链接健康背景

- **关系语义分层**：结构健康校验必须区分契约型追踪关系（`basis`、`anchors`）与有向无环图关系（`basis`、`supersedes`），不可与无类型散文提及（`mentions`）或生命周期关联（`plans`）混同处理。
- **级联雪崩阻断**：针对 `basis` 依赖变动，采用 1-hop `stale` 阻尼截断，避免将全图边视为均等强依赖而引发多跳级联雪崩。
