import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { definePlugin } from "@reactor/core";
import type { ChangeSet, Node, RunInput, Snapshot } from "@reactor/core";
import { decodeUtf8OrBinary, type DecodedContent } from "./digest";
import { isDocUri, parseWorkspaceInputToml } from "./doc-extensions";
import { inputError, readBlobBytesBatch, runGit } from "./git-plumbing";

export type GitTarget = "worktree" | "staged" | { readonly rev: string };

export interface GitInputConfig {
  readonly rootDir: string;
  readonly target?: GitTarget;
  readonly base?: GitTarget;
  readonly includeState?: boolean;
  readonly ignoreDirs?: readonly string[];
  readonly docExtensions?: readonly string[];
  readonly configUri?: string;
  readonly historyLimit?: number;
}

interface SnapshotContext {
  readonly rootDir: string;
  readonly includeState: boolean;
  readonly docExtensions: readonly string[] | undefined;
  readonly configUri: string;
  readonly ignore: ReadonlySet<string>;
  readonly oidCache: Map<string, DecodedContent>;
}

const ALWAYS_IGNORE_SEGMENTS = new Set([".git", ".omo", "node_modules"]);
const DEFAULT_IGNORE_DIRS: readonly string[] = ["target", "dist", "archive", ".wayfinder"];
const SPECIAL_STATE_URIS = new Set(["reactor.toml", ".reactor/ledger.toml"]);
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

const isIgnored = (uri: string, ignore: ReadonlySet<string>): boolean =>
  uri.split("/").some((segment) => ALWAYS_IGNORE_SEGMENTS.has(segment) || ignore.has(segment));

const byUriAsc = (a: readonly [string, unknown], b: readonly [string, unknown]): number =>
  a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;

function parseGitEntries(text: string, isTree: boolean): Map<string, string> {
  const oidByUri = new Map<string, string>();
  for (const entry of text.split("\0")) {
    const tab = entry.indexOf("\t");
    if (entry === "" || tab < 0) continue;
    const [mode, col1, col2] = entry.slice(0, tab).split(" ");
    const uri = entry.slice(tab + 1);
    const oid = isTree ? col2 : col1;
    if (mode === undefined || oid === undefined || col2 === undefined) continue;
    if (isTree && col1 !== "blob") continue;
    if (mode === "120000" || mode === "160000") continue;
    if (!isTree && col2 !== "0" && oidByUri.has(uri)) continue;
    oidByUri.set(uri, oid);
  }
  return oidByUri;
}

async function loadDecodedBlobs(ctx: SnapshotContext, oids: readonly string[]): Promise<void> {
  const missing = [...new Set(oids)].filter((oid) => !ctx.oidCache.has(oid));
  if (missing.length === 0) return;
  const raw = await readBlobBytesBatch(ctx.rootDir, missing);
  for (const oid of missing) {
    const bytes = raw.get(oid);
    if (bytes === undefined) throw inputError(`failed to read blob ${oid}`);
    ctx.oidCache.set(oid, decodeUtf8OrBinary(bytes));
  }
}

