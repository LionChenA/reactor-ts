import { describe, expect, test } from "bun:test";
import {
  createMemorySnapshot,
  createReactor,
  definePlugin,
  ReactorBootError,
  ReactorInputError,
} from "@reactor/core";
import type { Node, RunInput } from "@reactor/core";

const doc = (uri: string, content?: string): Node => ({
  uri,
  kind: "doc",
  digest: `digest-${uri}`,
  ...(content === undefined ? {} : { content }),
});

const manualSnapshot = (nodes: readonly Node[]): RunInput["snapshot"] => ({
  nodes,
  readContent: async () => undefined,
});

describe("input adapters and memory snapshots", () => {
  test("createMemorySnapshot exposes lazy content reads, copies nodes, and carries optional meta", async () => {
    const nodes = [doc("a.md", "A body"), doc("b.md")];
    const snapshot = createMemorySnapshot(nodes, { origin: "test" });
    expect(snapshot.nodes).not.toBe(nodes);
    expect(snapshot.nodes).toEqual(nodes);
    expect(await snapshot.readContent("a.md")).toBe("A body");
    expect(await snapshot.readContent("b.md")).toBeUndefined();
    expect(await snapshot.readContent("ghost.md")).toBeUndefined();
    expect(snapshot.meta).toEqual({ origin: "test" });
    expect(createMemorySnapshot(nodes).meta).toBeUndefined();
  });

  test("createMemorySnapshot fails fast naming the duplicate uri", () => {
    expect(() => createMemorySnapshot([doc("dup.md"), doc("dup.md")])).toThrow(ReactorInputError);
    try {
      createMemorySnapshot([doc("dup.md"), doc("dup.md")]);
    } catch (error: unknown) {
      if (!(error instanceof ReactorInputError)) throw new Error("expected ReactorInputError");
      expect(error.message).toContain('duplicate node uri "dup.md"');
      expect(error.uri).toBe("dup.md");
    }
  });

  test("duplicate input adapter registration in one scope fails fast at boot", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "first-registrant",
      apply(ctx) { ctx.input.register("dup", async () => ({ snapshot: createMemorySnapshot([]) })); },
    }), undefined);
    host.use(definePlugin({
      name: "second-registrant",
      apply(ctx) { ctx.input.register("dup", async () => ({ snapshot: createMemorySnapshot([]) })); },
    }), undefined);
    const error = await host.boot().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReactorBootError);
    expect((error as Error).message).toContain('duplicate input adapter registration "dup"');
    await host.dispose();
  });

  test("host.load rejects with ReactorInputError when no adapter is registered", async () => {
    const host = createReactor();
    await host.boot();
    await expect(host.load("missing")).rejects.toBeInstanceOf(ReactorInputError);
    await host.dispose();
  });

  test("a throwing adapter is wrapped in ReactorInputError with the cause preserved", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "throwing-owner",
      apply(ctx) {
        ctx.input.register("boom", async () => { throw new Error("disk exploded"); });
      },
    }), undefined);
    await host.boot();
    const error = await host.load("boom").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReactorInputError);
    if (error instanceof ReactorInputError) {
      expect(error.message).toContain('input adapter "boom" failed');
      expect(error.cause).toBeInstanceOf(Error);
      expect((error.cause as Error).message).toBe("disk exploded");
    }
    await host.dispose();
  });

  test("an adapter-level ReactorInputError propagates unwrapped", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "failing-owner",
      apply(ctx) {
        ctx.input.register("fail", async () => { throw new ReactorInputError("repo is not a git work tree", { adapter: "fail" }); });
      },
    }), undefined);
    await host.boot();
    const error = await host.load("fail").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReactorInputError);
    expect((error as ReactorInputError).cause).toBeUndefined();
    await host.dispose();
  });

  test("explicit cleanup removes a registration and allows clean re-registration", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "re-registering-owner",
      apply(ctx) {
        const cleanup = ctx.input.register("mem", async () => ({ snapshot: createMemorySnapshot([doc("first.md")]) }));
        cleanup();
        ctx.input.register("mem", async () => ({ snapshot: createMemorySnapshot([doc("second.md")]) }));
      },
    }), undefined);
    await host.boot();
    const input = await host.load("mem");
    expect(input.snapshot.nodes.map((node) => node.uri)).toEqual(["second.md"]);
    await host.dispose();
  });

  test("host.load fails fast on duplicate uris in snapshot or base", async () => {
    const dupSnapshotHost = createReactor();
    dupSnapshotHost.use(definePlugin({
      name: "dup-owner",
      apply(ctx) {
        ctx.input.register("dup", async () => ({ snapshot: manualSnapshot([doc("a.md"), doc("a.md")]) }));
      },
    }), undefined);
    await dupSnapshotHost.boot();
    const snapshotError = await dupSnapshotHost.load("dup").catch((e: unknown) => e);
    expect(snapshotError).toBeInstanceOf(ReactorInputError);
    expect((snapshotError as Error).message).toContain('duplicate node uri "a.md"');
    await dupSnapshotHost.dispose();

    const dupBaseHost = createReactor();
    dupBaseHost.use(definePlugin({
      name: "dup-base-owner",
      apply(ctx) {
        ctx.input.register("dup-base", async () => ({
          snapshot: createMemorySnapshot([doc("a.md")]),
          base: manualSnapshot([doc("a.md"), doc("a.md")]),
        }));
      },
    }), undefined);
    await dupBaseHost.boot();
    const baseError = await dupBaseHost.load("dup-base").catch((e: unknown) => e);
    expect(baseError).toBeInstanceOf(ReactorInputError);
    expect((baseError as Error).message).toContain("base");
    await dupBaseHost.dispose();
  });

  test("host.run fails fast on duplicate uris in snapshot or base before running any stage", async () => {
    const host = createReactor();
    let stageRan = false;
    host.use(definePlugin({
      name: "probe",
      apply(ctx) { ctx.stage.filter((nodes) => { stageRan = true; return nodes; }); },
    }), undefined);
    await host.boot();
    const snapshotError = await host.run({ snapshot: manualSnapshot([doc("a.md"), doc("a.md")]) }).catch((e: unknown) => e);
    expect(snapshotError).toBeInstanceOf(ReactorInputError);
    const baseError = await host.run({
      snapshot: createMemorySnapshot([doc("a.md")]),
      base: manualSnapshot([doc("a.md"), doc("a.md")]),
    }).catch((e: unknown) => e);
    expect(baseError).toBeInstanceOf(ReactorInputError);
    expect(stageRan).toBe(false);
    await host.dispose();
  });
});
