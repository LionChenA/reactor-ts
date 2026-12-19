import type { Diagnostic, Edge, Location, Node, Snapshot } from "@reactor/core";
import { definePlugin } from "@reactor/core";

export interface GraphService {
  update(nodes: readonly Node[], edges: readonly Edge[]): void;
  ensureIndexed(nodes: readonly Node[], edges: readonly Edge[]): void;
  hasNode(uri: string): boolean;
  getNode(uri: string): Node | undefined;
  nodes(): readonly Node[];
  edges(): readonly Edge[];
  outgoing(uri: string, rels?: readonly string[]): readonly Edge[];
  incoming(uri: string, rels?: readonly string[]): readonly Edge[];
  neighbors(target: string | Location, dir: "out" | "in" | "both", rels?: readonly string[]): readonly Edge[];
  isReachable(fromUri: string, toUri: string, rels?: readonly string[]): boolean;
  findCycles(rels?: readonly string[]): readonly (readonly string[])[];
}

export interface GraphServiceConfig {
  readonly acyclicRels?: readonly string[];
  readonly checkBrokenLinks?: boolean;
  readonly checkBrokenStateLinks?: boolean;
}

const DEFAULT_ACYCLIC_RELS: readonly string[] = ["depends_on", "basis", "supersedes"];
const FENCE = /^\s*(```+|~~~+)/;
const BLOCK_SLUG = /\s+\^([a-zA-Z0-9][a-zA-Z0-9-_]*)\s*$/;
const EMPTY_SLUGS: ReadonlySet<string> = new Set();

declare module "@reactor/core" { interface Services { graph: GraphService; } }

function appendEdge(map: Map<string, Edge[]>, key: string, edge: Edge): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [edge]); else list.push(edge);
}

const filterByRels = (edges: Edge[] | undefined, rels?: readonly string[]): readonly Edge[] =>
  edges === undefined ? [] : rels === undefined ? [...edges] : edges.filter((e) => rels.includes(e.rel));

function normalizeAnchor(anchor: string | undefined): string | undefined {
  return anchor === undefined || anchor === "" ? undefined : anchor.startsWith("#") ? anchor.slice(1) : anchor;
}

function parseTarget(target: string | Location): { readonly uri: string; readonly anchor: string | undefined } {
  if (typeof target !== "string") return { uri: target.uri, anchor: normalizeAnchor(target.anchor) };
  const hash = target.indexOf("#");
  return hash < 0 ? { uri: target, anchor: undefined } : { uri: target.slice(0, hash), anchor: normalizeAnchor(target.slice(hash + 1)) };
}

const addSlug = (out: Set<string>, raw: string): void => {
  const slug = raw.startsWith("^") ? raw.slice(1) : raw;
  if (slug !== "") out.add(slug);
};

function blocksFromMeta(meta: Readonly<Record<string, unknown>> | undefined): ReadonlySet<string> | undefined {
  const raw = meta?.["blocks"];
  if (typeof raw !== "object" || raw === null) return undefined;
  const slugs = new Set<string>();
  const push = (val: unknown): void => { if (typeof val === "string") addSlug(slugs, val); };
  if (raw instanceof Set) raw.forEach(push);
  else if (Array.isArray(raw)) raw.forEach((item) => {
    if (typeof item === "string") push(item);
    else if (typeof item === "object" && item !== null) {
      const rec = Object.fromEntries(Object.entries(item));
      push(rec["slug"] ?? rec["id"] ?? rec["anchor"]);
    }
  });
  else Object.keys(raw).forEach(push);
  return slugs;
}

function extractBlockSlugs(content: string): ReadonlySet<string> {
  const slugs = new Set<string>();
  let fence: string | undefined;
  for (const line of content.split("\n")) {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      const marker = fenceMatch[1][0];
      if (fence === undefined) { fence = marker; continue; }
      if (marker === fence) { fence = undefined; continue; }
    }
    if (fence !== undefined) continue;
    const match = BLOCK_SLUG.exec(line);
    if (match?.[1] !== undefined) slugs.add(match[1]);
  }
  return slugs;
}

function cycleKey(cycle: readonly string[]): string {
  let best = cycle.join("|");
  for (let i = 1; i < cycle.length; i++) {
    const rotated = [...cycle.slice(i), ...cycle.slice(0, i)].join("|");
    if (rotated < best) best = rotated;
  }
  return best;
}

export function createGraphService(): GraphService {
  let lastNodes: readonly Node[] | undefined;
  let lastEdges: readonly Edge[] | undefined;
  let nodeList: readonly Node[] = [];
  let edgeList: readonly Edge[] = [];
  let nodeByUri = new Map<string, Node>();
  let out = new Map<string, Edge[]>();
  let incoming = new Map<string, Edge[]>();
  const applyUpdate = (nodes: readonly Node[], edges: readonly Edge[]): void => {
    lastNodes = nodes; lastEdges = edges; nodeList = [...nodes]; edgeList = [...edges];
    nodeByUri = new Map(nodes.map((node) => [node.uri, node]));
    const nextOut = new Map<string, Edge[]>();
    const nextIn = new Map<string, Edge[]>();
    for (const edge of edges) { appendEdge(nextOut, edge.from.uri, edge); appendEdge(nextIn, edge.to.uri, edge); }
    out = nextOut; incoming = nextIn;
  };
  return {
    update: applyUpdate,
    ensureIndexed(nodes, edges) { if (lastNodes !== nodes || lastEdges !== edges) applyUpdate(nodes, edges); },
    hasNode: (uri) => nodeByUri.has(uri),
    getNode: (uri) => nodeByUri.get(uri),
    nodes: () => [...nodeList],
    edges: () => [...edgeList],
    outgoing: (uri, rels) => filterByRels(out.get(uri), rels),
    incoming: (uri, rels) => filterByRels(incoming.get(uri), rels),
    neighbors(target, dir, rels) {
      const { uri, anchor } = parseTarget(target);
      const outEdges = dir === "in" ? [] : filterByRels(out.get(uri), rels).filter((e) => anchor === undefined || normalizeAnchor(e.from.anchor) === anchor);
      const inEdges = dir === "out" ? [] : filterByRels(incoming.get(uri), rels).filter((e) => anchor === undefined || normalizeAnchor(e.to.anchor) === anchor);
      return dir === "out" ? outEdges : dir === "in" ? inEdges : [...new Set([...outEdges, ...inEdges])];
    },
    isReachable(fromUri, toUri, rels) {
      if (fromUri === toUri) return true;
      const visited = new Set<string>([fromUri]);
      const queue = [fromUri];
      for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
        if (current === undefined) break;
        for (const edge of filterByRels(out.get(current), rels)) {
          if (edge.to.uri === toUri) return true;
          if (!visited.has(edge.to.uri)) { visited.add(edge.to.uri); queue.push(edge.to.uri); }
        }
      }
      return false;
    },
    findCycles(rels) {
      const sorted = [...nodeByUri.keys()].sort();
      const adj = new Map(sorted.map((uri) => [uri, filterByRels(out.get(uri), rels).map((e) => e.to.uri).sort()]));
      const state = new Map<string, 0 | 1 | 2>(sorted.map((uri) => [uri, 0]));
      const stack: string[] = [];
      const cycles = new Map<string, readonly string[]>();
      const visit = (uri: string): void => {
        state.set(uri, 1); stack.push(uri);
        for (const next of adj.get(uri) ?? []) {
          const s = state.get(next);
          if (s === 0) visit(next);
          else if (s === 1) {
            const cycle = stack.slice(stack.indexOf(next));
            const key = cycleKey(cycle);
            if (!cycles.has(key)) cycles.set(key, cycle);
          }
        }
        stack.pop(); state.set(uri, 2);
      };
      for (const uri of sorted) if (state.get(uri) === 0) visit(uri);
      return [...cycles.values()].sort((a, b) => cycleKey(a).localeCompare(cycleKey(b)));
    },
  };
}

const errorDiag = (code: string, at: Location, relUri: string, message: string): Diagnostic =>
  ({ code, level: "error", at, related: [{ uri: relUri }], message });

export const graphServicePlugin = definePlugin<GraphServiceConfig>({
  name: "service-graph",
  apply(ctx, config = {}) {
    const graph = createGraphService();
    ctx.provide("graph", graph);
    const acyclicRels = config.acyclicRels ?? DEFAULT_ACYCLIC_RELS;
    const checkBrokenLinks = config.checkBrokenLinks !== false;
    const checkBrokenStateLinks = config.checkBrokenStateLinks === true;
    const blockCache = new Map<Snapshot, Map<string, ReadonlySet<string>>>();
    const blocksFor = async (docNode: Node, snapshot: Snapshot): Promise<ReadonlySet<string>> => {
      const fromMeta = blocksFromMeta(docNode.meta);
      if (fromMeta !== undefined) return fromMeta;
      let snapCache = blockCache.get(snapshot);
      if (snapCache === undefined) blockCache.set(snapshot, (snapCache = new Map()));
      const key = `${docNode.uri}\u0000${docNode.digest}`;
      const cached = snapCache.get(key);
      if (cached !== undefined) return cached;
      const content = docNode.content ?? (await snapshot.readContent(docNode.uri));
      const slugs = content === undefined ? EMPTY_SLUGS : extractBlockSlugs(content);
      snapCache.set(key, slugs);
      return slugs;
    };
    const unregisterAnalyze = ctx.stage.analyze(async ({ nodes, edges, input }) => {
      graph.ensureIndexed(nodes, edges);
      const diagnostics: Diagnostic[] = [];
      const checkAnchor = async (docNode: Node, rawAnchor: string | undefined, at: Location, prefix: string) => {
        const anchor = normalizeAnchor(rawAnchor);
        if (anchor?.startsWith("^") && !(await blocksFor(docNode, input.snapshot)).has(anchor.slice(1))) {
          diagnostics.push(errorDiag("graph/broken-anchor", at, docNode.uri, `broken anchor: ${prefix} "${docNode.uri}#${anchor}" which does not exist`));
        }
      };
      const snapshotDocs = new Set(input.snapshot.nodes.filter((n) => n.kind === "doc").map((n) => n.uri));
      if (checkBrokenLinks) {
        for (const edge of edges) {
          if (edge.kind === "doc-doc") {
            const target = graph.getNode(edge.to.uri);
            if (target === undefined) {
              if (edge.rel === "mentions" && snapshotDocs.has(edge.to.uri)) continue;
              diagnostics.push(errorDiag("graph/broken-link", edge.from, edge.to.uri, `broken link: rel "${edge.rel}" points to "${edge.to.uri}" which is not in the node set`));
            } else if (target.kind === "doc") await checkAnchor(target, edge.to.anchor, edge.from, `rel "${edge.rel}" points to`);
          } else if (edge.meta?.["origin"] === "code-todo") {
            const docNode = graph.getNode(edge.from.uri);
            if (docNode === undefined || docNode.kind !== "doc") diagnostics.push(errorDiag("graph/broken-link", edge.to, edge.from.uri, `broken link: code-todo references "${edge.from.uri}" which is not in the doc node set`));
            else await checkAnchor(docNode, edge.from.anchor, edge.to, "code-todo references");
          } else if (checkBrokenStateLinks && !graph.hasNode(edge.to.uri)) {
            diagnostics.push(errorDiag("graph/broken-link", edge.from, edge.to.uri, `broken link: rel "${edge.rel}" points to state "${edge.to.uri}" which is not in the node set`));
          }
        }
      }
      for (const cycle of graph.findCycles(acyclicRels)) {
        const [head, ...rest] = cycle;
        if (head !== undefined) diagnostics.push({ code: "graph/cycle", level: "error", at: { uri: head }, ...(rest.length > 0 && { related: rest.map((uri) => ({ uri })) }), message: `cycle over acyclic rels: ${[...cycle, head].join(" -> ")}` });
      }
      return diagnostics;
    });
    ctx.effect(() => () => { unregisterAnalyze(); blockCache.clear(); });
  },
});
