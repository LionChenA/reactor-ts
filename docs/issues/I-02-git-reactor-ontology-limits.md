---
reactor: true
id: I-02
kind: issue
subkind: todo
state: open
phase: exploring
depends_on:
  - P-08
---
# I-02 · 旧版 `git-reactor` 硬编码本体对“模型类前提”与前提间依赖的限制及消解计划

## 1. 现象记录（2026-12-13）

过渡期使用全局 Rust 版 V1.2 `git-reactor` 校验新增前提 `P-07`、`P-08` 时，暴露出两项硬编码本体限制：
1. `E_INVALID_SUBKIND`：`premise` 的 `subkind` 被硬编码枚举限制为 `context | pain | rq | philosophy | preference | constraint`，拒绝 `model`（导致模型类前提被迫暂借 `subkind: philosophy`）。
2. `E_ROOT_HAS_DEPS`：`premise` 与 `research` 被强制要求零内部出边（`depends_on: []`），导致 `P-08` 对 `P-07` 的真实推导依赖只能退化为无拓扑保护的正文文字提及。

## 2. 根因与架构教训

- V1.2 将特定方法论本体焊死在内核枚举中，导致工具反过来削足适履地扭曲文档表达。
- 前提之间客观存在分层推导（如物理寻址前提建立在双层状态机模型前提之上），一刀切禁止出边会切断上游前提修订时的下游 `stale` 提醒。

## 3. 已拍板消解路径（2026-12-13 收口，并入 M1 交接执行）

结合 `P-08` §5 扩展点 1 与 `I-01` 两代工具交接决议，本问题无需亦严禁回头修改只读封存仓 `agent-reactor` 中的 Rust 代码，按以下两步消解：
- **在 `reactor-ts` 插件层解除硬编码限制**：M1 的关系与本体注册表不在 `@reactor/core` 或基础插件中焊死封闭 `subkind` 枚举，允许任意节点间通过块级 `[basis:: [[Note#^slug-id]]]` 声明有向无环推导边（仅由 DAG 无环与相态单调算子守底线）。
- **在本仓文档新语法重构时回填真实边（对齐 `I-03` Track 4）**：待 `reactor-ts` 全局工具替代旧版 `git-reactor` 后，重构本仓 `docs/` 时修正 `P-07 / P-08` 分类标签，并显式补回 `P-08` 指向 `P-07` 核心模型块的块级强契约边。
