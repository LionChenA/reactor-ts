---
name: agent-reactor
description: Use when navigating a decision DAG, onboarding Markdown specs with adopt, acknowledging digests with ack, or running git-reactor check/radar/formal.
---

# git-reactor

Git-native, stateless CLI for progressive `.md` formalization and anti-drift governance. Git tree, index, and worktree are the single source of truth: zero replica sandboxes, zero `.jsonl` event logs. Derived SQLite index lives in `.git/reactor/index.sqlite` (never commit).

## Binary, Mode & Exit Codes

- Binary lookup: `git-reactor` on `PATH`, or `./target/release/git-reactor` / `./target/debug/git-reactor`.
- Set `REACTOR_AGENT=1` (or `--format toon`) for compact TOON v4.4 tabular output; `--format json` for pipelines; default is Human.
- `0`: pass, `warn`-only diagnostics, `radar`, `adopt`, `ack`, or valid `rule check-draft`.
- `1`: `enforce` rule / DAG invariant violation, cycle (`query --cycles`), or missing node (`inspect`/`adopt`/`ack`).
- `2`: CLI usage, frontmatter, path containment, `AGENTS.md` marker, rule TOML/schema, or `sql_assert` error.
- `3`: Git repository or environment error.

## Explicit Opt-In (`reactor: true`)

- Only `.md` files whose YAML frontmatter sets YAML 1.2 boolean `reactor: true` are governed.
- Minimal 3-line opt-in (`phase: chaos`, zero gates): `---\nreactor: true\n---`.
- Unmarked `.md`, `reactor: false`, and foreign-YAML `.md` (like this `SKILL.md` or `README.md`) are ignored cleanly.

## Commands (10 Orthogonal Primitives)

| Command | Purpose |
|---|---|
| `status [--all]` | Four-phase spectrum, roots, stones, frontier holes, active issues (`--all` shows `archived`) |
| `inspect <id\|path> [--at] [--base]` | Node metadata, sections, `depends_on`, `dependents`, transitive `impact`, `anchors` |
| `query [--dag\|--cycles\|--holes\|--phase\|--kind\|--all]` | Forward DAG layers, cycle check, open `[?...]` holes, filtered nodes |
| `check [--staged\|--base\|--at\|--cohesion\|--commit-msg]` | Deterministic AST, DAG ratchet, cohesion, and `.reactor/rules/` gates |
| `radar [--min-score\|--limit]` | Non-blocking semantic linter (`tier: "provisional"`, **always `exit 0`**) |
| `adopt <paths...> [--id] [--kind] [--subkind] [--phase]` | In-repo byte-preserving opt-in (`reactor: true`) for `.md` files |
| `ack [<id> [--dep <dep>] \| --all]` | Record upstream and `lattice` anchor BLAKE3 digests in `ack:` |
| `init [--force] [--no-hooks] [--no-agent]` | Provision `reactor.toml`, starter rule, `SKILL.md`, `AGENTS.md` block, and Git hooks |
| `rule <list\|schema\|check-draft>` | Discover operators, inspect parameter schemas, dry-run draft rules in memory |
| `formal [--backend native\|bend2]` | Finite-DAG check or `Bend 2` cold-path law verification |

## Turn-End Check Mandate

- Even when not running `git commit` (Git hooks inactive), run `REACTOR_AGENT=1 git-reactor check --cohesion` before finishing any turn that modifies governed `.md` specs or `lattice`-anchored files.

## Frontmatter Contract (`kind x phase`)

- `kind`: `chaos | premise | research | question | decision | spec | issue`
  - `question` requires `subkind: convergent | guiding`.
  - `issue` requires `subkind: bug | todo | plan` and `state: open | in_progress | done | deferred`.
- `phase`: `chaos -> exploring -> stone -> lattice | archived`
  - Never depend on `archived` nodes; `stone` and `lattice` never depend on `issue` or `guiding` questions.
  - Write **unidirectional `depends_on` only** (never hand-write `dependents`); put custom keys under `meta:`.
  - `lattice` nodes bind code/config via `anchors` and `co_change`, using `@pkg/` aliases from `Cargo.toml`, `package.json`, `tsconfig.json`, and `reactor.toml [aliases]`.

## Authoring `.reactor/rules/*.toml`

1. `REACTOR_AGENT=1 git-reactor rule list` — list certified operators and configured rules.
2. `REACTOR_AGENT=1 git-reactor rule schema <operator>` — inspect parameter schema and TOML template.
3. `REACTOR_AGENT=1 git-reactor rule check-draft /tmp/draft.toml` — dry-run in memory before saving.

## EARS Normative Prose & Guardrails

- Normative clauses: `When <trigger>, if <precondition>, the system shall / must not <action>.` with numeric+unit thresholds.
- `radar` findings are `tier: "provisional"` heuristics, never hard gates; `Bend 2` (`.reactor/laws/{LAWS,PROOF}.bend`) is `[experimental / bend-2.0.40]` for cold-path laws only.
- Under `REACTOR_AGENT=1`, never emit `Reactor-Override:` trailers in commit messages (`E_AGENT_SELF_OVERRIDE`).
