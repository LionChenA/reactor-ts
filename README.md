# reactor-ts

TypeScript 重建的极简可插拔 Markdown 双映射核心（`reactor-core`）与插件生态。

## 历史参考回链

本仓库承接前两代原型的经验与教训，但从零保持最小核心边界（历史代码与设计档案保留在原仓，仅作只读参考）：

- **V0 归档（`archive/v0-final`）**：`/Users/lion/agent-reactor/archive/v0/` — 确立三元协作视角与 CLI 产物形态；反面教训为封闭 DSL 与副本沙箱带来的高摩擦与假闭环。
- **V1.2 封存（`v1.2-demo-freeze` · `10e8537`）**：`/Users/lion/agent-reactor/`（`HANDOFF.md`、`docs/`）— 验证了 Git 原生无状态 CLI、显式准入与外置账本闭环，并作为本仓全局文档治理基建（`~/.cargo/bin/git-reactor`）；反面教训为单体核心过早承载过多方法论与扩展服务。

## 目录约定

- `packages/core/`（`@reactor/core`）：纯标准 TypeScript 微内核底板（`"types": []`，零平台 API，唯一锁死 `cordis@4.0.0-rc.14`）。
- `packages/builtins/`（`@reactor/builtins`）：轻量、零重依赖的内置标准插件集（FS/Git 输入适配器、显式白名单、文档链接提取、图服务、基础渲染器；禁直连 `cordis`）。
- `packages/cli/`（`@reactor/cli`）：极薄命令行壳与退出码策略。
- `packages/<name>/`（重插件单列约定）：仅当插件引入异构运行时或重依赖（如 Python `probe-late-chunking` 边车、Obsidian 端、SQLite 等）时独立分包；基准数据集与课程评测脚本外置（如 `~/isa407-nlp/project/`），不混入本仓。
- `docs/premises/`：受全局 V1.2 `git-reactor` 治理的前提草案（`P-01..P-06`，`reactor: true`，当前均为 `phase: exploring`，待逐条审定）。
- `docs/research/`：受治理的长期技术参考调研（`R-01` Cordis v4 能力边界与 Bun 兼容性、`R-02` 插件驱动微内核范式与 Core/Plugin 设计指南；另已搁置的慢轨 NLP 调研留存于本地分支 `research/ts-bun-late-chunking-nlp`）。
- `docs/specs/`：受治理的规范文档（`S-01` `@reactor/core` 极简微内核架构规格，接口空洞已全部收口，因上游前提待审暂保持 `phase: exploring`）。
- `docs/GLOSSARY.md`：极简核心领域模型与术语速查表（无 `reactor: true`，与 `S-01` 保持同步）。
- `.wayfinder/`：Wayfinder 决策地图与决策子票（本地 Markdown 追踪器，不写 `reactor: true`，与 `docs/` 治理图保持正交）。
- `reactor.toml` & `.reactor/rules/`：本仓 V1.2 文档治理配置。
