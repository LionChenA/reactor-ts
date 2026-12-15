import { definePlugin, type Diagnostic, type Location, type RunResult } from "@reactor/core";
import type { PairedAnchorDiffCard } from "./paired-diff";

export type M1OutputFormat = "human" | "text" | "toon" | "json";
export interface M1InitFile { readonly path: string; readonly action: string; }
export interface M1PhaseCount { readonly phase: string; readonly count: number; }
export interface M1InspectBlock { readonly anchor: string; readonly line: number; readonly digest: string; readonly statement: string; }
export interface M1InspectEdge { readonly from: string; readonly rel: string; readonly to: string; readonly state: string; }
export interface M1CheckDiagnostic { readonly code: string; readonly level: string; readonly at: string; readonly related?: string; readonly why: string; readonly hint?: string; }
export interface M1SyncEdge { readonly from: string; readonly rel: string; readonly to: string; readonly from_digest: string; readonly to_digest: string; }

export interface M1InitPayload { readonly command: "init"; readonly ok: boolean; readonly root: string; readonly files: readonly M1InitFile[]; }
export interface M1StatusPayload {
  readonly command: "status"; readonly ok: boolean; readonly doc_tree: string; readonly code_tree: string;
  readonly base_doc_tree: string; readonly base_code_tree: string; readonly open_plans: number;
  readonly stale_1hop: number; readonly code_ahead: number; readonly co_modified: number;
  readonly unrecorded: number; readonly phases: readonly M1PhaseCount[];
}
export interface M1InspectPayload {
  readonly command: "inspect"; readonly ok: boolean; readonly target: string; readonly kind: string; readonly phase: string;
  readonly blocks: readonly M1InspectBlock[]; readonly outgoing: readonly M1InspectEdge[]; readonly incoming: readonly M1InspectEdge[];
}
export interface M1CheckPayload {
  readonly command: "check"; readonly ok: boolean; readonly mode: string; readonly trigger: string;
  readonly nodes: number; readonly edges: number; readonly errors: number; readonly warnings: number;
  readonly diagnostics: readonly M1CheckDiagnostic[]; readonly paired_diffs: readonly PairedAnchorDiffCard[];
}
export interface M1SyncPayload {
  readonly command: "sync"; readonly ok: boolean; readonly reviewed_all: boolean; readonly watermark_advanced: boolean;
  readonly base_doc_tree: string; readonly base_code_tree: string; readonly parent_git_rev: string;
  readonly updated_blocks: number; readonly updated_edges: number; readonly pruned_edges: number; readonly synced: readonly M1SyncEdge[];
}
export type M1CommandPayload = M1InitPayload | M1StatusPayload | M1InspectPayload | M1CheckPayload | M1SyncPayload;
export interface M1CheckRenderMeta { readonly mode?: string; readonly trigger?: string; readonly pairedDiffs?: readonly PairedAnchorDiffCard[]; }

