import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createMemorySnapshot, definePlugin } from "@reactor/core";
import type { Edge, Node, RunResult, Snapshot } from "@reactor/core";
import { fsInputPlugin, gitInputPlugin, whitelistFilterPlugin } from "@reactor/builtins";
import { stateAnchorsExtractorPlugin } from "../src/extract-state-anchors";
import type { StateAnchorsConfig } from "../src/extract-state-anchors";
import { makeRepo, runPipeline, startReactor } from "./helpers";

const LAW = "law export def concurrent_map()\n";

const doc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: `d-${uri}`, content });
const stateNode = (uri: string): Node => ({ uri, kind: "state", digest: `s-${uri}` });

async function extractFrom(snapshot: Snapshot, config: StateAnchorsConfig = {}): Promise<RunResult> {
  const host = await startReactor((host) => {
    host.use(
      definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot }));
        },
      }),
      undefined,
    );
    host.use(stateAnchorsExtractorPlugin, config);
  });
  try {
    const input = await host.load("fixture");
    return await host.run(input);
  } finally {
    await host.dispose();
  }
}

const findByTo = (edges: readonly Edge[], to: string, anchor?: string): Edge | undefined =>
  edges.find((e) => e.to.uri === to && e.to.anchor === anchor);

let anchorGitRepo: string | undefined;

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return code === 0 ? out : Promise.reject(new Error(`git ${args.join(" ")} failed (${code}): ${err}`));
}

async function write(dir: string, path: string, content: string): Promise<void> {
  const full = join(dir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}

async function makeAnchorsGitRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-anchors-git-"));
  anchorGitRepo = dir;
  await git(dir, ["init"]);
  await git(dir, ["config", "user.email", "reactor-anchors@example.test"]);
  await git(dir, ["config", "user.name", "Anchors Test"]);
  await write(
    dir,
    "docs/s-02.md",
    "---\nreactor: true\nanchors:\n  - path: \"@reactor-core/src/extract/opt_in.rs\"\n  - path: \".reactor/laws/PROOF.bend\"\n    co_change: true\n---\n# spec\n",
  );
  await write(dir, "crates/reactor-core/src/extract/opt_in.rs", "pub fn opt_in() {}\n");
  await write(dir, ".reactor/laws/PROOF.bend", LAW);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "init"]);
  return dir;
}

afterEach(async () => {
  if (anchorGitRepo !== undefined) {
    await rm(anchorGitRepo, { recursive: true, force: true });
    anchorGitRepo = undefined;
  }
});

describe("stateAnchorsExtractorPlugin frontmatter anchors", () => {
  test("string anchor emits an anchors edge with frontmatter metadata", async () => {
    const snapshot = createMemorySnapshot([
      doc("docs/s.md", "---\nreactor: true\nanchors: crates/x/main.rs\n---\n\n# Spec\n"),
      stateNode("crates/x/main.rs"),
    ]);
    const result = await extractFrom(snapshot);
    expect(result.edges).toHaveLength(1);
    const edge = result.edges[0];
    expect(edge?.kind).toBe("doc-state");
    expect(edge?.rel).toBe("anchors");
    expect(edge?.from).toEqual({ uri: "docs/s.md" });
    expect(edge?.to).toEqual({ uri: "crates/x/main.rs" });
    expect(edge?.meta).toEqual({ source: "frontmatter", coChange: false });
  });

  test("object anchors honor co_change, symbol, in-path anchors, and packageAliases", async () => {
    const content = '---\nanchors:\n  - path: "@reactor-cli/src/lib.rs"\n    co_change: true\n  - path: "skills/guide.md"\n    symbol: "handleLoad"\n  - path: "crates/y/mod.rs#cfg"\n    symbol: "ignoredSymbol"\n  - "notes/plain.txt"\n---\n\n# Spec\n';
    const snapshot = createMemorySnapshot([
      doc("docs/s.md", content),
      stateNode("crates/reactor-cli/src/lib.rs"),
      stateNode("crates/y/mod.rs"),
    ]);
    const result = await extractFrom(snapshot, { packageAliases: { "@reactor-cli": "crates/reactor-cli" } });
    expect(result.edges).toHaveLength(4);
    const aliased = findByTo(result.edges, "crates/reactor-cli/src/lib.rs");
    expect(aliased?.meta).toEqual({ source: "frontmatter", coChange: true });
    const symbol = findByTo(result.edges, "skills/guide.md", "handleLoad");
    expect(symbol?.meta).toEqual({ source: "frontmatter", coChange: false });
    const inPath = findByTo(result.edges, "crates/y/mod.rs", "cfg");
    expect(inPath?.rel).toBe("anchors");
    const plain = findByTo(result.edges, "notes/plain.txt");
    expect(plain?.meta).toEqual({ source: "frontmatter", coChange: false });
  });

  test("targets resolve doc-relative when anchored with a dot and fall back to repo root", async () => {
    const content = "---\nanchors: []\n---\n\n[anchors:: [[./notes/b.md]]] and [anchors:: [[README.md]]].\n";
    const snapshot = createMemorySnapshot([
      doc("docs/s.md", content),
      doc("docs/notes/b.md", "# b\n"),
      doc("README.md", "# readme\n"),
    ]);
    const result = await extractFrom(snapshot);
    expect(result.edges).toHaveLength(2);
    expect(findByTo(result.edges, "docs/notes/b.md")).toBeDefined();
    expect(findByTo(result.edges, "README.md")).toBeDefined();
  });
});

