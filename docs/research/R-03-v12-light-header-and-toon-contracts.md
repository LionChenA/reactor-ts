---
reactor: true
kind: research
phase: stone
observed_at: "2026-12-14"
method: "Audit of frozen predecessor agent-reactor (v1.2-demo-freeze) decisions (D-03/D-06/D-07) and research/question records (Q-09/Q-12/R-09) against reactor-ts S-01/S-02/Q-02 boundaries"
scope: "Internalization of V1.2 dual-mode CLI and TOON v4.4 encoding, minimal frontmatter and single-line ^slug-id boundaries, rule-operator decoupling from @reactor/core, and typed link health invariants"
sources:
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-03-dual-mode-cli-and-toon.md"
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-06-merkle-graph-and-formal-slot.md"
  - "agent-reactor@v1.2-demo-freeze:docs/decisions/D-07-contextual-embedding-namespace-and-default-solid-prose.md"
  - "agent-reactor@v1.2-demo-freeze:docs/questions/Q-09-authentic-eval-and-metrics.md"
  - "agent-reactor@v1.2-demo-freeze:docs/questions/Q-12-obsidian-native-line-graph-and-external-state.md"
  - "agent-reactor@v1.2-demo-freeze:docs/research/R-09-zettelkasten-origin-and-digital-evolution.md"
---
# R-03 · Internalized V1.2 Light Frontmatter, Single-Line Block & TOON v4.4 Contracts

> Language: **English** | [简体中文](../zh-CN/research/R-03-v12-light-header-and-toon-contracts.md)

> Internalizes the four load-bearing contracts from the frozen predecessor `agent-reactor` (`v1.2-demo-freeze`) prototype into a self-contained baseline inside `reactor-ts`, eliminating cross-repository documentation dependencies.

## 1. V1.2 `D-03` Dual-Mode CLI & TOON v4.4 Encoding Contract

- **Deterministic Dual-Mode Routing**: Commands render human-readable terminal views by default, switch automatically to compact LLM-oriented TOON v4.4 output when `REACTOR_AGENT=1` or `--format toon` is set, and retain `--format json` for programmatic pipelines.

- **Homogeneous Scalar Subtables**: Every TOON subtable must have a fixed homogeneous column schema containing exclusively scalar values (`string | number | boolean`), encoding missing or empty cells as `"-"` with zero nested arrays or objects. ^3b6e58

- **Table Header & Empty-Table Syntax**: Empty tables serialize as `table: []`; non-empty tables serialize as `table[N]{col1,col2,...}:` followed by two-space-indented comma-separated rows `  v1,v2,...`.

- **Cell Quoting & Escaping**: Any string containing `,` `:` `"` `\` `[` `]` `{` `}` `#`, leading/trailing whitespace, or `\n` must be wrapped in double quotes with `\"`, `\\`, and `\n` escapes so each record occupies exactly one physical line.

- **Diagnostic & Paired-Diff Schemas**: Every diagnostic carries location, related target, reason, and remediation hint as `diagnostics{code,level,at,related,why,hint}`, accompanied on closure failures by `paired_diffs{from,line,to,state,from_before_digest,from_after_digest,to_before_digest,to_after_digest,doc_before,doc_after,code_diff}`.

## 2. V1.2 `D-07` & `Q-12` Light Frontmatter & Single-Line `^slug-id` Boundary

- **Minimal Frontmatter Opt-In**: Governed `.md` files require only strict boolean `reactor: true` (`phase` defaults to `exploring`; `kind`, `subkind`, `tags`, `aliases`, `title`, and `state` remain optional open metadata), abolishing in-file `id`, `depends_on`, `anchors`, and `ack` machine ledgers.

- **Semantic Line Breaks & Block Identifiers**: Prose uses one sentence per physical line (Semantic Line Breaks) with an optional trailing block identifier matching `\s+\^([a-zA-Z0-9][a-zA-Z0-9-_]*)\s*$`.

- **Zero-Collateral Single-Line Digests**: `block_digest = sha256_16(stmt)` hashes strictly that single physical line after stripping `^slug-id`, yielding 0% false positives from neighboring line edits while storing tree and edge waterlines externally in `.reactor/ledger.toml`.

## 3. V1.2 `D-06` Rule-Operator Decoupling from `@reactor/core`

- **Zero Rules in Kernel**: Declarative rule operators (`signature_cutoff`, `closure_ratchet`, `bounded_cascade`, `phase_monotonicity`) must never enter `@reactor/core` (`S-01`).

- **M1 Realization**: A general declarative rule DSL is deferred to M4 (`Q-02`), while M1 implements concrete TypeScript analyzer plugins (`closureAnalyzerPlugin`, `graphServicePlugin`) inside `@reactor/builtins`.

## 4. V1.2 `Q-09` & `R-09` Typed Link Health Background

- **Relation Stratification**: Graph health checks must distinguish tracked contract relations (`basis`, `anchors`) and acyclic DAG relations (`basis`, `supersedes`) from untracked prose navigation (`mentions`) and lifecycle planning links (`plans`).

- **1-Hop Cascade Damping**: Upstream `basis` edits mark only direct 1-hop dependents `stale`, preventing multi-hop invalidation avalanches across dense subgraphs.
