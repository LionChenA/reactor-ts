---
reactor: true
kind: research
phase: stone
observed_at: "2027-01-02"
method: "Full-text audit of predecessor agent-reactor decisions (D-00..D-07) and research records (R-01..R-11) against reactor-ts v0.1.0 (S-01/S-02/R-03/I-01..I-03) and workspace release audit"
scope: "Migration inventory of legacy agent-reactor capabilities (implemented, migratable, and retired), Core/Builtins/External placement mapping, and v0.1.0 release & asset audit conclusions"
sources:
  - "agent-reactor@main:docs/decisions/D-00..D-07"
  - "agent-reactor@main:docs/research/R-01..R-11"
  - "reactor-ts@v0.1.0:docs/research/R-03-v12-light-header-and-toon-contracts.md"
  - "reactor-ts@v0.1.0:docs/specs/S-01-reactor-core-microkernel.md"
  - "reactor-ts@v0.1.0:docs/specs/S-02-m1-demo-linter-and-ledger-spec.md"
  - "reactor-ts@v0.1.0:docs/issues/I-01-demo-mvp-and-evolution-roadmap.md"
  - "reactor-ts@v0.1.0:docs/issues/I-02-git-reactor-ontology-limits.md"
  - "reactor-ts@v0.1.0:docs/issues/I-03-m1-execution-and-cutover-plan.md"
---
# R-04 · Legacy `agent-reactor` Migration Inventory & Prior Conclusions

> Language: **English** | [简体中文](../zh-CN/research/R-04-legacy-agent-reactor-migration-inventory.md)

> Audits the predecessor Rust `agent-reactor` repository (`D-00..D-07`, `R-01..R-11`) against `reactor-ts` `v0.1.0`, classifying every capability into already-implemented, migratable, or retired items and recording the release and workspace audit conclusions.

## 1. Legacy Decisions (`D-00`..`D-07`) Migration Matrix

Every architectural decision from `agent-reactor` is mapped below to its current realization in `reactor-ts` `v0.1.0` and its target architectural layer. ^r04-dec-matrix

| Legacy ID | Legacy Decision Summary | Status in `reactor-ts` (`v0.1.0`) | Target Layer / Disposition |
| :--- | :--- | :--- | :--- |
| `D-00` | Retire `Lean 4` dual-stack formal emitter and implicit `docs/*.md` capture | **Enforced as negative knowledge** | **Retired**: never reintroduce implicit `docs/` capture or dual formal stacks; keep strict `reactor: true` opt-in |
| `D-01` | Git-native stateless CLI working in-place on real worktree; immutable read-only `RepoSnapshot` (`Worktree`/`Index`/`Commit`) | **Implemented** (`P-05`, `S-01`, `S-02`) | `@reactor/core` (`Snapshot` boundary) + `@reactor/builtins` (`input-git` & `input-fs` adapters) + `@reactor/cli` |
| `D-02` | Orthogonal `kind × phase` ontology (`chaos < exploring < stone < lattice` + `archived`), unidirectional edges, strict frontmatter whitelist | **Partially evolved** (`I-02`, `S-02`) | `@reactor/builtins`: strict `reactor: true` opt-in, `phase` lifecycle, `archived`, and unidirectional edges kept; rigid V1.1 `subkind` / root-outbound limits abolished in favor of `D-07` light header |
| `D-03` | Dual-mode CLI (Human default, `REACTOR_AGENT=1` / `--format toon` TOON v4.4, `--format json`) and 10 subcommands | **Internalized (TOON) / Narrowed (CLI)** (`reactor-ts R-03`, `S-02`) | `@reactor/cli`: TOON v4.4 and exit codes (`0/1/2/3`) internalized; 10-command surface narrowed to thin 5-command shell (`init`, `status`, `inspect`, `check`, `sync`); `query` / `radar` / `adopt` / `rule` / `formal` remain plugin-gated candidates |
| `D-04` | Git contract SSOT, staged snapshot (`GIT_INDEX_FILE`), `core.commentChar` scissor line, no agent self-override, 4-in-1 hard monotonic ratchet | **Partially evolved** (`P-07`, `S-02`) | `@reactor/builtins`: staged check and externalized `.reactor/ledger.toml` (replacing in-file `ack:` & local SQLite) implemented; hard ratchet softened per `D-07`; `commit-msg` scissor-line hook and `Reactor-Override` guard remain migratable operational tooling |
| `D-05` | Dual-track prose governance: fast deterministic AST/anchor `check` (`<1s`) + slow non-blocking (`exit 0`) pluggable `radar` semantic linter | **Fast track implemented; slow track migratable** (`P-06`, `I-01`) | Fast track in `@reactor/builtins`; slow `radar` stage and provisional probes (`bm25-coupling`, `normative-slot`) belong in external plugins (`packages/<name>`) |
| `D-06` | Content-addressed pure extraction, 6 declarative `.reactor/rules/` operators (`require_structure`, `forbid_ast`, `edge_constraint`, `cardinality`, `diff_ratchet`, `table_align`), experimental `Bend 2` formal slot | **Partially migratable (deferred to M4)** (`reactor-ts R-03`, `Q-02`, `I-01`) | Content-addressed hashing is in `@reactor/builtins`; zero rule DSL in `@reactor/core`; M4 declarative `Rule` engine (`analyze-rules`) belongs in `@reactor/builtins` while offline formal verifiers (`packages/formal-lean` or optional backends) are strictly externalized |
| `D-07` | Contextual embedding (Late Chunking) semantic namespace, default solid prose, V1.2 minimal frontmatter, external `ack` ledger, inline `[basis::]` / `[anchors::]` | **V1.2 contract implemented; Late Chunking migratable** (`reactor-ts R-03`, `S-02`, `#4`) | Light header, single-line `^slug-id`, inline relations, and `.reactor/ledger.toml` are live in `@reactor/builtins`; Late Chunking semantic dedup probe belongs in standalone external package `@reactor/probe-late-chunking` (Issue `#4`) |

