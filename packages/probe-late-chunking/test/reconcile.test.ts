import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemorySnapshot, createReactor, definePlugin } from "@reactor/core";
import type { Diagnostic, Edge, Node, ReactorHost } from "@reactor/core";
import { createGraphService, docLinksExtractorPlugin, graphServicePlugin } from "@reactor/builtins";
import {
  lateChunkingProbePlugin,
  reconcileVectorGraph,
  type LateChunkingConfig,
  type LateChunkingRunReport,
  type ReconcileDocInput,
  type SpanRecord,
} from "../src/index";

const tempDirs: string[] = [];
const hosts: ReactorHost[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.dispose();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeFakeWorker(mode: "ok" | "crashOnProbe"): { readonly pythonPath: string; readonly workerPath: string; readonly pidPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "reactor-probe-test-"));
  tempDirs.push(dir);
  const pythonPath = join(dir, "fake-python.sh");
  const workerPath = join(dir, "fake-worker.js");
  const pidPath = join(dir, "worker.pid");
  writeFileSync(pythonPath, `#!/bin/sh\n[ "$1" = "-u" ] && shift\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
  chmodSync(pythonPath, 0o755);
  const lines = [
    `const { writeFileSync } = require("node:fs"); writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));`,
    `const dec = new TextDecoder(); let buf = "";`,
    `const send = (id, p) => Bun.write(Bun.stdout, JSON.stringify({ jsonrpc: "2.0", id, ...p }) + "\\n");`,
    `for await (const c of Bun.stdin.stream()) { buf += dec.decode(c, { stream: true }); for (let i; (i = buf.indexOf("\\n")) >= 0;) {`,
    `  const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const req = JSON.parse(l);`,
    `  if (req.method === "init") await send(req.id, { result: { protocol: 1, model: "fake", resolved_device: "cpu", dims: 3, max_position_embeddings: 64, effective_window: 62 } });`,
    `  else if (req.method === "probe.lateChunk") {`,
    `    if (${JSON.stringify(mode)} === "crashOnProbe") process.exit(2);`,
    `    const vec = req.params.uri.includes("shallow") ? [0, 1, 0] : [1, 0, 0];`,
    `    await send(req.id, { result: { uri: req.params.uri, dims: 3, windows: 1, total_tokens: 4, spans: req.params.spans.map((s) => ({ span_id: s.span_id, window: 0, token_range: [0, 2], token_count: 2, embedding: vec })) } });`,
    `  } else if (req.method === "shutdown") { await send(req.id, { result: {} }); process.exit(0); }`,
    `} }`,
  ];
  writeFileSync(workerPath, lines.join("\n"));
  return { pythonPath, workerPath, pidPath };
}

function hasProcessExited(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error) return error.code === "ESRCH";
    throw error;
  }
}

function makeDoc(
  uri: string,
  vectors: readonly (readonly number[] | null)[],
  opts?: { readonly phase?: string; readonly docKind?: string; readonly anchor?: string },
): ReconcileDocInput {
  const spans: SpanRecord[] = vectors.map((_, idx) => ({
    spanId: `${uri}#${idx}`,
    uri,
    ...(opts?.anchor === undefined ? {} : { anchor: opts.anchor }),
    lineStart: idx * 3 + 1,
    lineEnd: idx * 3 + 2,
    cpStart: idx * 20,
    cpEnd: idx * 20 + 18,
  }));
  return { uri, spans, vectors, ...(opts?.phase === undefined ? {} : { phase: opts.phase }), ...(opts?.docKind === undefined ? {} : { docKind: opts.docKind }) };
}

const edge = (from: string, to: string, rel = "depends_on"): Edge => ({ from: { uri: from }, to: { uri: to }, kind: "doc-doc", rel });
const docNode = (uri: string, content?: string): Node => ({ uri, kind: "doc", digest: `d-${uri}`, ...(content === undefined ? {} : { content }) });
const pairKey = (d: Diagnostic): string => [d.at.uri, d.related?.[0]?.uri ?? ""].sort().join("<->");

