---
reactor: true
kind: spec
phase: stone
---
# S-01 · `@reactor/core` Minimal Microkernel Architecture Specification

> Language: **English** | [简体中文](../zh-CN/specs/S-01-reactor-core-microkernel.md)

> Defines the `@reactor/core` paradigm selection, symmetric input/output contracts (`Snapshot` Input Adapter ⇄ three-stage pure pipeline ⇄ `RunResult` + `Renderer`), `Core Façade` API, and fault-isolation invariants (shared glossary in `docs/GLOSSARY.md`). ^s01f10
> Upstream Basis: [basis:: [[P-03-rq#^a3f109]]] · [basis:: [[P-04-philosophy#^b4e201]]] · [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[R-01-cordis-v4-bun-compatibility#^1f7c32]]] · [basis:: [[R-02-plugin-driven-microkernel-paradigm#^2d9a45]]]
> Promoted to `phase: stone` alongside upstream premises `P-01..P-08` and `S-02` for the `v0.1.0` release baseline.

## 1. Paradigm Selection, Exclusions & Reversible Fallback

- **Adopted Paradigm (Option 3 · Plugin-Driven Hexagonal Microkernel)**: Pin unmodified `"cordis": "4.0.0-rc.14"` beneath a thin `Core Façade`; input adapters (FS/Git), whitelists, relation extractors, graph indexing, digest ledgers, closure analyzers, exit policies, and renderers mount as equal standard plugins with zero kernel privilege.

- **Explicit Exclusions**: (1) No forking `cordis` (`1,735` LOC); (2) no `@cordisjs/loader@1.0.0-rc.11` or server HMR (incompatible with Bun and unneeded by a stateless CLI, `R-01`); (3) no multi-source `collect` stage inside the core pipeline (replaced by immutable outer `Snapshot` adapters); and (4) no mandatory `ReactorService` base class in M1.

- **Reversible Fallback**: Maintaining the dependency firewall (plugins never `import "cordis"`) bounds a future swap to a ~200-LOC custom synchronous kernel strictly inside `@reactor/core` (~2–4 person-days, zero plugin rewrites).

## 2. Shared Data Vocabulary (Four Primitives + Symmetric `RunInput` / `RunResult`)

`@reactor/core` defines only the four pure data primitives (`Node`, `Location`, `Edge`, `Diagnostic`) and the symmetric read-only interfaces (`Snapshot`, `ChangeSet`, `RunInput`, `RunResult`) with zero I/O or domain assumptions [anchors:: [types.ts](../../packages/core/src/types.ts#L7-L62)] ^s01a01

```ts
export interface Node {
  readonly uri: string;
  readonly kind: "doc" | "state";
  readonly digest: string;
  readonly content?: string;
  readonly meta?: Record<string, unknown>;
}
export interface Location {
  readonly uri: string;
  readonly anchor?: string;
  readonly lineStart?: number;
  readonly lineEnd?: number;
}
export interface Edge {
  readonly from: Location;
  readonly to: Location;
  readonly kind: "doc-doc" | "doc-state";
  readonly rel: string;
  readonly meta?: Record<string, unknown>;
}
export interface Diagnostic {
  readonly code: string;
  readonly level: "info" | "warn" | "error";
  readonly at: Location;
  readonly related?: readonly Location[];
  readonly message: string;
  readonly hint?: string;
}
export interface Snapshot {
  readonly nodes: readonly Node[];
  readContent(uri: string): Promise<string | undefined>;
  readonly meta?: Readonly<Record<string, unknown>>;
}
export interface ChangeSet { readonly rev: string; readonly touchedUris: readonly string[]; }
export interface RunInput {
  readonly snapshot: Snapshot;
  readonly base?: Snapshot;
  readonly history?: readonly ChangeSet[];
}
export interface RunResult {
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  readonly diagnostics: readonly Diagnostic[];
  readonly meta?: Record<string, unknown>;
}
```

## 3. `Core Façade` Public API & Five Normative Invariants

Plugins use functional `definePlugin()` with explicit `ctx.provide()` / `ctx.effect()`, extending `Services` via TypeScript declaration merging:

```ts
export interface Services {}
export type StageName = "filter" | "extract" | "analyze";
export type Cleanup = () => void | Promise<void>;

export interface ReactorContext extends Readonly<Services> {
  provide<K extends string & keyof Services>(name: K, service: Services[K]): void;
  effect(fn: () => void | Cleanup): void;
  isolate<K extends string & keyof Services>(...keys: K[]): ReactorContext;
  readonly input: InputAdapterRegistry;
  readonly stage: StageRegistry;
  readonly renderer: RendererRegistry;
}

export interface PluginDef<C = void> {
  readonly name: string;
  readonly inject?: ReadonlyArray<keyof Services>;
  readonly apply: (ctx: ReactorContext, config: C) => void | Cleanup | Promise<void | Cleanup>;
}

export function definePlugin<C = void>(def: PluginDef<C>): PluginDef<C>;
export function createMemorySnapshot(nodes: readonly Node[], meta?: Readonly<Record<string, unknown>>): Snapshot;
export function createReactor(): ReactorHost;
```

Five normative invariants govern `@reactor/core`:
1. **Dependency Firewall**: Every plugin imports runtime and type APIs exclusively from `@reactor/core` and never imports `"cordis"` directly.
2. **Zero Platform & Zero Domain Intrusion**: `@reactor/core` never calls filesystem, Git subprocess, `Bun.*`, `node:*`, or `process.exit()` APIs, and hardcodes zero frontmatter schemas, phase enums, or exit codes.
3. **Strict Dual-Graph Orthogonality**: Plugins process repository `.md` and code files strictly as `Node[]` in the `Data Graph` and never register documents as Cordis Fibers.
4. **Guard `R-01`'s Three Cordis v4 Sharp Edges**: `validateReturned` normalizes `undefined` and `null` to `undefined`, accepts plain synchronous `Cleanup` functions, and throws `ReactorPluginReturnError` when a plugin returns a bare `AsyncFunction` or any non-function value (such as a plain object or array) [anchors:: [validateReturned](../../packages/core/src/facade.ts#L48-L57)] ^s01a02
   `boot()` awaits every registered Fiber and asserts each reached `FIBER_ACTIVE`, rethrowing `ReactorPluginReturnError` or `ReactorBootError` on `FIBER_FAILED` (wrapping other causes in `ReactorBootError`) and throwing `ReactorBootError` for any remaining non-`ACTIVE` state (annotating `FIBER_PENDING` as missing or circular `inject`) [anchors:: [boot](../../packages/core/src/facade.ts#L93-L110)] ^s01a03
5. **Service-Only Plugin Isolation over Workspace Copies**: Plugin-level `ctx.isolate()` isolates service instances only; `makeFailFastStage`, `makeFailFastInput`, and `makeFailFastRenderer` throw `ReactorBootError` if a plugin registers `stage` (`filter`/`extract`/`analyze`), `input`, or `renderer` hooks on an isolated plugin context [anchors:: [makeFailFast](../../packages/core/src/context.ts#L66-L93)] ^s01a04

## 4. Symmetric Input/Output Adapters & Three-Stage Read-Only Pipeline

- **Input Adapters (Outside Pipeline)**: Adapters register on `ctx.input.register(name, fn)` and materialize immutable `RunInput` values via `host.load(name)` (throwing `ReactorInputError` when missing or failing while validating unique `Node` URIs); downstream plugins read file contents strictly through `input.snapshot.readContent(uri)`.

- **Three-Stage Read-Only Pipeline**: `run()` asserts unique `Node` URIs on `snapshot` and optional `base`, executes `filter → extract → analyze` in order with optional `upTo` truncation, fails fast with `ReactorStageError` when `filter` or `extract` throws, and isolates `analyze` exceptions into `core/analyzer-failed` (`level: "warn"`) diagnostics [anchors:: [run](../../packages/core/src/facade.ts#L127-L169)] ^s01a05

- **Output Renderers (Outside Pipeline)**: `run()` returns pure `RunResult` data, while formatters register on `ctx.renderer.register(format, fn)` and execute via `host.render(result, format)` (throwing `ReactorRenderError` when missing or failing).

## 5. Plugin Authoring Contract (Three Roles & Six Disciplines)

Domain capabilities mount strictly as **Service Plugins**, **Adapter / Stage Plugins**, or **Preset Plugins** (`R-02`), honoring six rules: (1) explicit `inject` dependencies; (2) reversible `ctx.effect()` teardowns; (3) inter-plugin communication solely via core primitives or declared `Services`; (4) clean toggle degradation; (5) lightweight `apply()` wiring with deferred `load`/`run` I/O; and (6) zero mutations to `process.exit()`, `process.cwd()`, or raw `console.log()`.
