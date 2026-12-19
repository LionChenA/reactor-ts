import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, definePlugin } from "@reactor/core";
import type { Edge, Node, ReactorHost } from "@reactor/core";
import {
  createGraphService,
  docLinksExtractorPlugin,
  fsInputPlugin,
  graphServicePlugin,
} from "@reactor/builtins";
import type { GraphService, GraphServiceConfig } from "@reactor/builtins";
import { makeRepo, runPipeline, startReactor } from "./helpers";

const A_CONTENT = `---
id: A-node
depends_on:
  - B-node
  - C-node
---

[depends_on:: [[B-node#sec|alias]]]
See [[C-node#anchor|the alias]] and [label](b-file.md#x) plus [ext](https://example.com/a.md), [anchor](#sec) and [img](picture.png).

Inline \`[[GhostInline]]\` stays inert.

\`\`\`md
[[FencedGhost]]
[fake:: [[FencedTyped]]]
\`\`\`

[basis:: [[D-node]]]
`;

describe("docLinksExtractorPlugin", () => {
  test("extracts depends_on, typed relations, wikilinks, markdown links with anchors and line numbers", async () => {
    const root = await makeRepo({
      "docs/a.md": A_CONTENT,
      "docs/b-file.md": "---\nid: B-node\n---\n# B\n",
      "docs/c.md": "---\nid: C-node\n---\n# C\n",
      "docs/d.md": "---\nid: D-node\n---\n# D\n",
    });
    const result = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root });
      host.use(docLinksExtractorPlugin, {});
    });
    const fromA = result.edges.filter((e) => e.from.uri === "docs/a.md");
    expect(result.edges.length).toBe(6);
    expect(fromA.every((e) => e.kind === "doc-doc")).toBe(true);
    const find = (rel: string, to: string): boolean => fromA.some((e) => e.rel === rel && e.to.uri === to);
    expect(find("depends_on", "docs/b-file.md")).toBe(true);
    expect(find("depends_on", "docs/c.md")).toBe(true);
    expect(fromA.some((e) => e.rel === "depends_on" && e.to.anchor === "sec")).toBe(true);
    expect(find("wikilink", "docs/c.md")).toBe(true);
    const wikilink = fromA.find((e) => e.rel === "wikilink");
    expect(wikilink?.to.anchor).toBe("anchor");
    expect(wikilink?.from.lineStart).toBe(9);
    expect(find("markdown-link", "docs/b-file.md")).toBe(true);
    expect(find("basis", "docs/d.md")).toBe(true);
    const dependsOn = fromA.find((e) => e.rel === "depends_on" && e.to.anchor === undefined);
    expect("lineStart" in (dependsOn?.from ?? {})).toBe(false);
    const targets = fromA.map((e) => e.to.uri);
    expect(targets).not.toContain("GhostInline");
    expect(targets).not.toContain("FencedGhost");
    expect(targets).not.toContain("FencedTyped");
    expect(targets.every((t) => t.startsWith("docs/"))).toBe(true);
  });

  test("PEP RFC-822 headers resolve by numeric stem when enabled", async () => {
    const root = await makeRepo({
      "peps/pep-0483.md": "PEP: 483\nTitle: T\nRequires: 484\nReplaces: 484\nSuperseded-By: 484\n\nbody\n",
      "peps/pep-0484.md": "PEP: 484\nTitle: T\n\nbody\n",
    });
    const without = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root });
      host.use(docLinksExtractorPlugin, {});
    });
    expect(without.edges).toEqual([]);
    const withHeaders = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root });
      host.use(docLinksExtractorPlugin, { enablePepHeaders: true });
    });
    const rels = withHeaders.edges.map((e) => `${e.rel}->${e.to.uri}`).sort();
    expect(rels).toEqual([
      "replaces->peps/pep-0484.md",
      "requires->peps/pep-0484.md",
      "superseded-by->peps/pep-0484.md",
    ]);
  });
});

