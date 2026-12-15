# `reactor-ts` 文档体系全景导航（Live Index）

> **定位**：本目录承载 `reactor-ts`（自然语言编程状态机 Linter）的前提假设、技术调研、微内核架构规格、长期开放研究问题与后续执行计划工单。
> **治理状态说明**：当前处于 M1 交接前的规划定稿态——全部受控节点暂由过渡期全局 V1.2 `git-reactor`（`reactor: true`）校验一致性；待后续执行会话按 [`I-03`](./issues/I-03-m1-execution-and-cutover-plan.md) 完成 M1 构建与全局工具换代后，本目录将整体切换为“按需 `^slug-id` 块级双链 + `.reactor/` 外置双哈希水位线账本”自举模式。

---

## 1. 概念与演进拓扑总览

```text
【前提基座 docs/premises/ · 8 节点均已零空洞收口（保持 exploring 待 M1 切换自举时升格）】
  ├─ 背景与痛点 : P-01 Day-0 人机对话演进背景 ── P-02 四项核心失步与摩擦/雪崩痛点
  ├─ 北极星     : P-03 自然语言编程状态机 Linter（A 对象层 / B 演进层 / C 生命周期层 + 自指同构）
  ├─ 架构与约束 : P-04 极简核心与单向声明原则 ── P-05 Git 无状态 CLI 与冷热分工 ── P-06 Day-0 相伴成长与快慢轨硬边界
  └─ 状态与表示 : P-07 双层状态机、(H_doc,H_code) 双哈希水位线与 1/2/3 事件边界同步（方案 3）
                  P-08 四种对应方式、L0-L4 表示谱、按需 ^slug-id 块级寻址与三处插件扩展点
        │
        ├──► 【核心技术基石与工程规格（微内核底板 + M1 Linter 规格，均已零空洞收口）】
        │      ├─ R-01 Cordis v4 能力边界与 Bun 1.4.2 兼容性实测（phase: stone）
        │      ├─ R-02 插件驱动六边形微内核范式与设计指南（phase: stone）
        │      ├─ S-01 @reactor/core 极简微内核架构规格（已冻结底板：4 纯数据原语 + 对称三阶段只读管道）
        │      ├─ S-02 M1 极简头契约、双哈希防并发漂移账本（成对 Diff + Subagent 审校）、同一行 ^slug-id 与五命令 CLI 规格
        │      └─ GLOSSARY.md 核心术语表与上层状态机零膨胀映射（非受控速查表）
        │
        ├──► 【已拍板路线与分波次开发验收计划 docs/issues/（全部零空洞收口）】
        │      ├─ I-01 已拍板总路线图：M1 Demo 四步闭环（五项拼块）与 M1–M4 分期演进计划
        │      ├─ I-02 旧版 git-reactor 硬编码本体限制记录及在 reactor-ts 插件层的消解路径
        │      └─ I-03 M1 分波次开发计划（Wave 0–4）：内嵌每波次独立 Subagent 审核门禁与 6 大场景全真 Git 仓 E2E 测试套件
        │
        └──► 【长期高阶开放指引问题 docs/questions/（M2–M4 渐进攻关）】
               ├─ Q-01 宏观稀疏×局部稠密双层图治理、局部密度门控与“代码作为文档过指定复述”（M2/M3）
               └─ Q-02 防摩擦爆炸与防级联雪崩：早停截断、可复用 Rule 算子词表与 Lean 等高阶形式化核心特性（M4）
```

---

## 2. 分层目录清单

