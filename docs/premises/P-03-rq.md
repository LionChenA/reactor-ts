---
reactor: true
kind: premise
subkind: rq
phase: stone
---
# P-03 · North Star & Core Research Question

> Language: **English** | [简体中文](../zh-CN/premises/P-03-rq.md)

## North Star (Ratified 2026-12-13)

- `reactor-ts` is a **state-machine linter for natural-language programming** — a linter that detects and surfaces poor organization, missing traceability links, and evolutionary drift in natural-language documents rather than acting as a deterministic compiler. ^a3f109
  Natural language is too expressive and underspecified to be deterministically compiled like a formal programming language.
  Natural-language programs (documentation suites) exhibit three recurring pathologies: weak internal structure, missing cross-links, and evolutionary drift.

- `reactor` maintains two distinct relation families that require fundamentally different mechanisms.
  Document ↔ code relations rely on write-time capture while unified session context is still alive (see `P-07` §3).
  Document ↔ document relations draw on Zettelkasten hypertext topology, information retrieval (NLP), and network science.
  Code ↔ code relations belong to compilers, typecheckers, and language servers outside this project's scope.

- **Future Development Paradigm Assumption**: Future software developers interact primarily through natural language.
  The `doc` corpus represents the human-readable **Intentional State**, which humans and Agents iteratively refine and refactor through **Sessions**.
  Guided by the current `doc` state and session dialogue, Agents update both `doc` and `code` in tandem.

- **Isomorphic Multi-Layer State Machine**: Natural-language programming centers on constructing and evolving a state machine while maintaining valid transitions.
  Rather than a single metaphor, three state-machine readings coexist isomorphically over the same `doc` graph, and `reactor-ts` lints transition consistency across all three without executing transitions itself:

| Layer Reading | What the State Machine Models | State & Transition Carrier | What `reactor` Lints |
| :--- | :--- | :--- | :--- |
| **A · Target System Behavior (Object Layer)** | Domain and runtime states and transition rules of the software being built | `doc` specifies states and transitions in prose; `code` implements them | Internal completeness and consistency (missing states, missing transitions, mutually exclusive transition conflicts), plus correspondence between documented contracts and code |
| **B · Repository Evolution (Evolution Layer)** | Coupled `(doc_t, code_t)` evolution of the repository from one revision to the next (`P-07` §1) | Snapshots `(doc_t, code_t)` advanced by problem-driven sessions/commits across past, present, and future | Transition closure: whether finished `plans` convert into `anchors` or archive, code contract edits write back to `doc`, and retired nodes lose active dependents |
| **C · Node & Task Maturity (Lifecycle Layer)** | Crystallization and resolution of individual documents, blocks, and issue tickets | Document phases `chaos → exploring → stone → lattice / archived`; task states `open → in_progress → done / deferred` | Phase monotonicity and stagnation smells: stable contracts must not depend on `chaos/exploring` drafts or archived nodes; expose unclosed holes and long-stalled todos |

- **Self-Referential (Meta-Description) Unification**: When Layer A's target system is this repository's own documentation ontology and governance workflow, the state machine becomes **self-referential**.
  Because meta-rules are also stored as `.md` nodes, self-referential governance reuses the exact same graph primitives and linter checks while decoupling meta-rule change frequency from routine feature work (`P-07` §4).

## Core Question & Ratified Closures

- **Core Engineering & Research Question**: In a Day-0 co-evolving Git repository driven by human-agent dialogue, how can a minimal pluggable microkernel (`@reactor/core`) paired with on-demand block citations (`^slug-id`), external dual-tree waterlines `(base_doc, base_code)`, event-boundary closure gates, and non-blocking slow-track probes maintain dual-layer state-machine consistency with zero in-flight interruption?

- **Resolved (2026-12-13)**: Former hole `P03-MINIMAL-CORE` is closed by `S-01` — `@reactor/core` retains only `Node / Location / Edge / Diagnostic` and the symmetric `Snapshot / RunInput / RunResult` pipeline, delegating 100% of governance methodology to plugins.

- **Resolved (2026-12-13)**: Former hole `P03-STATE-MACHINE` is merged into the North Star above (coexisting Layers A, B, and C plus self-referential isomorphism).

- **Resolved (2026-12-13)**: Former hole `P03-EMPIRICAL-PROOF` is routed to `I-01`'s two M1 Demo testbeds (a clean-room Day-0 fixture E2E suite and `reactor-ts` self-hosting cutover).
