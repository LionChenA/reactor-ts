// allow: SIZE_OK — plan mandates this exact test file and coverage list; splitting is forbidden by the task boundary
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LateChunkingWorkerClient, SidecarUnavailableError, SidecarRuntimeError } from "../src/sidecar";
import type { LateChunkRequest } from "../src/sidecar";
import type { CachedDocEmbeddings, SpanRecord } from "../src/types";

const tempDirs: string[] = [];
const clients: LateChunkingWorkerClient[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "reactor-sidecar-"));
  tempDirs.push(dir);
  return dir;
}

function track(client: LateChunkingWorkerClient): LateChunkingWorkerClient {
  clients.push(client);
  return client;
}

afterEach(async () => {
  for (const client of clients.splice(0)) await client.dispose();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function pidState(pid: number): string {
  try {
    process.kill(pid, 0);
    return "alive";
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "code" in error) return String(error.code);
    return "unknown-error";
  }
}

function readRpcLog(path: string): readonly string[] {
  if (!existsSync(path)) return [];
  const text = readFileSync(path, "utf8").trim();
  if (text === "") return [];
  return text.split("\n").flatMap((line) => {
    const parsed: unknown = JSON.parse(line);
    if (!isRecord(parsed) || typeof parsed["method"] !== "string") return [];
    return [parsed["method"]];
  });
}

const FAKE_SPAN_IDS = ["docs/demo.md#0", "docs/demo.md#1", "docs/demo.md#2"] as const;

interface FakeSpec {
  readonly log: string;
  readonly onInit: "ok" | "modelUnavailable";
  readonly onLateChunk: "respond" | "hang" | "noisyCrash";
  readonly ignoreSigterm: boolean;
  readonly keepAlive: boolean;
  readonly exitOnShutdown: boolean;
  readonly sigtermMarker: string;
  readonly spans: readonly string[];
  readonly nullAt: number;
}

// Static fake NDJSON worker driven by a JSON spec on argv[2]; runs under the Bun binary.
const FAKE_WORKER_SOURCE = `
const spec = JSON.parse(process.argv[2] ?? "{}");
const { appendFileSync } = require("node:fs");
const log = (entry) => appendFileSync(spec.log, JSON.stringify(entry) + "\\n");
log({ event: "started" });
if (spec.ignoreSigterm) process.on("SIGTERM", () => { log({ event: "sigterm-ignored" }); appendFileSync(spec.sigtermMarker, "SIGTERM_RECEIVED\\n"); });
if (spec.keepAlive) setInterval(() => {}, 10000);
const dec = new TextDecoder();
let buf = "";
const reply = (id, payload) => Bun.write(Bun.stdout, JSON.stringify({ jsonrpc: "2.0", id, ...payload }) + "\\n");
for await (const chunk of Bun.stdin.stream()) {
  buf += dec.decode(chunk, { stream: true });
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (line.trim() === "") continue;
    const req = JSON.parse(line);
    log({ method: req.method });
    if (req.method === "init") {
      if (spec.onInit === "modelUnavailable") {
        await reply(req.id, { error: { code: -32000, message: "model files are missing", data: { reason: "MODEL_UNAVAILABLE" } } });
        continue;
      }
      await reply(req.id, { result: { protocol: 1, model: "fake-model", resolved_device: "cpu", dims: 2, max_position_embeddings: 8, effective_window: 8 } });
    } else if (req.method === "probe.lateChunk") {
      if (spec.onLateChunk === "hang") continue;
      if (spec.onLateChunk === "noisyCrash") {
        let noise = "";
        for (let k = 0; k < 400; k++) noise += "noise line " + k + " padded so the stderr stream grows past eight kilobytes\\n";
        await Bun.write(Bun.stderr, noise + "TAIL_MARKER\\n");
        process.exit(1);
      }
      const outs = spec.spans.map((sid, idx) => ({
        span_id: sid,
        window: 0,
        token_range: [0, 3],
        token_count: 3,
        embedding: spec.nullAt === idx ? null : [idx * 0.25, 1 - idx * 0.25],
      }));
      await reply(req.id, { result: { uri: req.params.uri, dims: 2, windows: 1, total_tokens: 9, spans: outs } });
    } else if (req.method === "shutdown") {
      await reply(req.id, { result: {} });
      if (spec.exitOnShutdown !== false) process.exit(0);
    }
  }
}
`;

interface ClientOverrides {
  readonly onInit?: FakeSpec["onInit"];
  readonly onLateChunk?: FakeSpec["onLateChunk"];
  readonly ignoreSigterm?: boolean;
  readonly logName?: string;
  readonly embeddingCache?: Map<string, CachedDocEmbeddings>;
  readonly requestTimeoutMs?: number;
  readonly initTimeoutMs?: number;
}

function makeFakeWorker(dir: string, overrides: ClientOverrides): string {
  const scriptPath = join(dir, "fake_worker.ts");
  writeFileSync(scriptPath, FAKE_WORKER_SOURCE);
  const spec: FakeSpec = {
    log: join(dir, overrides.logName ?? "rpc.log"),
    onInit: overrides.onInit ?? "ok",
    onLateChunk: overrides.onLateChunk ?? "respond",
    ignoreSigterm: overrides.ignoreSigterm ?? false,
    keepAlive: overrides.ignoreSigterm ?? false,
    exitOnShutdown: !(overrides.ignoreSigterm ?? false),
    sigtermMarker: join(dir, "sigterm.marker"),
    spans: [...FAKE_SPAN_IDS],
    nullAt: 2,
  };
  return JSON.stringify(spec);
}

function makeClient(dir: string, overrides: ClientOverrides = {}): LateChunkingWorkerClient {
  const specJson = makeFakeWorker(dir, overrides);
  return track(
    new LateChunkingWorkerClient({
      pythonPath: process.execPath,
      spawnArgs: [join(dir, "fake_worker.ts"), specJson],
      model: "fake-model",
      initTimeoutMs: overrides.initTimeoutMs ?? 5000,
      requestTimeoutMs: overrides.requestTimeoutMs ?? 5000,
      ...(overrides.embeddingCache !== undefined ? { embeddingCache: overrides.embeddingCache } : {}),
    }),
  );
}

function makeDocRequest(digest = "digest-a", granularity: LateChunkRequest["granularity"] = "auto"): LateChunkRequest {
  const spans: SpanRecord[] = FAKE_SPAN_IDS.map((spanId, index) => ({
    spanId,
    uri: "docs/demo.md",
    lineStart: index + 1,
    lineEnd: index + 1,
    cpStart: index * 5,
    cpEnd: index * 5 + 5,
  }));
  return { uri: "docs/demo.md", digest, text: "alpha beta gamma delta", granularity, spans };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("LateChunkingWorkerClient lifecycle", () => {
  test("constructor spawns nothing; the first encode call spawns lazily", async () => {
    const dir = makeTempDir();
    const logPath = join(dir, "rpc.log");
    const client = makeClient(dir);
    expect(existsSync(logPath)).toBe(false);
    await client.lateChunk(makeDocRequest());
    expect(existsSync(logPath)).toBe(true);
  });

  test("init, lateChunk, digest cache hit, and dispose leave zero zombie with exit 0", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir);
    const first = await client.lateChunk(makeDocRequest());
    const pid = client.pid;
    expect(typeof pid).toBe("number");
    const second = await client.lateChunk(makeDocRequest());
    expect(second).toBe(first);
    expect(second.spans.length).toBe(3);
    expect(second.vectors).toEqual([[0, 1], [0.25, 0.75], null]);
    await client.dispose();
    expect(client.exitCode).toBe(0);
    if (pid === undefined) throw new Error("worker pid was never captured");
    expect(pidState(pid)).toBe("ESRCH");
    expect(readRpcLog(join(dir, "rpc.log"))).toEqual(["init", "probe.lateChunk", "shutdown"]);
  });

  test("cache key distinguishes digest and granularity", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir);
    const auto = await client.lateChunk(makeDocRequest("digest-a", "auto"));
    const otherDigest = await client.lateChunk(makeDocRequest("digest-b", "auto"));
    const otherGranularity = await client.lateChunk(makeDocRequest("digest-a", "line"));
    const repeat = await client.lateChunk(makeDocRequest("digest-a", "auto"));
    expect(otherDigest).not.toBe(auto);
    expect(otherGranularity).not.toBe(auto);
    expect(repeat).toBe(auto);
    await client.dispose();
    expect(readRpcLog(join(dir, "rpc.log"))).toEqual([
      "init",
      "probe.lateChunk",
      "probe.lateChunk",
      "probe.lateChunk",
      "shutdown",
    ]);
  });

  test("external embeddingCache shared across two clients avoids redundant RPCs", async () => {
    const dir = makeTempDir();
    const shared = new Map<string, CachedDocEmbeddings>();
    const clientA = makeClient(dir, { embeddingCache: shared, logName: "a.log" });
    const clientB = makeClient(dir, { embeddingCache: shared, logName: "b.log" });
    const fromA = await clientA.lateChunk(makeDocRequest());
    const fromB = await clientB.lateChunk(makeDocRequest());
    expect(fromB).toBe(fromA);
    expect(clientB.pid).toBeUndefined();
    await clientA.dispose();
    await clientB.dispose();
    expect(readRpcLog(join(dir, "a.log"))).toEqual(["init", "probe.lateChunk", "shutdown"]);
    expect(readRpcLog(join(dir, "b.log"))).toEqual([]);
    expect(shared.size).toBe(1);
  });
});

