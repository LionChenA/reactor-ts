# Changelog

All notable changes to `reactor-ts` are documented in this file.

The format is based on Keep a Changelog, and this project adheres to Semantic Versioning (while in `0.y.z`, minor releases may introduce documented breaking refinements to plugin or config contracts).

## [0.1.0] - 2026-12-19

### Added

- **`@reactor/core` Microkernel**:
  - Frozen, platform-free TypeScript microkernel (`"types": []`, zero `node:*` or `Bun.*` runtime APIs) built on `cordis@4.0.0-rc.14`.
  - Four immutable graph primitives (`Node`, `Location`, `Edge`, `Diagnostic`) and a symmetric three-stage read-only pipeline (`filter` → `extract` → `analyze`) plus independent renderer adapters over `Snapshot / RunInput / RunResult`.
- **`@reactor/builtins` Standard Plugin Suite**:
  - Input adapters for Git (`input-git`: worktree, `--staged`, `--rev`, `--base`, history) and plain filesystems (`input-fs`).
  - Light Markdown frontmatter (`reactor: true`, `phase`, optional `kind` / `subkind` / `state`), open `reactor.toml` `[vocab]`, `[relations]`, `[cohesion]`, `[aliases]`, and `[workspace]` configuration (`service-doc`, `filter-whitelist`).
  - On-demand single-line `^slug-id` block addressing with comment/link normalization (`sha256` block digests with zero false-positive neighbor invalidation), five default relation extractors (`basis`, `anchors`, `plans`, `supersedes`, `mentions`), and code `TODO` extraction (`extract-relations`, `extract-code-todos`, `service-graph`).
  - External `.reactor/ledger.toml` dual-hash watermark (`base_doc_tree`, `base_code_tree`) and four-quadrant anchor drift engine (`ALIGNED`, `DOC_AHEAD`, `CODE_AHEAD`, `CO_MODIFIED_UNVERIFIED`, `UNRECORDED`) plus 1-hop `basis` staleness tracking (`service-ledger`, `analyze-closure`).
  - Event-boundary closure diagnostics (`worktree` non-blocking warnings vs. `--close` / `--staged` blocking errors) and Paired Anchor Diff audit cards (`paired-diff`, `render-m1`).
- **`@reactor/cli` (`reactor`)**:
  - Five-command stateless CLI (`init`, `status`, `inspect`, `check`, `sync`) plus `-v` / `--version` and `-h` / `--help`, with structured exit codes (`0` clean, `1` blocking diagnostics, `2` config/CLI error, `3` input/Git failure).
  - Dual output rendering: readable terminal summaries for humans and compact TOON v4.4 homogeneous scalar tables / `--format json` when `REACTOR_AGENT=1` is set.
  - Single-file standalone binary build support (`bun build --compile`) and automated GitHub Release workflow for `darwin-arm64`, `darwin-x64`, `linux-x64`, and `linux-arm64` with `SHA256SUMS`.
- **Self-Hosted Bilingual Documentation & Day-0 Example**:
  - Canonical English design graph (`docs/**`, `P-01..P-08`, `R-01..R-03`, `S-01..S-02`, `Q-01..Q-03`, `I-01..I-03`) self-governed by `.reactor/ledger.toml`, paired with a CI-verified 1:1 Simplified Chinese mirror (`docs/zh-CN/**`) under `CC-BY-4.0`.
  - Self-contained quickstart workspace under `examples/minimal-day0/`.