## 2. Legacy Research (`R-01`..`R-11`) Retention Matrix

The eleven empirical and literature studies from `agent-reactor` remain the primary evidence base for `reactor-ts` design and evaluation boundaries. ^r04-res-matrix

| Legacy ID | Core Empirical Finding | Status in `reactor-ts` | Consuming Milestone / Track |
| :--- | :--- | :--- | :--- |
| `R-01` | V0 (24.5k LOC, 6 crates) suffered 4 silent false-closure bugs despite 247/253 passing tests, plus summary-omission drift | **Internalized as design guardrails** | `P-01`, `P-02`, `S-02` (Paired Anchor Diff + context-isolated Subagent audit prevent silent false closures) |
| `R-02` | Asymmetric read-only TOON v4.4 saves 58.7% tokens vs Pretty JSON and 35.2% vs Compact JSON on homogeneous tables | **Internalized** | `reactor-ts R-03`, `S-02`, `@reactor/cli` TOON v4.4 serializer |
| `R-03` | Git hook/index mechanics (`GIT_INDEX_FILE`, `commit-msg` scissor line, same-UID PTY spoofing); 2026 Rust crate survey | **Git facts retained; Rust stack superseded** | Git facts inform `@reactor/builtins` operational tooling; Rust crates replaced by Bun/TS (`reactor-ts R-01`) |
| `R-04` | `Bend 2.0.40` lacks I/O, FFI, type inference, and tactics; pure dense vectors miss polarity/numeric flips and local NLI cannot gate `exit 1` | **Retained as hard boundary** | `P-06` (`<1s` zero-ML fast track), `Q-02` (M4 formal boundary), slow-track `radar` always `exit 0` |
| `R-05` | Literature on agent context file evolution (*Agent READMEs* TOSEM 2026), AI PR doc drift (63.2%, APSEC 2026), instruction drift (COLM 2024), and long-horizon eval gaps | **Retained as problem motivation** | `P-01..P-03`, Issue `#10` (eval harness design) |
| `R-06` | `S1–S5` drift taxonomy mapped to *ContractNLI*, *VitaminC*, *README-Drift* (7,992 claims), and `peps`/`keps`/`madr` git corpora | **Migratable eval asset** | Issue `#10` (external benchmark harness; datasets stay outside this repo) |
| `R-07` | ASE 2026: 73.8% of committed `.md` configs are never updated after initial commit; recommends atomic fact checks (*FActScore*) for `Score(Index \| State)` | **Retained as eval metric basis** | `P-02`, `Q-01`, Issue `#10` |
| `R-08` | Agent memory survey; rejects pure PKM `.md` as sole oracle due to missing executable `State`, anchoring eval on Coding Agent repos (`State=Code, Index=.md`) | **Internalized as scope boundary** | `P-01`, `P-06`, `P-07` |
| `R-09` | Luhmann Zettelkasten differentiates 3 link types (`Folgezettel`, `Nahverweise`, `Fernverweise`); atomicity = addressability; fight Collector's Fallacy | **Internalized** | `P-08`, `reactor-ts R-03`, `Q-03` (5 typed relations separating contract edges from prose `mentions`) |
| `R-10` | Modularity `Q` suffers resolution limits on small graphs (20–100 nodes); proposes `S_emerge` via normalized 2D structural entropy compression + Git co-change audit | **Migratable metric (M2/M3)** | `Q-01`, `Q-03`, Issue `#10` (external graph-health/eval plugin) |
| `R-11` | 3-step drift causal chain (unlinked near-duplicates → Top-k crowding → LLM frequency bias) justifying Late Chunking with 8K multilingual encoders (`mGTE`, `bge-m3`, `jina-embeddings-v3`) | **Migratable slow-track probe** | Issue `#4` (`@reactor/probe-late-chunking` external package) |

