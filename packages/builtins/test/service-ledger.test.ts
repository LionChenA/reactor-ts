import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, createReactor, definePlugin, ReactorStageError } from "@reactor/core";
import type { Edge, Node, Snapshot } from "@reactor/core";
import { normLf, ReactorConfigError, sha256_16, treeDigest16 } from "../src/digest";
import { docServicePlugin } from "../src/service-doc";
import { advanceLedger, ledgerEdgeKey, ledgerServicePlugin, serializeLedgerToml, type LedgerService, type ParsedLedger } from "../src/service-ledger";

const doc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: sha256_16(normLf(content)), content });
const state = (uri: string, content: string): Node => ({ uri, kind: "state", digest: sha256_16(normLf(content)), content });

async function withLedger<T>(nodes: readonly Node[], fn: (svc: LedgerService, n: readonly Node[], snap: Snapshot) => Promise<T>): Promise<T> {
  let svc: LedgerService | undefined;
  const snapshot = createMemorySnapshot(nodes), host = createReactor();
  host.use(docServicePlugin, {});
  host.use(ledgerServicePlugin, {});
  host.use(definePlugin({ name: "cap", inject: ["ledger"], apply(ctx) { svc = ctx.ledger; } }), undefined);
  await host.boot();
  try {
    const res = await host.run({ snapshot });
    if (svc === undefined) throw new Error("ledger service not injected");
    return await fn(svc, res.nodes, snapshot);
  } finally {
    await host.dispose();
  }
}

describe("ledgerServicePlugin parsing, validation, and serialization", () => {
  test("returns empty baseline when .reactor/ledger.toml is absent", async () => {
    const ledger = await withLedger([doc("a.md", "---\nreactor: true\n---\nhi\n")], (svc, _n, snap) => svc.loadLedger(snap));
    expect(ledger).toEqual({ exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() });
  });

  test("rejects malformed ledger.toml with ReactorConfigError and fails fast in stage.extract", async () => {
    const badInputs = [
      "not = [valid toml",
      'base_doc_tree = "aaaa"\nbase_code_tree = "bbbb"\nversion = 2\n',
      'base_doc_tree = "aaaa"\nbase_code_tree = "bbbb"\nversion = 1\nblocks = "bad"\n',
      'base_doc_tree = "aaaa"\nbase_code_tree = "bbbb"\nversion = 1\n[blocks]\n"a.md#^x" = 42\n',
      'base_doc_tree = "aaaa"\nbase_code_tree = "bbbb"\nversion = 1\n[[edges]]\nfrom = "a.md#^x"\n',
    ];
    for (const raw of badInputs) {
      let caught: unknown;
      try { await withLedger([state(".reactor/ledger.toml", raw)], async () => undefined); } catch (err) { caught = err; }
      expect(caught).toBeInstanceOf(ReactorStageError);
      if (caught instanceof ReactorStageError) {
        expect(caught.stage).toBe("extract");
        expect(caught.cause).toBeInstanceOf(ReactorConfigError);
        if (caught.cause instanceof ReactorConfigError) expect(caught.cause.exitCode).toBe(2);
      }
    }
  });

  test("serializeLedgerToml orders keys deterministically and round-trips through Bun.TOML.parse", async () => {
    const ledger: ParsedLedger = {
      exists: true, version: 1, baseDocTree: "dddd111122223333", baseCodeTree: "cccc111122223333", parentGitRev: "abc1234",
      blocks: new Map([["docs/b.md#^z", "2222222222222222"], ["docs/a.md#^a", "1111111111111111"]]),
      edges: new Map([
        [ledgerEdgeKey("docs/b.md#^z", "src/z.ts#fn", "anchors"), { from: "docs/b.md#^z", from_digest: "2222222222222222", rel: "anchors", to: "src/z.ts#fn", to_digest: "9999999999999999" }],
        [ledgerEdgeKey("docs/a.md#^a", "docs/b.md#^z", "basis"), { from: "docs/a.md#^a", from_digest: "1111111111111111", rel: "basis", to: "docs/b.md#^z", to_digest: "2222222222222222" }],
      ]),
    };
    const toml = serializeLedgerToml(ledger);
    const rootSection = toml.split("\n\n")[0] ?? "";
    expect([...rootSection.matchAll(/^([a-z_]+)\s*=/gm)].map((m) => m[1])).toEqual(["base_code_tree", "base_doc_tree", "parent_git_rev", "version"]);
    expect(toml.indexOf('"docs/a.md#^a" =')).toBeLessThan(toml.indexOf('"docs/b.md#^z" ='));
    expect(toml.indexOf('to = "docs/b.md#^z"')).toBeLessThan(toml.indexOf('to = "src/z.ts#fn"'));
    const edgeChunk = toml.slice(toml.indexOf("[[edges]]")).split("[[edges]]")[1] ?? "";
    expect([...edgeChunk.matchAll(/^([a-z_]+)\s*=/gm)].map((m) => m[1])).toEqual(["from", "from_digest", "rel", "to", "to_digest"]);
    const roundTripped = await withLedger([state(".reactor/ledger.toml", toml)], (svc, _n, snap) => svc.loadLedger(snap));
    expect(serializeLedgerToml(roundTripped)).toBe(toml);
    expect(Bun.TOML.parse(toml)).toBeDefined();
  });
});

