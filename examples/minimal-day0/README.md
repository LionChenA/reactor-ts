# Minimal Day-0 Example

This self-contained workspace demonstrates how `reactor-ts` links a design premise (`docs/P-01-reliability.md`), an engineering specification (`docs/S-01-retry-policy.md`), and a TypeScript implementation (`src/retry.ts`) through an external ledger (`.reactor/ledger.toml`).

## 1. Inspect & Verify Clean State In-Place

From the `reactor-ts` repository root:

```bash
bun packages/cli/src/index.ts status --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts inspect S-01-retry-policy --source fs --root examples/minimal-day0
bun packages/cli/src/index.ts check --close --source fs --root examples/minimal-day0
```

## 2. Try Triggering a Four-Quadrant Drift & Paired Anchor Diff

Copy the workspace into `/tmp` as an independent Git repository so you can modify files freely:

```bash
cp -R examples/minimal-day0 /tmp/reactor-day0-demo
git -C /tmp/reactor-day0-demo init -q
git -C /tmp/reactor-day0-demo add .
git -C /tmp/reactor-day0-demo commit -qm "chore: initial day-0 baseline"
```

Now edit `/tmp/reactor-day0-demo/src/retry.ts` (for example, change `MAX_BACKOFF_MS = 30_000` to `60_000`) without updating `docs/S-01-retry-policy.md`, then run:

```bash
# In-flight worktree check: non-blocking info note while editing (exit 0)
bun packages/cli/src/index.ts check --root /tmp/reactor-day0-demo

# Event-boundary closure check: surfaces CODE_AHEAD error + Paired Anchor Diff card
REACTOR_AGENT=1 bun packages/cli/src/index.ts check --close --format json --root /tmp/reactor-day0-demo
```

After updating the specification statement (or reverting the code mismatch) and verifying semantic alignment, advance the ledger:

```bash
bun packages/cli/src/index.ts sync --reviewed --root /tmp/reactor-day0-demo
bun packages/cli/src/index.ts check --close --root /tmp/reactor-day0-demo
```
