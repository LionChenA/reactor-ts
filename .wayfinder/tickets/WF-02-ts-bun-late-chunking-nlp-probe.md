---
id: WF-02
title: TS/Bun 对接 Late Chunking NLP 探头的可行性调研
parent: ../MAP.md
label: wayfinder:research
status: closed
assignee: wf02-ts-bun-nlp-research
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

## Resolution

- **研究报告指针**：本地分支 `research/ts-bun-late-chunking-nlp`（commit `521c543fcb27c658c583467ab056e248f7421d80`，未合并至 `main`）→ `research/ts-bun-late-chunking-nlp.md`（查看命令：`git show research/ts-bun-late-chunking-nlp:research/ts-bun-late-chunking-nlp.md`）。
- **核心结论（Bun `1.4.2` + Python `3.12.9` / Apple M1 一手文档核查 + 实测）**：
  1. **推荐主路径（Path 2 · Python stdio NDJSON JSON-RPC 边车）**：实测协议往返 p50 `14µs`（小负载）/ `0.29ms`（64KB），spawn 到首响应 `26.3ms`；`import torch+transformers` 热载 `1.8–2.2s` 一次性开销由 `radar` 单次会话持久 worker 批处理摊销；协议契约 `probe.lateChunk(text, char_spans) → span embeddings + token_range`，缺失 Python/venv/权重均静默降级为 advisory skip（`exit 0`），零污染确定性快轨，且完美适配 MSc HCI 队友在 Python 侧做 NLP 消融。
  2. **升级路径（Path 1 · 纯 TS/Bun ONNX，非 V1 主路径）**：Bun `1.4.2` 实测可加载 `onnxruntime-node` N-API（CoreML 可用、WASM 不支持）跑通 `AutoModel → last_hidden_state → span mean pooling → L2`；但 `@huggingface/transformers` v3/v4 均缺 token-level offsets，须外接 `tokenizers@0.23.2` Rust N-API 绑定；生产模型 int8 权重 153–542MB 且推理吞吐偏重，保留为未来可替换后端。
  3. **否定路径（标准 OpenAI 兼容 embedding HTTP API）**：Ollama `/api/embed*` 与 llama.cpp `/v1/embeddings` 官方文档证实只返回预池化 chunk 向量，规范层面无法执行真 token-level Late Chunking（仅 llama.cpp 非 OAI 端点 `POST /embeddings` + `--pooling none` 可作备选，但存在 tokenizer 对齐风险）。
  4. **模型筛选修正**：`nomic-embed-text-v1.5` ONNX 缺 RoPE scaling 实际 2048 封顶已淘汰；推荐首选序为 `jina-v2-zh` → `mGTE` → `bge-m3`。
- **一手来源**：`https://arxiv.org/abs/2409.04701`、`https://aclanthology.org/2025.emnlp-main.1150/`、`https://raw.githubusercontent.com/ggml-org/llama.cpp/master/tools/server/README.md`、`https://raw.githubusercontent.com/ollama/ollama/main/docs/api.md`、`https://www.npmjs.com/package/tokenizers`、`https://discuss.huggingface.co/t/transformers-js-need-for-token-to-char-mapping/171412`、`https://huggingface.co/nomic-ai/nomic-embed-text-v1.5/discussions/61`。