type Scalar = string | number | boolean | undefined;
const checkMetaMap = new WeakMap<RunResult, M1CheckRenderMeta>();
const TOON_QUOTE_RE = /[,:"\\[\]{}#\r\n]|^\s|\s$/;

export function attachCheckRenderMeta(result: RunResult, meta: M1CheckRenderMeta): RunResult {
  checkMetaMap.set(result, meta);
  return result;
}

const optDash = (v: string | undefined): string | undefined => (v === undefined || v === "" || v === "-" ? undefined : v);

function toonCell(val: Scalar): string {
  if (val === undefined || val === "") return "-";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "-";
  if (typeof val === "boolean") return String(val);
  if (val === "-" || TOON_QUOTE_RE.test(val)) {
    const escaped = val.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  return val;
}

function pushToonTable(lines: string[], name: string, cols: readonly string[], rows: readonly (readonly Scalar[])[]): void {
  if (rows.length === 0) { lines.push(`${name}: []`); return; }
  lines.push(`${name}[${rows.length}]{${cols.join(",")}}:`);
  for (const row of rows) lines.push(`  ${row.map(toonCell).join(",")}`);
}

function pushScalarKv(lines: string[], pairs: readonly (readonly [string, Scalar])[]): void {
  for (const [k, v] of pairs) lines.push(`${k}: ${toonCell(v)}`);
}

function assertNever(x: never): never {
  throw new TypeError(`unexpected command payload: ${String(x)}`);
}

function formatToon(payload: M1CommandPayload): string {
  const lines: string[] = [];
  switch (payload.command) {
    case "init":
      pushScalarKv(lines, [["command", "init"], ["ok", payload.ok], ["root", payload.root]]);
      pushToonTable(lines, "files", ["path", "action"], payload.files.map((f) => [f.path, f.action]));
      return lines.join("\n");
    case "status":
      pushScalarKv(lines, [
        ["command", "status"], ["ok", payload.ok], ["doc_tree", payload.doc_tree], ["code_tree", payload.code_tree],
        ["base_doc_tree", payload.base_doc_tree], ["base_code_tree", payload.base_code_tree],
        ["open_plans", payload.open_plans], ["stale_1hop", payload.stale_1hop],
        ["code_ahead", payload.code_ahead], ["co_modified", payload.co_modified], ["unrecorded", payload.unrecorded],
      ]);
      pushToonTable(lines, "phases", ["phase", "count"], payload.phases.map((p) => [p.phase, p.count]));
      return lines.join("\n");
    case "inspect":
      pushScalarKv(lines, [["command", "inspect"], ["ok", payload.ok], ["target", payload.target], ["kind", optDash(payload.kind)], ["phase", optDash(payload.phase)]]);
      pushToonTable(lines, "blocks", ["anchor", "line", "digest", "statement"], payload.blocks.map((b) => [b.anchor, b.line, b.digest, b.statement]));
      pushToonTable(lines, "outgoing", ["from", "rel", "to", "state"], payload.outgoing.map((e) => [e.from, e.rel, e.to, e.state]));
      pushToonTable(lines, "incoming", ["from", "rel", "to", "state"], payload.incoming.map((e) => [e.from, e.rel, e.to, e.state]));
      return lines.join("\n");
    case "check":
      pushScalarKv(lines, [
        ["command", "check"], ["ok", payload.ok], ["mode", payload.mode], ["trigger", payload.trigger],
        ["nodes", payload.nodes], ["edges", payload.edges], ["errors", payload.errors], ["warnings", payload.warnings],
      ]);
      pushToonTable(lines, "diagnostics", ["code", "level", "at", "related", "why", "hint"], payload.diagnostics.map((d) => [d.code, d.level, d.at, optDash(d.related), d.why, optDash(d.hint)]));
      pushToonTable(
        lines,
        "paired_diffs",
        ["from", "line", "to", "state", "from_before_digest", "from_after_digest", "to_before_digest", "to_after_digest", "doc_before", "doc_after", "code_diff"],
        payload.paired_diffs.map((c) => [c.from, c.line, c.to, c.state, optDash(c.fromBeforeDigest), c.fromAfterDigest, optDash(c.toBeforeDigest), c.toAfterDigest, optDash(c.docBefore), optDash(c.docAfter), optDash(c.codeDiff)]),
      );
      return lines.join("\n");
    case "sync":
      pushScalarKv(lines, [
        ["command", "sync"], ["ok", payload.ok], ["reviewed_all", payload.reviewed_all], ["watermark_advanced", payload.watermark_advanced],
        ["base_doc_tree", payload.base_doc_tree], ["base_code_tree", payload.base_code_tree], ["parent_git_rev", optDash(payload.parent_git_rev)],
        ["updated_blocks", payload.updated_blocks], ["updated_edges", payload.updated_edges], ["pruned_edges", payload.pruned_edges],
      ]);
      pushToonTable(lines, "synced", ["from", "rel", "to", "from_digest", "to_digest"], payload.synced.map((s) => [s.from, s.rel, s.to, s.from_digest, s.to_digest]));
      return lines.join("\n");
    default:
      return assertNever(payload);
  }
}

function formatPairedCardHuman(card: PairedAnchorDiffCard): string {
  const hashPos = card.from.indexOf("#^");
  const slug = hashPos >= 0 ? `#${card.from.slice(hashPos + 1)}` : "";
  const fromLabel = slug !== "" ? `${card.fromUri}:${card.line} (${slug})` : `${card.fromUri}:${card.line}`;
  const lines = [
    `+- Paired Anchor Diff ----------------------------------------`,
    `| [${card.state}] ${fromLabel} ⇄ ${card.to}`,
    `| - ${card.docBefore}`,
    `| + ${card.docAfter}`,
    ...card.codeDiff.split("\n").map((l) => `| ${l}`),
    `| hint: audit with an isolated Reviewer Subagent before \`reactor sync ${card.from}\``,
    `+-------------------------------------------------------------`,
  ];
  return lines.join("\n");
}

function formatHuman(payload: M1CommandPayload): string {
  switch (payload.command) {
    case "init":
      return [`reactor init: ${payload.root}`, ...payload.files.map((f) => `  ${f.action}: ${f.path}`)].join("\n");
    case "status":
      return [
        "reactor status",
        `  doc_tree: ${payload.doc_tree} (base: ${payload.base_doc_tree})`,
        `  code_tree: ${payload.code_tree} (base: ${payload.base_code_tree})`,
        `  pending: open_plans=${payload.open_plans} stale_1hop=${payload.stale_1hop} code_ahead=${payload.code_ahead} co_modified=${payload.co_modified} unrecorded=${payload.unrecorded}`,
        `  phases: ${payload.phases.length === 0 ? "-" : payload.phases.map((p) => `${p.phase}=${p.count}`).join(", ")}`,
      ].join("\n");
    case "inspect":
      return [
        `reactor inspect ${payload.target} (kind=${payload.kind}, phase=${payload.phase})`,
        `  blocks (${payload.blocks.length}):`,
        ...payload.blocks.map((b) => `    ${b.anchor} (L${b.line}) [${b.digest}] ${b.statement}`),
        `  outgoing (${payload.outgoing.length}):`,
        ...payload.outgoing.map((e) => `    ${e.from} --[${e.rel} | ${e.state}]--> ${e.to}`),
        `  incoming (${payload.incoming.length}):`,
        ...payload.incoming.map((e) => `    ${e.from} --[${e.rel} | ${e.state}]--> ${e.to}`),
      ].join("\n");
    case "check": {
      const lines = [
        `reactor check [mode=${payload.mode}, trigger=${payload.trigger}]: ${payload.nodes} nodes, ${payload.edges} edges, ${payload.errors} errors, ${payload.warnings} warnings`,
      ];
      for (const d of payload.diagnostics) {
        const hint = optDash(d.hint) !== undefined ? ` (hint: ${d.hint})` : "";
        const rel = optDash(d.related) !== undefined ? ` [related: ${d.related}]` : "";
        lines.push(`[${d.level.toUpperCase()}] ${d.code} at ${d.at} — ${d.why}${rel}${hint}`);
      }
      for (const card of payload.paired_diffs) lines.push(formatPairedCardHuman(card));
      return lines.join("\n");
    }
    case "sync":
      return [
        `reactor sync (reviewed_all=${payload.reviewed_all}, watermark_advanced=${payload.watermark_advanced})`,
        `  base_doc_tree: ${payload.base_doc_tree}  base_code_tree: ${payload.base_code_tree}  parent_git_rev: ${payload.parent_git_rev}`,
        `  updated_blocks=${payload.updated_blocks} updated_edges=${payload.updated_edges} pruned_edges=${payload.pruned_edges}`,
        `  synced (${payload.synced.length}):`,
        ...payload.synced.map((s) => `    ${s.from} --[${s.rel}]--> ${s.to} (${s.from_digest} -> ${s.to_digest})`),
      ].join("\n");
    default:
      return assertNever(payload);
  }
}

export function formatCommandPayload(payload: M1CommandPayload, format: M1OutputFormat): string {
  switch (format) {
    case "json":
      return JSON.stringify(payload, null, 2);
    case "toon":
      return formatToon(payload);
    case "human":
    case "text":
      return formatHuman(payload);
    default:
      return assertNever(format);
  }
}

const formatLoc = (loc: Location): string =>
  loc.lineStart !== undefined ? `${loc.uri}:${loc.lineStart}` : loc.anchor !== undefined ? `${loc.uri}#${loc.anchor}` : loc.uri;

const mapDiagnostic = (d: Diagnostic): M1CheckDiagnostic => ({
  code: d.code,
  level: d.level,
  at: formatLoc(d.at),
  related: d.related !== undefined && d.related.length > 0 ? d.related.map(formatLoc).join("; ") : "-",
  why: d.message,
  hint: d.hint ?? "-",
});

const isPairedCard = (v: unknown): v is PairedAnchorDiffCard =>
  typeof v === "object" && v !== null && "from" in v && "to" in v && "state" in v && "codeDiff" in v
  && typeof v.from === "string" && typeof v.to === "string" && typeof v.state === "string" && typeof v.codeDiff === "string";

export const m1RenderersPlugin = definePlugin({
  name: "render-m1",
  inject: ["doc", "graph", "ledger"],
  apply(ctx) {
    const toCheckPayload = (result: RunResult): M1CheckPayload => {
      const meta = checkMetaMap.get(result), rawMeta = result.meta;
      const mode = meta?.mode ?? (typeof rawMeta?.["mode"] === "string" ? rawMeta["mode"] : "in-flight");
      const trigger = meta?.trigger ?? (typeof rawMeta?.["trigger"] === "string" ? rawMeta["trigger"] : "worktree");
      const rawCards = rawMeta?.["pairedDiffs"];
      const metaCards = Array.isArray(rawCards) ? rawCards.filter(isPairedCard) : undefined;
      const evalState = ctx.ledger.lastEvaluation();
      const pairedDiffs: readonly PairedAnchorDiffCard[] = meta?.pairedDiffs ?? metaCards ?? (evalState === undefined ? [] : evalState.anchorEdges
        .filter((e) => e.state !== "ALIGNED")
        .map((e) => ({
          from: e.fromKey, fromUri: e.edge.from.uri, line: e.edge.from.lineStart ?? 0, to: e.toKey, state: e.state,
          fromBeforeDigest: e.recFromDigest ?? "-", fromAfterDigest: e.curFromDigest,
          toBeforeDigest: e.recToDigest ?? "-", toAfterDigest: e.curToDigest, docBefore: "-", docAfter: "-", codeDiff: "-",
        })));
      const errors = result.diagnostics.filter((d) => d.level === "error").length;
      const warnings = result.diagnostics.filter((d) => d.level === "warn").length;
      return {
        command: "check", ok: errors === 0, mode, trigger,
        nodes: result.nodes.length, edges: result.edges.length, errors, warnings,
        diagnostics: result.diagnostics.map(mapDiagnostic),
        paired_diffs: pairedDiffs,
      };
    };
    const cleanups = [
      ctx.renderer.register("human", (r) => formatCommandPayload(toCheckPayload(r), "human")),
      ctx.renderer.register("text", (r) => formatCommandPayload(toCheckPayload(r), "human")),
      ctx.renderer.register("toon", (r) => formatCommandPayload(toCheckPayload(r), "toon")),
      ctx.renderer.register("json", (r) => formatCommandPayload(toCheckPayload(r), "json")),
    ];
    ctx.effect(() => () => {
      for (const cleanup of cleanups) cleanup();
    });
  },
});
