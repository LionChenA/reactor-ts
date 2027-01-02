# `reactor-ts` Documentation Architecture & Live Index

> Language: **English** | [简体中文](./zh-CN/README.md)

> **Scope**: This directory contains the foundational premises, technical research, microkernel and M1 engineering specifications, open research questions, and execution records for `reactor-ts` (a state-machine linter for natural-language programming).
> **Self-Hosting Status**: All canonical English documents in `docs/` with `reactor: true` are self-governed by `@reactor/cli` (`reactor`) under [`S-02`](./specs/S-02-m1-demo-linter-and-ledger-spec.md) against `.reactor/ledger.toml` (1:1 Simplified Chinese mirrors live under [`docs/zh-CN/`](./zh-CN/README.md) with `reactor: false`); open research questions on link ergonomics, graph sparsity, and decentralized plugin configuration are tracked in [`Q-03`](./questions/Q-03-link-ergonomics-density-and-plugin-config.md).

## 1. Conceptual & Evolutionary Topology

```text
[Premises docs/premises/ · P-01..P-08 (phase: stone)]
  ├─ Context & Pain : P-01 Day-0 human-agent co-evolution ── P-02 Four drift, friction & cascade pain points
  ├─ North Star     : P-03 State-machine linter (Layer A Object / Layer B Evolution / Layer C Lifecycle + self-reference)
  ├─ Stance & Bounds: P-04 Minimal core & unidirectional edges ── P-05 Git-native stateless CLI ── P-06 Day-0 & fast/slow bounds
  └─ State & Index  : P-07 (subkind: model) Coupled dual-state machine, (H_doc, H_code) waterlines & Option-3 closure
                       └──► P-08 Four correspondence modes, L0–L4 spectrum, single-line ^slug-id blocks & plugin seams
        │
        ├──► [Research & Specifications docs/research/ & docs/specs/ (phase: stone)]
        │      ├─ R-01 Cordis v4 capability bounds & Bun 1.4.2 compatibility benchmarks (phase: stone)
        │      ├─ R-02 Plugin-driven microkernel paradigm & Core/Plugin design guide (phase: stone)
        │      ├─ R-03 Internalized V1.2 light frontmatter, single-line block & TOON v4.4 contracts (phase: stone)
        │      ├─ R-04 Legacy agent-reactor migration inventory, Core/Builtins/External placement & audit conclusions (phase: stone)
        │      ├─ S-01 @reactor/core microkernel spec (4 pure primitives + symmetric 3-stage pipeline, anchors core/*)
        │      ├─ S-02 M1 light frontmatter, dual-hash ledger, single-line block citation & 5-command CLI (anchors builtins/* & cli/*)
        │      └─ GLOSSARY.md Core vocabulary & zero-bloat premise mapping (ungoverned reference)
        │
        ├──► [Roadmap & Execution Issues docs/issues/]
        │      ├─ I-01 Ratified roadmap: M1 Demo 4-step closure loop, M1–M4 milestones & Core/Builtins/External placement table
        │      ├─ I-02 Legacy git-reactor hardcoded ontology limits & plugin-layer resolution record (state: done)
        │      └─ I-03 M1 phased implementation, context-isolated Subagent review & Wave 4 self-hosting cutover record (state: done)
        │
        └──► [Open Research Questions docs/questions/ (kept open pending empirical validation)]
               ├─ Q-01 Macro-sparse × locally-dense dual-layer graphs, local density gating & code as over-specified restatement (M2/M3)
               ├─ Q-02 Preventing friction explosion & cascade avalanches: early cutoff, Rule operators & formal verification (M4)
               └─ Q-03 Traceability link syntax/token overhead, directed graph sparsity lifecycle & decentralized plugin config (M2–M3)
```

## 2. Layered Document Directory

### 2.1 Premises (`docs/premises/`)
- [`P-01-context.md`](./premises/P-01-context.md): Single-repository Day-0 co-evolution context and lessons from two predecessor prototypes.
- [`P-02-pain.md`](./premises/P-02-pain.md): Cross-layer drift, transient session context loss, intra-doc graph entropy, and friction-vs-avalanche tension.
- [`P-03-rq.md`](./premises/P-03-rq.md): **North Star definition** (state-machine linter for natural-language programming, three isomorphic layers A/B/C, and self-reference).
- [`P-04-philosophy.md`](./premises/P-04-philosophy.md): Minimal core before plugins, unidirectional declarations with bidirectional queries, open `.md` intake, and reminder-only core.
- [`P-05-preference.md`](./premises/P-05-preference.md): Git-native stateless CLI, human/agent hot-cold division of labor, and orthogonal seams over raw line-count golf.
- [`P-06-constraint.md`](./premises/P-06-constraint.md): Prose links vs. external `.reactor/` hashes, `<1s` zero-ML fast-track isolation, Day-0 scope, Bun/TS boundary, and epistemic honesty.
- [`P-07-state-index-model.md`](./premises/P-07-state-index-model.md): Coupled dual-layer state machine (`subkind: model`), relation ownership, `(base_doc, base_code)` tracking, and Option-3 event-boundary closure.
- [`P-08-index-spectrum-block-and-evolution.md`](./premises/P-08-index-spectrum-block-and-evolution.md): Four correspondence modes, L0–L4 representation spectrum, single-line `^slug-id` addressing, five default relations, and three plugin seams.

