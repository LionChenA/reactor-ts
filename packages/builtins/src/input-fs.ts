import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { definePlugin } from "@reactor/core";
import type { Node, RunInput, Snapshot } from "@reactor/core";
import { isDocUri } from "./doc-extensions";

export interface FsInputConfig {
  readonly rootDir: string;
  readonly includeState?: boolean;
  readonly ignoreDirs?: readonly string[];
  readonly docExtensions?: readonly string[];
}

const DEFAULT_IGNORE_DIRS: readonly string[] = [
  ".git",
  "node_modules",
  "target",
  "dist",
  "archive",
  ".wayfinder",
  ".omo",
];

export function digest16(input: string | Uint8Array): string {
  return Bun.hash(input).toString(16).padStart(16, "0");
}

// ponytail: prunes ignored dirs at descent time — a full walk descended into target/.git/node_modules
// first (570-2615ms on agent-reactor); upgrade to a parallel walk only if latency ever matters again.
async function walkFiles(rootDir: string, ignore: ReadonlySet<string>): Promise<string[]> {
  const files: string[] = [];
  const visit = async (relative: string): Promise<void> => {
    const entries = await readdir(relative === "" ? rootDir : join(rootDir, relative), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignore.has(entry.name)) continue;
        await visit(relative === "" ? entry.name : `${relative}/${entry.name}`);
      } else if (entry.isFile()) {
        files.push(relative === "" ? entry.name : `${relative}/${entry.name}`);
      }
    }
  };
  await visit("");
  return files.sort();
}

// ponytail: reads every kept file at load time to compute digests, so readContent never touches disk.
export async function loadFsRunInput(config: FsInputConfig): Promise<RunInput> {
  const ignore = new Set(config.ignoreDirs ?? DEFAULT_IGNORE_DIRS);
  const paths = await walkFiles(config.rootDir, ignore);
  const contentByUri = new Map<string, string>();
  const nodes: Node[] = [];
  for (const uri of paths) {
    const isDoc = isDocUri(uri, config.docExtensions);
    if (!isDoc && config.includeState !== true) continue;
    const abs = join(config.rootDir, uri);
    // Taste #7: state digests hash raw bytes — a lossy UTF-8 decode would give distinct binaries equal digests.
    if (isDoc) {
      const text = await Bun.file(abs).text();
      contentByUri.set(uri, text);
      nodes.push({ uri, kind: "doc", digest: digest16(text) });
    } else {
      const bytes = await Bun.file(abs).bytes();
      contentByUri.set(uri, new TextDecoder().decode(bytes));
      nodes.push({ uri, kind: "state", digest: digest16(bytes) });
    }
  }
  const snapshot: Snapshot = {
    nodes,
    readContent: async (uri) => contentByUri.get(uri),
    meta: { origin: "fs", rootDir: config.rootDir },
  };
  return { snapshot };
}

export const fsInputPlugin = definePlugin<FsInputConfig>({
  name: "input-fs",
  apply(ctx, config) {
    ctx.input.register("fs", () => loadFsRunInput(config));
  },
});
