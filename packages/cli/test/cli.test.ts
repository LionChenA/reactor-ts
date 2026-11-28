import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const CLI_ENTRY = join(import.meta.dir, "..", "src", "index.ts");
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

async function makeGitFixture(files: Record<string, string>): Promise<string> {
  const dir = makeFixture(files);
  const run = async (args: readonly string[]): Promise<void> => {
    const proc = Bun.spawn(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const [, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
  };
  await run(["init"]);
  await run(["config", "user.email", "test@reactor.local"]);
  await run(["config", "user.name", "Reactor CLI Test"]);
  await run(["add", "."]);
  await run(["commit", "-m", "fixture"]);
  return dir;
}

async function runCli(args: readonly string[]): Promise<CliRun> {
  const proc = Bun.spawn(["bun", CLI_ENTRY, ...args], { stdout: "pipe", stderr: "pipe" });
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
