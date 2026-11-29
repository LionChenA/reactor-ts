import { definePlugin } from "@reactor/core";
import type { Diagnostic, Node, RunInput } from "@reactor/core";
import {
  DEFAULT_EXCLUDE_KINDS,
  DEFAULT_EXCLUDE_PHASES,
  reconcileVectorGraph,
  type ReconcileDocInput,
} from "./reconcile.js";
import { segmentMarkdown } from "./segment.js";
import {
  LateChunkingWorkerClient,
  SidecarRuntimeError,
  SidecarUnavailableError,
  type LateChunkingWorkerClientOptions,
} from "./sidecar.js";
import type { LateChunkingConfig, LateChunkingRunReport, SegmentGranularity, SpanRecord } from "./types.js";

const DEFAULT_MODEL = "Alibaba-NLP/gte-multilingual-base";

interface SegmentedCandidate {
  readonly uri: string;
  readonly digest: string;
  readonly modelText: string;
  readonly spans: readonly SpanRecord[];
  readonly granularity: SegmentGranularity;
  readonly phase?: string;
  readonly docKind?: string;
}

function stringMeta(record: Readonly<Record<string, unknown>> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" ? value : undefined;
}

function buildClientOptions(config: LateChunkingConfig): LateChunkingWorkerClientOptions {
  return {
    ...(config.pythonPath === undefined ? {} : { pythonPath: config.pythonPath }),
    ...(config.workerPath === undefined ? {} : { workerScriptPath: config.workerPath }),
    ...(config.model === undefined ? {} : { model: config.model }),
    ...(config.device === undefined ? {} : { device: config.device }),
    ...(config.localFilesOnly === undefined ? {} : { localFilesOnly: config.localFilesOnly }),
    ...(config.maxWindowTokens === undefined ? {} : { maxWindowTokens: config.maxWindowTokens }),
    ...(config.windowStrideTokens === undefined ? {} : { windowStrideTokens: config.windowStrideTokens }),
    ...(config.initTimeoutMs === undefined ? {} : { initTimeoutMs: config.initTimeoutMs }),
    ...(config.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: config.requestTimeoutMs }),
    ...(config.embeddingCache === undefined ? {} : { embeddingCache: config.embeddingCache }),
  };
}

async function prepareCandidates(
  nodes: readonly Node[],
  input: RunInput,
  config: LateChunkingConfig,
): Promise<readonly SegmentedCandidate[]> {
  const excludePhases = new Set(config.excludePhases ?? DEFAULT_EXCLUDE_PHASES);
  const excludeKinds = new Set(config.excludeKinds ?? DEFAULT_EXCLUDE_KINDS);
  const granularity = config.granularity ?? "auto";
  const segmentOpts = {
    granularity,
    ...(config.minSpanChars === undefined ? {} : { minSpanChars: config.minSpanChars }),
  };
  const candidates: SegmentedCandidate[] = [];
  for (const node of nodes) {
    if (node.kind !== "doc") continue;
    const content = node.content ?? (await input.snapshot.readContent(node.uri));
    if (content === undefined) continue;
    const segmented = segmentMarkdown(node.uri, content, segmentOpts);
    const phase = stringMeta(segmented.frontmatter, "phase") ?? stringMeta(node.meta, "phase");
    const docKind = stringMeta(segmented.frontmatter, "kind") ?? stringMeta(node.meta, "kind");
    if (phase !== undefined && excludePhases.has(phase)) continue;
    if (docKind !== undefined && excludeKinds.has(docKind)) continue;
    if (segmented.spans.length === 0) continue;
    candidates.push({
      uri: node.uri,
      digest: node.digest,
      modelText: segmented.modelText,
      spans: segmented.spans,
      granularity,
      ...(phase === undefined ? {} : { phase }),
      ...(docKind === undefined ? {} : { docKind }),
    });
  }
  return candidates;
}

