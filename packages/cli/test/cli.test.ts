import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const CLI_ENTRY = join(import.meta.dir, "..", "src", "index.ts");
const CORPUS_ROOT = process.env["AGENT_REACTOR_ROOT"] ?? "/Users/lion/agent-reactor";
const BENCH_PYTHON = process.env["REACTOR_PYTHON"] ?? "/Users/lion/isa407-nlp/.venv/bin/python";
const BENCH_MODEL = process.env["REACTOR_MODEL"] ?? "jinaai/jina-embeddings-v3";
const GOVERNED = "---\nreactor: true\nid: a\n---\n\n# A\n";
const GOVERNED_BROKEN = "---\nreactor: true\nid: b\ndepends_on: [missing.md]\n---\n\n# B\n";

let currentDir: string | undefined;

function makeFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "reactor-cli-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  currentDir = dir;
  return dir;
}

afterEach(() => {
  if (currentDir !== undefined) {
    rmSync(currentDir, { recursive: true, force: true });
    currentDir = undefined;
  }
});

interface CliRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function gitRun(dir: string, args: readonly string[]): Promise<void> {
  const proc = Bun.spawn(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const [, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
}

async function gitCommit(dir: string, message: string): Promise<void> {
  await gitRun(dir, ["add", "."]);
  await gitRun(dir, ["commit", "-m", message]);
}

async function makeGitFixture(files: Record<string, string>): Promise<string> {
  const dir = makeFixture(files);
  await gitRun(dir, ["init"]);
  await gitRun(dir, ["config", "user.email", "test@reactor.local"]);
  await gitRun(dir, ["config", "user.name", "Reactor CLI Test"]);
  await gitCommit(dir, "fixture");
  return dir;
}

async function runCli(args: readonly string[], env?: Record<string, string>): Promise<CliRun> {
  const proc = Bun.spawn(["bun", CLI_ENTRY, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

test("check on a clean fixture exits 0 with exact nodes, edges, and zero diagnostics", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stdout, stderr } = await runCli(["check", "--root", root, "--format", "json"]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  const result = JSON.parse(stdout) as { nodes: { uri: string; kind: string }[]; edges: unknown[]; diagnostics: unknown[] };
  expect(result.nodes.map((node) => node.uri)).toEqual(["docs/a.md"]);
  expect(result.nodes.map((node) => node.kind)).toEqual(["doc"]);
  expect(result.edges).toEqual([]);
  expect(result.diagnostics).toEqual([]);
});

test("broken link reminds by default (exit 0) and --strict turns it into exit 1", async () => {
  const root = makeFixture({ "b.md": GOVERNED_BROKEN });
  const lenient = await runCli(["check", "--root", root]);
  expect(lenient.exitCode).toBe(0);
  expect(lenient.stdout).toContain("graph/broken-link");
  const strict = await runCli(["check", "--root", root, "--strict"]);
  expect(strict.exitCode).toBe(1);
  expect(strict.stdout).toContain("graph/broken-link");
});

test("unknown flag fails fast with a non-zero exit code", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--bogus"]);
  expect(exitCode).not.toBe(0);
  expect(stderr).toContain("unknown flag: --bogus");
});

test("--source git --rev HEAD reads the committed snapshot and renders json", async () => {
  const root = await makeGitFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stdout, stderr } = await runCli(["check", "--root", root, "--source", "git", "--rev", "HEAD", "--format", "json"]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  const result = JSON.parse(stdout) as { nodes: { uri: string; digest: string }[] };
  expect(result.nodes.map((node) => node.uri)).toEqual(["docs/a.md"]);
  expect(result.nodes[0]?.digest).toMatch(/^[0-9a-f]{40}$/);
});

test("--up-to snapshot emits raw snapshot nodes before any filtering", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED, "plain.md": "# raw\n" });
  const { exitCode, stdout } = await runCli(["check", "--root", root, "--up-to", "snapshot", "--format", "json"]);
  expect(exitCode).toBe(0);
  const result = JSON.parse(stdout) as { nodes: { uri: string }[]; diagnostics: unknown[] };
  expect(result.nodes.map((node) => node.uri)).toEqual(["docs/a.md", "plain.md"]);
  expect(result.diagnostics).toEqual([]);
});

test("git-only flag with --source fs fails fast", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--source", "fs", "--rev", "HEAD"]);
  expect(exitCode).not.toBe(0);
  expect(stderr).toContain("--rev is only valid with --source git");
});

