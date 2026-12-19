---
reactor: true
phase: stone
kind: spec
---

# S-01 Exponential Backoff Contract

`computeBackoffMs(attempt, baseMs)` computes `baseMs * 2 ** attempt` for non-negative integer attempts and clamps the delay at `MAX_BACKOFF_MS` (`30_000 ms`) [basis:: [[P-01-reliability#^p01-cap]]] [anchors:: [computeBackoffMs](../src/retry.ts#L1-L12)]. ^s01-backoff
