---
id: WF-04
title: 极简微内核 Cordis 魔改与裁剪方案
parent: ../MAP.md
label: wayfinder:grilling
status: closed
assignee: active-session
blocked_by:
  - ./WF-01-cordis-v4-bun-compatibility.md
  - ./WF-03-core-domain-model-and-glossary.md
blocks:
  - ./WF-05-plugin-catalog-and-cw-slice.md
---
# 极简微内核 Cordis 魔改与裁剪方案

## Question

基于已拍板的路线 3（原版 pin 死 `cordis@4.0.0-rc.14` + 极薄 `Core Façade` + 全插件驱动）与长期调研 [R-01](../../docs/research/R-01-cordis-v4-bun-compatibility.md)、[R-02](../../docs/research/R-02-plugin-driven-microkernel-paradigm.md)，逐项收口 [S-01 · `@reactor/core` 极简微内核架构规格](../../docs/specs/S-01-reactor-core-microkernel.md) 中剩余的 3 个设计空洞：

1. **`[?S01-FACADE-API]`**：确定 `Core Façade` 公开 API 的精确签名（`createReactor` / `definePlugin` / `boot` / `isolate` / `dispose`）及插件声明 TS `Service` 合并的标准写法；
2. **`[?S01-STAGE-SLOTS]`**：确定极简阶段插座的精确集合、顺序与入出参契约（如 `collect → filter → extract → analyze → render`），以及显式写命令的 `RevertibleEffect` 如何挂接；
3. **`[?S01-ERROR-SEMANTICS]`**：确定运行期单插件异常、缺依赖与慢轨降级时的统一处理契约（收敛为 `Diagnostic` 还是快速失败抛错）。

## Resolution

- **交付资产**：[S-01 · `@reactor/core` 极简微内核架构规格](../../docs/specs/S-01-reactor-core-microkernel.md)（全部 3 个接口空洞已收口清零；待上游 `P-01..P-06` 审定升 `stone` 后一并锁定）与 [GLOSSARY.md](../../docs/GLOSSARY.md)。
- **已锁定的 3 项接口与契约裁决**：
  1. **门面 API 形态（`S01-FACADE-API`）**：全仓统一采用函数式 `definePlugin({ name, inject?, apply })` + 显式 `ctx.provide()` / `ctx.effect()`，服务类型借由 `declare module "@reactor/core" { interface Services { ... } }` 声明合并扩展；暂不封装 `ReactorService` 类继承基类，留待未来真有刚需时再扩展；门面在类型与运行期封死 `R-01` 实测的三处 Cordis v4 边缘。
  2. **四阶段纯只读管道 + 通用输出 + 独立渲染适配（`S01-STAGE-SLOTS`）**：底板内置 4 阶段纯只读管道（`collect → filter → extract → analyze`，支持 `run({ upTo? })` 提前截断），统一产出唯一通用输出结构 `RunResult = { nodes, edges, diagnostics, meta? }`；具体 Human / Agent / JSON 呈现一律通过 `ctx.renderer.register(format, fn)` 挂接为独立 `Renderer` 适配插件，由 CLI 按需调用 `reactor.render(result, format)`；显式磁盘写操作（如未来 `ack` / `adopt`）不进 Core 只读管道。
  3. **装配期与运行期异常隔离语义（`S01-ERROR-SEMANTICS`）**：`boot()` 装配期与前 3 个数据构建阶段（`collect` / `filter` / `extract`）及 `render()` 实行 **Fail-Fast 抛错**，守住插件树完整与 Data Graph 可信度；`analyze` 阶段实行**按插件隔离**，单个分析插件抛错或慢轨语义探头缺模型/API 降级时，由 Core 捕获并收敛为带插件标识的 `Diagnostic`（如 `code: "core/analyzer-failed"`、`level: "warn"`）并入 `RunResult`，不拖垮其他健康分析插件且不硬编码退出码。
