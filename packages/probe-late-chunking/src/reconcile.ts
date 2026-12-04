import type { Diagnostic, Edge, Location } from "@reactor/core";
import type { GraphService } from "@reactor/builtins";
import type { LateChunkingConfig, Quadrant, ScoredPair, SpanRecord } from "./types.js";

export interface ReconcileDocInput {
  readonly uri: string;
  readonly spans: readonly SpanRecord[];
  readonly vectors: readonly (readonly number[] | null)[];
  readonly phase?: string;
  readonly docKind?: string;
}

export interface QuadrantCounts {
  readonly Q1_ALIGNED_INHERITANCE: number;
  readonly Q2_UNLINKED_COUPLING: number;
  readonly Q3_SHALLOW_LINK: number;
  readonly Q4_ORTHOGONAL: number;
}

export interface ReconcileResult {
  readonly pairs: readonly ScoredPair[];
  readonly diagnostics: readonly Diagnostic[];
  readonly quadrantCounts: QuadrantCounts;
}

export type ReconcileOptions = Pick<
  LateChunkingConfig,
  "causalRels" | "excludePhases" | "excludeKinds" | "skipRootToRootPairs" | "orphanBoost" | "ancestorPenaltyWeight" | "highSimThreshold" | "warnSimThreshold" | "shallowLinkThreshold" | "topKUnlinked" | "topKShallow" | "maxPairsPerNode"
>;

export const DEFAULT_CAUSAL_RELS: readonly string[] = ["depends_on", "basis", "supersedes", "requires", "replaces", "superseded-by"];
export const DEFAULT_EXCLUDE_PHASES: readonly string[] = ["archived"];
export const DEFAULT_EXCLUDE_KINDS: readonly string[] = ["issue"];
export const DEFAULT_HIGH_SIM_THRESHOLD = 0.55;
export const DEFAULT_WARN_SIM_THRESHOLD = 0.65;
export const DEFAULT_SHALLOW_LINK_THRESHOLD = 0.45;
export const DEFAULT_TOP_K_UNLINKED = 10;
export const DEFAULT_TOP_K_SHALLOW = 5;
export const DEFAULT_MAX_PAIRS_PER_NODE = 5;
export const DEFAULT_ANCESTOR_PENALTY_WEIGHT = 0.35;
export const DEFAULT_ORPHAN_BOOST = 1.0;

const LENGTH_PENALTY_COEFF = 0.012;
const SPAN_WEIGHT = 0.65;
const DOC_WEIGHT = 0.35;
const TOP_K_SPAN = 2;
const NORM_EPS = 1e-12;

interface PreparedDoc {
  readonly uri: string;
  readonly validSpans: readonly { readonly span: SpanRecord; readonly unit: readonly number[] }[];
  readonly docVec: readonly number[] | null;
}

interface NodeGraphInfo {
  readonly ancestors: ReadonlySet<string>;
  readonly isRoot: boolean;
  readonly isOrphan: boolean;
}

interface EvaluatedPair {
  readonly scored: ScoredPair;
  readonly directEdges: readonly Edge[];
}

function normalizeVector(vec: readonly number[]): readonly number[] | null {
  let sumSq = 0;
  for (const val of vec) sumSq += val * val;
  const norm = Math.sqrt(sumSq);
  return norm <= NORM_EPS ? null : vec.map((val) => val / norm);
}

function dot(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let total = 0;
  for (let i = 0; i < len; i++) total += (a[i] ?? 0) * (b[i] ?? 0);
  return total;
}

function topKMean(values: readonly number[], k: number): number {
  if (values.length === 0 || k <= 0) return 0;
  const sorted = [...values].sort((a, b) => b - a);
  const count = Math.min(k, sorted.length);
  let total = 0;
  for (let i = 0; i < count; i++) total += sorted[i] ?? 0;
  return total / count;
}

function spanToLocation(span: SpanRecord): Location {
  return { uri: span.uri, ...(span.anchor === undefined ? {} : { anchor: span.anchor }), lineStart: span.lineStart, lineEnd: span.lineEnd };
}

