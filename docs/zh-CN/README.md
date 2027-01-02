# `reactor-ts` 文档体系全景导航（Live Index）

> 语言：[English](../README.md) | **简体中文**

> **定位**：本目录承载 `reactor-ts`（自然语言编程状态机 Linter）的前提假设、技术调研、微内核与 M1 工程规格、开放研究问题与执行工单。
> **治理状态说明**：`docs/` 下的主英文文档（`reactor: true`）由本仓 `@reactor/cli`（`reactor`）按 [`S-02`](./specs/S-02-m1-demo-linter-and-ledger-spec.md) 对照 `.reactor/ledger.toml` 自举治理（`docs/zh-CN/` 为 `reactor: false` 的 1:1 简体中文镜像）；关于可追溯性链接的语法与 Token 开销、有向图稀疏性与链接生命周期管理以及去中心化插件配置的开放研究问题完整持久化于 [`Q-03`](./questions/Q-03-link-ergonomics-density-and-plugin-config.md)。

## 1. 概念与演进拓扑总览

```text
【前提基座 docs/premises/ · P-01..P-08（phase: stone）】
  ├─ 背景与痛点 : P-01 Day-0 人机对话演进背景 ── P-02 四项核心失步与摩擦/雪崩痛点
  ├─ 北极星     : P-03 自然语言编程状态机 Linter（A 对象层 / B 演进层 / C 生命周期层 + 自指同构）
  ├─ 架构与约束 : P-04 极简核心与单向声明原则 ── P-05 Git 无状态 CLI 与冷热分工 ── P-06 Day-0 相伴成长与快慢轨硬边界
  └─ 状态与表示 : P-07（subkind: model）双层状态机、(H_doc,H_code) 双哈希水位线与方案 3 事件边界闭合
                  └──► P-08 四种对应方式、L0-L4 表示谱、单行块级寻址与三处插件扩展点
        │
        ├──► 【核心技术基石与工程规格 docs/research/ & docs/specs/（phase: stone）】
        │      ├─ R-01 Cordis v4 能力边界与 Bun 1.4.2 兼容性实测（phase: stone）
        │      ├─ R-02 插件驱动六边形微内核范式与设计指南（phase: stone）
        │      ├─ R-03 V1.2 极简头、单行边界与 TOON v4.4 契约内化（phase: stone）
        │      ├─ R-04 前代 agent-reactor 迁移清点、Core/内建/外置落位表与发布审计结论（phase: stone）
        │      ├─ S-01 @reactor/core 极简微内核架构规格（4 纯数据原语 + 对称三阶段只读管道，已锚定 core/*）
        │      ├─ S-02 M1 极简头契约、双哈希防并发漂移账本、单行块引用与五命令 CLI 规格（已锚定 builtins/* & cli/*）
        │      └─ GLOSSARY.md 核心术语表与上层状态机零膨胀映射（非受控速查表）
        │
        ├──► 【路线与执行工单 docs/issues/】
        │      ├─ I-01 已拍板总路线图：M1 Demo 四步闭环、M1–M4 分期演进与 Core/内建/外置插件落位计划表
        │      ├─ I-02 旧版 git-reactor 硬编码本体限制记录及插件层消解归档（state: done）
        │      └─ I-03 M1 分波次开发、独立 Subagent 审校与 Wave 4 自举切换记录（state: done）
        │
        └──► 【开放指引研究问题 docs/questions/（保留开放空洞，拒绝未实证拍板）】
               ├─ Q-01 宏观稀疏×局部稠密双层图治理、局部密度门控与“代码作为文档过指定复述”（M2/M3）
               ├─ Q-02 防摩擦爆炸与防级联雪崩：早期截断、可复用 Rule 算子词表与 Lean 等高阶形式化特性（M4）
               └─ Q-03 可追溯性链接的语法与 Token 开销、有向图稀疏性与链接生命周期管理、以及去中心化插件配置（M2–M3）
```

## 2. 分层目录清单

### 2.1 前提层（`docs/premises/`）
- [`P-01-context.md`](./premises/P-01-context.md)：单仓 Day-0 相伴成长背景与前两代原型经验回链。
- [`P-02-pain.md`](./premises/P-02-pain.md)：跨层失步与粗粒度陪绑、跨表示上下文易失、同层熵增漂移、摩擦与雪崩张力。
- [`P-03-rq.md`](./premises/P-03-rq.md)：**北极星定义**（自然语言编程状态机 Linter、未来纯自然语言开发假设、A/B/C 三层读法与自指同构）。
- [`P-04-philosophy.md`](./premises/P-04-philosophy.md)：先极简核心后插件叠加、单向声明双向可查、面向全部 `.md`、只履行提醒义务。
- [`P-05-preference.md`](./premises/P-05-preference.md)：Git 原生无状态 CLI、人机冷热路径分工、清晰正交优先于盲目减行数。
- [`P-06-constraint.md`](./premises/P-06-constraint.md)：语义入文/哈希外置读写边界、快慢轨 `<1s` 硬隔离、Day-0 起步范围、Bun/TS 运行时与认识论诚实边界。
- [`P-07-state-index-model.md`](./premises/P-07-state-index-model.md)：耦合双层状态机（`subkind: model`）、三类关系归属、`(base_doc, base_code)` 双哈希追踪与方案 3 闭合识别。
- [`P-08-index-spectrum-block-and-evolution.md`](./premises/P-08-index-spectrum-block-and-evolution.md)：四种对应方式、L0–L4 表示谱、单行块级寻址、五类默认关系 Preset 与三处插件扩展接缝。

