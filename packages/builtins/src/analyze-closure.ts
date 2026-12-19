import { normalize } from "node:path/posix";
import { definePlugin, type Diagnostic, type Location, type Node, type RunInput, type Services, type Snapshot } from "@reactor/core";
import { ReactorConfigError, normLf } from "./digest";

export type ClosureMode = "in-flight" | "close";
export type ClosureTrigger = "worktree" | "explicit:close" | "explicit:staged" | "auto:checkbox" | "auto:issue-done";
export interface ClosureResolution { readonly mode: ClosureMode; readonly trigger: ClosureTrigger; }
export interface ClosureService { lastResolution(): ClosureResolution | undefined; getResolution(snapshot: Snapshot): ClosureResolution | undefined; }
export interface ClosureAnalyzerConfig { readonly mode?: ClosureMode; }
declare module "@reactor/core" { interface Services { closure: ClosureService; } }

type Level = Diagnostic["level"];
type DocSvc = Services["doc"];
type ParsedDoc = Awaited<ReturnType<DocSvc["parseDoc"]>>;
type WorkspaceConfig = Awaited<ReturnType<DocSvc["loadConfig"]>>;
type LedgerEval = Awaited<ReturnType<Services["ledger"]["evaluateWorkspace"]>>;
interface DiagSpec { readonly code: string; readonly level: Level; readonly at: Location; readonly message: string; readonly hint: string; readonly related?: readonly Location[]; }

const TASK_RE = /^\s*(?:[-*+]|\d+\.)\s+\[([ xX])\]\s+(.*)$/;
const HEADING_RE = /^\s*#+\s/;
const LIST_PREFIX_RE = /^\s*(?:[-*+]|\d+\.)\s+/;
const SENTENCE_END_RE = /[.!?。！？]+(?=\s|$)/g;
const STABLE_PHASES = new Set(["stone", "lattice"]);
const EARLY_PHASES = new Set(["chaos", "exploring"]);
const isControlUri = (uri: string): boolean => { const c = normalize(uri); return c === "reactor.toml" || c === ".reactor" || c.startsWith(".reactor/"); };
const assertNever = (value: never): never => { throw new ReactorConfigError(`unexpected closure variant: ${String(value)}`); };
const diag = (s: DiagSpec): Diagnostic => ({ code: s.code, level: s.level, at: s.at, ...(s.related !== undefined ? { related: s.related } : {}), message: s.message, hint: s.hint });

function modeLevel(mode: ClosureMode, pair: readonly [Level, Level]): Level {
  switch (mode) {
    case "in-flight": return pair[0];
    case "close": return pair[1];
    default: return assertNever(mode);
  }
}

function collectTasks(lines: ParsedDoc["lines"]): {
  readonly open: number; readonly done: number; readonly openStems: ReadonlySet<string>;
  readonly doneStems: ReadonlySet<string>; readonly openLines: readonly number[];
} {
  let open = 0, done = 0;
  const openStems = new Set<string>(), doneStems = new Set<string>(), openLines: number[] = [];
  for (const l of lines) {
    const m = TASK_RE.exec(l.raw);
    if (m === null || m[1] === undefined || m[2] === undefined) continue;
    const stem = m[2].trim();
    if (m[1] === " ") { open++; openStems.add(stem); openLines.push(l.line); }
    else { done++; doneStems.add(stem); }
  }
  return { open, done, openStems, doneStems, openLines };
}

async function resolveMode(ctx: {
  readonly input: RunInput; readonly parsedDocs: ReadonlyMap<string, ParsedDoc>;
  readonly docSvc: DocSvc; readonly cfg: WorkspaceConfig; readonly config: ClosureAnalyzerConfig | undefined;
}): Promise<ClosureResolution> {
  if (ctx.config?.mode === "close") return { mode: "close", trigger: "explicit:close" };
  if (ctx.input.snapshot.meta?.["origin"] === "git-staged" || ctx.input.snapshot.meta?.["target"] === "staged") return { mode: "close", trigger: "explicit:staged" };
  if (ctx.input.base !== undefined) {
    const baseDocs = new Map<string, Node>(ctx.input.base.nodes.filter((n) => n.kind === "doc").map((n) => [n.uri, n]));
    for (const [uri, curDoc] of ctx.parsedDocs) {
      if (!curDoc.governed) continue;
      const baseNode = baseDocs.get(uri);
      if (baseNode === undefined) continue;
      const baseDoc = await ctx.docSvc.parseDoc(ctx.input.base, baseNode, ctx.cfg);
      const bt = collectTasks(baseDoc.lines), ct = collectTasks(curDoc.lines);
      let flipped = ct.done > bt.done && ct.open < bt.open;
      if (!flipped) for (const s of bt.openStems) if (ct.doneStems.has(s)) { flipped = true; break; }
      if (flipped) return { mode: "close", trigger: "auto:checkbox" };
      if (baseDoc.state !== "done" && curDoc.state === "done") return { mode: "close", trigger: "auto:issue-done" };
    }
  }
  return { mode: "in-flight", trigger: "worktree" };
}

