---
reactor: true
kind: issue
subkind: plan
state: open
phase: exploring
---
# I-01 · Ratified Roadmap: M1 Demo Minimal Closure Loop & M1–M4 Evolution Plan

> Language: **English** | [简体中文](../zh-CN/issues/I-01-demo-mvp-and-evolution-roadmap.md)

> **Scope**: Ratified on 2026-12-13 to establish the **M1 Demo Minimal Viable Closure Loop** and the **M1–M4 Phased Evolution Plan** for `reactor-ts` (with M1 execution and cutover tracked in `I-03`). ^7e4a90
> Upstream Basis: [basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[Q-01-dual-density-lifecycle-and-code-as-restatement#^5a1d70]]] · [basis:: [[Q-02-anti-friction-cascade-cutoff-and-rule-operators#^6c8f13]]]

## 1. Locked Architectural & Scope Premises

- **Frozen Kernel Baseline**: `@reactor/core` (`S-01` thin façade over `cordis@4.0.0-rc.14`, immutable `Snapshot`, and `filter → extract → analyze` read-only pipeline) remains frozen across M1–M4; all capabilities mount as plugins or outer CLI/Harness adapters.

- **Day-0 Co-Evolution Boundary**: Targets single-repository workflows adopting `reactor` from Day 0; legacy cold-start backfilling and cross-repository federation stay out of scope.

- **Strict Fast-Track / Slow-Track Isolation**: The M1 mainline runs 100% on the deterministic fast track (pure TypeScript, zero ML models, zero network, `<1s`), deferring slow-track semantic probes and formal verification to optional plugins in later milestones.

## 2. M1 Demo Minimal Closure Loop (Deterministic Fast-Track MVP)

### 2.1 Four-Step Observable Workflow

1. **Problem Entry (Open)**: Start from a governed `issue`, an inline `- [ ]` task (`plans` targeting code), or an explicit session objective.

2. **Graph Navigation & In-Flight Freedom**: Query any code URI or `Doc#^slug-id` via `inspect` to surface inbound/outbound `basis`, `anchors`, and `plans` edges; during unstaged `worktree` edits, bare `check` stays non-blocking (`exit 0`).

3. **Event-Boundary Closure Gate (Option 3)**: On `- [ ] → - [x]` or `state → done` Git Diff transitions, `--staged`, or `--close`, deterministically enforce: (a) completed `plans` convert into `anchors` or resolve; (b) `Doc#^slug-id ↔ code` pairs reconcile via Paired Anchor Diff review with **0% false positives on neighboring unanchored line edits**; and (c) upstream `basis` edits damp staleness strictly to 1 hop.

4. **Dual-Tree Waterline Advance (`sync`)**: After isolated review passes, advance `(base_doc_tree, base_code_tree)` and per-edge digests in `.reactor/ledger.toml`.

### 2.2 Five Orthogonal M1 Engineering Building Blocks

| Component | Minimum Deliverable | Grounding |
| :--- | :--- | :--- |
| **1. Relation Registry & Extractors** | Five default relations (`basis / anchors / plans / supersedes / mentions`), Obsidian-compatible inline fields (`[basis:: [[Note#^slug-id]]]`, `[anchors:: [file.ts](path)]`), single-line `^slug-id` digests, and comment-aware `TODO(Doc#^slug-id)` scanning | `P-08` §§3–5 |
| **2. External Dual-Hash Ledger** | Deterministic `.reactor/ledger.toml` storing `(base_doc_tree, base_code_tree)` waterlines and block/edge digests with zero hash pollution inside `.md` files | `P-06`, `P-07` §4 |
| **3. Option-3 Closure Analyzer** | Separates `in-flight` worktree checks from `close` mode (`--staged` / `--close` / Diff transitions), enforcing acyclicity, monotonicity, 1-hop `stale`, and four-quadrant drift | `P-07` §4 |
| **4. Bidirectional Query & Renderers** | Reverse-indexed `inspect` queries and dual-mode `human` / `toon` (`REACTOR_AGENT=1`) / `json` renderers | `P-04`, `P-05` |
| **5. Agent Harness Protocol** | Shipped `SKILL.md` operational protocol mandating context-isolated Reviewer Subagent audit on Paired Anchor Diffs before `reactor sync` | `P-07` §§3–4 |

## 3. Phased Evolution Roadmap (M1 → M4)

| Milestone | Core Theme | Key Capabilities (All Layered as Optional Plugins / Outer Commands) | Falsifiable Exit Criterion |
| :--- | :--- | :--- | :--- |
| **M1 · Demo Closure & Self-Hosting** | Deterministic fast-track state-machine linter & CLI cutover | §2 five components + `I-03` Wave 0–Wave 4 delivery and self-hosting migration | Clean-room Day-0 E2E suite passes and `reactor-ts` self-hosts `docs/` with legacy `git-reactor` retired |
| **M2 · Low-Friction Assist & Contract Shell** | Authoring ergonomics & benign-refactor noise reduction | (1) Out-of-pipeline write helpers (`^slug-id` auto-promotion and `relink` on split/rename); (2) exported-symbol AST contract extractor (`Q-01`) | Zero manual link fixing on doc split/rename; private internal code refactors cause zero `code → doc` false positives |
| **M3 · Graph Semantic & Topological Maintenance** | Slow-track `doc ↔ doc` organization linting | Re-integrate `probe-late-chunking` with local density gating (`Q-01`), near-duplicate detection, and orphan bridge suggestions (`radar / garden`) | Low-false-positive detection of unlinked semantic coupling across dozens of evolving docs while staying `exit 0` |
| **M4 · Declarative Rule Engine & Formal Verification** | Reusable `Rule` operators & top-of-spectrum `Lean` verification | (1) Declarative `Rule` operator plugin (`signature_cutoff`, `bounded_cascade`, `phase_monotonicity`); (2) offline `Lean 4` / model-checker meta-rule deadlock proofs and `doc ↔ formal ↔ code` verification (`Q-02`) | Machine-checked deadlock freedom on rule sets and end-to-end `doc ↔ formal ↔ code` triad on core invariants |

### 3.1 Core × Builtins × External Plugins Inventory & M1–M4 Placement Table

> **Packaging Rule**: Lightweight pure-TS capabilities live in `@reactor/builtins`; heavy dependencies, language parsers, or heterogeneous runtimes (Python / compiler APIs / theorem provers) live in standalone `packages/<name>` packages; `@reactor/core` stays 100% platform-free and plugins never import `"cordis"` directly.

| Layer / Stage | Package & Path | Units / Planned Capabilities & Boundary Rationale | Current Status / Placement |
| :--- | :--- | :--- | :--- |
| **Core Microkernel** | `@reactor/core` (`packages/core`) | `0` domain plugins; 4 primitives (`Node/Location/Edge/Diagnostic`), `Snapshot/RunInput/RunResult`, `createReactor/definePlugin`, 3-stage pipeline (pins `cordis@4.0.0-rc.14`) | **Frozen in M1** (zero changes across M1–M4) |
| **M1 Active Builtins** | `@reactor/builtins` (`packages/builtins`) | **10 active plugins** in `useM1Preset`: `input-{fs,git}`, `service-{doc,graph,ledger}`, `filter-whitelist`, `extract-{relations,code-todos}`, `analyze-closure`, `render-m1` | **Active in M1** |
| **M1 Transitional Builtins** | `@reactor/builtins` (`packages/builtins`) | **2 unmounted transitional plugins**: `extract-doc-links` (retained for early extractor unit tests) and `render-basic` | **Transitional** (legacy V0 plugins removed) |
| **Experimental Branch** | `@reactor/probe-late-chunking` (`feat/probe-late-chunking`) | Slow-track semantic probe prototype (Python sidecar over `Services.graph`); **parked on dedicated branch and excluded from `v0.1.0` `main`** to keep `main` pure TypeScript | **Branch-Preserved** (re-enters in M3 after M2 plugin config) |
| **M1 Thin CLI** | `@reactor/cli` (`packages/cli`) | `init / status / inspect / check / sync` 5 commands + inline `cli-inspector` helper mapping exit codes `0/1/2/3` | **Active in M1** |
| **M2 Config & Write Assist** | `@reactor/builtins` + `@reactor/cli` | `[plugins.<name>]` decentralized config namespaces, `^slug-id` auto-insertion, and `relink` refactoring (pure TS) | **Planned (M2 / `Q-03`)** |
| **M2 Dual-Layer Graph** | `@reactor/builtins` (`extract-relations` / `service-graph`) | Distinguish `G_contract` vs `G_ref` via existing `Edge.meta` **without expanding `@reactor/core` primitives** | **Planned (GitHub Issue #5 / `Q-01`)** |
| **M2 AST Contract Shell** | Standalone `packages/ast-contract` | Exported-symbol AST signature filtering (`signature_cutoff`); isolated in its own package if pulling TS Compiler API or Tree-sitter | **Planned (GitHub Issue #5 / `Q-01` / `Q-02`)** |
| **Empirical & Ops Tooling** | `@reactor/builtins` + outer scripts | Multi-branch `ledger.toml` merge recovery in `builtins`/CLI; Git-replay graph metrics and `reactor doctor` outside core pipeline | **Planned (GitHub Issue #10)** |
| **M3 Slow-Track Maintenance** | Standalone `@reactor/probe-late-chunking` + CLI | Z-score convex fusion + local density gating + pinned Python `pyproject.toml / uv.lock` for advisory `radar / garden` (`exit 0`) | **Planned (GitHub Issue #4 / M3 / `Q-01`)** |
| **M4 Rules & Formalization** | `@reactor/builtins` + `packages/formal-lean` | Declarative `Rule` engine (`analyze-rules`) in `builtins`; offline `Lean 4` / model-checker verification strictly externalized | **Planned (M4 / `Q-02`)** |

## 4. Ratified Boundary Decisions (2026-12-13)

- **Ratified (`I01-DEMO-TESTBED`, `I01-RUST-TS-HANDOFF`, `I01-INLINE-LINK-SYNTAX`)**: M1 validates first on clean-room Day-0 fixtures and then self-hosts `reactor-ts`, retiring legacy `git-reactor` under `I-03` while adopting Obsidian-compatible `[rel:: ...]` + standard Markdown inline link syntax with extensible extractor seams.