test("--rev and --target together fail fast", async () => {
  const root = await makeGitFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--source", "git", "--target", "staged", "--rev", "HEAD"]);
  expect(exitCode).not.toBe(0);
  expect(stderr).toContain("mutually exclusive");
});

test("--history rejects non-positive-integer values", async () => {
  const root = await makeGitFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--source", "git", "--history", "abc"]);
  expect(exitCode).not.toBe(0);
  expect(stderr).toContain("--history requires a positive integer");
});

interface CliJson {
  nodes: { uri: string; kind: string }[];
  edges: { kind: string }[];
  diagnostics: { code: string; level: string }[];
}

function kindOf(result: CliJson, uri: string): string | undefined {
  return result.nodes.find((node) => node.uri === uri)?.kind;
}

async function runJsonCli(args: readonly string[]): Promise<{ exitCode: number; stderr: string; result: CliJson }> {
  const run = await runCli(args);
  return { exitCode: run.exitCode, stderr: run.stderr, result: JSON.parse(run.stdout) as CliJson };
}

const INTERNAL_ID_PATTERN = /\b[DRQPSIC]-[0-9]{2}\b|CASE-01|v1\.2-demo-freeze/;
const SPEC_CO_CHANGE = "---\nreactor: true\nid: spec-a\nanchors:\n  - path: src/lib.rs\n    co_change: true\n---\n\n# Spec A\n";
const SPEC_PLAIN_ANCHOR = "---\nreactor: true\nid: spec-b\nanchors: [src/util.rs]\n---\n\n# Spec B\n";
const SPEC_BACKTICK = "---\nreactor: true\nid: spec-c\n---\n\nWatch `src/lib.rs` closely.\n";
const LIB_V1 = "pub fn lib() -> u32 { 1 }\n";
const LIB_V2 = "pub fn lib() -> u32 { 2 }\n";
const UTIL_V1 = "pub fn util() -> u32 { 1 }\n";
const UTIL_V2 = "pub fn util() -> u32 { 2 }\n";
const PROBE_DOC_A = "---\nreactor: true\nid: a\ndepends_on: [c.md]\n---\n\n# A\n\nshared prose for embeddings\n";
const PROBE_DOC_B = "---\nreactor: true\nid: b\ndepends_on: [c.md]\n---\n\n# B\n\nshared prose for embeddings\n";
const PROBE_DOC_C = "---\nreactor: true\nid: c\n---\n\n# C\n\nbasis document\n";

const FAKE_PYTHON = [
  "#!/usr/bin/env python3",
  "import json, os, sys",
  "",
  "def respond(req):",
  "    rid = req.get(\"id\")",
  "    method = req.get(\"method\")",
  "    params = req.get(\"params\", {}) or {}",
  "    if method in (\"init\", \"initialize\"):",
  "        log = os.environ.get(\"FAKE_INIT_LOG\")",
  "        if log:",
  "            with open(log, \"a\") as handle:",
  "                handle.write(json.dumps({\"model\": params.get(\"model\")}) + \"\\n\")",
  "        return {\"jsonrpc\": \"2.0\", \"id\": rid, \"result\": {\"protocol\": 1, \"model\": params.get(\"model\"), \"resolved_device\": \"cpu\", \"dims\": 4, \"max_position_embeddings\": 8192, \"effective_window\": 2048}}",
  "    if method == \"probe.lateChunk\":",
  "        spans = [{\"span_id\": s.get(\"span_id\"), \"window\": 0, \"token_range\": [0, 1], \"token_count\": 1, \"embedding\": [0.5, 0.5, 0.5, 0.5]} for s in params.get(\"spans\", [])]",
  "        return {\"jsonrpc\": \"2.0\", \"id\": rid, \"result\": {\"uri\": params.get(\"uri\"), \"dims\": 4, \"windows\": 1, \"total_tokens\": len(spans), \"spans\": spans}}",
  "    if method == \"shutdown\":",
  "        return {\"jsonrpc\": \"2.0\", \"id\": rid, \"result\": {\"ok\": True}}",
  "    return {\"jsonrpc\": \"2.0\", \"id\": rid, \"error\": {\"code\": -32601, \"message\": \"unknown method\"}}",
  "",
  "for line in sys.stdin:",
  "    line = line.strip()",
  "    if not line:",
  "        continue",
  "    try:",
  "        req = json.loads(line)",
  "    except json.JSONDecodeError:",
  "        continue",
  "    sys.stdout.write(json.dumps(respond(req)) + \"\\n\")",
  "    sys.stdout.flush()",
  "",
].join("\n");

