---
reactor: false
translation_of: "docs/premises/P-01-context.md"
kind: premise
subkind: context
phase: exploring
---
# P-01 · 事实背景与历史承接

> 语言：[English](../../premises/P-01-context.md) | **简体中文**

- 在 Git 仓库中，人类与 AI Agent 通过自然语言对话共同演进 `.md` 文档（自然语言状态与索引图）与代码/配置文件（可执行状态），默认从项目 Day 0 起相伴成长（详见 `P-03`、`P-06`、`P-07`）。
- 仓内 `.md` 同时存在两类自然关联：文档之间（`.md ↔ .md` 类型化双链）以及文档块与代码或其他文件之间（`.md#^slug-id ↔ code / file` 契约与规划映射）。
- 本仓库是继两代原型之后的克制重写起点（前序原型 `agent-reactor` 的 `archive/v0-final` 与 `v1.2-demo-freeze`）；过渡期曾暂借全局 V1.2 `git-reactor` 守护基本防线，现已由 `reactor-ts` 完成 M1 自举接管并退役旧版工具（见 `I-01`、`I-03`）。
- 前两代实践表明，在验证极简核心闭环之前就把过多上层方法论焊入核心，会显著抬高复杂度与维护成本。
- **已审定收口（2026-12-13）**：原空洞 `P01-SCOPE-CHECK` 已收口——首期明确聚焦“单仓、Day-0 文档与代码相伴成长、Human-Agent 对话驱动双层状态演进”场景（保持 `phase: exploring`，待 M1 自举交接时统一升格）。
