# reactor-ts

> 语言：[English](./README.md) | **简体中文**

面向自然语言编程与人机协同演进的确定性、Git 原生状态机 Linter，基于零平台 API 的纯 TypeScript 微内核（`@reactor/core`）与标准插件集（`@reactor/builtins`、`@reactor/cli`）构建。

## 为什么需要 `reactor-ts`？

当人类开发者与 AI 编程智能体在同一代码仓内协同演进设计文档与生产代码时，文档与实现极易发生静默失步：函数的边界条件已在代码中修改，但规格说明仍停留在旧假设；或上游前提已修订，但下游规格与代码切片未同步审校。

整文件粒度的哈希校验会产生过高摩擦（修改无关段落的措辞即导致指向该文件的全部链接失效），而在提交钩子中嵌入大语言模型或向量检索则会引入高延迟、非确定性与外部运行时负担。

`reactor-ts` 将受控 Markdown 命题块与源代码切片建模为耦合的双层状态机：

- **按需单行块级寻址（`^slug-id`）**：仅显式带有行尾 `^slug-id` 锚点的单行段落或列表项进入块摘要追踪（剥离注释与关系标记后计算 `sha256`）。修改未锚定的普通叙述文字不会误伤相邻锚点。
- **外置双哈希账本（`.reactor/ledger.toml`）**：Markdown 正文只保留人类可读的语义链接（如 `[basis:: [[P-01#^p01-cap]]]`、`[anchors:: [fn](src/mod.ts#L1-L12)]`），双树水位线（`base_doc_tree`、`base_code_tree`）与边摘要全部外置于 `.reactor/ledger.toml`，将每条锚定边精确判定为 `ALIGNED`、`DOC_AHEAD`、`CODE_AHEAD`、`CO_MODIFIED_UNVERIFIED` 或 `UNRECORDED`。
- **事件边界闭合与成对锚点差异卡（Paired Anchor Diff）**：日常工作区编辑（`reactor check`）仅输出非阻断警告，不打断高频迭代；在提交与 CI 门禁边界（`reactor check --staged`、`reactor check --close`）将未闭合漂移升级为阻断错误，并输出成对锚点差异对账卡，供人工或上下文隔离的审校智能体核验“文档表述 ⇔ 代码切片”的语义等价性后再执行 `reactor sync --reviewed`。
- **确定性 `<1s` 快轨与人机双模输出**：主干零网络请求、零机器学习依赖；默认面向人类终端输出紧凑摘要，设置 `REACTOR_AGENT=1` 时自动切换为高信噪比 TOON（Token-Oriented Object Notation）v4.4 同构标量表（详见 [`R-03`](./docs/zh-CN/research/R-03-v12-light-header-and-toon-contracts.md)），也可显式传入 `--format json`。

## 安装方式

### 下载预编译单文件可执行程序（macOS 与 Linux）

从仓库的 GitHub Releases 页面下载对应平台的归档包（`reactor-0.1.0-darwin-arm64.tar.gz`、`reactor-0.1.0-darwin-x64.tar.gz`、`reactor-0.1.0-linux-x64.tar.gz` 或 `reactor-0.1.0-linux-arm64.tar.gz`），对照 `SHA256SUMS` 校验摘要并解压后将 `reactor` 放入 `PATH`：

```bash
# 校验归档摘要（Linux 可改用 `sha256sum -c --ignore-missing SHA256SUMS`）
shasum -a 256 -c --ignore-missing SHA256SUMS

tar -xzf reactor-0.1.0-darwin-arm64.tar.gz
mv reactor-0.1.0-darwin-arm64/reactor /usr/local/bin/reactor  # 或 ~/.local/bin/reactor
reactor --version
```

### 从源码构建

环境要求：**Bun `>= 1.4.5`**：

```bash
git clone https://github.com/LionChenA/reactor-ts.git
cd reactor-ts
bun install
bun run build:cli
./dist/reactor --version
```

## 3 分钟快速上手

### 1. 运行内置的 Day-0 最小自包含示例

直接在 [`examples/minimal-day0/`](./examples/minimal-day0/README.md) 示例工作区上体验状态查看、双向关系检索与闭合检查：

```bash
bun packages/cli/src/index.ts status --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts inspect S-01-retry-policy --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts check --close --source fs --root examples/minimal-day0
```

可按 [`examples/minimal-day0/README.md`](./examples/minimal-day0/README.md) 的指引将示例复制到 `/tmp`，修改 `src/retry.ts` 触发 `CODE_AHEAD` 成对锚点差异对账卡，并体验 `sync --reviewed` 闭合流程。

### 2. 在你自己的代码仓中初始化

