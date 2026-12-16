# Contributing

## Workflow

1. Find or open a GitHub Issue (`type:feature`, `type:bug`, `type:design`, or `type:chore`).
2. Branch from `main` as `feat|fix|docs|chore/<issue-id>-<slug>`.
3. Commit and push your branch, then open a PR whose body links the issue (`Closes #<id>`).
4. CI must be green on the PR; the maintainer reviews and squash-merges.
5. Merges are squash-only, and the feature branch is deleted automatically.

Direct pushes to `main` are not allowed. While this repository is private this
is a team convention; it is enforced with branch Rulesets once the repository
becomes public (GitHub Free does not offer Rulesets on private repositories).

## Architecture invariants

- `@reactor/core` stays platform-free: no `node:*` or bare Node builtin
  imports, no Bun globals. CI enforces this.
- Plugins, builtins, and the CLI never import `cordis` directly; they depend
  only on `@reactor/core` abstractions. CI enforces this.
- Heavy or runtime-specific plugins live in their own `packages/<name>`
  package.

## Local checks

```bash
bun install
bun run typecheck
bun test
bun run check:reactor
```

Optional git hook (`pre-commit` running `reactor check --staged`):

```bash
git config core.hooksPath .githooks
```