describe("ledgerServicePlugin workspace evaluation and 4-quadrant / 1-hop state machine", () => {
  test("computes doc/code trees and rejects anchors targeting .reactor/** or reactor.toml", async () => {
    const gDoc = doc("docs/a.md", "---\nreactor: true\n---\nrule ^r1\n"), uDoc = doc("docs/un.md", "# plain\n");
    const s1 = state("src/a.ts", "export const x = 1;\n"), sUnused = state("src/unused.ts", "export const y = 2;\n");
    const edges: Edge[] = [{ from: { uri: "docs/a.md", anchor: "^r1", lineStart: 4 }, to: { uri: "src/a.ts" }, kind: "doc-state", rel: "anchors" }];
    await withLedger([gDoc, uDoc, s1, sUnused], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, edges);
      expect(ev.curDocTree).toBe(treeDigest16([["docs/a.md", gDoc.digest]]));
      expect(ev.curCodeTree).toBe(treeDigest16([["src/a.ts", s1.digest]]));
      for (const bad of [".reactor/ledger.toml", "reactor.toml"]) {
        const badEdges: Edge[] = [{ from: { uri: "docs/a.md", anchor: "^r1", lineStart: 4 }, to: { uri: bad }, kind: "doc-state", rel: "anchors" }];
        await expect(svc.evaluateWorkspace({ snapshot: snap }, nodes, badEdges)).rejects.toMatchObject({ exitCode: 2 });
      }
    });
  });

  test("classifies all 5 anchor quadrants including CO_MODIFIED_UNVERIFIED and skips missing block/OOB targets", async () => {
    const docText = "---\nreactor: true\n---\nline1 ^b1\nline2 ^b2\nline3 ^b3\nline4 ^b4\nline5 ^b5\nno slug here\n";
    const codeText = "export const k1 = 1;\nexport const k2 = 2;\nexport const k3 = 3;\nexport const k4 = 4;\nexport const k5 = 5;\n";
    const d1 = sha256_16("line1"), d3 = sha256_16("line3"), c1 = sha256_16("export const k1 = 1;"), c2 = sha256_16("export const k2 = 2;");
    const seed: ParsedLedger = {
      exists: true, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""),
      blocks: new Map([["d.md#^b1", d1], ["d.md#^b2", sha256_16("old2")], ["d.md#^b3", d3], ["d.md#^b4", sha256_16("old4")]]),
      edges: new Map([
        [ledgerEdgeKey("d.md#^b1", "s.ts#L1", "anchors"), { from: "d.md#^b1", from_digest: d1, rel: "anchors", to: "s.ts#L1", to_digest: c1 }],
        [ledgerEdgeKey("d.md#^b2", "s.ts#L2", "anchors"), { from: "d.md#^b2", from_digest: sha256_16("old2"), rel: "anchors", to: "s.ts#L2", to_digest: c2 }],
        [ledgerEdgeKey("d.md#^b3", "s.ts#L3", "anchors"), { from: "d.md#^b3", from_digest: d3, rel: "anchors", to: "s.ts#L3", to_digest: sha256_16("oldc3") }],
        [ledgerEdgeKey("d.md#^b4", "s.ts#L4", "anchors"), { from: "d.md#^b4", from_digest: sha256_16("old4"), rel: "anchors", to: "s.ts#L4", to_digest: sha256_16("oldc4") }],
      ]),
    };
    const edges: Edge[] = [
      { from: { uri: "d.md", anchor: "^b1", lineStart: 4 }, to: { uri: "s.ts", anchor: "L1" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", anchor: "^b2", lineStart: 5 }, to: { uri: "s.ts", anchor: "L2" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", anchor: "^b3", lineStart: 6 }, to: { uri: "s.ts", anchor: "L3" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", anchor: "^b4", lineStart: 7 }, to: { uri: "s.ts", anchor: "L4" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", anchor: "^b5", lineStart: 8 }, to: { uri: "s.ts", anchor: "L5" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", lineStart: 9 }, to: { uri: "s.ts", anchor: "L1" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "d.md", anchor: "^b1", lineStart: 4 }, to: { uri: "s.ts", anchor: "L99" }, kind: "doc-state", rel: "anchors" },
    ];
    await withLedger([doc("d.md", docText), state("s.ts", codeText), state(".reactor/ledger.toml", serializeLedgerToml(seed))], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, edges);
      expect(ev.anchorEdges.map((e) => [e.fromKey, e.state])).toEqual([
        ["d.md#^b1", "ALIGNED"], ["d.md#^b2", "DOC_AHEAD"], ["d.md#^b3", "CODE_AHEAD"], ["d.md#^b4", "CO_MODIFIED_UNVERIFIED"], ["d.md#^b5", "UNRECORDED"],
      ]);
      expect(ev.diagnostics.map((d) => d.code)).toEqual(["anchor/missing-block-id", "anchor/range-out-of-bounds"]);
    });
  });

  test("classifies basis UNRECORDED, ALIGNED, STALE with rawLineDigest fallback and local 1-hop check", async () => {
    const a1 = doc("docs/a.md", "---\nreactor: true\n---\naxiom v1 ^a1\n");
    const b1 = doc("docs/b.md", "---\nreactor: true\n---\nderived [basis:: [[a#^a1]]] ^b1\n");
    const c1 = doc("docs/c.md", "---\nreactor: true\n---\nleaf [basis:: [[b#^b1]]]\n");
    const u1 = doc("docs/u.md", "---\nreactor: true\n---\nunrec [basis:: [[a#^a1]]]\n");
    const edges: Edge[] = [
      { from: { uri: "docs/b.md", anchor: "^b1", lineStart: 4 }, to: { uri: "docs/a.md", anchor: "^a1" }, kind: "doc-doc", rel: "basis" },
      { from: { uri: "docs/c.md", lineStart: 4 }, to: { uri: "docs/b.md", anchor: "^b1" }, kind: "doc-doc", rel: "basis", meta: { rawLineDigest: sha256_16("leaf [basis:: [[b#^b1]]]") } },
      { from: { uri: "docs/u.md", lineStart: 4 }, to: { uri: "docs/a.md", anchor: "^a1" }, kind: "doc-doc", rel: "basis" },
    ];
    const seed: ParsedLedger = {
      exists: true, version: 1, baseDocTree: "0000000000000000", baseCodeTree: "0000000000000000",
      blocks: new Map([["docs/a.md#^a1", sha256_16("axiom v0")], ["docs/b.md#^b1", sha256_16("derived [basis:: [[a#^a1]]]")]]),
      edges: new Map([
        [ledgerEdgeKey("docs/b.md#^b1", "docs/a.md#^a1", "basis"), { from: "docs/b.md#^b1", from_digest: sha256_16("derived [basis:: [[a#^a1]]]"), rel: "basis", to: "docs/a.md#^a1", to_digest: sha256_16("axiom v0") }],
        [ledgerEdgeKey("docs/c.md", "docs/b.md#^b1", "basis"), { from: "docs/c.md", from_digest: sha256_16("leaf [basis:: [[b#^b1]]]"), rel: "basis", to: "docs/b.md#^b1", to_digest: sha256_16("derived [basis:: [[a#^a1]]]") }],
      ]),
    };
    await withLedger([a1, b1, c1, u1, state(".reactor/ledger.toml", serializeLedgerToml(seed))], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, edges);
      expect(ev.basisEdges.map((e) => [e.fromKey, e.state])).toEqual([["docs/b.md#^b1", "STALE"], ["docs/c.md", "ALIGNED"], ["docs/u.md", "UNRECORDED"]]);
      expect(ev.basisEdges[1]?.curFromDigest).toBe(sha256_16("leaf [basis:: [[b#^b1]]]"));
    });
  });
});