describe("stateAnchorsExtractorPlugin inline anchors", () => {
  const INLINE_BODY = [
    "---\nanchors: crates/x/main.rs\n---\n\n# Spec\n\n",
    "[anchors:: [[peps/pep-0008.rst]]] and [anchors:: [label](notes/a.txt#sec)] and [anchors:: [[notes/alias.txt|the alias]]] plus [other:: [[skip.md]]].\n\n",
    "```rust\n[anchors:: [[fenced/ghost.rs]]]\n```\n\n",
    "Inline `[anchors:: [[inline/ghost.rs]]]` stays inert.\n",
  ].join("");

  test("inline relations emit line-tracked edges and skip fenced and inline-code directives", async () => {
    const snapshot = createMemorySnapshot([doc("docs/s.md", INLINE_BODY), stateNode("crates/x/main.rs")]);
    const result = await extractFrom(snapshot);
    expect(result.edges).toHaveLength(4);
    const inline = result.edges.filter((e) => e.meta?.["source"] === "inline");
    expect(inline.map((e) => e.to.uri).sort()).toEqual(["notes/a.txt", "notes/alias.txt", "peps/pep-0008.rst"]);
    const mdLink = findByTo(result.edges, "notes/a.txt", "sec");
    expect(mdLink?.from).toEqual({ uri: "docs/s.md", lineStart: 7, lineEnd: 7 });
    const wikilink = findByTo(result.edges, "notes/alias.txt");
    expect(wikilink?.to.anchor).toBeUndefined();
    expect(result.edges.some((e) => e.to.uri.includes("ghost") || e.to.uri === "skip.md")).toBe(false);
  });

  test("duplicate targets dedupe keeping the frontmatter edge over body lines", async () => {
    const content = "---\nanchors: notes/a.txt\n---\n\n[anchors:: [[notes/a.txt]]]\nlater [anchors:: [[notes/a.txt]]]\n";
    const snapshot = createMemorySnapshot([doc("docs/s.md", content), stateNode("notes/a.txt")]);
    const result = await extractFrom(snapshot);
    expect(result.edges).toHaveLength(1);
    const edge = result.edges[0];
    expect(edge?.meta).toEqual({ source: "frontmatter", coChange: false });
    expect("lineStart" in (edge?.from ?? {})).toBe(false);
  });

  test("body-only duplicates keep the earliest line", async () => {
    const content = "[anchors:: [[notes/a.txt]]]\n\nlater [anchors:: [[notes/a.txt]]]\n";
    const snapshot = createMemorySnapshot([doc("docs/s.md", content), stateNode("notes/a.txt")]);
    const result = await extractFrom(snapshot);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]?.from).toEqual({ uri: "docs/s.md", lineStart: 1, lineEnd: 1 });
    expect(result.edges[0]?.meta).toEqual({ source: "inline", coChange: false });
  });
});

