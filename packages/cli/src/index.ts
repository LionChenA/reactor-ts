#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { normalize } from "node:path/posix";
import {
  createReactor, definePlugin, ReactorInputError, ReactorStageError,
  type Diagnostic, type Edge, type Location, type ReactorHost, type RunInput, type RunResult, type Services,
} from "@reactor/core";
import {
  advanceLedger, attachCheckRenderMeta, buildInitTemplates, collectPairedAnchorDiffs,
  formatCommandPayload, ReactorConfigError, runGit, useM1Preset,
  type GitTarget, type M1InspectBlock, type M1InspectEdge, type WorkspaceLedgerEval,
} from "@reactor/builtins";
import { CLI_USAGE, parseCliArgs, type CliArgs } from "./args";

interface M1Services {
  readonly doc: Services["doc"]; readonly graph: Services["graph"];
  readonly ledger: Services["ledger"]; readonly closure: Services["closure"];
}

const PROBE_UNAVAILABLE: Diagnostic = {
  code: "late-chunking/unavailable", level: "info", at: { uri: "cli" },
  message: "probe late-chunking is unavailable: the optional @reactor/probe-late-chunking package failed to load",
  hint: "Install the optional probe package or omit --probe; deterministic checks remain active.",
};

const hasConfigDiag = (diags: readonly Diagnostic[]): boolean => diags.some((d) => d.code.startsWith("config/"));
const fmtLoc = (l: Location): string =>
  l.anchor ? `${l.uri}#${l.anchor.startsWith("#") ? l.anchor.slice(1) : l.anchor}`
  : l.lineStart === undefined ? l.uri
  : l.lineEnd !== undefined && l.lineEnd !== l.lineStart ? `${l.uri}#L${l.lineStart}-L${l.lineEnd}` : `${l.uri}#L${l.lineStart}`;

function writeAtomic(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = join(dirname(filePath), `.tmp-${process.pid}-${basename(filePath)}`);
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, filePath);
}

const isGitRepo = async (rootDir: string): Promise<boolean> => {
  try { const r = await runGit(rootDir, ["rev-parse", "--is-inside-work-tree"]); return r.ok && r.text.trim() === "true"; }
  catch (err) { if (err instanceof Error) return false; throw err; }
};

function edgeStateMap(ev: WorkspaceLedgerEval): ReadonlyMap<Edge, string> {
  const m = new Map<Edge, string>();
  for (const a of ev.anchorEdges) m.set(a.edge, a.state);
  for (const b of ev.basisEdges) m.set(b.edge, b.state);
  return m;
}

async function runWithM1(
  args: CliArgs,
  opts: { readonly hasGitOpt?: boolean; readonly target?: GitTarget; readonly closureMode?: "close" | "auto" | "in-flight"; readonly probe?: boolean; readonly upTo?: CliArgs["upTo"] },
  fn: (ctx: { readonly host: ReactorHost; readonly svcs: M1Services; readonly source: "git" | "fs"; readonly input: RunInput; readonly result: RunResult; readonly probeUnavailable: boolean }) => Promise<void>,
): Promise<void> {
  const source = args.source ?? (opts.hasGitOpt === true || (await isGitRepo(args.root)) ? "git" : "fs");
  const host = createReactor();
  let svcs: M1Services | undefined;
  try {
    const wl = args.noWhitelist ? false : args.mode === undefined && args.globs.length === 0 ? undefined
      : { ...(args.mode === undefined ? {} : { mode: args.mode }), ...(args.globs.length === 0 ? {} : { globs: args.globs }) };
    useM1Preset(host, {
      rootDir: args.root, source, includeState: args.includeState,
      ...(opts.target === undefined ? {} : { target: opts.target }), ...(args.base === undefined ? {} : { base: args.base }),
      ...(args.history === undefined ? {} : { historyLimit: args.history }),
      ...(args.docExts.length === 0 ? {} : { docExtensions: args.docExts }),
      ...(wl === undefined ? {} : { whitelist: wl }), ...(opts.closureMode === undefined ? {} : { closureMode: opts.closureMode }),
    });
    host.use(definePlugin({
      name: "cli-inspector", inject: ["doc", "graph", "ledger", "closure"],
      apply(c) { svcs = { doc: c.doc, graph: c.graph, ledger: c.ledger, closure: c.closure }; },
    }), undefined);
    let probeUnavailable = false;
    if (opts.probe === true && args.probe === "late-chunking") {
      try {
        const { lateChunkingProbePlugin } = await import("@reactor/probe-late-chunking");
        host.use(lateChunkingProbePlugin, {
          ...(args.python === undefined ? {} : { pythonPath: args.python }), ...(args.model === undefined ? {} : { model: args.model }),
          ...(args.orphanBoost === undefined ? {} : { orphanBoost: args.orphanBoost }),
          ...(args.ancestorPenaltyWeight === undefined ? {} : { ancestorPenaltyWeight: args.ancestorPenaltyWeight }),
        });
      } catch {
        // no-excuse-ok: catch — optional probe absence degrades to an info diagnostic.
        probeUnavailable = true;
      }
    }
    await host.boot();
    if (svcs === undefined) throw new ReactorConfigError("M1 services failed to initialize");
    const input = await host.load(source);
    let result: RunResult = opts.upTo === "snapshot" ? { nodes: input.snapshot.nodes, edges: [], diagnostics: [] } : await host.run(input, opts.upTo === undefined ? undefined : { upTo: opts.upTo });
    if (probeUnavailable) result = { ...result, diagnostics: [...result.diagnostics, { ...PROBE_UNAVAILABLE }] };
    if (hasConfigDiag(result.diagnostics)) { console.log(host.render(result, args.format)); process.exitCode = 2; return; }
    await fn({ host, svcs, source, input, result, probeUnavailable });
  } finally {
    await host.dispose();
  }
}

