---
reactor: true
kind: issue
subkind: todo
state: done
phase: exploring
---
# I-03 · M1 Demo Phased Implementation, Isolated Subagent Review & Self-Hosting Cutover Plan

> Language: **English** | [简体中文](../zh-CN/issues/I-03-m1-execution-and-cutover-plan.md)

> **Execution Boundary & Hard Acceptance Gates**: Ratified on 2026-12-13 as the M1 implementation and self-hosting cutover plan enforcing two non-negotiable gates: (1) every wave closes through a context-isolated Reviewer Subagent audit against `S-01 / S-02`, and (2) M1 cutover requires 100% green real-Git 6-scenario E2E tests (`bun test` single run, zero `sleep` hacks) before retiring legacy `~/.cargo/bin/git-reactor`.
> Upstream Basis: [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[S-01-reactor-core-microkernel#^s01f10]]] · [basis:: [[S-02-m1-demo-linter-and-ledger-spec#^s02f10]]] · [basis:: [[I-01-demo-mvp-and-evolution-roadmap#^7e4a90]]] · [basis:: [[I-02-git-reactor-ontology-limits#^e204b7]]]

## Wave 0 · Historical Contract Internalization & Codebase Gap Audit

- [x] **Internalize Predecessor Contracts**: Distill V1.2 light frontmatter, single-line block boundaries, rule-operator decoupling, and TOON v4.4 contracts into `docs/research/R-03-v12-light-header-and-toon-contracts.md`.
- [x] **Read-Only Codebase Gap Audit**: Map `packages/core`, `packages/builtins`, and `packages/cli` against `S-02` while preserving the frozen zero-platform-API `@reactor/core` baseline.
- [x] **Subagent Gate G0**: Independent Reviewer Subagent verified zero direct `"cordis"` imports outside `@reactor/core` and strict adherence to `S-01`'s read-only pipeline.

## Wave 1 · Light Frontmatter Opt-In, Single-Line `^slug-id` Digests & Relation Registry

- [x] **Light Frontmatter & Open Vocabulary (`S-02` §1)**: Support strict boolean `reactor: true`, `phase` (default `exploring`), configurable `[vocab]`, and path/stem/`aliases` resolution without legacy `id / depends_on / ack` headers.
- [x] **Single-Line Block Digests & Five Relations (`S-02` §3)**: Implement configurable relation extraction (`basis / anchors / plans / supersedes / mentions`), single-line `sha256_16` block digests, and comment-aware `TODO(Doc#^slug-id)` scanning.
- [x] **Subagent Gate G1**: Unit tests and isolated Reviewer Subagent verified neighbor-line edit isolation and inline relation edge cases against `S-02` §§1 & 3.

## Wave 2 · `.reactor/ledger.toml` Dual-Hash Ledger, Four-Quadrant Engine & Paired Anchor Diffs

- [x] **Cycle-Free Content-Tree Ledger (`S-02` §2.1)**: Implement deterministic `.reactor/ledger.toml` serialization tracking `(base_doc_tree, base_code_tree)`, edge `{ from_digest, to_digest }`, and optional `parent_git_rev`.
- [x] **Four-Quadrant Engine & Option-3 Closure Analyzer (`S-02` §2.2)**: Classify `ALIGNED (0,0)`, `DOC_AHEAD (Δ,0)`, `CODE_AHEAD (0,Δ)`, and `CO_MODIFIED_UNVERIFIED (Δ,Δ)`, separating non-blocking `in-flight` checks from `close` gates and 1-hop `basis` `stale` damping.
- [x] **Paired Anchor Diff Generator & Subagent Gate G2**: Emit side-by-side single-line statement diffs against anchored Git code hunks and verify zero blind-sync loopholes via isolated Subagent review.

## Wave 3 · Five-Command CLI, Harness Audit Protocol & 6-Scenario Real-Git E2E Suite

- [x] **Five-Command CLI & Dual-Mode Renderers (`S-02` §4)**: Ship `init / status / inspect / check / sync`, `--help`, `human / toon / json` formatting, and `0 / 1 / 2 / 3` exit-code mapping (`sync` requiring explicit targets or `--reviewed` via `sync --reviewed`).
- [x] **Agent Harness Closure Protocol (`SKILL.md`)**: Codify the 4-step workflow requiring isolated Reviewer Subagent audit on every Paired Anchor Diff card prior to `reactor sync`.
- [x] **Six-Scenario Real-Git E2E Matrix (`bun test`, 6/6 Green)**: Verified (1) 0% neighbor-line false positives, (2) in-flight `exit 0` vs. `CODE_AHEAD` closure `exit 1`, (3) `CO_MODIFIED_UNVERIFIED` interception, (4) `- [ ] → - [x]` auto-closure, (5) 1-hop `stale` damping across 3-node chains, and (6) `<1s` 30-doc/60-edge performance plus `1/2/3` exit codes and compiled binary smoke tests (landed in PR #7 and PR #8).

## Wave 4 · Binary Cutover, Legacy `git-reactor` Retirement & Self-Hosting Migration

- [x] **Binary Cutover & Legacy Uninstallation**: Compiled `~/.bun/bin/reactor` from `main`, verified PR #9, PR #11, and PR #12 green on `main`, and uninstalled legacy `~/.cargo/bin/{git-reactor,reactor}` via `cargo uninstall reactor-cli`.
- [x] **Repository Self-Hosting Migration**: Migrated all governed `docs/` files to `S-02` light frontmatter, single-line `^slug-id` anchors, inline typed relations (`P-08 → P-07` restored, `I-02` closed), and `.reactor/ledger.toml`, passing isolated Subagent audit and CI gates.
