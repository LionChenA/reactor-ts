import { normalize } from "node:path/posix";
import type { Diagnostic, Edge, Location, Node, RunInput, Snapshot } from "@reactor/core";
import { definePlugin } from "@reactor/core";
import { ReactorConfigError, sha256_16, treeDigest16 } from "./digest";

export type AnchorQuadrant = "UNRECORDED" | "ALIGNED" | "DOC_AHEAD" | "CODE_AHEAD" | "CO_MODIFIED_UNVERIFIED";
export type BasisSyncState = "UNRECORDED" | "ALIGNED" | "STALE";
export interface LedgerEdgeRecord { readonly from: string; readonly to: string; readonly rel: string; readonly from_digest: string; readonly to_digest: string; }
export interface ParsedLedger {
  readonly exists: boolean; readonly version: 1; readonly baseDocTree: string; readonly baseCodeTree: string;
  readonly parentGitRev?: string; readonly blocks: ReadonlyMap<string, string>; readonly edges: ReadonlyMap<string, LedgerEdgeRecord>;
}
export interface EvaluatedAnchorEdge {
  readonly edge: Edge; readonly fromKey: string; readonly toKey: string; readonly state: AnchorQuadrant;
  readonly curFromDigest: string; readonly curToDigest: string; readonly recFromDigest?: string; readonly recToDigest?: string;
  readonly toLineStart?: number; readonly toLineEnd?: number;
}
export interface EvaluatedBasisEdge {
  readonly edge: Edge; readonly fromKey: string; readonly toKey: string; readonly state: BasisSyncState;
  readonly curFromDigest: string; readonly curToDigest: string; readonly recFromDigest?: string; readonly recToDigest?: string;
}
export interface WorkspaceLedgerEval {
  readonly ledger: ParsedLedger; readonly curDocTree: string; readonly curCodeTree: string;
  readonly docUris: readonly string[]; readonly stateUris: readonly string[]; readonly blocks: ReadonlyMap<string, string>;
  readonly docAliases?: ReadonlyMap<string, readonly string[]>;
  readonly anchorEdges: readonly EvaluatedAnchorEdge[]; readonly basisEdges: readonly EvaluatedBasisEdge[]; readonly diagnostics: readonly Diagnostic[];
}
export interface AdvanceLedgerRequest { readonly targets?: readonly string[]; readonly reviewedAll?: boolean; readonly headRev?: string; }
export interface AdvanceLedgerResult {
  readonly ledger: ParsedLedger; readonly toml: string;
  readonly updatedBlocks: number; readonly updatedEdges: number; readonly prunedEdges: number; readonly watermarkAdvanced: boolean;
}
export interface LedgerServiceConfig { readonly ledgerUri?: string; }
export interface LedgerService {
  loadLedger(snapshot: Snapshot): Promise<ParsedLedger>;
  evaluateWorkspace(input: RunInput, nodes: readonly Node[], edges: readonly Edge[]): Promise<WorkspaceLedgerEval>;
  lastEvaluation(): WorkspaceLedgerEval | undefined;
  advance(prevLedger: ParsedLedger, evalState: WorkspaceLedgerEval, request: AdvanceLedgerRequest): AdvanceLedgerResult;
  serialize(ledger: ParsedLedger): string;
}
declare module "@reactor/core" { interface Services { ledger: LedgerService; } }

const DEFAULT_LEDGER_URI = ".reactor/ledger.toml";
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (msg: string, cause?: unknown): never => { throw new ReactorConfigError(`.reactor/ledger.toml: ${msg}`, cause === undefined ? undefined : { cause }); };
const reqStr = (v: unknown, label: string): string => (typeof v === "string" && v.length > 0 ? v : fail(`${label} must be a non-empty string`));
const isControlUri = (uri: string): boolean => { const c = normalize(uri); return c === "reactor.toml" || c === ".reactor" || c.startsWith(".reactor/"); };
const assertNever = (value: never): never => fail(`unexpected state: ${String(value)}`);
export const ledgerEdgeKey = (from: string, to: string, rel: string): string => `${from}\u0000${to}\u0000${rel}`;

