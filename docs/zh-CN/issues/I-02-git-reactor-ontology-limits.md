---
reactor: false
translation_of: "docs/issues/I-02-git-reactor-ontology-limits.md"
kind: issue
subkind: todo
state: done
phase: exploring
---
# I-02 · 旧版 `git-reactor` 硬编码本体对“模型类前提”与前提间依赖的限制及消解记录

> 语言：[English](../../issues/I-02-git-reactor-ontology-limits.md) | **简体中文**

> 上游基线：[basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]]

## 1. 现象记录（2026-12-13）

过渡期使用全局 Rust 版 V1.2 `git-reactor` 校验新增前提 `P-07`、`P-08` 时，暴露出两项硬编码本体限制：
1. `E_INVALID_SUBKIND`：`premise` 的 `subkind` 被硬编码枚举限制为 `context | pain | rq | philosophy | preference | constraint`，拒绝 `model`（导致模型类前提被迫暂借 `subkind: philosophy`）。
2. `E_ROOT_HAS_DEPS`：`premise` 与 `research` 被强制要求零内部出边（`depends_on: []`），导致 `P-08` 对 `P-07` 的真实推导依赖只能退化为无拓扑保护的正文文字提及。

## 2. 根因与架构教训

- V1.2 将特定方法论本体焊死在内核枚举中，导致工具反过来削足适履地扭曲文档表达。
- 前提之间客观存在分层推导（如物理寻址前提建立在双层状态机模型前提之上），一刀切禁止出边会切断上游前提修订时的下游 `stale` 提醒。

## 3. 已落地消解结果（2026-12-16 M1 自举闭合）

结合 `P-08` §5 扩展点 1 与 `I-01` 两代工具交接决议，本问题无需亦严禁回头修改只读封存仓 `agent-reactor` 中的 Rust 代码，已完成两步闭环消解：
- **在 `reactor-ts` 插件层解除硬编码限制**：`parseWorkspaceConfig` 在 `reactor.toml` 缺失时返回 v1 默认值，否则解析 TOML（`version = 1`），要求 `[vocab].phases` 非空（默认 `DEFAULT_PHASES`）并保持 `kinds`/`subkinds` 开放（默认空数组 `[]`），基于 `DEFAULT_RELATIONS` 合并可扩展 `[relations]` 注册表，同时解析 `[workspace]`（`doc_extensions`、`ignore_dirs`）、`[aliases]`/`[workspace.aliases]` 与 `[cohesion]`（`enabled`、`max_doc_lines`、`max_paragraph_sentences`）[anchors:: [parseWorkspaceConfig](../../../packages/builtins/src/service-doc.ts#L66-L84)] ^e204b7
- **在本仓文档新语法重构时回填真实分类与推导边**：`P-07-state-index-model.md` 与 `P-08-index-spectrum-block-and-evolution.md` 已更新为 `subkind: model`，并在 `P-08` 显式补回指向 `P-07-state-index-model#^4c19a0` 的块级 `basis` 契约边。
