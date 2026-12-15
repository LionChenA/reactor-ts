# reactor-ts

面向自然语言编程的极简可插拔状态机 Linter（`@reactor/core` 微内核 + 插件生态，以 Bun 为基线）。

## 历史参考与过渡治理说明

本仓库承接前两代原型的经验与教训，保持最小冻结微内核边界，并聚焦 **Day-0 文档库与代码库相伴成长** 的双层状态机一致性治理：

- **V0 归档（`archive/v0-final`）**：`/Users/lion/agent-reactor/archive/v0/`（只读）— 确立三元协作视角与 CLI 形态；反面教训为封闭 DSL 与副本沙箱带来的高摩擦与假闭环。
- **V1.2 封存（`v1.2-demo-freeze` · `10e8537`）**：`/Users/lion/agent-reactor/`（只读）— 验证了 Git 原生无状态 CLI、显式准入与外置账本闭环，过渡期暂由全局 `~/.cargo/bin/git-reactor` 守护本仓文档底线；待后续执行会话按 [`I-03`](./docs/issues/I-03-m1-execution-and-cutover-plan.md) 完成 M1 构建与全局工具编译后，将正式由 `reactor-ts` 自举接管并清理退役旧版二进制。

## 目录约定

- `packages/core/`（`@reactor/core`）：纯标准 TypeScript 微内核底板（`"types": []`，零平台 API，唯一锁死 `cordis@4.0.0-rc.14`，规格见 [`S-01`](./docs/specs/S-01-reactor-core-microkernel.md)）。
- `packages/builtins/`（`@reactor/builtins`）：轻量、零重依赖的内置标准插件集（输入适配器、关系注册表与块/注释提取、外置双哈希账本、图与闭合分析、双模渲染；禁直连 `cordis`）。
- `packages/cli/`（`@reactor/cli`）：极薄命令行壳、退出码策略与未来的 Bun 全局可执行入口。
- `packages/<name>/`（重插件单列约定）：仅当插件引入异构运行时或重依赖（如 Python `probe-late-chunking` 慢轨边车、未来的高阶形式化桥接等）时独立分包；外部课程评测脚本不混入本仓。
- [`docs/README.md`](./docs/README.md)：**全仓文档与设计图谱总导航入口**。
- `docs/premises/`：核心前提体系（`P-01..P-08`，全部开放空洞已于 2026-12-13 审定清零，覆盖北极星三层状态机、Day-0 双哈希事件边界同步、按需 `^slug-id` 块级寻址与三处插件扩展点）。
- `docs/research/` & `docs/specs/` & `docs/GLOSSARY.md`：Cordis/Bun 实测与插件微内核调研（`R-01..R-02`）、冻结微内核规格（`S-01`）及核心词汇映射表。
- `docs/questions/`：面向 M2–M4 的长期高阶开放问题（`Q-01` 稀疏/稠密双层图与代码契约外壳；`Q-02` 防摩擦/防雪崩早停截断、可复用 `Rule` 算子与 `Lean` 等高阶形式化核心特性）。
- `docs/issues/`：已拍板演进路线与后续会话执行清单（[`I-01`](./docs/issues/I-01-demo-mvp-and-evolution-roadmap.md) M1–M4 总路线图；[`I-02`](./docs/issues/I-02-git-reactor-ontology-limits.md) 旧本体限制消解；[`I-03`](./docs/issues/I-03-m1-execution-and-cutover-plan.md) 下一执行会话的四步落地与交接 Todo 清单）。
- `.wayfinder/`：本地 Wayfinder 架构决策地图与历史子票记录（`WF-MAP-01` 微内核架构图已闭环收官，不写 `reactor: true`）。
- `reactor.toml` & `.reactor/rules/`：过渡期文档内聚与卫生配置（待 `I-03` Track 4 切换至 `reactor-ts` 新账本与规则体系）。