async function checkCohesion(ctx: { readonly doc: ParsedDoc; readonly node: Node | undefined; readonly snapshot: Snapshot; readonly cfg: WorkspaceConfig }, out: Diagnostic[]): Promise<void> {
  const { doc, cfg } = ctx;
  if (!cfg.cohesion.enabled || !doc.governed) return;
  if (cfg.cohesion.maxDocLines !== undefined) {
    const raw = ctx.node?.content ?? (await ctx.snapshot.readContent(doc.uri));
    if (raw !== undefined) {
      const text = normLf(raw);
      const count = text.endsWith("\n") ? text.slice(0, -1).split("\n").length : text === "" ? 0 : text.split("\n").length;
      if (count > cfg.cohesion.maxDocLines) {
        out.push(diag({ code: "doc/cohesion", level: "warn", at: { uri: doc.uri, lineStart: 1, lineEnd: count }, message: `doc "${doc.uri}" has ${count} lines (max ${cfg.cohesion.maxDocLines})`, hint: "Split oversized doc or raise cohesion.max_doc_lines in reactor.toml." }));
      }
    }
  }
  if (cfg.cohesion.maxParagraphSentences === undefined) return;
  const maxS = cfg.cohesion.maxParagraphSentences;
  const flush = (para: ParsedDoc["lines"][number][]): void => {
    const first = para[0], last = para.at(-1);
    if (first === undefined || last === undefined) return;
    const cleaned = para.map((l) => l.raw.replace(LIST_PREFIX_RE, "")).join(" ");
    const count = cleaned.match(SENTENCE_END_RE)?.length ?? (cleaned.trim() === "" ? 0 : 1);
    if (count > maxS) out.push(diag({ code: "doc/cohesion", level: "warn", at: { uri: doc.uri, lineStart: first.line, lineEnd: last.line }, message: `paragraph in "${doc.uri}" has ${count} sentences (max ${maxS})`, hint: "Break dense paragraphs into shorter semantic line breaks." }));
  };
  let para: ParsedDoc["lines"][number][] = [], prevLine = -1;
  for (const l of doc.lines) {
    const trimmed = l.raw.trim();
    if (trimmed === "" || HEADING_RE.test(l.raw) || (prevLine >= 0 && l.line !== prevLine + 1)) { flush(para); para = []; }
    if (trimmed !== "" && !HEADING_RE.test(l.raw)) para.push(l);
    prevLine = l.line;
  }
  flush(para);
}