function formatStateKey(loc: Location): string {
  const anchor = loc.anchor !== undefined && loc.anchor !== "" ? (loc.anchor.startsWith("#") ? loc.anchor.slice(1) : loc.anchor) : undefined;
  if (anchor !== undefined) return `${loc.uri}#${anchor}`;
  if (loc.lineStart !== undefined) return loc.lineEnd !== undefined && loc.lineEnd !== loc.lineStart ? `${loc.uri}#L${loc.lineStart}-L${loc.lineEnd}` : `${loc.uri}#L${loc.lineStart}`;
  return loc.uri;
}

function parseLedgerToml(raw: string | undefined): ParsedLedger {
  if (raw === undefined) return { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
  let parsed: unknown;
  try { parsed = Bun.TOML.parse(raw); } catch (err) { fail(`malformed TOML: ${err instanceof Error ? err.message : String(err)}`, err); }
  if (!isRec(parsed) || parsed["version"] !== 1) return fail("root must be a table with version = 1");
  const baseDocTree = parsed["base_doc_tree"] === undefined ? sha256_16("") : reqStr(parsed["base_doc_tree"], "base_doc_tree");
  const baseCodeTree = parsed["base_code_tree"] === undefined ? sha256_16("") : reqStr(parsed["base_code_tree"], "base_code_tree");
  const parentGitRev = parsed["parent_git_rev"] === undefined ? undefined : reqStr(parsed["parent_git_rev"], "parent_git_rev");
  const blocks = new Map<string, string>(), edges = new Map<string, LedgerEdgeRecord>();
  if (parsed["blocks"] !== undefined) {
    if (!isRec(parsed["blocks"])) return fail("[blocks] must be a table");
    for (const [k, v] of Object.entries(parsed["blocks"])) blocks.set(k, reqStr(v, `blocks[${JSON.stringify(k)}]`));
  }
  if (parsed["edges"] !== undefined) {
    if (!Array.isArray(parsed["edges"])) return fail("[[edges]] must be an array of tables");
    for (let i = 0; i < parsed["edges"].length; i++) {
      const item = parsed["edges"][i];
      if (!isRec(item)) return fail(`edges[${i}] must be a table`);
      const rec: LedgerEdgeRecord = { from: reqStr(item["from"], `edges[${i}].from`), to: reqStr(item["to"], `edges[${i}].to`), rel: reqStr(item["rel"], `edges[${i}].rel`), from_digest: reqStr(item["from_digest"], `edges[${i}].from_digest`), to_digest: reqStr(item["to_digest"], `edges[${i}].to_digest`) };
      edges.set(ledgerEdgeKey(rec.from, rec.to, rec.rel), rec);
    }
  }
  return { exists: true, version: 1, baseDocTree, baseCodeTree, ...(parentGitRev !== undefined ? { parentGitRev } : {}), blocks, edges };
}

export function serializeLedgerToml(ledger: ParsedLedger): string {
  const lines = [`base_code_tree = ${JSON.stringify(ledger.baseCodeTree)}`, `base_doc_tree = ${JSON.stringify(ledger.baseDocTree)}`];
  if (ledger.parentGitRev !== undefined) lines.push(`parent_git_rev = ${JSON.stringify(ledger.parentGitRev)}`);
  lines.push("version = 1");
  if (ledger.blocks.size > 0) {
    lines.push("", "[blocks]");
    for (const [k, v] of [...ledger.blocks.entries()].sort((a, b) => cmp(a[0], b[0]))) lines.push(`${JSON.stringify(k)} = ${JSON.stringify(v)}`);
  }
  for (const e of [...ledger.edges.values()].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.rel, b.rel))) {
    lines.push("", "[[edges]]", `from = ${JSON.stringify(e.from)}`, `from_digest = ${JSON.stringify(e.from_digest)}`, `rel = ${JSON.stringify(e.rel)}`, `to = ${JSON.stringify(e.to)}`, `to_digest = ${JSON.stringify(e.to_digest)}`);
  }
  return `${lines.join("\n")}\n`;
}