describe("stateAnchorsExtractorPlugin backtick mentions", () => {
  test("opt-in mentions emit edges only for verified state nodes", async () => {
    const content = "See `crates/x/main.rs` and `Node.digest` and `docs/guide.md` and `missing/thing.rs`.\n";
    const snapshot = createMemorySnapshot([
      doc("docs/s.md", content),
      stateNode("crates/x/main.rs"),
      doc("docs/guide.md", "# guide\n"),
    ]);
    const on = await extractFrom(snapshot, { enableBacktickMentions: true });
    expect(on.edges).toHaveLength(1);
    const edge = on.edges[0];
    expect(edge?.rel).toBe("mentions-state");
    expect(edge?.to).toEqual({ uri: "crates/x/main.rs" });
    expect(edge?.meta).toEqual({ source: "backtick", coChange: false });
    expect(edge?.from).toEqual({ uri: "docs/s.md", lineStart: 1, lineEnd: 1 });
    const off = await extractFrom(snapshot);
    expect(off.edges).toEqual([]);
  });
});

describe("stateAnchorsExtractorPlugin adversarial targets", () => {
  test("repo escapes, external schemes, bare anchors, and invalid scalars emit nothing without throwing", async () => {
    const escaping = '---\nanchors: ../../etc/passwd\n---\n\n[anchors:: a/../../../etc/passwd] and [anchors:: https://example.com/a.rs] and [anchors:: [x](mailto:team@example.com)] and [anchors:: [[#section]]] and [anchors:: [[../../outside.txt]]].\n';
    const escaped = await extractFrom(
      createMemorySnapshot([doc("docs/s.md", escaping), stateNode("crates/x/main.rs")]),
      { enableBacktickMentions: true },
    );
    expect(escaped.edges).toEqual([]);
    const scalar = await extractFrom(
      createMemorySnapshot([doc("docs/s.md", "---\nanchors: 42\n---\n\n# body\n"), stateNode("crates/x/main.rs")]),
    );
    expect(scalar.edges).toEqual([]);
  });

  test("malformed frontmatter degrades to body scanning instead of throwing", async () => {
    const content = "---\nbroken: [unclosed\n---\n\n[anchors:: [[crates/x/main.rs]]]\n";
    const result = await extractFrom(createMemorySnapshot([doc("docs/s.md", content), stateNode("crates/x/main.rs")]));
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]?.meta).toEqual({ source: "inline", coChange: false });
    expect(result.edges[0]?.from).toEqual({ uri: "docs/s.md", lineStart: 5, lineEnd: 5 });
  });

  test("empty anchors array emits nothing", async () => {
    const result = await extractFrom(
      createMemorySnapshot([doc("docs/s.md", "---\nanchors: []\n---\n\n# body\n"), stateNode("crates/x/main.rs")]),
    );
    expect(result.edges).toEqual([]);
  });
});

describe("stateAnchorsExtractorPlugin over real pipelines", () => {
  test("ungoverned snapshot files resolve even when filtered out of nodes", async () => {
    const root = await makeRepo({
      "docs/s.md": "---\nreactor: true\nanchors: README.md\n---\n# s\n",
      "README.md": "# ungoverned\n",
      "crates/x/main.rs": "fn main() {}\n",
    });
    const result = await runPipeline((host) => {
      host.use(fsInputPlugin, { rootDir: root, includeState: true });
      host.use(whitelistFilterPlugin, {});
      host.use(stateAnchorsExtractorPlugin, {});
    });
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]?.to).toEqual({ uri: "README.md" });
  });

  test("git worktree pipeline resolves aliased anchors onto tracked state files", async () => {
    const dir = await makeAnchorsGitRepo();
    const host = await startReactor((host) => {
      host.use(gitInputPlugin, { rootDir: dir, includeState: true });
      host.use(stateAnchorsExtractorPlugin, { packageAliases: { "@reactor-core": "crates/reactor-core" } });
    });
    try {
      const input = await host.load("git");
      const result = await host.run(input);
      expect(result.edges).toHaveLength(2);
      const aliased = findByTo(result.edges, "crates/reactor-core/src/extract/opt_in.rs");
      expect(aliased?.meta).toEqual({ source: "frontmatter", coChange: false });
      const law = findByTo(result.edges, ".reactor/laws/PROOF.bend");
      expect(law?.meta).toEqual({ source: "frontmatter", coChange: true });
    } finally {
      await host.dispose();
    }
  });
});