function runInit(args: CliArgs): void {
  const tpl = buildInitTemplates();
  const entries: readonly [string, string][] = [["reactor.toml", tpl.reactorToml], [".reactor/ledger.toml", tpl.ledgerToml], [".reactor/SKILL.md", tpl.skillMd]];
  const plan: { path: string; abs: string; content: string; action: "created" | "overwritten" | "unchanged" }[] = [];
  for (const [rel, content] of entries) {
    const abs = join(args.root, rel);
    if (existsSync(abs)) {
      const existing = readFileSync(abs, "utf8");
      if (existing === content && !args.force) plan.push({ path: rel, abs, content, action: "unchanged" });
      else if (!args.force) throw new ReactorConfigError(`${rel} already exists (pass --force to overwrite)`);
      else plan.push({ path: rel, abs, content, action: "overwritten" });
    } else plan.push({ path: rel, abs, content, action: "created" });
  }
  for (const item of plan) if (item.action !== "unchanged") writeAtomic(item.abs, item.content);
  console.log(formatCommandPayload({ command: "init", ok: true, root: args.root, files: plan.map((p) => ({ path: p.path, action: p.action })) }, args.format));
}

async function runStatus(args: CliArgs): Promise<void> {
  await runWithM1(args, { closureMode: "in-flight" }, async ({ svcs, input, result }) => {
    const ev = svcs.ledger.lastEvaluation() ?? (await svcs.ledger.evaluateWorkspace(input, result.nodes, result.edges));
    const docs = await svcs.doc.parseDocs(input.snapshot, result.nodes), phaseMap = new Map<string, number>();
    for (const d of docs.values()) if (d.governed) phaseMap.set(d.phase, (phaseMap.get(d.phase) ?? 0) + 1);
    const phases = [...phaseMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([phase, count]) => ({ phase, count }));
    const nAnchor = (s: string) => ev.anchorEdges.filter((a) => a.state === s).length;
    console.log(formatCommandPayload({
      command: "status", ok: true, doc_tree: ev.curDocTree, code_tree: ev.curCodeTree, base_doc_tree: ev.ledger.baseDocTree, base_code_tree: ev.ledger.baseCodeTree,
      open_plans: result.edges.filter((e) => e.rel === "plans" && e.meta?.["taskState"] !== "done").length,
      stale_1hop: ev.basisEdges.filter((b) => b.state === "STALE").length, code_ahead: nAnchor("CODE_AHEAD"), co_modified: nAnchor("CO_MODIFIED_UNVERIFIED"),
      unrecorded: nAnchor("UNRECORDED") + ev.basisEdges.filter((b) => b.state === "UNRECORDED").length, phases,
    }, args.format));
  });
}

