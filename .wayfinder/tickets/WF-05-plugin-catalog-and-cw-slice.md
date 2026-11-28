---
id: WF-05
title: 全量插件目录与 CW 切片切分
parent: ../MAP.md
label: wayfinder:grilling
status: closed
assignee: null
blocked_by:
  - ./WF-04-minimal-microkernel-cordis-tailoring.md
blocks:
  - ./WF-06-ts-nlp-probe-and-team-boundary.md
---
# 全量插件目录与 CW 切片切分

## Question

在 [极简微内核 Cordis 魔改与裁剪方案](./WF-04-minimal-microkernel-cordis-tailoring.md) 拍板的 `reactor-core` 微内核之上，完成两项插件架构切分（决议将解锁 [TS 内核对接 NLP 探头与 HCI 队友协作边界](./WF-06-ts-nlp-probe-and-team-boundary.md)）：

1. **全量插件目录归位**：将原 V0/V1.2 的能力与新需求逐一映射为正交插件（如 Git 快照源、显式白名单过滤插件、`Doc ↔ State` 锚定提取插件、`Doc ↔ Doc` 双链提取插件、慢轨语义 Linter 插件、门禁策略/退出码插件、人机双模渲染插件、外置账本插件，以及明确标为考后远期的普通 `.md` 建链推荐、四相本体、SQLite、规则引擎、Bend 2、多仓联邦插件），确认各插件之间的 `provide`/`inject` 依赖无环且无职责重叠；
2. **`reactor-cw` 早期路标切分**：从同一份插件目录中挑出面向 ISA407 NLP 课程验证「`Doc ↔ State` 与 `Doc ↔ Doc` 双映射价值」的最小可插拔配置集（`profile: cw`），确保能够通过核心 `isolate` 原生跑出干净的 2×2 消融组合（无映射 / 仅 State 映射 / 仅 Doc 映射 / 双映射）。

## Scope Closure

- **已移出当前内核地图范围（Out of scope · 2026-11-27）**：用户指示当前阶段只聚焦基于 Cordis 的极简内核设计，所有具体功能（含白名单、映射提取、语义 Linter、CW 切片等）统一归入后续插件待办池，待极简内核规格定稿后再另起地图逐个讨论。
