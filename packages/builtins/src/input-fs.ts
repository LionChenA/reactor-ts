import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { definePlugin } from "@reactor/core";
import type { Node, RunInput, Snapshot } from "@reactor/core";
import { decodeUtf8OrBinary, normLf, sha256_16 } from "./digest";
import { isDocUri, parseWorkspaceInputToml } from "./doc-extensions";

export interface FsInputConfig {
  readonly rootDir: string;
  readonly includeState?: boolean;
  readonly ignoreDirs?: readonly string[];
  readonly docExtensions?: readonly string[];
  readonly configUri?: string;
}

const ALWAYS_IGNORE_DIRS: readonly string[] = [".git", ".omo", "node_modules"];
const DEFAULT_IGNORE_DIRS: readonly string[] = ["target", "dist", "archive", ".wayfinder"];
const SPECIAL_STATE_URIS = new Set(["reactor.toml", ".reactor/ledger.toml"]);

export function digest16(input: string | Uint8Array): string {
  return sha256_16(typeof input === "string" ? normLf(input) : input);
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

async function readOptionalText(rootDir: string, uri: string): Promise<string | undefined> {
  try {
    return await Bun.file(join(rootDir, uri)).text();
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

// ponytail: reads every kept file at load time to compute digests, so readContent never touches disk.
export async function loadFsRunInput(config: FsInputConfig): Promise<RunInput> {
  const configUri = config.configUri ?? "reactor.toml";
  const ws = config.docExtensions === undefined || config.ignoreDirs === undefined
    ? parseWorkspaceInputToml(await readOptionalText(config.rootDir, configUri))
    : {};
  const docExtensions = config.docExtensions ?? ws.docExtensions;
  const ignore = new Set([...ALWAYS_IGNORE_DIRS, ...(config.ignoreDirs ?? ws.ignoreDirs ?? DEFAULT_IGNORE_DIRS)]);
  const includeState = config.includeState === true;
  const paths = await walkFiles(config.rootDir, ignore);
  const contentByUri = new Map<string, string>();
  const nodes: Node[] = [];
  for (const uri of paths) {
    const isDoc = isDocUri(uri, docExtensions);
    const keepNode = isDoc || includeState;
    if (!keepNode && !SPECIAL_STATE_URIS.has(uri) && uri !== configUri) continue;
    const bytes = await Bun.file(join(config.rootDir, uri)).bytes();
    const decoded = decodeUtf8OrBinary(bytes);
    if (!decoded.isBinary && decoded.text !== undefined) {
      contentByUri.set(uri, decoded.text);
    }
    if (keepNode) {
      nodes.push({ uri, kind: isDoc ? "doc" : "state", digest: decoded.digest });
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
    const cleanup = ctx.input.register("fs", () => loadFsRunInput(config));
    ctx.effect(() => () => {
      cleanup();
    });
  },
});