function classifyAnchor(curFrom: string, curTo: string, rec: LedgerEdgeRecord | undefined): AnchorQuadrant {
  if (rec === undefined) return "UNRECORDED";
  const dDoc = curFrom !== rec.from_digest, dCode = curTo !== rec.to_digest;
  return !dDoc && !dCode ? "ALIGNED" : dDoc && !dCode ? "DOC_AHEAD" : !dDoc && dCode ? "CODE_AHEAD" : "CO_MODIFIED_UNVERIFIED";
}

function isBlockingAnchor(state: AnchorQuadrant): boolean {
  switch (state) { case "ALIGNED": case "DOC_AHEAD": return false; case "UNRECORDED": case "CODE_AHEAD": case "CO_MODIFIED_UNVERIFIED": return true; default: return assertNever(state); }
}

function isBlockingBasis(state: BasisSyncState): boolean {
  switch (state) { case "ALIGNED": return false; case "UNRECORDED": case "STALE": return true; default: return assertNever(state); }
}

const toRecord = (e: EvaluatedAnchorEdge | EvaluatedBasisEdge, rel: "anchors" | "basis"): LedgerEdgeRecord =>
  ({ from: e.fromKey, to: e.toKey, rel, from_digest: e.curFromDigest, to_digest: e.curToDigest });

function resolveDocUri(rawPath: string, docUris: readonly string[], docAliases?: ReadonlyMap<string, readonly string[]>): string | undefined {
  const norm = normalize(rawPath);
  if (docUris.includes(norm)) return norm;
  if (!norm.includes("/")) {
    const seen = new Set(docUris.filter((u) => { const b = u.split("/").at(-1) ?? ""; return b === norm || b.replace(/\.[^.]+$/, "") === norm; }));
    if (docAliases !== undefined) for (const [u, aliases] of docAliases) if (docUris.includes(u) && aliases.includes(rawPath)) seen.add(u);
    const matches = [...seen];
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) throw new ReactorConfigError(`ambiguous target "${rawPath}"`);
  }
  return undefined;
}