function checkBasisAndAnchors(ctx: { readonly evalState: LedgerEval; readonly mode: ClosureMode; readonly parsedDocs: ReadonlyMap<string, ParsedDoc>; readonly openPlanStates: ReadonlySet<string> }, out: Diagnostic[]): void {
  const { evalState, mode, parsedDocs, openPlanStates } = ctx;
  for (const d of evalState.diagnostics) {
    out.push(d.code === "anchor/missing-block-id"
      ? diag({ code: d.code, level: modeLevel(mode, ["info", "error"]), at: d.at, message: d.message, hint: "Append a trailing ^slug-id to the anchored statement line.", ...(d.related !== undefined ? { related: d.related } : {}) })
      : d);
  }
  for (const b of evalState.basisEdges) {
    switch (b.state) {
      case "ALIGNED": break;
      case "STALE":
        out.push(diag({ code: "basis/stale", level: modeLevel(mode, ["info", "error"]), at: b.edge.from, related: [b.edge.to], message: `basis target "${b.toKey}" changed since last sync`, hint: `Review "${b.toKey}" changes and run reactor sync ${b.edge.from.uri}.` }));
        break;
      case "UNRECORDED": {
        const fromDoc = parsedDocs.get(b.edge.from.uri);
        const closeLvl: Level = evalState.ledger.exists || (fromDoc !== undefined && STABLE_PHASES.has(fromDoc.phase)) ? "error" : "warn";
        out.push(diag({ code: "basis/unrecorded", level: modeLevel(mode, ["info", closeLvl]), at: b.edge.from, related: [b.edge.to], message: `basis edge "${b.fromKey}" -> "${b.toKey}" is unrecorded in ledger`, hint: "Run reactor sync <target... | --reviewed> to record this basis edge." }));
        break;
      }
      default: assertNever(b.state);
    }
  }
  for (const a of evalState.anchorEdges) {
    switch (a.state) {
      case "ALIGNED": break;
      case "DOC_AHEAD": {
        const fromDoc = parsedDocs.get(a.edge.from.uri);
        const soft = (fromDoc !== undefined && !STABLE_PHASES.has(fromDoc.phase)) || openPlanStates.has(a.edge.to.uri);
        out.push(diag({ code: "ledger/doc-ahead", level: modeLevel(mode, ["info", soft ? "warn" : "error"]), at: a.edge.from, related: [a.edge.to], message: `anchored doc block "${a.fromKey}" changed ahead of "${a.toKey}"`, hint: "Update anchored code to match the doc statement, or inspect Paired Anchor Diff and run reactor sync." }));
        break;
      }
      case "CODE_AHEAD":
        out.push(diag({ code: "ledger/code-ahead", level: modeLevel(mode, ["info", "error"]), at: a.edge.from, related: [a.edge.to], message: `anchored state "${a.toKey}" changed ahead of "${a.fromKey}"`, hint: "Update the doc block or inspect Paired Anchor Diff and run reactor sync <target... | --reviewed>." }));
        break;
      case "CO_MODIFIED_UNVERIFIED":
        out.push(diag({ code: "ledger/co-modified-unverified", level: modeLevel(mode, ["info", "error"]), at: a.edge.from, related: [a.edge.to], message: `both "${a.fromKey}" and "${a.toKey}" changed without review`, hint: "Review Paired Anchor Diff with an independent reviewer and run reactor sync <target... | --reviewed>." }));
        break;
      case "UNRECORDED":
        out.push(diag({ code: "ledger/unrecorded-anchor", level: modeLevel(mode, ["info", "error"]), at: a.edge.from, related: [a.edge.to], message: `anchor "${a.fromKey}" -> "${a.toKey}" is unrecorded in ledger`, hint: "Review Paired Anchor Diff and run reactor sync <target... | --reviewed>." }));
        break;
      default: assertNever(a.state);
    }
  }
}

