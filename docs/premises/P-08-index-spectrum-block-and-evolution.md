---
reactor: true
kind: premise
subkind: model
phase: stone
---
# P-08 · Index Correspondence Modes, Representation Spectrum, Block Addressing & Evolution

> Language: **English** | [简体中文](../zh-CN/premises/P-08-index-spectrum-block-and-evolution.md)

> **Scope**: Building on `P-07`'s definition of the Index Graph [basis:: [[P-07-state-index-model#^4c19a0]]], this premise specifies how Index nodes correspond to Executable State, how representation quality matures from L0 to L4, why single-line block addressing is required, and where plugin seams sit.
> Evidence tags follow `P-07`; historical comparisons reference predecessor `agent-reactor` V1.2 documentation (read-only).

## 1. Four Modes of Index-to-State Correspondence

| Mode | Temporal Orientation | Typical Examples | Counterpart in Code |
| :--- | :--- | :--- | :--- |
| **Restates** | Present | Interface signatures, data invariants, behavioral contracts in a spec | Direct counterpart; code is its over-specified implementation (`Q-01` Insight 3) |
| **Constrains** | Cross-temporal | Architectural rationale, hard domain bounds, rejected alternatives | No 1:1 symbol, but bounds the space of admissible implementations |
| **Plans** | Future | Open issues, inline todos, roadmaps, planned API migrations | Targets code that does not yet exist or is scheduled to change |
| **Records** | Past | Superseded specifications, falsified experiments | Targets retired code or superseded Index documents |

- `[Hypothesis H4]` Each correspondence mode demands distinct lifecycle rules: restatement anchors flag drift when anchored code mutates, constraint links warn only when the contract they bound changes, planning links must convert or close upon task completion, and historical records remain read-only without active contract dependents (`Q-01` Stage 4).

- **Default Five-Relation Vocabulary**: `S-01`'s open `Edge.rel: string` supports all four modes without kernel expansion via five replaceable preset relations in `@reactor/builtins`: `basis` (acyclic contract dependency), `anchors` (block-to-code restatement), `plans` (open tasks and code `TODO` back-references), `supersedes` (monotonic replacement), and `mentions` (untracked navigation links).

## 2. Representation Spectrum (L0 → L4)

| Level | Structural Form | Primary Limitation |
| :--- | :--- | :--- |
| **L0** | No Index; source comments and commit messages only | Captures only the present; rationale and roadmap vanish |
| **L1** | Single monolithic README or design doc | Coarse single URI; local edits invalidate every consumer |
| **L2** | Flat multi-file Markdown notes with untyped links | No role separation or edge semantics |
| **L3** | Typed document roles (`premise / research / spec / question / issue`) with file-level edges | File-level digests still cause whole-document false-positive staleness |
| **L4** | On-demand single-line `^slug-id` block addressing + typed outgoing edges transposed by tooling | Target M1 form; eliminates whole-file collateral invalidation (§3) |

- `[Hypothesis H5]` Under Day-0 co-evolution (`P-06`), repositories should grow organically from L1/L2 drafts into L3/L4 block-governed graphs without paying upfront structural taxes on Day 0 (`P-04`).
- **Inference**: Representation level itself serves as an Index health dimension, corresponding to V1.2 `Q-09`'s `S_struct` (structural integrity) and `S_emerge` (cohesion and emergence).

## 3. Addressing Granularity: Single-Line Block Citations over Whole Files

- `[Fact]` `S-01` models `Node` at file granularity (`uri` + file `digest`) while providing optional `Location.anchor` and line bounds without hardcoding block digest mechanics into `@reactor/core`.

- **Three Structural Failures of File-Level Addressing**: (1) loss of atomic addressability when one document holds multiple claims (Matuschak; V1.2 `R-09` §3); (2) collateral staleness across all downstream dependents when a single unreferenced paragraph is edited (V1.2 `Q-12`); and (3) imprecise `code ↔ doc` anchoring when a function anchors to an entire specification file.

- **Ratified Design: Semantic Line Breaks + On-Demand Single-Line `^slug-id` Promotion (2026-12-13)**. ^8e5b24
  Prose follows Semantic Line Breaks (one sentence per physical line) with zero machine IDs by default; a trailing `^slug-id` is attached **only when a specific statement becomes the endpoint of a tracked `basis` or `anchors` contract edge**.
  The external `.reactor/ledger.toml` hashes **strictly that single physical line** (after stripping the trailing `\s+\^slug-id\s*$`), guaranteeing 0% false positives when neighboring lines change and aligning 1:1 with single-line `git diff` hunks and `Q-02` early cutoff.

- **Plugin-Only Realization**: Block addresses reuse `Location.anchor` (`#^slug-id`) and block digests reside in `LedgerService`, adding zero primitives to `@reactor/core`.

## 4. Representing Future State Evolution (`plans`)

- `[Hypothesis H7]` Planning nodes (`issue` documents and `- [ ]` tasks) require bidirectional traceability with code: prose declares intended code targets via standard Markdown links, while source files may carry read-only `TODO(Doc#^slug-id)` comments scanned by an extractor plugin and transposed into `inspect` queries.

- **Natural Closure Checkpoint**: Converting completed `- [ ] → - [x]` `plans` edges into `[anchors:: ...] ^slug-id` restatements or resolving code `TODO` markers forms a deterministic closure invariant (`P-07` §4 Option 3).

## 5. Three Plugin Extension Seams Validated by Self-Hosting (`S-01` Aligned)

1. **Configurable Relation & Vocabulary Registry (Resolving `I-02`)**: `reactor.toml` exposes open `[vocab]` (`phases`, `kinds`, `subkinds`) and declarative `[relations.<name>]` descriptors (`kind`, `acyclic`, `staleHop`, `tracked`, `closeGate`, `forbidActiveDependents`) over `Edge.rel: string` without kernel enums.

2. **Composable Multi-Language `stage.extract` Slots**: Markdown relation extraction, comment-aware `TODO(Doc#^slug-id)` scanning across languages, and future AST exported-signature or `.lean` extractors compose additively as independent `extract` plugins.

3. **Out-of-Pipeline Write-Assist Commands (M2 Roadmap)**: Because `@reactor/core` is strictly read-only, ergonomic helpers such as automatic `^slug-id` insertion and cross-file `relink` refactoring on document split/rename live cleanly as explicit CLI write utilities outside the three-stage pipeline.

## 6. Ratified Closures (2026-12-13)

- **Resolved**: Former holes `P08-BLOCK-BOUNDARY`, `P08-BLOCK-IDENTITY`, `P08-PLAN-LINK-SIDE`, and `P08-REL-VOCABULARY` are closed by on-demand single-line `^slug-id` block citations (§3), unidirectional `doc` plans plus read-only `TODO` scanning (§4), and the configurable relation registry (§5).
