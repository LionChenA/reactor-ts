# reactor-ts

> Language: **English** | [简体中文](./README.zh-CN.md)

A deterministic, Git-native state-machine linter for natural-language programming and human-agent co-evolution, built on a platform-free TypeScript microkernel (`@reactor/core`) and standard plugins (`@reactor/builtins`, `@reactor/cli`).

## Why `reactor-ts`?

When humans and AI coding agents co-evolve design specifications alongside production code, documentation and implementation drift apart silently: a function's boundary condition changes without updating its specification, or a design premise is revised while downstream specs and code slices still encode the old invariant.

Whole-file hash checks create too much friction (editing a typo invalidates every link into that file), whereas embedding LLMs or neural models inside commit hooks introduces latency, non-determinism, and external runtime bloat.

`reactor-ts` models governed Markdown statements and source-code slices as a coupled dual-layer state machine:

- **On-Demand Single-Line Block Addressing (`^slug-id`)**: Only paragraphs or list items carrying an explicit trailing `^slug-id` enter block-digest tracking (`sha256` over normalized statement prose). Editing unanchored prose never triggers false-positive neighbor invalidation.
- **External Dual-Hash Ledger (`.reactor/ledger.toml`)**: Markdown files stay clean and human-readable (`[basis:: [[P-01#^p01-cap]]]`, `[anchors:: [fn](src/mod.ts#L1-L12)]`), while hash watermarks (`base_doc_tree`, `base_code_tree`) and recorded edge digests live in `.reactor/ledger.toml`. Every anchored edge resolves deterministically into `ALIGNED`, `DOC_AHEAD`, `CODE_AHEAD`, `CO_MODIFIED_UNVERIFIED`, or `UNRECORDED`.
- **Event-Boundary Closure & Paired Anchor Diffs**: Everyday worktree checks (`reactor check`) emit non-blocking warnings so active editing stays uninterrupted. Commit and CI boundaries (`reactor check --staged`, `reactor check --close`) escalate unresolved drift into blocking errors and emit side-by-side **Paired Anchor Diff** cards so a human or context-isolated reviewer agent can verify semantic equivalence before running `reactor sync --reviewed`.
- **Deterministic `<1s` Fast Track & Dual Output Modes**: Zero network calls and zero machine-learning dependencies on `main`. Outputs concise terminal summaries by default, or compact TOON (Token-Oriented Object Notation) v4.4 homogeneous scalar tables when `REACTOR_AGENT=1` is set (see [`R-03`](./docs/research/R-03-v12-light-header-and-toon-contracts.md)), or `--format json`.

## Installation

### Prebuilt Standalone Binaries (macOS & Linux)

Download the archive for your platform (`reactor-0.1.0-darwin-arm64.tar.gz`, `reactor-0.1.0-darwin-x64.tar.gz`, `reactor-0.1.0-linux-x64.tar.gz`, or `reactor-0.1.0-linux-arm64.tar.gz`) from the GitHub Releases page, verify its checksum against `SHA256SUMS`, extract it, and place `reactor` on your `PATH`:

```bash
# Verify archive checksum (use `sha256sum -c --ignore-missing SHA256SUMS` on Linux)
shasum -a 256 -c --ignore-missing SHA256SUMS

tar -xzf reactor-0.1.0-darwin-arm64.tar.gz
mv reactor-0.1.0-darwin-arm64/reactor /usr/local/bin/reactor  # or ~/.local/bin/reactor
reactor --version
```

### Build from Source

Requires **Bun `>= 1.4.5`**:

```bash
git clone https://github.com/LionChenA/reactor-ts.git
cd reactor-ts
bun install
bun run build:cli
./dist/reactor --version
```

## 3-Minute Quickstart

### 1. Explore the Bundled Day-0 Example

Run `reactor` directly against [`examples/minimal-day0/`](./examples/minimal-day0/README.md):

```bash
bun packages/cli/src/index.ts status --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts inspect S-01-retry-policy --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts check --close --source fs --root examples/minimal-day0
```

See [`examples/minimal-day0/README.md`](./examples/minimal-day0/README.md) to copy the workspace into `/tmp`, modify `src/retry.ts`, and watch `check --close` surface a `CODE_AHEAD` Paired Anchor Diff card.

### 2. Initialize `reactor` in Your Own Repository

