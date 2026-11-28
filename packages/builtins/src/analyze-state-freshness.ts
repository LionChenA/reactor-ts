import type { ChangeSet, Diagnostic, Edge, Node, RunInput } from "@reactor/core";
import { definePlugin } from "@reactor/core";
import { readFrontmatter } from "./extract-doc-links";

export interface StateFreshnessConfig {
  readonly coChangeLevel?: "error" | "warn";
  readonly enforceReverseCoChange?: boolean;
  readonly maxCommitTouchSize?: number;
  readonly implicitCouplingMinSupport?: number;
  readonly implicitCouplingMinConfidence?: number;
}

type NodeKind = Node["kind"];

interface PairStats {
  readonly nDs: number;
  readonly nS: number;
  readonly conf: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripFrontmatter(content: string): string {
  const frontmatter = readFrontmatter(content);
  if (frontmatter === null) return content.trim();
  return content.split("\n").slice(frontmatter.bodyLine - 1).join("\n").trim();
}

function buildPairStats(
  history: readonly ChangeSet[],
  maxTouch: number,
  kindOf: (uri: string) => NodeKind | undefined,
): (docUri: string, stateUri: string) => PairStats {
  const stateTouches = new Map<string, number>();
  const pairTouches = new Map<string, number>();
  for (const commit of history) {
    const touched = [...new Set(commit.touchedUris)];
    if (touched.length < 1 || touched.length > maxTouch) continue;
    const states = touched.filter((uri) => kindOf(uri) === "state");
    const docs = touched.filter((uri) => kindOf(uri) === "doc");
    for (const state of states) stateTouches.set(state, (stateTouches.get(state) ?? 0) + 1);
    for (const state of states) {
      for (const doc of docs) {
        const key = `${doc}\u0000${state}`;
        pairTouches.set(key, (pairTouches.get(key) ?? 0) + 1);
      }
    }
  }
  return (docUri, stateUri) => {
    const nS = stateTouches.get(stateUri) ?? 0;
    const nDs = pairTouches.get(`${docUri}\u0000${stateUri}`) ?? 0;
    return { nDs, nS, conf: nS > 0 ? nDs / nS : 0 };
  };
}

async function ackSilenced(edge: Edge, digest: string, docSnap: Node, input: RunInput): Promise<boolean> {
  const content = docSnap.content ?? (await input.snapshot.readContent(docSnap.uri));
  if (content === undefined) return false;
  const frontmatter = readFrontmatter(content);
  if (frontmatter === null) return false;
  const ack = frontmatter.data["ack"];
  if (!isRecord(ack)) return false;
  const rawTarget = edge.meta?.["rawTarget"];
  const keys = [edge.to.uri, ...(typeof rawTarget === "string" ? [rawTarget] : [])];
  return keys.some((key) => {
    const value = ack[key];
    return typeof value === "string" && value === digest;
  });
}

export const stateFreshnessAnalyzerPlugin = definePlugin<StateFreshnessConfig | undefined>({
  name: "analyze-state-freshness",
  apply(ctx, config) {
    ctx.stage.analyze(async ({ edges, nodes, input }) => {
      const diagnostics: Diagnostic[] = [];
      const docStateEdges = edges.filter((edge) => edge.kind === "doc-state");
      const snapByUri = new Map(input.snapshot.nodes.map((node) => [node.uri, node]));
      const baseByUri = input.base === undefined ? undefined : new Map(input.base.nodes.map((node) => [node.uri, node]));

      const docUris = new Set(input.snapshot.nodes.filter((node) => node.kind === "doc").map((node) => node.uri));
      const hasStateNodes = input.snapshot.nodes.some((node) => node.kind === "state");
      if (docStateEdges.length > 0 && !hasStateNodes && docStateEdges.some((edge) => !docUris.has(edge.to.uri))) {
        diagnostics.push({
          code: "state/state-nodes-missing",
          level: "warn",
          at: { uri: "snapshot" },
          message: "doc-state anchors present but snapshot contains no state nodes",
          hint: "Enable includeState: true in input adapter config so state file digests are loaded.",
        });
        return diagnostics;
      }

      const kindByUri = new Map<string, NodeKind>();
      for (const node of input.snapshot.nodes) kindByUri.set(node.uri, node.kind);
      for (const node of input.base?.nodes ?? []) if (!kindByUri.has(node.uri)) kindByUri.set(node.uri, node.kind);
      const pairStatsFor = input.history === undefined || input.history.length === 0
        ? undefined
        : buildPairStats(input.history, config?.maxCommitTouchSize ?? 30, (uri) => kindByUri.get(uri));

      for (const edge of docStateEdges) {
        if (snapByUri.has(edge.to.uri)) continue;
        const deleted = baseByUri?.has(edge.to.uri) === true;
        diagnostics.push({
          code: deleted ? "state/deleted-anchor" : "state/broken-anchor",
          level: "error",
          at: edge.from,
          related: [edge.to],
          message: deleted
            ? `anchored state "${edge.to.uri}" existed at base but is missing from the snapshot`
            : `anchored state "${edge.to.uri}" is missing from the snapshot`,
        });
      }

      const base = input.base;
      if (base !== undefined && baseByUri !== undefined) {
        for (const edge of docStateEdges) {
          const stateSnap = snapByUri.get(edge.to.uri);
          const docSnap = snapByUri.get(edge.from.uri);
          const stateBase = baseByUri.get(edge.to.uri);
          const docBase = baseByUri.get(edge.from.uri);
          if (stateSnap === undefined || docSnap === undefined || stateBase === undefined || docBase === undefined) continue;
          const stateChanged = stateBase.digest !== stateSnap.digest;
          const docChanged = docBase.digest !== docSnap.digest;
          if (stateChanged && !docChanged) {
            const silenced = edge.rel === "anchors" && (await ackSilenced(edge, stateSnap.digest, docSnap, input));
            if (!silenced && edge.rel === "anchors") {
              if (edge.meta?.["coChange"] === true) {
                diagnostics.push({
                  code: "state/co-change-missing",
                  level: config?.coChangeLevel ?? "error",
                  at: edge.from,
                  related: [edge.to],
                  message: `anchored state "${edge.to.uri}" changed since base but the doc did not change despite co_change: true`,
                });
              } else {
                let message = `anchored state "${edge.to.uri}" changed since base but this doc did not`;
                const pair = pairStatsFor?.(edge.from.uri, edge.to.uri);
                if (pair !== undefined && pair.nDs > 0 && pair.nS > 0) {
                  message += ` [history: co-changed ${pair.nDs}/${pair.nS} commits, conf=${pair.conf.toFixed(2)}]`;
                }
                diagnostics.push({ code: "state/stale-doc", level: "warn", at: edge.from, related: [edge.to], message });
              }
            } else if (!silenced && edge.rel === "mentions-state") {
              diagnostics.push({
                code: "state/mentioned-state-changed",
                level: "info",
                at: edge.from,
                related: [edge.to],
                message: `mentioned state "${edge.to.uri}" changed since base`,
              });
            }
          }
          if (
            config?.enforceReverseCoChange === true && docChanged && !stateChanged
            && edge.rel === "anchors" && edge.meta?.["coChange"] === true
          ) {
            const baseContent = docBase.content ?? (await base.readContent(docBase.uri));
            const snapContent = docSnap.content ?? (await input.snapshot.readContent(docSnap.uri));
            if (baseContent !== undefined && snapContent !== undefined && stripFrontmatter(baseContent) !== stripFrontmatter(snapContent)) {
              diagnostics.push({
                code: "state/reverse-co-change-missing",
                level: "warn",
                at: edge.from,
                related: [edge.to],
                message: `doc prose changed since base but co_change-flagged state "${edge.to.uri}" did not`,
              });
            }
          }
        }
      }

      if (base !== undefined && baseByUri !== undefined && pairStatsFor !== undefined) {
        const anchored = new Set(docStateEdges.map((edge) => `${edge.from.uri}\u0000${edge.to.uri}`));
        const minSupport = config?.implicitCouplingMinSupport ?? 3;
        const minConfidence = config?.implicitCouplingMinConfidence ?? 0.60;
        for (const doc of nodes) {
          if (doc.kind !== "doc") continue;
          const docSnap = snapByUri.get(doc.uri);
          const docBase = baseByUri.get(doc.uri);
          if (docSnap === undefined || docBase === undefined || docBase.digest !== docSnap.digest) continue;
          for (const state of input.snapshot.nodes) {
            if (state.kind !== "state") continue;
            if (anchored.has(`${doc.uri}\u0000${state.uri}`)) continue;
            const stateBase = baseByUri.get(state.uri);
            if (stateBase !== undefined && stateBase.digest === state.digest) continue;
            const pair = pairStatsFor(doc.uri, state.uri);
            if (pair.nDs >= minSupport && pair.conf >= minConfidence) {
              diagnostics.push({
                code: "state/implicit-co-change",
                level: "info",
                at: { uri: doc.uri },
                related: [{ uri: state.uri }],
                message: `"${doc.uri}" and "${state.uri}" co-changed in history (co-changed ${pair.nDs}/${pair.nS} commits, conf=${pair.conf.toFixed(2)}) but no doc-state anchor links them`,
              });
            }
          }
        }
      }

      return diagnostics;
    });
  },
});