async function runProbeHost(
  nodes: readonly Node[],
  config: LateChunkingConfig,
  probeBeforeGraph = false,
): Promise<{ readonly host: ReactorHost; readonly diagnostics: readonly Diagnostic[]; readonly report: LateChunkingRunReport | undefined }> {
  let report: LateChunkingRunReport | undefined;
  const host = createReactor();
  hosts.push(host);
  host.use(docLinksExtractorPlugin, {});
  if (probeBeforeGraph) host.use(lateChunkingProbePlugin, config);
  host.use(graphServicePlugin, {});
  if (!probeBeforeGraph) host.use(lateChunkingProbePlugin, config);
  host.use(definePlugin({
    name: "report-reader",
    inject: ["lateChunking"],
    apply(ctx) { ctx.stage.analyze(() => { report = ctx.lateChunking.lastReport(); return []; }); },
  }), undefined);
  await host.boot();
  const result = await host.run({ snapshot: createMemorySnapshot(nodes) });
  return { host, diagnostics: result.diagnostics, report };
}

describe("reconcileVectorGraph", () => {
  test("classifies Q1 silently, Q2 warn/info thresholds, Q3 direct shallow links only, and Q4 orthogonal", () => {
    const graph = createGraphService();
    const docs = [
      makeDoc("a-child.md", [[1, 0, 0]], { anchor: "sec-a" }),
      makeDoc("b-base.md", [[1, 0, 0]], { anchor: "sec-b" }),
      makeDoc("c-unlinked-warn.md", [[0.95, 0.31, 0]]),
      makeDoc("d-unlinked-info.md", [[0.72, 0.694, 0]]),
      makeDoc("e-shallow-dep.md", [[0, 1, 0]]),
      makeDoc("f-mid.md", [[0.707, 0.707, 0]]),
      makeDoc("g-indirect-low.md", [[0, 1, 0]]),
      makeDoc("h-unrelated.md", [[0, 0, 1]]),
    ];
    graph.update(docs.map((d) => docNode(d.uri)), [
      edge("a-child.md", "b-base.md", "depends_on"),
      edge("e-shallow-dep.md", "b-base.md", "basis"),
      edge("f-mid.md", "b-base.md", "depends_on"),
      edge("g-indirect-low.md", "f-mid.md", "depends_on"),
    ]);

    const res = reconcileVectorGraph(docs, graph, { highSimThreshold: 0.7, warnSimThreshold: 0.85, shallowLinkThreshold: 0.3, skipRootToRootPairs: false });
    expect(res.quadrantCounts.Q1_ALIGNED_INHERITANCE).toBeGreaterThanOrEqual(1);
    expect(res.quadrantCounts.Q4_ORTHOGONAL).toBeGreaterThanOrEqual(1);
    expect(res.pairs.find((p) => p.uriA === "a-child.md" && p.uriB === "b-base.md")?.quadrant).toBe("Q1_ALIGNED_INHERITANCE");
    expect(res.pairs.find((p) => p.uriA === "b-base.md" && p.uriB === "g-indirect-low.md")?.quadrant).toBe("Q4_ORTHOGONAL");

    const q3 = res.diagnostics.filter((d) => d.code === "late-chunking/shallow-link");
    expect(q3).toHaveLength(1);
    expect(q3[0]?.level).toBe("info");
    expect(q3[0]?.at.uri).toBe("e-shallow-dep.md");

    const q2 = res.diagnostics.filter((d) => d.code === "late-chunking/unlinked-coupling");
    expect(q2.every((d) => d.level !== "error")).toBe(true);
    expect(q2.find((d) => pairKey(d) === "a-child.md<->c-unlinked-warn.md")?.level).toBe("warn");
    expect(q2.find((d) => pairKey(d) === "a-child.md<->d-unlinked-info.md")?.level).toBe("info");
  });

  test("enforces causal direction: downstream leaves with outgoing edges are kept while true roots are skipped", () => {
    const graph = createGraphService();
    const docs = [makeDoc("root-1.md", [[1, 0]]), makeDoc("root-2.md", [[1, 0]]), makeDoc("leaf-1.md", [[1, 0]]), makeDoc("leaf-2.md", [[1, 0]]), makeDoc("up-a.md", [[0, 1]]), makeDoc("up-b.md", [[0, 1]])];
    graph.update(docs.map((d) => docNode(d.uri)), [edge("leaf-1.md", "up-a.md"), edge("leaf-2.md", "up-b.md")]);

    const res = reconcileVectorGraph(docs, graph, { highSimThreshold: 0.7, warnSimThreshold: 0.85, skipRootToRootPairs: true });
    const emitted = res.diagnostics.filter((d) => d.code === "late-chunking/unlinked-coupling").map(pairKey);
    expect(emitted).not.toContain("root-1.md<->root-2.md");
    expect(emitted).toContain("leaf-1.md<->leaf-2.md");
  });

  test("applies multi-span coverage, length penalty, ancestorJaccard, neutral default orphanBoost, hub cap, topKShallow, and filters", () => {
    const graph = createGraphService();
    const docs = [
      makeDoc("hub.md", [[1, 0, 0], [0, 0, 1]]),
      makeDoc("orphan-r.md", [[1, 0, 0], [0, 0, 1]]),
      makeDoc("sib-a.md", [[1, 0, 0]]),
      makeDoc("sib-b.md", [[1, 0, 0]]),
      makeDoc("shared-up.md", [[0, 1, 0]]),
      makeDoc("peer-1.md", [[1, 0, 0]]),
      makeDoc("peer-2.md", [[1, 0, 0]]),
      makeDoc("old.md", [[1, 0, 0]], { phase: "archived" }),
      makeDoc("ticket.md", [[1, 0, 0]], { docKind: "issue" }),
    ];
    graph.update(docs.map((d) => docNode(d.uri)), [
      edge("hub.md", "shared-up.md"),
      edge("sib-a.md", "shared-up.md"),
      edge("sib-b.md", "shared-up.md"),
      edge("peer-1.md", "shared-up.md"),
      edge("peer-2.md", "shared-up.md"),
    ]);

    const res = reconcileVectorGraph(docs, graph, { highSimThreshold: 0.4, warnSimThreshold: 0.8, shallowLinkThreshold: 0.2, maxPairsPerNode: 2, topKUnlinked: 3, topKShallow: 2 });
    expect(res.pairs.some((p) => p.uriA === "old.md" || p.uriB === "old.md" || p.uriA === "ticket.md" || p.uriB === "ticket.md")).toBe(false);
    const orphanWithHub = res.pairs.find((p) => p.uriA === "hub.md" && p.uriB === "orphan-r.md");
    const siblings = res.pairs.find((p) => p.uriA === "sib-a.md" && p.uriB === "sib-b.md");
    expect(orphanWithHub?.isOrphanPair).toBe(true);
    expect(orphanWithHub?.score).toBeCloseTo(orphanWithHub?.rawSim ?? 0, 12);
    expect(siblings?.ancestorJaccard).toBe(1);
    expect((orphanWithHub?.score ?? 0) > (siblings?.score ?? 1)).toBe(true);
    expect(orphanWithHub?.spanSim).toBeLessThan(1);

    const q2 = res.diagnostics.filter((d) => d.code === "late-chunking/unlinked-coupling");
    expect(q2).toHaveLength(3);
    expect(q2.find((d) => pairKey(d) === "hub.md<->orphan-r.md")?.at.uri).toBe("hub.md");
    expect(q2.filter((d) => d.at.uri === "hub.md" || d.related?.[0]?.uri === "hub.md").length).toBeLessThanOrEqual(2);
    expect(res.diagnostics.filter((d) => d.code === "late-chunking/shallow-link")).toHaveLength(2);
  });

  test("prevents sparse-graph orphan rank inversion by default and supports configurable orphanBoost / ancestorPenaltyWeight", () => {
    const graph = createGraphService();
    const docs = [
      makeDoc("conn-q.md", [[1, 0, 0]]),
      makeDoc("conn-target.md", [[0.85, 0.5268, 0]]),
      makeDoc("conn-up-1.md", [[0, 0, 1]]),
      makeDoc("conn-up-2.md", [[0, 1, 0]]),
      makeDoc("orphan-distractor.md", [[0.80, 0.60, 0]]),
    ];
    graph.update(docs.map((d) => docNode(d.uri)), [
      edge("conn-q.md", "conn-up-1.md"),
      edge("conn-target.md", "conn-up-2.md"),
    ]);

    const clean = reconcileVectorGraph(docs, graph, { skipRootToRootPairs: false });
    const cleanTarget = clean.pairs.find((p) => p.uriA === "conn-q.md" && p.uriB === "conn-target.md");
    const cleanDistractor = clean.pairs.find((p) => p.uriA === "conn-q.md" && p.uriB === "orphan-distractor.md");
    expect(cleanTarget?.isOrphanPair).toBe(false);
    expect(cleanDistractor?.isOrphanPair).toBe(true);
    expect(cleanDistractor?.score).toBeCloseTo(cleanDistractor?.rawSim ?? 0, 12);
    expect((cleanTarget?.score ?? 0) > (cleanDistractor?.score ?? 1)).toBe(true);

    const boosted = reconcileVectorGraph(docs, graph, { skipRootToRootPairs: false, orphanBoost: 1.1 });
    const boostedTarget = boosted.pairs.find((p) => p.uriA === "conn-q.md" && p.uriB === "conn-target.md");
    const boostedDistractor = boosted.pairs.find((p) => p.uriA === "conn-q.md" && p.uriB === "orphan-distractor.md");
    expect(boostedDistractor?.score).toBeCloseTo((boostedDistractor?.rawSim ?? 0) * 1.1, 12);
    expect((boostedDistractor?.score ?? 0) > (boostedTarget?.score ?? 1)).toBe(true);

    const siblingGraph = createGraphService();
    const siblingDocs = [makeDoc("s1.md", [[1, 0]]), makeDoc("s2.md", [[1, 0]]), makeDoc("base.md", [[0, 1]])];
    siblingGraph.update(siblingDocs.map((d) => docNode(d.uri)), [edge("s1.md", "base.md"), edge("s2.md", "base.md")]);
    const noPenalty = reconcileVectorGraph(siblingDocs, siblingGraph, { ancestorPenaltyWeight: 0 });
    const sibPair = noPenalty.pairs.find((p) => p.uriA === "s1.md" && p.uriB === "s2.md");
    expect(sibPair?.score).toBeCloseTo(sibPair?.rawSim ?? 0, 12);

    expect(() => reconcileVectorGraph(docs, graph, { orphanBoost: 0 })).toThrow(RangeError);
    expect(() => reconcileVectorGraph(docs, graph, { orphanBoost: Number.NaN })).toThrow(RangeError);
    expect(() => reconcileVectorGraph(docs, graph, { ancestorPenaltyWeight: -0.1 })).toThrow(RangeError);
    expect(() => reconcileVectorGraph(docs, graph, { ancestorPenaltyWeight: 1.5 })).toThrow(RangeError);
  });
});

