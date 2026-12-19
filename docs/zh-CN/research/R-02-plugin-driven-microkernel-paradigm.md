---
reactor: false
translation_of: "docs/research/R-02-plugin-driven-microkernel-paradigm.md"
kind: research
phase: stone
observed_at: "2026-11-27"
method: "直读核验 O'Reilly 微内核架构章节、Eclipse 官方插件架构原典、Koishi 官方设计与服务文档、cordis-v3-plugin-dev 审计清单及 Cordis 预印本"
scope: "微内核与全插件驱动开发范式、可扩展契约与惰性激活、时空可组合性与可逆副作用机制，以及 Core 底板与插件分层设计指引"
sources:
  - "https://www.oreilly.com/library/view/software-architecture-patterns/9781098134280/ch04.html"
  - "https://www.oreilly.com/library/view/fundamentals-of-software/9781492043447/ch12.html"
  - "https://www.oreilly.com/library/view/contributing-to-eclipse/0321205758/"
  - "https://www.eclipse.org/articles/Article-Plug-in-architecture/plugin_architecture.html"
  - "https://koishi.chat/zh-CN/cookbook/design/disposable"
  - "https://koishi.chat/zh-CN/guide/plugin/service"
  - "https://github.com/koishijs/skills/blob/master/skills/cordis-v3-plugin-dev/SKILL.md"
  - "https://arxiv.org/abs/2608.25512"
---
# R-02 · 插件驱动微内核范式与 Core / Plugin 设计参考指南

> 语言：[English](../../research/R-02-plugin-driven-microkernel-paradigm.md) | **简体中文**

> 长期架构参考：汇总微内核（Microkernel）与 Cordis 时空可组合范式的一手权威文献，提炼适用于 `reactor-ts` 极简核心与未来插件生态的设计原则与审计清单。

## 1. 一手范式原典与核心洞见

| 来源 | 核心概念与机制 | 对 `reactor-ts` 的直接指导 |
| :--- | :--- | :--- |
| **Mark Richards**, *Microkernel Architecture*（*Software Architecture Patterns* Ch. 4 / *Fundamentals of Software Architecture* Ch. 12） | 系统劈为极薄 **Core System**（仅承载最小主流程协调与共享契约）与高度解耦的 **Plug-in Components** | 核心不背业务规则；所有领域功能、规则、渲染与策略平等挂接在核心之外 |
| **Erich Gamma & Kent Beck**, *Contributing to Eclipse*；Eclipse 官方 *Plug-in Architecture* | **Everything is a Contribution（一切皆贡献）**；通过 **Extension-Point Contract（扩展点契约，插座/插线板隐喻）**明确宿主与扩展方双向义务，并对回调对象实施 **Lazy Activation（惰性激活）** | 连图索引、指纹账本与显式白名单也不享内核特权；插件挂载期仅做微秒级接线，重 I/O 推迟到阶段调用时执行 |
| **Koishi 官方指南**, *可逆的插件系统* & *服务与依赖* | 区分**逻辑 / 时间 / 空间**三维可组合性；Context 即“插座”、副作用即“插头”；服务通过 TypeScript **Declaration Merging** 提供强类型访问，且 `Service` 方法内 `this.ctx` 指向调用方上下文以自动回收调用副作用；**严禁用 `if (ctx.svc)` 临时探测替代声明式 `inject`** | 明确“仅靠框架本身无法在语言层防死全局变量绕过”，必须以工程纪律强制一切副作用走 `ctx.effect()`、一切依赖走显式 `inject`；纯类型引用使用 `import {}` 避免引入运行期强耦合 |
| **Koishi 官方 Agent 指南**, `cordis-v3-plugin-dev/SKILL.md` | 给出覆盖结构、服务依赖、可逆生命周期与资源管理的完整插件审计清单（**注意**：该文面向 v3 `ctx.plugin()`，落到本项目 `cordis@4.0.0-rc.14` 须改用 `ctx.use()` 并避开 `R-01` 实测的三处 v4 边缘） | 直接复用其生命周期与资源泄漏自检条目作为本项目插件 Review 基准 |
| **Shi, Zhang & Cui**, *Spatiotemporal Composability*（`arXiv:2608.25512`，**preprint，未经同行评审**） | 形式化给出可逆回收、空间依赖保序与无环合流性条件，并诚实指出**隐式共享状态独立性**与**已发副作用的语义补偿**超出纯确定性容器证明边界 | 揭示“确定性插件容器 + 语义 Linter 插件”分层互补的理论依据 |

