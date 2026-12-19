---
reactor: false
translation_of: "docs/research/R-01-cordis-v4-bun-compatibility.md"
kind: research
phase: stone
observed_at: "2026-11-27"
method: "本机 Apple M1 / Bun 1.4.2 真实探针脚本实测、cordis@4.0.0-rc.14 与 @cordisjs/loader@1.0.0-rc.11 落盘产物静态源码核查，以及 npm 注册表与 Bun 官方 Issue 交叉验证"
scope: "cordis@4.0.0-rc.14 核心能力边界、Bun 1.4.2 运行与单二进制编译兼容性、@cordisjs/loader 与 HMR 不兼容机理，以及自研与封装选型对比"
sources:
  - "https://registry.npmjs.org/cordis/4.0.0-rc.14"
  - "https://registry.npmjs.org/@cordisjs/loader/1.0.0-rc.11"
  - "https://github.com/oven-sh/bun/issues/41168"
  - "https://github.com/oven-sh/bun/issues/49501"
  - "https://arxiv.org/abs/2608.25512"
---
# R-01 · `cordis@4.0.0-rc.14` 能力边界与 Bun 1.4.2 兼容性调研

> 语言：[English](../../research/R-01-cordis-v4-bun-compatibility.md) | **简体中文**

> 长期技术参考，提炼自已归档的本地历史调研分支 `research/cordis-v4-bun-compat`（commit `9f9bea0`，完整 260 行探针日志可用 `git show research/cordis-v4-bun-compat:research/cordis-v4-bun-compat.md` 查阅）。
> 证据标注：`[实测]` 为本机 Apple M1 / macOS arm64 / Bun `1.4.2` 运行结果；`[源码]` 为 `node_modules` 落盘 `lib/index.js`（1,735 行）核查；`[文档]` 为一手在线文档或注册表元信息。

## 1. 包体形态与可移植性

- **元框架定位 `[文档]`**：`cordis` 定位为“时空可组合性元框架（Meta-framework of spatiotemporal composability）”，理论形式化见预印本 `arXiv:2608.25512`（未经同行评审，仅作设计参考）。
- **零平台绑定 `[实测+源码]`**：`cordis@4.0.0-rc.14` 为纯 ESM（`lib/index.js` 56.7 KB），运行时仅依赖 `cosmokit ^1.8.1`（零下游依赖）与 `@standard-schema/spec ^1.1.0`（类型契约）。对落盘产物全量扫描仅见 7 处 `from "cosmokit"`，**0 处 `node:*` / `process.*` / `AbortController` 引用**；四个 `@cordisjs/*` peer 依赖均为 `optional: true`。
- **Bun 性能与单文件编译 `[实测]`**：空进程冷启动中位数 `7.3 ms`，`import "cordis"` 后 `10.6 ms`（边际 `+3.3 ms`）；同步组件激活 300 次均值 `0.042 ms`；`bun build --compile` 退出码 0，产出可执行文件边际体积仅 `+0.05 MB`（`59.4 MB` vs `59.3 MB`），编译后 `Context`/`Service`/`inject` 级联正常运行。 ^1f7c32

## 2. 核心能力边界：能做什么 vs 不能做什么

### 2.1 已实测可用的核心能力 `[实测+源码]`

- **完整生命周期状态机**：`FiberState = PENDING(0) / LOADING(1) / ACTIVE(2) / FAILED(3) / DISPOSED(4) / UNLOADING(5)`，支持函数组件、`Service` 类组件与对象组件。
- **可逆副作用（时间可组合性）**：`ctx.effect()` 与组件返回的清理函数在 `dispose()` 时严格按逆序回收；支持提前局部撤回。
- **响应式依赖级联（空间可组合性）**：声明 `inject` 的下游在依赖齐备后自动加载；上游 `provide` 销毁时先逆序停用下游并回收副作用，再卸载上游；`ctx.isolate(key)` 可在同进程内隔离同名服务实例，支撑零干扰多配置对照。
- **错误与异常边界**：单插件抛错被隔离在对应 Fiber（转 `FAILED`），不拖垮同级健康 Fiber；循环 `inject` 停留在 `PENDING` 不死锁；同隔离域重复 `provide` 同步抛错。

