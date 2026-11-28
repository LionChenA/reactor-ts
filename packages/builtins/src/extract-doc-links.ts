import { dirname, join, normalize } from "node:path/posix";
import type { Edge, Node } from "@reactor/core";
import { definePlugin } from "@reactor/core";

export interface DocLinksConfig {
  readonly enablePepHeaders?: boolean;
}

const FENCE = /^\s*(```|~~~)/;
const INLINE_CODE = /`[^`]*`/g;
const TYPED_RELATION = /\[([a-z][a-z0-9_-]*)::\s*(\[\[([^\]]+)\]\]|\[[^\]]*\]\(([^)]*)\))\]/g;
const WIKILINK = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
const MD_LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;
const PEP_HEADER = /^(Requires|Replaces|Superseded-By):\s*(.+)$/;

interface FrontmatterBlock {
  readonly data: Record<string, unknown>;
  readonly bodyLine: number;
}

export function readFrontmatter(content: string): FrontmatterBlock | null {
  if (!content.startsWith("---")) return null;
  const end = content.indexOf("\n---", 3);
  if (end < 0) return null;
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(content.slice(3, end));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) data[key] = value;
  const bodyNewline = content.indexOf("\n", end + 1);
  const bodyLine = bodyNewline < 0 ? Number.POSITIVE_INFINITY : content.slice(0, bodyNewline).split("\n").length + 1;
  return { data, bodyLine };
}

function dependsOnValues(data: Record<string, unknown>): readonly string[] {
  const value = data["depends_on"];
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.filter((item): item is string => typeof item === "string");
}

function splitTarget(raw: string): { readonly path: string; readonly anchor?: string } {
  const hash = raw.indexOf("#");
  if (hash < 0) return { path: raw };
  return { path: raw.slice(0, hash), anchor: raw.slice(hash + 1) };
}

function isLocalMdTarget(raw: string): boolean {
  const lower = raw.toLowerCase();
  if (lower.startsWith("http:") || lower.startsWith("https:") || lower.startsWith("mailto:")) return false;
  const path = splitTarget(raw).path;
  return path !== "" && path.toLowerCase().endsWith(".md");
}

function resolvePath(fromUri: string, raw: string, idIndex: ReadonlyMap<string, string>): string {
  const byId = idIndex.get(raw);
  if (byId !== undefined) return byId;
  return normalize(join(dirname(fromUri), raw));
}

function makeEdge(node: Node, targetUri: string, rel: string, anchor: string | undefined, lineStart: number | undefined): Edge {
  return {
    from: lineStart === undefined ? { uri: node.uri } : { uri: node.uri, lineStart },
    to: anchor === undefined ? { uri: targetUri } : { uri: targetUri, anchor },
    kind: "doc-doc",
    rel,
  };
}

interface LinkResolution {
  readonly idIndex: ReadonlyMap<string, string>;
  readonly pepStems: ReadonlyMap<string, string>;
}

function extractNodeEdges(node: Node, content: string, resolution: LinkResolution, pepHeaders: boolean): Edge[] {
  const frontmatter = readFrontmatter(content);
  const lines = content.split("\n");
  const bodyStart = frontmatter === null ? 1 : frontmatter.bodyLine;
  const edges: Edge[] = [];
  if (frontmatter !== null) {
    for (const raw of dependsOnValues(frontmatter.data)) {
      edges.push(makeEdge(node, resolvePath(node.uri, raw, resolution.idIndex), "depends_on", undefined, undefined));
    }
  }
  if (pepHeaders) {
    for (const [index, line] of lines.entries()) {
      const lineNo = index + 1;
      if (lineNo < bodyStart) continue;
      if (line.trim() === "") break;
      const header = PEP_HEADER.exec(line);
      if (header === null) continue;
      const rel = header[1];
      const value = header[2];
      if (rel === undefined || value === undefined) continue;
      for (const number of value.matchAll(/\d+/g)) {
        const digits = number[0];
        if (digits === undefined) continue;
        const uri = resolution.pepStems.get(`pep-${digits.padStart(4, "0")}`);
        if (uri !== undefined) edges.push(makeEdge(node, uri, rel.toLowerCase(), undefined, undefined));
      }
    }
  }
  const emit = (rel: string, rawTarget: string, lineNo: number): void => {
    const { path, anchor } = splitTarget(rawTarget);
    if (path === "") return;
    edges.push(makeEdge(node, resolvePath(node.uri, path, resolution.idIndex), rel, anchor, lineNo));
  };
  const scanLine = (line: string, lineNo: number): void => {
    let working = line.replace(INLINE_CODE, (match) => " ".repeat(match.length));
    working = working.replace(TYPED_RELATION, (match, rel: string, _inner: string, wiki: string | undefined, md: string | undefined) => {
      const aliased = wiki?.split("|")[0];
      const target = aliased === undefined || aliased === "" ? md : aliased;
      if (rel !== "anchors" && target !== undefined && target !== "") emit(rel, target, lineNo);
      return " ".repeat(match.length);
    });
    working = working.replace(WIKILINK, (match, target: string) => {
      emit("wikilink", target, lineNo);
      return " ".repeat(match.length);
    });
    working = working.replace(MD_LINK, (match, _label: string, target: string) => {
      if (isLocalMdTarget(target)) emit("markdown-link", target, lineNo);
      return " ".repeat(match.length);
    });
  };
  let inFence = false;
  for (const [index, line] of lines.entries()) {
    const lineNo = index + 1;
    if (lineNo < bodyStart) continue;
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    scanLine(line, lineNo);
  }
  return edges;
}

export const docLinksExtractorPlugin = definePlugin<DocLinksConfig>({
  name: "extract-doc-links",
  apply(ctx, config = {}) {
    ctx.stage.extract(async (nodes, input) => {
      const contents = new Map<string, string>();
      for (const node of nodes) {
        if (node.kind !== "doc") continue;
        const content = node.content ?? (await input.snapshot.readContent(node.uri));
        if (content !== undefined) contents.set(node.uri, content);
      }
      const idIndex = new Map<string, string>();
      for (const node of nodes) {
        const content = contents.get(node.uri);
        if (content === undefined) continue;
        const frontmatter = readFrontmatter(content);
        if (frontmatter === null) continue;
        const id = frontmatter.data["id"];
        if (typeof id === "string" && !idIndex.has(id)) idIndex.set(id, node.uri);
      }
      const pepStems = new Map<string, string>();
      for (const node of nodes) {
        const base = node.uri.split("/").at(-1);
        if (base === undefined) continue;
        const stem = base.replace(/\.(md|rst)$/i, "").toLowerCase();
        if (/^pep-\d+$/.test(stem)) pepStems.set(stem, node.uri);
      }
      const edges: Edge[] = [];
      for (const node of nodes) {
        const content = contents.get(node.uri);
        if (content === undefined) continue;
        edges.push(...extractNodeEdges(node, content, { idIndex, pepStems }, config.enablePepHeaders === true));
      }
      return edges;
    });
  },
});
