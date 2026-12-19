---
reactor: true
kind: premise
subkind: constraint
phase: exploring
---
# P-06 · Hard Boundaries & Stage Constraints

> Language: **English** | [简体中文](../zh-CN/premises/P-06-constraint.md)

- **Read/Write Boundary**: Semantic links live directly inside `.md` prose, whereas machine-maintained dual-tree waterlines `(base_doc, base_code)` and block digests live externally under `.reactor/`; source code and non-doc files are strictly read-only anchor targets, and the three-stage core pipeline remains 100% read-only. ^c6d318

- **Fast-Track / Slow-Track Isolation**: The deterministic fast track must run offline in `<1s` with zero ML models and zero network calls; slow-track semantic probes and future formal verifiers must never block interactive editing and must degrade gracefully (`exit 0`) when optional runtimes are absent.

- **Single-Repository Day-0 Co-Evolution Scope**: M1 assumes `reactor` is adopted from Day 0 so documentation and code co-evolve under tracked dual-tree digests; cold-start backfilling of legacy repositories and cross-repository federation remain out of scope for M1.

- **Runtime & Dependency Boundary**: `@reactor/core` remains pure platform-free TypeScript (`"types": []`, pinning only `cordis@4.0.0-rc.14`), while `@reactor/cli` and `@reactor/builtins` target Bun and single-file binary compilation, excluding Bun-incompatible `@cordisjs/loader` and server HMR.

- **Epistemic Honesty**: Unverified hypotheses must be explicitly labeled as open questions or assumptions, and system claims must be validated against Day-0 E2E fixtures and self-hosting repositories rather than synthetic toy numbers.

- **Ratified Closure (2026-12-13)**: Former hole `P06-EXIT-POLICY` is closed — `@reactor/core` contains zero exit-code logic, while `@reactor/cli` keeps in-flight `worktree` checks at `exit 0` and reserves non-zero exit codes for `--close / --staged` closure failures or configuration/IO errors.
