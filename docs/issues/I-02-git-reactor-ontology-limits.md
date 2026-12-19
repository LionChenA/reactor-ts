---
reactor: true
kind: issue
subkind: todo
state: done
phase: exploring
---
# I-02 · Legacy `git-reactor` Hardcoded Ontology Limits & Plugin-Layer Resolution Record

> Language: **English** | [简体中文](../zh-CN/issues/I-02-git-reactor-ontology-limits.md)

> Upstream Basis: [basis:: [[P-08-index-spectrum-block-and-evolution#^8e5b24]]]

## 1. Observed Limitations (2026-12-13)

Validating `P-07` and `P-08` with the transitional V1.2 Rust `git-reactor` binary exposed two hardcoded ontology restrictions:

1. `E_INVALID_SUBKIND`: `premise` `subkind` values were locked to a closed enum (`context | pain | rq | philosophy | preference | constraint`), rejecting `model` and forcing model premises to masquerade under `subkind: philosophy`.
2. `E_ROOT_HAS_DEPS`: `premise` and `research` documents were forbidden from declaring outgoing dependencies (`depends_on: []`), preventing `P-08` from declaring a tracked derivation edge to `P-07`.

## 2. Root Cause & Architectural Lesson

- Baking a fixed methodology enum into core validation forces authors to distort document semantics around tool limitations, and forbidding inter-premise derivation edges suppresses legitimate 1-hop `stale` propagation when foundational models evolve.

## 3. Implemented Resolution (Closed 2026-12-16 in M1 Self-Hosting)

Following `P-08` §5 Seam 1 and `I-01`'s clean handoff rule (leaving predecessor `agent-reactor` untouched), both limits were resolved in two steps:

- **Remove Hardcoded Enums at the Plugin Config Layer**: `parseWorkspaceConfig` returns v1 defaults when `reactor.toml` is absent and otherwise parses TOML (`version = 1`), requiring non-empty `[vocab].phases` (default `DEFAULT_PHASES`) while keeping `kinds` and `subkinds` open (`[]` default), merging `[relations]` over `DEFAULT_RELATIONS`, and parsing `[workspace]` (`doc_extensions`, `ignore_dirs`), `[aliases]`/`[workspace.aliases]`, and `[cohesion]` (`enabled`, `max_doc_lines`, `max_paragraph_sentences`) [anchors:: [parseWorkspaceConfig](../../packages/builtins/src/service-doc.ts#L66-L84)] ^e204b7

- **Restore True Classification & Derivation Edges in `docs/`**: `P-07-state-index-model.md` and `P-08-index-spectrum-block-and-evolution.md` now declare `subkind: model`, and `P-08` carries a tracked block-level `basis` edge to `P-07-state-index-model#^4c19a0`.
