---
reactor: true
kind: issue
subkind: plan
state: open
phase: exploring
---
# I-01 · 已拍板路线图：M1 Demo 最小闭环与 M1–M4 演进计划

> **定位**：本路线图在 2026-12-13 探索与规划会话中由人类正式拍板定稿，确立 `reactor-ts` 的 **M1 Demo 最小可用闭环** 与 **M1–M4 分期演进计划**。 ^7e4a90
> **会话边界**：2026-12-13 会话仅完成概念探索、前提文档设计与计划编排；具体的文档内化迁移、代码构建测试、全局工具编译、旧版 `git-reactor` 清理与现行文档新语法重构统一排入后续执行工单 `I-03` 按序推进。
> 上游基线：[basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[Q-01-dual-density-lifecycle-and-code-as-restatement#^5a1d70]]] · [basis:: [[Q-02-anti-friction-cascade-cutoff-and-rule-operators#^6c8f13]]]

## 1. 已锁定的架构与范围前提

- **唯一内核基线**：冻结 `@reactor/core`（`S-01` 基于 `cordis@4.0.0-rc.14` 的薄门面、不可变 `Snapshot` 与 `filter → extract → analyze` 三阶段只读管道），一切新能力均以插件与管道外 CLI/Harness 适配实现。
- **Day-0 相伴成长边界**：聚焦从 Day 0 引入 reactor、文档与代码相伴成长的单 Git 仓库闭环；存量成熟老仓冷启动、跨仓联邦及已结项的 ISA407 课程切片均不混入主线。
- **快慢轨硬隔离**：M1 核心闭环 100% 运行于确定性快轨（零模型、零网络、`<1s`）；慢轨 NLP 代谢探头与 `Lean` 等高阶形式化能力置于后续阶段插件按需叠加。

## 2. M1 Demo 最小可用闭环（状态机 Linter 快轨 MVP）

### 2.1 四步可观察闭环体验

1. **问题立项（Open）**：从 `.md` 内的 `issue`、行内 `- [ ]` 待办（含指向目标代码的 `plans` 关系）或当次会话显式问题出发。
2. **按图索骥与途中免扰（In-Flight）**：查询任意代码路径或 `Doc#^slug-id` 即可反查其上游 `basis` 约束、`anchors` 契约复述与未决 `plans`；在 `worktree` 未暂存试错编码期间（`H_code` 领先），`check` 恒为 `exit 0` 零阻断。
3. **事件边界闭合对账（Closure · 方案 3）**：当 Git Diff 检出 `- [ ] → - [x]` / `issue state → done`，或执行 `check --close` / `--staged` 时，确定性核验三项不变量：
   - **规划转复述**：已完结待办的 `plans` 边已闭合（转为 `anchors` 契约复述或归档），新建核心代码具备文档锚点；
   - **块级精准共变与零跳隔离**：被锚定代码变动时对应 `Doc#^slug-id` 块同步更新或确认，**修改同篇 `.md` 内其他未打 `^slug-id` 的普通段落 100% 零误报**；修改固化 `Doc#^slug-id` 块时同步改代码或挂新 `todo`；
   - **一跳级联阻尼**：`Doc#^slug-id` 变更仅将直连 1-hop 的 `basis` 下游标为 `stale`，不触发跨跳阻断雪崩。
4. **双哈希水位线推进（Sync）**：对账通过后更新 `.reactor/` 外置账本中的 `(base_doc, base_code)` 双版本哈希水位线与 `^slug-id` 块摘要。

### 2.2 M1 五项正交工程拼块

| 组件归属 | 最小交付内容 | 对齐依据 |
| :--- | :--- | :--- |
| **1. 关系注册表与块提取插件** | 加载五类默认关系 Preset（`basis / anchors / plans / supersedes / mentions`）；解析兼容 Obsidian 的行内语法（如 `[basis:: [[Note#^slug-id]]]`、`[anchors:: [file.ts](path)]`、待办规划链接与普通 `[[Note]]`）及按需 `^slug-id` 块摘要；只读扫描代码注释 `TODO(Doc#^slug-id)` | `P-08` §3–§5 |
| **2. `.reactor/` 外置双哈希账本** | 读写 `(base_doc, base_code)` 双版本哈希水位线与被引用 `^slug-id` 块/锚点指纹；`.md` 正文零哈希污染 | `P-06`、`P-07` §4 |
| **3. 方案 3 状态机闭合分析插件** | 区分 `worktree` 途中模式与 Diff 状态跃迁 / `--staged` / `--close` 闭合模式，执行三向事件边界校验与一跳 `stale` 判定 | `P-07` §4 |
| **4. 双向按图索骥查询与渲染** | 给定代码路径或 `Doc#^slug-id`，反向聚合上游约束、复述锚点、未决 `plans` 与 `stale` 诊断（输出 `human` 与紧凑 `agent` 视图） | `P-04`、`P-05` |
| **5. Agent Harness 最小接入包** | 配套精简 `SKILL.md` 与会话收尾/提交检查协议，驱动 Agent 在闭合窗口内趁上下文存活写回链接与锚点 | `P-07` §3 & §4 |

## 3. 分期演进路线图（M1 → M4）

| 阶段 | 核心主题 | 关键新增能力（全部作为可选插件/外围命令叠加） | 可证伪的阶段退出判据 |
| :--- | :--- | :--- | :--- |
| **M1 · Demo 闭环与自举交接** | 确定性状态机 Linter 快轨与工具换代 | §2 五项组件 + `I-03` 四步交接（历史文档按需内化、代码构建测试、Bun 全局编译与旧版 `git-reactor` 清理、本仓文档按新设计重构自举） | 微型 Day-0 夹具测试全绿，本仓切换至 `reactor-ts` 全局工具正式自举，旧版 `git-reactor` 退役 |
| **M2 · 低摩擦辅助与代码外壳** | 消解打标/重构摩擦与代码重构噪音 | ① 管道外写辅助：自动补写 `^slug-id`、文件拆分/重命名按 `^slug-id` 自动重写引用（`relink`）；② 代码导出符号签名提取插件（`Q-01`） | 文档拆分重命名零手工修链；纯内部私有函数重构对 `code → doc` 零误报 |
| **M3 · 图谱语义与拓扑代谢** | `doc ↔ doc` 慢轨组织治理 | 挂载 `probe-late-chunking` 与结构熵指标至时机 3b 代谢视图（`radar / garden`）：局部密度自适应图门控（`Q-01`）、跨文档近重复检测与孤岛桥接推荐 | 数十篇演化文档网上低误报检出未连边语义挤占与结构孤岛，且恒为 `exit 0` |
| **M4 · 规则算子引擎与高阶形式化** | 声明式规则复用与 `Lean` 等顶层结晶 | ① 承接 V1.2 `D-06` 的声明式 `Rule` 算子插件（`signature_cutoff`、`bounded_cascade` 等）；② **高阶核心特性**：引入 `Lean` 等工具做元规则无死锁证明 + 高相态对象核心状态机不变量异步验真与反例自然语言回投（`Q-02`） | 规则集具备机器可验的无死锁与有界阻断担保；核心状态机模块跑通 `doc ↔ formal ↔ code` 三阶复述 |

## 4. 已拍板边界决议（2026-12-13 收口，零开放空洞）

- **已决（`I01-DEMO-TESTBED`）**：认可 M1–M4 路线；M1 先在全新微型 Day-0 样板夹具跑通端到端测试，紧接着切入 `reactor-ts` 本仓自举。
- **已决（`I01-RUST-TS-HANDOFF`）**：同意两代工具彻底交接，由后续执行工单 `I-03` 串联完成“有价值文档迁移 → 代码构建测试 → 全局工具编译与旧版 `git-reactor` 清理 → 按新设计重构本仓现行文档”。
- **已决（`I01-INLINE-LINK-SYNTAX`）**：M1 默认 `.md` 行内关系语法采用 §2.2 所列兼容 Obsidian Dataview 行内字段加标准 Markdown 链接分工，并保留提取器插件扩展接缝。
