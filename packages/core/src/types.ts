export const STAGE_ORDER = ["filter", "extract", "analyze"] as const;

export type StageName = (typeof STAGE_ORDER)[number];

export type Cleanup = () => void | Promise<void>;

export interface Node {
  readonly uri: string;
  readonly kind: "doc" | "state";
  readonly digest: string;
  readonly content?: string;
  readonly meta?: Record<string, unknown>;
}

export interface Location {
  readonly uri: string;
  readonly anchor?: string;
  readonly lineStart?: number;
  readonly lineEnd?: number;
}

export interface Edge {
  readonly from: Location;
  readonly to: Location;
  readonly kind: "doc-doc" | "doc-state";
  readonly rel: string;
  readonly meta?: Record<string, unknown>;
}

export interface Diagnostic {
  readonly code: string;
  readonly level: "info" | "warn" | "error";
  readonly at: Location;
  readonly related?: readonly Location[];
  readonly message: string;
  readonly hint?: string;
}

// Immutable world cross-section at one instant; the only legal content read port (S-01 §2).
export interface Snapshot {
  readonly nodes: readonly Node[];
  readContent(uri: string): Promise<string | undefined>;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface ChangeSet {
  readonly rev: string;
  readonly touchedUris: readonly string[];
}

export interface RunInput {
  readonly snapshot: Snapshot;
  readonly base?: Snapshot;
  readonly history?: readonly ChangeSet[];
}

export interface RunResult {
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  readonly diagnostics: readonly Diagnostic[];
  readonly meta?: Record<string, unknown>;
}

export interface Services {}

export type RendererFn = (result: RunResult) => string;

export interface RendererRegistry {
  register(format: string, fn: RendererFn): Cleanup;
}

export type InputAdapterFn = () => RunInput | Promise<RunInput>;

export interface InputAdapterRegistry {
  register(name: string, fn: InputAdapterFn): Cleanup;
}

export interface AnalyzeInput {
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  readonly input: RunInput;
}

export type FilterFn = (nodes: readonly Node[], input: RunInput) => readonly Node[] | Promise<readonly Node[]>;

export type ExtractFn = (nodes: readonly Node[], input: RunInput) => readonly Edge[] | Promise<readonly Edge[]>;

export type AnalyzeFn = (input: AnalyzeInput) => readonly Diagnostic[] | Promise<readonly Diagnostic[]>;

export interface StageRegistry {
  filter(handler: FilterFn): Cleanup;
  extract(handler: ExtractFn): Cleanup;
  analyze(handler: AnalyzeFn): Cleanup;
}

export interface ReactorContext extends Readonly<Services> {
  provide<K extends string & keyof Services>(name: K, service: Services[K]): void;
  effect(fn: () => void | Cleanup): void;
  /** Plugin-level: isolates services only; input/stage/renderer registration here throws (use the parent ctx or host.isolate()). */
  isolate<K extends string & keyof Services>(...keys: K[]): ReactorContext;
  readonly input: InputAdapterRegistry;
  readonly stage: StageRegistry;
  readonly renderer: RendererRegistry;
}

export interface PluginDef<C = unknown> {
  readonly name: string;
  readonly inject?: readonly (keyof Services)[];
  apply(ctx: ReactorContext, config: C): void | Cleanup | Promise<void | Cleanup>;
}

export interface RunOptions {
  readonly upTo?: StageName;
}

export interface ReactorHost {
  use<C>(plugin: PluginDef<C>, config: C): Cleanup;
  isolate(...keys: string[]): ReactorHost;
  boot(): Promise<void>;
  load(name: string): Promise<RunInput>;
  run(input: RunInput, options?: RunOptions): Promise<RunResult>;
  render(result: RunResult, format: string): string;
  dispose(): Promise<void>;
}