describe("graphServicePlugin", () => {
  const node = (uri: string): Node => ({ uri, kind: "doc", digest: `d-${uri}` });
  const edge = (from: string, to: string, rel: string, kind: "doc-doc" | "doc-state" = "doc-doc") => ({
    from: { uri: from },
    to: { uri: to },
    kind,
    rel,
  });

  function graphPipeline(setup?: (host: ReactorHost) => void): (host: ReactorHost) => void {
    return (host) => {
      host.use(definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot: createMemorySnapshot([node("a.md"), node("b.md"), node("c.md"), node("d.md")]) }));
        },
      }), undefined);
      host.use(definePlugin({
        name: "fixture-edges",
        apply(ctx) {
          ctx.stage.extract(() => [edge("a.md", "b.md", "depends_on"), edge("b.md", "c.md", "depends_on"), edge("a.md", "d.md", "wikilink")]);
        },
      }), undefined);
      host.use(graphServicePlugin, {});
      setup?.(host);
    };
  }

  test("downstream analyzers see fresh topology via injected graph service", async () => {
    let captured: GraphService | undefined;
    let sawDuringAnalyze = false;
    await runPipeline((host) => {
      graphPipeline((inner) => {
        inner.use(definePlugin({
          name: "capture",
          inject: ["graph"],
          apply(ctx) {
            captured = ctx.graph;
            ctx.stage.analyze(({ nodes }) => {
              sawDuringAnalyze = nodes.length === 4 && ctx.graph.hasNode("a.md");
              return [];
            });
          },
        }), undefined);
      })(host);
    }, undefined, "fixture");
    const graph = captured;
    expect(graph).toBeDefined();
    expect(sawDuringAnalyze).toBe(true);
    expect(graph?.outgoing("a.md").map((e) => e.to.uri)).toEqual(["b.md", "d.md"]);
    expect(graph?.outgoing("a.md", ["depends_on"]).map((e) => e.to.uri)).toEqual(["b.md"]);
    expect(graph?.outgoing("missing.md")).toEqual([]);
    expect(graph?.incoming("c.md").map((e) => e.from.uri)).toEqual(["b.md"]);
    expect(graph?.incoming("a.md")).toEqual([]);
    expect(graph?.hasNode("a.md")).toBe(true);
    expect(graph?.hasNode("zz.md")).toBe(false);
    expect(graph?.isReachable("a.md", "c.md")).toBe(true);
    expect(graph?.isReachable("a.md", "c.md", ["wikilink"])).toBe(false);
    expect(graph?.isReachable("c.md", "a.md")).toBe(false);
    expect(graph?.isReachable("a.md", "a.md")).toBe(true);
    expect(graph?.findCycles()).toEqual([]);
  });

  test("createGraphService filters cycle detection by rel, unfiltered means all rels", () => {
    const graph = createGraphService();
    graph.update([node("x.md"), node("y.md")], [edge("x.md", "y.md", "wikilink"), edge("y.md", "x.md", "wikilink")]);
    expect(graph.findCycles(["depends_on"])).toEqual([]);
    const onWikilink = graph.findCycles(["wikilink"]);
    expect(onWikilink).toHaveLength(1);
    expect(onWikilink[0]).toEqual(["x.md", "y.md"]);
    expect(graph.findCycles()).toHaveLength(1);
    graph.update([node("x.md"), node("y.md")], [edge("x.md", "y.md", "depends_on"), edge("y.md", "x.md", "depends_on")]);
    expect(graph.findCycles(["depends_on"])).toHaveLength(1);
  });

  test("flags broken doc-doc links but tolerates doc-state edges, and honors checkBrokenLinks off", async () => {
    const broken = await runPipeline((host) => {
      graphPipeline((inner) => {
        inner.use(definePlugin({
          name: "broken-edge",
          apply(ctx) {
            ctx.stage.extract(() => [edge("a.md", "ghost.md", "mentions"), edge("a.md", "state-target.bin", "anchors", "doc-state")]);
          },
        }), undefined);
      })(host);
    }, undefined, "fixture");
    const brokenLinks = broken.diagnostics.filter((d) => d.code === "graph/broken-link");
    expect(brokenLinks).toHaveLength(1);
    expect(brokenLinks[0]?.level).toBe("error");
    expect(brokenLinks[0]?.at.uri).toBe("a.md");
    expect(brokenLinks[0]?.related).toEqual([{ uri: "ghost.md" }]);

    const lenient = await runPipeline((host) => {
      host.use(definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot: createMemorySnapshot([node("a.md")]) }));
        },
      }), undefined);
      host.use(definePlugin({
        name: "broken-edge",
        apply(ctx) { ctx.stage.extract(() => [edge("a.md", "ghost.md", "mentions")]); },
      }), undefined);
      host.use(graphServicePlugin, { checkBrokenLinks: false });
    }, undefined, "fixture");
    expect(lenient.diagnostics.some((d) => d.code === "graph/broken-link")).toBe(false);
  });

  test("flags cycles over acyclicRels as error diagnostics", async () => {
    const result = await runPipeline((host) => {
      host.use(definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot: createMemorySnapshot([node("x.md"), node("y.md")]) }));
        },
      }), undefined);
      host.use(definePlugin({
        name: "cycle-edges",
        apply(ctx) { ctx.stage.extract(() => [edge("x.md", "y.md", "depends_on"), edge("y.md", "x.md", "depends_on")]); },
      }), undefined);
      host.use(graphServicePlugin, {});
    }, undefined, "fixture");
    const cycles = result.diagnostics.filter((d) => d.code === "graph/cycle");
    expect(cycles).toHaveLength(1);
    expect(cycles[0]?.level).toBe("error");
    expect(cycles[0]?.at.uri).toBe("x.md");
  });

  test("startReactor + load covers direct snapshot access without a full pipeline", async () => {
    const host = await startReactor((host) => {
      host.use(definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot: createMemorySnapshot([node("a.md")]) }));
        },
      }), undefined);
    });
    try {
      const input = await host.load("fixture");
      expect(input.snapshot.nodes.map((n) => n.uri)).toEqual(["a.md"]);
    } finally {
      await host.dispose();
    }
  });

  test("getNode, nodes, edges, ensureIndexed, and Location-aware neighbors", () => {
    const g = createGraphService();
    const ns: Node[] = [node("docs/a.md"), node("docs/b.md"), { uri: "src/auth.ts", kind: "state", digest: "s1" }];
    const es: Edge[] = [
      { from: { uri: "docs/a.md", anchor: "^c1" }, to: { uri: "docs/b.md", anchor: "^b1" }, kind: "doc-doc", rel: "basis" },
      { from: { uri: "docs/b.md", anchor: "^b1" }, to: { uri: "docs/a.md", anchor: "^c1" }, kind: "doc-doc", rel: "mentions" },
      { from: { uri: "docs/a.md", anchor: "^c2" }, to: { uri: "src/auth.ts" }, kind: "doc-state", rel: "anchors" },
    ];
    g.ensureIndexed(ns, es); g.ensureIndexed(ns, es);
    expect([g.getNode("docs/a.md")?.uri, g.getNode("z"), g.nodes().length, g.edges().length]).toEqual(["docs/a.md", undefined, 3, 3]);
    expect([g.neighbors("docs/a.md#^c1", "out").map((e) => e.rel), g.neighbors({ uri: "docs/a.md", anchor: "#^c1" }, "in").map((e) => e.rel), g.neighbors({ uri: "docs/a.md", anchor: "^c1" }, "both", ["basis"]).map((e) => e.rel)]).toEqual([["basis"], ["mentions"], ["basis"]]);
    expect([g.neighbors("docs/a.md", "both").length, g.neighbors("src/auth.ts", "in").map((e) => e.from.anchor)]).toEqual([3, ["^c2"]]);
  });

  test("basis/supersedes cycles, block-anchors, state-link toggle, code-todo, and effect teardown", async () => {
    const doc = (uri: string, content?: string, blocks?: readonly string[]): Node => ({ uri, kind: "doc", digest: `d-${uri}`, ...(content ? { content } : {}), ...(blocks ? { meta: { blocks } } : {}) });
    const run = async (es: readonly Edge[], cfg: GraphServiceConfig = {}, drop = false) => {
      let off: (() => void) | undefined;
      const host = await startReactor((h) => { h.use(definePlugin({ name: "e", apply(ctx) { ctx.stage.extract(() => es); } }), undefined); off = h.use(graphServicePlugin, cfg); });
      if (drop) off?.();
      try { return await host.run({ snapshot: createMemorySnapshot([doc("a.md", "X ^x\n"), doc("b.md", undefined, ["y"]), doc("c.md", "C\n"), doc("docs/a.md", "Ok ^c1\n```\nFake ^nonexistent\n```\n")]) }); } finally { await host.dispose(); }
    };
    const todo = (uri: string, anchor: string | undefined, lineStart: number): Edge => ({ from: anchor ? { uri, anchor } : { uri }, to: { uri: "src/app.ts", lineStart, lineEnd: lineStart }, kind: "doc-state", rel: "plans", meta: { origin: "code-todo" } });
    const r1 = await run([{ from: { uri: "a.md", anchor: "^x" }, to: { uri: "b.md", anchor: "^y" }, kind: "doc-doc", rel: "basis" }, { from: { uri: "b.md", anchor: "^y" }, to: { uri: "a.md", anchor: "^x" }, kind: "doc-doc", rel: "basis" }, { from: { uri: "c.md" }, to: { uri: "docs/a.md", anchor: "^nonexistent" }, kind: "doc-doc", rel: "basis" }, { from: { uri: "c.md" }, to: { uri: "docs/a.md", anchor: "^c1" }, kind: "doc-doc", rel: "basis" }, edge("c.md", "src/missing.ts", "anchors", "doc-state"), todo("docs/a.md", "^missing", 12), todo("ghost.md", undefined, 20)]);
    expect(r1.diagnostics.filter((d) => d.code === "graph/cycle" && d.level === "error")).toHaveLength(1);
    expect(r1.diagnostics.filter((d) => d.code === "graph/broken-anchor")).toEqual([expect.objectContaining({ level: "error", at: { uri: "c.md" }, related: [{ uri: "docs/a.md" }] }), expect.objectContaining({ level: "error", at: { uri: "src/app.ts", lineStart: 12, lineEnd: 12 }, related: [{ uri: "docs/a.md" }] })]);
    expect(r1.diagnostics.filter((d) => d.code === "graph/broken-link")).toEqual([expect.objectContaining({ level: "error", at: { uri: "src/app.ts", lineStart: 20, lineEnd: 20 }, related: [{ uri: "ghost.md" }] })]);
    expect((await run([edge("c.md", "src/missing.ts", "anchors", "doc-state")], { checkBrokenStateLinks: true })).diagnostics.map((d) => d.code)).toEqual(["graph/broken-link"]);
    expect([(await run([edge("a.md", "b.md", "supersedes"), edge("b.md", "a.md", "supersedes")])).diagnostics.map((d) => d.code), (await run([edge("a.md", "b.md", "supersedes"), edge("b.md", "a.md", "supersedes")], {}, true)).diagnostics]).toEqual([["graph/cycle"], []]);
  });
});
