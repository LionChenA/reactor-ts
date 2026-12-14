import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, createReactor, definePlugin } from "@reactor/core";
import type { Diagnostic, Node, RunInput, Snapshot } from "@reactor/core";
import { closureAnalyzerPlugin, type ClosureAnalyzerConfig, type ClosureService } from "../src/analyze-closure";
import { normLf, sha256_16 } from "../src/digest";
import { extractCodeTodosPlugin } from "../src/extract-code-todos";
import { extractRelationsPlugin } from "../src/extract-relations";
import { whitelistFilterPlugin } from "../src/filter-whitelist";
import { docServicePlugin } from "../src/service-doc";
import { graphServicePlugin } from "../src/service-graph";
import { advanceLedger, ledgerServicePlugin, type LedgerService, type ParsedLedger } from "../src/service-ledger";

const doc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: sha256_16(normLf(content)), content });
const state = (uri: string, content: string): Node => ({ uri, kind: "state", digest: sha256_16(normLf(content)), content });

async function runClosure(
  nodes: readonly Node[],
  options: { readonly config?: ClosureAnalyzerConfig; readonly meta?: Readonly<Record<string, unknown>>; readonly base?: Snapshot } = {},
) {
  let closure: ClosureService | undefined;
  let ledger: LedgerService | undefined;
  const snapshot = createMemorySnapshot(nodes, options.meta);
  const host = createReactor();
  host.use(docServicePlugin, {});
  host.use(whitelistFilterPlugin, {});
  host.use(extractRelationsPlugin, undefined);
  host.use(extractCodeTodosPlugin, undefined);
  host.use(graphServicePlugin, { acyclicRels: ["basis", "supersedes"], checkBrokenStateLinks: true });
  host.use(ledgerServicePlugin, {});
  host.use(closureAnalyzerPlugin, options.config);
  host.use(definePlugin({ name: "cap", inject: ["closure", "ledger"], apply(ctx) { closure = ctx.closure; ledger = ctx.ledger; } }), undefined);
  await host.boot();
  try {
    const input: RunInput = options.base === undefined ? { snapshot } : { snapshot, base: options.base };
    const result = await host.run(input);
    if (closure === undefined || ledger === undefined) throw new Error("services missing");
    return { result, closure, ledger, snapshot, resolution: closure.lastResolution(), snapRes: closure.getResolution(snapshot) };
  } finally {
    await host.dispose();
  }
}

async function syncNodes(nodes: readonly Node[]): Promise<Node> {
  let ledgerSvc: LedgerService | undefined;
  const snapshot = createMemorySnapshot(nodes);
  const host = createReactor();
  host.use(docServicePlugin, {});
  host.use(whitelistFilterPlugin, {});
  host.use(extractRelationsPlugin, undefined);
  host.use(ledgerServicePlugin, {});
  host.use(definePlugin({ name: "cap", inject: ["ledger"], apply(ctx) { ledgerSvc = ctx.ledger; } }), undefined);
  await host.boot();
  try {
    const res = await host.run({ snapshot }, { upTo: "extract" });
    if (ledgerSvc === undefined) throw new Error("ledger missing");
    const ev = await ledgerSvc.evaluateWorkspace({ snapshot }, res.nodes, res.edges);
    const empty: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
    return state(".reactor/ledger.toml", advanceLedger(empty, ev, { reviewedAll: true, headRev: "rev-1" }).toml);
  } finally {
    await host.dispose();
  }
}

const byCode = (diags: readonly Diagnostic[], code: string): readonly Diagnostic[] => diags.filter((d) => d.code === code);