### 2.1 前提层（`docs/premises/` · 0 开放空洞）
- [`P-01-context.md`](./premises/P-01-context.md)：单仓 Day-0 相伴成长背景与前两代原型经验回链。
- [`P-02-pain.md`](./premises/P-02-pain.md)：跨层失步与粗粒度陪绑、跨表示上下文易失、同层熵增漂移、摩擦与雪崩张力。
- [`P-03-rq.md`](./premises/P-03-rq.md)：**北极星定义**（自然语言编程状态机 Linter、未来纯自然语言开发假设、A/B/C 三层读法与自指同构）。
- [`P-04-philosophy.md`](./premises/P-04-philosophy.md)：先极简核心后插件叠加、单向声明双向可查、面向全部 `.md`、只履行提醒义务。
- [`P-05-preference.md`](./premises/P-05-preference.md)：Git 原生无状态 CLI、人机冷热路径分工、清晰正交优先于盲目减行数。
- [`P-06-constraint.md`](./premises/P-06-constraint.md)：语义入文/哈希外置读写边界、快慢轨 `<1s` 硬隔离、Day-0 起步范围、Bun/TS 运行时边界。
- [`P-07-state-index-model.md`](./premises/P-07-state-index-model.md)：耦合双层状态机、三类关系归属、`(base_doc, base_code)` 双哈希追踪、1/2/3 三向事件边界同步与方案 3 闭合识别。
- [`P-08-index-spectrum-block-and-evolution.md`](./premises/P-08-index-spectrum-block-and-evolution.md)：四种对应方式、L0–L4 表示谱、按需 `^slug-id` 块级寻址、五类默认关系 Preset 与三处插件扩展接缝。

### 2.2 调研与核心规格层（`docs/research/` & `docs/specs/`）
- [`R-01-cordis-v4-bun-compatibility.md`](./research/R-01-cordis-v4-bun-compatibility.md)：`cordis@4.0.0-rc.14` 边界、三处异步锋利边缘与 Bun 单二进制兼容性实证。
- [`R-02-plugin-driven-microkernel-paradigm.md`](./research/R-02-plugin-driven-microkernel-paradigm.md)：Service / Adapter / Preset 插件开发范式与依赖防火墙纪律。
- [`S-01-reactor-core-microkernel.md`](./specs/S-01-reactor-core-microkernel.md)：`@reactor/core` 冻结架构契约（`Node / Location / Edge / Diagnostic` 四原语、`Snapshot / RunInput / RunResult` 对称管道）。
- [`S-02-m1-demo-linter-and-ledger-spec.md`](./specs/S-02-m1-demo-linter-and-ledger-spec.md)：M1 已定稿工程规格（0 空洞：保留 `phase/kind/subkind` 的极简头文件、`.reactor/ledger.toml` 四象限与 `(Δdoc, Δcode)` 成对 Diff + Subagent 审校防线、同一行单句 `^slug-id` 哈希及五命令 CLI）。
- [`GLOSSARY.md`](./GLOSSARY.md)：微内核词汇表及 `P-01..P-08` 上层概念向四原语的映射速查。

### 2.3 路线与后续执行工单层（`docs/issues/`）
- [`I-01-demo-mvp-and-evolution-roadmap.md`](./issues/I-01-demo-mvp-and-evolution-roadmap.md)：已拍板 M1 Demo 四步闭环（五项拼块）与 M1–M4 演进路线图。
- [`I-02-git-reactor-ontology-limits.md`](./issues/I-02-git-reactor-ontology-limits.md)：旧版 V1.2 硬编码 `subkind` 与根节点无出边限制的记录及 TS 插件层消解方案。
- [`I-03-m1-execution-and-cutover-plan.md`](./issues/I-03-m1-execution-and-cutover-plan.md)：**下一执行会话直接开工蓝图（Wave 0–Wave 4）**——内嵌每波次独立 Subagent 审核门禁（G0–G3）与 6 大场景全真 Git 仓 E2E 测试矩阵，覆盖历史规范内化、M1 代码实现、全局工具换代与旧版清理、本仓文档新设计自举重构。

### 2.4 长期开放指引问题层（`docs/questions/` · 保留探索空洞供 M2–M4 攻关）
- [`Q-01-dual-density-lifecycle-and-code-as-restatement.md`](./questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md)：宏观稀疏×局部稠密双层图、局部密度门控与导出符号 AST 契约外壳（保留 3 个研究空洞）。
- [`Q-02-anti-friction-cascade-cutoff-and-rule-operators.md`](./questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md)：定理库早停截断、可复用 `Rule` 算子词表及作为**长期高阶核心特性**的 `Lean` 等形式化工具演化思考（保留 4 个研究空洞）。
