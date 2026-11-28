import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createMemorySnapshot, definePlugin } from "@reactor/core";
import type { ChangeSet, Diagnostic, Edge, Node, RunInput, RunResult } from "@reactor/core";
import {
  docLinksExtractorPlugin,
  gitBlobDigest,
  gitInputPlugin,
  graphServicePlugin,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import type { GitInputConfig } from "@reactor/builtins";
import { stateAnchorsExtractorPlugin } from "../src/extract-state-anchors";
import { stateFreshnessAnalyzerPlugin } from "../src/analyze-state-freshness";
import type { StateFreshnessConfig } from "../src/analyze-state-freshness";
import { afterEach, describe, expect, test } from "bun:test";
import { cleanGitFixtures, commitFixture, makeGitFixture, runPipeline, startReactor, writeFixtureFiles } from "./helpers";

const doc = (uri: string, digest: string, content?: string): Node => ({ uri, kind: "doc", digest, ...(content === undefined ? {} : { content }) });
const st = (uri: string, digest: string): Node => ({ uri, kind: "state", digest });
const anchor = (from: string, to: string, coChange: boolean): Edge => ({ from: { uri: from }, to: { uri: to }, kind: "doc-state", rel: "anchors", meta: { source: "frontmatter", coChange } });
const mention = (from: string, to: string): Edge => ({ from: { uri: from }, to: { uri: to }, kind: "doc-state", rel: "mentions-state", meta: { source: "backtick", coChange: false } });

async function runAnalyzer(input: RunInput, edges: readonly Edge[], config?: StateFreshnessConfig): Promise<RunResult> {
  const host = await startReactor((host) => {
    host.use(definePlugin({ name: "fixture-input", apply(ctx) { ctx.input.register("fixture", async () => input); } }), undefined);
    host.use(definePlugin({ name: "fixture-edges", apply(ctx) { ctx.stage.extract(() => edges); } }), undefined);
    host.use(stateFreshnessAnalyzerPlugin, config);
  });
  try {
    return await host.run(await host.load("fixture"));
  } finally {
    await host.dispose();
  }
}

afterEach(() => cleanGitFixtures());

const codesOf = (result: RunResult): string[] => result.diagnostics.map((d) => d.code).sort();
const firstOf = (result: RunResult) => result.diagnostics[0];
const staleInput = (): RunInput => ({
  snapshot: createMemorySnapshot([doc("docs/s.md", "same-doc"), st("x.rs", "state-v2")]),
  base: createMemorySnapshot([doc("docs/s.md", "same-doc"), st("x.rs", "state-v1")]),
});

describe("includeState misconfiguration guard", () => {
  test("doc-state anchors without state nodes yield exactly one warn, not a broken-anchor flood", async () => {
    const result = await runAnalyzer({ snapshot: createMemorySnapshot([doc("docs/s.md", "d1")]) }, [anchor("docs/s.md", "crates/x.rs", false)]);
    expect(result.diagnostics).toHaveLength(1);
    expect(firstOf(result)?.code).toBe("state/state-nodes-missing");
    expect(firstOf(result)?.level).toBe("warn");
    expect(firstOf(result)?.at).toEqual({ uri: "snapshot" });
    expect(firstOf(result)?.message).toBe("doc-state anchors present but snapshot contains no state nodes");
    expect(firstOf(result)?.hint).toBe("Enable includeState: true in input adapter config so state file digests are loaded.");
  });

  test("a doc-state edge to an existing doc node never triggers the guard", async () => {
    const result = await runAnalyzer({ snapshot: createMemorySnapshot([doc("docs/s.md", "d1"), doc("docs/g.md", "d2")]) }, [anchor("docs/s.md", "docs/g.md", false)]);
    expect(result.diagnostics).toEqual([]);
  });
});

describe("existence checks", () => {
  test("anchor to an absent untracked state file is a broken-anchor error", async () => {
    const result = await runAnalyzer({ snapshot: createMemorySnapshot([doc("docs/s.md", "d1"), st("other.rs", "o1")]) }, [anchor("docs/s.md", "crates/gone.rs", false)]);
    expect(codesOf(result)).toEqual(["state/broken-anchor"]);
    expect(firstOf(result)?.level).toBe("error");
    expect(firstOf(result)?.at).toEqual({ uri: "docs/s.md" });
    expect(firstOf(result)?.related).toEqual([{ uri: "crates/gone.rs" }]);
  });

  test("anchor to a state file present at base but since deleted is a deleted-anchor error", async () => {
    const snapshot = createMemorySnapshot([doc("docs/s.md", "d1"), st("other.rs", "o1")]);
    const base = createMemorySnapshot([doc("docs/s.md", "d1"), st("other.rs", "o1"), st("crates/gone.rs", "g1")]);
    const result = await runAnalyzer({ snapshot, base }, [anchor("docs/s.md", "crates/gone.rs", false)]);
    expect(codesOf(result)).toEqual(["state/deleted-anchor"]);
    expect(firstOf(result)?.level).toBe("error");
    expect(firstOf(result)?.related).toEqual([{ uri: "crates/gone.rs" }]);
  });
});

describe("base digest freshness", () => {
  const classifications: readonly {
    label: string;
    edge: Edge;
    config?: StateFreshnessConfig;
    code: string;
    level: Diagnostic["level"];
    messageExcludes?: string;
  }[] = [
    { label: "changed state with unchanged doc warns as stale-doc", edge: anchor("docs/s.md", "x.rs", false), code: "state/stale-doc", level: "warn", messageExcludes: "[history:" },
    { label: "co_change anchors error by default", edge: anchor("docs/s.md", "x.rs", true), code: "state/co-change-missing", level: "error" },
    { label: "coChangeLevel downgrades co-change-missing to warn", edge: anchor("docs/s.md", "x.rs", true), config: { coChangeLevel: "warn" }, code: "state/co-change-missing", level: "warn" },
    { label: "changed mentioned state emits info", edge: mention("docs/s.md", "x.rs"), code: "state/mentioned-state-changed", level: "info" },
  ];
  test.each(classifications)("freshness classification: $label", async ({ edge, config, code, level, messageExcludes }) => {
    const result = await runAnalyzer(staleInput(), [edge], config);
    expect(codesOf(result)).toEqual([code]);
    expect(firstOf(result)?.level).toBe(level);
    expect(firstOf(result)?.related).toEqual([{ uri: "x.rs" }]);
    if (messageExcludes !== undefined) expect(firstOf(result)?.message).not.toContain(messageExcludes);
  });

  test("history co-touches enrich the stale-doc message with support and confidence", async () => {
    const history: ChangeSet[] = [
      { rev: "a", touchedUris: ["docs/s.md", "x.rs"] },
      { rev: "b", touchedUris: ["x.rs"] },
      { rev: "c", touchedUris: ["docs/s.md", "x.rs"] },
      { rev: "d", touchedUris: ["docs/other.md"] },
    ];
    const result = await runAnalyzer({ ...staleInput(), history }, [anchor("docs/s.md", "x.rs", false)]);
    expect(codesOf(result)).toEqual(["state/stale-doc"]);
    expect(firstOf(result)?.message).toContain("[history: co-changed 2/3 commits, conf=0.67]");
  });

  test.each([
    { label: "plain anchors", edge: anchor("docs/s.md", "x.rs", false) },
    { label: "co_change anchors", edge: anchor("docs/s.md", "x.rs", true) },
  ])("full-digest ack silences stale diagnostics for $label", async ({ edge }) => {
    const snapshot = createMemorySnapshot([doc("docs/s.md", "same-doc", "---\nack:\n  x.rs: state-v2\n---\nbody\n"), st("x.rs", "state-v2")]);
    const base = createMemorySnapshot([doc("docs/s.md", "same-doc"), st("x.rs", "state-v1")]);
    const result = await runAnalyzer({ snapshot, base }, [edge]);
    expect(result.diagnostics).toEqual([]);
  });

  test("malformed frontmatter in the doc never crashes the ack check", async () => {
    const snapshot = createMemorySnapshot([doc("docs/s.md", "same-doc", "---\nack: [unclosed\n---\nbody\n"), st("x.rs", "state-v2")]);
    const base = createMemorySnapshot([doc("docs/s.md", "same-doc"), st("x.rs", "state-v1")]);
    const result = await runAnalyzer({ snapshot, base }, [anchor("docs/s.md", "x.rs", false)]);
    expect(codesOf(result)).toEqual(["state/stale-doc"]);
  });

  test.each([
    { label: "frontmatter-only edits stay silent", snap: "---\ntitle: v2\n---\nprose\n", flag: true, expected: [] },
    { label: "prose drift with unchanged state warns", snap: "---\ntitle: v2\n---\nprose two\n", flag: true, expected: ["state/reverse-co-change-missing"] },
    { label: "flag off keeps reverse diagnostics off", snap: "---\ntitle: v2\n---\nprose two\n", flag: false, expected: [] },
  ])("reverse co-change gating: $label", async ({ snap, flag, expected }) => {
    const snapshot = createMemorySnapshot([doc("docs/s.md", "doc-v2", snap), st("x.rs", "same-digest")]);
    const base = createMemorySnapshot([doc("docs/s.md", "doc-v1", "---\ntitle: v1\n---\nprose\n"), st("x.rs", "same-digest")]);
    const result = await runAnalyzer({ snapshot, base }, [anchor("docs/s.md", "x.rs", true)], flag ? { enforceReverseCoChange: true } : {});
    expect(codesOf(result)).toEqual([...expected]);
    if (expected.length > 0) expect(firstOf(result)?.level).toBe("warn");
  });
});

describe("implicit historical co-change coupling", () => {
  const implicitInput = (): RunInput & { readonly history: readonly ChangeSet[] } => ({
    snapshot: createMemorySnapshot([
      doc("docs/d1.md", "same-doc"),
      doc("docs/d2.md", "doc-edited"),
      st("s1.rs", "state-edited"),
      st("s2.rs", "state-edited"),
    ]),
    base: createMemorySnapshot([
      doc("docs/d1.md", "same-doc"),
      doc("docs/d2.md", "doc-orig"),
      st("s1.rs", "state-orig"),
      st("s2.rs", "state-orig"),
    ]),
    history: coTouches(3),
  });
  const coupled = [anchor("docs/d2.md", "s2.rs", false)];
  const coTouches = (n: number): ChangeSet[] => Array.from({ length: n }, (_, i) => ({ rev: `c${i}`, touchedUris: ["docs/d1.md", "s1.rs"] }));
  const solo = (n: number): ChangeSet[] => Array.from({ length: n }, (_, i) => ({ rev: `s${i}`, touchedUris: ["s1.rs"] }));
  const giant = (): ChangeSet => ({ rev: "giant", touchedUris: ["docs/d1.md", "s1.rs", ...Array.from({ length: 31 }, (_, i) => `noise/${i}.bin`)] });

  const cases: readonly {
    label: string;
    history: readonly ChangeSet[];
    config?: StateFreshnessConfig;
    expected: number;
    fragments?: readonly string[];
  }[] = [
    { label: "unchanged docs coupled with changed states emit one info", history: coTouches(3), expected: 1, fragments: ["3/3", "conf=1.00"] },
    { label: "support below the minimum stays silent", history: coTouches(2), expected: 0 },
    { label: "confidence below the minimum stays silent", history: [...coTouches(3), ...solo(4)], expected: 0 },
    { label: "giant commits are excluded from statistics", history: [...coTouches(2), giant()], expected: 0 },
    { label: "maxCommitTouchSize admits giant commits", history: [...coTouches(2), giant()], config: { maxCommitTouchSize: 40 }, expected: 1 },
    { label: "duplicate uris dedupe before statistics", history: [{ rev: "dup", touchedUris: [...Array.from({ length: 15 }, () => "docs/d1.md"), ...Array.from({ length: 16 }, () => "s1.rs")] }], config: { implicitCouplingMinSupport: 1, implicitCouplingMinConfidence: 0.5 }, expected: 1, fragments: ["1/1"] },
  ];
  test.each(cases)("implicit co-change coupling: $label", async ({ history, config, expected, fragments }) => {
    const result = await runAnalyzer({ ...implicitInput(), history }, coupled, config);
    expect(result.diagnostics).toHaveLength(expected);
    const d = firstOf(result);
    if (expected === 0) return;
    expect(d?.code).toBe("state/implicit-co-change");
    expect(d?.level).toBe("info");
    expect(d?.at).toEqual({ uri: "docs/d1.md" });
    expect(d?.related).toEqual([{ uri: "s1.rs" }]);
    for (const fragment of fragments ?? []) expect(d?.message).toContain(fragment);
  });
});

async function runGitAnalyzer(dir: string, config: Omit<GitInputConfig, "rootDir">): Promise<RunResult> {
  const host = await startReactor((host) => {
    host.use(gitInputPlugin, { rootDir: dir, ...config });
    host.use(stateAnchorsExtractorPlugin, {});
    host.use(stateFreshnessAnalyzerPlugin, {});
  });
  try {
    return await host.run(await host.load("git"));
  } finally {
    await host.dispose();
  }
}

describe("freshness over real multi-commit git fixtures", () => {
  test("stale-doc carries real history co-change enrichment", async () => {
    const dir = await makeGitFixture({
      "docs/spec.md": "---\nreactor: true\nanchors: crates/x.rs\n---\n# spec\n",
      "crates/x.rs": "v1\n",
    });
    await writeFixtureFiles(dir, { "crates/x.rs": "v2\n" });
    await commitFixture(dir, "touch state");
    const result = await runGitAnalyzer(dir, { target: "worktree", base: { rev: "HEAD~1" }, historyLimit: 10, includeState: true });
    expect(codesOf(result)).toEqual(["state/stale-doc"]);
    expect(firstOf(result)?.message).toContain("[history: co-changed 1/2 commits, conf=0.50]");
  });

  test("deleted and never-existing state targets map to distinct error codes", async () => {
    const dir = await makeGitFixture({
      "docs/spec.md": "---\nreactor: true\nanchors:\n  - crates/gone.rs\n  - crates/never.rs\n---\n# spec\n",
      "crates/gone.rs": "v1\n",
      "crates/keeper.rs": "keep\n",
    });
    await rm(join(dir, "crates/gone.rs"));
    await commitFixture(dir, "drop gone");
    const result = await runGitAnalyzer(dir, { target: "worktree", base: { rev: "HEAD~1" }, includeState: true });
    expect(codesOf(result)).toEqual(["state/broken-anchor", "state/deleted-anchor"]);
    expect(result.diagnostics.every((d) => d.level === "error")).toBe(true);
  });

  test("full-digest ack silences a real 40-hex OID change while a 16-hex prefix does not", async () => {
    const v2 = "state v2 body\n";
    const oid = gitBlobDigest(new TextEncoder().encode(v2));
    const dir = await makeGitFixture({
      "docs/acked.md": `---\nreactor: true\nanchors: crates/x.rs\nack:\n  crates/x.rs: "${oid}"\n---\n# acked\n`,
      "docs/prefixed.md": `---\nreactor: true\nanchors: crates/x.rs\nack:\n  crates/x.rs: "${oid.slice(0, 16)}"\n---\n# prefixed\n`,
      "crates/x.rs": "v1\n",
    });
    await writeFixtureFiles(dir, { "crates/x.rs": v2 });
    const result = await runGitAnalyzer(dir, { target: "worktree", base: { rev: "HEAD" }, includeState: true });
    expect(codesOf(result)).toEqual(["state/stale-doc"]);
    expect(firstOf(result)?.at.uri).toBe("docs/prefixed.md");
  });
});

describe("analyze-state-freshness over the real agent-reactor repository", () => {
  test.skipIf(!existsSync("/Users/lion/agent-reactor"))("pinned spec anchors resolve with zero broken anchors", async () => {
    const result = await runPipeline((host) => {
      host.use(gitInputPlugin, { rootDir: "/Users/lion/agent-reactor", target: { rev: "v1.2-demo-freeze" }, includeState: true });
      host.use(whitelistFilterPlugin, {});
      host.use(docLinksExtractorPlugin, {});
      host.use(stateAnchorsExtractorPlugin, {
        packageAliases: { "@reactor-cli": "crates/reactor-cli", "@reactor-core": "crates/reactor-core" },
      });
      host.use(graphServicePlugin, {});
      host.use(stateFreshnessAnalyzerPlugin, {});
    }, undefined, "git");
    const edgeTo = (spec: string, target: string): Edge | undefined =>
      result.edges.find((e) => e.kind === "doc-state" && e.from.uri === spec && e.to.uri === target);
    expect(edgeTo("docs/specs/S-01-cli-surface-and-agent-bootstrap.md", "crates/reactor-cli/src/lib.rs")?.meta?.["coChange"]).toBe(true);
    expect(edgeTo("docs/specs/S-02-optin-scanner-sql-guard-and-laws.md", ".reactor/laws/PROOF.bend")?.meta?.["coChange"]).toBe(true);
    expect(edgeTo("docs/specs/S-03-content-layers-and-audience-boundary.md", "crates/reactor-cli/tests/surface_boundary_tests.rs")?.meta?.["coChange"]).toBe(true);
    expect(result.diagnostics.filter((d) => d.code === "state/broken-anchor")).toHaveLength(0);
    expect(result.diagnostics.filter((d) => d.code === "graph/broken-link")).toHaveLength(0);
  });
});
