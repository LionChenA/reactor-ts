# reactor-ts

TypeScript 重建的极简可插拔 Markdown 双映射核心（`reactor-core`）与插件生态。

## 历史参考回链

本仓库承接前两代原型的经验与教训，但从零保持最小核心边界（历史代码与设计档案保留在原仓，仅作只读参考）：

- **V0 归档（`archive/v0-final`）**：`/Users/lion/agent-reactor/archive/v0/` — 确立三元协作视角与 CLI 产物形态；反面教训为封闭 DSL 与副本沙箱带来的高摩擦与假闭环。
- **V1.2 封存（`v1.2-demo-freeze` · `10e8537`）**：`/Users/lion/agent-reactor/`（`HANDOFF.md`、`docs/`）— 验证了 Git 原生无状态 CLI、显式准入与外置账本闭环，并作为本仓全局文档治理基建（`~/.cargo/bin/git-reactor`）；反面教训为单体核心过早承载过多方法论与扩展服务。

## 目录约定

- `docs/premises/`：受全局 V1.2 `git-reactor` 治理的前提草案（`reactor: true`，当前均为 `phase: exploring`，待逐条审定）。
- `.wayfinder/`：Wayfinder 决策地图与决策子票（本地 Markdown 追踪器，不写 `reactor: true`，与 `docs/` 治理图保持正交）。
- `reactor.toml` & `.reactor/rules/`：本仓 V1.2 文档治理配置。
