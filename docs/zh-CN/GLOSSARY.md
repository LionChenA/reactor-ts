# GLOSSARY · `reactor-core` 核心领域模型与术语表

> 语言：[English](../GLOSSARY.md) | **简体中文**

> 本术语表仅定义极简微内核底板所需的共享词汇；规范契约见 [S-01 · `@reactor/core` 极简微内核架构规格](./specs/S-01-reactor-core-microkernel.md)，范式与兼容性长期调研见 [R-01](./research/R-01-cordis-v4-bun-compatibility.md) 与 [R-02](./research/R-02-plugin-driven-microkernel-paradigm.md)。

## 1. 架构分层与双图正交

| 术语 | 定义 | 严格边界（禁止混用） |
| :--- | :--- | :--- |
| **Plugin Graph（插件/服务依赖图）** | 由底层 `cordis@4.0.0-rc.14` 管理的运行期依赖图，节点是功能插件 / `Service`，边是 `provide` / `inject` 声明式依赖。 | 规模通常为个位至十位数；**严禁**将仓库里的 `.md` 文档或代码文件注册为 Cordis Fiber。 |
| **Data Graph（文档-状态双映射图）** | 表示仓库中 `.md` 文档之间及 `.md` 与代码/配置文件之间关系的纯数据图，节点是 `Node`，边是 `Edge`。 | 由上层图服务插件（如 `GraphService`）基于核心纯类型在内存中计算与查询，不直接进入内核宿主。 |
| **Core Façade（安全薄门面）** | 围绕精确锁定版 `cordis@4.0.0-rc.14` 编写的极薄包装层（不魔改 Cordis 源码），负责 `definePlugin` 契约收敛、启动后全员 `ACTIVE` 断言与隔离 `cordis` 私有 API。 | 零 I/O、零业务规则、零退出码硬编码；所有插件只允许 `import` 本门面，禁止直接 `import "cordis"`，以保留可替换性。 |
| **Service Plugin（标准服务插件）** | 挂在 Core Façade 上的平等行为单元，通过 `inject` 声明依赖、通过 `provide` 暴露服务、通过可逆 `effect` 登记卸载清理。 | **万物皆插件**：包括图索引、指纹账本、显式白名单、Git 源、Markdown 链接提取、语义 Linter、退出码策略与渲染器在内，均无内核特权。 |
| **Isolate Scope（隔离域）** | 借由 Cordis `isolate` 机制建立的服务实例隔离边界，允许同一进程内并存多套互不干扰的插件配置（例如消融对照或局部规则测试）。 | 只隔离插件服务实例，不制造磁盘上的代码副本沙箱。 |
| **Input Adapter & Snapshot（输入适配与不可变快照）** | 挂接于 `ctx.input` 的独立输入插件，负责将现实世界（FS、Git worktree/staged/rev 或内存测试夹具）物化为只读不可变 `Snapshot`（含唯一合法惰性正文读口 `readContent(uri)`）及可选演化基线 `base` / 变更史 `history`，打包为 Core 通用输入 `RunInput`。 | 位于核心只读管道**之外**，彻底消除多源 `collect` 撞车并禁止下游插件绕过快照偷读磁盘；Git Hooks 触发器归最外层外壳，不属于 Input Adapter。 |
| **RunResult（Core 通用输出）** | Core 三阶段纯只读管道（`filter → extract → analyze`）的唯一通用输出对象，封装 `{ nodes, edges, diagnostics, meta? }`。 | 零字符串排版、零退出码绑定；测试与上游程序直接消费，人类/Agent 视图由独立 `Renderer` 插件适配。 |
| **Renderer Adapter（渲染适配插件）** | 按格式名注册到 `ctx.renderer` 的独立呈现插件，消费 `RunResult` 并返回字符串（如 `human`、`agent`/`toon`、`json`）。 | 挂在只读管道**之外**，避免把终端排版强绑进核心数据流。 |

## 2. 四项不可再减的纯数据原语（Core Shared Vocabulary）

仅当**至少两个独立插件必须借助该类型互通**时，该类型才进入 `reactor-core` 底板。以下四项为纯 TypeScript 数据契约（零运行时逻辑、零领域假设）：

