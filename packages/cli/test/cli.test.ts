import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cleanupTempDirs,
  makeFixture,
  makeGitFixture,
  objArray,
  parseJsonObj,
  runCli,
  writeExecutable,
} from "./e2e-helpers";

const CORPUS_ROOT = process.env["AGENT_REACTOR_ROOT"] ?? "/Users/lion/agent-reactor";
const BENCH_PYTHON = process.env["REACTOR_PYTHON"] ?? "/Users/lion/isa407-nlp/.venv/bin/python";
const BENCH_MODEL = process.env["REACTOR_MODEL"] ?? "jinaai/jina-embeddings-v3";
const INTERNAL_ID_PATTERN = /\b[DRQPSIC]-[0-9]{2}\b|CASE-01|v1\.2-demo-freeze/;

const GOVERNED = "---\nreactor: true\nphase: exploring\n---\n\n# A\n";
const GOVERNED_BROKEN = "---\nreactor: true\nphase: exploring\n---\n\n# B\n\nNeeds [basis:: [[missing]]]. ^b1\n";
const PROBE_DOC_A = "---\nreactor: true\nphase: exploring\n---\n\n# A\n\nBased on [basis:: [[c.md]]]. ^a1\nshared prose for embeddings\n";
const PROBE_DOC_B = "---\nreactor: true\nphase: exploring\n---\n\n# B\n\nBased on [basis:: [[c.md]]]. ^b1\nshared prose for embeddings\n";
const PROBE_DOC_C = "---\nreactor: true\nphase: exploring\n---\n\n# C\n\nbasis document\n";

const FAKE_PYTHON = [
  "#!/usr/bin/env python3",
  "import json, os, sys",
  "def respond(req):",
  "    rid, method, params = req.get('id'), req.get('method'), req.get('params', {}) or {}",
  "    if method in ('init', 'initialize'):",
  "        log = os.environ.get('FAKE_INIT_LOG')",
  "        if log:",
  "            with open(log, 'a') as h:",
  "                h.write(json.dumps({'model': params.get('model')}) + '\\n')",
  "        return {'jsonrpc': '2.0', 'id': rid, 'result': {'protocol': 1, 'model': params.get('model'), 'resolved_device': 'cpu', 'dims': 4, 'max_position_embeddings': 8192, 'effective_window': 2048}}",
  "    if method == 'probe.lateChunk':",
  "        spans = [{'span_id': s.get('span_id'), 'window': 0, 'token_range': [0, 1], 'token_count': 1, 'embedding': [0.5, 0.5, 0.5, 0.5]} for s in params.get('spans', [])]",
  "        return {'jsonrpc': '2.0', 'id': rid, 'result': {'uri': params.get('uri'), 'dims': 4, 'windows': 1, 'total_tokens': len(spans), 'spans': spans}}",
  "    if method == 'shutdown':",
  "        return {'jsonrpc': '2.0', 'id': rid, 'result': {'ok': True}}",
  "    return {'jsonrpc': '2.0', 'id': rid, 'error': {'code': -32601, 'message': 'unknown method'}}",
  "for line in sys.stdin:",
  "    line = line.strip()",
  "    if line:",
  "        sys.stdout.write(json.dumps(respond(json.loads(line))) + '\\n')",
  "        sys.stdout.flush()",
].join("\n") + "\n";

afterEach(cleanupTempDirs);

test("check on a clean fixture exits 0 with M1 check payload", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stdout, stderr } = await runCli(["check", "--root", root, "--format", "json"]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  const res = parseJsonObj(stdout);
  expect(res["command"]).toBe("check");
  expect(res["ok"]).toBe(true);
  expect(res["nodes"]).toBe(1);
  expect(res["edges"]).toBe(0);
  expect(res["errors"]).toBe(0);
  expect(res["diagnostics"]).toEqual([]);
});

test("broken link reminds in-flight (exit 0) and --strict turns it into exit 1", async () => {
  const root = makeFixture({ "b.md": GOVERNED_BROKEN });
  const lenient = await runCli(["check", "--root", root]);
  expect(lenient.exitCode).toBe(0);
  expect(lenient.stdout).toContain("graph/broken-link");
  const strict = await runCli(["check", "--root", root, "--strict"]);
  expect(strict.exitCode).toBe(1);
  expect(strict.stdout).toContain("graph/broken-link");
});

test.each(["--bogus", "--freshness", "--match-backticks", "--pep-headers"])("unknown or retired flag %s exits 2", async (flag) => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, flag]);
  expect(exitCode).toBe(2);
  expect(stderr).toContain(`unknown flag: ${flag}`);
});

