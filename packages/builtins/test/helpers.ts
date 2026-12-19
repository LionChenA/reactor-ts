import { afterEach } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createReactor } from "@reactor/core";
import type { ReactorHost, RunResult, StageName } from "@reactor/core";

export const GOVERNED = "---\nreactor: true\nid: X\n---\n\n# body\n";

const dirs: string[] = [];

export async function makeRepo(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-builtins-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  dirs.push(dir);
  return dir;
}

export async function cleanGitFixtures(): Promise<void> {
  for (const dir of gitFixtureDirs.splice(0)) await rm(dir, { recursive: true, force: true });
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

export async function startReactor(setup: (host: ReactorHost) => void): Promise<ReactorHost> {
  const host = createReactor();
  setup(host);
  await host.boot();
  return host;
}

export async function runPipeline(setup: (host: ReactorHost) => void, upTo?: StageName, inputName = "fs"): Promise<RunResult> {
  const host = await startReactor(setup);
  try {
    const input = await host.load(inputName);
    return upTo === undefined ? await host.run(input) : await host.run(input, { upTo });
  } finally {
    await host.dispose();
  }
}

const gitFixtureDirs: string[] = [];

export async function gitFixture(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${err}`);
  return out;
}

export async function writeFixtureFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
}

export async function makeGitFixture(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-fresh-"));
  gitFixtureDirs.push(dir);
  await gitFixture(dir, ["init"]);
  await gitFixture(dir, ["config", "user.email", "fresh@example.test"]);
  await gitFixture(dir, ["config", "user.name", "Freshness Test"]);
  await writeFixtureFiles(dir, files);
  await gitFixture(dir, ["add", "."]);
  await gitFixture(dir, ["commit", "-m", "init"]);
  return dir;
}

export async function commitFixture(dir: string, message: string): Promise<void> {
  await gitFixture(dir, ["add", "."]);
  await gitFixture(dir, ["commit", "-m", message]);
}

export const uriList = (result: RunResult): string[] => result.nodes.map((node) => node.uri);