async function makeFreshnessFixture(extra: Record<string, string>): Promise<string> {
  const root = await makeGitFixture({
    "spec-a.md": SPEC_CO_CHANGE,
    "spec-b.md": SPEC_PLAIN_ANCHOR,
    "src/lib.rs": LIB_V1,
    "src/util.rs": UTIL_V1,
    ...extra,
  });
  writeFileSync(join(root, "src/lib.rs"), LIB_V2);
  writeFileSync(join(root, "src/util.rs"), UTIL_V2);
  await gitCommit(root, "touch state files");
  return root;
}

test("--doc-ext accumulates across repeats and normalizes a bare extension", async () => {
  const root = makeFixture({ "notes.rst": "# N\n", "guide.txt": "# G\n" });
  const { exitCode, stderr, result } = await runJsonCli([
    "check", "--root", root, "--doc-ext", ".rst", "--doc-ext", "txt", "--up-to", "snapshot", "--format", "json",
  ]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  expect(kindOf(result, "notes.rst")).toBe("doc");
  expect(kindOf(result, "guide.txt")).toBe("doc");
});

test("--freshness emits co-change-missing error and stale-doc warn, --strict exits 1", async () => {
  const root = await makeFreshnessFixture({});
  const lenient = await runJsonCli([
    "check", "--root", root, "--source", "git", "--include-state", "--base", "HEAD~1", "--freshness", "--format", "json",
  ]);
  expect(lenient.exitCode).toBe(0);
  expect(lenient.result.diagnostics.some((d) => d.code === "state/co-change-missing" && d.level === "error")).toBe(true);
  expect(lenient.result.diagnostics.some((d) => d.code === "state/stale-doc" && d.level === "warn")).toBe(true);
  const strict = await runCli([
    "check", "--root", root, "--source", "git", "--include-state", "--base", "HEAD~1", "--freshness", "--strict",
  ]);
  expect(strict.exitCode).toBe(1);
});

test("--freshness without --include-state warns state-nodes-missing and stays exit 0 under --strict", async () => {
  const root = await makeFreshnessFixture({});
  const run = await runJsonCli([
    "check", "--root", root, "--source", "git", "--base", "HEAD~1", "--freshness", "--strict", "--format", "json",
  ]);
  expect(run.exitCode).toBe(0);
  expect(run.result.diagnostics.some((d) => d.code === "state/state-nodes-missing" && d.level === "warn")).toBe(true);
});

test("--freshness --match-backticks enables backtick state mentions", async () => {
  const backtickRoot = await makeGitFixture({ "spec-c.md": SPEC_BACKTICK, "src/lib.rs": LIB_V1 });
  writeFileSync(join(backtickRoot, "src/lib.rs"), LIB_V2);
  await gitCommit(backtickRoot, "touch state");
  const args = ["check", "--root", backtickRoot, "--source", "git", "--include-state", "--base", "HEAD~1", "--freshness", "--format", "json"];
  const without = await runJsonCli(args);
  expect(without.result.diagnostics.some((d) => d.code === "state/mentioned-state-changed")).toBe(false);
  const withFlag = await runJsonCli([...args, "--match-backticks"]);
  expect(withFlag.exitCode).toBe(0);
  expect(withFlag.result.diagnostics.some((d) => d.code === "state/mentioned-state-changed" && d.level === "info")).toBe(true);
});

test("--probe late-chunking runs the lazy-imported plugin via a fake worker and disposes it", async () => {
  const root = makeFixture({ "a.md": PROBE_DOC_A, "b.md": PROBE_DOC_B, "c.md": PROBE_DOC_C });
  const fakePython = join(root, "fake-python");
  writeFileSync(fakePython, FAKE_PYTHON);
  chmodSync(fakePython, 0o755);
  const initLog = join(root, "init-log.jsonl");
  const run = await runCli(
    ["check", "--root", root, "--probe", "late-chunking", "--python", fakePython, "--model", "fake/tiny-model", "--format", "json"],
    { FAKE_INIT_LOG: initLog },
  );
  expect(run.stderr).toBe("");
  expect(run.exitCode).toBe(0);
  const result = JSON.parse(run.stdout) as CliJson;
  expect(result.diagnostics.some((d) => d.code === "late-chunking/unlinked-coupling")).toBe(true);
  expect(result.diagnostics.every((d) => d.level !== "error")).toBe(true);
  const initLines = readFileSync(initLog, "utf8").trim().split("\n");
  expect(initLines).toHaveLength(1);
  expect((JSON.parse(initLines[0] ?? "{}") as { model?: string }).model).toBe("fake/tiny-model");
  const zombie = Bun.spawn(["pgrep", "-f", "fake-python"], { stdout: "pipe", stderr: "pipe" });
  const [zombieOut] = await Promise.all([new Response(zombie.stdout).text(), zombie.exited]);
  expect(zombieOut.trim()).toBe("");
});

test("--probe late-chunking with missing python degrades to an info diagnostic and exit 0 under --strict", async () => {
  const root = makeFixture({ "a.md": PROBE_DOC_A, "b.md": PROBE_DOC_B, "c.md": PROBE_DOC_C });
  const run = await runJsonCli([
    "check", "--root", root, "--probe", "late-chunking", "--python", "/nonexistent/python", "--strict", "--format", "json",
  ]);
  expect(run.exitCode).toBe(0);
  const unavailable = run.result.diagnostics.find((d) => d.code === "late-chunking/unavailable");
  expect(unavailable?.level).toBe("info");
});

test("--probe with an unknown probe name fails fast without internal ids", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--probe", "unknown-probe"]);
  expect(exitCode).toBe(1);
  expect(stderr).toContain("unknown probe");
  expect(stderr).not.toMatch(INTERNAL_ID_PATTERN);
});

