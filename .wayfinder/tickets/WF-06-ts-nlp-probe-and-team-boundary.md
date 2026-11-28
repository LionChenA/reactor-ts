---
id: WF-06
title: TS 内核对接 NLP 探头与 HCI 队友协作边界
parent: ../MAP.md
label: wayfinder:grilling
status: closed
assignee: null
blocked_by:
  - ./WF-02-ts-bun-late-chunking-nlp-probe.md
  - ./WF-05-plugin-catalog-and-cw-slice.md
blocks: []
---
# TS 内核对接 NLP 探头与 HCI 队友协作边界

## Question

基于 [TS/Bun 对接 Late Chunking NLP 探头的可行性调研](./WF-02-ts-bun-late-chunking-nlp-probe.md) 与 [全量插件目录与 CW 切片切分](./WF-05-plugin-catalog-and-cw-slice.md)，确定慢轨 NLP 探头插件与课程评测层的协作边界：

1. 敲定 `reactor-core` 慢轨语义探头插件的统一输入/输出数据契约（消费核心图与文档切片，输出非阻断语义诊断，缺模型或 API 时静默降级且零污染确定性快轨）；
2. 明确 `reactor-cw` 早期路标阶段，TS 微内核插件与 Python 侧 NLP 部件消融 / 评测脚本（`Score_n` 与 `Comparator`）之间的职责分界线，保证 MSc HCI 队友无需深入微内核实现细节即可独立完成各自 NLP 模块、复现实验数据并从容应对现场口试。

## Scope Closure

- **已移出当前内核地图范围（Out of scope · 2026-11-27）**：用户指示当前阶段只聚焦基于 Cordis 的极简内核设计，NLP 探头插件与课程评测协作边界统一延后至后续插件待办池（前置调研报告 `research/ts-bun-late-chunking-nlp @ 521c543` 保持留存备查）。