function degradedResult(
  error: SidecarUnavailableError | SidecarRuntimeError,
  meta: { readonly model: string; readonly device: string; readonly segmentMs: number; readonly initMs: number; readonly embedMs: number },
): { readonly report: LateChunkingRunReport; readonly diagnostics: readonly Diagnostic[] } {
  const isUnavailable = error instanceof SidecarUnavailableError;
  return {
    report: {
      degraded: true,
      degradeReason: error.message,
      model: meta.model,
      device: meta.device,
      pairs: [],
      timingsMs: { segment: meta.segmentMs, workerInit: meta.initMs, embed: meta.embedMs, reconcile: 0 },
    },
    diagnostics: [
      {
        code: isUnavailable ? "late-chunking/unavailable" : "late-chunking/worker-failed",
        level: isUnavailable ? "info" : "warn",
        at: { uri: "plugin:probe-late-chunking" },
        message: error.message,
        hint: isUnavailable
          ? "Configure a Python interpreter with the cached embedding model to enable semantic probing."
          : "Inspect worker stderr or increase requestTimeoutMs; deterministic checks remain active.",
      },
    ],
  };
}

export const lateChunkingProbePlugin = definePlugin<LateChunkingConfig | undefined>({
  name: "probe-late-chunking",
  inject: ["graph"],
  apply(ctx, config) {
    const resolved = config ?? {};
    const client = new LateChunkingWorkerClient(buildClientOptions(resolved));
    const model = resolved.model ?? DEFAULT_MODEL;
    const device = resolved.device ?? "auto";
    let latestReport: LateChunkingRunReport | undefined;

    ctx.provide("lateChunking", { lastReport: () => latestReport });
    ctx.effect(() => () => client.dispose());

    ctx.stage.analyze(async ({ nodes, edges, input }) => {
      // Populate GraphService first so reconciliation sees fresh topology regardless of plugin registration order.
      ctx.graph.update(nodes, edges);

      const segStart = performance.now();
      const candidates = await prepareCandidates(nodes, input, resolved);
      const segmentMs = performance.now() - segStart;

      if (candidates.length < 2) {
        latestReport = {
          degraded: false,
          model,
          device,
          pairs: [],
          timingsMs: { segment: segmentMs, workerInit: 0, embed: 0, reconcile: 0 },
        };
        return [];
      }

      let initMs = 0;
      let embedMs = 0;
      try {
        if (client.pid === undefined && (resolved.embeddingCache === undefined || resolved.embeddingCache.size === 0)) {
          const initStart = performance.now();
          await client.ensureReady();
          initMs = performance.now() - initStart;
        }
        const embedStart = performance.now();
        const docs: ReconcileDocInput[] = [];
        for (const candidate of candidates) {
          const cached = await client.lateChunk({
            uri: candidate.uri,
            digest: candidate.digest,
            text: candidate.modelText,
            spans: candidate.spans,
            granularity: candidate.granularity,
          });
          docs.push({
            uri: candidate.uri,
            spans: cached.spans,
            vectors: cached.vectors,
            ...(candidate.phase === undefined ? {} : { phase: candidate.phase }),
            ...(candidate.docKind === undefined ? {} : { docKind: candidate.docKind }),
          });
        }
        embedMs = performance.now() - embedStart;

        const recStart = performance.now();
        const reconciled = reconcileVectorGraph(docs, ctx.graph, resolved);
        const reconcileMs = performance.now() - recStart;
        latestReport = {
          degraded: false,
          model,
          device,
          pairs: reconciled.pairs,
          timingsMs: { segment: segmentMs, workerInit: initMs, embed: embedMs, reconcile: reconcileMs },
        };
        return reconciled.diagnostics;
      } catch (error) {
        if (error instanceof SidecarUnavailableError || error instanceof SidecarRuntimeError) {
          const outcome = degradedResult(error, { model, device, segmentMs, initMs, embedMs });
          latestReport = outcome.report;
          return outcome.diagnostics;
        }
        throw error;
      }
    });
  },
});
