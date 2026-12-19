---
reactor: false
translation_of: "docs/specs/S-01-reactor-core-microkernel.md"
kind: spec
phase: exploring
---
# S-01 · `@reactor/core` 极简微内核架构规格

> 语言：[English](../../specs/S-01-reactor-core-microkernel.md) | **简体中文**

> 本规格定义极简微内核的范式选型、输入/输出对称契约（`Snapshot` Input Adapter ⇄ 三阶段纯计算管道 ⇄ `RunResult` + `Renderer`）、门面 API 与异常隔离规则（零接口空洞，术语表见 `docs/GLOSSARY.md`）。 ^s01f10
> 上游基线：[basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-04-philosophy#^b4e201]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[R-01-cordis-v4-bun-compatibility#^1f7c32]]] · [basis:: [[R-02-plugin-driven-microkernel-paradigm#^2d9a45]]]
> 因上游前提 `P-03` / `P-04` / `P-06` 尚在 `phase: exploring` 待人类逐条审定，本规格按单调性门禁暂保持 `phase: exploring`，待前提升 `stone` 后一并锁定。

## 1. 架构选型、否决项与可逆退路

- **已采纳范式（路线 3 · 全插件驱动六边形微内核）**：精确锁死未改动的原版 `"cordis": "4.0.0-rc.14"` 作底层插件容器，上方仅包极薄安全门面（`Core Façade`）；输入适配（FS/Git）、白名单、链接提取、图服务、指纹账本、语义 Linter、退出码策略与渲染器均为平等标准插件，无内核特权。
- **已明确否决项**：① 否决 Fork 魔改 `cordis` 1,735 行源码；② 否决 `@cordisjs/loader@1.0.0-rc.11` 与服务端 HMR（不兼容 Bun 且无状态 CLI 不需要，见 `R-01`）；③ 否决将多源累加 `collect` 塞入核心管道（改为与输出端对称的外置不可变 `Snapshot` 输入适配，根治多源冲突与下游偷读磁盘）；④ 首版暂不封装 `ReactorService` 类继承基类。
- **后果与可逆退路**：装配期有一次微任务跳变（`boot()` 异步）。严守「依赖防火墙」（插件禁直连 `cordis`）即可保证未来随时迁至 ~200 行自研同步微内核，改动收敛于 `@reactor/core` 内部（约 2–4 人日，零数据迁移、零插件源码重写）。

## 2. 共享数据词汇表（4 原语 + 对称输入 `RunInput` / 输出 `RunResult`）

`@reactor/core` 仅承载 `Node`、`Location`、`Edge`、`Diagnostic` 四项纯数据原语与对称的 `Snapshot`、`ChangeSet`、`RunInput`、`RunResult` 只读数据接口（零 I/O、零领域假设）[anchors:: [types.ts](core/types.ts#L7-L62)] ^s01a01

```ts
export interface Node {
  readonly uri: string;                   // 仓内规范化相对路径或对象标识
  readonly kind: "doc" | "state";         // doc = Markdown；state = 只读代码/配置/其他文件
  readonly digest: string;                // 内容指纹（由输入适配器计算）
  readonly content?: string;              // 可选预载正文（首选通过 Snapshot.readContent 惰性读取）
  readonly meta?: Readonly<Record<string, unknown>>;
}
export interface Location {
  readonly uri: string;
  readonly anchor?: string;
  readonly lineStart?: number;
  readonly lineEnd?: number;
}
export interface Edge {
  readonly from: Location;                // 单向出边起点（文件内禁手写反链）
  readonly to: Location;
  readonly kind: "doc-doc" | "doc-state";
  readonly rel: string;                   // 完全开放的关系名，核心不预设因果/提及分类
  readonly meta?: Readonly<Record<string, unknown>>;
}
export interface Diagnostic {
  readonly code: string;
  readonly level: "info" | "warn" | "error"; // 客观严重度提示，不直接等同进程退出码
  readonly at: Location;
  readonly related?: readonly Location[];
  readonly message: string;
  readonly hint?: string;
}
export interface Snapshot {               // 单时刻不可变世界截面，唯一合法正文读取口
  readonly nodes: readonly Node[];
  readContent(uri: string): Promise<string | undefined>;
  readonly meta?: Readonly<Record<string, unknown>>;
}
export interface ChangeSet { readonly rev: string; readonly touchedUris: readonly string[]; }
export interface RunInput {               // Core 唯一通用输入形式（单态截面 + 可选基线/历史）
  readonly snapshot: Snapshot;
  readonly base?: Snapshot;
  readonly history?: readonly ChangeSet[];
}
export interface RunResult {              // Core 唯一通用输出形式，供 Renderer 与调用方消费
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  readonly diagnostics: readonly Diagnostic[];
  readonly meta?: Readonly<Record<string, unknown>>;
}
```

## 3. `Core Façade` 公开 API 与 5 条规范不变量

全仓统一采用**函数式 `definePlugin()` + 显式 `ctx.provide()` / `ctx.effect()`**，服务类型靠 TS 声明合并扩展：

```ts
export interface Services {} // declare module "@reactor/core" { interface Services { ... } }
export type StageName = "filter" | "extract" | "analyze";
export type Cleanup = () => void | Promise<void>;

export interface ReactorContext extends Readonly<Services> {
  provide<K extends keyof Services>(name: K, service: Services[K]): void;
  effect(fn: () => void | Cleanup): void;
  isolate<K extends keyof Services>(...keys: K[]): ReactorContext; // 仅隔离服务，禁注册孤儿钩子
  input: InputAdapterRegistry;     // register(name, () => RunInput | Promise<RunInput>): Cleanup
  stage: StageRegistry;            // register filter / extract / analyze 回调（均返回 Cleanup）
  renderer: RendererRegistry;      // register(format, (result: RunResult) => string): Cleanup
}

export interface PluginDef<C = void> {
  readonly name: string;
  readonly inject?: ReadonlyArray<keyof Services>;
  readonly apply: (ctx: ReactorContext, config: C) => void | Cleanup | Promise<void | Cleanup>;
}

export function definePlugin<C = void>(def: PluginDef<C>): PluginDef<C>;
export function createMemorySnapshot(nodes: readonly Node[], meta?: Readonly<Record<string, unknown>>): Snapshot;
export function createReactor(): ReactorHost; // use / isolate / boot / load / run / render / dispose
```

必须满足的 5 条核心不变量：
1. **依赖防火墙**：Any plugin running on `@reactor/core` must import runtime and type APIs exclusively from `@reactor/core` and must not import `"cordis"` directly.
2. **零平台与零业务侵入**：`@reactor/core` must not call filesystem, Git subprocess, `Bun.*`, `node:*`, or `process.exit()` APIs, and must not hardcode opt-in syntax, phase ontologies, or exit-code policies.
3. **双图严格正交**：Plugins must treat repository `.md` and code files strictly as `Node[]` in the Data Graph and must not register documents as Cordis Fibers.
4. **屏蔽 `R-01` 三处 v4 锋利边缘**：`validateReturned` 在运行期拒绝插件返回普通对象或裸 `AsyncFunction`（抛 `ReactorPluginReturnError`），仅允许 `undefined`、`null`、同步 `Cleanup` 函数或它们的 Promise [anchors:: [validateReturned](core/facade.ts#L48-L57)] ^s01a02
   `boot()` 等待全部注册 Fiber 稳定后显式断言每个 Fiber 均进入 `FIBER_ACTIVE`，任何 `FAILED` 或非 `ACTIVE`（含缺失/循环 `inject` 导致的 `PENDING`）均立即抛 `ReactorBootError` 或透传 `ReactorPluginReturnError` [anchors:: [boot](core/facade.ts#L93-L110)] ^s01a03
5. **隔离域替代副本沙箱**：插件级 `ctx.isolate()` 仅隔离服务实例，若在其上注册 `stage`（`filter`/`extract`/`analyze`）、`input` 或 `renderer` 钩子则立即抛 `ReactorBootError` 拒绝未绑定至主执行管道的钩子注册 [anchors:: [makeFailFast](core/context.ts#L66-L93)] ^s01a04

## 4. 输入/输出对称适配器与三阶段纯只读管道

- **输入端（Input Adapters，管道外）**：FS、Git（`worktree` / `staged` / `rev` + 可选 `base` 与 `history`）或内存适配器通过 `ctx.input.register(name, fn)` 挂接，调用 `host.load(name)` 物化不可变 `RunInput`（适配器缺失或失败立即抛 `ReactorInputError`）；测试与脚本也可直接构造 `RunInput` 传入 `host.run(input)`。所有下游插件必须经 `input.snapshot.readContent(uri)` 读取正文，严禁绕过快照偷读磁盘。
- **三阶段纯只读管道**：`run()` 先校验 `snapshot` 与可选 `base` 内无重复 `uri`，再按 `filter → extract → analyze` 顺序执行（支持 `upTo` 截断）；`filter` 与 `extract` 抛错走 `ReactorStageError` 立即中止，`analyze` 单插件抛错则隔离收敛为 `core/analyzer-failed`（`level: "warn"`）诊断 [anchors:: [run](core/facade.ts#L127-L169)] ^s01a05
- **输出端（`Renderer` 适配器，管道外）**：`run()` 始终返回纯数据 `RunResult`；具体终端、Agent 紧凑格式或 JSON 排版一律通过 `ctx.renderer.register(format, fn)` 挂接，由 `host.render(result, format)` 按需调用（未注册格式或渲染抛错立即抛 `ReactorRenderError`）。显式磁盘写操作与 Git Hooks 触发壳均外置，不进入只读核心。

## 5. 插件开发契约（3 种角色与 6 条硬纪律）

所有业务能力统一以 **Service 插件**、**Adapter / Stage 插件**（挂接 `input` / `stage` / `renderer` 插座）、**Preset 插件**（零业务装配包）三种形态挂载（详见 `R-02`）：
- ① 依赖全显式走 `inject`；② 外部资源与注册必走 `ctx.effect()` 可逆清理；③ 插件间仅靠共享原语或显式 `Service` 协作；
- ④ 通过开关测试（慢轨探头缺依赖静默降级 `exit 0`）；⑤ `apply` 期微秒级接线、重 I/O 推迟至 `load` / `run`；⑥ 禁调 `process.exit()`、禁改 `process.cwd()`、禁绕过 `Snapshot` 偷读磁盘与裸写 `console.log`。