### 2.2 Research & Core Specifications (`docs/research/` & `docs/specs/`)
- [`R-01-cordis-v4-bun-compatibility.md`](./research/R-01-cordis-v4-bun-compatibility.md): `cordis@4.0.0-rc.14` runtime footprint, three v4 sharp edges, and Bun single-file compilation benchmarks.
- [`R-02-plugin-driven-microkernel-paradigm.md`](./research/R-02-plugin-driven-microkernel-paradigm.md): Service / Stage / Preset plugin roles, anti-patterns, and dependency-firewall discipline.
- [`R-03-v12-light-header-and-toon-contracts.md`](./research/R-03-v12-light-header-and-toon-contracts.md): Internalized V1.2 dual-mode CLI, TOON v4.4 homogeneous scalar tables, light frontmatter, and single-line digest contracts.
- [`R-04-legacy-agent-reactor-migration-inventory.md`](./research/R-04-legacy-agent-reactor-migration-inventory.md): Full migration inventory of legacy `agent-reactor` (`D-00..D-07`, `R-01..R-11`), Core/Builtins/External placement table, and `v0.1.0` audit conclusions.
- [`S-01-reactor-core-microkernel.md`](./specs/S-01-reactor-core-microkernel.md): Frozen `@reactor/core` architecture contract (`Node / Location / Edge / Diagnostic` primitives and `Snapshot / RunInput / RunResult` pipeline).
- [`S-02-m1-demo-linter-and-ledger-spec.md`](./specs/S-02-m1-demo-linter-and-ledger-spec.md): Implemented M1 engineering specification (light frontmatter, `.reactor/ledger.toml` four-quadrant engine, Paired Anchor Diff + Subagent audit, and 5-command CLI).
- [`GLOSSARY.md`](./GLOSSARY.md): Microkernel shared vocabulary and mapping from `P-01..P-08` concepts to the four core primitives.

### 2.3 Roadmap & Execution Issues (`docs/issues/`)
- [`I-01-demo-mvp-and-evolution-roadmap.md`](./issues/I-01-demo-mvp-and-evolution-roadmap.md): M1 Demo closure loop, M1–M4 evolution roadmap, and Core × Builtins × External plugin placement table.
- [`I-02-git-reactor-ontology-limits.md`](./issues/I-02-git-reactor-ontology-limits.md): Resolution of legacy V1.2 hardcoded `subkind` and root-outbound restrictions (`state: done`).
- [`I-03-m1-execution-and-cutover-plan.md`](./issues/I-03-m1-execution-and-cutover-plan.md): M1 Wave 0–Wave 4 execution plan, Subagent audit gates, 6-scenario E2E suite, and self-hosting cutover record (`state: done`).

### 2.4 Open Guiding Research Questions (`docs/questions/`)
- [`Q-01-dual-density-lifecycle-and-code-as-restatement.md`](./questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md): Macro-sparse × locally-dense dual-layer graphs, local density gating, and exported AST contract boundaries (3 open questions).
- [`Q-02-anti-friction-cascade-cutoff-and-rule-operators.md`](./questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md): Early cutoff, reusable `Rule` operators, and `Lean` formal verification boundaries (4 open questions).
- [`Q-03-link-ergonomics-density-and-plugin-config.md`](./questions/Q-03-link-ergonomics-density-and-plugin-config.md): Traceability link syntax/token overhead, directed graph sparsity lifecycle, and decentralized plugin configuration (3 open questions + resolved M1 review log).

## 3. License

All documentation under `docs/` (including Simplified Chinese mirrors under `docs/zh-CN/`) is licensed under the [Creative Commons Attribution 4.0 International (`CC-BY-4.0`)](./LICENSE) license. Source code, examples, and configuration outside `docs/` are licensed under the [MIT License](../LICENSE).
