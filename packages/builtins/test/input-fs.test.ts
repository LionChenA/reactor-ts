import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createReactor, ReactorInputError } from "@reactor/core";
import { fsInputPlugin, loadFsRunInput, loadGitRunInput } from "@reactor/builtins";
import { sha256_16 } from "../src/digest";

const dirs: string[] = [];

async function git(cwd: string, args: readonly string[]): Promise<void> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${err}`);
}

async function writeBytes(dir: string, rel: string, data: string | Uint8Array): Promise<void> {
  const full = join(dir, rel);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, data);
}

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-input-fs-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("fsInputPlugin sha256_16 parity and config/ledger reading", () => {
  test("matches gitInputPlugin (worktree, staged, HEAD) bit-for-bit on CRLF docs and binary files", async () => {
    const dir = await makeTempDir();
    const binary = new Uint8Array([0xff, 0xfe, 0x00, 0x41]);
    await writeBytes(dir, "docs/crlf.md", "---\r\nreactor: true\r\n---\r\n# Title\r\nbody\r\n");
    await writeBytes(dir, "assets/raw.bin", binary);
    await git(dir, ["init"]);
    await git(dir, ["config", "user.email", "fs-parity@example.test"]);
    await git(dir, ["config", "user.name", "FS Parity"]);
    await git(dir, ["add", "."]);
    await git(dir, ["commit", "-m", "init"]);

    const fsRun = await loadFsRunInput({ rootDir: dir, includeState: true });
    const gitWt = await loadGitRunInput({ rootDir: dir, target: "worktree", includeState: true });
    const gitStaged = await loadGitRunInput({ rootDir: dir, target: "staged", includeState: true });
    const gitHead = await loadGitRunInput({ rootDir: dir, target: { rev: "HEAD" }, includeState: true });

    const expectedDocDigest = sha256_16("---\nreactor: true\n---\n# Title\nbody\n");
    const expectedBinDigest = sha256_16(binary);

    for (const run of [fsRun, gitWt, gitStaged, gitHead]) {
      const docNode = run.snapshot.nodes.find((n) => n.uri === "docs/crlf.md");
      const binNode = run.snapshot.nodes.find((n) => n.uri === "assets/raw.bin");
      expect(docNode?.digest).toBe(expectedDocDigest);
      expect(docNode?.digest).toMatch(/^[0-9a-f]{16}$/);
      expect(binNode?.digest).toBe(expectedBinDigest);
      expect(binNode?.digest).toMatch(/^[0-9a-f]{16}$/);
      expect(await run.snapshot.readContent("docs/crlf.md")).toBe("---\nreactor: true\n---\n# Title\nbody\n");
      expect(await run.snapshot.readContent("assets/raw.bin")).toBeUndefined();
    }
  });

  test("serves reactor.toml and .reactor/ledger.toml via readContent even when includeState is false", async () => {
    const dir = await makeTempDir();
    await writeBytes(dir, "docs/a.md", "---\nreactor: true\n---\n# A\n");
    await writeBytes(dir, "reactor.toml", "version = 1\r\n");
    await writeBytes(dir, ".reactor/ledger.toml", "base_doc_tree = \"abc\"\r\n");
    await writeBytes(dir, "src/app.ts", "export const x = 1;\n");

    const withoutState = await loadFsRunInput({ rootDir: dir, includeState: false });
    expect(withoutState.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/a.md"]);
    expect(await withoutState.snapshot.readContent("reactor.toml")).toBe("version = 1\n");
    expect(await withoutState.snapshot.readContent(".reactor/ledger.toml")).toBe("base_doc_tree = \"abc\"\n");
    expect(await withoutState.snapshot.readContent("src/app.ts")).toBeUndefined();

    const withState = await loadFsRunInput({ rootDir: dir, includeState: true });
    expect(withState.snapshot.nodes.map((n) => n.uri)).toEqual([
      ".reactor/ledger.toml",
      "docs/a.md",
      "reactor.toml",
      "src/app.ts",
    ]);
  });

  test("always ignores .git, .omo, and node_modules even when ignoreDirs is empty", async () => {
    const dir = await makeTempDir();
    await writeBytes(dir, "docs/a.md", "# A\n");
    await writeBytes(dir, ".git/HEAD", "ref: refs/heads/main\n");
    await writeBytes(dir, ".omo/plans/p.md", "# plan\n");
    await writeBytes(dir, "node_modules/pkg/readme.md", "# pkg\n");
    await writeBytes(dir, "archive/old.md", "# old\n");

    const run = await loadFsRunInput({ rootDir: dir, ignoreDirs: [], includeState: true });
    expect(run.snapshot.nodes.map((n) => n.uri)).toEqual(["archive/old.md", "docs/a.md"]);
  });

  test("plugin disposal unregisters fs input adapter via ctx.effect", async () => {
    const dir = await makeTempDir();
    await writeBytes(dir, "docs/a.md", "# A\n");
    const host = createReactor();
    const dispose = host.use(fsInputPlugin, { rootDir: dir });
    await host.boot();
    try {
      expect((await host.load("fs")).snapshot.nodes.map((n) => n.uri)).toEqual(["docs/a.md"]);
      await dispose();
      const err = await host.load("fs").catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ReactorInputError);
    } finally {
      await host.dispose();
    }
  });
});
