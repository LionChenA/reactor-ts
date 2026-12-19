---
reactor: true
kind: research
phase: stone
observed_at: "2026-11-27"
method: "Empirical probe scripts on Apple M1 / macOS arm64 / Bun 1.4.2, static inspection of unpacked cordis@4.0.0-rc.14 and @cordisjs/loader@1.0.0-rc.11 artifacts, and cross-verification against npm metadata and official Bun issues"
scope: "cordis@4.0.0-rc.14 capability bounds, Bun 1.4.2 runtime and single-file binary compilation compatibility, @cordisjs/loader HMR incompatibility root causes, and build-vs-wrap architectural trade-offs"
sources:
  - "https://registry.npmjs.org/cordis/4.0.0-rc.14"
  - "https://registry.npmjs.org/@cordisjs/loader/1.0.0-rc.11"
  - "https://github.com/oven-sh/bun/issues/41168"
  - "https://github.com/oven-sh/bun/issues/49501"
  - "https://arxiv.org/abs/2608.25512"
---
# R-01 · `cordis@4.0.0-rc.14` Capability Bounds & Bun 1.4.2 Compatibility Study

> Language: **English** | [简体中文](../zh-CN/research/R-01-cordis-v4-bun-compatibility.md)

> Distilled from archived local historical research branch `research/cordis-v4-bun-compat` (commit `9f9bea0`; full 260-line probe log available via `git show research/cordis-v4-bun-compat:research/cordis-v4-bun-compat.md`).
> Evidence tags: `[Measured]` on Apple M1 / macOS arm64 / Bun `1.4.2`; `[Source]` from unpacked `node_modules/cordis/lib/index.js` (`1,735` lines); `[Docs]` from primary registry metadata and issue trackers.

## 1. Package Footprint & Platform Portability

- **Meta-Framework Positioning `[Docs]`**: `cordis` models spatiotemporal plugin composability; theoretical formalization appears in preprint `arXiv:2608.25512` (un-refereed preprint, cited strictly as architectural background).

- **Zero Platform Coupling `[Measured+Source]`**: `cordis@4.0.0-rc.14` ships pure ESM (`lib/index.js`, `56.7 KB`) depending only on `cosmokit ^1.8.1` (zero transitive dependencies) and `@standard-schema/spec ^1.1.0` (type contracts), with 7 imports from `"cosmokit"`, **0 imports of `node:*`, `process.*`, or `AbortController`**, and all four `@cordisjs/*` peers marked `optional: true`.

- **Bun Startup & Single-Binary Compilation `[Measured]`**: Median cold process startup rises from `7.3 ms` (empty) to `10.6 ms` (`+3.3 ms` marginal) when importing `cordis`; 300 synchronous plugin activations average `0.042 ms`; `bun build --compile` succeeds (`exit 0`) with `+0.05 MB` binary delta (`59.4 MB` vs `59.3 MB`) and intact `Context`/`Service`/`inject` lifecycle cascades. ^1f7c32

## 2. Capability Boundaries: Supported vs. Excluded

### 2.1 Verified Core Capabilities `[Measured+Source]`

- **Six-State Fiber Lifecycle**: `FiberState = PENDING(0) / LOADING(1) / ACTIVE(2) / FAILED(3) / DISPOSED(4) / UNLOADING(5)`, supporting function, `Service` class, and object plugins.

- **Reversible Effects (Temporal Composability)**: `ctx.effect()` callbacks and plugin cleanup functions run in strict reverse registration order on `dispose()`, supporting partial subtree teardown.

- **Reactive Dependency Cascades (Spatial Composability)**: Plugins declaring `inject` activate once providers become ready and unload in reverse order before an upstream provider disposes; `ctx.isolate(key)` partitions named service instances within one process.

- **Fault Containment**: A throwing plugin transitions its own Fiber to `FAILED` without crashing sibling Fibers; circular `inject` dependencies stay `PENDING` without deadlocking; duplicate `provide` calls in one scope fail synchronously.

### 2.2 Explicit Exclusions & v4 Sharp Edges `[Measured+Source+Docs]`

- **Exclude `@cordisjs/loader@1.0.0-rc.11` and Server HMR**: Its `getInternalLoader()` path relies on Node `--expose-internals` and V8 native symbols (`node-addon-require-builtin`), which are unsupported on Bun (`oven-sh/bun#41168` closed duplicate, `#49501` open) and unnecessary for a stateless CLI snapshot engine.

- **Three v4 Sharp Edges Guarded by `Core Façade` `[Measured]`**:
  1. Returning a plain object from `apply()` throws `TypeError: Invalid effect` in Cordis (services must register via `ctx.provide()`).
  2. In raw Cordis `[Service.init]()` (wrapped by `@reactor/core`'s `definePlugin`), returning a bare `async () => {}` function (`AsyncFunction`, where `"then" in fn === false`) is silently misclassified by Cordis as a synchronous teardown callback; async initialization must return a `Promise` resolving to `void` or a synchronous `Cleanup`.
  3. In raw Cordis `await ctx.use(...)` (wrapped by `@reactor/core`'s `boot()`), settlement waits only for inertia without guaranteeing `ACTIVE` state (starved `PENDING` fibers settle in `0.00 ms`); `boot()` must explicitly assert every registered Fiber reached `ACTIVE`.

- **Dual-Graph Orthogonality & Exact Version Pinning**: Repository `.md` and code files belong strictly to the `Data Graph` (never Cordis Fibers), and `@reactor/core` pins exact `"4.0.0-rc.14"` without `^` or `~` ranges.

## 3. Architectural Options & Selection

| Option | Approach | Rationale | Reversal Cost |
| :--- | :--- | :--- | :--- |
| **Option 1 (Rejected)** | Fork and patch `cordis` (`1,735` LOC) | Loses upstream fixes while inheriting maintenance of a 6-state Fiber runtime | High (divergent fork) |
| **Option 2 (Fallback)** | Custom ~200-LOC synchronous microkernel | Zero `rc` dependency, but risks re-inventing partial Cordis isolation/async semantics later | Bidirectional with Option 3 (~2–4 person-days) |
| **Option 3 (Adopted)** | Pin stock `cordis@4.0.0-rc.14` + thin `Core Façade` + everything-is-a-plugin | Negligible `+3.3 ms` / `+0.05 MB` overhead; façade seals all 3 sharp edges cleanly | **Low** if plugins never `import "cordis"` directly |

## 4. Primary Sources

- `cordis@4.0.0-rc.14` npm registry metadata: <https://registry.npmjs.org/cordis/4.0.0-rc.14>
- `@cordisjs/loader@1.0.0-rc.11` npm registry metadata: <https://registry.npmjs.org/@cordisjs/loader/1.0.0-rc.11>
- Bun tracking issues (`#41168`, `#49501`): <https://github.com/oven-sh/bun/issues/41168>, <https://github.com/oven-sh/bun/issues/49501>
- Cordis preprint (un-refereed): <https://arxiv.org/abs/2608.25512>