```bash
# 1. 生成默认 reactor.toml、.reactor/ledger.toml 与 .reactor/SKILL.md
reactor init

# 2. 创建示例源码与受控规格文档
mkdir -p docs src

cat << 'EOF' > src/cache.ts
export function evictOldest<K, V>(
  entries: Map<K, V>,
  limit: number,
): void {
  while (entries.size > limit) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}
EOF

cat << 'EOF' > docs/S-01-cache.md
---
reactor: true
phase: exploring
kind: spec
---

# S-01 容量上限缓存淘汰契约

`evictOldest(entries, limit)` 按插入顺序淘汰超出 `limit` 的旧条目 [anchors:: [evictOldest](../src/cache.ts#L1-L10)]。 ^s01-evict
EOF

# 3. 在闭合边界检查漂移状态与成对锚点差异卡
reactor check --close --format json

# 4. 审校确认文档命题与代码切片语义一致后，推进账本基线
reactor sync --reviewed
reactor check --close
```

## CLI 命令速查

| 命令 | 用途 | 常用参数 |
| :--- | :--- | :--- |
| `reactor init` | 初始化 `reactor.toml`、`.reactor/ledger.toml` 与 `.reactor/SKILL.md` | `--force`, `--root <dir>` |
| `reactor status` | 汇总双哈希水位线、生命周期阶段分布、未完成计划与四象限漂移计数 | `--root <dir>`, `--format human\|toon\|json` |
| `reactor inspect <target>` | 查看指定文档、`doc#^slug` 或源码文件的块摘要、出边与入边反向链接 | `--root <dir>`, `--format human\|toon\|json` |
| `reactor check` | 执行管线诊断（`worktree` 默认非阻断；闭合边界阻断未审校漂移） | `--close`, `--staged`, `--strict`, `--rev <rev>`, `--up-to <stage>` |
| `reactor sync [targets...]` | 在完成语义审校后更新 `.reactor/ledger.toml` 边摘要与双树水位线 | `--reviewed`, `--root <dir>` |

退出码约定：`0`（通过或仅有非阻断警告）、`1`（存在阻断级诊断或目标不存在）、`2`（命令行参数或 `reactor.toml` / `.reactor/ledger.toml` 配置格式错误）、`3`（Git 或文件系统输入读取错误）。设置环境变量 `REACTOR_AGENT=1` 时默认输出格式切换为 `toon`。

## 仓库架构与自举设计图谱

```text
packages/
  core/       @reactor/core     — 零平台 API 的纯 TypeScript 微内核（Node / Location / Edge / Diagnostic 四原语 + 三阶段只读管线）
  builtins/   @reactor/builtins — 里程碑 1（v0.1.0）标准插件集（Git/FS 输入源、极简头解析、双哈希账本、闭合分析、成对锚点差异卡、TOON 渲染）
  cli/        @reactor/cli      — 五命令无状态 CLI 外壳与单文件编译可执行入口
docs/                           — 主英文自举设计图谱（由 .reactor/ledger.toml 实时治理）
  zh-CN/                        — 1:1 简体中文设计文档镜像（由 CI 自动校验结构与锚点一致性）
examples/minimal-day0/          — 零外部依赖的 Day-0 最小自包含快速上手工作区
skills/reactor-ts/              — 面向 AI 编程智能体的闭合工作流与成对差异审校规程
```

`reactor-ts` 使用自身的 `@reactor/cli`（`bun run check:reactor`）自举治理本仓全部架构规格。完整设计图谱请查阅 [`docs/zh-CN/README.md`](./docs/zh-CN/README.md)（简体中文）或 [`docs/README.md`](./docs/README.md)（English）：

- **核心前提层（`P-01..P-08`）**：Day-0 协同演进背景、跨层失步痛点、三层状态机模型、极简微内核哲学与单行 `^slug-id` 块级寻址模型。
- **技术调研与规格层（`R-01..R-03`、`S-01..S-02`）**：Cordis v4 与 Bun 单二进制基准实测、六边形插件依赖防火墙（`@reactor/core` 冻结契约 `S-01`）以及 M1 双哈希账本与 CLI 工程规格（`S-02`）。
- **演进路线与开放研究问题（`I-01..I-03`、`Q-01..Q-03`）**：M1–M4 演进路线图，以及面向 M2–M4 的开放架构议题——宏观稀疏/局部稠密双层图（`Q-01`）、早期截断与形式化规则算子（`Q-02`）、可追溯性链接语法开销与去中心化插件配置（`Q-03`）。

## 社区与治理

- 贡献流程与架构不变量：[`CONTRIBUTING.md`](./CONTRIBUTING.md)
- 安全漏洞私密披露与信任边界：[`SECURITY.md`](./SECURITY.md)
- 版本变更记录：[`CHANGELOG.md`](./CHANGELOG.md)
- 学术与软件引用元数据：[`CITATION.cff`](./CITATION.cff)
- 第三方依赖与编译二进制归属声明：[`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## 开源许可

`reactor-ts` 按软件代码与技术文档各自的复用惯例采用双许可证授权：

- **源代码、测试、脚本、示例与配置文件**（`docs/` 以外的全部内容）：采用 [MIT 许可证](./LICENSE) 授权。
- **`docs/` 目录下的全部设计文档**（含 `docs/zh-CN/` 简体中文镜像）：采用 [知识共享署名 4.0 国际许可协议（`CC-BY-4.0`）](./docs/LICENSE) 授权。
