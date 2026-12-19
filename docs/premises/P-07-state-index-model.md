---
reactor: true
kind: premise
subkind: model
phase: stone
---
# P-07 · Coupled Dual-Layer State Machine, Index Role & Relation Ownership

> Language: **English** | [简体中文](../zh-CN/premises/P-07-state-index-model.md)

> **Scope**: Formalizes the domain model hypotheses ratified on 2026-12-12 and 2026-12-13, building on `P-03` to resolve the apparent tension between `State` and `Index`.
> Entries marked `[Fact]` cite verified evidence; entries marked `[Hypothesis]` record explicit domain-model assumptions ratified for the `v0.1.0` M1 baseline (`phase: stone`) and remain open to empirical falsification in M2–M4.
> Historical lineage: predecessor `agent-reactor` V1.2 notes `Q-09` (`State = Code`, `Index = .md`), `Q-12` (inline typed links and `^block-id`), `Q-02` (issue nodes), and `R-09` (Zettelkasten atomic addressing).

## 1. Core Model: Dual-Layer State Machine & Session-Driven Transitions

- **Resolving the Earlier Framing Conflict (2026-12-13)**: An early formulation inherited V1.2 `Q-09`'s evaluation shorthand that called code the sole `State` and documentation merely its `Index`.
  Under `P-03`'s premise that future developers work primarily in natural language, treating code as the sole primary state inverts authorship priority.

- `[Hypothesis H1]` A governed repository maintains two coupled state layers — **Natural-Language Intentional State** (`doc` corpus / index graph) and **Executable State** (`code` and configuration) — reconciled at event-closure boundaries via external dual-tree waterlines: ^4c19a0
  1. **Natural-Language Intentional State (`doc` corpus)**: Primary state authored and refactored by humans and Agents across object behavior, self-referential governance rules, and node lifecycles, functioning structurally as an **Index Graph** via typed multi-granularity links.
  2. **Executable State (`code` and configuration, mapped to `Node.kind: "state"` in `S-01`)**: Machine-executable, over-specified restatement (`Q-01` Insight 3) maintained by Agents against `doc` and verified objectively by compilers and test suites.

- **Temporal Division of Labor**: Executable `code` exists strictly in the present tense and cannot self-justify design rationale, rejected alternatives, or non-functional invariants.
  Natural-language `doc` spans past (superseded decisions and falsified trials), present (active contracts and meta-rules), and future (issues, todos, and roadmaps), grounding `P-08`'s four correspondence modes.

- `[Hypothesis H1b]` **A Session is a transient state-transition operator rather than a third persistent store**.
  Each transition consumes `(doc_t, code_t)` plus human-agent dialogue to produce `(doc_{t+1}, code_{t+1})`.
  Because natural language is underspecified, implementation often uncovers mid-session clarifications or course corrections; if those decisions mutate `code` without writing back to `doc` in the same transition, the dual-layer state machine drifts immediately upon session close.
  **Architectural Corollary**: This refinement requires zero changes to `@reactor/core`'s `S-01` primitives (`kind: "state"` serves strictly as a physical tag for non-doc anchored files) while clarifying that the linter checks closure and consistency across transitions.

## 2. Three Relation Families & Ownership Boundaries

| Relation | Typical Examples | Reliable Maintainer | `reactor` Responsibility |
| :--- | :--- | :--- | :--- |
| **code ↔ code** | Calls, types, module imports | Compiler, typechecker, LSP, test suite | Do not reimplement; optionally consume exported symbol signatures later to filter benign internal refactors (`Q-01`) |
| **code ↔ doc** | Spec restating a module, todo targeting a function | The human or Agent author at write time | Provide low-friction write-time anchor syntax and enforce deterministic Git co-change checks afterward |
| **doc ↔ doc** | Basis dependency, citation, supersession, mention | Unidirectional author link transposed by tooling | Transpose outgoing links into bidirectional queries, check broken links/cycles, and surface non-blocking semantic coupling |

- Structurally, `doc ↔ doc` links mirror Zettelkasten hypertext networks.
  Luhmann distinguished hierarchical outlines, local cross-references, and cross-cluster bridges; flattening all links into untyped `[[WikiLink]]` references degrades large vaults into an undifferentiated hairball (V1.2 `R-09` §3), motivating typed relations in `P-08`.

## 3. Why `code ↔ doc` Links Must Be Captured at Write Time

- `[Fact]` Empirical baselines recorded in `Q-01` on `ArDoCo`: deterministic path matching scores `F1 = 0.0000`, `BM25` macro-F1 reaches `0.0854`, and `Late Chunking` reaches `0.1345` (`MRR = 0.2054`), far below intra-modal `doc ↔ doc` retrieval.
  On `ContractNLI`, bi-encoder cosine probes score `ROC-AUC = 0.5990 / 0.6289`, confirming that embedding cosine similarity cannot adjudicate logical negation or exception clauses.