test.each([
  { argv: ["--help"] },
  { argv: ["-h"] },
  { argv: ["--help", "check"] },
  { argv: ["inspect", "--help"] },
  { argv: ["sync", "--help"] },
  { argv: ["init", "--help"] },
])(
  "help flag $argv exits 0 and prints 5-command usage",
  async ({ argv }) => {
    const { exitCode, stdout, stderr } = await runCli(argv);
    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    for (const cmd of ["init", "status", "inspect", "check", "sync"]) expect(stdout).toContain(cmd);
  },
);

test("--source git --rev HEAD reads committed snapshot and renders 16-hex digests", async () => {
  const root = await makeGitFixture({ "docs/a.md": GOVERNED });
  const snap = await runCli(["check", "--root", root, "--source", "git", "--rev", "HEAD", "--up-to", "snapshot", "--format", "json"]);
  expect(snap.stderr).toBe("");
  expect(snap.exitCode).toBe(0);
  const nodes = objArray(parseJsonObj(snap.stdout)["nodes"]);
  expect(nodes.map((n) => n["uri"])).toEqual(["docs/a.md"]);
  expect(String(nodes[0]?.["digest"])).toMatch(/^[0-9a-f]{16}$/);
});

test("--up-to snapshot emits raw snapshot nodes before filtering", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED, "plain.md": "# raw\n" });
  const { exitCode, stdout } = await runCli(["check", "--root", root, "--up-to", "snapshot", "--format", "json"]);
  expect(exitCode).toBe(0);
  const res = parseJsonObj(stdout);
  expect(objArray(res["nodes"]).map((n) => n["uri"])).toEqual(["docs/a.md", "plain.md"]);
  expect(res["diagnostics"]).toEqual([]);
});

test("invalid git flag combinations exit 2", async () => {
  const fsRoot = makeFixture({ "docs/a.md": GOVERNED });
  const fsRev = await runCli(["check", "--root", fsRoot, "--source", "fs", "--rev", "HEAD"]);
  expect(fsRev.exitCode).toBe(2);
  expect(fsRev.stderr).toContain("--rev is only valid with --source git");

  const gitRoot = await makeGitFixture({ "docs/a.md": GOVERNED });
  const conflict = await runCli(["check", "--root", gitRoot, "--source", "git", "--target", "staged", "--rev", "HEAD"]);
  expect(conflict.exitCode).toBe(2);
  expect(conflict.stderr).toContain("mutually exclusive");

  const badHistory = await runCli(["check", "--root", gitRoot, "--source", "git", "--history", "abc"]);
  expect(badHistory.exitCode).toBe(2);
  expect(badHistory.stderr).toContain("--history requires a positive integer");
});

test("--doc-ext accumulates across repeats and normalizes bare extension", async () => {
  const root = makeFixture({ "notes.rst": "# N\n", "guide.txt": "# G\n" });
  const { exitCode, stderr, stdout } = await runCli([
    "check", "--root", root, "--doc-ext", ".rst", "--doc-ext", "txt", "--up-to", "snapshot", "--format", "json",
  ]);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  const nodes = objArray(parseJsonObj(stdout)["nodes"]);
  expect(nodes.find((n) => n["uri"] === "notes.rst")?.["kind"]).toBe("doc");
  expect(nodes.find((n) => n["uri"] === "guide.txt")?.["kind"]).toBe("doc");
});

test("--no-whitelist and --mode glob keep unmarked markdown nodes", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED, "plain.md": "# Raw\n", "notes/x.md": "# Note\n" });
  const noWl = await runCli(["check", "--root", root, "--no-whitelist", "--up-to", "filter", "--format", "json"]);
  expect(noWl.exitCode).toBe(0);
  expect(objArray(parseJsonObj(noWl.stdout)["nodes"]).map((n) => n["uri"])).toEqual(["docs/a.md", "notes/x.md", "plain.md"]);
  const globbed = await runCli(["check", "--root", root, "--mode", "glob", "--glob", "notes/*.md", "--up-to", "filter", "--format", "json"]);
  expect(globbed.exitCode).toBe(0);
  expect(objArray(parseJsonObj(globbed.stdout)["nodes"]).map((n) => n["uri"])).toEqual(["notes/x.md"]);
});

