---
reactor: true
kind: spec
phase: stone
---
# S-02 · M1 State-Machine Linter Light Frontmatter, Dual-Hash Ledger & CLI Engineering Specification

> Language: **English** | [简体中文](../zh-CN/specs/S-02-m1-demo-linter-and-ledger-spec.md)

> **Scope**: Building on `P-01..P-08` and frozen `@reactor/core` (`S-01`), this specification defines the **four normative M1 engineering contracts** governing frontmatter, `.reactor/ledger.toml`, single-line block citations, and the 5-command CLI (ratified 2026-12-13, zero open holes). ^s02f10
> Upstream Basis: [basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[P-07-state-index-model#^4c19a0]]] · [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]] · [basis:: [[R-03-v12-light-header-and-toon-contracts#^3b6e58]]] · [basis:: [[S-01-reactor-core-microkernel#^s01f10]]]

## 1. Minimal Frontmatter File Contract (Internalizing V1.2 `D-07` & `Q-12`)

High-signal classification metadata stays in a light `.md` header while machine digests and waterlines live under `.reactor/`:

- **Retained `.md` YAML Frontmatter Keys**:
  1. `reactor: true`: Strict boolean opt-in flag; `parseDocContent` defaults omitted `phase` to `"exploring"` (emitting `config/invalid-frontmatter` on malformed YAML containing `reactor: true`, unknown `phase`, or mismatched non-empty `vocab.kinds`/`subkinds`), skips fenced code blocks while computing `sha256_16` digests for single-line `^slug-id` statements (emitting `doc/empty-block` on empty statements and `doc/duplicate-block-id` on duplicates), and collects `LEGACY_KEYS` and optional metadata into `ParsedDoc` [anchors:: [parseDocContent](../../packages/builtins/src/service-doc.ts#L87-L130)] ^s02a01
  2. `phase`: Document lifecycle state (`chaos | exploring | lattice | stone | archived`, defaulting to `exploring`).
  3. **Open Classification & Standard Metadata**: Optional `kind`, `subkind`, and `state` (extensible via `reactor.toml` `[vocab]`, resolving `I-02`), alongside `tags`, `aliases`, and `title`.

- **Abolished In-File Legacy Keys**: Mandatory short `id`, frontmatter `depends_on` arrays, and in-file `ack`, `anchors`, or `co_change` machine fields are abolished (`LEGACY_KEYS` trigger `doc/legacy-frontmatter-key`).

## 2. `.reactor/ledger.toml` Dual-Hash Ledger & `(Δdoc, Δcode)` Drift Defense

### 2.1 Content-Tree & Single-Line Block Waterlines (Preventing Git SHA Self-Reference Cycles)

- `.reactor/ledger.toml` serializes lexicographically sorted **16-hex SHA-256 prefix digests (`sha256_16`)**: (1) global `base_doc_tree` (governed `doc` tree digest) and `base_code_tree` (anchored `state` tree digest) plus optional `parent_git_rev`; and (2) per-edge `{ from_digest, to_digest }` records across tracked `basis` and `anchors` edges.

### 2.2 Four-Quadrant Engine & Three-Layer `(Δdoc, Δcode)` Concurrent Drift Defense

Simultaneous mutations (`Δdoc ∧ Δcode`) prove syntactic co-modification rather than semantic agreement, and pass through three defenses:

1. **Layer 1 (Deterministic Four-Quadrant Blocking)**: `classifyAnchor` marks missing records `UNRECORDED` and classifies recorded edges by digest deltas into `ALIGNED` (`0,0`), `DOC_AHEAD` (`Δ,0`), `CODE_AHEAD` (`0,Δ`), or `CO_MODIFIED_UNVERIFIED` (`Δ,Δ`), while `isBlockingAnchor` blocks `UNRECORDED`, `CODE_AHEAD`, and `CO_MODIFIED_UNVERIFIED` (leaving `ALIGNED` and `DOC_AHEAD` non-blocking) and `isBlockingBasis` blocks `UNRECORDED` and `STALE` for ledger watermark advancement (note: in `check --close`, `analyze-closure` escalates `DOC_AHEAD` to `error` on `stone`/`lattice` docs without open `plans` on the target, and softens `UNRECORDED` `basis` edges to `warn` when no ledger exists and the source doc is not `stone`/`lattice`) [anchors:: [classifyAnchor](../../packages/builtins/src/service-ledger.ts#L98-L110)] ^s02a02

2. **Layer 2 (Paired Anchor Diff Cards & Anti-Blind-Sync)**: On unaligned or unverified `anchors` edges, `check --close` emits side-by-side single-line `doc_before / doc_after` statements paired against anchored Git `code_diff` hunks, and bare zero-argument `reactor sync` fails with `exit 2`.

3. **Layer 3 (Context-Isolated Reviewer Subagent + Test Gate)**: Before advancing `reactor sync <target... | --reviewed>`, an isolated Reviewer Subagent with zero debugging chat noise audits every constant, branch, threshold, and error condition in `paired_diffs` alongside passing tests.

## 3. Single-Line `^slug-id` Block Citations & Five Default Relations

- **One Physical Line per `^slug-id` Digest**: Prose follows Semantic Line Breaks with trailing `\s+\^[a-zA-Z0-9][a-zA-Z0-9-_]*\s*$`; `block_digest` hashes strictly that single stripped physical line (`lineStart = lineEnd = line`), guaranteeing 0% false positives when neighboring lines change.

- **Five Default Preset Relations (`P-08` §5)**:
  - `basis`: `[basis:: [[Doc#^slug-id]]]` or `(basis:: [[Doc]])` (`doc → doc` acyclic contract dependency with 1-hop `stale` damping).
  - `anchors`: `[anchors:: [label](path/to/code.ts)]` with optional `#L10-L25` or `#symbol` (`doc → state` tracked across all four quadrants).
  - `plans`: Open `- [ ]` task links, `[plans:: ...]`, and read-only source comments `TODO(Doc#^slug-id)` (must convert or resolve upon completion).
  - `supersedes`: `[supersedes:: [[OldDoc]]]` (monotonic replacement DAG forbidding active dependents on retired targets).
  - `mentions`: Untracked `[[Doc]]` or `[label](doc.md)` navigation links (exempting ungoverned `.md` targets from `graph/broken-link`).

## 4. Minimal Five-Command CLI Surface

All subcommands render human output by default and compact machine output under `REACTOR_AGENT=1` (`toon`) or `--format toon|json`.
The top-level CLI entry parses arguments via `parseCliArgs`, short-circuits `--help` (`CLI_USAGE`) and `--version` (`CLI_VERSION`) or dispatches `init / status / inspect / check / sync` (with `assertNever` fallback), and on errors unwraps via `unwrapError`, writes `reactor: <message>` to `console.error`, and maps `process.exitCode` to `2` (`ReactorConfigError`), `3` (`ReactorInputError`), or `1` [anchors:: [cliEntry](../../packages/cli/src/index.ts#L195-L216)] ^s02a03

1. `reactor init [--force]`: Provisions `reactor.toml`, `.reactor/ledger.toml`, and `.reactor/SKILL.md` (`exit 0`).

2. `reactor status`: Summarizes `(doc_tree, code_tree)` vs. `(base_doc_tree, base_code_tree)`, phase counts, open plans, 1-hop `stale`, and pending reviews (`exit 0`).

3. `reactor inspect <uri | uri#^slug-id>`: Reverse-queries inbound and outbound `basis`, `anchors`, and `plans` edges plus sync states (`exit 0` when found, `exit 1` when missing).

4. `reactor check [--staged | --close]`: `resolveMode` enters `"close"` mode on explicit `mode === "close"` (`"explicit:close"`), `git-staged`/`"staged"` snapshot metadata (`"explicit:staged"`), or governed-doc diffs against `base` showing a `- [ ] → - [x]` checkbox completion (`"auto:checkbox"`) or `state → "done"` transition (`"auto:issue-done"`), and otherwise stays `"in-flight"` (`"worktree"`) [anchors:: [resolveMode](../../packages/builtins/src/analyze-closure.ts#L53-L74)] ^s02a04
   In `close` mode (or under `--strict`), error diagnostics emit Paired Anchor Diff cards and return `exit 1` (schema/config errors return `exit 2`).

5. `reactor sync <target... | --reviewed>`: Advances `.reactor/ledger.toml` waterlines for reviewed targets (`exit 0`).

## 5. Ratified Closures (2026-12-13)

- **Resolved**: `S02-LIGHT-FRONTMATTER`, `S02-CONTENT-TREE-LEDGER`, `S02-BLOCK-SLICE-RULE`, and `S02-FOUR-COMMAND-CLI` (expanded to 5 commands with `init`) are all ratified and verified by E2E tests.