```ts
export interface Node {
  readonly uri: string;            // 仓内规范化相对路径或对象标识
  readonly kind: "doc" | "state";  // doc = Markdown 文档；state = 只读代码/配置/其他文件
  readonly digest: string;         // 内容指纹（由数据源插件计算）
  readonly content?: string;       // 可选原文（按需加载）
  readonly meta?: Record<string, unknown>; // 插件自由扩展元数据，内核不解读
}

export interface Location {
  readonly uri: string;            // 所属 Node 的 uri
  readonly anchor?: string;        // 可选块/章节/符号锚点（如 ^slug-id 或 symbol）
  readonly lineStart?: number;     // 可选 1-based 起始行
  readonly lineEnd?: number;       // 可选 1-based 结束行
}

export interface Edge {
  readonly from: Location;         // 单向出边起点（文件内只声明出边，禁手写反链）
  readonly to: Location;           // 目标位置
  readonly kind: "doc-doc" | "doc-state"; // 文档间映射 或 文档→状态映射
  readonly rel: string;            // 完全开放的关系名（如 basis / anchors / plans / supersedes / mentions）
  readonly meta?: Record<string, unknown>;
}

export interface Diagnostic {
  readonly code: string;           // 机器可读诊断码（命名空间由插件自定）
  readonly level: "info" | "warn" | "error"; // 客观严重度提示，不直接等同进程退出码
  readonly at: Location;           // 触发位置
  readonly related?: readonly Location[]; // 可选关联位置（如变动上游或疑似重复句）
  readonly message: string;        // 人类/Agent 可读说明
  readonly hint?: string;          // 可选单步可行动建议
}

export interface Snapshot {
  readonly nodes: readonly Node[];
  readContent(uri: string): Promise<string | undefined>;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface ChangeSet {
  readonly rev: string;
  readonly touchedUris: readonly string[];
}

export interface RunInput {
  readonly snapshot: Snapshot;
  readonly base?: Snapshot;
  readonly history?: readonly ChangeSet[];
}

export interface RunResult {
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  readonly diagnostics: readonly Diagnostic[];
  readonly meta?: Record<string, unknown>;
}
```

## 3. 明确排除在底板之外的概念（全部归属插件）

以下能力均**不得**写进 `reactor-core` 类型或门面逻辑，统一由后续插件通过上述四原语协作完成：

- **图查询与拓扑算子**（反向依赖查询、环检测、影响闭包）：归属图服务插件；哪些 `Edge.rel` 要求无环（因果依赖 vs 自由提及）完全由插件配置决定。
- **双哈希摘要账本与过期判定**（`(base_doc_tree, base_code_tree)`、块摘要、1-hop `stale`、四象限锚点漂移）：归属 `LedgerService` 与闭合分析插件。
- **准入过滤**（如当前阶段强制执行的显式白名单过滤、未来面向普通 `.md` 的建链推荐）：底板面向全部 `kind: "doc"` 节点，过滤与推荐均归属插件。
- **门禁与退出码策略**：底板践行「只宣称并履行提醒义务」，仅传递 `Diagnostic`；由 CLI 壳层或策略插件决定哪些 `Diagnostic` 返回非零退出码。
- **语义 Linter / NLP 探头、数据源（Git/FS）、双模渲染与高阶方法论**（四相本体、规则算子、SQLite、形式化验证等）：全部外置为插件。

## 4. 与前提体系（`docs/premises/P-01..P-08`）的映射与衔接说明

- **上层状态机概念与核心四原语的零膨胀映射**：
  - `P-03 / P-07` 定义的**自然语言状态（Intentional State / Index Graph）**在内核中对应 `Node.kind: "doc"`；**可执行状态（Executable State）**对应物理分类标签 `Node.kind: "state"`（零额外内核概念）。
  - `P-08` 拍板的**按需 `^slug-id` 块级寻址**直接承载于 `Location.anchor`（如 `#^slug-id`），五类可插拔关系词表（`basis / anchors / plans / supersedes / mentions`）直接承载于开放字符串 `Edge.rel: string`。
  - `P-07` 拍板的**外置双版本哈希水位线 `(base_doc, base_code)`、块摘要账本与方案 3 闭合检查**均完全归属 `@reactor/builtins` 与 `@reactor/cli`，底板保持 100% 纯只读、零退出码硬编码。
- **相态边界纪律**：`docs/premises/P-01..P-08`、`docs/research/R-01..R-03` 与 `docs/specs/S-01..S-02` 已完成 M1 自举闭环并在 `v0.1.0` 发布基线统一升格为 `phase: stone` 冻结；`docs/questions/Q-01..Q-03` 与 `docs/issues/I-01..I-03` 保持 `phase: exploring`（其中 `I-02` 与 `I-03` 为 `state: done`）。
