import type { Diagnostic, Edge, Node } from "@reactor/core";
import { definePlugin } from "@reactor/core";

export interface GraphService {
  update(nodes: readonly Node[], edges: readonly Edge[]): void;
  hasNode(uri: string): boolean;
  outgoing(uri: string, rels?: readonly string[]): readonly Edge[];
  incoming(uri: string, rels?: readonly string[]): readonly Edge[];
  isReachable(fromUri: string, toUri: string, rels?: readonly string[]): boolean;
  findCycles(rels?: readonly string[]): readonly (readonly string[])[];
}

export interface GraphServiceConfig {
  readonly acyclicRels?: readonly string[];
  readonly checkBrokenLinks?: boolean;
}

const DEFAULT_ACYCLIC_RELS: readonly string[] = ["depends_on", "basis", "supersedes"];

declare module "@reactor/core" {
  interface Services {
    graph: GraphService;
  }
}

function appendEdge(map: Map<string, Edge[]>, key: string, edge: Edge): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [edge]);
  else list.push(edge);
}

function filterByRels(edges: Edge[] | undefined, rels: readonly string[] | undefined): readonly Edge[] {
  if (edges === undefined) return [];
  if (rels === undefined) return [...edges];
  return edges.filter((edge) => rels.includes(edge.rel));
}

function cycleKey(cycle: readonly string[]): string {
  let best = cycle.join("|");
  for (let rotation = 1; rotation < cycle.length; rotation++) {
    const rotated = [...cycle.slice(rotation), ...cycle.slice(0, rotation)].join("|");
    if (rotated < best) best = rotated;
  }
  return best;
}

export function createGraphService(): GraphService {
  let uris = new Set<string>();
  let out = new Map<string, Edge[]>();
  let incoming = new Map<string, Edge[]>();
  return {
    update(nodes, edges) {
      uris = new Set(nodes.map((node) => node.uri));
      const nextOut = new Map<string, Edge[]>();
      const nextIn = new Map<string, Edge[]>();
      for (const edge of edges) {
        appendEdge(nextOut, edge.from.uri, edge);
        appendEdge(nextIn, edge.to.uri, edge);
      }
      out = nextOut;
      incoming = nextIn;
    },
    hasNode(uri) {
      return uris.has(uri);
    },
    outgoing(uri, rels) {
      return filterByRels(out.get(uri), rels);
    },
    incoming(uri, rels) {
      return filterByRels(incoming.get(uri), rels);
    },
    isReachable(fromUri, toUri, rels) {
      if (fromUri === toUri) return true;
      const visited = new Set<string>([fromUri]);
      const queue = [fromUri];
      while (queue.length > 0) {
        const current = queue.shift();
        if (current === undefined) break;
        for (const edge of filterByRels(out.get(current), rels)) {
          if (edge.to.uri === toUri) return true;
          if (!visited.has(edge.to.uri)) {
            visited.add(edge.to.uri);
            queue.push(edge.to.uri);
          }
        }
      }
      return false;
    },
    findCycles(rels) {
      const sorted = [...uris].sort();
      const adjacency = new Map<string, string[]>();
      for (const uri of sorted) {
        adjacency.set(uri, filterByRels(out.get(uri), rels).map((edge) => edge.to.uri).sort());
      }
      const state = new Map<string, "unvisited" | "in-progress" | "done">();
      for (const uri of sorted) state.set(uri, "unvisited");
      const stack: string[] = [];
      const cycles = new Map<string, readonly string[]>();
      const visit = (uri: string): void => {
        state.set(uri, "in-progress");
        stack.push(uri);
        const targets = adjacency.get(uri);
        if (targets !== undefined) {
          for (const next of targets) {
            const nextState = state.get(next);
            if (nextState === "unvisited") {
              visit(next);
            } else if (nextState === "in-progress") {
              const cycle = stack.slice(stack.indexOf(next));
              const key = cycleKey(cycle);
              if (!cycles.has(key)) cycles.set(key, cycle);
            }
          }
        }
        stack.pop();
        state.set(uri, "done");
      };
      for (const uri of sorted) {
        if (state.get(uri) === "unvisited") visit(uri);
      }
      return [...cycles.values()].sort((a, b) => cycleKey(a).localeCompare(cycleKey(b)));
    },
  };
}

export const graphServicePlugin = definePlugin<GraphServiceConfig>({
  name: "service-graph",
  apply(ctx, config = {}) {
    const graph = createGraphService();
    ctx.provide("graph", graph);
    const acyclicRels = config.acyclicRels ?? DEFAULT_ACYCLIC_RELS;
    const checkBrokenLinks = config.checkBrokenLinks !== false;
    ctx.stage.analyze(({ nodes, edges }) => {
      graph.update(nodes, edges);
      const diagnostics: Diagnostic[] = [];
      if (checkBrokenLinks) {
        const known = new Set(nodes.map((node) => node.uri));
        for (const edge of edges) {
          if (edge.kind !== "doc-doc" || known.has(edge.to.uri)) continue;
          diagnostics.push({
            code: "graph/broken-link",
            level: "error",
            at: edge.from,
            related: [edge.to],
            message: `broken link: rel "${edge.rel}" points to "${edge.to.uri}" which is not in the node set`,
          });
        }
      }
      for (const cycle of graph.findCycles(acyclicRels)) {
        const [head, ...rest] = cycle;
        if (head === undefined) continue;
        diagnostics.push({
          code: "graph/cycle",
          level: "error",
          at: { uri: head },
          ...(rest.length > 0 && { related: rest.map((uri) => ({ uri })) }),
          message: `cycle over acyclic rels: ${[...cycle, head].join(" -> ")}`,
        });
      }
      return diagnostics;
    });
  },
});
