import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createReactor, ReactorInputError } from "@reactor/core";
import type { RunInput, RunResult } from "@reactor/core";
import { docLinksExtractorPlugin, gitInputPlugin, loadGitRunInput } from "@reactor/builtins";
import type { GitInputConfig } from "@reactor/builtins";
import { sha256_16 } from "../src/digest";
import { makeRepo, startReactor } from "./helpers";

const V_A = "---\nreactor: true\nid: S\n---\n\nA links [[head-only.md]]\n";
const V_B = "---\nreactor: true\nid: S\n---\n\nB links [[staged-only.md]]\n";
const V_C = "---\nreactor: true\nid: S\n---\n\nC links [[worktree-only.md]]\n";

let gitRepo: string | undefined;

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${err}`);
  return out;
}

async function write(dir: string, path: string, content: string): Promise<void> {
  const full = join(dir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}

async function makeGitRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-git-"));
  gitRepo = dir;
  await git(dir, ["init"]);
  await git(dir, ["config", "user.email", "test@reactor.local"]);
  await git(dir, ["config", "user.name", "Reactor Git Test"]);
  await write(dir, ".gitignore", "ignored.md\n");
  await write(dir, "docs/head-only.md", "---\nreactor: true\nid: H\n---\n# head only\n");
  await write(dir, "docs/stable.md", "---\nreactor: true\nid: T\n---\n# stable\n");
  await write(dir, "docs/deleted.md", "---\nreactor: true\nid: D\n---\n# will be deleted\n");
  await write(dir, "docs/spec.md", V_A);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "init"]);
  await write(dir, "docs/second.md", "---\nreactor: true\nid: S2\n---\n# second\n");
  await write(dir, "archive/old.md", "---\nreactor: true\nid: OLD\n---\n# old\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "second"]);
  await write(dir, "docs/spec.md", V_B);
  await write(dir, "docs/staged-only.md", "---\nreactor: true\nid: G\n---\n# staged only\n");
  await git(dir, ["add", "docs/spec.md", "docs/staged-only.md"]);
  await write(dir, "docs/spec.md", V_C);
  await write(dir, "docs/worktree-only.md", "---\nreactor: true\nid: W\n---\n# worktree only\n");
  await write(dir, "ignored.md", "ignored\n");
  await rm(join(dir, "docs/deleted.md"));
  return dir;
}

afterEach(async () => {
  if (gitRepo !== undefined) {
    await rm(gitRepo, { recursive: true, force: true });
    gitRepo = undefined;
  }
});

async function runGitPipeline(root: string, config: Omit<GitInputConfig, "rootDir"> = {}): Promise<{ input: RunInput; result: RunResult }> {
  const host = await startReactor((host) => {
    host.use(gitInputPlugin, { rootDir: root, ...config });
    host.use(docLinksExtractorPlugin, {});
  });
  try {
    const input = await host.load("git");
    const result = await host.run(input);
    return { input, result };
  } finally {
    await host.dispose();
  }
}

const urisOf = (input: RunInput): string[] => input.snapshot.nodes.map((node) => node.uri);

const specWikilink = (result: RunResult): string | undefined =>
  result.edges.find((edge) => edge.from.uri === "docs/spec.md" && edge.rel === "wikilink")?.to.uri;

test("worktree snapshot reads dirty content from disk and excludes deleted, ignored files", async () => {
  const dir = await makeGitRepo();
  const { input, result } = await runGitPipeline(dir);
  expect(urisOf(input)).toContain("docs/worktree-only.md");
  expect(urisOf(input)).not.toContain("docs/deleted.md");
  expect(urisOf(input)).not.toContain("ignored.md");
  expect(await input.snapshot.readContent("docs/spec.md")).toBe(V_C);
  expect(specWikilink(result)).toBe("docs/worktree-only.md");
});

test("staged snapshot reads the indexed blob, keeping deleted files until staged", async () => {
  const dir = await makeGitRepo();
  const { input, result } = await runGitPipeline(dir, { target: "staged" });
  expect(urisOf(input)).toContain("docs/deleted.md");
  expect(urisOf(input)).toContain("docs/staged-only.md");
  expect(urisOf(input)).not.toContain("docs/worktree-only.md");
  expect(urisOf(input)).not.toContain("ignored.md");
  expect(await input.snapshot.readContent("docs/spec.md")).toBe(V_B);
  expect(specWikilink(result)).toBe("docs/staged-only.md");
});

test("rev snapshot reads committed blob and assigns 16-hex sha256_16 digest", async () => {
  const dir = await makeGitRepo();
  const { input, result } = await runGitPipeline(dir, { target: { rev: "HEAD" } });
  expect(urisOf(input)).toContain("docs/deleted.md");
  expect(urisOf(input)).not.toContain("docs/worktree-only.md");
  expect(await input.snapshot.readContent("docs/spec.md")).toBe(V_A);
  expect(specWikilink(result)).toBe("docs/head-only.md");
  const spec = input.snapshot.nodes.find((node) => node.uri === "docs/spec.md");
  expect(spec?.digest).toBe(sha256_16(V_A));
  expect(input.snapshot.meta).toEqual({ origin: "git-rev", rev: "HEAD" });
});

test("unmodified files share one 16-hex sha256_16 digest across worktree, staged, and rev snapshots", async () => {
  const dir = await makeGitRepo();
  const worktree = await runGitPipeline(dir);
  const staged = await runGitPipeline(dir, { target: "staged" });
  const rev = await runGitPipeline(dir, { target: { rev: "HEAD" } });
  const digestOf = (input: RunInput, uri: string): string | undefined =>
    input.snapshot.nodes.find((node) => node.uri === uri)?.digest;
  const stable = digestOf(worktree.input, "docs/stable.md");
  expect(stable).toMatch(/^[0-9a-f]{16}$/);
  expect(stable).toBe(digestOf(staged.input, "docs/stable.md"));
  expect(stable).toBe(digestOf(rev.input, "docs/stable.md"));
  const specWorktree = digestOf(worktree.input, "docs/spec.md");
  expect(specWorktree).toBe(sha256_16(V_C));
  expect(specWorktree).not.toBe(sha256_16(V_A));
  expect(digestOf(staged.input, "docs/spec.md")).toBe(sha256_16(V_B));
  expect(worktree.input.snapshot.meta).toEqual({ origin: "git-worktree" });
  expect(staged.input.snapshot.meta).toEqual({ origin: "git-staged" });
});

test("base and history materialize the HEAD snapshot and real ChangeSets with ignoreDirs filtered", async () => {
  const dir = await makeGitRepo();
  const { input } = await runGitPipeline(dir, { base: { rev: "HEAD" }, historyLimit: 5 });
  expect(await input.base?.readContent("docs/spec.md")).toBe(V_A);
  expect(input.history).toHaveLength(2);
  const headRev = (await git(dir, ["rev-parse", "HEAD"])).trim();
  const initRev = (await git(dir, ["rev-parse", "HEAD~1"])).trim();
  expect(input.history?.[0]).toEqual({ rev: headRev, touchedUris: ["docs/second.md"] });
  expect(input.history?.[1]?.rev).toBe(initRev);
  expect(input.history?.[1]?.touchedUris).toContain("docs/spec.md");
  expect(input.history?.[1]?.touchedUris).not.toContain("archive/old.md");
});

test("history round-trips non-ASCII paths even with core.quotePath=true (BLOCKER-1)", async () => {
  const dir = await makeGitRepo();
  await git(dir, ["config", "core.quotePath", "true"]);
  await write(dir, "docs/中文文档.md", "---\nreactor: true\nid: CJK\n---\n# cjk\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "cjk"]);
  const { input } = await runGitPipeline(dir, { historyLimit: 3 });
  const headRev = (await git(dir, ["rev-parse", "HEAD"])).trim();
  const cjk = input.history?.find((changeset) => changeset.rev === headRev);
  expect(cjk?.touchedUris).toContain("docs/中文文档.md");
});

test("default ignoreDirs excludes committed archive/ across worktree, staged, and rev (Taste #1)", async () => {
  const dir = await makeGitRepo();
  const worktree = await runGitPipeline(dir);
  const staged = await runGitPipeline(dir, { target: "staged" });
  const rev = await runGitPipeline(dir, { target: { rev: "HEAD" } });
  for (const { input } of [worktree, staged, rev]) {
    expect(urisOf(input)).not.toContain("archive/old.md");
    expect(await input.snapshot.readContent("archive/old.md")).toBeUndefined();
  }
  const withEmptyIgnore = await runGitPipeline(dir, { target: { rev: "HEAD" }, ignoreDirs: [] });
  expect(urisOf(withEmptyIgnore.input)).toContain("archive/old.md");
});

test("historyLimit over a repo with no commits yields an empty ChangeSet list", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reactor-git-empty-"));
  gitRepo = dir;
  await git(dir, ["init"]);
  const input = await loadGitRunInput({ rootDir: dir, historyLimit: 3 });
  expect(input.history).toEqual([]);
});

test("non-git directory fails fast with ReactorInputError naming the root", async () => {
  const plain = await makeRepo({ "a.md": "# plain\n" });
  const error = await loadGitRunInput({ rootDir: plain }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ReactorInputError);
  if (error instanceof ReactorInputError) {
    expect(error.message).toContain(plain);
    expect(error.adapter).toBe("git");
  }
});

test("an explicit unknown rev fails fast instead of degrading", async () => {
  const dir = await makeGitRepo();
  const error = await loadGitRunInput({ rootDir: dir, target: { rev: "deadbeef-nonexistent-rev" } }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ReactorInputError);
  if (error instanceof Error) {
    expect(error.message).toContain("deadbeef-nonexistent-rev");
  }
});

test("Day-0 unborn HEAD returns empty base.nodes for worktree and staged without throwing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reactor-git-unborn-"));
  gitRepo = dir;
  await git(dir, ["init"]);
  await write(dir, "docs/staged.md", "# Staged\r\n");
  await git(dir, ["add", "docs/staged.md"]);
  await write(dir, "docs/untracked.md", "# Untracked\n");
  await write(dir, ".reactor/ledger.toml", "version = 1\r\n");

  const wt = await loadGitRunInput({ rootDir: dir, target: "worktree", base: { rev: "HEAD" } });
  expect(wt.base?.nodes).toEqual([]);
  expect(wt.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/staged.md", "docs/untracked.md"]);
  expect(await wt.snapshot.readContent(".reactor/ledger.toml")).toBe("version = 1\n");

  const staged = await loadGitRunInput({ rootDir: dir, target: "staged", base: { rev: "HEAD" } });
  expect(staged.base?.nodes).toEqual([]);
  expect(staged.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/staged.md"]);
});

test("includeState=false preserves reactor.toml and .reactor/ledger.toml readContent and disposal unregisters git", async () => {
  const dir = await makeGitRepo();
  await write(dir, "reactor.toml", "version = 1\r\n");
  await write(dir, ".reactor/ledger.toml", "base_doc_tree = \"1234\"\r\n");
  await git(dir, ["add", "reactor.toml", ".reactor/ledger.toml"]);
  await git(dir, ["commit", "-m", "ledger"]);

  for (const target of ["worktree", "staged", { rev: "HEAD" }] as const) {
    const run = await loadGitRunInput({ rootDir: dir, target, includeState: false });
    expect(run.snapshot.nodes.some((n) => n.uri === "reactor.toml" || n.uri === ".reactor/ledger.toml")).toBe(false);
    expect(await run.snapshot.readContent("reactor.toml")).toBe("version = 1\n");
    expect(await run.snapshot.readContent(".reactor/ledger.toml")).toBe("base_doc_tree = \"1234\"\n");
  }

  const host = createReactor();
  const dispose = host.use(gitInputPlugin, { rootDir: dir });
  await host.boot();
  try {
    expect((await host.load("git")).snapshot.nodes.length).toBeGreaterThan(0);
    await dispose();
    const err = await host.load("git").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReactorInputError);
  } finally {
    await host.dispose();
  }
});

test("honors reactor.toml workspace doc_extensions and ignore_dirs on staged and rev targets", async () => {
  const dir = await makeGitRepo();
  await write(dir, "reactor.toml", 'version = 1\n\n[workspace]\ndoc_extensions = [".rst"]\nignore_dirs = ["skipdir"]\n');
  await write(dir, "docs/spec.rst", "# Spec\n");
  await write(dir, "skipdir/drop.rst", "# Drop\n");
  await git(dir, ["add", "reactor.toml", "docs/spec.rst", "skipdir/drop.rst"]);
  const staged = await loadGitRunInput({ rootDir: dir, target: "staged", includeState: false });
  expect(staged.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/spec.rst"]);
  await git(dir, ["commit", "-m", "rst"]);
  const revRun = await loadGitRunInput({ rootDir: dir, target: { rev: "HEAD" }, includeState: false });
  expect(revRun.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/spec.rst"]);
});