test.each([
  { flag: "--python", value: "/tmp/fake-python" },
  { flag: "--model", value: "foo/bar" },
  { flag: "--orphan-boost", value: "1.0" },
  { flag: "--ancestor-penalty", value: "0.35" },
])("$flag without --probe late-chunking fails fast", async ({ flag, value }) => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, flag, value]);
  expect(exitCode).toBe(1);
  expect(stderr).toContain("requires --probe late-chunking");
});

test.each([
  { flag: "--orphan-boost", value: "0" },
  { flag: "--orphan-boost", value: "-1" },
  { flag: "--orphan-boost", value: "abc" },
  { flag: "--ancestor-penalty", value: "-0.1" },
  { flag: "--ancestor-penalty", value: "1.5" },
])("invalid $flag $value fails fast", async ({ flag, value }) => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--probe", "late-chunking", flag, value]);
  expect(exitCode).toBe(1);
  expect(stderr).toContain(flag);
  expect(stderr).not.toMatch(INTERNAL_ID_PATTERN);
});

test("--match-backticks without --freshness fails fast", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--match-backticks"]);
  expect(exitCode).toBe(1);
  expect(stderr).toContain("--match-backticks requires --freshness");
});

test.skipIf(!existsSync(CORPUS_ROOT))(
  "default fast-track check on the governed repo stays zero-ML with exact graph shape",
  async () => {
    const run = await runJsonCli(["check", "--root", CORPUS_ROOT, "--source", "git", "--strict", "--format", "json"]);
    expect(run.exitCode).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.result.nodes).toHaveLength(47);
    expect(run.result.edges).toHaveLength(205);
    expect(run.result.diagnostics).toEqual([]);
  },
);

test.skipIf(process.env["REACTOR_RUN_MODEL_BENCH"] !== "1" || !existsSync(CORPUS_ROOT) || !existsSync(BENCH_PYTHON))(
  "gated model-bench smoke: probe late-chunking with the real worker on the governed repo",
  async () => {
    const run = await runJsonCli([
      "check", "--root", CORPUS_ROOT, "--source", "git", "--probe", "late-chunking",
      "--python", BENCH_PYTHON, "--model", BENCH_MODEL, "--format", "json", "--strict",
    ]);
    expect(run.exitCode).toBe(0);
    expect(run.result.diagnostics.every((d) => d.level !== "error")).toBe(true);
    const zombie = Bun.spawn(["pgrep", "-f", "late_chunking"], { stdout: "pipe", stderr: "pipe" });
    const [zombieOut] = await Promise.all([new Response(zombie.stdout).text(), zombie.exited]);
    expect(zombieOut.trim()).toBe("");
  },
  120_000,
);
