---
id: WF-04
title: 极简微内核 Cordis 魔改与裁剪方案
parent: ../MAP.md
label: wayfinder:grilling
status: open
assignee: null
blocked_by:
  - ./WF-01-cordis-v4-bun-compatibility.md
  - ./WF-03-core-domain-model-and-glossary.md
blocks:
  - ./WF-05-plugin-catalog-and-cw-slice.md
---
# 极简微内核 Cordis 魔改与裁剪方案

## Question

结合 [Cordis v4 能力边界与 Bun 兼容性调研](./WF-01-cordis-v4-bun-compatibility.md) 与 [核心领域模型与术语表](./WF-03-core-domain-model-and-glossary.md)，拍板 `reactor-core` 插件宿主的最终实现形态与边界（决议将解锁 [全量插件目录与 CW 切片切分](./WF-05-plugin-catalog-and-cw-slice.md)）：

1. 在「直接锁定并轻封装 `cordis@4.0.0-rc.14` 核心包」与「吸收 Cordis 论文时空组合精髓自写同步优先极简微内核」之间做出最终取舍，给出明确理由与可逆退路；
2. 定义 `Context`、`provide` / `inject`、`isolate`（用于零干扰多配置对照与消融）、确定性快照执行管道钩子（Snapshot → Filter → Extract → Graph/Ledger → Analyze/Probe → Report）以及显式写命令的 `RevertibleEffect` 生命周期契约；
3. 明确列出**刻意裁剪掉的 Cordis 机制**（如 `@cordisjs/loader`、服务端 HMR、常驻进程并发抢占）及其防膨胀红线。
