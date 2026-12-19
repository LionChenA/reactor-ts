---
reactor: true
kind: question
subkind: guiding
phase: exploring
---
# Q-02 · Preventing Friction Explosion & Cascade Avalanches: Early Cutoff, Rule Operators & Formal Verification Boundaries

> Language: **English** | [简体中文](../zh-CN/questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md)

> **Scope & Stage Boundary**: Building on `P-03` (three-layer state machine), `P-07` (dual-tree waterlines and event-boundary closure), and `Q-01` (formalization spectrum), this document examines how to suppress maintenance friction while damping invalidation avalanches, positioning reusable `Rule` operators and `Lean` formal verification as long-term capabilities (`phase: exploring`, excluded from online M1 CLI runtime). ^6c8f13
> Historical lineage: predecessor `agent-reactor` V1.2 records `D-00`, `D-06`, `Q-06`, and `R-04` (read-only).
> Upstream Basis: [basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-04-philosophy#^b4e201]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]]

## 1. Core Tension: Friction Explosion vs. Cascade Avalanche

- **Friction Explosion**: Requiring ticket creation, full-graph re-verification, and formal proofs on every minor edit makes metadata upkeep costlier than engineering itself, incentivizing gate bypasses or superficial alarm-clearing (`P-02`).

- **Cascade Avalanche**: Once subgraphs become locally dense (`Q-01` Insight 1), undamped propagation of routine wording or internal code edits across transitive edges can flip dozens of downstream nodes into blocking errors in a single commit.

## 2. Lessons & Graph Mechanisms Drawn from Theorem Provers (`Lean` / `Mathlib`)

### 2.1 Rejecting Online Day-0 Prose Proving (Not Formal Verification Itself)

- `[Fact]` Predecessor V1.2 `D-00` and `R-04` retired online Day-0 `Lean 4` / `Bend 2` proving over raw prose because proof assistants lack native Git/FS I/O, LLM-synthesized proof scripts suffer high compile failure rates, and mis-formalized inequalities can yield false-green proofs — a rejection of premature online proving on volatile drafts rather than high-maturity formal verification.

### 2.2 Two Deterministic Algebraic Mechanisms Portable to TypeScript Plugins

1. **Statement-vs-Body Separation (`Early Cutoff` / Proof Irrelevance)**:
   - In `Lean` (`Mathlib`), downstream theorems depend solely on an upstream theorem's `Statement` signature rather than its opaque `Proof` body, halting invalidation at hop 0 whenever edits leave the `Statement` digest unchanged.
   - **Mapping to `reactor-ts`**: Exported code signatures (`Statement`) vs. private implementations (`Body`), and single-line `^slug-id` contract assertions (`Statement`) vs. surrounding prose derivations (`Body`), achieve zero-ML 0-hop early cutoff.

2. **Localized Obligation Damping (`sorry` / 1-Hop `stale` Buffering)**:
   - When an upstream `Statement` genuinely changes, `Lean` permits explicit `sorry` placeholders so local edits can close honestly while recording unresolved obligations in the dependency graph — isomorphic to `P-07` §4's **1-hop `stale` damping** that absorbs multi-hop shockwaves into bounded follow-up tasks.

### 2.3 Long-Term Roles for Formal Verification (`Lean` / Model Checkers)

1. **Top-of-Spectrum Crystallization (`doc ↔ formal ↔ code`)**: While 90% of Day-0 logic remains in prose and code, the critical 5%–10% of `stone/lattice` state-machine invariants (safety, conservation, unreachable hazard states) can gain optional formal spec nodes mounted as plugins without expanding `@reactor/core`.

2. **Cold-Path Meta-Verification of Governance Rules**: Because phase sets, relation types, and `(H_doc, H_code)` transitions form a small finite system, `Lean` (`decide / omega / aesop`) or model checkers (`Alloy / TLA+`) can prove offline that configured rule sets are deadlock-free and have bounded blocking radius.

3. **Agent-Mediated Asynchronous Translation**: At closure or phase-promotion checkpoints, Agents can derive candidate formal specs in the background and project counterexamples or unproved obligations back into plain-language `Diagnostic` records without requiring humans to write proof scripts on the hot path.

## 3. Candidate Reusable `Rule` Operator Plugin Vocabulary (M4)

| Candidate Operator | Problem Addressed | Input Signals (`S-01` Primitives + External Ledger) | Expected Behavior |
| :--- | :--- | :--- | :--- |
| **`signature_cutoff`** | False-positive cascades | Contract block/signature digest vs. whole-file digest | Propagate drift only when anchored `Statement` digests change; 0-hop cutoff on body edits |
| **`closure_ratchet`** | Mid-task interruption | `(H_doc, H_code)` waterlines + Option-3 closure trigger | Stay advisory (`exit 0`) in-flight; enforce bidirectional write-back only on `--staged`, `--close`, or task completion |
| **`bounded_cascade`** | Multi-hop invalidation storms | Directed hop distance on `G_contract` | Require review or task creation only on 1-hop `basis` dependents; damp `>= 2` hops |
| **`phase_monotonicity`** | Premature contract coupling | Source and target `phase` + `supersedes` edges | Block `stone/lattice` contracts from citing `chaos/exploring` drafts, `archived` docs, or superseded targets |

## 4. Open Research Questions

- [?Q02-STATEMENT-BODY-CUTOFF: How can Markdown documents and source files partition external contract statements from internal bodies at minimal annotation cost to power zero-ML signature_cutoff?]
- [?Q02-RULE-OPERATOR-VOCAB: How should the four state-machine operators above merge with V1.2 structural checks into a minimal orthogonal declarative rule vocabulary for an M4 plugin?]
- [?Q02-COLD-FORMAL-BACKEND: For offline meta-rule deadlock proofs and high-maturity invariant verification, should an external M4 plugin target Lean 4, a model checker (Alloy / TLA+), or both?]
- [?Q02-NATURAL-LANGUAGE-FORMAL-BRIDGE: Under a natural-language-first workflow, what checkpoint protocol best triggers background formal spec derivation and projects counterexamples back into readable diagnostics?]
