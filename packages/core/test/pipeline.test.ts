import { describe, expect, test } from "bun:test";
import {
  createMemorySnapshot,
  createReactor,
  definePlugin,
  ReactorInputError,
  ReactorRenderError,
  ReactorStageError,
} from "@reactor/core";
import type { Node, ReactorHost, RunInput } from "@reactor/core";

declare module "@reactor/core" {
  interface Services {
    svcA: { readonly id: string };
  }
}

const doc = (uri: string, content?: string): Node => ({
  uri,
  kind: "doc",
  digest: `digest-${uri}`,
  ...(content === undefined ? {} : { content }),
});

const inputWith = (...uris: readonly string[]): RunInput => ({ snapshot: createMemorySnapshot(uris.map((uri) => doc(uri))) });

function buildPipeline(): { host: ReactorHost; seen: string[] } {
  const host = createReactor();
  const seen: string[] = [];
  host.use(definePlugin({
    name: "f-one",
    apply(ctx) { ctx.stage.filter((nodes) => { seen.push("filter:one"); return nodes.filter((n) => n.uri !== "b.md"); }); },
  }), undefined);
  host.use(definePlugin({
    name: "f-two",
    apply(ctx) { ctx.stage.filter((nodes) => { seen.push("filter:two"); return [...nodes]; }); },
  }), undefined);
  host.use(definePlugin({
    name: "e-one",
    apply(ctx) {
      ctx.stage.extract((nodes) => { seen.push("extract:one"); return nodes.map((n) => ({ from: { uri: n.uri }, to: { uri: "one-target.md" }, kind: "doc-doc" as const, rel: "mentions" })); });
    },
  }), undefined);
  host.use(definePlugin({
    name: "e-two",
    apply(ctx) {
      ctx.stage.extract((nodes) => { seen.push("extract:two"); return nodes.map((n) => ({ from: { uri: n.uri }, to: { uri: "two-target.md" }, kind: "doc-doc" as const, rel: "mentions" })); });
    },
  }), undefined);
  host.use(definePlugin({
    name: "a-one",
    apply(ctx) { ctx.stage.analyze(async ({ nodes }) => { seen.push("analyze:one"); return nodes.map((n) => ({ code: "one", level: "info" as const, at: { uri: n.uri }, message: "one" })); }); },
  }), undefined);
  host.use(definePlugin({
    name: "a-two",
    apply(ctx) { ctx.stage.analyze(({ nodes }) => { seen.push("analyze:two"); return nodes.map((n) => ({ code: "two", level: "info" as const, at: { uri: n.uri }, message: "two" })); }); },
  }), undefined);
  return { host, seen };
}

