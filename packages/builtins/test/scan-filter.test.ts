import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, createReactor } from "@reactor/core";
import type { RunInput } from "@reactor/core";
import {
  basicRenderersPlugin,
  digest16,
  fsInputPlugin,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import { GOVERNED, makeRepo, runPipeline, startReactor, uriList } from "./helpers";

function memSnapshot(entries: Record<string, string>) {
  const nodes = Object.entries(entries).map(([uri, content]) => ({
    uri,
    kind: uri.endsWith(".md") && !uri.startsWith(".reactor/") ? ("doc" as const) : ("state" as const),
    digest: digest16(content),
    content,
  }));
  return createMemorySnapshot(nodes);
}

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

  test("strict boolean reactor: true opt-in rejects string/number booleans and malformed YAML", async () => {
    const snapshot = memSnapshot({
      "ok.md": "---\nreactor: true\n---\n# ok\n",
      "bool-false.md": "---\nreactor: false\n---\n# false\n",
      "str-false.md": "---\nreactor: \"false\"\n---\n# str-false\n",
      "str-true.md": "---\nreactor: \"true\"\n---\n# str-true\n",
      "num-one.md": "---\nreactor: 1\n---\n# one\n",
      "num-zero.md": "---\nreactor: 0\n---\n# zero\n",
      "bad-yaml.md": "---\n: bad\n---\n# bad\n",
    });
    const host = await startReactor((h) => {
      h.use(whitelistFilterPlugin, {});
    });
    try {
      const result = await host.run({ snapshot });
      expect(result.nodes.map((n) => n.uri)).toEqual(["ok.md"]);
    } finally {
      await host.dispose();
    }
  });

  test("excludes .reactor/ and reactor.toml state nodes by default while preserving snapshot.readContent", async () => {
    const snapshot = memSnapshot({
      "docs/ok.md": "---\nreactor: true\n---\n# ok\n",
      "src/index.ts": "export const x = 1;\n",
      ".reactor/ledger.toml": "version = 1\n",
      ".reactor/SKILL.md": "---\nreactor: true\n---\n# skill\n",
      "reactor.toml": "name = \"demo\"\n",
    });
    const host = await startReactor((h) => {
      h.use(whitelistFilterPlugin, {});
    });
    try {
      const result = await host.run({ snapshot });
      expect(result.nodes.map((n) => n.uri)).toEqual(["docs/ok.md", "src/index.ts"]);
      expect(await snapshot.readContent(".reactor/ledger.toml")).toBe("version = 1\n");
      expect(await snapshot.readContent("reactor.toml")).toBe("name = \"demo\"\n");
    } finally {
      await host.dispose();
    }
  });

  test("custom excludeStatePrefixes and excludeStateUris override defaults", async () => {
    const snapshot = memSnapshot({
      ".reactor/ledger.toml": "version = 1\n",
      "reactor.toml": "name = \"demo\"\n",
      "src/app.ts": "export const y = 2;\n",
    });
    const host = await startReactor((h) => {
      h.use(whitelistFilterPlugin, { excludeStatePrefixes: [], excludeStateUris: [] });
    });
    try {
      const result = await host.run({ snapshot });
      expect(result.nodes.map((n) => n.uri)).toEqual([".reactor/ledger.toml", "reactor.toml", "src/app.ts"]);
    } finally {
      await host.dispose();
    }
  });

  test("disposing whitelistFilterPlugin unregisters its stage.filter hook", async () => {
    const snapshot = memSnapshot({
      "ok.md": "---\nreactor: true\n---\n# ok\n",
      "plain.md": "# plain\n",
    });
    const host = createReactor();
    const dispose = host.use(whitelistFilterPlugin, {});
    await host.boot();
    try {
      const filtered = await host.run({ snapshot });
      expect(filtered.nodes.map((n) => n.uri)).toEqual(["ok.md"]);
      await dispose();
      const unfiltered = await host.run({ snapshot });
      expect(unfiltered.nodes.map((n) => n.uri)).toEqual(["ok.md", "plain.md"]);
    } finally {
      await host.dispose();
    }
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
