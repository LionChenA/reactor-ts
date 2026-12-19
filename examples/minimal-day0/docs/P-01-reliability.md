---
reactor: true
phase: stone
kind: premise
---

# P-01 Bounded Retry Delays

Transient network retries must enforce an explicit upper delay cap (`30_000 ms`) so repeated upstream failures never stall worker queues indefinitely. ^p01-cap
