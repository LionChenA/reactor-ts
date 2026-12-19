import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  REPO_ROOT,
  cleanupTempDirs,
  makeFixture,
  makeGitFixture,
  objArray,
  parseJsonObj,
  runCli,
} from "./e2e-helpers";

const CORPUS_ROOT = process.env["AGENT_REACTOR_ROOT"] ?? "";
const HAS_CORPUS = CORPUS_ROOT !== "" && existsSync(CORPUS_ROOT);

const GOVERNED = "---\nreactor: true\nphase: exploring\n---\n\n# A\n";
const GOVERNED_BROKEN = "---\nreactor: true\nphase: exploring\n---\n\n# B\n\nNeeds [basis:: [[missing]]]. ^b1\n";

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
    expect(stdout).toContain(".reactor/SKILL.md");
    expect(stdout).toContain("-v|--version");
  },
);

test.each([
  { argv: ["--version"] },
  { argv: ["-v"] },
  { argv: ["check", "--version"] },
  { argv: ["--version", "inspect"] },
])("version flag $argv exits 0 and matches @reactor/cli package.json version", async ({ argv }) => {
  const pkg = parseJsonObj(readFileSync(join(REPO_ROOT, "packages", "cli", "package.json"), "utf8"));
  const { exitCode, stdout, stderr } = await runCli(argv);
  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  expect(stdout.trim()).toBe(String(pkg["version"]));
});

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

test.skipIf(!HAS_CORPUS)(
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
