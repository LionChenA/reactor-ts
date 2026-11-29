// allow: SIZE_OK — one cohesive NDJSON IPC client; the task boundary fixes the 4-file set so it cannot be split
import { join } from "node:path";
import type {
  CachedDocEmbeddings,
  RpcInitParams,
  RpcLateChunkParams,
  RpcSpanInput,
  SegmentGranularity,
  SpanRecord,
} from "./types.js";

const DEFAULT_MODEL = "Alibaba-NLP/gte-multilingual-base";
const DEFAULT_WORKER_SCRIPT = join(import.meta.dir, "..", "python", "worker.py");
const DEFAULT_INIT_TIMEOUT_MS = 120_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_WINDOW_TOKENS = 2048;
const DEFAULT_WINDOW_STRIDE_TOKENS = 256;
const STDERR_TAIL_CHARS = 4096;
const SHUTDOWN_GRACE_MS = 1000;
const EXIT_GRACE_MS = 200;
const TERM_GRACE_MS = 500;

export interface LateChunkRequest {
  readonly uri: string;
  readonly digest: string;
  readonly text: string;
  readonly spans: readonly SpanRecord[];
  readonly granularity: SegmentGranularity;
}

export interface LateChunkingWorkerClientOptions {
  readonly pythonPath?: string;
  readonly workerScriptPath?: string;
  readonly spawnArgs?: readonly string[];
  readonly model?: string;
  readonly device?: "auto" | "cuda" | "mps" | "cpu";
  readonly localFilesOnly?: boolean;
  readonly maxWindowTokens?: number;
  readonly windowStrideTokens?: number;
  readonly initTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
  readonly embeddingCache?: Map<string, CachedDocEmbeddings>;
}

export class SidecarUnavailableError extends Error {
  readonly reason: "MODEL_UNAVAILABLE";

  constructor(reason: "MODEL_UNAVAILABLE", message?: string) {
    super(message ?? `late chunking worker unavailable: ${reason}`);
    this.name = "SidecarUnavailableError";
    this.reason = reason;
  }
}

export class SidecarRuntimeError extends Error {
  readonly stderrTail: string;

  constructor(message: string, stderrTail = "") {
    super(stderrTail === "" ? message : `${message}: ${stderrTail.trimEnd().slice(-STDERR_TAIL_CHARS)}`);
    this.name = "SidecarRuntimeError";
    this.stderrTail = stderrTail;
  }
}

interface PendingEntry {
  readonly resolve: (message: IncomingRpcMessage) => void;
  readonly reject: (error: Error) => void;
  readonly clearTimer: () => void;
}

interface IncomingRpcMessage {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result?: unknown;
  readonly error?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRpcMessage(value: unknown): value is IncomingRpcMessage {
  return (
    isRecord(value) &&
    value["jsonrpc"] === "2.0" &&
    typeof value["id"] === "number" &&
    (value["result"] !== undefined || value["error"] !== undefined)
  );
}

function isRpcInitResult(value: unknown): value is { readonly dims: number } {
  return isRecord(value) && typeof value["dims"] === "number";
}

interface LateChunkOutputSpan {
  readonly span_id: string;
  readonly embedding: unknown;
}

function isVector(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "number");
}

function isLateChunkResult(value: unknown): value is { readonly spans: readonly LateChunkOutputSpan[] } {
  if (!isRecord(value) || !Array.isArray(value["spans"])) return false;
  return value["spans"].every(
    (span) => isRecord(span) && typeof span["span_id"] === "string" && "embedding" in span,
  );
}

function parseJsonLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

function cacheKey(model: string, digest: string, granularity: SegmentGranularity): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(`${model}\0${digest}\0${granularity}`);
  return hasher.digest("hex");
}

function isAlive(proc: Bun.Subprocess<"pipe", "pipe", "pipe">): boolean {
  return proc.exitCode === null && proc.signalCode === null;
}

export class LateChunkingWorkerClient {
  private readonly options: LateChunkingWorkerClientOptions;
  private readonly cache: Map<string, CachedDocEmbeddings>;
  private readonly model: string;
  private readonly pending = new Map<number, PendingEntry>();
  private proc: Bun.Subprocess<"pipe", "pipe", "pipe"> | undefined;
  private initPromise: Promise<void> | undefined;
  private stderrDone: Promise<void> | undefined;
  private stderrTail = "";
  private nextId = 1;
  private initialized = false;
  private disposed = false;
  private exitCodeValue: number | null = null;

