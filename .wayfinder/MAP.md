---
id: WF-MAP-01
title: reactor-core 极简微内核与 reactor-cw 切片架构地图
labels:
  - wayfinder:map
status: closed
created: 2026-11-27
closed: 2026-12-13
---
# reactor-core 极简微内核与 reactor-cw 切片架构地图

## Destination

产出一份可直接开工的《基于 Cordis 思想的极简 `reactor-core` 微内核架构规格》（包含内核职责边界、核心术语表与最小原语、Cordis 裁剪/自研方案及插件挂载契约），不在此地图中编写业务源码，也不提前展开具体功能插件的设计。

## Notes

- **领域与产物定位**：Git 原生无状态 CLI 插件 + `.md` 确定性图校验器与非阻断语义 Linter；单向出边声明（`.md ↔ .md` 与 `.md ↔ code/其他文件`）、内核提供双向查询；先建极简可插拔核心，再以插件叠加高级能力与严谨学术验证（CW 仅为早期路标）。
- **已锁定的技术与边界前提**：
  - `reactor-core` 保持纯标准 TypeScript（零平台 API 绑定），CLI 壳层与默认插件以 **Bun（`1.4.2`）** 为基线；显式排除不支持 Bun 且非必需的 `@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR（并在调研票中留存正式能力边界与技术决策报告）。
  - **双图正交**：插件宿主管理的是「插件/服务依赖图（Plugin Graph）」，核心数据层管理的是「文档-状态双映射图（Data Graph）」；绝不把每篇 `.md` 文档直接注册为 Cordis Fiber。
  - **Core vs 插件准入分层**：Core 面向仓内全部 `.md` 文件（派生状态外置 `.reactor/` / `.git/reactor/`）；当前阶段由显式白名单过滤插件实施强约束，后续可扩展至普通 `.md` 自动建链推荐。
  - **提醒义务与快慢轨隔离**：只宣称并履行检测与提醒义务；确定性快轨严格零模型、零网络、离线 `<1s`，语义 Linter 保持非阻断（`exit 0`）并按需静默降级。
  - **历史回链与本地治理**：只读参考 `/Users/lion/agent-reactor`（`archive/v0-final` 与 `v1.2-demo-freeze @ 10e8537`）；本仓 `docs/` 由全局 V1.2 `git-reactor` 治理（`docs/premises/P-01..P-06` 刻意保持 `phase: exploring` 待逐条审定，切勿在人类未确认前提前锁为 `stone`）；`.wayfinder/` 为本地 Markdown 追踪器，不写 `reactor: true`。
- **每次工作子票时应按需加载的技能**：`grilling`、`domain-modeling`、`research`、`prototype`。
- **本地追踪器查询约定**：本图子票存放于 `.wayfinder/tickets/`，通过各票 frontmatter 的 `status`、`assignee`、`blocked_by` 判定前沿（`status: open` + `assignee: null` + 所有 `blocked_by` 均 `closed`）。

## Decisions so far

<!-- the index: one line per closed ticket, enough to judge relevance, then zoom the link for the detail the ticket holds -->

- [Cordis v4 能力边界与 Bun 兼容性调研](./tickets/WF-01-cordis-v4-bun-compatibility.md)：`cordis@4.0.0-rc.14` 核心零 `node:*` 依赖且 Bun `1.4.2`（含单二进制编译）全绿（冷启动 `+3.3ms`），但存在三处异步 Fiber 锋利边缘；`@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR 结构性不兼容 Bun 且无状态 CLI 不需要；已持久化为长期参考 [R-01](../docs/research/R-01-cordis-v4-bun-compatibility.md)（完整探针日志留存于 `research/cordis-v4-bun-compat` 分支 `9f9bea0d`）。
- [TS/Bun 对接 Late Chunking NLP 探头的可行性调研](./tickets/WF-02-ts-bun-late-chunking-nlp-probe.md)：慢轨 Late Chunking 探头主推 Python stdio NDJSON JSON-RPC 边车（RTT p50 `14µs`、spawn `26.3ms`、缺依赖静默 advisory `exit 0`）；纯 TS ONNX 路径实测机制可行（需外接 `tokenizers@0.23.2` 取 offsets）但因模型体积留作升级后端；标准 OAI embedding 端点规范上无法做真 token-level Late Chunking；详报存于 `research/ts-bun-late-chunking-nlp` 分支（`521c543f`）。
- [核心领域模型与术语表](./tickets/WF-03-core-domain-model-and-glossary.md)：采用路线 3「原版 pin 死 `cordis@4.0.0-rc.14` + 安全薄门面 + 全插件驱动（图/账本/白名单/策略均作标准插件）」；底板仅保留 4 项纯类型原语（`Node`、`Location`、开放 `rel: string` 的 `Edge`、`Diagnostic`），严格分离 `Plugin Graph` 与 `Data Graph`；范式指南已持久化为 [R-02](../docs/research/R-02-plugin-driven-microkernel-paradigm.md)，内核架构规格已持久化为 [S-01](../docs/specs/S-01-reactor-core-microkernel.md)（术语速查见 [GLOSSARY.md](../docs/GLOSSARY.md)）。
- [极简微内核 Cordis 魔改与裁剪方案](./tickets/WF-04-minimal-microkernel-cordis-tailoring.md)：收口 [S-01](../docs/specs/S-01-reactor-core-microkernel.md) 全部接口契约——统一函数式 `definePlugin` + `ctx.provide`/`ctx.effect`（`ReactorService` 延后）；输入/输出彻底对称（外置不可变 `Snapshot` Input Adapter 产出通用 `RunInput` ⇄ 3 阶段纯只读管道 `filter → extract → analyze` ⇄ 通用 `RunResult` + 外置 `Renderer` 适配插件，显式磁盘写操作外置）；`boot()`、`load()`、前 2 阶段与 `render()` Fail-Fast，`analyze` 阶段按插件隔离转为 `Diagnostic`。至此本图全部内核架构决策票已闭环，规格已可直接开工。