### 2.2 调研与核心规格层（`docs/research/` & `docs/specs/`）
- [`R-01-cordis-v4-bun-compatibility.md`](./research/R-01-cordis-v4-bun-compatibility.md)：`cordis@4.0.0-rc.14` 边界、三处异步锋利边缘与 Bun 单二进制兼容性实证。
- [`R-02-plugin-driven-microkernel-paradigm.md`](./research/R-02-plugin-driven-microkernel-paradigm.md)：Service / Stage / Preset 插件开发范式与依赖防火墙纪律。
- [`R-03-v12-light-header-and-toon-contracts.md`](./research/R-03-v12-light-header-and-toon-contracts.md)：V1.2 双模 CLI 与 TOON v4.4 同构标量表编码、极简头与单行块边界内化。
- [`R-04-legacy-agent-reactor-migration-inventory.md`](./research/R-04-legacy-agent-reactor-migration-inventory.md)：前代 `agent-reactor`（`D-00..D-07`、`R-01..R-11`）全量迁移清点、Core/内建/外置落位表与 `v0.1.0` 发布审计结论。
- [`S-01-reactor-core-microkernel.md`](./specs/S-01-reactor-core-microkernel.md)：`@reactor/core` 冻结架构契约（`Node / Location / Edge / Diagnostic` 四原语、`Snapshot / RunInput / RunResult` 对称管道）。
- [`S-02-m1-demo-linter-and-ledger-spec.md`](./specs/S-02-m1-demo-linter-and-ledger-spec.md)：M1 已落地工程规格（极简头文件、`.reactor/ledger.toml` 四象限与成对 Diff + Subagent 审校防线、单行块哈希及五命令 CLI）。
- [`GLOSSARY.md`](./GLOSSARY.md)：微内核词汇表及 `P-01..P-08` 上层概念向四原语的映射速查（非受控辅助文档）。

### 2.3 路线与执行工单层（`docs/issues/`）
- [`I-01-demo-mvp-and-evolution-roadmap.md`](./issues/I-01-demo-mvp-and-evolution-roadmap.md)：M1 Demo 四步闭环、M1–M4 演进路线图与 Core/内建/外置插件构成落位表。
- [`I-02-git-reactor-ontology-limits.md`](./issues/I-02-git-reactor-ontology-limits.md)：旧版 V1.2 硬编码 `subkind` 与前提无出边限制的消解记录（已闭合 `state: done`）。
- [`I-03-m1-execution-and-cutover-plan.md`](./issues/I-03-m1-execution-and-cutover-plan.md)：M1 Wave 0–Wave 4 分波次开发、Subagent 审核门禁、6 场景 E2E 与本仓自举切换清单（`state: done`）。

### 2.4 开放指引研究问题层（`docs/questions/`）
- [`Q-01-dual-density-lifecycle-and-code-as-restatement.md`](./questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md)：宏观稀疏×局部稠密双层图、局部密度门控与导出符号 AST 契约外壳（保留 3 个研究空洞）。
- [`Q-02-anti-friction-cascade-cutoff-and-rule-operators.md`](./questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md)：早停截断、可复用 `Rule` 算子词表及 `Lean` 等高阶形式化核心特性（保留 4 个研究空洞）。
- [`Q-03-link-ergonomics-density-and-plugin-config.md`](./questions/Q-03-link-ergonomics-density-and-plugin-config.md)：可追溯性链接的语法与 Token 开销、有向图稀疏性与链接生命周期管理、去中心化插件配置及 M1 代码审查实现缺陷记录（保留 3 个开放问题与 M1 审校归档）。

## 3. 许可说明

`docs/` 目录下的全部设计文档（含 `docs/zh-CN/` 简体中文镜像）采用 [知识共享署名 4.0 国际许可协议（`CC-BY-4.0`）](../LICENSE) 授权；`docs/` 以外的源代码、示例与配置文件采用根目录 [`MIT` 许可证](../../LICENSE) 授权。