export function advanceLedger(prevLedger: ParsedLedger, evalState: WorkspaceLedgerEval, request: AdvanceLedgerRequest): AdvanceLedgerResult {
  const targets = request.targets ?? [];
  if (request.reviewedAll !== true && targets.length === 0) throw new ReactorConfigError("sync requires target arguments or reviewedAll=true");
  const nextBlocks = new Map<string, string>(request.reviewedAll === true ? evalState.blocks : prevLedger.blocks);
  const nextEdges = new Map<string, LedgerEdgeRecord>(request.reviewedAll === true ? [] : prevLedger.edges);
  const activeA = new Set(evalState.anchorEdges.map((e) => ledgerEdgeKey(e.fromKey, e.toKey, "anchors")));
  const activeB = new Set(evalState.basisEdges.map((e) => ledgerEdgeKey(e.fromKey, e.toKey, "basis")));
  const syncFrom = (pred: (fromKey: string, fromUri: string) => boolean): void => {
    for (const e of evalState.anchorEdges) if (pred(e.fromKey, e.edge.from.uri)) nextEdges.set(ledgerEdgeKey(e.fromKey, e.toKey, "anchors"), toRecord(e, "anchors"));
    for (const e of evalState.basisEdges) if (pred(e.fromKey, e.edge.from.uri)) nextEdges.set(ledgerEdgeKey(e.fromKey, e.toKey, "basis"), toRecord(e, "basis"));
    for (const [k, r] of [...nextEdges]) if (pred(r.from, r.from.split("#")[0] ?? r.from) && !(r.rel === "anchors" ? activeA.has(k) : activeB.has(k))) nextEdges.delete(k);
  };
  if (request.reviewedAll === true) {
    for (const e of evalState.anchorEdges) nextEdges.set(ledgerEdgeKey(e.fromKey, e.toKey, "anchors"), toRecord(e, "anchors"));
    for (const e of evalState.basisEdges) nextEdges.set(ledgerEdgeKey(e.fromKey, e.toKey, "basis"), toRecord(e, "basis"));
  } else {
    for (const raw of targets) {
      const hash = raw.indexOf("#"), pathPart = normalize(hash < 0 ? raw : raw.slice(0, hash)), rawAnchor = hash < 0 ? undefined : raw.slice(hash + 1), anchorPart = rawAnchor === "" ? undefined : rawAnchor;
      if (anchorPart !== undefined && anchorPart.startsWith("^")) {
        const docUri = resolveDocUri(pathPart, evalState.docUris, evalState.docAliases), blockKey = docUri === undefined ? "" : `${docUri}#${anchorPart}`, digest = evalState.blocks.get(blockKey);
        if (docUri === undefined || digest === undefined) throw new ReactorConfigError(`unknown block target "${raw}"`);
        nextBlocks.set(blockKey, digest);
        syncFrom((fk) => fk === blockKey);
      } else {
        const docUri = anchorPart === undefined ? resolveDocUri(pathPart, evalState.docUris, evalState.docAliases) : undefined;
        if (docUri !== undefined) {
          const prefix = `${docUri}#^`;
          for (const k of [...nextBlocks.keys()]) if (k.startsWith(prefix) && !evalState.blocks.has(k)) nextBlocks.delete(k);
          for (const [k, d] of evalState.blocks) if (k.startsWith(prefix)) nextBlocks.set(k, d);
          syncFrom((_fk, fu) => fu === docUri);
        } else {
          const tKey = anchorPart !== undefined ? `${pathPart}#${anchorPart}` : undefined, sPref = `${pathPart}#`;
          const mActive = evalState.anchorEdges.filter((e) => (tKey !== undefined ? e.toKey === tKey : e.edge.to.uri === pathPart));
          const mPrev = [...nextEdges.entries()].filter(([, r]) => r.rel === "anchors" && (tKey !== undefined ? r.to === tKey : r.to === pathPart || r.to.startsWith(sPref)));
          if (mActive.length === 0 && mPrev.length === 0) throw new ReactorConfigError(`unmatched target "${raw}"`);
          for (const e of mActive) { nextEdges.set(ledgerEdgeKey(e.fromKey, e.toKey, "anchors"), toRecord(e, "anchors")); nextBlocks.set(e.fromKey, evalState.blocks.get(e.fromKey) ?? e.curFromDigest); }
          for (const [k] of mPrev) if (!activeA.has(k)) nextEdges.delete(k);
        }
      }
    }
  }
  const hasBlocking = evalState.anchorEdges.some((e) => isBlockingAnchor(classifyAnchor(e.curFromDigest, e.curToDigest, nextEdges.get(ledgerEdgeKey(e.fromKey, e.toKey, "anchors")))))
    || evalState.basisEdges.some((e) => { const r = nextEdges.get(ledgerEdgeKey(e.fromKey, e.toKey, "basis")); return isBlockingBasis(r === undefined ? "UNRECORDED" : e.curToDigest !== r.to_digest ? "STALE" : "ALIGNED"); });
  const watermarkAdvanced = !hasBlocking, parentGitRev = watermarkAdvanced ? (request.headRev ?? prevLedger.parentGitRev) : prevLedger.parentGitRev;
  const ledger: ParsedLedger = { exists: true, version: 1, baseDocTree: watermarkAdvanced ? evalState.curDocTree : prevLedger.baseDocTree, baseCodeTree: watermarkAdvanced ? evalState.curCodeTree : prevLedger.baseCodeTree, ...(parentGitRev !== undefined ? { parentGitRev } : {}), blocks: nextBlocks, edges: nextEdges };
  let updatedBlocks = 0, updatedEdges = 0, prunedEdges = 0;
  for (const [k, v] of nextBlocks) if (prevLedger.blocks.get(k) !== v) updatedBlocks++;
  for (const [k, r] of nextEdges) { const p = prevLedger.edges.get(k); if (p === undefined || p.from_digest !== r.from_digest || p.to_digest !== r.to_digest) updatedEdges++; }
  for (const k of prevLedger.edges.keys()) if (!nextEdges.has(k)) prunedEdges++;
  return { ledger, toml: serializeLedgerToml(ledger), updatedBlocks, updatedEdges, prunedEdges, watermarkAdvanced };
}

