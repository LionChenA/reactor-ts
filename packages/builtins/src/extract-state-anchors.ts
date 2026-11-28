import { dirname, join, normalize } from "node:path/posix";
import type { Edge, Location, Node, RunInput } from "@reactor/core";
import { definePlugin } from "@reactor/core";
import { readFrontmatter } from "./extract-doc-links";

export interface StateAnchorsConfig {
  readonly packageAliases?: Readonly<Record<string, string>>;
  readonly enableBacktickMentions?: boolean;
}

const FENCE = /^\s*(```|~~~)/;
const INLINE_CODE = /`[^`]*`/g;
const BACKTICK_SPAN = /`([^`\n]+)`/g;
const ANCHORS_RELATION = /\[anchors::\s*(\[\[([^\]]+)\]\]|\[[^\]]*\]\(([^)]*)\))\]/g;
const EXTERNAL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

interface RawAnchor {
  readonly target: string;
  readonly source: "frontmatter" | "inline" | "backtick";
  readonly rel: "anchors" | "mentions-state";
  readonly coChange: boolean;
  readonly symbol?: string;
  readonly line?: number;
}

interface ExtractEnv {
  readonly aliases: Readonly<Record<string, string>>;
  readonly backtickMentions: boolean;
  readonly snapshotUris: ReadonlySet<string>;
  readonly stateUris: ReadonlySet<string>;
}

function isAnchorObject(value: unknown): value is { readonly path: unknown; readonly symbol?: unknown; readonly co_change?: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "path" in value;
}

function frontmatterAnchors(data: Record<string, unknown>): readonly RawAnchor[] {
  const value = data["anchors"];
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  const anchors: RawAnchor[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      anchors.push({ target: item, source: "frontmatter", rel: "anchors", coChange: false });
    } else if (isAnchorObject(item) && typeof item.path === "string") {
      const symbol = typeof item.symbol === "string" ? item.symbol : undefined;
      anchors.push({
        target: item.path,
        source: "frontmatter",
        rel: "anchors",
        coChange: item.co_change === true,
        ...(symbol === undefined ? {} : { symbol }),
      });
    }
  }
  return anchors;
}

function expandAlias(raw: string, aliases: Readonly<Record<string, string>>): string {
  for (const key of Object.keys(aliases).sort((a, b) => b.length - a.length)) {
    const mapped = aliases[key];
    if (mapped === undefined) continue;
    if (raw === key) return mapped;
    if (raw.startsWith(`${key}/`)) return `${mapped}${raw.slice(key.length)}`;
  }
  return raw;
}

function splitAnchor(raw: string): { readonly path: string; readonly anchor?: string } {
  const hash = raw.indexOf("#");
  if (hash < 0) return { path: raw };
  const anchor = raw.slice(hash + 1);
  return anchor === "" ? { path: raw.slice(0, hash) } : { path: raw.slice(0, hash), anchor };
}

// ponytail: doc-relative wins only for "./"-prefixed targets or when the doc-dir-joined path
// exists in the snapshot; everything else normalizes against the repo root — upgrade to explicit
// base-url frontmatter only if a corpus ever needs roots outside the repo.
function resolveTarget(fromUri: string, raw: string, env: ExtractEnv): { readonly path: string; readonly anchor?: string } | undefined {
  if (EXTERNAL_SCHEME.test(raw)) return undefined;
  const { path, anchor } = splitAnchor(raw);
  if (path === "") return undefined;
  const expanded = expandAlias(path, env.aliases);
  const docRelative = normalize(join(dirname(fromUri), expanded));
  const rootRelative = normalize(expanded);
  const resolved = expanded.startsWith("./") || expanded.startsWith("../") || (docRelative !== rootRelative && env.snapshotUris.has(docRelative))
    ? docRelative
    : rootRelative;
  if (resolved === ".." || resolved.startsWith("../")) return undefined;
  return { path: resolved, ...(anchor === undefined ? {} : { anchor }) };
}

function extractDocEdges(node: Node, content: string, env: ExtractEnv): readonly Edge[] {
  const frontmatter = readFrontmatter(content);
  const bodyStart = frontmatter === null ? 1 : frontmatter.bodyLine;
  const anchors: RawAnchor[] = frontmatter === null ? [] : [...frontmatterAnchors(frontmatter.data)];
  let inFence = false;
  for (const [index, line] of content.split("\n").entries()) {
    const lineNo = index + 1;
    if (lineNo < bodyStart) continue;
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const withoutCode = line.replace(INLINE_CODE, (match) => " ".repeat(match.length));
    withoutCode.replace(ANCHORS_RELATION, (match, _inner: string, wiki: string | undefined, md: string | undefined) => {
      const picked = wiki !== undefined ? wiki.split("|")[0] : md;
      if (picked !== undefined && picked !== "") {
        anchors.push({ target: picked, source: "inline", rel: "anchors", coChange: false, line: lineNo });
      }
      return " ".repeat(match.length);
    });
    if (env.backtickMentions) {
      const mentionsSource = line.replace(ANCHORS_RELATION, (match) => " ".repeat(match.length));
      for (const match of mentionsSource.matchAll(BACKTICK_SPAN)) {
        const candidate = match[1];
        if (candidate !== undefined && candidate !== "") {
          anchors.push({ target: candidate, source: "backtick", rel: "mentions-state", coChange: false, line: lineNo });
        }
      }
    }
  }
  const edges: Edge[] = [];
  // Dedup keeps the first occurrence per (from.uri, to.uri, to.anchor, rel). Anchors are collected
  // frontmatter-first then by ascending line, so the kept edge is the earliest; only frontmatter
  // can carry coChange: true and it always precedes body duplicates, so no coChange merge is needed.
  const seen = new Set<string>();
  for (const anchor of anchors) {
    const target = resolveTarget(node.uri, anchor.target, env);
    if (target === undefined) continue;
    if (anchor.rel === "mentions-state" && !env.stateUris.has(target.path)) continue;
    const toAnchor = target.anchor ?? anchor.symbol;
    const key = `${node.uri}\u0000${target.path}\u0000${toAnchor ?? ""}\u0000${anchor.rel}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const from: Location = anchor.line === undefined
      ? { uri: node.uri }
      : { uri: node.uri, lineStart: anchor.line, lineEnd: anchor.line };
    edges.push({
      from,
      to: toAnchor === undefined ? { uri: target.path } : { uri: target.path, anchor: toAnchor },
      kind: "doc-state",
      rel: anchor.rel,
      meta: { source: anchor.source, coChange: anchor.coChange },
    });
  }
  return edges;
}

export const stateAnchorsExtractorPlugin = definePlugin<StateAnchorsConfig | undefined>({
  name: "extract-state-anchors",
  apply(ctx, config) {
    const aliases: Readonly<Record<string, string>> = config?.packageAliases ?? {};
    const backtickMentions = config?.enableBacktickMentions === true;
    ctx.stage.extract(async (nodes, input: RunInput) => {
      const snapshotUris = new Set<string>();
      const stateUris = new Set<string>();
      for (const snapNode of input.snapshot.nodes) {
        snapshotUris.add(snapNode.uri);
        if (snapNode.kind === "state") stateUris.add(snapNode.uri);
      }
      const env: ExtractEnv = { aliases, backtickMentions, snapshotUris, stateUris };
      const edges: Edge[] = [];
      for (const node of nodes) {
        if (node.kind !== "doc") continue;
        const content = node.content ?? (await input.snapshot.readContent(node.uri));
        if (content === undefined) continue;
        edges.push(...extractDocEdges(node, content, env));
      }
      return edges;
    });
  },
});
