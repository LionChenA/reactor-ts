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

export const uriList = (result: RunResult): string[] => result.nodes.map((node) => node.uri);