describe("LateChunkingWorkerClient failures", () => {
  test("missing python binary rejects with SidecarUnavailableError and no unhandled rejection", async () => {
    const client = track(
      new LateChunkingWorkerClient({
        pythonPath: "/nonexistent/python-bin",
        initTimeoutMs: 1000,
        requestTimeoutMs: 1000,
      }),
    );
    const error = await rejectionOf(client.lateChunk(makeDocRequest()));
    expect(error).toBeInstanceOf(SidecarUnavailableError);
    if (error instanceof SidecarUnavailableError) expect(error.reason).toBe("MODEL_UNAVAILABLE");
    await client.dispose();
  });

  test("MODEL_UNAVAILABLE error response from the worker rejects as SidecarUnavailableError", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir, { onInit: "modelUnavailable" });
    const error = await rejectionOf(client.lateChunk(makeDocRequest()));
    expect(error).toBeInstanceOf(SidecarUnavailableError);
    if (error instanceof SidecarUnavailableError) expect(error.reason).toBe("MODEL_UNAVAILABLE");
    await client.dispose();
  });

  test("hanging probe.lateChunk hits requestTimeoutMs and kills the child cleanly", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir, { onLateChunk: "hang", requestTimeoutMs: 50 });
    await client.ensureReady();
    const pid = client.pid;
    if (pid === undefined) throw new Error("worker pid missing after ensureReady");
    const error = await rejectionOf(client.lateChunk(makeDocRequest()));
    expect(error).toBeInstanceOf(SidecarRuntimeError);
    expect(pidState(pid)).toBe("ESRCH");
    await client.dispose();
  });

  test("SIGTERM-ignoring worker is escalated to SIGKILL during dispose with zero leaked pid", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir, { ignoreSigterm: true });
    await client.lateChunk(makeDocRequest());
    const pid = client.pid;
    if (pid === undefined) throw new Error("worker pid missing after lateChunk");
    await client.dispose();
    const markerPath = join(dir, "sigterm.marker");
    expect(existsSync(markerPath)).toBe(true);
    expect(readFileSync(markerPath, "utf8")).toBe("SIGTERM_RECEIVED\n");
    expect(client.exitCode).not.toBe(0);
    expect(pidState(pid)).toBe("ESRCH");
    expect(readRpcLog(join(dir, "rpc.log"))).toEqual(["init", "probe.lateChunk", "shutdown"]);
  });

  test("noisy stderr over 8KB drains without deadlock and its tail surfaces in the runtime error", async () => {
    const dir = makeTempDir();
    const client = makeClient(dir, { onLateChunk: "noisyCrash" });
    await client.ensureReady();
    const pid = client.pid;
    if (pid === undefined) throw new Error("worker pid missing after ensureReady");
    const error = await rejectionOf(client.lateChunk(makeDocRequest()));
    expect(error).toBeInstanceOf(SidecarRuntimeError);
    if (error instanceof SidecarRuntimeError) expect(error.message.includes("TAIL_MARKER")).toBe(true);
    expect(pidState(pid)).toBe("ESRCH");
    await client.dispose();
  });
});
