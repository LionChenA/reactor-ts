---
reactor: true
kind: research
phase: stone
observed_at: "2026-11-27"
method: "Primary source review of O'Reilly Microkernel Architecture chapters, Eclipse Plug-in Architecture notes, Koishi disposable/service documentation, cordis-v3-plugin-dev audit checklist, and the Cordis preprint"
scope: "Microkernel and plugin-driven architecture principles, extension-point contracts and lazy activation, spatiotemporal composability with reversible effects, and Core-vs-Plugin design guardrails"
sources:
  - "https://www.oreilly.com/library/view/software-architecture-patterns/9781098134280/ch04.html"
  - "https://www.oreilly.com/library/view/fundamentals-of-software/9781492043447/ch12.html"
  - "https://www.oreilly.com/library/view/contributing-to-eclipse/0321205758/"
  - "https://www.eclipse.org/articles/Article-Plug-in-architecture/plugin_architecture.html"
  - "https://koishi.chat/zh-CN/cookbook/design/disposable"
  - "https://koishi.chat/zh-CN/guide/plugin/service"
  - "https://github.com/koishijs/skills/blob/master/skills/cordis-v3-plugin-dev/SKILL.md"
  - "https://arxiv.org/abs/2608.25512"
---
# R-02 · Plugin-Driven Microkernel Paradigm & Core / Plugin Design Guide

> Language: **English** | [简体中文](../zh-CN/research/R-02-plugin-driven-microkernel-paradigm.md)

> Architectural reference synthesizing primary literature on microkernel systems and Cordis spatiotemporal composability into concrete design rules and review checklists for `reactor-ts`.

## 1. Primary Literature & Architectural Takeaways

| Source | Core Mechanism | Direct Implication for `reactor-ts` |
| :--- | :--- | :--- |
| **Mark Richards**, *Microkernel Architecture* (*Software Architecture Patterns* Ch. 4; *Fundamentals of Software Architecture* Ch. 12) | Separates a minimal **Core System** (pipeline coordination and shared data contracts only) from decoupled **Plug-in Components** | Keep all domain rules, linters, renderers, and exit policies out of `@reactor/core` |
| **Erich Gamma & Kent Beck**, *Contributing to Eclipse*; Eclipse *Plug-in Architecture* | **Everything is a Contribution**; explicit **Extension-Point Contracts** paired with **Lazy Activation** | Even graph indexing, ledgers, and whitelists hold zero kernel privilege; `apply()` registers hooks synchronously and defers heavy I/O to execution |
| **Koishi Official Guides**, *Disposable Plugin System* & *Services and Dependencies* | Distinguishes logical, temporal, and spatial composability; services use TypeScript **Declaration Merging** and explicit `inject` rather than ad-hoc `if (ctx.svc)` probing | Enforce `ctx.effect()` for every side effect and explicit `inject` for every service dependency |
| **Koishi Agent Skill**, `cordis-v3-plugin-dev/SKILL.md` | Lifecycle and resource-leak audit checklist (adapted from v3 `ctx.plugin()` to v4 `ctx.use()` plus `R-01`'s three v4 guards) | Reuse its teardown and effect-disposal audit items during plugin code review |
| **Shi, Zhang & Cui**, *Spatiotemporal Composability* (`arXiv:2608.25512`, un-refereed preprint) | Formalizes reversible disposal, dependency ordering, and acyclic confluence while noting implicit shared state lies outside container proofs | Grounds the complementarity between a deterministic plugin container and a state-machine linter |

## 2. Four Plugin Anti-Patterns & Defenses

1. **Core Bloat**: Baking specific Markdown syntax, phase enums, or exit codes into `@reactor/core` turns the microkernel back into a monolith; only pure data types shared across at least two independent plugins may enter `@reactor/core`.

2. **Plugin Sprawl**: Splitting trivial 10-line internal helpers into separate plugins obscures boot topology; partition plugins along orthogonal capability boundaries and forbid cross-plugin internal file imports.

3. **Event Spaghetti**: Triggering pipeline logic via unordered global event broadcasts makes execution non-deterministic; drive data flow strictly through ordered **Stage Slots** (`filter → extract → analyze`) and explicit `inject` services.

4. **Effect Leak**: Mutating module globals or spawning child processes/hooks without `ctx.effect()` teardown breaks `isolate()` and multi-run idempotency; every registration and external handle must return a reversible `Cleanup`.

## 3. Layered Design Rules for `Core` and `Plugin`

### 3.1 Five Invariants of `@reactor/core`

1. **Dependency Firewall**: Plugins import exclusively from `@reactor/core` and never `import "cordis"` directly.
2. **Zero I/O & Zero Platform APIs**: `@reactor/core` never touches filesystems, Git subprocesses, `Bun.*`, `node:*`, or `process.exit`.
3. **Extension Slots Only, Zero Domain Policy**: `@reactor/core` does not interpret frontmatter keys, phase ontologies, or exit codes.
4. **Strict Dual-Graph Orthogonality**: Cordis manages the small `Plugin Graph`, while repository `.md` and code files flow strictly as `Data Graph` values.
5. **In-Memory `isolate()` over Workspace Copies**: Multi-profile comparisons isolate service instances in memory without copying disk trees.

### 3.2 Three Orthogonal Plugin Roles & Six Engineering Disciplines

- **Three Plugin Roles**: **Service Plugins** (exposing reusable query/ledger capabilities via `provide` and TypeScript declaration merging), **Stage / Adapter Plugins** (registering `input`, `stage`, or `renderer` callbacks over core primitives), and **Preset Plugins** (zero-logic composition bundles wiring a set of child plugins). ^2d9a45

- **Six Engineering Disciplines**: (1) declare all service dependencies via `inject`; (2) wrap all registrations and external resources in reversible `ctx.effect()` teardowns; (3) communicate solely via core primitives or declared `Service` interfaces; (4) pass toggle tests when optional plugins are omitted; (5) keep `apply()` synchronous/lightweight and defer I/O to `load()`/`run()` (no hidden network/FS calls on mount); and (6) never mutate `process.cwd()`, call `process.exit()`, or write raw `console.log()` inside plugins.

## 4. Primary Sources

- O'Reilly *Software Architecture Patterns (2nd Ed.)* Ch. 4: <https://www.oreilly.com/library/view/software-architecture-patterns/9781098134280/ch04.html>
- O'Reilly *Fundamentals of Software Architecture* Ch. 12: <https://www.oreilly.com/library/view/fundamentals-of-software/9781492043447/ch12.html>
- Erich Gamma & Kent Beck, *Contributing to Eclipse*: <https://www.oreilly.com/library/view/contributing-to-eclipse/0321205758/>
- Eclipse Official Article, *Notes on the Eclipse Plug-in Architecture*: <https://www.eclipse.org/articles/Article-Plug-in-architecture/plugin_architecture.html>
- Koishi Guides (*Disposable* & *Service*): <https://koishi.chat/zh-CN/cookbook/design/disposable>, <https://koishi.chat/zh-CN/guide/plugin/service>
- Koishi `cordis-v3-plugin-dev` Checklist: <https://github.com/koishijs/skills/blob/master/skills/cordis-v3-plugin-dev/SKILL.md>
- Cordis Preprint (un-refereed): <https://arxiv.org/abs/2608.25512>
