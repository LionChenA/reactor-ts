import { describe, expect, test } from "bun:test";
import {
  createMemorySnapshot,
  createReactor,
  definePlugin,
  ReactorBootError,
  ReactorInputError,
  ReactorPluginReturnError,
} from "@reactor/core";
import type { Node } from "@reactor/core";

declare module "@reactor/core" {
  interface Services {
    svcA: { readonly id: string };
    svcB: { readonly marker: string };
  }
}

const doc = (uri: string, content?: string): Node => ({
  uri,
  kind: "doc",
  digest: `digest-${uri}`,
  ...(content === undefined ? {} : { content }),
});

const badObjectPlugin = Object.assign({}, definePlugin({ name: "bad-object", apply() {} }), {
  apply: () => ({ nope: true }),
});
const badAsyncFnPlugin = Object.assign({}, definePlugin({ name: "bad-async-fn", apply() {} }), {
  apply: () => async (): Promise<void> => {},
});
const badResolvedPlugin = Object.assign({}, definePlugin({ name: "bad-resolved", apply() {} }), {
  apply: () => Promise.resolve({ late: true }),
});

describe("R-01 v4 sharp-edge guards", () => {
  test("plain-object apply return is rejected at boot", async () => {
    const host = createReactor();
    host.use(badObjectPlugin, undefined);
    expect(host.boot()).rejects.toBeInstanceOf(ReactorPluginReturnError);
  });

  test("bare async-function apply return is rejected before cordis treats it as teardown", async () => {
    const host = createReactor();
    host.use(badAsyncFnPlugin, undefined);
    expect(host.boot()).rejects.toBeInstanceOf(ReactorPluginReturnError);
  });

  test("promise resolving to a non-cleanup value is rejected after await", async () => {
    const host = createReactor();
    host.use(badResolvedPlugin, undefined);
    expect(host.boot()).rejects.toBeInstanceOf(ReactorPluginReturnError);
  });

  test("missing inject starves PENDING and boot fails fast naming the plugin", async () => {
    const host = createReactor();
    host.use(definePlugin({ name: "starved", inject: ["svcB"], apply() {} }), undefined);
    const error = await host.boot().catch((e: unknown) => e);
    if (!(error instanceof ReactorBootError)) throw new Error("expected ReactorBootError");
    expect(error.message).toContain("starved");
    expect(error.message).toContain("PENDING");
  });

  test("boot after dispose reports the real DISPOSED state, not PENDING", async () => {
    const host = createReactor();
    const disposeProvider = host.use(definePlugin({ name: "provider", apply(ctx) { ctx.provide("svcA", { id: "a" }); } }), undefined);
    await host.boot();
    await disposeProvider();
    const error = await host.boot().catch((e: unknown) => e);
    if (!(error instanceof ReactorBootError)) throw new Error("expected ReactorBootError");
    expect(error.message).toContain("DISPOSED");
    expect(error.message).not.toContain("PENDING");
    await host.dispose();
  });

  test("circular inject leaves both fibers PENDING and boot fails fast", async () => {
    const host = createReactor();
    host.use(definePlugin({ name: "side-a", inject: ["svcB"], apply(ctx) { ctx.provide("svcA", { id: "a" }); } }), undefined);
    host.use(definePlugin({ name: "side-b", inject: ["svcA"], apply(ctx) { ctx.provide("svcB", { marker: "b" }); } }), undefined);
    expect(host.boot()).rejects.toBeInstanceOf(ReactorBootError);
  });

  test("duplicate provide in one scope is rejected", async () => {
    const host = createReactor();
    host.use(definePlugin({ name: "first", apply(ctx) { ctx.provide("svcA", { id: "1" }); } }), undefined);
    host.use(definePlugin({ name: "second", apply(ctx) { ctx.provide("svcA", { id: "2" }); } }), undefined);
    expect(host.boot()).rejects.toBeInstanceOf(ReactorBootError);
  });

  test("legal returns (undefined, cleanup, Promise<void>, Promise<Cleanup>) all reach ACTIVE", async () => {
    const host = createReactor();
    host.use(definePlugin({ name: "returns-undefined", apply() {} }), undefined);
    host.use(definePlugin({ name: "returns-cleanup", apply(ctx) { ctx.effect(() => () => {}); } }), undefined);
    host.use(definePlugin({ name: "returns-void-promise", apply: async () => {} }), undefined);
    host.use(definePlugin({ name: "returns-cleanup-promise", apply: async (ctx) => { ctx.effect(() => () => {}); } }), undefined);
    await host.boot();
    await host.dispose();
  });
});

describe("reversible effects", () => {
  test("effect teardowns run in reverse registration order on dispose", async () => {
    const host = createReactor();
    const log: string[] = [];
    host.use(definePlugin({
      name: "effects-one",
      apply(ctx) { ctx.effect(() => { log.push("setup1"); return () => { log.push("teardown1"); }; }); },
    }), undefined);
    host.use(definePlugin({
      name: "effects-two",
      apply(ctx) { ctx.effect(() => { log.push("setup2"); return () => { log.push("teardown2"); }; }); },
    }), undefined);
    await host.boot();
    expect(log).toEqual(["setup1", "setup2"]);
    await host.dispose();
    expect(log).toEqual(["setup1", "setup2", "teardown2", "teardown1"]);
  });

  test("provider-only dispose cascades and removes the downstream input adapter", async () => {
    const host = createReactor();
    const disposeProvider = host.use(definePlugin({
      name: "provider",
      apply(ctx) { ctx.provide("svcA", { id: "a" }); },
    }), undefined);
    host.use(definePlugin({
      name: "consumer",
      inject: ["svcA"],
      apply(ctx) {
        ctx.input.register("consumer-input", async () => ({ snapshot: createMemorySnapshot([doc("consumer.md")]) }));
      },
    }), undefined);
    await host.boot();
    const input = await host.load("consumer-input");
    expect(input.snapshot.nodes.map((node) => node.uri)).toEqual(["consumer.md"]);
    await disposeProvider();
    await expect(host.load("consumer-input")).rejects.toBeInstanceOf(ReactorInputError);
    await host.dispose();
  });
});

describe("plugin-level ctx.isolate", () => {
  test("input/stage/renderer registration fails fast while service provision still works", async () => {
    const host = createReactor();
    host.use(definePlugin({
      name: "isolating-plugin",
      apply(ctx) {
        const iso = ctx.isolate("svcA");
        expect(() => iso.input.register("x", async () => ({ snapshot: createMemorySnapshot([]) }))).toThrow(ReactorBootError);
        expect(() => iso.stage.filter((nodes) => nodes)).toThrow(ReactorBootError);
        expect(() => iso.renderer.register("x", () => "")).toThrow(ReactorBootError);
        iso.provide("svcA", { id: "isolated" });
      },
    }), undefined);
    await host.boot();
    await host.dispose();
  });
});

