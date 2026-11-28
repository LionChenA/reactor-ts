---
id: WF-03
title: 核心领域模型与术语表
parent: ../MAP.md
label: wayfinder:grilling
status: closed
assignee: active-session
blocked_by: []
blocks:
  - ./WF-04-minimal-microkernel-cordis-tailoring.md
---
# 核心领域模型与术语表

## Question

在不引入任何 V1.2 上层方法论（四相状态机、7 类节点、声明式规则算子、SQLite、Bend 2）的前提下，确定 `reactor-core` 的最小统一领域模型与项目级术语表（`GLOSSARY.md`）：

1. 核心层最少需要哪些不可再减的数据原语（例如 `StateNode`、`DocNode`、文档内可寻址 `Slice`、区分 `.md ↔ .md` 与 `.md ↔ State` 的 `MappingEdge`、记录 `committed vs target` 指纹的 `ViewLedger`、`Diagnostic`、以及显式写操作使用的 `RevertibleEffect`）？
2. 如何用清晰、无歧义的术语严格区分 **Plugin Graph（插件/服务依赖图）** 与 **Data Graph（文档-状态双映射图）**，并把「Core 面向全部 `.md` 文件、显式白名单归属默认过滤插件」与「只宣称提醒义务、不硬编码退出码」落进核心模型契约？
3. 同步审视 `docs/premises/P-01..P-06` 中的 7 个 `[?...]` 空洞，识别是否存在隐性过度 claim 或过早设计需要收缩；收口结果将直接解锁 [极简微内核 Cordis 魔改与裁剪方案](./WF-04-minimal-microkernel-cordis-tailoring.md)。

## Resolution

- **交付资产**：[核心领域模型与术语表](../../docs/GLOSSARY.md)。
- **已锁定的核心裁决**：
  1. **范式与容器基座（路线 3）**：一行不改、精确 pin 死原版 `cordis@4.0.0-rc.14`，上方仅写极薄安全门面（`Core Façade`），实行**全插件驱动（Everything-is-a-Plugin）**——连图计算、双视图指纹账本、显式白名单、链接解析、退出码策略与渲染器均作为平等标准 `Service` 插件挂载，零内核特权；插件层禁止直接 `import "cordis"` 以保留随时切换自研微内核的可逆性。
  2. **四项不可再减纯数据原语**：`Node`（`uri`, `kind: 'doc' | 'state'`, `digest`, `content?`, `meta?`）、`Location`（`uri`, `anchor?`, `lineStart?`, `lineEnd?`）、`Edge`（`from`, `to`, `kind: 'doc-doc' | 'doc-state'`, 开放 `rel: string`, `meta?`）、`Diagnostic`（`code`, `level`, `at`, `related?`, `message`, `hint?`）。
  3. **零预设语义与双图正交**：底板严格区分 `Plugin Graph` 与 `Data Graph`；`Edge.rel` 保持完全开放字符串（不硬编码因果/提及分类）；底板面向全部 `.md`、不硬编码退出码（只宣称并履行提醒义务）。
  4. **前提草案状态**：`docs/premises/P-01..P-06` 仍保持 `phase: exploring` 留待人类逐条审定；`[?P06-EXIT-POLICY]` 已在底板侧自然明晰（退出码策略全部归属 CLI/策略插件）。
- **下游解锁**：前置调研 [Cordis v4 能力边界与 Bun 兼容性调研](./WF-01-cordis-v4-bun-compatibility.md) 与本票均已关闭，[极简微内核 Cordis 魔改与裁剪方案](./WF-04-minimal-microkernel-cordis-tailoring.md) 现已全面解锁。
