import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { createMemorySnapshot, createReactor, definePlugin } from "@reactor/core";
import type { Node, ReactorHost } from "@reactor/core";
import {
  digest16,
  docLinksExtractorPlugin,
  graphServicePlugin,
  loadGitRunInput,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import { lateChunkingProbePlugin, type LateChunkingRunReport } from "../src/index";

const CORPUS_ROOT = process.env["AGENT_REACTOR_ROOT"] ?? "/Users/lion/agent-reactor";
const BENCHMARK_REV = "2f29cc4";
const VENV_PYTHON = process.env["REACTOR_PYTHON"] ?? "/Users/lion/isa407-nlp/.venv/bin/python";
const BENCH_MODEL = process.env["REACTOR_MODEL"] ?? "jinaai/jina-embeddings-v3";

const MASKED_TARGET_URIS = new Set([
  "docs/questions/Q-07-nlp-local-model-and-index-stack.md",
  "docs/questions/Q-09-authentic-eval-and-metrics.md",
  "docs/questions/Q-11-prose-drift-five-ghosts-checklist.md",
]);

const GROUND_TRUTH_PAIRS: readonly (readonly [string, string])[] = [
  ["docs/research/R-06-nlp-multi-doc-inconsistency-and-drift-benchmarks.md", "docs/questions/Q-11-prose-drift-five-ghosts-checklist.md"],
  ["docs/research/R-06-nlp-multi-doc-inconsistency-and-drift-benchmarks.md", "docs/questions/Q-07-nlp-local-model-and-index-stack.md"],
  ["docs/research/R-06-nlp-multi-doc-inconsistency-and-drift-benchmarks.md", "docs/questions/Q-05-prose-cohesion-drift-and-nlp.md"],
  ["docs/research/R-05-agent-dev-and-harness-drift-literature.md", "docs/questions/Q-09-authentic-eval-and-metrics.md"],
  ["docs/research/R-05-agent-dev-and-harness-drift-literature.md", "docs/questions/Q-10-autonomous-escape-and-protocol-trust.md"],
  ["docs/research/R-06-nlp-multi-doc-inconsistency-and-drift-benchmarks.md", "docs/questions/Q-09-authentic-eval-and-metrics.md"],
  ["docs/research/R-05-agent-dev-and-harness-drift-literature.md", "docs/questions/Q-07-nlp-local-model-and-index-stack.md"],
];

const hosts: ReactorHost[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.dispose();
});

function canonicalPair(a: string, b: string): string {
  return a < b ? `${a}<->${b}` : `${b}<->${a}`;
}

function stripDependsOnIds(content: string, hiddenIds: ReadonlySet<string>): string {
  if (!content.startsWith("---")) return content;
  const end = content.indexOf("\n---", 3);
  if (end < 0) return content;
  const fm = content.slice(0, end);
  const body = content.slice(end);
  const updatedFm = fm.replace(/^(depends_on:\s*\[)([^\]]*)(\])/m, (_all, prefix: string, list: string, suffix: string) => {
    const kept = list
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "" && !hiddenIds.has(item));
    return `${prefix}${kept.join(", ")}${suffix}`;
  });
  return `${updatedFm}${body}`;
}

describe("CASE-01 calibration on masked agent-reactor@2f29cc4", () => {
  test.skipIf(process.env["REACTOR_RUN_MODEL_BENCH"] !== "1" || !existsSync(CORPUS_ROOT))(
    "achieves Recall@10 >= 5/7 on unlinked R-05/R-06 pairs with zero error diagnostics",
    async () => {
      const gitInput = await loadGitRunInput({ rootDir: CORPUS_ROOT, target: { rev: BENCHMARK_REV } });
      const hidden = new Set(["R-05", "R-06"]);
      const maskedNodes: Node[] = [];
      for (const node of gitInput.snapshot.nodes) {
        const raw = await gitInput.snapshot.readContent(node.uri);
        if (raw === undefined) continue;
        const content = MASKED_TARGET_URIS.has(node.uri) ? stripDependsOnIds(raw, hidden) : raw;
        maskedNodes.push({ uri: node.uri, kind: node.kind, digest: digest16(content), content });
      }
      const snapshot = createMemorySnapshot(maskedNodes, gitInput.snapshot.meta);

      let report: LateChunkingRunReport | undefined;
      const host = createReactor();
      hosts.push(host);
      host.use(whitelistFilterPlugin, { mode: "frontmatter" });
      host.use(docLinksExtractorPlugin, {});
      host.use(graphServicePlugin, {});
      const pythonPath = existsSync(VENV_PYTHON) ? VENV_PYTHON : undefined;
      host.use(lateChunkingProbePlugin, {
        ...(pythonPath === undefined ? {} : { pythonPath }),
        model: BENCH_MODEL,
        device: "auto",
        localFilesOnly: true,
      });
      host.use(definePlugin({
        name: "capture-calibration-report",
        inject: ["lateChunking"],
        apply(ctx) {
          ctx.stage.analyze(() => {
            report = ctx.lateChunking.lastReport();
            return [];
          });
        },
      }), undefined);

      await host.boot();
      const result = await host.run({ snapshot });

      expect(report).toBeDefined();
      expect(report?.degraded).toBe(false);
      const probeDiagnostics = result.diagnostics.filter((d) => d.code.startsWith("late-chunking/"));
      expect(probeDiagnostics.every((d) => d.level !== "error")).toBe(true);

      const top10Unlinked = result.diagnostics
        .filter((d) => d.code === "late-chunking/unlinked-coupling")
        .slice(0, 10);
      const detectedSet = new Set(top10Unlinked.map((d) => canonicalPair(d.at.uri, d.related?.[0]?.uri ?? "")));

      const truthKeys = GROUND_TRUTH_PAIRS.map(([a, b]) => canonicalPair(a, b));
      const hits = truthKeys.filter((key) => detectedSet.has(key)).length;
      const recallAt10 = hits / truthKeys.length;
      expect(recallAt10).toBeGreaterThanOrEqual(5 / 7);
      const quadrantCounts = { Q1_ALIGNED_INHERITANCE: 0, Q2_UNLINKED_COUPLING: 0, Q3_SHALLOW_LINK: 0, Q4_ORTHOGONAL: 0 };
      for (const pair of report?.pairs ?? []) quadrantCounts[pair.quadrant]++;
      console.info("CALIBRATION_SUMMARY " + JSON.stringify({ recallAt10, hits, total: 7, quadrantCounts, timingsMs: report?.timingsMs, topUnlinked: top10Unlinked.map((d) => canonicalPair(d.at.uri, d.related?.[0]?.uri ?? "")) }));
    },
    120_000,
  );
});
