---
id: WF-01
title: Cordis v4 能力边界与 Bun 兼容性调研
parent: ../MAP.md
label: wayfinder:research
status: open
assignee: null
blocked_by: []
blocks:
  - ./WF-04-minimal-microkernel-cordis-tailoring.md
---
# Cordis v4 能力边界与 Bun 兼容性调研

## Question

基于一手源码、官方 npm 包元信息、Bun 官方仓库 Issue 与本机 Bun `1.4.2` 实测，查清 `cordis@4.0.0-rc.14` 作为极简插件微内核候选底座的真实能力边界：

1. `cordis@4.0.0-rc.14` 核心包究竟**能做什么**（`Context`、`Service`、`ctx.use()`、`inject`/`provide`、`isolate`、`ctx.effect()` 可逆卸载、上游销毁级联停用、纯 ESM 与 `bun build --compile` 行为）？
2. 它**不能做什么**，以及哪些机制在我们的无状态 CLI 快照场景下属于冗余或风险（包括 `4.0.0-rc` API 稳定性、异步 Fiber 生命周期心智成本，以及明确记录 **`@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR 为什么不支持 Bun 且本项目明确不需要它们**）？
3. 对比「直接锁定/封装 `cordis@4.0.0-rc.14` 核心」与「参照 Cordis 论文（`arXiv:2608.25512`）自写同步优先极简微内核」的技术利弊，产出一份可归档的一手研究与技术决策报告，为下游 [极简微内核 Cordis 魔改与裁剪方案](./WF-04-minimal-microkernel-cordis-tailoring.md) 提供硬依据。