  constructor(options: LateChunkingWorkerClientOptions) {
    this.options = options;
    this.model = options.model ?? DEFAULT_MODEL;
    this.cache = options.embeddingCache ?? new Map();
  }

  get pid(): number | undefined {
    return this.proc?.pid;
  }

  get exitCode(): number | null {
    return this.exitCodeValue;
  }

  ensureReady(): Promise<void> {
    this.initPromise ??= this.spawnAndInit();
    return this.initPromise;
  }

  async lateChunk(request: LateChunkRequest): Promise<CachedDocEmbeddings> {
    if (this.disposed) throw new SidecarRuntimeError("worker client has been disposed");
    const key = cacheKey(this.model, request.digest, request.granularity);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    await this.ensureReady();
    const filledDuringInit = this.cache.get(key);
    if (filledDuringInit !== undefined) return filledDuringInit;
    const spans: readonly RpcSpanInput[] = request.spans.map((span) => ({
      span_id: span.spanId,
      cp_start: span.cpStart,
      cp_end: span.cpEnd,
    }));
    const params: RpcLateChunkParams = {
      uri: request.uri,
      offset_unit: "unicode_cp",
      text: request.text,
      spans,
      normalize: true,
    };
    const result = await this.rpc("probe.lateChunk", params, this.requestTimeoutMs());
    if (!isLateChunkResult(result)) throw new SidecarRuntimeError("probe.lateChunk returned a malformed result", this.stderrTail);
    const embeddingBySpanId = new Map(result.spans.map((span) => [span.span_id, span.embedding]));
    const vectors = request.spans.map((span) => {
      const embedding = embeddingBySpanId.get(span.spanId);
      return embedding === undefined || !isVector(embedding) ? null : embedding;
    });
    const value: CachedDocEmbeddings = { spans: request.spans, vectors };
    this.cache.set(key, value);
    return value;
  }