async function runInspect(args: CliArgs): Promise<void> {
  const rawTarget = args.targets[0] ?? "";
  await runWithM1(args, { closureMode: "in-flight" }, async ({ svcs, input, result }) => {
    svcs.graph.ensureIndexed(result.nodes, result.edges);
    const [cfg, parsedDocs] = await Promise.all([svcs.doc.loadConfig(input.snapshot), svcs.doc.parseDocs(input.snapshot, result.nodes)]);
    const states = edgeStateMap(svcs.ledger.lastEvaluation() ?? (await svcs.ledger.evaluateWorkspace(input, result.nodes, result.edges)));
    const hash = rawTarget.indexOf("#"), rawPath = hash < 0 ? rawTarget : rawTarget.slice(0, hash);
    const rawAnchor = hash < 0 ? undefined : rawTarget.slice(hash + 1) || undefined, normPath = normalize(rawPath);
    const stateNode = result.nodes.find((n) => n.kind === "state" && n.uri === normPath);
    const docRes = stateNode === undefined ? svcs.doc.resolveDocTarget("", rawPath, result.nodes, cfg, parsedDocs) : undefined;
    const docNode = docRes !== undefined && docRes.diagnostic === undefined ? result.nodes.find((n) => n.kind === "doc" && n.uri === docRes.location.uri) : undefined;
    const mapEdges = (edges: readonly Edge[]): M1InspectEdge[] => edges.map((e) => ({ from: fmtLoc(e.from), rel: e.rel, to: fmtLoc(e.to), state: states.get(e) ?? "-" }));
    const send = (ok: boolean, target: string, kind: string, phase: string, blocks: M1InspectBlock[], outE: readonly Edge[], inE: readonly Edge[]) => {
      console.log(formatCommandPayload({ command: "inspect", ok, target, kind, phase, blocks, outgoing: mapEdges(outE), incoming: mapEdges(inE) }, args.format));
      if (!ok) process.exitCode = 1;
    };
    if (docNode !== undefined) {
      const parsed = await svcs.doc.parseDoc(input.snapshot, docNode, cfg);
      const slug = rawAnchor === undefined ? undefined : rawAnchor.startsWith("^") ? rawAnchor.slice(1) : rawAnchor;
      const blk = slug !== undefined ? parsed.blocks.get(slug) : undefined;
      if (slug !== undefined && blk === undefined) return send(false, rawTarget, parsed.kind ?? "doc", parsed.phase, [], [], []);
      const loc: string | Location = slug !== undefined ? { uri: docNode.uri, anchor: `^${slug}` } : docNode.uri;
      const blocks: M1InspectBlock[] = (blk !== undefined ? [blk] : [...parsed.blocks.values()]).map((b) => ({ anchor: b.anchor, line: b.line, digest: b.digest, statement: b.stmt }));
      return send(true, slug !== undefined ? `${docNode.uri}#^${slug}` : docNode.uri, parsed.kind ?? "doc", parsed.phase, blocks, svcs.graph.neighbors(loc, "out"), svcs.graph.neighbors(loc, "in"));
    }
    if (stateNode !== undefined && !(rawAnchor !== undefined && rawAnchor.startsWith("^"))) {
      const loc: string | Location = rawAnchor !== undefined ? { uri: stateNode.uri, anchor: rawAnchor } : stateNode.uri;
      return send(true, rawTarget, "state", "-", [], svcs.graph.neighbors(loc, "out"), svcs.graph.neighbors(loc, "in"));
    }
    send(false, rawTarget, stateNode === undefined ? "missing" : "state", "-", [], [], []);
  });
}