async function makeOidSnapshot(ctx: SnapshotContext, oidByUri: ReadonlyMap<string, string>, meta: Readonly<Record<string, unknown>>): Promise<Snapshot> {
  const keptEntries: [string, string][] = [];
  const readableOidByUri = new Map<string, string>();
  for (const [uri, oid] of [...oidByUri].sort(byUriAsc)) {
    if (isIgnored(uri, ctx.ignore)) continue;
    if (isDocUri(uri, ctx.docExtensions) || ctx.includeState) {
      keptEntries.push([uri, oid]);
      readableOidByUri.set(uri, oid);
    } else if (SPECIAL_STATE_URIS.has(uri) || uri === ctx.configUri) {
      readableOidByUri.set(uri, oid);
    }
  }
  await loadDecodedBlobs(ctx, [...readableOidByUri.values()]);
  const nodes: Node[] = keptEntries.map(([uri, oid]) => {
    const decoded = ctx.oidCache.get(oid);
    if (decoded === undefined) throw inputError(`failed to decode blob ${oid}`, uri);
    return { uri, kind: isDocUri(uri, ctx.docExtensions) ? "doc" : "state", digest: decoded.digest };
  });
  return {
    nodes,
    readContent: async (uri) => {
      const oid = readableOidByUri.get(uri);
      return oid === undefined ? undefined : ctx.oidCache.get(oid)?.text;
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

async function makeWorktreeSnapshot(ctx: SnapshotContext, meta: Readonly<Record<string, unknown>>): Promise<Snapshot> {
  const [index, dirty, others] = await Promise.all([
    runGit(ctx.rootDir, ["ls-files", "-s", "-z"]),
    runGit(ctx.rootDir, ["diff-files", "--name-only", "-z"]),
    runGit(ctx.rootDir, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);
  if (!index.ok) throw inputError(`git ls-files failed: ${index.error.trim()}`);
  if (!dirty.ok) throw inputError(`git diff-files failed: ${dirty.error.trim()}`);
  if (!others.ok) throw inputError(`git ls-files --others failed: ${others.error.trim()}`);
  const tracked = parseGitEntries(index.text, false);
  const dirtyUris = new Set(dirty.text.split("\0").filter((entry) => entry !== ""));
  const cleanReadableOid = new Map<string, string>();
  const diskReadable = new Set<string>();
  const keptUris = new Set<string>();
  const track = (uri: string, oid?: string): void => {
    if (isIgnored(uri, ctx.ignore)) return;
    const keep = isDocUri(uri, ctx.docExtensions) || ctx.includeState;
    if (!keep && !SPECIAL_STATE_URIS.has(uri) && uri !== ctx.configUri) return;
    if (keep) keptUris.add(uri);
    if (oid !== undefined && !dirtyUris.has(uri)) cleanReadableOid.set(uri, oid);
    else diskReadable.add(uri);
  };
  for (const [uri, oid] of tracked) track(uri, oid);
  for (const entry of others.text.split("\0")) if (entry !== "") track(entry);
  await loadDecodedBlobs(ctx, [...cleanReadableOid.values()]);
  const diskCache = new Map<string, DecodedContent | undefined>();
  const readDiskDecoded = async (uri: string): Promise<DecodedContent | undefined> => {
    if (diskCache.has(uri)) return diskCache.get(uri);
    const bytes = await readWorktreeFile(ctx.rootDir, uri);
    const decoded = bytes === undefined ? undefined : decodeUtf8OrBinary(bytes);
    diskCache.set(uri, decoded);
    return decoded;
  };
  const nodes: Node[] = [];
  for (const uri of [...keptUris].sort()) {
    const cleanOid = cleanReadableOid.get(uri);
    const decoded = cleanOid !== undefined ? ctx.oidCache.get(cleanOid) : await readDiskDecoded(uri);
    if (decoded !== undefined) nodes.push({ uri, kind: isDocUri(uri, ctx.docExtensions) ? "doc" : "state", digest: decoded.digest });
  }
  return {
    nodes,
    readContent: async (uri) => {
      const cleanOid = cleanReadableOid.get(uri);
      if (cleanOid !== undefined) return ctx.oidCache.get(cleanOid)?.text;
      return diskReadable.has(uri) ? (await readDiskDecoded(uri))?.text : undefined;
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

const gitMeta = (target: GitTarget): Readonly<Record<string, unknown>> =>
  typeof target === "object"
    ? { origin: "git-rev", rev: target.rev }
    : { origin: target === "staged" ? "git-staged" : "git-worktree" };

async function isUnbornHead(rootDir: string): Promise<boolean> {
  const [sym, head] = await Promise.all([
    runGit(rootDir, ["symbolic-ref", "-q", "HEAD"]),
    runGit(rootDir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]),
  ]);
  return sym.ok && !head.ok;
}

async function materialize(ctx: SnapshotContext, target: GitTarget): Promise<Snapshot> {
  if (typeof target === "object") {
    const tree = await runGit(ctx.rootDir, ["ls-tree", "-r", "-z", target.rev]);
    if (!tree.ok) {
      if (target.rev === "HEAD" && (await isUnbornHead(ctx.rootDir))) {
        return { nodes: [], readContent: async () => undefined, meta: gitMeta(target) };
      }
      throw inputError(`cannot read rev "${target.rev}": ${tree.error.trim()}`);
    }
    return makeOidSnapshot(ctx, parseGitEntries(tree.text, true), gitMeta(target));
  }
  if (target === "staged") {
    const index = await runGit(ctx.rootDir, ["ls-files", "-s", "-z"]);
    if (!index.ok) throw inputError(`git ls-files failed: ${index.error.trim()}`);
    return makeOidSnapshot(ctx, parseGitEntries(index.text, false), gitMeta(target));
  }
  return makeWorktreeSnapshot(ctx, gitMeta(target));
}

async function readTargetConfig(rootDir: string, target: GitTarget, configUri: string): Promise<string | undefined> {
  if (target === "worktree") { const b = await readWorktreeFile(rootDir, configUri); return b === undefined ? undefined : decodeUtf8OrBinary(b).text; }
  const res = await runGit(rootDir, ["show", target === "staged" ? `:${configUri}` : `${target.rev}:${configUri}`]);
  return res.ok ? res.text : undefined;
}

export async function loadGitRunInput(config: GitInputConfig): Promise<RunInput> {
  await assertWorkTree(config.rootDir);
  const target = config.target ?? "worktree", configUri = config.configUri ?? "reactor.toml";
  const ws = config.docExtensions === undefined || config.ignoreDirs === undefined
    ? parseWorkspaceInputToml(await readTargetConfig(config.rootDir, target, configUri)) : {};
  const ctx: SnapshotContext = {
    rootDir: config.rootDir, includeState: config.includeState === true, configUri,
    docExtensions: config.docExtensions ?? ws.docExtensions,
    ignore: new Set(config.ignoreDirs ?? ws.ignoreDirs ?? DEFAULT_IGNORE_DIRS), oidCache: new Map<string, DecodedContent>(),
  };
  const snapshot = await materialize(ctx, target);
  const base = config.base === undefined ? undefined : await materialize(ctx, config.base);
  const historyLimit = config.historyLimit ?? 0;
  const history = historyLimit > 0
    ? await loadHistory(ctx.rootDir, typeof target === "object" ? target.rev : "HEAD", historyLimit, ctx.ignore, typeof target === "object")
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
    const cleanup = ctx.input.register("git", () => loadGitRunInput(config));
    ctx.effect(() => () => {
      cleanup();
    });
  },
});