describe("closureAnalyzerPlugin Scheme 3 mode resolution", () => {
  test("resolves in-flight for worktree, explicit close/staged, and auto-escalation triggers", async () => {
    const baseDoc = doc("docs/a.md", "---\nreactor: true\n---\n[anchors:: [a](src/a.ts)] ^a1\n");
    const codeV1 = state("src/a.ts", "export const v = 1;\n");
    const codeV2 = state("src/a.ts", "export const v = 2;\n");
    const ledger = await syncNodes([baseDoc, codeV1]);

    const worktree = await runClosure([baseDoc, codeV2, ledger], { meta: { origin: "git-worktree" } });
    expect(worktree.resolution).toEqual({ mode: "in-flight", trigger: "worktree" });
    expect(worktree.snapRes).toEqual({ mode: "in-flight", trigger: "worktree" });
    expect(worktree.result.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(byCode(worktree.result.diagnostics, "ledger/code-ahead")[0]?.level).toBe("info");

    const explicitClose = await runClosure([baseDoc, codeV2, ledger], { config: { mode: "close" }, meta: { origin: "git-worktree" } });
    expect(explicitClose.resolution).toEqual({ mode: "close", trigger: "explicit:close" });
    expect(byCode(explicitClose.result.diagnostics, "ledger/code-ahead")[0]?.level).toBe("error");

    for (const meta of [{ origin: "git-staged" }, { target: "staged" }] as const) {
      const staged = await runClosure([baseDoc, codeV2, ledger], { meta });
      expect(staged.resolution).toEqual({ mode: "close", trigger: "explicit:staged" });
      expect(byCode(staged.result.diagnostics, "ledger/code-ahead")[0]?.level).toBe("error");
    }

    const baseTodo = createMemorySnapshot([doc("docs/p.md", "---\nreactor: true\n---\n- [ ] ship [src/a.ts](src/a.ts)\n"), codeV1]);
    const doneTodo = await runClosure([doc("docs/p.md", "---\nreactor: true\n---\n- [x] ship [src/a.ts](src/a.ts)\n"), codeV1], { base: baseTodo, meta: { origin: "git-worktree" } });
    expect(doneTodo.resolution).toEqual({ mode: "close", trigger: "auto:checkbox" });
    expect(byCode(doneTodo.result.diagnostics, "plans/unclosed-plan")[0]?.level).toBe("error");

    for (const baseFm of ["---\nreactor: true\nstate: open\n---\n", "---\nreactor: true\n---\n"] as const) {
      const baseIssue = createMemorySnapshot([doc("docs/i.md", `${baseFm}track\n`), codeV1]);
      const doneIssue = await runClosure(
        [doc("docs/i.md", "---\nreactor: true\nstate: done\n---\ntrack\n"), state("src/a.ts", "// TODO(docs/i.md)\n")],
        { base: baseIssue, meta: { origin: "git-worktree" } },
      );
      expect(doneIssue.resolution).toEqual({ mode: "close", trigger: "auto:issue-done" });
      expect(byCode(doneIssue.result.diagnostics, "plans/unclosed-plan")[0]?.level).toBe("error");
    }
  });
});

describe("closureAnalyzerPlugin hygiene, forbidden anchors, and cohesion", () => {
  test("flags legacy keys, unknown relations, missing ^slug-id, forbidden anchors, and cohesion limits", async () => {
    const legacyDoc = doc("docs/leg.md", "---\nreactor: true\nid: LEG\ndepends_on:\n  - docs/ok\nack:\n  a: b\nanchors:\n  - src/a.ts\nco_change: true\n---\n[unknown_rel:: [[ok]]]\n[anchors:: [a](src/a.ts)]\n");
    const okDoc = doc("docs/ok.md", "---\nreactor: true\n---\nOne. Two. Three.\nLine 5\nLine 6\n");
    const cfg = state("reactor.toml", "[cohesion]\nenabled = true\nmax_doc_lines = 5\nmax_paragraph_sentences = 2\n");
    const src = state("src/a.ts", "export const a = 1;\n");

    const inflight = await runClosure([cfg, legacyDoc, okDoc, src], { meta: { origin: "git-worktree" } });
    expect(byCode(inflight.result.diagnostics, "doc/legacy-frontmatter-key").map((d) => d.level)).toEqual(["warn", "warn", "warn", "warn", "warn"]);
    expect(byCode(inflight.result.diagnostics, "doc/unknown-relation")[0]?.level).toBe("error");
    expect(byCode(inflight.result.diagnostics, "anchor/missing-block-id")[0]?.level).toBe("info");
    expect(byCode(inflight.result.diagnostics, "doc/cohesion").length).toBeGreaterThanOrEqual(2);
    expect(byCode(inflight.result.diagnostics, "doc/cohesion").every((d) => d.level === "warn")).toBe(true);

    const closed = await runClosure([cfg, legacyDoc, okDoc, src], { config: { mode: "close" } });
    expect(byCode(closed.result.diagnostics, "doc/legacy-frontmatter-key").every((d) => d.level === "error")).toBe(true);
    expect(byCode(closed.result.diagnostics, "anchor/missing-block-id")[0]?.level).toBe("error");

    const forbidden = await runClosure([doc("docs/bad.md", "---\nreactor: true\n---\n[anchors:: [cfg](reactor.toml)] ^b1\n"), cfg]);
    expect(byCode(forbidden.result.diagnostics, "config/forbidden-anchor")[0]?.level).toBe("error");
    expect(byCode(forbidden.result.diagnostics, "core/analyzer-failed")).toEqual([]);

    const badTarget = await runClosure([doc("docs/m.md", "---\nreactor: true\n---\n[anchors:: [miss](src/missing.ts)] ^m1\n[anchors:: [oob](src/a.ts#L99)] ^m2\n[anchors:: [sym](src/a.ts#missingFn)] ^m3\n"), src]);
    expect(byCode(badTarget.result.diagnostics, "anchor/missing-target")[0]?.level).toBe("error");
    expect(byCode(badTarget.result.diagnostics, "anchor/range-out-of-bounds")[0]?.level).toBe("error");
    expect(byCode(badTarget.result.diagnostics, "anchor/missing-symbol")[0]?.level).toBe("error");
  });
});

describe("closureAnalyzerPlugin phase monotonicity, supersedes, and closed-plan checks", () => {
  test("enforces phase monotonicity, supersedes dependents, and stone unchecked tasks", async () => {
    const nodes: Node[] = [
      doc("docs/exp.md", "---\nreactor: true\nphase: exploring\n---\nDraft ^e1\n"),
      doc("docs/arch.md", "---\nreactor: true\nphase: archived\n---\nOld ^ar1\n"),
      doc("docs/old.md", "---\nreactor: true\nphase: stone\n---\nReplaced ^o1\n"),
      doc("docs/new.md", "---\nreactor: true\nphase: stone\n---\n[supersedes:: [[old]]]\n"),
      doc("docs/stone.md", "---\nreactor: true\nphase: stone\n---\n[basis:: [[exp#^e1]]] ^s1\n[basis:: [[arch#^ar1]]] ^s2\n- [ ] pending task\n"),
      doc("docs/dep.md", "---\nreactor: true\nphase: exploring\n---\n[basis:: [[old#^o1]]] ^d1\n"),
    ];
    const inflight = await runClosure(nodes, { meta: { origin: "git-worktree" } });
    expect(byCode(inflight.result.diagnostics, "phase/monotonicity")[0]?.level).toBe("info");
    expect(byCode(inflight.result.diagnostics, "phase/archived-or-superseded").every((d) => d.level === "info")).toBe(true);
    expect(byCode(inflight.result.diagnostics, "phase/unchecked-stone-task")[0]?.level).toBe("info");

    const closed = await runClosure(nodes, { config: { mode: "close" } });
    expect(byCode(closed.result.diagnostics, "phase/monotonicity")[0]?.level).toBe("error");
    expect(byCode(closed.result.diagnostics, "phase/archived-or-superseded")).toHaveLength(2);
    expect(byCode(closed.result.diagnostics, "phase/archived-or-superseded").every((d) => d.level === "error")).toBe(true);
    expect(byCode(closed.result.diagnostics, "phase/unchecked-stone-task")[0]?.level).toBe("error");
  });

  test("catches unconverted done tasks and done-state plans while allowing converted synced tasks", async () => {
    const src = state("src/a.ts", "export const a = 1;\n");
    const bad = doc("docs/bad.md", "---\nreactor: true\nstate: done\n---\n- [x] one [a](src/a.ts)\n- [X] two [a](src/a.ts)\n- [ ] open task\n[plans:: [a](src/a.ts)]\n");
    const res = await runClosure([bad, src], { config: { mode: "close" } });
    expect(byCode(res.result.diagnostics, "plans/unclosed-plan").length).toBe(4);
    expect(byCode(res.result.diagnostics, "plans/unclosed-plan").every((d) => d.level === "error")).toBe(true);

    const goodDoc = doc("docs/good.md", "---\nreactor: true\nstate: done\n---\n- [x] done [anchors:: [a](src/a.ts)] ^g1\n");
    const ledger = await syncNodes([goodDoc, src]);
    const clean = await runClosure([goodDoc, src, ledger], { config: { mode: "close" } });
    expect(byCode(clean.result.diagnostics, "plans/unclosed-plan")).toEqual([]);
  });
});

describe("closureAnalyzerPlugin 1-hop basis damping, 4-quadrant anchors, and teardown", () => {
  test("damps basis stale to 1 hop and differentiates unrecorded basis severity by ledger/phase", async () => {
    const a1 = doc("docs/a.md", "---\nreactor: true\nphase: stone\n---\nA v1 ^a1\n");
    const a2 = doc("docs/a.md", "---\nreactor: true\nphase: stone\n---\nA v2 ^a1\n");
    const bDoc = doc("docs/b.md", "---\nreactor: true\nphase: stone\n---\n[basis:: [[a#^a1]]] ^b1\n");
    const cDoc = doc("docs/c.md", "---\nreactor: true\nphase: stone\n---\n[basis:: [[b#^b1]]]\n");
    const ledger = await syncNodes([a1, bDoc, cDoc]);

    const staleRes = await runClosure([a2, bDoc, cDoc, ledger], { config: { mode: "close" } });
    const staleDiags = byCode(staleRes.result.diagnostics, "basis/stale");
    expect(staleDiags).toHaveLength(1);
    expect(staleDiags[0]?.at.uri).toBe("docs/b.md");
    expect(staleDiags[0]?.level).toBe("error");
    expect(staleRes.result.diagnostics.filter((d) => d.at.uri === "docs/c.md")).toEqual([]);

    const unrecExp = await runClosure([doc("docs/x.md", "---\nreactor: true\nphase: exploring\n---\n[basis:: [[a#^a1]]]\n"), a1], { config: { mode: "close" } });
    expect(byCode(unrecExp.result.diagnostics, "basis/unrecorded")[0]?.level).toBe("warn");
    const unrecExpWithLedger = await runClosure([doc("docs/x.md", "---\nreactor: true\nphase: exploring\n---\n[basis:: [[a#^a1]]]\n"), a1, ledger], { config: { mode: "close" } });
    expect(byCode(unrecExpWithLedger.result.diagnostics, "basis/unrecorded")[0]?.level).toBe("error");
    const unrecStone = await runClosure([doc("docs/x.md", "---\nreactor: true\nphase: stone\n---\n[basis:: [[a#^a1]]]\n"), a1], { config: { mode: "close" } });
    expect(byCode(unrecStone.result.diagnostics, "basis/unrecorded")[0]?.level).toBe("error");
  });

  test("emits all 4-quadrant anchor diagnostics and cleans up via ctx.effect()", async () => {
    const baseSpec = doc("docs/s.md", "---\nreactor: true\nphase: stone\n---\n[anchors:: [ok](src/ok.ts)] ^q1\n[anchors:: [da](src/da.ts)] ^q2\n[anchors:: [ca](src/ca.ts)] ^q3\n[anchors:: [co](src/co.ts)] ^q4\n");
    const sOk = state("src/ok.ts", "export const ok = 1;\n");
    const sDa = state("src/da.ts", "export const da = 1;\n");
    const sCa1 = state("src/ca.ts", "export const ca = 1;\n");
    const sCo1 = state("src/co.ts", "export const co = 1;\n");
    const ledger = await syncNodes([baseSpec, sOk, sDa, sCa1, sCo1]);

    const curSpec = doc("docs/s.md", "---\nreactor: true\nphase: stone\n---\n[anchors:: [ok](src/ok.ts)] ^q1\n[anchors:: [da](src/da.ts)] updated ^q2\n[anchors:: [ca](src/ca.ts)] ^q3\n[anchors:: [co](src/co.ts)] changed ^q4\n[anchors:: [un](src/un.ts)] ^q5\n");
    const sUn = state("src/un.ts", "export const un = 1;\n");
    const sCa2 = state("src/ca.ts", "export const ca = 2;\n");
    const sCo2 = state("src/co.ts", "export const co = 2;\n");

    const closeRes = await runClosure([curSpec, sOk, sDa, sCa2, sCo2, sUn, ledger], { config: { mode: "close" } });
    expect(byCode(closeRes.result.diagnostics, "ledger/doc-ahead")[0]?.level).toBe("error");
    expect(byCode(closeRes.result.diagnostics, "ledger/code-ahead")[0]?.level).toBe("error");
    expect(byCode(closeRes.result.diagnostics, "ledger/co-modified-unverified")[0]?.level).toBe("error");
    expect(byCode(closeRes.result.diagnostics, "ledger/unrecorded-anchor")[0]?.level).toBe("error");

    const plannedDoc = doc("docs/s.md", "---\nreactor: true\nphase: stone\n---\n- [ ] finish [da](src/da.ts)\n[anchors:: [da](src/da.ts)] updated ^q2\n");
    const daPlanned = await runClosure([plannedDoc, sDa, ledger], { config: { mode: "close" } });
    expect(byCode(daPlanned.result.diagnostics, "ledger/doc-ahead")[0]?.level).toBe("warn");

    let svc: ClosureService | undefined;
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(extractRelationsPlugin, undefined);
    host.use(graphServicePlugin, {});
    host.use(ledgerServicePlugin, {});
    const unuse = host.use(closureAnalyzerPlugin, { mode: "close" });
    host.use(definePlugin({ name: "cap", inject: ["closure"], apply(ctx) { svc = ctx.closure; } }), undefined);
    await host.boot();
    const snap = createMemorySnapshot([curSpec, sUn]);
    const r1 = await host.run({ snapshot: snap });
    expect(r1.diagnostics.some((d) => d.code === "ledger/unrecorded-anchor")).toBe(true);
    expect(svc?.lastResolution()).toEqual({ mode: "close", trigger: "explicit:close" });
    await unuse();
    const r2 = await host.run({ snapshot: snap });
    expect(r2.diagnostics.some((d) => d.code === "ledger/unrecorded-anchor")).toBe(false);
    expect(svc?.lastResolution()).toBeUndefined();
    expect(svc?.getResolution(snap)).toBeUndefined();
    await host.dispose();
  });
});