async function runCheck(args: CliArgs): Promise<void> {
  const hasGitOpt = args.staged || args.target !== undefined || args.rev !== undefined || args.base !== undefined || args.history !== undefined;
  const effectiveTarget: GitTarget | undefined = args.rev !== undefined ? { rev: args.rev } : args.staged ? "staged" : args.target;
  const closureMode = args.close ? "close" : "auto";
  await runWithM1(args, { hasGitOpt, ...(effectiveTarget === undefined ? {} : { target: effectiveTarget }), closureMode, probe: true, upTo: args.upTo }, async ({ host, svcs, source, input, result }) => {
    const res = svcs.closure.lastResolution() ?? { mode: args.close || args.staged ? "close" : "in-flight", trigger: "worktree" };
    if (args.upTo !== undefined && args.format === "json") {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const ev = svcs.ledger.lastEvaluation();
      const needDiffs = args.upTo === undefined && (res.mode === "close" || args.strict) && ev !== undefined && ev.anchorEdges.some((e) => e.state !== "ALIGNED");
      const pairedDiffs = needDiffs ? await collectPairedAnchorDiffs({ ...(source === "git" ? { rootDir: args.root } : {}), input, evalState: ev, ...(effectiveTarget === undefined ? {} : { target: effectiveTarget }) }) : [];
      attachCheckRenderMeta(result, { mode: res.mode, trigger: res.trigger, pairedDiffs });
      console.log(host.render(result, args.format));
    }
    if ((res.mode === "close" || args.strict) && result.diagnostics.some((d) => d.level === "error")) process.exitCode = 1;
  });
}

async function runSync(args: CliArgs): Promise<void> {
  await runWithM1(args, { closureMode: "close" }, async ({ host, svcs, source, input, result }) => {
    if (result.diagnostics.some((d) => d.level === "error" && !d.code.startsWith("ledger/") && !d.code.startsWith("basis/"))) {
      attachCheckRenderMeta(result, { mode: "close", trigger: "explicit:close", pairedDiffs: [] });
      console.log(host.render(result, args.format));
      process.exitCode = 1;
      return;
    }
    const ev = svcs.ledger.lastEvaluation() ?? (await svcs.ledger.evaluateWorkspace(input, result.nodes, result.edges));
    const rev = source === "git" ? await runGit(args.root, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]) : undefined;
    const headRev = rev !== undefined && rev.ok && rev.text.trim() !== "" ? rev.text.trim() : undefined;
    const adv = advanceLedger(ev.ledger, ev, { targets: args.targets, reviewedAll: args.reviewed, ...(headRev === undefined ? {} : { headRev }) });
    writeAtomic(join(args.root, ".reactor/ledger.toml"), adv.toml);
    const synced = [...adv.ledger.edges.entries()].filter(([k, r]) => { const p = ev.ledger.edges.get(k); return p === undefined || p.from_digest !== r.from_digest || p.to_digest !== r.to_digest; }).map(([, r]) => r);
    console.log(formatCommandPayload({
      command: "sync", ok: true, reviewed_all: args.reviewed, watermark_advanced: adv.watermarkAdvanced,
      base_doc_tree: adv.ledger.baseDocTree, base_code_tree: adv.ledger.baseCodeTree, parent_git_rev: adv.ledger.parentGitRev ?? "-",
      updated_blocks: adv.updatedBlocks, updated_edges: adv.updatedEdges, pruned_edges: adv.prunedEdges, synced,
    }, args.format));
  });
}

function assertNever(x: never): never { throw new ReactorConfigError(`unknown command: ${String(x)}`); }
function unwrapError(err: unknown): unknown {
  let cur = err;
  while (cur instanceof ReactorStageError && cur.cause !== undefined) cur = cur.cause;
  if (cur instanceof ReactorInputError && cur.cause instanceof ReactorConfigError) cur = cur.cause;
  return cur;
}

try {
  const args = parseCliArgs(Bun.argv.slice(2), process.env);
  if (args.help) {
    console.log(CLI_USAGE);
  } else {
    switch (args.command) {
      case "init": runInit(args); break;
      case "status": await runStatus(args); break;
      case "inspect": await runInspect(args); break;
      case "check": await runCheck(args); break;
      case "sync": await runSync(args); break;
      default: assertNever(args.command);
    }
  }
} catch (error) {
  // no-excuse-ok: catch — top-level CLI boundary maps typed errors to 1/2/3 exit codes.
  const rootErr = unwrapError(error);
  console.error(`reactor: ${rootErr instanceof Error ? rootErr.message : String(rootErr)}`);
  process.exitCode = rootErr instanceof ReactorConfigError ? 2 : rootErr instanceof ReactorInputError ? 3 : 1;
}