export const ledgerServicePlugin = definePlugin<LedgerServiceConfig | undefined>({
  name: "service-ledger", inject: ["doc"],
  apply(ctx, config) {
    const ledgerUri = config?.ledgerUri ?? DEFAULT_LEDGER_URI;
    let ledgerCache = new WeakMap<Snapshot, Promise<ParsedLedger>>();
    let evalCache = new WeakMap<Snapshot, { readonly nodes: readonly Node[]; readonly edges: readonly Edge[]; readonly promise: Promise<WorkspaceLedgerEval> }>();
    let lastEval: WorkspaceLedgerEval | undefined;
    const service: LedgerService = {
      loadLedger(snapshot) { const h = ledgerCache.get(snapshot); if (h !== undefined) return h; const p = snapshot.readContent(ledgerUri).then(parseLedgerToml); ledgerCache.set(snapshot, p); return p; },
      evaluateWorkspace(input, nodes, edges) {
        const hit = evalCache.get(input.snapshot);
        if (hit !== undefined && hit.nodes === nodes && hit.edges === edges) return hit.promise;
        const promise = (async (): Promise<WorkspaceLedgerEval> => {
          const [ledger, parsedDocs] = await Promise.all([service.loadLedger(input.snapshot), ctx.doc.parseDocs(input.snapshot, nodes)]);
          const docUris: string[] = [], docEntries: [string, string][] = [], blocks = new Map<string, string>(), docAliases = new Map<string, readonly string[]>(), docNodes = new Map<string, Node>(), stateNodes = new Map<string, Node>(), codeEntries = new Map<string, string>();
          for (const n of nodes) {
            if (n.kind === "doc") { docNodes.set(n.uri, n); const pd = parsedDocs.get(n.uri); if (pd?.governed === true) { docUris.push(n.uri); docEntries.push([n.uri, n.digest]); if (pd.aliases.length > 0) docAliases.set(n.uri, pd.aliases); for (const [slug, blk] of pd.blocks) blocks.set(`${n.uri}#^${slug}`, blk.digest); } }
            else if (!isControlUri(n.uri)) stateNodes.set(n.uri, n);
          }
          for (const e of edges) if (e.rel === "anchors") {
            if (isControlUri(e.to.uri)) throw new ReactorConfigError(`anchors edge targets protected control file "${e.to.uri}"`);
            const sn = stateNodes.get(e.to.uri); if (sn !== undefined) codeEntries.set(sn.uri, sn.digest);
          }
          const anchorEdges: EvaluatedAnchorEdge[] = [], basisEdges: EvaluatedBasisEdge[] = [], diagnostics: Diagnostic[] = [], seenA = new Set<string>(), seenB = new Set<string>();
          for (const edge of edges) {
            const fromDoc = parsedDocs.get(edge.from.uri); if (fromDoc === undefined || !fromDoc.governed) continue;
            const slug = (edge.from.anchor?.startsWith("^") ? edge.from.anchor.slice(1) : undefined) ?? (edge.from.lineStart !== undefined ? fromDoc.lines.find((l) => l.line === edge.from.lineStart)?.blockId : undefined);
            const fromBlock = slug !== undefined ? fromDoc.blocks.get(slug) : undefined;
            if (edge.rel === "anchors") {
              if (fromBlock === undefined) { diagnostics.push({ code: "anchor/missing-block-id", level: "error", at: edge.from, message: `anchor from "${edge.from.uri}" requires ^slug-id` }); continue; }
              const sr = await ctx.doc.computeStateTargetDigest(input.snapshot, nodes, edge.to);
              if (!sr.ok) { diagnostics.push(sr.diagnostic); continue; }
              const fromKey = `${edge.from.uri}#^${fromBlock.id}`, toKey = formatStateKey(edge.to), k = ledgerEdgeKey(fromKey, toKey, "anchors");
              if (seenA.has(k)) continue; seenA.add(k);
              const rec = ledger.edges.get(k);
              anchorEdges.push({
                edge, fromKey, toKey, state: classifyAnchor(fromBlock.digest, sr.digest, rec),
                curFromDigest: fromBlock.digest, curToDigest: sr.digest,
                ...(rec !== undefined ? { recFromDigest: rec.from_digest, recToDigest: rec.to_digest } : {}),
                ...(sr.lineStart !== undefined ? { toLineStart: sr.lineStart } : {}),
                ...(sr.lineEnd !== undefined ? { toLineEnd: sr.lineEnd } : {}),
              });
            } else if (edge.rel === "basis") {
              const targetNode = docNodes.get(edge.to.uri); if (targetNode === undefined) continue;
              const rawLine = edge.from.lineStart !== undefined ? (fromDoc.lines.find((l) => l.line === edge.from.lineStart)?.raw ?? "") : "";
              const md = edge.meta?.["rawLineDigest"], fromKey = fromBlock !== undefined ? `${edge.from.uri}#^${fromBlock.id}` : edge.from.uri;
              const curFromDigest = fromBlock !== undefined ? fromBlock.digest : (typeof md === "string" ? md : sha256_16(rawLine.trim()));
              const cleanTo = edge.to.anchor?.startsWith("#") ? edge.to.anchor.slice(1) : edge.to.anchor;
              let toKey = targetNode.uri, curToDigest = targetNode.digest;
              if (cleanTo?.startsWith("^")) { const tb = parsedDocs.get(targetNode.uri)?.blocks.get(cleanTo.slice(1)); if (tb === undefined) continue; toKey = `${targetNode.uri}#^${tb.id}`; curToDigest = tb.digest; }
              const k = ledgerEdgeKey(fromKey, toKey, "basis");
              if (seenB.has(k)) continue; seenB.add(k);
              const rec = ledger.edges.get(k), state: BasisSyncState = rec === undefined ? "UNRECORDED" : curToDigest !== rec.to_digest ? "STALE" : "ALIGNED";
              basisEdges.push({ edge, fromKey, toKey, state, curFromDigest, curToDigest, ...(rec !== undefined ? { recFromDigest: rec.from_digest, recToDigest: rec.to_digest } : {}) });
            }
          }
          return (lastEval = { ledger, curDocTree: treeDigest16(docEntries), curCodeTree: treeDigest16(codeEntries), docUris: docUris.sort(cmp), stateUris: [...stateNodes.keys()].sort(cmp), blocks, docAliases, anchorEdges, basisEdges, diagnostics });
        })();
        evalCache.set(input.snapshot, { nodes, edges, promise });
        return promise;
      },
      lastEvaluation: () => lastEval, advance: advanceLedger, serialize: serializeLedgerToml,
    };
    ctx.provide("ledger", service);
    const unregExtract = ctx.stage.extract(async (_nodes, input) => { await service.loadLedger(input.snapshot); return []; });
    ctx.effect(() => () => { unregExtract(); ledgerCache = new WeakMap(); evalCache = new WeakMap(); lastEval = undefined; });
  },
});
