# Contributing to `reactor-ts`

Thank you for your interest in contributing to `reactor-ts`.

## Scope & `v0.1.0` Expectations

`reactor-ts` keeps its `@reactor/core` microkernel frozen and small while evolving standard plugins and open research questions deliberately:

- **Bug fixes, diagnostic clarity, test coverage, and documentation fixes** are welcome directly as pull requests (or via an issue first if behavior changes).
- **New architectural features, schema extensions, or M2–M4 research directions** (such as the open design questions tracked in [`Q-01`](./docs/questions/Q-01-dual-density-lifecycle-and-code-as-restatement.md), [`Q-02`](./docs/questions/Q-02-anti-friction-cascade-cutoff-and-rule-operators.md), and [`Q-03`](./docs/questions/Q-03-link-ergonomics-density-and-plugin-config.md)) should start with a GitHub Issue discussion before implementation so we verify alignment with the microkernel and fast-track constraints.

## Pull Request Workflow

1. Open or reference a GitHub Issue (`type:bug`, `type:feature`, `type:design`, or `type:chore`).
2. Create a branch from `main` named `feat/<id>-<slug>`, `fix/<id>-<slug>`, `docs/<id>-<slug>`, or `chore/<id>-<slug>`.
3. Keep commits atomic. Every commit touching governed docs or anchored source slices must keep `reactor check --staged` (or `bun packages/cli/src/index.ts check --staged` if no global binary is installed) free of blocking errors (`0 errors`).
4. Open a pull request against `main` linking the issue (`Closes #<id>`). Direct pushes to `main` are disabled; all changes merge via squash after CI passes.

## Architecture Invariants

CI enforces three hard structural boundaries across the workspace:

- **`@reactor/core` stays 100% platform-free**: No `node:*` or bare Node built-in imports, and no `Bun.*` globals inside `packages/core/src` (`"types": []`).
- **Cordis dependency firewall**: Plugins in `@reactor/builtins`, `@reactor/cli`, or external packages never import `cordis` directly; they depend exclusively on `@reactor/core` abstractions (`definePlugin`, `createReactor`, `Services`).
- **Fast-track `<1s` budget & heavy-plugin isolation**: Default `@reactor/builtins` plugins remain deterministic, zero-network, and lightweight. Any extension requiring external runtimes, ML models, or heavy native toolchains lives in an isolated package or experimental branch.

## Self-Hosting & Bilingual Documentation Discipline

This repository self-hosts its own design graph under `docs/` using `@reactor/cli` and `.reactor/ledger.toml`:

- **Canonical English & 1:1 Chinese Mirror**: Canonical governed documents (`reactor: true`) live under `docs/**`. Every Markdown file under `docs/**` has a 1:1 Simplified Chinese mirror at `docs/zh-CN/**` (`reactor: false`, `translation_of: "docs/<rel>"`) with identical `^slug-id` block anchors. CI runs an automated parity check across both trees.
- **Ledger Closure & Paired Anchor Diff Audit**: Whenever a change modifies a governed `^slug-id` statement or an `[anchors:: ...]` code slice (`DOC_AHEAD`, `CODE_AHEAD`, or `CO_MODIFIED_UNVERIFIED`), run `REACTOR_AGENT=1 bun packages/cli/src/index.ts check --close --format json`, audit every `paired_diffs` card to confirm semantic equivalence between prose and implementation, and only then advance `.reactor/ledger.toml` via `bun packages/cli/src/index.ts sync --reviewed` (see [`skills/reactor-ts/SKILL.md`](./skills/reactor-ts/SKILL.md)).

## Local Development Setup

Prerequisite: **Bun `>= 1.4.5`**.

```bash
bun install
git config core.hooksPath .githooks

bun run typecheck
bun test
bun run check:reactor
```

Optional maintainer smoke tests against an external predecessor corpus (`AGENT_REACTOR_ROOT`) skip automatically when that environment variable is unset. For release tagging, `.github/workflows/release.yml` requires the Git tag version (without the leading `v`, including any pre-release suffix such as `0.1.0-rc.1`) to match `reactor --version` verbatim.

## Licensing of Contributions

`reactor-ts` uses an explicit dual-license boundary (Inbound = Outbound):

- Contributions to **source code, tests, scripts, examples, and configuration** (everything outside `docs/`) are licensed under the [MIT License](./LICENSE).
- Contributions to **documentation under `docs/`** (including translations under `docs/zh-CN/`) are licensed under the [Creative Commons Attribution 4.0 International (`CC-BY-4.0`)](./docs/LICENSE) license.

By submitting a pull request, you confirm that you have the right to submit your contribution under these terms.