export const closureAnalyzerPlugin = definePlugin<ClosureAnalyzerConfig | undefined>({
  name: "analyze-closure",
  inject: ["doc", "graph", "ledger"],
  apply(ctx, config) {
    let resolutions = new WeakMap<Snapshot, ClosureResolution>(), lastRes: ClosureResolution | undefined;
    ctx.provide("closure", { lastResolution: () => lastRes, getResolution: (snapshot) => resolutions.get(snapshot) });
    const unregister = ctx.stage.analyze(async ({ nodes, edges, input }) => {
      ctx.graph.ensureIndexed(nodes, edges);
      const [cfg, parsedDocs] = await Promise.all([ctx.doc.loadConfig(input.snapshot), ctx.doc.parseDocs(input.snapshot, nodes)]);
      const resolution = await resolveMode({ input, parsedDocs, docSvc: ctx.doc, cfg, config });
      resolutions.set(input.snapshot, resolution);
      lastRes = resolution;
      const mode = resolution.mode, out: Diagnostic[] = [], nodeByUri = new Map(nodes.map((n) => [n.uri, n]));
      const superseded = new Set<string>(), openPlanStates = new Set<string>(), donePlanLines = new Set<string>();
      for (const e of edges) {
        if (e.rel === "supersedes" && parsedDocs.get(e.from.uri)?.governed === true) superseded.add(e.to.uri);
        if (e.rel === "plans" && e.meta?.["taskState"] !== "done") openPlanStates.add(e.to.uri);
      }
      const forbidSuperseded = cfg.relations["supersedes"]?.forbidActiveDependents !== false;
      for (const doc of parsedDocs.values()) {
        if (!doc.governed) continue;
        for (const k of doc.legacyKeys) out.push(diag({ code: "doc/legacy-frontmatter-key", level: modeLevel(mode, ["warn", "error"]), at: { uri: doc.uri, lineStart: 1, lineEnd: 1 }, message: `legacy frontmatter key "${k}" is abolished in M1`, hint: "Remove legacy key; use path/#^slug-id and inline [rel:: ...] links." }));
        await checkCohesion({ doc, node: nodeByUri.get(doc.uri), snapshot: input.snapshot, cfg }, out);
        if (STABLE_PHASES.has(doc.phase)) {
          for (const ln of collectTasks(doc.lines).openLines) out.push(diag({ code: "phase/unchecked-stone-task", level: modeLevel(mode, ["info", "error"]), at: { uri: doc.uri, lineStart: ln, lineEnd: ln }, message: `${doc.phase} doc "${doc.uri}" still has open task`, hint: "Complete or remove open tasks before locking phase as lattice/stone." }));
        }
      }
      for (const e of edges) {
        const fromDoc = parsedDocs.get(e.from.uri);
        if (fromDoc !== undefined && !fromDoc.governed) continue;
        if (e.meta?.["unknownRel"] === true || !(e.rel in cfg.relations)) out.push(diag({ code: "doc/unknown-relation", level: "error", at: e.from, related: [e.to], message: `unknown relation "${e.rel}"`, hint: `Declare [relations.${e.rel}] in reactor.toml or use a configured relation.` }));
        if (fromDoc === undefined) continue;
        if (e.rel === "basis") {
          const toDoc = parsedDocs.get(e.to.uri);
          if (STABLE_PHASES.has(fromDoc.phase) && toDoc !== undefined && EARLY_PHASES.has(toDoc.phase)) out.push(diag({ code: "phase/monotonicity", level: modeLevel(mode, ["info", "error"]), at: e.from, related: [e.to], message: `${fromDoc.phase} doc "${fromDoc.uri}" cites ${toDoc.phase} doc "${toDoc.uri}"`, hint: `Promote "${toDoc.uri}" to lattice/stone or lower "${fromDoc.uri}" phase.` }));
          if (fromDoc.phase !== "archived" && ((STABLE_PHASES.has(fromDoc.phase) && toDoc?.phase === "archived") || (superseded.has(e.to.uri) && (STABLE_PHASES.has(fromDoc.phase) || forbidSuperseded)))) {
            out.push(diag({ code: "phase/archived-or-superseded", level: modeLevel(mode, ["info", "error"]), at: e.from, related: [e.to], message: `active doc "${fromDoc.uri}" cites archived or superseded doc "${e.to.uri}"`, hint: "Update basis reference to the superseding doc or archive this doc." }));
          }
        } else if (e.rel === "plans") {
          if (e.meta?.["unconvertedDoneTask"] === true || e.meta?.["taskState"] === "done") {
            out.push(diag({ code: "plans/unclosed-plan", level: modeLevel(mode, ["info", "error"]), at: e.from, related: [e.to], message: `completed task in "${fromDoc.uri}" still uses plans relation`, hint: "Convert [x] task to [anchors:: ...] ^slug-id or remove the plans link." }));
            if (e.from.lineStart !== undefined) donePlanLines.add(`${e.from.uri}\u0000${e.from.lineStart}`);
          } else if (fromDoc.state === "done") {
            const isTodo = e.meta?.["origin"] === "code-todo";
            out.push(diag({ code: "plans/unclosed-plan", level: modeLevel(mode, ["info", "error"]), at: isTodo ? e.to : e.from, related: [isTodo ? e.from : e.to], message: isTodo ? `doc "${fromDoc.uri}" is state: done but TODO comment remains in "${e.to.uri}"` : `doc "${fromDoc.uri}" is state: done with open plans edge`, hint: "Resolve or convert all plans/TODO items before marking state: done." }));
            if (!isTodo && e.from.lineStart !== undefined) donePlanLines.add(`${e.from.uri}\u0000${e.from.lineStart}`);
          }
        }
      }
      for (const doc of parsedDocs.values()) {
        if (!doc.governed || doc.state !== "done") continue;
        for (const ln of collectTasks(doc.lines).openLines) {
          if (!donePlanLines.has(`${doc.uri}\u0000${ln}`)) out.push(diag({ code: "plans/unclosed-plan", level: modeLevel(mode, ["info", "error"]), at: { uri: doc.uri, lineStart: ln, lineEnd: ln }, message: `doc "${doc.uri}" is state: done with unchecked task`, hint: "Complete or remove open tasks before marking state: done." }));
        }
      }
      try {
        checkBasisAndAnchors({ evalState: await ctx.ledger.evaluateWorkspace(input, nodes, edges), mode, parsedDocs, openPlanStates }, out);
      } catch (err) {
        if (!(err instanceof ReactorConfigError)) throw err;
        const bad = edges.find((e) => e.rel === "anchors" && isControlUri(e.to.uri));
        out.push(diag({ code: "config/forbidden-anchor", level: "error", at: bad?.from ?? { uri: "reactor.toml" }, ...(bad !== undefined ? { related: [bad.to] } : {}), message: err.message, hint: "Remove anchors edges targeting reactor.toml or .reactor/**." }));
      }
      return out;
    });
    ctx.effect(() => () => { unregister(); resolutions = new WeakMap(); lastRes = undefined; });
  },
});
