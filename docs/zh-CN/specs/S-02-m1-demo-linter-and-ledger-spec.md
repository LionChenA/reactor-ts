---
reactor: false
translation_of: "docs/specs/S-02-m1-demo-linter-and-ledger-spec.md"
kind: spec
phase: stone
---
# S-02 · M1 状态机 Linter 极简头契约、双哈希防漂移账本与 CLI 工程规格

> 语言：[English](../../specs/S-02-m1-demo-linter-and-ledger-spec.md) | **简体中文**

> **定位**：本规格基于 `P-01..P-08` 与冻结微内核 `S-01`，锁定 **M1 Demo 编码与 E2E 验收的四项具体工程契约**（2026-12-13 人类拍板收口，0 开放空洞，作为开发计划 `I-03` 的直接规范基准）。 ^s02f10
> 上游基线：[basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[R-03-v12-light-header-and-toon-contracts#^3b6e58]]] · [basis:: [[S-01-reactor-core-microkernel#^s01f10]]]

## 1. 极简头文件系统契约（承接 V1.2 `D-07` & `Q-12` 轻头设计）

遵循“高价值状态与分类特征留 `.md` 热路径轻头、具体追踪与机器细节全入 `.reactor/` dotfolder”的分层原则：

- **`.md` YAML 极简头文件保留项（高信噪比语义标签）**：
  1. `reactor: true`：严格布尔值显式受控准入开关；`parseDocContent` 在省略 `phase` 时默认 `"exploring"`（未知 `phase`、非空 `vocab.kinds`/`subkinds` 不匹配或含 `reactor: true` 的非法 YAML 报 `config/invalid-frontmatter`），跳过围栏代码块对单行 `^slug-id` 剥离后缀计算 `sha256_16` 摘要（空块报 `doc/empty-block`、重名块报 `doc/duplicate-block-id`），并收集 `LEGACY_KEYS` 遗留键与可选元数据返回 `ParsedDoc` [anchors:: [parseDocContent](../../../packages/builtins/src/service-doc.ts#L87-L130)] ^s02a01
  2. `phase`：整篇默认生命周期状态（`chaos | exploring | lattice | stone | archived`，省略时默认 `exploring`）；
  3. **可选高价值分类与通用特征字段**：保留 `kind`、`subkind`、`state`（词表由 `.reactor/` 配置开放扩展，不再硬编码枚举锁死，消解 `I-02`），并原生兼容 `tags`、`aliases`、`title`。
- **从 `.md` 头文件中彻底废除/外置的旧负担**：
  1. **废除头文件必填短 `id`**：直接以仓内规范化相对路径（或唯一文件名干）加 `#^slug-id` 寻址，免除人工维护全局编号表；
  2. **废除头文件 `depends_on` 数组**：所有关系边回归正文单句行内声明，根治“只改头挂边、正文零融通”的假吸收；
  3. **废除头文件 `ack:`、`anchors:`、`co_change:` 字段**：双版本水位线、单行块指纹与对账回执全部收入 `.reactor/` 目录。

## 2. `.reactor/ledger.toml` 双哈希账本与 `(Δdoc, Δcode)` 并发漂移防线

### 2.1 内容树与单行块摘要水位线（消解 Git Commit SHA 自指死循环）

- 为避免受 Git 跟踪的账本写入“包含自身的当前 Commit SHA”引发哈希死循环，`.reactor/ledger.toml`（按键名字典序稳定排版）存储确定性 **16 位十六进制内容摘要（SHA-256 前 16 位）**：
  1. **全局双侧内容树水位线**：`base_doc_tree`（受控 `doc` 集合摘要有序聚合哈希）与 `base_code_tree`（被锚定 `state` 集合摘要有序聚合哈希），附可选只读字段 `parent_git_rev` 记录上次同步时的父 `HEAD` 供历史溯源；
  2. **边级精准同步表**：对每条活跃强契约边（`basis`）与代码复述边（`anchors`），按 `from -> to` 记录 `{ from_digest, to_digest }`。

### 2.2 四象限状态机与 `(Δdoc, Δcode)` 非预期并发漂移三层防线

对比当前快照与账本基线时，“两侧哈希都变了（`Δdoc ∧ Δcode`）”只代表语法上都被动过，**绝不自动等同于语义已同步**。系统按四象限严格分流，并对并发漂移实施三层拦截：

1. **第一层（确定性状态阻断）**：`classifyAnchor` 将未记录边判为 `UNRECORDED`、已记录边按双侧摘要变化判为 `ALIGNED (0,0)`、`DOC_AHEAD (Δ,0)`、`CODE_AHEAD (0,Δ)` 与 `CO_MODIFIED_UNVERIFIED (Δ,Δ)`；在账本水位线推进谓词中，`isBlockingAnchor` 与 `isBlockingBasis` 将 `UNRECORDED`、`CODE_AHEAD`、`CO_MODIFIED_UNVERIFIED` 及 `basis` 的 `STALE` 判为阻断态（注：在 `check --close` 门禁中，`analyze-closure` 对目标无未结 `plans` 的 `stone`/`lattice` 文档 `DOC_AHEAD` 也会升级为阻断 `error`，而在账本尚未建立且源文档非 `stone`/`lattice` 时会将 `UNRECORDED` `basis` 降为非阻断 `warn`）[anchors:: [classifyAnchor](../../../packages/builtins/src/service-ledger.ts#L98-L110)] ^s02a02
2. **第二层（成对差分对账卡 `Paired Anchor Diff` 与禁无脑盲签）**：对所有未对齐/未核验的 `anchors` 边，`check --close` 自动提取并排输出**“左侧单行 `^slug-id` 契约句前后 Diff ⇄ 右侧被锚定代码文件/区间 Git Diff”**的紧凑对账卡；`reactor sync` 禁止无参数静默全量盲吞未审对账卡，须指定已审目标或显式传入 `--reviewed`。
3. **第三层（零历史偏见的独立 Subagent 审校 + 测试双重校验）**：在 Harness 闭合协议中，主 Agent 推进 `sync` 前**必须将 CLI 输出的成对差分对账卡交给不携带排障会话历史噪音的独立 Reviewer Subagent**，逐对挑刺代码常量、分支语义与边界行为是否偏离单行文档陈述，同时核验关联单测/E2E 测试通过；发现非预期漂移立即打回修正 `code` 或补写 `doc`。

## 3. 同一行单句 `^slug-id` 引用（Block Citation）与五类关系词法

- **每行一句 + `^slug-id` 严格只算同一物理行（2026-12-13 人类拍板）**：
  - 自然段与列表项拆解为“每行一句（Semantic Line Breaks）”；需被外部引用的陈述单占一行，行尾以空白分隔附加 `^[a-zA-Z0-9][a-zA-Z0-9-_]*`。
  - **摘要计算规则**：`block_digest` **严格且仅截取 `^slug-id` 所在的同一物理行**（剥离行尾 `\s+\^[a-zA-Z0-9][a-zA-Z0-9-_]*\s*$` 及首尾空白后哈希，`Location` 精确记录 `lineStart = lineEnd = line`）。零多行 AST 歧义，1 行摘要严格对应 1 行 `git diff`，修改上下任意邻行 **100% 零误报**。
- **五类默认关系 Preset（可经 `.reactor/` 注册表扩展，对齐 `P-08` §5）**：
  - `basis`：`[basis:: [[Doc#^slug-id]]]` 或 `(basis:: [[Doc]])`（`doc → doc` 强契约依赖，强制无环，上游行摘要变更触发直连 1-hop `stale`）；
  - `anchors`：`[anchors:: [label](path/to/code.ts)]`（可选 `#L10-L25` 或 `#symbol`，`doc → state` 复述锚点，受 §2.2 四象限与成对差分核验约束）；
  - `plans`：未完成待办行 `- [ ]` 内的代码/文档链接、`[plans:: ...]` 及源码注释 `TODO(Doc#^slug-id)` 只读反查（`- [ ] → - [x]` 闭合时须转为 `anchors` 或消解）；
  - `supersedes`：`[supersedes:: [[OldDoc]]]`（历史替代追溯，禁活跃 `stone/lattice` 节点依赖被替代或 `archived` 目标）；
  - `mentions`：普通 `[[Doc]]` 或普通行内 `.md` 链接（弱关联提及，仅查断链与提供双向导航，不触发 `stale`）。

## 4. 按闭环需求定制的极简 CLI 表面（五子命令）

所有子命令支持人类可读默认视图与 `REACTOR_AGENT=1` / `--format toon|json` 紧凑机器视图。
CLI 顶层入口经 `parseCliArgs` 解析参数后短路打印 `--help`（`CLI_USAGE`）或 `--version`（`CLI_VERSION`），否则分发 `init / status / inspect / check / sync` 五子命令（含 `assertNever` 兜底），捕获异常时经 `unwrapError` 解包输出 `reactor: <message>` 并映射 `process.exitCode` 为 `2`（`ReactorConfigError`）、`3`（`ReactorInputError`）或 `1` [anchors:: [cliEntry](../../../packages/cli/src/index.ts#L195-L216)] ^s02a03

1. `reactor init [--force]`：初始化 `reactor.toml`、`.reactor/ledger.toml` 空水位线与 Agent `SKILL.md` 闭合审校协议（`exit 0`）。

2. `reactor status`：总览双侧树哈希偏序、相态分布、未决待办、1-hop `stale` 与待审校 `(Δ,Δ)` 计数（恒 `exit 0`）。

3. `reactor inspect <uri | uri#^slug-id>`：按图索骥双向反查目标的入出向 `basis`、`anchors`、`plans` 及当前同步态（命中目标 `exit 0`，目标缺失返回 `exit 1`）。

4. `reactor check [--staged | --close]`：`resolveMode` 在显式 `close`、`git-staged` 快照、或对比 `base` 检出受控文档 `- [ ] → - [x]` 勾选跃迁（`auto:checkbox`）与 `state → done` 跃迁（`auto:issue-done`）时进入 `"close"` 闭合模式，否则保持 `"in-flight"`（`worktree` 途中免扰 `exit 0`）[anchors:: [resolveMode](../../../packages/builtins/src/analyze-closure.ts#L53-L74)] ^s02a04
   闭合模式下（或显式传入 `--strict` 时）核验无环、断链、相态单调、完结待办转化及锚定四象限状态，遇未对齐/并发未审边自动附带输出 **成对差分对账卡（Paired Anchor Diff）** 并返回 `exit 1`（格式配置错误 `exit 2`）。

5. `reactor sync <target... | --reviewed>`：将已完成核验（含通过独立 Subagent 成对审校）的目标新摘要写入 `.reactor/ledger.toml` 推进水位线。

## 5. 已审定收口记录（零开放空洞）

- **已决（2026-12-13）**：`S02-LIGHT-FRONTMATTER`、`S02-CONTENT-TREE-LEDGER`（含 `(Δdoc, Δcode)` 并发漂移三层防线）、`S02-BLOCK-SLICE-RULE`（同一行单句 `^slug-id` 哈希）及 `S02-FOUR-COMMAND-CLI`（随 `init` 扩展为五命令，含 Subagent 审核与 E2E 测试硬门禁）均已拍板定稿。