```bash
# 1. Provision reactor.toml, .reactor/ledger.toml, and .reactor/SKILL.md
reactor init

# 2. Create a sample source file and a governed Markdown specification
mkdir -p docs src

cat << 'EOF' > src/cache.ts
export function evictOldest<K, V>(
  entries: Map<K, V>,
  limit: number,
): void {
  while (entries.size > limit) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}
EOF

cat << 'EOF' > docs/S-01-cache.md
---
reactor: true
phase: exploring
kind: spec
---

# S-01 Bounded Cache Eviction

`evictOldest(entries, limit)` drops entries beyond `limit` in insertion order [anchors:: [evictOldest](../src/cache.ts#L1-L10)]. ^s01-evict
EOF

# 3. Inspect drift & Paired Anchor Diff cards at the closure boundary
reactor check --close --format json

# 4. After auditing semantic alignment between statement and code slice, record the baseline
reactor sync --reviewed
reactor check --close
```

## CLI Commands

| Command | Purpose | Key Options |
| :--- | :--- | :--- |
| `reactor init` | Initialize `reactor.toml`, `.reactor/ledger.toml`, and `.reactor/SKILL.md` | `--force`, `--root <dir>` |
| `reactor status` | Summarize dual-hash watermarks, phase counts, open plans, and drift counts | `--root <dir>`, `--format human\|toon\|json` |
| `reactor inspect <target>` | Show block digests, outgoing edges, and incoming backlinks for a doc, `doc#^slug`, or file | `--root <dir>`, `--format human\|toon\|json` |
| `reactor check` | Run pipeline diagnostics (`worktree` non-blocking by default; blocking at closure gates) | `--close`, `--staged`, `--strict`, `--rev <rev>`, `--up-to <stage>` |
| `reactor sync [targets...]` | Advance `.reactor/ledger.toml` digests and watermarks after audit | `--reviewed`, `--root <dir>` |

Exit codes: `0` (clean / non-blocking warnings only), `1` (blocking diagnostics or missing target), `2` (CLI argument or `reactor.toml` / `.reactor/ledger.toml` schema error), `3` (Git or filesystem input error). Set `REACTOR_AGENT=1` to default `--format` to `toon`.

## Architecture & Self-Hosted Design Graph

```text
packages/
  core/       @reactor/core     — Platform-free TypeScript microkernel (Node, Location, Edge, Diagnostic + 3-stage pipeline)
  builtins/   @reactor/builtins — Standard Milestone 1 (v0.1.0) plugins (Git/FS inputs, light frontmatter, ledger, closure, Paired Anchor Diff, TOON)
  cli/        @reactor/cli      — 5-command stateless CLI shell & single-file executable entrypoint
docs/                           — Canonical English self-hosted design graph (governed by .reactor/ledger.toml)
  zh-CN/                        — 1:1 Simplified Chinese mirror (verified in CI)
examples/minimal-day0/          — Self-contained Day-0 quickstart workspace
skills/reactor-ts/              — Reusable AI agent closure & Paired Anchor Diff audit protocol
```

`reactor-ts` governs its own architecture specifications using `@reactor/cli` (`bun run check:reactor`). Browse the full design graph in [`docs/README.md`](./docs/README.md) (English) or [`docs/zh-CN/README.md`](./docs/zh-CN/README.md) (简体中文):

- **Foundational Premises (`P-01..P-08`)**: Co-evolution context, drift failure modes, three-layer state-machine model, minimal-core principles, and single-line `^slug-id` block addressing.
- **Technical Research & Specifications (`R-01..R-03`, `S-01..S-02`)**: Cordis v4 & Bun single-binary benchmarks, hexagonal plugin firewall (`@reactor/core` spec `S-01`), and M1 dual-hash ledger & CLI specification (`S-02`).
- **Roadmap & Open Research Questions (`I-01..I-03`, `Q-01..Q-03`)**: M1–M4 evolution roadmap and open M2–M4 design questions on macro-sparse/locally-dense graphs (`Q-01`), early cutoff & formal rule operators (`Q-02`), and link syntax ergonomics & decentralized plugin schemas (`Q-03`).

## Community & Governance

- Contribution workflow & architecture invariants: [`CONTRIBUTING.md`](./CONTRIBUTING.md)
- Vulnerability disclosure & trust boundaries: [`SECURITY.md`](./SECURITY.md)
- Release history: [`CHANGELOG.md`](./CHANGELOG.md)
- Academic & software citation metadata: [`CITATION.cff`](./CITATION.cff)
- Third-party dependency & binary notices: [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)

## License

`reactor-ts` is dual-licensed to match the distinct reuse norms of software and technical specifications:

- **Source code, tests, scripts, examples, and configuration** (everything outside `docs/`): Licensed under the [MIT License](./LICENSE).
- **Documentation under `docs/`** (including translations under `docs/zh-CN/`): Licensed under the [Creative Commons Attribution 4.0 International (`CC-BY-4.0`)](./docs/LICENSE) license.