## Closure & Next-Stage Handoff（2026-12-13 收官衔接）

- **Map #1 终点已达成关闭**：微内核规格 [`S-01`](../docs/specs/S-01-reactor-core-microkernel.md) 与术语表 [`GLOSSARY.md`](../docs/GLOSSARY.md) 已冻结闭环；早期 ISA407 课程切片（对应历史范围外子票 `WF-05`、`WF-06`）亦已独立完成结项。
- **前提体系与后续路线已转入 `docs/` 统一追踪**（全景导航见 [`docs/README.md`](../docs/README.md)）：
  - 核心前提 [`P-01..P-08`](../docs/premises/P-03-rq.md) 已于 2026-12-13 全部审定清零开放空洞（确立自然语言编程状态机 Linter 北极星、Day-0 相伴成长、双版本哈希水位线与方案 3 事件边界闭合、按需 `^slug-id` 块级寻址及三处插件扩展接缝）。
  - 后续工程路线与执行计划统一由 [`I-01 · M1 Demo 最小闭环与 M1–M4 演进计划`](../docs/issues/I-01-demo-mvp-and-evolution-roadmap.md) 与 [`I-03 · M1 落地执行与自举交接 Todo 清单`](../docs/issues/I-03-m1-execution-and-cutover-plan.md) 承接；远期慢轨密度门控与 `Lean` 等高阶形式化核心特性分别留存于 [`Q-01`](../docs/questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md) 与 [`Q-02`](../docs/questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md)。

## Out of scope

- **业务源码实现**：遵循 Wayfinder「Plan, don't do」原则，本图只收敛到可直接开工的极简内核架构规格，不写业务实现代码。
- **所有具体功能插件的设计与切分（排入后续插件待办池，待极简内核定稿后再另起地图逐个讨论）**：
  - [全量插件目录与 CW 切片切分](./tickets/WF-05-plugin-catalog-and-cw-slice.md)（已移出本图范围关闭：含 Git 源、显式白名单过滤、`Doc ↔ State` 锚定、`Doc ↔ Doc` 双链、普通 `.md` 建链推荐、门禁退出策略、人机渲染、外置账本、ISA407 CW 切片插件组合等）。
  - [TS 内核对接 NLP 探头与 HCI 队友协作边界](./tickets/WF-06-ts-nlp-probe-and-team-boundary.md)（已移出本图范围关闭：含慢轨 Late Chunking 语义 Linter 边车插件与课程评测分工，已有 `research/ts-bun-late-chunking-nlp` 调研资产留存备查）。
  - 远期重型扩展插件：V1.2 四相本体与 7 大规则算子、SQLite 视图、Bend 2 形式化验证、完整 Obsidian 插件 UI、跨仓 `@peer` 联邦协同。