### 2.2 明确不能做或不采用的边界 `[实测+源码+文档]`

- **排除 `@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR**：该 loader 主路径 `getInternalLoader()` 强依赖 Node `--expose-internals` 与 `node-addon-require-builtin`（需 V8 内部符号），在 Bun 下存在双缺口（`oven-sh/bun#41168`、`#49501` 双确认），HMR 无法工作。本工具为无状态 CLI 快照引擎，**本身也不需要服务端热重载与动态 Loader**，排除属于需求匹配而非妥协。

- **必须封装屏蔽的三处 v4 锋利边缘 `[实测]`**：
  1. 组件体若返回普通对象，Cordis 直接抛 `TypeError: Invalid effect`（服务对象须通过 `provide` 注册，不可直接 `return`）。
  2. `[Service.init]()` 若误写成返回 `async () => {...}` 函数而非 thenable，因 `"then" in asyncFn === false`，会被静默当成同步 teardown、仅在卸载时才执行；异步初始化须返回 Promise/thenable，其 resolve 值再作为 teardown。
  3. `await ctx.use(...)` 底层只等待 `inertia` 稳定而不保证转入 `ACTIVE`（缺依赖饿死的 Fiber 会 `0.00 ms` 立即返回且仍为 `PENDING`）；外层启动函数必须在 `await` 后显式断言全员 `ACTIVE`。

- **双图正交红线**：Cordis 管理的是十级规模的「插件/服务依赖图（Plugin Graph）」；仓库内的 `.md` 与代码文件属于「数据图（Data Graph）」，**绝不可**把文档节点直接注册为 Cordis Fiber。

- **版本漂移风险 `[文档]`**：npm `latest` 标签当前即指向 `4.0.0-rc.14` 且历史上跨主版本存在破坏性变更，必须精确锁死版本 `"4.0.0-rc.14"`（不带 `^`/`~`）。

## 3. 架构路线对比与选型结论

| 备选路线 | 核心做法 | 否决或采纳理由 | 逆转/回滚成本 |
| :--- | :--- | :--- | :--- |
| **路线 1（否决）** | Fork 并魔改 `cordis` 1,735 行源码 | 同时吃下断开上游与自维护复杂 6 态 Fiber 黑箱两头坏处，无收益。 | 高（私有分叉难回退） |
| **路线 2（保留退路）** | 参照论文自研 ~200 行同步微内核 | 零 `rc` 依赖、调用栈极浅，但未来接入异步边车/隔离域/TS 服务合并时易演进成半残版 Cordis。 | 与路线 3 双向可逆（约 2–4 人日） |
| **路线 3（已采纳）** | 精确 pin 死原版 `cordis@4.0.0-rc.14` + 极薄 `Core Façade`（~50 行）+ 万物皆插件 | 实测 `+3.3 ms` / `+0.05 MB` 开销可忽略；薄门面直接封死 3 处锋利边缘，把精力留在双映射业务而非造容器。 | **低**：只要硬禁插件直接 `import "cordis"`，退回路线 2 仅改动核心包且无数据迁移 |

## 4. 已验证一手来源

- `cordis@4.0.0-rc.14` npm 元信息：<https://registry.npmjs.org/cordis/4.0.0-rc.14>
- `@cordisjs/loader@1.0.0-rc.11` npm 元信息：<https://registry.npmjs.org/@cordisjs/loader/1.0.0-rc.11>
- Bun 兼容性 Issue（#41168 已关重复，#49501 仍开）：<https://github.com/oven-sh/bun/issues/41168> 、<https://github.com/oven-sh/bun/issues/49501>
- Cordis 论文（preprint，未经同行评审）：<https://arxiv.org/abs/2608.25512>