  private async exitedWithin(proc: Bun.Subprocess<"pipe", "pipe", "pipe">, graceMs: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      proc.exited.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), graceMs);
      }),
    ]).finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const proc = this.proc;
    if (proc === undefined) return;
    const shutdown = this.request("shutdown", {}, SHUTDOWN_GRACE_MS);
    try {
      proc.stdin.end();
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
    await Promise.allSettled([shutdown]);
    if (!(await this.exitedWithin(proc, EXIT_GRACE_MS)) && isAlive(proc)) proc.kill("SIGTERM");
    if (!(await this.exitedWithin(proc, TERM_GRACE_MS)) && isAlive(proc)) proc.kill("SIGKILL");
    this.exitCodeValue = await proc.exited;
    this.proc = undefined;
  }

  private async spawnAndInit(): Promise<void> {
    const pythonBin = this.options.pythonPath ?? process.env["REACTOR_PYTHON"] ?? "python3";
    const args = this.options.spawnArgs ?? ["-u", this.options.workerScriptPath ?? DEFAULT_WORKER_SCRIPT];
    let proc: Bun.Subprocess<"pipe", "pipe", "pipe">;
    try {
      proc = Bun.spawn([pythonBin, ...args], {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PYTHONUNBUFFERED: "1",
          TOKENIZERS_PARALLELISM: "false",
          PYTORCH_ENABLE_MPS_FALLBACK: "1",
          HF_HUB_DISABLE_PROGRESS_BARS: "1",
          TRANSFORMERS_VERBOSITY: "error",
        },
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
        throw new SidecarUnavailableError("MODEL_UNAVAILABLE", `python interpreter not found: ${pythonBin}`);
      }
      throw error;
    }
    this.proc = proc;
    this.pumpStdout(proc);
    this.pumpStderr(proc);
    void proc.exited.then((code) => {
      this.exitCodeValue = code;
      for (const [id, entry] of this.pending) {
        this.pending.delete(id);
        entry.clearTimer();
        entry.reject(new Error(`worker exited (code ${code})`));
      }
    });
    const params: RpcInitParams = {
      protocol: 1,
      model: this.model,
      device: this.options.device ?? "auto",
      local_files_only: this.options.localFilesOnly ?? true,
      max_window_tokens: this.options.maxWindowTokens ?? DEFAULT_MAX_WINDOW_TOKENS,
      window_stride_tokens: this.options.windowStrideTokens ?? DEFAULT_WINDOW_STRIDE_TOKENS,
    };
    const result = await this.rpc("init", params, this.options.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS);
    if (!isRpcInitResult(result)) throw new SidecarRuntimeError("init returned a malformed result", this.stderrTail);
    this.initialized = true;
  }

  private requestTimeoutMs(): number {
    return this.options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private request(method: "init" | "probe.lateChunk" | "shutdown", params: object, timeoutMs: number): Promise<IncomingRpcMessage> {
    const proc = this.proc;
    if (proc === undefined) return Promise.reject(new Error(`worker is not running (${method})`));
    const id = this.nextId++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const promise = new Promise<IncomingRpcMessage>((resolve, reject) => {
      timer = setTimeout(() => {
        this.failEntry(id, new Error(`request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve,
        reject,
        clearTimer: () => {
          if (timer !== undefined) clearTimeout(timer);
        },
      });
    });
    try {
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      const flushed = proc.stdin.flush();
      if (flushed instanceof Promise) flushed.catch(() => this.failEntry(id, new Error("worker stdin closed")));
    } catch (error) {
      this.failEntry(id, error instanceof Error ? error : new Error("worker stdin write failed"));
    }
    return promise;
  }

  private failEntry(id: number, error: Error): void {
    const entry = this.pending.get(id);
    if (entry === undefined) return;
    this.pending.delete(id);
    entry.clearTimer();
    entry.reject(error);
  }

  private async rpc(method: "init" | "probe.lateChunk" | "shutdown", params: object, timeoutMs: number): Promise<unknown> {
    try {
      const message = await this.request(method, params, timeoutMs);
      if (message.error !== undefined) {
        if (!isRecord(message.error)) throw new SidecarRuntimeError(`${method} returned a malformed error object`, this.stderrTail);
        const data = message.error["data"];
        const reason = isRecord(data) && typeof data["reason"] === "string" ? data["reason"] : undefined;
        const text = typeof message.error["message"] === "string" ? message.error["message"] : `${method} rpc error`;
        if (reason === "MODEL_UNAVAILABLE") throw new SidecarUnavailableError("MODEL_UNAVAILABLE", text);
        throw new SidecarRuntimeError(`${method} rpc error${reason === undefined ? "" : ` (${reason})`}: ${text}`, this.stderrTail);
      }
      return message.result;
    } catch (error) {
      if (error instanceof SidecarUnavailableError || error instanceof SidecarRuntimeError) {
        await this.teardownChild();
        throw error;
      }
      const timedOut = error instanceof Error && error.message.startsWith("request timed out");
      const proc = this.proc;
      if (proc !== undefined && !isAlive(proc)) await this.stderrDone;
      const phase = this.initialized ? "runtime" : "pre-init";
      if (this.initialized) {
        await this.teardownChild();
        throw new SidecarRuntimeError(
          `late chunking worker ${timedOut ? "did not respond within the timeout" : "exited unexpectedly"} during ${method}`,
          this.stderrTail,
        );
      }
      await this.teardownChild();
      throw new SidecarUnavailableError("MODEL_UNAVAILABLE", `late chunking worker failed in ${phase} phase during ${method}`);
    }
  }

  private async teardownChild(): Promise<void> {
    const proc = this.proc;
    if (proc === undefined) return;
    this.proc = undefined;
    if (isAlive(proc)) proc.kill("SIGTERM");
    if (!(await this.exitedWithin(proc, TERM_GRACE_MS)) && isAlive(proc)) proc.kill("SIGKILL");
    this.exitCodeValue = await proc.exited;
  }

  private pumpStdout(proc: Bun.Subprocess<"pipe", "pipe", "pipe">): void {
    void (async () => {
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of proc.stdout) {
        buffer += decoder.decode(chunk, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (line.trim() === "") continue;
          const message: unknown = parseJsonLine(line);
          if (message === undefined || !isRpcMessage(message)) continue;
          const entry = this.pending.get(message.id);
          if (entry === undefined) continue;
          this.pending.delete(message.id);
          entry.clearTimer();
          entry.resolve(message);
        }
      }
    })();
  }

  private pumpStderr(proc: Bun.Subprocess<"pipe", "pipe", "pipe">): void {
    this.stderrDone = (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of proc.stderr) {
        this.stderrTail = (this.stderrTail + decoder.decode(chunk, { stream: true })).slice(-STDERR_TAIL_CHARS);
      }
    })();
  }
}
