---
reactor: true
kind: question
subkind: guiding
phase: exploring
---
# Q-01 · Macro-Sparse × Locally-Dense Dual-Layer Graphs & Code as Over-Specified Restatement

> Language: **English** | [简体中文](../zh-CN/questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md)

> **Scope & Stage Boundary**: Consolidates three long-term architectural insights and open empirical questions formulated on 2026-11-30 to guide `reactor-ts` evolution beyond the early proof-of-concept baseline, keeping dynamic lifecycle gating and AST contract extraction out of M1 baseline source code under `P-04` (`phase: exploring`). ^5a1d70
> Upstream Basis: [basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-04-philosophy#^b4e201]]]

## 1. Empirical Motivation

Early benchmark measurements on public specification corpora surfaced four contrasting observations:

- On a sparse `Python PEPs` metadata subgraph (`132` docs, `51` connected components, `44` `Requires / Replaces / Superseded-By` edges, mean out-degree `0.33`), pure long-context vector retrieval (`Late Chunking Vector-Only`: `MRR = 0.6582`, `MacroRecall@10 = 0.9487`, `FPR = 0.0223`) outperformed static graph-penalized fusion (`Late × Graph`: `MRR = 0.6344`, `MacroRecall@10 = 0.8910`, `FPR = 0.0330`).

- Conversely, on a dense specification DAG (`38` specs, `158` edges, mean out-degree `4.16`), adding graph topological filtering lifted `MRR` from `0.3230` to `0.7143` and cut false-positive rate by `78.9%` relative to BM25.

- Across the full active `python/peps` corpus (`670` active specs out of `752`), global density remains macro-sparse (`0.0038`, giant component `651`) while topical clusters are locally dense — e.g., `Packaging` (`93` docs, mean out-degree `3.13`, transitivity `0.2455`), `Typing` (`46` docs, mean out-degree `2.61`, transitivity `0.2672`), and `Standards Track 4-core` (`77` docs, mean out-degree `3.30`, transitivity `0.4022`).

- On the cross-modal (`Doc ↔ State`) `ArDoCo` traceability benchmark, deterministic path matching scored `0.0000`, `BM25` macro-F1 reached `0.0854`, and `Late Chunking` reached `F1 = 0.1345` (`MRR = 0.2054`); meanwhile `ContractNLI` cosine probes (`ROC-AUC = 0.5990 / 0.6289`) confirmed bi-encoders cannot detect logical polarity or exception contradictions.

## 2. Three Core Modeling Insights

### Insight 1: Evolving Knowledge Graphs Are Macro-Sparse yet Locally Dense

- **Core Finding**: Real specification and Zettelkasten networks form **core-periphery and community-cluster topologies** — dense around actively evolving domain concepts and sparse across inter-topic bridges and early drafts.

- **Architectural Inference**: Governance and retrieval plugins must handle both sparse and dense local regimes simultaneously; static global graph penalties tuned for one density regime fail in the other.

- **Rejected Fallacy**: Bottom-up emergence without external linting does not self-heal; under multi-session AI-assisted authoring it steadily accumulates unlinked near-duplicates and implicit coupling.

### Insight 2: Two Coexisting Semantic Graph Layers (`G_contract` × `G_ref`) Across Four Lifecycle Stages

- **Dual Projection over One Node Set $V$**:
  - **Sparse Contract Graph (`G_contract`)**: Acyclic directed dependencies where upstream edits can invalidate downstream premises (`basis`, `anchors`, or metadata `Requires / Replaces / Superseded-By`).
  - **Dense Reference Graph (`G_ref`)**: Conceptual cross-references, background citations, and associative `mentions` links (`[[WikiLink]]`, `:pep:`) that aid navigation and intra-cluster retrieval denoising without triggering blocking gates.

- **Static Layering × Runtime Local Detection**:
  1. **Static Modeling Layer**: Strictly separate strong contract edges from weak reference edges by relation type.
  2. **Runtime Observation Layer**: Instead of relying on global density, inspect local neighborhood features (node degree, shared connected component, local transitivity / common neighbors) to distinguish locally sparse vs. locally dense regimes.

- **Orthogonal Responsibilities**:
  - **Sparse Layer / Locally Sparse Regime**: `G_contract` drives deterministic impact propagation via transpose (`G → G^T`) and low-noise co-change triggers; semantic retrieval focuses on **high-recall cross-cluster discovery** without ancestor-overlap graph penalties.
  - **Dense Layer / Locally Dense Regime**: `G_ref` never upgrades to blocking sync gates (preventing alert fatigue); instead it supports community navigation and acts as a topological denoising signal (`+Graph`) to suppress high-frequency lexical false positives.

- **Four-Stage Lifecycle Guardrails**:

```text
Stage 1 · Exploration (Naturally Sparse)
  Rule: Zero mandatory link gates; periodic long-context retrieval surfaces unlinked similar islands.
Stage 2 · Convergence (Locally Dense → Dual-Layer Split)
  Rule: Keep G_contract sparse and acyclic (DAG); allow local density in non-blocking G_ref while flagging unlinked near-duplicates.
Stage 3 · Implementation (Code Connected as Restatement)
  Rule: Anchor Doc ↔ Code sparsely at stable module/interface boundaries only; never use bi-encoder cosine as a contradiction judge.
Stage 4 · Archival (Monotonic Supersession)
  Rule: Retired specs retain historical links only, cannot be depended on by active contracts, and leave active retrieval pools.
```

### Insight 3: Code Is an Unambiguous, Over-Specified Restatement of an Operational Subset of Docs

- **Formalization Spectrum Asymmetry**: Prose specifications and executable code sit at different points along a formalization spectrum without being equivalent:
  - **Doc-Exclusive Content**: Intent, domain constraints, rejected designs, and what constitutes expected behavior versus a bug.
  - **Code-Exclusive Content (Over-Specification)**: Memory layout, caching, private helpers, formatting, and low-level control flow deliberately abstracted out of prose.

- **Architectural Consequences**: (1) `@reactor/core` models `Doc ↔ Doc` and `Doc ↔ State` isomorphically via `Node / Location / Edge`; (2) `Doc ↔ Code` anchors must target stable contract shells while leaving dense internal call graphs to compilers; and (3) over-specification explains both cross-modal lexical dilution on `ArDoCo` and benign internal-refactor false positives under whole-file Git co-change checks.

## 3. Restraint Boundary & Reversible Plugin Path

- **M1 Restraint**: None of these insights alter the frozen `@reactor/core` substrate or introduce dynamic lifecycle state machines, local density gating, or AST parsers into M1 baseline code; every future mechanism lands as an optional, cleanly removable plugin.

## 4. Open Empirical Questions (Post-M1)

- [?Q01-LOCAL-DENSITY-GATING: Can conditioning graph topological penalties on local node degree or component transitivity preserve false-positive reduction in dense clusters without hurting ranking on sparse subgraphs?]
- [?Q01-DUAL-LAYER-EDGE-SCHEMA: How should plugins distinguish strong contract edges (G_contract) from weak reference edges (G_ref) via existing Edge metadata without expanding @reactor/core primitives?]
- [?Q01-AST-CONTRACT-BOUNDARY: In Doc ↔ Code co-change checks, how much does exported-symbol AST signature filtering reduce benign internal-refactor false positives without missing true contract changes?]
