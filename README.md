# reactor-ts

面向自然语言编程的极简可插拔状态机 Linter（`@reactor/core` 微内核 + 插件生态，以 Bun 为基线）。

## 历史承接与自举治理状态

本仓库承接前两代原型的经验与教训，保持最小冻结微内核边界，并聚焦 **Day-0 文档库与代码库相伴成长** 的双层状态机一致性治理：

- **V0 归档（`archive/v0-final`）**：`/Users/lion/agent-reactor/archive/v0/`（只读）— 确立三元协作视角与 CLI 形态；反面教训为封闭 DSL 与副本沙箱带来的高摩擦与假闭环。
- **V1.2 封存（`v1.2-demo-freeze` · `10e8537`）**：`/Users/lion/agent-reactor/`（只读）— 验证了 Git 原生无状态 CLI、显式准入与外置账本闭环。
- **当前自举态（M1 Demo v0.1）**：本仓 `docs/` 已按 [`S-02`](./docs/specs/S-02-m1-demo-linter-and-ledger-spec.md) 与 [`I-03`](./docs/issues/I-03-m1-execution-and-cutover-plan.md) 正式切换为由本仓自研 `@reactor/cli`（`reactor`）与外置双哈希账本 `.reactor/ledger.toml` 自举治理（闭合规程见 [`skills/reactor-ts/SKILL.md`](./skills/reactor-ts/SKILL.md)；可追溯性链接语法开销、有向图稀疏性演化与去中心化插件配置等开放议题见 [`Q-03`](./docs/questions/Q-03-link-ergonomics-density-and-plugin-config.md)）。

## 目录约定

- `packages/core/`（`@reactor/core`）：纯标准 TypeScript 微内核底板（`"types": []`，零平台 API，唯一锁死 `cordis@4.0.0-rc.14`，规格见 [`S-01`](./docs/specs/S-01-reactor-core-microkernel.md)）。
- `packages/builtins/`（`@reactor/builtins`）：轻量、零重依赖的内置标准插件集（输入适配器、关系注册表与块/注释提取、`.reactor/ledger.toml` 外置双哈希账本、图与闭合分析、成对 Diff 对账卡与双模渲染；禁直连 `cordis`）。
- `packages/cli/`（`@reactor/cli`）：极薄五命令命令行壳（`init / status / inspect / check / sync`）、退出码策略与 Bun 单文件编译可执行入口。
- `packages/<name>/`（重插件单列约定）：仅当插件引入异构运行时或重依赖（如 Python `probe-late-chunking` 慢轨边车、未来的高阶形式化桥接等）时独立分包；外部课程评测脚本不混入本仓。
- [`docs/README.md`](./docs/README.md)：**全仓文档与设计图谱总导航入口**。
- `docs/premises/`：核心前提体系（`P-01..P-08`，覆盖北极星三层状态机、Day-0 双哈希事件边界同步、按需单行块寻址与插件扩展接缝）。
- `docs/research/` & `docs/specs/` & `docs/GLOSSARY.md`：Cordis/Bun 实测、插件微内核范式与 V1.2 轻头/TOON 内化调研（`R-01..R-03`）、冻结微内核规格（`S-01`）、M1 工程规格（`S-02`）及核心词汇映射表。
- `docs/questions/`：面向 M2–M4 的开放研究问题（`Q-01` 稀疏/稠密双层图与代码契约外壳；`Q-02` 早期截断、规则算子与形式化验证；`Q-03` 可追溯性链接的语法开销、有向图稀疏性演化与去中心化插件配置）。
- `docs/issues/`：演进路线与执行工单（[`I-01`](./docs/issues/I-01-demo-mvp-and-evolution-roadmap.md) M1–M4 总路线图；[`I-02`](./docs/issues/I-02-git-reactor-ontology-limits.md) 旧本体限制消解归档；[`I-03`](./docs/issues/I-03-m1-execution-and-cutover-plan.md) M1 分波次落地与自举交接工单）。
- `.wayfinder/`：已归档的早期微内核架构决策地图与历史子票记录（不写 `reactor: true`）。
- `reactor.toml` & `.reactor/ledger.toml`：工作区内聚/路径别名配置与双哈希防漂移同步账本。
