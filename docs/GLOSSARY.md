# GLOSSARY · `reactor-core` Domain Model & Shared Terminology

> Language: **English** | [简体中文](./zh-CN/GLOSSARY.md)

> This glossary defines the minimal shared vocabulary required by the `@reactor/core` microkernel substrate; normative contracts live in [S-01 · `@reactor/core` Microkernel Architecture Specification](./specs/S-01-reactor-core-microkernel.md), and long-term paradigm and compatibility studies live in [R-01](./research/R-01-cordis-v4-bun-compatibility.md) and [R-02](./research/R-02-plugin-driven-microkernel-paradigm.md).

## 1. Architectural Layers & Dual-Graph Orthogonality

| Term | Definition | Strict Boundary (Never Conflate) |
| :--- | :--- | :--- |
| **Plugin Graph** | Runtime service dependency graph managed by `cordis@4.0.0-rc.14`, where nodes are plugins/services and edges are declarative `provide` / `inject` dependencies | Typically tens of nodes; repository `.md` documents and source files must **never** be registered as Cordis Fibers |
| **Data Graph** | Pure in-memory data graph representing relationships among `.md` documents and between `.md` documents and code/config files via `Node` and `Edge` values | Computed and queried in memory by higher-level graph plugins (`GraphService`) over core types without entering the host container |
| **Core Façade** | Thin wrapper around pinned `cordis@4.0.0-rc.14` (without forking Cordis) that enforces `definePlugin` return contracts, post-boot `ACTIVE` assertions, and `cordis` API isolation | Zero I/O, zero domain rules, zero hardcoded exit codes; plugins import only `@reactor/core` and never `import "cordis"` directly |
| **Service Plugin** | Equal-footing behavioral unit mounted on the Core Façade that declares dependencies via `inject`, exposes services via `provide`, and registers teardown via `effect` | **Everything is a plugin**: graph indexing, digest ledgers, whitelists, Git inputs, link extractors, semantic probes, exit policies, and renderers carry no kernel privilege |
| **Isolate Scope** | Service-instance isolation boundary backed by Cordis `isolate`, enabling multiple independent plugin configurations within a single process | Isolates service instances in memory without copying repository workspaces on disk |
| **Input Adapter & Snapshot** | Standalone input plugin registered on `ctx.input` that materializes external state (FS, Git worktree/staged/rev, or in-memory fixtures) into an immutable `Snapshot` and `RunInput` | Lives **outside** the read-only pipeline, preventing multi-source collisions and forbidding downstream plugins from bypassing `readContent(uri)` |
| **RunResult** | Sole output structure `{ nodes, edges, diagnostics, meta? }` returned by the three-stage read-only pipeline (`filter → extract → analyze`) | Zero string formatting and zero exit-code coupling; consumed directly by callers, tests, and `Renderer` plugins |
| **Renderer Adapter** | Standalone presentation plugin registered by format name on `ctx.renderer` that formats a `RunResult` into a string (`human`, `toon`, `json`) | Lives **outside** the read-only pipeline so terminal layout never leaks into core data flow |

## 2. Four Irreducible Data Primitives (Core Shared Vocabulary)

A type enters `@reactor/core` **only when at least two independent plugins must interoperate through it**. The primitives below are pure TypeScript data contracts with zero runtime domain logic:

```ts
export interface Node {
  readonly uri: string;            // Normalized repo-relative path or object URI
  readonly kind: "doc" | "state";  // doc = Markdown document; state = read-only code/config/other file
  readonly digest: string;         // Content digest computed by the input adapter
  readonly content?: string;       // Optional preloaded text (prefer lazy Snapshot.readContent)
  readonly meta?: Record<string, unknown>;
}

export interface Location {
  readonly uri: string;            // Owning Node URI
  readonly anchor?: string;        // Optional block/heading/symbol anchor (e.g. ^slug-id or symbol)
  readonly lineStart?: number;     // Optional 1-based start line
  readonly lineEnd?: number;       // Optional 1-based end line
}

export interface Edge {
  readonly from: Location;         // Unidirectional outgoing source (no manual backlinks in files)
  readonly to: Location;           // Target location
  readonly kind: "doc-doc" | "doc-state";
  readonly rel: string;            // Open relation name (e.g. basis / anchors / plans / supersedes / mentions)
  readonly meta?: Record<string, unknown>;
}

export interface Diagnostic {
  readonly code: string;           // Machine-readable diagnostic code (plugin-namespaced)
  readonly level: "info" | "warn" | "error";
  readonly at: Location;           // Primary diagnostic location
  readonly related?: readonly Location[];
  readonly message: string;        // Human- and Agent-readable explanation
  readonly hint?: string;          // Optional single-step remediation hint
}

export interface Snapshot {
  readonly nodes: readonly Node[];
  readContent(uri: string): Promise<string | undefined>;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface ChangeSet {
  readonly rev: string;
  readonly touchedUris: readonly string[];
}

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

## 3. Concepts Explicitly Excluded from `@reactor/core` (Plugin-Only)

None of the capabilities below may enter `@reactor/core` types or façade logic; all are implemented by plugins over the four primitives:

- **Graph queries and topological operators** (reverse lookup, cycle detection, impact closure): owned by `GraphService`; acyclicity rules per `Edge.rel` are configuration-driven.
- **Dual-tree digest ledgers and staleness classification** (`(base_doc_tree, base_code_tree)`, block digests, 1-hop `stale`, four-quadrant anchor drift): owned by `LedgerService` and closure analyzers.
- **Opt-in admission filtering** (strict `reactor: true` frontmatter whitelist or glob selection): owned by filter plugins.
- **Gate and exit-code policies**: `@reactor/core` only reports `Diagnostic` records; CLI shells or policy plugins map diagnostics to process exit codes.
- **Semantic probes, input sources (Git/FS), dual-mode renderers, and higher-order formal verification** (`Lean`, declarative rule operators): all remain external or built-in plugins.

## 4. Zero-Bloat Mapping from Premises (`docs/premises/P-01..P-08`)

- **Intentional State vs. Executable State**:
  - **Intentional State / Index Graph** (`P-03`, `P-07`) maps directly to `Node.kind: "doc"`; **Executable State** maps to the physical classification tag `Node.kind: "state"` with zero extra kernel types.
  - **On-demand single-line `^slug-id` block addressing** (`P-08`) maps to `Location.anchor` (`#^slug-id`), and the five default relations (`basis / anchors / plans / supersedes / mentions`) map to `Edge.rel: string`.
  - **External dual-tree waterlines `(base_doc, base_code)`, block-digest ledgers, and event-boundary closure checks** (`P-07`, `S-02`) live entirely in `@reactor/builtins` and `@reactor/cli`, keeping `@reactor/core` 100% read-only.
- **Phase Boundary Discipline**: `docs/premises/P-01..P-08`, `docs/research/R-01..R-03`, and `docs/specs/S-01..S-02` are frozen at `phase: stone` for `v0.1.0`; `docs/questions/Q-01..Q-03` and `docs/issues/I-01..I-03` remain `phase: exploring` (with `I-02` and `I-03` at `state: done`).