describe("three-stage read-only pipeline", () => {
  test("stages run in registration order, receive the RunInput, and accumulate across plugins", async () => {
    const { host, seen } = buildPipeline();
    await host.boot();
    const result = await host.run(inputWith("a.md", "b.md", "c.md"));
    expect(seen).toEqual([
      "filter:one", "filter:two",
      "extract:one", "extract:two",
      "analyze:one", "analyze:two",
    ]);
    expect(result.nodes.map((n) => n.uri)).toEqual(["a.md", "c.md"]);
    expect(result.edges).toHaveLength(4);
    expect(result.diagnostics).toHaveLength(4);
    await host.dispose();
  });

  test("filters and extractors see the exact RunInput instance passed to run()", async () => {
    const host = createReactor();
    const observed: unknown[] = [];
    host.use(definePlugin({
      name: "observer-filter",
      apply(ctx) { ctx.stage.filter(async (nodes, input) => { observed.push(input); return nodes; }); },
    }), undefined);
    host.use(definePlugin({
      name: "observer-extract",
      apply(ctx) { ctx.stage.extract(async (_nodes, input) => { observed.push(input); return []; }); },
    }), undefined);
    await host.boot();
    const input = inputWith("a.md");
    await host.run(input);
    expect(observed).toEqual([input, input]);
    await host.dispose();
  });

  test("upTo truncates right after the requested stage", async () => {
    const filtered = buildPipeline();
    await filtered.host.boot();
    const throughFilter = await filtered.host.run(inputWith("a.md", "b.md", "c.md"), { upTo: "filter" });
    expect(throughFilter.nodes.map((n) => n.uri)).toEqual(["a.md", "c.md"]);
    expect(throughFilter.edges).toEqual([]);
    expect(throughFilter.diagnostics).toEqual([]);
    await filtered.host.dispose();

    const extracted = buildPipeline();
    await extracted.host.boot();
    const throughExtract = await extracted.host.run(inputWith("a.md", "b.md", "c.md"), { upTo: "extract" });
    expect(throughExtract.nodes.map((n) => n.uri)).toEqual(["a.md", "c.md"]);
    expect(throughExtract.edges).toHaveLength(4);
    expect(throughExtract.diagnostics).toEqual([]);
    await extracted.host.dispose();

    const full = buildPipeline();
    await full.host.boot();
    const throughAnalyze = await full.host.run(inputWith("a.md", "b.md", "c.md"), { upTo: "analyze" });
    expect(throughAnalyze.diagnostics).toHaveLength(4);
    await full.host.dispose();
  });

  test("filter/extract fail fast with ReactorStageError", async () => {
    for (const stage of ["filter", "extract"] as const) {
      const host = createReactor();
      const boom = (): never => { throw new Error(`${stage} boom`); };
      host.use(definePlugin({ name: "victim", apply(ctx) { ctx.stage[stage](boom); } }), undefined);
      await host.boot();
      const error = await host.run(inputWith("a.md")).catch((e: unknown) => e);
      if (!(error instanceof ReactorStageError)) throw new Error("expected ReactorStageError");
      expect(error.stage).toBe(stage);
      expect(error.plugin).toBe("victim");
      expect(error.message).toContain(stage);
      await host.dispose();
    }
  });

  test("analyze isolates failures into core/analyzer-failed diagnostics while healthy analyzers still report", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "bad-analyzer",
      apply(ctx) { ctx.stage.analyze(() => { throw new Error("boom"); }); },
    }), undefined);
    host.use(definePlugin({
      name: "good-analyzer",
      apply(ctx) { ctx.stage.analyze(({ nodes }) => nodes.map((n) => ({ code: "good", level: "warn" as const, at: { uri: n.uri }, message: "observed" }))); },
    }), undefined);
    await host.boot();
    const result = await host.run(inputWith("a.md"));
    expect(result.diagnostics).toHaveLength(2);
    const failed = result.diagnostics.find((d) => d.code === "core/analyzer-failed");
    expect(failed?.level).toBe("warn");
    expect(failed?.at.uri).toBe("plugin:bad-analyzer");
    expect(failed?.message).toContain("boom");
    expect(result.diagnostics.some((d) => d.code === "good")).toBe(true);
    await host.dispose();
  });

  test("analyze receives accumulated nodes, edges, and the full RunInput with base and history", async () => {
    const host = createReactor();
    let observed: { nodes: number; edges: number; baseContent: string | undefined; historyRevs: readonly string[] } | undefined;
    host.use(definePlugin({
      name: "observer",
      apply(ctx) {
        ctx.stage.analyze(async ({ nodes, edges, input }) => {
          observed = {
            nodes: nodes.length,
            edges: edges.length,
            baseContent: input.base === undefined ? undefined : await input.base.readContent("old.md"),
            historyRevs: (input.history ?? []).map((change) => change.rev),
          };
          return [];
        });
      },
    }), undefined);
    await host.boot();
    const input: RunInput = {
      snapshot: createMemorySnapshot([doc("a.md"), doc("b.md")]),
      base: createMemorySnapshot([doc("old.md", "old content")]),
      history: [{ rev: "c2", touchedUris: ["a.md"] }, { rev: "c1", touchedUris: ["old.md"] }],
    };
    await host.run(input);
    expect(observed).toEqual({ nodes: 2, edges: 0, baseContent: "old content", historyRevs: ["c2", "c1"] });
    await host.dispose();
  });
});

describe("renderer adapters", () => {
  test("unregistered format throws ReactorRenderError", async () => {
    const host = createReactor();
    await host.boot();
    const result = await host.run(inputWith("a.md"));
    expect(() => host.render(result, "nope")).toThrow(ReactorRenderError);
    await host.dispose();
  });

  test("throwing renderer fails fast with ReactorRenderError", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "boom-renderer",
      apply(ctx) { ctx.renderer.register("boom", () => { throw new Error("render boom"); }); },
    }), undefined);
    await host.boot();
    const result = await host.run(inputWith("a.md"));
    let caught: unknown;
    try {
      host.render(result, "boom");
    } catch (error: unknown) {
      if (error instanceof ReactorRenderError) caught = error;
      else throw error;
    }
    if (!(caught instanceof ReactorRenderError)) throw new Error("expected ReactorRenderError");
    expect(caught.format).toBe("boom");
    expect(caught.message).toContain("boom");
    await host.dispose();
  });
});

describe("isolate scopes", () => {
  test("two profiles run in one process with zero service/input/stage/renderer cross-contamination", async () => {
    const profile = (id: string) => (host: ReactorHost): void => {
      host.use(definePlugin({ name: "provider", apply(ctx) { ctx.provide("svcA", { id }); } }), undefined);
      host.use(definePlugin({
        name: "reader",
        inject: ["svcA"],
        apply(ctx) {
          ctx.input.register("mem", async () => ({ snapshot: createMemorySnapshot([doc(`${ctx.svcA.id}.md`)]) }));
          ctx.renderer.register("x", () => `render:${ctx.svcA.id}`);
        },
      }), undefined);
    };
    const parent = createReactor();
    const childA = parent.isolate("svcA");
    const childB = parent.isolate("svcA");
    profile("A")(childA);
    profile("B")(childB);
    await childA.boot();
    await childB.boot();
    const resultA = await childA.run(await childA.load("mem"));
    const resultB = await childB.run(await childB.load("mem"));
    expect(resultA.nodes.map((n) => n.uri)).toEqual(["A.md"]);
    expect(resultB.nodes.map((n) => n.uri)).toEqual(["B.md"]);
    expect(childA.render(resultA, "x")).toBe("render:A");
    expect(childB.render(resultB, "x")).toBe("render:B");
    await expect(parent.load("mem")).rejects.toBeInstanceOf(ReactorInputError);
    const parentResult = await parent.run(inputWith());
    expect(parentResult.nodes).toEqual([]);
    await childA.dispose();
    await childB.dispose();
    await parent.dispose();
  });
});