describe("lateChunkingProbePlugin integration", () => {
  test("works when registered BEFORE graphServicePlugin, populates Services.lateChunking, and disposes sidecar cleanly", async () => {
    const worker = makeFakeWorker("ok");
    const run = await runProbeHost(
      [
        docNode("a.md", "---\ndepends_on: [b.md]\n---\nAlpha links explicitly to B.\n"),
        docNode("b.md", "---\n---\nBeta base premise text here.\n"),
        docNode("c.md", "---\n---\nGamma unlinked standalone topic.\n"),
        docNode("d-shallow.md", "---\ndepends_on: [b.md]\n---\nShallow doc differs completely.\n"),
      ],
      { pythonPath: worker.pythonPath, workerPath: worker.workerPath, highSimThreshold: 0.7, warnSimThreshold: 0.85, shallowLinkThreshold: 0.3 },
      true,
    );
    const pid = Number(await Bun.file(worker.pidPath).text());
    await run.host.dispose();

    expect(hasProcessExited(pid)).toBe(true);
    expect(run.report?.degraded).toBe(false);
    expect(run.report?.timingsMs.embed).toBeGreaterThanOrEqual(0);
    expect(run.report?.pairs.find((p) => p.uriA === "a.md" && p.uriB === "b.md")?.quadrant).toBe("Q1_ALIGNED_INHERITANCE");
    expect(run.diagnostics.some((d) => d.code === "late-chunking/shallow-link" && d.at.uri === "d-shallow.md")).toBe(true);
    expect(run.diagnostics.some((d) => d.code === "late-chunking/unlinked-coupling" && pairKey(d) === "a.md<->c.md")).toBe(true);
  });

  test("refreshes stale GraphService via ctx.graph.update entry guard before reconciling", async () => {
    const worker = makeFakeWorker("ok");
    const staleGraph = createGraphService();
    staleGraph.update([docNode("stale.md")], []);
    let report: LateChunkingRunReport | undefined;
    const host = createReactor();
    hosts.push(host);
    host.use(docLinksExtractorPlugin, {});
    host.use(definePlugin({ name: "stale-graph", apply(ctx) { ctx.provide("graph", staleGraph); } }), undefined);
    host.use(lateChunkingProbePlugin, { pythonPath: worker.pythonPath, workerPath: worker.workerPath, highSimThreshold: 0.7 });
    host.use(definePlugin({
      name: "reader",
      inject: ["lateChunking"],
      apply(ctx) { ctx.stage.analyze(() => { report = ctx.lateChunking.lastReport(); return []; }); },
    }), undefined);
    await host.boot();
    await host.run({
      snapshot: createMemorySnapshot([
        docNode("a.md", "---\ndepends_on: [b.md]\n---\nAlpha links to B.\n"),
        docNode("b.md", "---\n---\nBeta base text.\n"),
      ]),
    });
    expect(report?.pairs.find((p) => p.uriA === "a.md" && p.uriB === "b.md")?.quadrant).toBe("Q1_ALIGNED_INHERITANCE");
  });

  test("degrades gracefully with info diagnostic when pythonPath is missing while deterministic graph checks still run", async () => {
    const run = await runProbeHost(
      [docNode("a.md", "---\ndepends_on: [missing.md]\n---\nAlpha body prose with enough characters.\n"), docNode("b.md", "Beta body prose with enough characters.\n")],
      { pythonPath: "/nonexistent/python", initTimeoutMs: 500 },
    );
    expect(run.report?.degraded).toBe(true);
    const unavailable = run.diagnostics.filter((d) => d.code === "late-chunking/unavailable");
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0]?.level).toBe("info");
    expect(run.diagnostics.some((d) => d.code === "graph/broken-link")).toBe(true);
  });

  test("emits warn diagnostic without throwing when worker crashes after init", async () => {
    const worker = makeFakeWorker("crashOnProbe");
    const run = await runProbeHost(
      [docNode("a.md", "Alpha text block long enough for span creation.\n"), docNode("b.md", "Beta text block long enough for span creation.\n")],
      { pythonPath: worker.pythonPath, workerPath: worker.workerPath },
    );
    const pid = Number(await Bun.file(worker.pidPath).text());
    await run.host.dispose();

    expect(hasProcessExited(pid)).toBe(true);
    expect(run.report?.degraded).toBe(true);
    const failed = run.diagnostics.filter((d) => d.code === "late-chunking/worker-failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]?.level).toBe("warn");
  });
});
