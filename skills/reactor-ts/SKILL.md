---
name: reactor-ts
description: "Operate the reactor-ts 0.1.0 M1 Demo closure loop: inspect the graph, edit freely, gate with check, audit paired anchor diffs through an isolated Reviewer Subagent, then sync the ledger."
---

# reactor-ts

Operational protocol for M1 Demo v0.1 (`0.1.0`): the five-command `reactor` CLI, the light `.md` header, and the mandatory closure loop with a context-isolated Reviewer Subagent.

## 1. Binary & Dual-Mode Invocation (`0.1.0`)

- Binary: `reactor` on `PATH`.
- `reactor init [--force]` provisions `reactor.toml`, `.reactor/ledger.toml`, and the Agent `SKILL.md` closure protocol.
- `reactor status` shows tree waterlines, phase spread, open tasks, 1-hop `stale`, and pending `(Δ,Δ)` review counts.
- `reactor inspect <uri|uri#^slug-id>` reverse-looks-up inbound and outbound `basis`, `anchors`, and `plans` edges plus sync state. A missing target is a gate failure.
- `reactor check [--staged|--close] [--probe late-chunking]` runs the deterministic gate. Bare `check` on `worktree` is non-blocking.
- `reactor sync <target...|--reviewed>` advances `.reactor/ledger.toml` waterlines for reviewed targets only.
- Common flags: `--root <dir>`, `--format human|toon|json`.
- `REACTOR_AGENT=1` defaults output to `--format toon`: TOON v4.4 homogeneous scalar subtables `table[N]{col1,...}:`, `"-"` for empty cells, and fixed 6-column `diagnostics{code,level,at,related,why,hint}` plus `paired_diffs{from,line,to,state,from_before_digest,from_after_digest,to_before_digest,to_after_digest,doc_before,doc_after,code_diff}`.
- Default output is `human`; `--format json` serves pipelines.

| Exit | Meaning |
|---|---|
| `0` | Pass, `warn` only, or in-flight `worktree` check |
| `1` | Closure, structural, `sync`, or missing-target `inspect` gate failure |
| `2` | CLI usage, `reactor.toml`, `.reactor/ledger.toml`, or frontmatter schema error; bare zero-arg `reactor sync` |
| `3` | Git or IO error, such as non-Git `--source git` |

## 2. Document, Block & Relation Authoring Rules

- Frontmatter is minimal: strict boolean `reactor: true`, `phase` (`chaos | exploring | lattice | stone | archived`, default `exploring`), and optional open-vocabulary `kind`, `subkind`, `state`, `tags`, `aliases`, `title`.
- Never add the abolished frontmatter keys `id`, `depends_on`, `anchors`, or `ack`. Address docs by normalized path or unique filename stem.
- One sentence per line (Semantic Line Breaks). Attach `^slug-id` at line end: `\s+\^[a-zA-Z0-9][a-zA-Z0-9-_]*$`.
- `^slug-id` is mandatory on `[anchors:: ...]` lines and on block-cited `[basis:: ...]` targets.
- `block_digest` covers only that single physical line, so edits to neighboring lines give 0% false positives.
- Five relations:
  - `basis`: 1-hop `stale` damped DAG, `[basis:: [[Doc#^slug-id]]]`.
  - `anchors`: `doc#^slug` to `code[#L<s>-L<e>|#symbol]`, tracked in all four quadrants inside `.reactor/ledger.toml`.
  - `plans`: `- [ ]` task links plus read-only code comments `// TODO(Doc#^slug-id)`.
  - `supersedes`: monotonic replacement DAG for retired docs.
  - `mentions`: untracked `[[Note]]` or `[label](doc.md)` links for navigation only.
- `code` is restated documentation. Every constant, branch, threshold, and error condition in an anchored slice must match its `^slug-id` statement.

## 3. Mandatory 4-Step Closure Loop

### Step 1: Problem and Graph Entry

- Open or locate the problem: an `issue` node, or a `- [ ]` task under `plans`.
- Run `REACTOR_AGENT=1 reactor inspect <uri|uri#^slug-id>` before touching anything. Read inbound and outbound edges and current sync state.

### Step 2: Unblocked In-Flight Work

- Edit `.md` and code freely.
- Bare `reactor check` on `worktree` stays non-blocking (`exit 0`), unless a `- [ ] -> - [x]` transition or `state -> done` change triggers auto-closure.

### Step 3: Closure Gate

- Before you mark a task `- [x]`, set `state: done`, stage for commit, or finish the turn:
  - Convert closed `- [ ]` `plans` entries into `[anchors:: ...] ^slug-id` or `[basis:: ...]` lines.
  - Resolve every `TODO(Doc#^slug-id)` comment that the change satisfied.
  - Run `REACTOR_AGENT=1 reactor check --close` (or `--staged`).

### Step 4: Context-Isolated Reviewer Subagent Audit

Whenever `check --close` or `--staged` emits `CODE_AHEAD` or `CO_MODIFIED_UNVERIFIED` in `paired_diffs`, never run `reactor sync` blindly. A bare zero-arg `reactor sync` is rejected with `exit 2`. Instead:

- Spawn a fresh, read-only, context-isolated Reviewer Subagent with zero debugging or implementation chat history.
- Pass only three things:
  - The Paired Anchor Diff card: `doc_before` and `doc_after` single-line statements against `code_diff`.
  - The referenced code slices and doc slices.
  - The relevant test output.
- The Reviewer Subagent must confirm that every constant, branch, threshold, and error condition in `code_diff` faithfully matches the `^slug-id` statement.
- If it finds a mismatch, fix the code or the doc and rerun the closure gate. Do not sync around it.
- Only after confirmation (or after the fix), advance the ledger with `REACTOR_AGENT=1 reactor sync <target... | --reviewed>`.
- Re-run `REACTOR_AGENT=1 reactor check --close` and require `exit 0` before finishing.

Anti-blind-sign rule: `(Δdoc, Δcode)` means both sides changed, never that they agree. A green human summary without a paired-diff review is a false pass.
