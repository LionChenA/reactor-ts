import type { Location } from "@reactor/core";
import type {} from "@reactor/builtins";

export type Quadrant =
  | "Q1_ALIGNED_INHERITANCE"
  | "Q2_UNLINKED_COUPLING"
  | "Q3_SHALLOW_LINK"
  | "Q4_ORTHOGONAL";

export type SegmentGranularity = "auto" | "line" | "paragraph";

export interface SpanRecord {
  readonly spanId: string;
  readonly uri: string;
  readonly anchor?: string;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly cpStart: number;
  readonly cpEnd: number;
}

export interface ScoredPair {
  readonly uriA: string;
  readonly uriB: string;
  readonly quadrant: Quadrant;
  readonly score: number;
  readonly rawSim: number;
  readonly spanSim: number;
  readonly docSim: number;
  readonly maxSpanCos: number;
  readonly ancestorJaccard: number;
  readonly isOrphanPair: boolean;
  readonly bestAtA: Location;
  readonly bestAtB: Location;
}

export interface LateChunkingTimingsMs {
  readonly segment: number;
  readonly workerInit: number;
  readonly embed: number;
  readonly reconcile: number;
}

export interface LateChunkingRunReport {
  readonly degraded: boolean;
  readonly degradeReason?: string;
  readonly model: string;
  readonly device: string;
  readonly pairs: readonly ScoredPair[];
  readonly timingsMs: LateChunkingTimingsMs;
}

export interface LateChunkingService {
  lastReport(): LateChunkingRunReport | undefined;
}

declare module "@reactor/core" {
  interface Services {
    lateChunking: LateChunkingService;
  }
}

export interface CachedDocEmbeddings {
  readonly spans: readonly SpanRecord[];
  readonly vectors: readonly (readonly number[] | null)[];
}

export interface LateChunkingConfig {
  readonly pythonPath?: string;
  readonly workerPath?: string;
  readonly model?: string;
  readonly device?: "auto" | "cuda" | "mps" | "cpu";
  readonly localFilesOnly?: boolean;
  readonly maxWindowTokens?: number;
  readonly windowStrideTokens?: number;
  readonly granularity?: SegmentGranularity;
  readonly minSpanChars?: number;
  readonly causalRels?: readonly string[];
  readonly excludePhases?: readonly string[];
  readonly excludeKinds?: readonly string[];
  readonly skipRootToRootPairs?: boolean;
  readonly orphanBoost?: number;
  readonly ancestorPenaltyWeight?: number;
  readonly highSimThreshold?: number;
  readonly warnSimThreshold?: number;
  readonly shallowLinkThreshold?: number;
  readonly topKUnlinked?: number;
  readonly topKShallow?: number;
  readonly maxPairsPerNode?: number;
  readonly initTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
  readonly embeddingCache?: Map<string, CachedDocEmbeddings>;
}

export type RpcErrorReason =
  | "MODEL_UNAVAILABLE"
  | "NOT_FAST_TOKENIZER"
  | "OFFSET_OUT_OF_RANGE"
  | "INFERENCE_FAILED"
  | "PROTOCOL_MISMATCH";

export interface RpcInitParams {
  readonly protocol: 1;
  readonly model: string;
  readonly device: "auto" | "cuda" | "mps" | "cpu";
  readonly local_files_only: boolean;
  readonly max_window_tokens: number;
  readonly window_stride_tokens: number;
}

export interface RpcInitResult {
  readonly protocol: 1;
  readonly model: string;
  readonly resolved_device: string;
  readonly dims: number;
  readonly max_position_embeddings: number;
  readonly effective_window: number;
}

export interface RpcSpanInput {
  readonly span_id: string;
  readonly cp_start: number;
  readonly cp_end: number;
}

export interface RpcLateChunkParams {
  readonly uri: string;
  readonly offset_unit: "unicode_cp";
  readonly text: string;
  readonly spans: readonly RpcSpanInput[];
  readonly normalize: boolean;
}

export interface RpcSpanOutput {
  readonly span_id: string;
  readonly window: number | null;
  readonly token_range: readonly [number, number] | null;
  readonly token_count: number;
  readonly embedding: readonly number[] | null;
}

export interface RpcLateChunkResult {
  readonly uri: string;
  readonly dims: number;
  readonly windows: number;
  readonly total_tokens: number;
  readonly spans: readonly RpcSpanOutput[];
}

export interface RpcErrorObject {
  readonly code: number;
  readonly message: string;
  readonly data?: { readonly reason?: RpcErrorReason };
}

export interface RpcRequest<P = unknown> {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly method: "init" | "probe.lateChunk" | "shutdown";
  readonly params: P;
}

export interface RpcResponse<R = unknown> {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result?: R;
  readonly error?: RpcErrorObject;
}