function prepareDocs(docs: readonly ReconcileDocInput[], excludePhases: ReadonlySet<string>, excludeKinds: ReadonlySet<string>): readonly PreparedDoc[] {
  const kept: PreparedDoc[] = [];
  for (const doc of docs) {
    if (doc.phase !== undefined && excludePhases.has(doc.phase)) continue;
    if (doc.docKind !== undefined && excludeKinds.has(doc.docKind)) continue;
    const validSpans: { readonly span: SpanRecord; readonly unit: readonly number[] }[] = [];
    const len = Math.min(doc.spans.length, doc.vectors.length);
    for (let i = 0; i < len; i++) {
      const span = doc.spans[i];
      const vec = doc.vectors[i];
      if (span === undefined || vec === undefined || vec === null) continue;
      const unit = normalizeVector(vec);
      if (unit !== null) validSpans.push({ span, unit });
    }
    const firstUnit = validSpans[0]?.unit;
    if (firstUnit === undefined) continue;
    const sum = new Array<number>(firstUnit.length).fill(0);
    for (const entry of validSpans) {
      for (let i = 0; i < firstUnit.length; i++) sum[i] = (sum[i] ?? 0) + (entry.unit[i] ?? 0);
    }
    kept.push({ uri: doc.uri, validSpans, docVec: normalizeVector(sum) });
  }
  return kept.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
}

function buildGraphInfo(uris: readonly string[], graph: GraphService, causalRels: readonly string[]): ReadonlyMap<string, NodeGraphInfo> {
  const map = new Map<string, NodeGraphInfo>();
  for (const uri of uris) {
    const out = graph.outgoing(uri, causalRels);
    const inc = graph.incoming(uri, causalRels);
    const visited = new Set<string>([uri]);
    const ancestors = new Set<string>();
    const queue = out.map((edge) => edge.to.uri);
    while (queue.length > 0) {
      const next = queue.shift();
      if (next === undefined || visited.has(next)) continue;
      visited.add(next);
      ancestors.add(next);
      for (const edge of graph.outgoing(next, causalRels)) {
        if (!visited.has(edge.to.uri)) queue.push(edge.to.uri);
      }
    }
    map.set(uri, { ancestors, isRoot: out.length === 0, isOrphan: out.length === 0 && inc.length === 0 });
  }
  return map;
}

function computeSimilarity(docA: PreparedDoc, docB: PreparedDoc) {
  const sA = docA.validSpans.length;
  const sB = docB.validSpans.length;
  const rowMax = new Array<number>(sA).fill(-Infinity);
  const colMax = new Array<number>(sB).fill(-Infinity);
  let maxSpanCos = -Infinity;
  let bestAIdx = 0;
  let bestBIdx = 0;
  for (let a = 0; a < sA; a++) {
    const spanA = docA.validSpans[a];
    if (spanA === undefined) continue;
    for (let b = 0; b < sB; b++) {
      const spanB = docB.validSpans[b];
      if (spanB === undefined) continue;
      const cos = dot(spanA.unit, spanB.unit);
      if (cos > (rowMax[a] ?? -Infinity)) rowMax[a] = cos;
      if (cos > (colMax[b] ?? -Infinity)) colMax[b] = cos;
      if (cos > maxSpanCos) {
        maxSpanCos = cos;
        bestAIdx = a;
        bestBIdx = b;
      }
    }
  }
  const spanSim = 0.5 * (topKMean(rowMax, TOP_K_SPAN) + topKMean(colMax, TOP_K_SPAN)) - LENGTH_PENALTY_COEFF * Math.log(1 + Math.max(sA, sB));
  const docSim = docA.docVec === null || docB.docVec === null ? 0 : dot(docA.docVec, docB.docVec);
  const rawSim = SPAN_WEIGHT * spanSim + DOC_WEIGHT * docSim;
  const bestSpanA = docA.validSpans[bestAIdx] ?? docA.validSpans[0];
  const bestSpanB = docB.validSpans[bestBIdx] ?? docB.validSpans[0];
  if (bestSpanA === undefined || bestSpanB === undefined) throw new Error("missing valid spans after length guard");
  return { rawSim, spanSim, docSim, maxSpanCos, bestAtA: spanToLocation(bestSpanA.span), bestAtB: spanToLocation(bestSpanB.span) };
}