## 2. 全插件化范式的 4 大反模式与防线

1. **核心膨胀（Core Bloat）**：一旦为了省事把某种特定文档语法、阶段本体或退出码逻辑写进底板，微内核就会退化回重单体。**防线**：只有至少两个独立插件必须借助它互通的纯数据类型才允许进入底板。

2. **过度切碎与依赖蛛网（Plugin Sprawl）**：把十几行内部辅助逻辑也拆成独立插件，导致启动链路晦涩难查。**防线**：按正交能力边界拆插件，禁止业务插件之间直接 `import` 内部实现（只靠底板数据原语或显式 `Service` 接口协作）。

3. **事件泥潭（Event Spaghetti）**：插件间靠全局无序广播事件互相触发，导致同一命令的执行顺序不可预测。**防线**：控制流由核心定义清晰有序的**阶段插座（Stage Slots）**驱动，服务调用走显式 `inject`。

4. **不可逆泄漏（Effect Leak）**：绕过 `ctx` 写入模块全局变量、启动未登记清理的子进程或句柄，破坏隔离域与多次运行的路径无关性。**防线**：所有外部资源与回调注册必须成对登记可逆清理器，并接受重复加载/卸载验证。

## 3. `Core` 与 `Plugin` 的分层设计指引

### 3.1 `Core` 底板设计 5 条铁律

1. **依赖防火墙**：所有插件仅可 `import` `@reactor/core`，严禁直接 `import "cordis"`，保住随时替换底层容器的可逆性。
2. **零 I/O 与零平台绑定**：底板不接触文件系统、Git 子进程、`Bun.*` 或 `process.exit`，保持纯标准 TypeScript。
3. **只定插座，不写业务**：底板不解读业务元数据，不内置白名单语法，不硬编码进程退出码。
4. **双图严格正交**：插件宿主只管十级规模的 `Plugin Graph`，文档与代码永远作为 `Data Graph` 数据流经插座。
5. **隔离域替代副本沙箱**：多配置对照或局部消融通过门面的 `isolate()` 隔离服务实例，绝不复制磁盘工作区。

### 3.2 插件的 3 种正交角色与 6 条开发纪律

- **3 种角色**：**Service 插件**（通过 `provide` 与 TS 声明合并提供复用查询/账本服务）、**Stage 插件**（挂接核心阶段插座，只消费与产出核心纯数据原语）、**Preset 插件**（零业务逻辑，仅负责组合启用一组子插件并透传配置）。 ^2d9a45
- **6 条硬纪律**：① 依赖全显式（必走 `inject`，禁 `if (ctx.svc)` 探测）；② 副作用全可逆（外部资源与注册必包入 `ctx.effect()` 卸载清理）；③ 靠核心数据契约松耦合（不跨插件直连源码）；④ 通过开关测试（关闭任一非必需插件时系统稳定运行，慢轨探头缺依赖即静默降级 `exit 0`）；⑤ 挂载期微秒级接线、重活惰性执行；⑥ 不碰进程全局态（禁 `process.exit`、`process.cwd` 修改与裸 `console.log`）。

## 4. 已验证一手来源

- O'Reilly *Software Architecture Patterns (2nd Ed.)* Ch. 4（Microkernel Architecture）：<https://www.oreilly.com/library/view/software-architecture-patterns/9781098134280/ch04.html>
- O'Reilly *Fundamentals of Software Architecture* Ch. 12（Microkernel Architecture Style）：<https://www.oreilly.com/library/view/fundamentals-of-software/9781492043447/ch12.html>
- Erich Gamma & Kent Beck, *Contributing to Eclipse*：<https://www.oreilly.com/library/view/contributing-to-eclipse/0321205758/>
- Eclipse Official Article, *Notes on the Eclipse Plug-in Architecture*：<https://www.eclipse.org/articles/Article-Plug-in-architecture/plugin_architecture.html>
- Koishi 官方指南《可逆的插件系统》：<https://koishi.chat/zh-CN/cookbook/design/disposable>
- Koishi 官方指南《服务与依赖》：<https://koishi.chat/zh-CN/guide/plugin/service>
- Koishi 官方 `cordis-v3-plugin-dev` 审计指南（v3 口径）：<https://github.com/koishijs/skills/blob/master/skills/cordis-v3-plugin-dev/SKILL.md>
- Cordis 论文（preprint，未经同行评审）：<https://arxiv.org/abs/2608.25512>
