import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { definePlugin } from "@reactor/core";
import type { ChangeSet, Node, RunInput, Snapshot } from "@reactor/core";
import { isDocUri } from "./doc-extensions";
import { inputError, readBlobsBatch, runGit } from "./git-plumbing";

export type GitTarget = "worktree" | "staged" | { readonly rev: string };

export interface GitInputConfig {
  readonly rootDir: string;
  readonly target?: GitTarget;
  readonly base?: GitTarget;
  readonly includeState?: boolean;
  readonly ignoreDirs?: readonly string[];
  readonly docExtensions?: readonly string[];
  readonly historyLimit?: number;
}

const DEFAULT_IGNORE_DIRS: readonly string[] = ["archive", ".wayfinder", ".omo"];
const COMMIT_MARKER = "__REACTOR_COMMIT__";

export function gitBlobDigest(bytes: Uint8Array): string {
  return new Bun.CryptoHasher("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

async function assertWorkTree(rootDir: string): Promise<void> {
  const result = await runGit(rootDir, ["rev-parse", "--is-inside-work-tree"]);
  if (!result.ok || result.text.trim() !== "true") {
    throw inputError(`"${rootDir}" is not inside a Git work tree`);
  }
}

function isIgnored(uri: string, ignore: ReadonlySet<string>): boolean {
  return uri.split("/").some((segment) => ignore.has(segment));
}

function byUriAsc(a: readonly [string, unknown], b: readonly [string, unknown]): number {
  return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
}

function parseLsTree(text: string): Map<string, string> {
  const oidByUri = new Map<string, string>();
  for (const entry of text.split("\0")) {
    const tab = entry.indexOf("\t");
    if (entry === "" || tab < 0) continue;
    const [mode, type, oid] = entry.slice(0, tab).split(" ");
    const uri = entry.slice(tab + 1);
    if (mode === undefined || oid === undefined || type !== "blob") continue;
    if (mode === "120000" || mode === "160000") continue;
    oidByUri.set(uri, oid);
  }
  return oidByUri;
}

function parseLsFiles(text: string): Map<string, string> {
  const oidByUri = new Map<string, string>();
  for (const entry of text.split("\0")) {
    const tab = entry.indexOf("\t");
    if (entry === "" || tab < 0) continue;
    const [mode, oid, stage] = entry.slice(0, tab).split(" ");
    const uri = entry.slice(tab + 1);
    if (mode === undefined || oid === undefined || stage === undefined) continue;
    if (mode === "120000" || mode === "160000") continue;
    if (stage !== "0" && oidByUri.has(uri)) continue;
    oidByUri.set(uri, oid);
  }
  return oidByUri;
}

function selectNodes(oidByUri: ReadonlyMap<string, string>, includeState: boolean, docExtensions: readonly string[] | undefined): readonly Node[] {
  const nodes: Node[] = [];
  for (const [uri, digest] of [...oidByUri].sort(byUriAsc)) {
    const isDoc = isDocUri(uri, docExtensions);
    if (!isDoc && !includeState) continue;
    nodes.push({ uri, kind: isDoc ? "doc" : "state", digest });
  }
  return nodes;
}

function makeOidSnapshot(rootDir: string, oidByUri: ReadonlyMap<string, string>, includeState: boolean, docExtensions: readonly string[] | undefined, ignore: ReadonlySet<string>, meta: Readonly<Record<string, unknown>>): Snapshot {
  const kept = new Map([...oidByUri].filter(([uri]) => !isIgnored(uri, ignore)));
  const cache = new Map<string, string>();
  const docOids = [...new Set([...kept].filter(([uri]) => isDocUri(uri, docExtensions)).map(([, oid]) => oid))];
  // ponytail: doc blobs load through ONE lazy `cat-file --batch` memoized as a promise (52 serial
  // spawns cost 1.78s on the demo corpus); --up-to snapshot never reads content, so zero I/O.
  let docsLoading: Promise<void> | undefined;
  const loadDocs = (): Promise<void> => {
    if (docsLoading === undefined) {
      docsLoading = readBlobsBatch(rootDir, docOids).then((blobs) => {
        for (const [oid, text] of blobs) cache.set(oid, text);
      });
    }
    return docsLoading;
  };
  return {
    nodes: selectNodes(kept, includeState, docExtensions),
    readContent: async (uri) => {
      const oid = kept.get(uri);
      if (oid === undefined) return undefined;
      if (isDocUri(uri, docExtensions)) {
        await loadDocs();
        return cache.get(oid);
      }
      const blobs = await readBlobsBatch(rootDir, [oid]);
      const text = blobs.get(oid);
      if (text === undefined) throw inputError(`failed to read blob ${oid}`, uri);
      cache.set(oid, text);
      return text;
    },
    meta,
  };
}

// ponytail: lstat before read keeps deleted/symlinked entries out; ENOENT is the expected deleted case.
async function readWorktreeFile(rootDir: string, uri: string): Promise<Uint8Array | undefined> {
  let info;
  try {
    info = await lstat(join(rootDir, uri));
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
  return info.isFile() ? await Bun.file(join(rootDir, uri)).bytes() : undefined;
}

async function makeWorktreeSnapshot(rootDir: string, includeState: boolean, docExtensions: readonly string[] | undefined, ignore: ReadonlySet<string>, meta: Readonly<Record<string, unknown>>): Promise<Snapshot> {
  const index = await runGit(rootDir, ["ls-files", "-s", "-z"]);
  const dirty = await runGit(rootDir, ["diff-files", "--name-only", "-z"]);
  const others = await runGit(rootDir, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!index.ok) throw inputError(`git ls-files failed: ${index.error.trim()}`);
  if (!dirty.ok) throw inputError(`git diff-files failed: ${dirty.error.trim()}`);
  if (!others.ok) throw inputError(`git ls-files --others failed: ${others.error.trim()}`);
  const tracked = parseLsFiles(index.text);
  const dirtyUris = new Set(dirty.text.split("\0").filter((entry) => entry !== ""));
  const nodes: Node[] = [];
  const push = (uri: string, digest: string): void => {
    const isDoc = isDocUri(uri, docExtensions);
    if (!isDoc && !includeState) return;
    nodes.push({ uri, kind: isDoc ? "doc" : "state", digest });
  };
  for (const [uri, oid] of [...tracked].sort(byUriAsc)) {
    if (isIgnored(uri, ignore)) continue;
    if (!dirtyUris.has(uri)) {
      push(uri, oid);
      continue;
    }
    const bytes = await readWorktreeFile(rootDir, uri);
    if (bytes !== undefined) push(uri, gitBlobDigest(bytes));
  }
  for (const entry of others.text.split("\0")) {
    if (entry === "" || isIgnored(entry, ignore)) continue;
    const bytes = await readWorktreeFile(rootDir, entry);
    if (bytes !== undefined) push(entry, gitBlobDigest(bytes));
  }
  nodes.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  const uris = new Set(nodes.map((node) => node.uri));
  const cache = new Map<string, string>();
  return {
    nodes,
    readContent: async (uri) => {
      if (!uris.has(uri)) return undefined;
      const cached = cache.get(uri);
      if (cached !== undefined) return cached;
      const text = await Bun.file(join(rootDir, uri)).text();
      cache.set(uri, text);
      return text;
    },
    meta,
  };
}

async function loadHistory(rootDir: string, startRef: string, limit: number, ignore: ReadonlySet<string>, explicitRev: boolean): Promise<readonly ChangeSet[]> {
  const log = await runGit(rootDir, ["log", "-n", String(limit), "--name-only", "-z", `--pretty=format:${COMMIT_MARKER}%H`, startRef]);
  if (!log.ok) {
    const detail = log.error.trim();
    if (!explicitRev && /unknown revision|does not have any commits yet/i.test(detail)) return [];
    throw inputError(`cannot read history from "${startRef}": ${detail}`);
  }
  const changes: ChangeSet[] = [];
  let rev: string | undefined;
  let touched: string[] = [];
  for (const line of log.text.split("\0").flatMap((chunk) => chunk.split("\n"))) {
    if (line.startsWith(COMMIT_MARKER)) {
      if (rev !== undefined) changes.push({ rev, touchedUris: [...new Set(touched)] });
      rev = line.slice(COMMIT_MARKER.length);
      touched = [];
    } else if (rev !== undefined && line !== "" && !isIgnored(line, ignore)) {
      touched.push(line);
    }
  }
  if (rev !== undefined) changes.push({ rev, touchedUris: [...new Set(touched)] });
  return changes;
}

function gitMeta(target: GitTarget): Readonly<Record<string, unknown>> {
  return typeof target === "object"
    ? { origin: "git-rev", rev: target.rev }
    : { origin: target === "staged" ? "git-staged" : "git-worktree" };
}

async function materialize(rootDir: string, target: GitTarget, includeState: boolean, docExtensions: readonly string[] | undefined, ignore: ReadonlySet<string>): Promise<Snapshot> {
  if (typeof target === "object") {
    const tree = await runGit(rootDir, ["ls-tree", "-r", "-z", target.rev]);
    if (!tree.ok) throw inputError(`cannot read rev "${target.rev}": ${tree.error.trim()}`);
    return makeOidSnapshot(rootDir, parseLsTree(tree.text), includeState, docExtensions, ignore, gitMeta(target));
  }
  if (target === "staged") {
    const index = await runGit(rootDir, ["ls-files", "-s", "-z"]);
    if (!index.ok) throw inputError(`git ls-files failed: ${index.error.trim()}`);
    return makeOidSnapshot(rootDir, parseLsFiles(index.text), includeState, docExtensions, ignore, gitMeta(target));
  }
  return makeWorktreeSnapshot(rootDir, includeState, docExtensions, ignore, gitMeta(target));
}

export async function loadGitRunInput(config: GitInputConfig): Promise<RunInput> {
  await assertWorkTree(config.rootDir);
  const ignore = new Set(config.ignoreDirs ?? DEFAULT_IGNORE_DIRS);
  const includeState = config.includeState === true;
  const target = config.target ?? "worktree";
  const snapshot = await materialize(config.rootDir, target, includeState, config.docExtensions, ignore);
  const base = config.base === undefined ? undefined : await materialize(config.rootDir, config.base, includeState, config.docExtensions, ignore);
  const historyLimit = config.historyLimit ?? 0;
  const history = historyLimit > 0
    ? await loadHistory(config.rootDir, typeof target === "object" ? target.rev : "HEAD", historyLimit, ignore, typeof target === "object")
    : undefined;
  return {
    snapshot,
    ...(base === undefined ? {} : { base }),
    ...(history === undefined ? {} : { history }),
  };
}

export const gitInputPlugin = definePlugin<GitInputConfig>({
  name: "input-git",
  apply(ctx, config) {
    ctx.input.register("git", () => loadGitRunInput(config));
  },
});
