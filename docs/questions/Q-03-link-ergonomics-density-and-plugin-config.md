---
reactor: true
kind: question
subkind: guiding
phase: exploring
---
# Q-03 · Traceability Link Syntax Overhead, Directed Graph Sparsity Evolution & Decentralized Plugin Configuration

> Language: **English** | [简体中文](../zh-CN/questions/Q-03-link-ergonomics-density-and-plugin-config.md)

> **Charter (Persisted 2026-12-16)**: Records open architectural questions surfaced during M1 Wave 4 self-hosting cutover regarding traceability link representation, graph density lifecycle management, and decentralized plugin configuration. ^9e2b41
> **Stage Boundary**: M1 self-hosting retains `S-02` link mechanics unchanged; all candidate mechanisms below remain unratified (`phase: exploring`) pending grounded theoretical and empirical evaluation.
> Upstream Basis: [basis:: [[P-06-constraint#^c6d318]]] · [basis:: [[S-02-m1-demo-linter-and-ledger-spec#^s02f10]]] · [basis:: [[Q-01-dual-density-lifecycle-and-code-as-restatement#^5a1d70]]]

## 1. Open Architectural Problems

### 1.1 Syntactic Redundancy, Token Overhead & Inline Markup Intrusiveness
- **Conflating Semantic Identifiers with Opaque Surrogate Keys**: In `[anchors:: [label](path/to/code.ts#L1-L9)] ^slug`, document path, section context, and target locator already encode semantic identity; requiring authors to invent human-named `^slug` suffixes adds naming friction and refactoring coupling where a short surrogate key — or composite `(source_uri, target_locator)` key when unreferenced inbound — could suffice.

- **Context-Window Token Overhead & Cognitive Load**: Nesting `[basis:: [[...]]]` and `[anchors:: [label](...)]` attributes inline inflates LLM context token consumption, lowers effective semantic density, and interrupts natural prose flow during authoring and review.

### 1.2 Directed Traceability Graph Density Trade-Offs & Link Lifecycle Management
- **Connectivity vs. Sparsity Trade-Off**: Without upper density bounds, evolving graphs become over-dense and trigger unnecessary revalidation; without lower bounds, graphs fragment into isolated nodes and disconnected components that break Change Impact Analysis (CIA).

- **Deterministic Invariants over Prompt Conscientiousness**: Full link lifecycle operations — **creation, relation promotion/demotion, and graph pruning/deprecation** — cannot rely on probabilistic prompt compliance and must be governed by deterministic topological and co-evolution metrics backed by empirical evidence.

### 1.3 Decentralized Plugin Configuration under Microkernel Architecture
- **Centralized Schema vs. Open-Closed Principle (OCP)**: While runtime code follows Cordis's "Everything is a Plugin" design, `reactor.toml` is still parsed centrally by `service-doc` across fixed top-level tables (`[workspace] / [vocab] / [relations] / [cohesion]`).

- **Current Status**: (1) `[workspace]` `doc_extensions / ignore_dirs` binding, `target / dist` ignore alignment, and `[vocab].kinds / subkinds` validation were closed in PR #11; (2) `@reactor/probe-late-chunking` and its hardcoded CLI `--probe` flags have been isolated onto branch `feat/probe-late-chunking` out of `v0.1.0` `main`, leaving `[plugins.<name>]` namespace configuration as an open M2 design task.

### 1.4 M1 White-Box Review Defect Log (Resolved in PR #11 & PR #12)
1. **Symbol-Anchor Line Ranges in Paired Diffs (Resolved)**: `service-ledger.ts`, `paired-diff.ts`, and `symbol-range.ts` now propagate `#symbol` line spans across multi-line template literals, nested `${...}`, and regex literals.
2. **Frontmatter `aliases` Target Resolution (Resolved)**: `service-doc.ts`, `extract-relations.ts`, `extract-code-todos.ts`, `service-ledger.ts`, and `inspect` resolve `aliases` and emit `doc/ambiguous-target` on collisions.
3. **Ungoverned Markdown `mentions` & Malformed Inline Fields (Resolved)**: `service-graph.ts` exempts `mentions` targeting ungoverned `.md` files from `graph/broken-link`, and `extract-relations.ts` emits `doc/malformed-relation` on empty known relation fields.

## 2. Unratified Candidate Directions & Theoretical Caveats

- **Link Ergonomics Candidates**: (1) Standard inline `[label](relative/path)` links compatible with both Obsidian backlinks and GitHub navigation (CommonMark reference links `[text][id]` were ruled out after verifying Obsidian treats them as external non-graph links); (2) context/target inference paired with composite `(source_uri, target_locator)` keys when inbound block citations are absent; and (3) `[plugins.<plugin-name>]` config namespaces in `reactor.toml`.

- **Theoretical Caveat on Naive Transitive Reduction**: Applying DAG transitive reduction (Aho et al. 1972) blindly deletes every direct edge $u \to w$ bridged by $u \to v \to w$, eliminating triadic closure even though empirical `Python PEPs` subgraphs (`Q-01` §1) exhibit `0.2455–0.4022` local transitivity where direct edges carry independent normative force.

## 3. Grounded Academic Literature Directions

1. **Software Engineering — Requirements Traceability & Link Decay**: Gotel & Finkelstein (*RE* 1994), Antoniol et al. (*IEEE TSE* 2002), Cleland-Huang et al. (*ICSE* 2014), Mäder & Egyed (*IEEE TSE* 2015, controlled maintenance experiments), and KIT `ArDoCo` benchmarks on traceability granularity cost-benefit and link rot.

2. **Network Science & Graph Theory**: Kleinberg (*Nature* 2000, *Navigation in a Small World*) on greedy local routing (`inspect`); Leskovec, Kleinberg & Faloutsos (*KDD* 2005, *Graphs over Time*) on densification power laws ($E(t) \propto N(t)^a, a > 1$); Serrano, Boguñá & Vespignani (*PNAS* 2009) on multiscale graph backbones; Clough et al. (*Physica A* 2015) on citation-network transitive reduction; plus Schmidt (2016) on Bielefeld University's digitized Luhmann archive (~90k cards, ~45k links) as an empirical hypertext baseline.

3. **Programming Languages & Incremental Build Systems**: Hammer et al. (*PLDI* 2014, *Adapton*) and Mokhov, Mitchell & Peyton Jones (*ICFP* 2018, *Build Systems à la Carte*) on dynamic dependency graphs, early cutoff, and spurious invalidation.

4. **Information Retrieval & LLM Context Efficiency**: Shi et al. (*ICML* 2023) and Liu et al. (*TACL* 2024, *Lost in the Middle*) on inline markup distraction and recall-per-token trade-offs.

## 4. Open Questions Checklist

- [?Q03-SYNTACTIC-AND-TOKEN-OVERHEAD: How can inline Markdown links minimize token overhead and colon ambiguity while preserving deterministic typo detection alongside native Obsidian and GitHub compatibility?]
- [?Q03-GRAPH-SPARSITY-AND-LINK-LIFECYCLE: Which deterministic topological and Git co-evolution metrics reliably bound link creation, sparsification, and deprecation without destroying semantically load-bearing transitive edges?]
- [?Q03-DECENTRALIZED-PLUGIN-CONFIG: Under Bun single-binary compilation without runtime dynamic loaders, what plugin-namespaced configuration and activation contract best satisfies the Open-Closed Principle?]
- **Closed Record (2026-12-16)**: Former `[?Q03-M1-REVIEW-DEFECTS]` items (§1.4) were resolved and covered by unit tests in PR #11 and PR #12.
