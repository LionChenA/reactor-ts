export type {
  Quadrant,
  SegmentGranularity,
  SpanRecord,
  ScoredPair,
  LateChunkingTimingsMs,
  LateChunkingRunReport,
  LateChunkingService,
  CachedDocEmbeddings,
  LateChunkingConfig,
  RpcErrorReason,
  RpcInitParams,
  RpcInitResult,
  RpcSpanInput,
  RpcLateChunkParams,
  RpcSpanOutput,
  RpcLateChunkResult,
  RpcErrorObject,
  RpcRequest,
  RpcResponse,
} from "./types.js";
export { utf16ToCodePointOffsets, segmentMarkdown } from "./segment.js";
export type { SegmentOptions, SegmentResult } from "./segment.js";
export {
  reconcileVectorGraph,
  DEFAULT_CAUSAL_RELS,
  DEFAULT_EXCLUDE_PHASES,
  DEFAULT_EXCLUDE_KINDS,
  DEFAULT_HIGH_SIM_THRESHOLD,
  DEFAULT_WARN_SIM_THRESHOLD,
  DEFAULT_SHALLOW_LINK_THRESHOLD,
  DEFAULT_TOP_K_UNLINKED,
  DEFAULT_TOP_K_SHALLOW,
  DEFAULT_MAX_PAIRS_PER_NODE,
  DEFAULT_ANCESTOR_PENALTY_WEIGHT,
  DEFAULT_ORPHAN_BOOST,
} from "./reconcile.js";
export type { QuadrantCounts, ReconcileDocInput, ReconcileOptions, ReconcileResult } from "./reconcile.js";
export {
  LateChunkingWorkerClient,
  SidecarUnavailableError,
  SidecarRuntimeError,
} from "./sidecar.js";
export type { LateChunkingWorkerClientOptions, LateChunkRequest } from "./sidecar.js";
export { lateChunkingProbePlugin } from "./plugin.js";
