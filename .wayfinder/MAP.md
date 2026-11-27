---
id: WF-MAP-01
title: reactor-core 极简微内核与 reactor-cw 切片架构地图
labels:
  - wayfinder:map
status: open
created: 2026-11-27
---
# reactor-core 极简微内核与 reactor-cw 切片架构地图

## Destination

产出一份可直接开工的《`reactor-core` 极简微内核与 `reactor-cw` 切片架构规格》（包含核心术语表、Cordis 能力边界与裁剪/魔改方案、全量插件分层目录，以及 `reactor-cw` 早期路标的最小插件配置与协作边界），不在此地图中编写业务源码。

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

## Not yet specified

- **ISA407 Minimal Benchmark 与实验分工细项**：1–2 个高信噪比案例选仓、受控演化驱动细节（`Doc ↔ State` 与 `Doc ↔ Doc` 2×2 消融口径）及 4 份个人 6 页 ACL 报告细化分工——需待全量插件切分与 TS/NLP 协作边界收敛后再毕业为明确子票。
- **`docs/premises/P-01..P-06` 逐条审定与去粗取精**：当前 6 份前提草案保留了 7 个 `[?...]` 空洞并维持 `phase: exploring`，需结合前沿决策推进由人类逐条复核并剔除任何隐性过度 claim 或过早设计，再决定何时收敛为 `stone`。

## Out of scope

- **业务源码实现**：遵循 Wayfinder「Plan, don't do」原则，本图只收敛到可直接开工的架构与插件规格，不写业务实现代码。
- **考后远期重型插件的详细设计**：`Bend 2` 形式化验证插件、V1.2 四相本体与 7 大声明式规则算子插件、完整 Obsidian 编辑器插件 UI、跨仓 `@peer` 联邦协同，均划出本图范围（留待极简核心闭环落地后再另起独立地图）。