describe("advanceLedger partial sync, pruning, E2E-5 1-hop chain, and WeakMap cache", () => {
  test("rejects empty or unmatched targets and updates/prunes state[#anchor] and block targets", async () => {
    const d = doc("docs/a.md", "---\nreactor: true\n---\nrule ^r1\n"), s = state("src/a.ts", "export const x = 1;\n");
    const active: Edge[] = [{ from: { uri: "docs/a.md", anchor: "^r1", lineStart: 4 }, to: { uri: "src/a.ts", anchor: "x" }, kind: "doc-state", rel: "anchors" }];
    const stale: ParsedLedger = {
      exists: true, version: 1, baseDocTree: "0000", baseCodeTree: "0000", blocks: new Map([["docs/a.md#^r1", "old"]]),
      edges: new Map([
        [ledgerEdgeKey("docs/a.md#^r1", "src/a.ts#x", "anchors"), { from: "docs/a.md#^r1", from_digest: "old", rel: "anchors", to: "src/a.ts#x", to_digest: "old" }],
        [ledgerEdgeKey("docs/a.md#^r1", "src/a.ts#deleted", "anchors"), { from: "docs/a.md#^r1", from_digest: "old", rel: "anchors", to: "src/a.ts#deleted", to_digest: "old" }],
      ]),
    };
    await withLedger([d, s], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, active);
      expect(() => advanceLedger(stale, ev, {})).toThrow(ReactorConfigError);
      expect(() => advanceLedger(stale, ev, { targets: ["nonexistent.md"] })).toThrow(ReactorConfigError);
      expect(() => advanceLedger(stale, ev, { targets: ["docs/a.md#^missing"] })).toThrow(ReactorConfigError);
      const resDel = advanceLedger(stale, ev, { targets: ["src/a.ts#deleted"] });
      expect(resDel.prunedEdges).toBe(1);
      expect(resDel.watermarkAdvanced).toBe(false);
      const resState = advanceLedger(resDel.ledger, ev, { targets: ["src/a.ts#x"], headRev: "rev-x" });
      expect(resState.watermarkAdvanced).toBe(true);
      expect(resState.ledger.parentGitRev).toBe("rev-x");
      expect(resState.ledger.baseCodeTree).toBe(ev.curCodeTree);
      const blockOnly = advanceLedger(stale, ev, { targets: ["a#^r1"] });
      expect(blockOnly.updatedBlocks).toBe(1);
      expect(blockOnly.prunedEdges).toBe(1);
      expect(blockOnly.watermarkAdvanced).toBe(true);
      const stateWide = advanceLedger(stale, ev, { targets: ["src/a.ts"] });
      expect(stateWide.prunedEdges).toBe(1);
      expect(stateWide.watermarkAdvanced).toBe(true);
    });
    const aliased = doc("docs/a.md", "---\nreactor: true\naliases: [core-spec]\n---\nR1 v2 ^r1\n");
    await withLedger([aliased, s], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, active);
      const resAlias = advanceLedger(stale, ev, { targets: ["core-spec#"], headRev: "rev-alias" });
      expect(resAlias.watermarkAdvanced).toBe(true);
      expect(resAlias.ledger.parentGitRev).toBe("rev-alias");
    });
  });

  test("partial sync on A in A#^a1 <- B#^b1 <- C keeps B STALE, C ALIGNED, and holds watermark", async () => {
    const aV1 = doc("docs/a.md", "---\nreactor: true\n---\nA v1 ^a1\n"), aV2 = doc("docs/a.md", "---\nreactor: true\n---\nA v2 ^a1\n");
    const bDoc = doc("docs/b.md", "---\nreactor: true\n---\nB [basis:: [[a#^a1]]] ^b1\n"), cDoc = doc("docs/c.md", "---\nreactor: true\n---\nC [basis:: [[b#^b1]]]\n");
    const edges: Edge[] = [
      { from: { uri: "docs/b.md", anchor: "^b1", lineStart: 4 }, to: { uri: "docs/a.md", anchor: "^a1" }, kind: "doc-doc", rel: "basis" },
      { from: { uri: "docs/c.md", lineStart: 4 }, to: { uri: "docs/b.md", anchor: "^b1" }, kind: "doc-doc", rel: "basis" },
    ];
    const synced = await withLedger([aV1, bDoc, cDoc], async (svc, nodes, snap) => {
      const ev = await svc.evaluateWorkspace({ snapshot: snap }, nodes, edges);
      const empty: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
      return advanceLedger(empty, ev, { reviewedAll: true, headRev: "rev-1" }).ledger;
    });
    expect(synced.parentGitRev).toBe("rev-1");
    await withLedger([aV2, bDoc, cDoc, state(".reactor/ledger.toml", serializeLedgerToml(synced))], async (svc, nodes, snap) => {
      const ev2 = await svc.evaluateWorkspace({ snapshot: snap }, nodes, edges);
      const partial = advanceLedger(synced, ev2, { targets: ["docs/a.md"], headRev: "rev-2" });
      expect(partial.watermarkAdvanced).toBe(false);
      expect(partial.ledger.baseDocTree).toBe(synced.baseDocTree);
      expect(partial.ledger.parentGitRev).toBe("rev-1");
      await withLedger([aV2, bDoc, cDoc, state(".reactor/ledger.toml", partial.toml)], async (svc3, nodes3, snap3) => {
        const ev3 = await svc3.evaluateWorkspace({ snapshot: snap3 }, nodes3, edges);
        expect(ev3.basisEdges.map((e) => [e.fromKey, e.state])).toEqual([["docs/b.md#^b1", "STALE"], ["docs/c.md", "ALIGNED"]]);
      });
    });
  });

  test("caches loadLedger and evaluateWorkspace per Snapshot and clears WeakMaps on dispose", async () => {
    const snap = createMemorySnapshot([doc("a.md", "---\nreactor: true\n---\nhi ^h1\n")]), edges: Edge[] = [];
    let svc: LedgerService | undefined;
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(ledgerServicePlugin, {});
    host.use(definePlugin({ name: "cap", inject: ["ledger"], apply(ctx) { svc = ctx.ledger; } }), undefined);
    await host.boot();
    if (svc === undefined) throw new Error("ledger service missing");
    const l1 = await svc.loadLedger(snap);
    expect(await svc.loadLedger(snap)).toBe(l1);
    const ev1 = await svc.evaluateWorkspace({ snapshot: snap }, snap.nodes, edges);
    expect(await svc.evaluateWorkspace({ snapshot: snap }, snap.nodes, edges)).toBe(ev1);
    expect(svc.lastEvaluation()).toBe(ev1);
    await host.dispose();
    expect(await svc.loadLedger(snap)).not.toBe(l1);
    expect(svc.lastEvaluation()).toBeUndefined();
  });
});