- `[Hypothesis H2]` Once a cross-modal (`doc ↔ code`) link goes unrecorded at write time, lightweight post-hoc NLP cannot recover it at gating precision without severe alarm fatigue.
  The empirical results above support this claim but cover a single benchmark and are not yet conclusive.

- `[Hypothesis H3]` Unified cross-modal context exists reliably only during the active human-agent session executing the transition, when intent, `doc` slice, and `code` diff coexist in working context.

- **Corollary 1**: Reliable `code ↔ doc` anchors must be captured as a write-time byproduct while session context is still alive, then maintained deterministically by Git co-change checks.

- **Corollary 2**: Semantic retrieval should target intra-modal `doc ↔ doc` link discovery and near-duplicate detection rather than post-hoc `code ↔ doc` archaeology.

## 4. Problem-Driven Transitions, Dual-Tree Digests & Event-Boundary Closure

- **Day-0 Co-Evolution & Dual-Tree Waterlines (Ratified 2026-12-13)**: Assuming `reactor` is present from Day 0 (`P-06`), the external ledger records `(base_doc, base_code)` waterlines alongside per-edge digests so comparing current `(H_doc, H_code)` deterministically classifies steady alignment, `doc` ahead, `code` ahead, and concurrent modification without ML models.

- **Problem-Driven Entry & Phase Routing (Baseline C)**: Non-trivial transitions start from an explicit `issue` or inline `- [ ]` task (`plans`); same-session micro-fixes closed in place act as implicit session-level micro-tickets (avoiding bureaucratic ticket overhead), while cross-session leftovers must be persisted.
  Exploration (`chaos/exploring`) permits free `code`-first iteration, `stone/lattice` slices enforce strict contract synchronization, and self-referential meta-rules evolve at a separate cadence from routine feature work.

- **Three-Way Event-Boundary Synchronization Table**: Synchronization binds to **problem-closure boundaries** (`code ↔ doc`) and **structural/phase transitions** (`doc ↔ doc`) rather than wall-clock schedules:

| Direction | Event-Boundary Trigger | Closure Requirement & Linter Action |
| :--- | :--- | :--- |
| **doc → code** | (1) Opening an `issue` / `todo` (`plans`) targeting code; (2) Editing an anchored `doc` contract block | Non-blocking navigation state in-flight (`H_doc` ahead); before closing, either update the target `code` or record an explicit `plans` task |
| **code → doc** | (1) Modifying exported/anchored code contracts; (2) Implementation falsifying a `doc` design; (3) Flipping `todo/issue` to `done` | Non-blocking during in-flight `worktree` edits; at closure, update the `doc` statement, convert `plans` to `anchors`, and advance `(base_doc, base_code)` |
| **doc → doc** | (1) Editing an upstream `basis` block; (2) Preparing `stone` promotion or slow-track graph maintenance | Mark direct 1-hop `basis` dependents `stale` in `<1s` (close 1-hop, flag 2-hop and beyond `stale/todo` to damp multi-hop avalanches); run slow-track duplicate/orphan maintenance asynchronously |

- **Stateless CLI Closure Detection (Option 3)**: Bare `check` on an unstaged `worktree` defaults to non-blocking `in-flight` mode (`exit 0`), whereas `--staged`, `--close`, or Git Diff `- [ ] → - [x]` / `state → done` flips activate `close` mode (`S-02` §4).
  Explicit `--close` backs up the Agent Harness (Skill / Turn-end Hook / Git Hook) to catch direct contract code edits made without opening a `todo` first.

- **Storage Split**: Human-readable semantic edges live inline inside `.md` prose, while machine waterlines `(base_doc, base_code)` and single-line digests live externally in `.reactor/ledger.toml`.

## 5. Rejected Directions & Ratified Closures

- **Rejected post-hoc NLP mining of `code ↔ doc` links as a primary path**: Low precision causes alarm fatigue (`P-02` #3).
- **Rejected fixed wall-clock reconciliation detached from session closure**: Waiting until after a session ends loses transient cross-modal context (§3 H3).
- **Rejected direct LLM execution of prose as a runtime**: Turns the Index into ephemeral prompts, sacrificing State determinism and Index auditability while overlapping existing Agent frameworks.
- **Rejected reimplementing `code ↔ code` static analysis inside `reactor`**: Compilers and typecheckers already solve it reliably; duplicating them violates `P-04`'s minimal-core principle.

- **Ratified Closures (2026-12-13)**: Former holes `P07-RUNTIME-DEFINITION`, `P07-TRANSITION-CLOSURE`, `P07-SYNC-TRIGGERS`, `P07-ANCHOR-STORE`, and `P07-CAPTURE-ENTRY` are all resolved and incorporated into §§1–5 above.
