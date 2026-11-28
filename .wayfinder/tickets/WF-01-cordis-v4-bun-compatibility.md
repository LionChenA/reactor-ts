---
id: WF-01
title: Cordis v4 能力边界与 Bun 兼容性调研
parent: ../MAP.md
label: wayfinder:research
status: closed
assignee: wf01-cordis-bun-research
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

## Resolution

- **研究报告指针**：本地分支 `research/cordis-v4-bun-compat`（commit `9f9bea0d86f580cb47d7a8d846ee8a8eff03498d`，未合并至 `main`）→ `research/cordis-v4-bun-compat.md`（查看命令：`git show research/cordis-v4-bun-compat:research/cordis-v4-bun-compat.md`）。
- **核心结论（Bun `1.4.2` / Apple M1 源码核查 + 实测）**：
  1. **`cordis@4.0.0-rc.14` 核心能力**：纯 ESM、`lib/index.js`（1,735 行 / 56.7KB），仅依赖 `cosmokit` 与 `@standard-schema/spec`，**0 处 `node:*` / `process.*` 引用**；`Context`、`Service`、`ctx.use()`、`inject`/`provide`、`isolate`、`ctx.effect()` 可逆卸载、上游销毁级联停用与错误按 Fiber 隔离全绿；冷启动边际 `+3.3ms`，同步激活 `~42µs`，`bun build --compile` 产物边际仅 `+0.05MB`。
  2. **边界与不能做的事**：
     - `@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR 在主路径 `getInternalLoader()` 依赖 Node `--expose-internals` 与 `node-addon-require-builtin` V8 内部符号，与 Bun 存在双缺口（`oven-sh/bun#41168`、`#49501` 交叉确认），**不支持 Bun 且本无状态 CLI 快照架构不需要它们**；
     - 实测三处锋利边缘：组件返回普通对象抛 `TypeError: Invalid effect`、`[Service.init]` 返回 async 函数会被静默当作 teardown、`await use()` 不保证 `ACTIVE`（饿死 Fiber 立即返回 `PENDING`）；循环 `inject` 永久 `PENDING` 无死锁，同隔离域重复 `provide` 同步抛错；
     - **双图正交**：绝不可将 `.md` 文档节点直接注册为 Cordis Fiber。
  3. **给下游决策的推荐**：倾向「自写 ~200 行同步优先 Cordis 同形微内核 + vendored `cordis` 作差分参照」，且插件层禁止直接 `import "cordis"` 以保持双向可逆（切换成本约 2–4 人日），具体留待 [极简微内核 Cordis 魔改与裁剪方案](./WF-04-minimal-microkernel-cordis-tailoring.md) 拍板。
- **一手来源**：`https://registry.npmjs.org/cordis/4.0.0-rc.14`、`https://registry.npmjs.org/@cordisjs/loader/1.0.0-rc.11`、`https://github.com/oven-sh/bun/issues/41168`、`https://github.com/oven-sh/bun/issues/49501`、`https://arxiv.org/abs/2608.25512`（preprint）。
