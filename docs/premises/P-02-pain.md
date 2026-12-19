---
reactor: true
kind: premise
subkind: pain
phase: exploring
---
# P-02 · Observed Core Pain Points

> Language: **English** | [简体中文](../zh-CN/premises/P-02-pain.md)

- As code and configuration evolve continuously, `.md` documents referencing them silently go stale, while coarse whole-file dependency tracking causes a single-sentence edit to trigger false-positive staleness across every downstream consumer (see `P-08` §3).

- Conversational session context is transient: when cross-modal causal links (natural language ↔ code) are not recorded while the authoring session is still alive, lightweight post-hoc NLP recovery fails to reconstruct them reliably (see `P-07` §3).

- As the number of `.md` files grows, broken links, unlinked near-duplicate notes, and conflicting statements accumulate across documents faster than prompt instructions alone can restrain.

- Overly rigid blocking gates and undamped multi-hop invalidation trigger **friction explosion** and **cascade avalanches**, encouraging superficial alarm-clearing without substantive content updates (see `Q-02`).

- **Ratified Closure (2026-12-13)**: Former open hole `P02-PAIN-BOUNDARY` is closed — these four failure modes (cross-layer drift with coarse invalidation, irreversible cross-modal context loss, intra-document graph entropy, and friction-vs-avalanche tension) bound both M1 and long-term evolution.
