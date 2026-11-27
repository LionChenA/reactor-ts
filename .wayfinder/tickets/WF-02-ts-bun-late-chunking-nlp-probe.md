---
id: WF-02
title: TS/Bun 对接 Late Chunking NLP 探头的可行性调研
parent: ../MAP.md
label: wayfinder:research
status: open
assignee: null
blocked_by: []
blocks:
  - ./WF-06-ts-nlp-probe-and-team-boundary.md
---
# TS/Bun 对接 Late Chunking NLP 探头的可行性调研

## Question

在核心层使用纯标准 TypeScript、CLI 与默认插件以 Bun `1.4.2` 为基线，且满足「确定性快轨零模型离线 `<1s`、慢轨语义 Linter 非阻断且缺模型/API 时静默降级」约束的前提下，调研 TS/Bun 接入慢轨 **Late Chunking 语境句向量（如 `mGTE` / `bge-m3` 等长上下文模型的 token-level span pooling）** 语义探头的一手工程可行性：

1. **纯 TS/Bun 路径**（`@huggingface/transformers` / `onnxruntime-node` / 本地 OpenAI 兼容或 Ollama embedding 接口）：在 Bun `1.4.2`（macOS arm64）下能否真正拿到长上下文最后一层的 token hidden states 与精确字符-token offset 映射以执行 Late Chunking？有哪些真实阻塞或算子/量化限制？
2. **跨进程插件边车路径**（TS 探头插件通过轻量 `stdio JSON-RPC` 或按需拉起的本地 Python 推理边车调用 `transformers`/`torch`）：冷启动耗时、协议复杂度、离线降级方式以及与 MSc HCI 队友（Python 侧做 NLP 部件消融）的协作体验如何？
3. 结合一手文档、包源码与实测证据，给出面向 `reactor-core` 慢轨探头插件协议的推荐接入边界与退化策略报告，为下游 [TS 内核对接 NLP 探头与 HCI 队友协作边界](./WF-06-ts-nlp-probe-and-team-boundary.md) 提供硬依据。