## 3. Architecture Placement: Core × Built-ins × External Plugins

Per the workspace layout contract (`AGENTS.md`, `I-01`), every implemented and migratable capability is partitioned strictly across three package tiers. ^r04-placement

| Tier | Already Implemented in `v0.1.0` | Migratable from Legacy `agent-reactor` | Explicitly Excluded / Retired |
| :--- | :--- | :--- | :--- |
| **Core** (`@reactor/core`) | Pure platform-free TypeScript kernel pinning only `cordis`: 4 primitives (`Node`, `Location`, `Edge`, `Diagnostic`) and symmetric 3-stage pipeline (`Snapshot → RunInput → RunResult`) | None — kernel stays frozen (`S-01`); no rule DSL, no ML, no platform I/O ever enters Core | Hardcoded ontology (`D-02`), declarative rule operators (`D-06`), SQLite index (`D-04`), formal provers (`D-00`/`D-06`) |
| **Built-ins** (`@reactor/builtins`) | Zero-heavy-dependency plugins: light frontmatter & single-line `^slug-id` parser, 5 typed relations (`basis`/`anchors`/`plans`/`supersedes`/`mentions`), `.reactor/ledger.toml` dual-hash four-quadrant engine, Paired Anchor Diff, 1-hop `basis` stale damping, and `reactor` 5-command CLI (`@reactor/cli`) | Optional Git hook helpers (`commit-msg` scissor-line handling, `REACTOR_AGENT=1` override guard from `D-04`), ledger merge-conflict recovery (Issue `#10`), dual-layer `G_contract × G_ref` graph (Issue `#5`), M4 declarative `Rule` engine (`analyze-rules`, `D-06`/`Q-02`/`I-01`), optional `query` / `adopt` ergonomics if validated by `Q-03` | Implicit `docs/*.md` capture (`D-00`), in-file `ack:`/`depends_on:`/`anchors:` ledgers (`D-02`/`D-04`), silent auto-rewrite of prose (legacy `R-01`) |
| **External Plugins** (`packages/<name>`) | Architecture seam ready (`P-08`, `reactor-ts R-02`); external benchmark datasets stay outside this repository | `packages/ast-contract` AST symbol contract shell (Issue `#5`/`Q-01`/`Q-02`, isolated when pulling TS Compiler API or Tree-sitter), `@reactor/probe-late-chunking` (Late Chunking semantic dedup + Query-Level Z-Score Convex Fusion, `D-07`/legacy `R-11`/Issue `#4`), `radar` slow-track provisional probes (`D-05`), `S_emerge` structural entropy & co-change eval harness (legacy `R-06`/`R-07`/`R-10`/Issue `#10`), M4 offline formal verifier plugins (`packages/formal-lean` or optional backends, `D-06`/`Q-02`/`I-01`) | Local NLI or dense-vector `exit 1` hard gates (legacy `R-04`), `Lean 4` dual-stack emitter (`D-00`), V0 closed DSL & `tx` sandbox (legacy `R-01`) |

## 4. Prior Release, Branch & Workspace Audit Conclusions

The pre-open-source and post-release workspace audit established four durable conclusions that govern subsequent maintenance. ^r04-audit-conclusions

- **Clean `v0.1.0` Single-Root Release**: `main` (`v0.1.0`) is a clean single-root orphan snapshot (128 text files, 736.52 KiB) containing zero binary blobs and zero local path leaks; no history rewrite of `main` is required.

- **Pre-OSS Branch Isolation**: The pre-open-source `feat/probe-late-chunking` branch had no common merge base with `main` and carried pre-OSS local paths in its commit history, so it was removed from the public remote; all future Late Chunking work must branch cleanly from `main` under Issue `#4`.

- **External Testbeds & Datasets**: Multi-repository test environments (such as local federation testbeds) and external NLP/SE evaluation corpora remain strictly outside the `reactor-ts` repository to preserve the lightweight workspace boundary.

- **Legacy Build Artifacts**: Cargo compilation outputs (`target/`) in the predecessor Rust repository contain zero source code or documentation and can be discarded whenever local disk space is needed without affecting archival fidelity.