test("--probe late-chunking runs lazy-imported plugin via fake worker and disposes cleanly", async () => {
  const root = makeFixture({ "a.md": PROBE_DOC_A, "b.md": PROBE_DOC_B, "c.md": PROBE_DOC_C });
  const fakePython = join(root, "fake-python");
  writeExecutable(fakePython, FAKE_PYTHON);
  const initLog = join(root, "init-log.jsonl");
  const run = await runCli(
    ["check", "--root", root, "--probe", "late-chunking", "--python", fakePython, "--model", "fake/tiny-model", "--format", "json"],
    { FAKE_INIT_LOG: initLog },
  );
  expect(run.stderr).toBe("");
  expect(run.exitCode).toBe(0);
  const diags = objArray(parseJsonObj(run.stdout)["diagnostics"]);
  expect(diags.some((d) => d["code"] === "late-chunking/unlinked-coupling")).toBe(true);
  expect(diags.every((d) => d["level"] !== "error")).toBe(true);
  const initLines = readFileSync(initLog, "utf8").trim().split("\n");
  expect(initLines).toHaveLength(1);
  expect(parseJsonObj(initLines[0] ?? "{}")["model"]).toBe("fake/tiny-model");
  const zombie = Bun.spawn(["pgrep", "-f", "fake-python"], { stdout: "pipe", stderr: "pipe" });
  const [zombieOut] = await Promise.all([new Response(zombie.stdout).text(), zombie.exited]);
  expect(zombieOut.trim()).toBe("");
});

test("--probe late-chunking with missing python degrades to info diagnostic and exit 0 under --strict", async () => {
  const root = makeFixture({ "a.md": PROBE_DOC_A, "b.md": PROBE_DOC_B, "c.md": PROBE_DOC_C });
  const run = await runCli([
    "check", "--root", root, "--probe", "late-chunking", "--python", "/nonexistent/python", "--strict", "--format", "json",
  ]);
  expect(run.exitCode).toBe(0);
  const unavailable = objArray(parseJsonObj(run.stdout)["diagnostics"]).find((d) => d["code"] === "late-chunking/unavailable");
  expect(unavailable?.["level"]).toBe("info");
});

test("--probe with an unknown probe name fails with exit 2 and no internal ids", async () => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--probe", "unknown-probe"]);
  expect(exitCode).toBe(2);
  expect(stderr).toContain("unknown probe");
  expect(stderr).not.toMatch(INTERNAL_ID_PATTERN);
});

test.each([
  { flag: "--python", value: "/tmp/fake-python" },
  { flag: "--model", value: "foo/bar" },
  { flag: "--orphan-boost", value: "1.0" },
  { flag: "--ancestor-penalty", value: "0.35" },
])("$flag without --probe late-chunking exits 2", async ({ flag, value }) => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, flag, value]);
  expect(exitCode).toBe(2);
  expect(stderr).toContain("requires --probe late-chunking");
});

test.each([
  { flag: "--orphan-boost", value: "0" },
  { flag: "--orphan-boost", value: "-1" },
  { flag: "--orphan-boost", value: "abc" },
  { flag: "--ancestor-penalty", value: "-0.1" },
  { flag: "--ancestor-penalty", value: "1.5" },
])("invalid $flag $value exits 2", async ({ flag, value }) => {
  const root = makeFixture({ "docs/a.md": GOVERNED });
  const { exitCode, stderr } = await runCli(["check", "--root", root, "--probe", "late-chunking", flag, value]);
  expect(exitCode).toBe(2);
  expect(stderr).toContain(flag);
  expect(stderr).not.toMatch(INTERNAL_ID_PATTERN);
});

test.skipIf(!existsSync(CORPUS_ROOT))(
  "default fast-track check on the governed repo stays zero-ML with zero errors",
  async () => {
    const run = await runCli(["check", "--root", CORPUS_ROOT, "--source", "git", "--no-state", "--format", "json"]);
    expect(run.exitCode).toBe(0);
    expect(run.stderr).toBe("");
    const res = parseJsonObj(run.stdout);
    expect(res["ok"]).toBe(true);
    expect(res["nodes"]).toBe(47);
    expect(res["errors"]).toBe(0);
  },
);

test.skipIf(process.env["REACTOR_RUN_MODEL_BENCH"] !== "1" || !existsSync(CORPUS_ROOT) || !existsSync(BENCH_PYTHON))(
  "gated model-bench smoke: probe late-chunking with real worker on governed repo",
  async () => {
    const run = await runCli([
      "check", "--root", CORPUS_ROOT, "--source", "git", "--no-state", "--probe", "late-chunking",
      "--python", BENCH_PYTHON, "--model", BENCH_MODEL, "--format", "json",
    ]);
    expect(run.exitCode).toBe(0);
    const res = parseJsonObj(run.stdout);
    expect(res["errors"]).toBe(0);
    const zombie = Bun.spawn(["pgrep", "-f", "late_chunking"], { stdout: "pipe", stderr: "pipe" });
    const [zombieOut] = await Promise.all([new Response(zombie.stdout).text(), zombie.exited]);
    expect(zombieOut.trim()).toBe("");
  },
  120_000,
);