function comparePairDesc(a: EvaluatedPair, b: EvaluatedPair): number {
  if (b.scored.score !== a.scored.score) return b.scored.score - a.scored.score;
  if (a.scored.uriA !== b.scored.uriA) return a.scored.uriA < b.scored.uriA ? -1 : 1;
  return a.scored.uriB < b.scored.uriB ? -1 : a.scored.uriB > b.scored.uriB ? 1 : 0;
}

export function reconcileVectorGraph(docs: readonly ReconcileDocInput[], graph: GraphService, options?: ReconcileOptions): ReconcileResult {
  const causalRels = options?.causalRels ?? DEFAULT_CAUSAL_RELS;
  const skipRootToRootPairs = options?.skipRootToRootPairs ?? true;
  const orphanBoost = options?.orphanBoost ?? DEFAULT_ORPHAN_BOOST;
  const ancestorPenaltyWeight = options?.ancestorPenaltyWeight ?? DEFAULT_ANCESTOR_PENALTY_WEIGHT;
  if (!Number.isFinite(orphanBoost) || orphanBoost <= 0) {
    throw new RangeError(`orphanBoost must be a finite positive number, got ${orphanBoost}`);
  }
  if (!Number.isFinite(ancestorPenaltyWeight) || ancestorPenaltyWeight < 0 || ancestorPenaltyWeight > 1) {
    throw new RangeError(`ancestorPenaltyWeight must be a finite number in [0, 1], got ${ancestorPenaltyWeight}`);
  }
  const highSimThreshold = options?.highSimThreshold ?? DEFAULT_HIGH_SIM_THRESHOLD;
  const warnSimThreshold = options?.warnSimThreshold ?? DEFAULT_WARN_SIM_THRESHOLD;
  const shallowLinkThreshold = options?.shallowLinkThreshold ?? DEFAULT_SHALLOW_LINK_THRESHOLD;
  const topKUnlinked = options?.topKUnlinked ?? DEFAULT_TOP_K_UNLINKED;
  const topKShallow = options?.topKShallow ?? DEFAULT_TOP_K_SHALLOW;
  const maxPairsPerNode = options?.maxPairsPerNode ?? DEFAULT_MAX_PAIRS_PER_NODE;

  const prepared = prepareDocs(docs, new Set(options?.excludePhases ?? DEFAULT_EXCLUDE_PHASES), new Set(options?.excludeKinds ?? DEFAULT_EXCLUDE_KINDS));
  const graphInfo = buildGraphInfo(prepared.map((doc) => doc.uri), graph, causalRels);
  const evaluated: EvaluatedPair[] = [];
  const counts = { Q1_ALIGNED_INHERITANCE: 0, Q2_UNLINKED_COUPLING: 0, Q3_SHALLOW_LINK: 0, Q4_ORTHOGONAL: 0 };

  for (let i = 0; i < prepared.length; i++) {
    const docA = prepared[i];
    if (docA === undefined) continue;
    for (let j = i + 1; j < prepared.length; j++) {
      const docB = prepared[j];
      if (docB === undefined) continue;
      const infoA = graphInfo.get(docA.uri);
      const infoB = graphInfo.get(docB.uri);
      if (infoA === undefined || infoB === undefined) throw new Error(`missing graph metadata for ${docA.uri} / ${docB.uri}`);
      const sim = computeSimilarity(docA, docB);
      const directEdges = [...graph.outgoing(docA.uri, causalRels).filter((edge) => edge.to.uri === docB.uri), ...graph.outgoing(docB.uri, causalRels).filter((edge) => edge.to.uri === docA.uri)];
      const reachable = directEdges.length > 0 || graph.isReachable(docA.uri, docB.uri, causalRels) || graph.isReachable(docB.uri, docA.uri, causalRels);
      let intersection = 0;
      for (const item of infoA.ancestors) if (infoB.ancestors.has(item)) intersection += 1;
      const union = infoA.ancestors.size + infoB.ancestors.size - intersection;
      const ancestorJaccard = union === 0 ? 0 : intersection / union;
      const isOrphanPair = infoA.isOrphan || infoB.isOrphan;
      const score = reachable ? sim.rawSim : sim.rawSim * (1 - ancestorPenaltyWeight * ancestorJaccard) * (isOrphanPair ? orphanBoost : 1.0);
      let quadrant: Quadrant = "Q4_ORTHOGONAL";
      if (reachable) {
        if (directEdges.length > 0 && sim.maxSpanCos < shallowLinkThreshold) quadrant = "Q3_SHALLOW_LINK";
        else if (score >= highSimThreshold) quadrant = "Q1_ALIGNED_INHERITANCE";
      } else if (!(skipRootToRootPairs && infoA.isRoot && infoB.isRoot) && score >= highSimThreshold) {
        quadrant = "Q2_UNLINKED_COUPLING";
      }
      counts[quadrant] += 1;
      evaluated.push({ scored: { uriA: docA.uri, uriB: docB.uri, quadrant, score, ...sim, ancestorJaccard, isOrphanPair }, directEdges });
    }
  }
  evaluated.sort(comparePairDesc);

  const diagnostics: Diagnostic[] = [];
  const perNode = new Map<string, number>();
  let emittedQ2 = 0;
  for (const { scored } of evaluated) {
    if (scored.quadrant !== "Q2_UNLINKED_COUPLING" || emittedQ2 >= topKUnlinked) continue;
    const countA = perNode.get(scored.uriA) ?? 0;
    const countB = perNode.get(scored.uriB) ?? 0;
    if (countA >= maxPairsPerNode || countB >= maxPairsPerNode) continue;
    const orientB = graphInfo.get(scored.uriA)?.isRoot === true && graphInfo.get(scored.uriB)?.isRoot === false;
    const at = orientB ? scored.bestAtB : scored.bestAtA;
    const relatedLoc = orientB ? scored.bestAtA : scored.bestAtB;
    diagnostics.push({
      code: "late-chunking/unlinked-coupling",
      level: scored.score >= warnSimThreshold ? "warn" : "info",
      at,
      related: [relatedLoc],
      message: `high semantic similarity (score=${scored.score.toFixed(3)}, span=${scored.maxSpanCos.toFixed(3)}) with "${relatedLoc.uri}" without a causal graph link`,
      hint: `Consider linking "${at.uri}" to "${relatedLoc.uri}" or confirming whether shared topics require a dependency.`,
    });
    perNode.set(scored.uriA, countA + 1);
    perNode.set(scored.uriB, countB + 1);
    emittedQ2 += 1;
  }

  const shallowPairs = evaluated
    .filter((item) => item.scored.quadrant === "Q3_SHALLOW_LINK")
    .sort((a, b) => (a.scored.maxSpanCos !== b.scored.maxSpanCos ? a.scored.maxSpanCos - b.scored.maxSpanCos : comparePairDesc(a, b)))
    .slice(0, topKShallow);
  for (const { scored, directEdges } of shallowPairs) {
    const primaryEdge = directEdges.find((edge) => edge.from.uri === scored.uriA) ?? directEdges[0];
    const fromA = primaryEdge?.from.uri !== scored.uriB;
    const at = fromA ? scored.bestAtA : scored.bestAtB;
    const relatedLoc = fromA ? scored.bestAtB : scored.bestAtA;
    diagnostics.push({
      code: "late-chunking/shallow-link",
      level: "info",
      at,
      related: [relatedLoc],
      message: `direct causal link to "${relatedLoc.uri}" has low span similarity (maxSpanCos=${scored.maxSpanCos.toFixed(3)})`,
      hint: `Verify whether "${at.uri}" integrates relevant content from "${relatedLoc.uri}" in prose.`,
    });
  }
  return { pairs: evaluated.map((item) => item.scored), diagnostics, quadrantCounts: counts };
}
