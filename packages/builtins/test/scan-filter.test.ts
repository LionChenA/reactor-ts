import { describe, expect, test } from "bun:test";
import { createReactor } from "@reactor/core";
import type { RunInput } from "@reactor/core";
import {
  basicRenderersPlugin,
  digest16,
  fsInputPlugin,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import { GOVERNED, makeRepo, runPipeline, startReactor, uriList } from "./helpers";

describe("fsInputPlugin", () => {
  test("scans docs deterministically, ignores default dirs, and backs readContent without eager node content", async () => {
    const root = await makeRepo({
      "docs/a.md": GOVERNED,
      "notes/b.txt": "state content",
      ".git/config": "git",
      "node_modules/x/index.js": "js",
      "target/out.bin": "bin",
      "sub/c.md": GOVERNED,
    });
    const host = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root }));
    try {
      const input = await host.load("fs");
      expect(input.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/a.md", "sub/c.md"]);
      const a = input.snapshot.nodes[0];
      expect(a?.kind).toBe("doc");
      expect("content" in (a ?? {})).toBe(false);
      expect(a?.digest).toMatch(/^[0-9a-f]{16}$/);
      expect(await input.snapshot.readContent("docs/a.md")).toContain("# body");
      expect(await input.snapshot.readContent("ghost.md")).toBeUndefined();
      expect(input.snapshot.meta).toEqual({ origin: "fs", rootDir: root });
    } finally {
      await host.dispose();
    }
  });

  test("includeState emits state nodes with digest only, readable via the snapshot", async () => {
    const root = await makeRepo({ "docs/a.md": GOVERNED, "notes/b.txt": "state content" });
    const host = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root, includeState: true }));
    try {
      const input = await host.load("fs");
      expect(input.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/a.md", "notes/b.txt"]);
      const state = input.snapshot.nodes[1];
      expect(state?.kind).toBe("state");
      expect(state?.digest).toMatch(/^[0-9a-f]{16}$/);
      expect("content" in (state ?? {})).toBe(false);
      expect(await input.snapshot.readContent("notes/b.txt")).toBe("state content");
    } finally {
      await host.dispose();
    }
  });

  test("digest16 is deterministic and content-sensitive", () => {
    expect(digest16("same")).toBe(digest16("same"));
    expect(digest16("same")).not.toBe(digest16("other"));
  });
});

describe("whitelistFilterPlugin", () => {
  const files = {
    "governed.md": GOVERNED,
    "plain.md": "# no marker\n",
    "malformed.md": "---\nbroken: [unclosed\n---\n# x\n",
    "docs/other.md": "# other\n",
    "notes/data.bin": "state bytes\n",
  };

  test("frontmatter mode keeps only governed docs and passes malformed YAML as non-match", async () => {
    const root = await makeRepo(files);
    const result = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, {});
    });
    expect(uriList(result)).toEqual(["governed.md", "notes/data.bin"]);
  });

  test("glob mode and either mode select by pattern", async () => {
    const root = await makeRepo(files);
    const globOnly = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, { mode: "glob", globs: ["docs/**"] });
    });
    expect(globOnly.nodes.map((n) => n.uri)).toEqual(["docs/other.md", "notes/data.bin"]);
    const either = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, { mode: "either", globs: ["docs/**"] });
    });
    expect(uriList(either)).toEqual(["docs/other.md", "governed.md", "notes/data.bin"]);
  });

  test("state nodes pass by default and can be dropped via keepStateNodes", async () => {
    const root = await makeRepo(files);
    const withState = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, {});
    });
    expect(withState.nodes.some((n) => n.kind === "state")).toBe(true);
    const withoutState = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, { keepStateNodes: false });
    });
    expect(withoutState.nodes.map((n) => n.kind)).toEqual(["doc"]);
  });

  test("toggle test: pipeline runs stable when the whitelist plugin is omitted", async () => {
    const root = await makeRepo(files);
    const result = await runPipeline((host) => host.use(fsInputPlugin, { rootDir: root, includeState: true }));
    expect(uriList(result)).toEqual(["docs/other.md", "governed.md", "malformed.md", "notes/data.bin", "plain.md"]);
  });
});

describe("basicRenderersPlugin", () => {
  test("json renderer round-trips and text renderer summarizes", async () => {
    const root = await makeRepo({ "governed.md": GOVERNED });
    const host = await startReactor((host) => {
      host.use(fsInputPlugin, { rootDir: root });
      host.use(basicRenderersPlugin, undefined);
    });
    try {
      const input = await host.load("fs");
      const result = await host.run(input);
      const json = host.render(result, "json");
      expect(JSON.parse(json)).toMatchObject({ nodes: [{ uri: "governed.md", kind: "doc" }] });
      const text = host.render(result, "text");
      expect(text).toContain("nodes: 1");
      expect(text).toContain("edges: 0");
      expect(text).toContain("diagnostics: 0");
    } finally {
      await host.dispose();
    }
  });
});

describe("2x2 isolate ablation in one process", () => {
  test("two isolated profiles keep nodes, inputs, stages, and renderers separate", async () => {
    const rootA = await makeRepo({ "a-governed.md": GOVERNED, "a-plain.md": "# plain\n" });
    const rootB = await makeRepo({ "b-doc.md": "# anything\n" });
    const parent = createReactor();
    const profileA = parent.isolate("ablation-a");
    const profileB = parent.isolate("ablation-b");
    try {
      profileA.use(fsInputPlugin, { rootDir: rootA });
      profileA.use(whitelistFilterPlugin, {});
      profileA.use(basicRenderersPlugin, undefined);
      profileB.use(fsInputPlugin, { rootDir: rootB });
      profileB.use(basicRenderersPlugin, undefined);
      await profileA.boot();
      await profileB.boot();
      const resultA = await profileA.run(await profileA.load("fs"));
      const resultB = await profileB.run(await profileB.load("fs"));
      expect(uriList(resultA)).toEqual(["a-governed.md"]);
      expect(uriList(resultB)).toEqual(["b-doc.md"]);
      expect(profileA.render(resultA, "text")).toContain("nodes: 1");
      expect(profileB.render(resultB, "text")).toContain("nodes: 1");
      const emptyInput: RunInput = { snapshot: { nodes: [], readContent: async () => undefined } };
      const parentResult = await parent.run(emptyInput);
      expect(parentResult.nodes).toEqual([]);
    } finally {
      await profileA.dispose();
      await profileB.dispose();
      await parent.dispose();
    }
  });
});
