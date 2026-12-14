import { dirname, join, normalize } from "node:path/posix";
import type { Diagnostic, Location, Node, Snapshot } from "@reactor/core";
import { definePlugin } from "@reactor/core";
import { normLf, ReactorConfigError, sha256_16 } from "./digest";
import { DEFAULT_DOC_EXTENSIONS, isDocUri } from "./doc-extensions";

export { ReactorConfigError };
export const BLOCK_ID_RE = /\s+\^([a-zA-Z0-9][a-zA-Z0-9-_]*)\s*$/;
const FENCE_RE = /^\s*(```|~~~)/, LINE_RANGE_RE = /^L(\d+)(?:-L?(\d+))?$/;
const SYMBOL_DECL_RE = /^\s*(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:async\s+)?(?:function\*?|class|interface|type|const|let|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/;

export type RelationKind = "doc-doc" | "doc-state" | "any";
export interface RelationSpec { readonly kind: RelationKind; readonly acyclic?: boolean; readonly staleHop?: number; readonly tracked?: boolean; readonly closeGate?: boolean; readonly forbidActiveDependents?: boolean; }
export interface WorkspaceConfig {
  readonly version: 1; readonly relations: Readonly<Record<string, RelationSpec>>;
  readonly vocab: { readonly phases: readonly string[]; readonly kinds: readonly string[]; readonly subkinds: readonly string[] };
  readonly docExtensions: readonly string[]; readonly ignoreDirs: readonly string[]; readonly aliases: Readonly<Record<string, string>>;
  readonly cohesion: { readonly enabled: boolean; readonly maxDocLines?: number; readonly maxParagraphSentences?: number };
}
export interface DocBlock { readonly id: string; readonly anchor: string; readonly stmt: string; readonly digest: string; readonly line: number; readonly location: Location; }
export interface NonFencedLine { readonly line: number; readonly raw: string; readonly blockId?: string; }
export interface ParsedDoc {
  readonly uri: string; readonly governed: boolean; readonly phase: string;
  readonly kind?: string; readonly subkind?: string; readonly state?: string; readonly title?: string;
  readonly tags: readonly string[]; readonly aliases: readonly string[]; readonly legacyKeys: readonly string[];
  readonly frontmatter: Readonly<Record<string, unknown>> | null; readonly bodyLine: number;
  readonly lines: readonly NonFencedLine[]; readonly blocks: ReadonlyMap<string, DocBlock>; readonly diagnostics: readonly Diagnostic[];
}
export interface ResolvedTarget { readonly kind: "doc-doc" | "doc-state"; readonly location: Location; readonly diagnostic?: Diagnostic; }
export type StateDigestResult = { readonly ok: true; readonly digest: string; readonly lineStart?: number; readonly lineEnd?: number } | { readonly ok: false; readonly diagnostic: Diagnostic };
export interface DocServiceConfig { readonly configUri?: string; }
export interface DocService {
  loadConfig(snapshot: Snapshot): Promise<WorkspaceConfig>;
  parseDoc(snapshot: Snapshot, node: Node, config?: WorkspaceConfig): Promise<ParsedDoc>;
  parseDocs(snapshot: Snapshot, nodes: readonly Node[]): Promise<ReadonlyMap<string, ParsedDoc>>;
  computeStateTargetDigest(snapshot: Snapshot, nodes: readonly Node[], target: Location): Promise<StateDigestResult>;
  resolveDocTarget(fromDocUri: string, rawTarget: string, nodes: readonly Node[], config: WorkspaceConfig): { readonly location: Location; readonly diagnostic?: Diagnostic };
  resolveStateTarget(fromDocUri: string, rawTarget: string, config: WorkspaceConfig): Location;
  resolveTarget(fromDocUri: string, rawTarget: string, relSpec: RelationSpec | undefined, nodes: readonly Node[], config: WorkspaceConfig): ResolvedTarget;
}
declare module "@reactor/core" { interface Services { doc: DocService; } }

const DEFAULT_PHASES: readonly string[] = ["chaos", "exploring", "lattice", "stone", "archived"];
const DEFAULT_IGNORE_DIRS: readonly string[] = [".git", "node_modules", "target", "dist", "archive", ".wayfinder", ".omo"];
const LEGACY_KEYS: readonly string[] = ["id", "depends_on", "ack", "anchors", "co_change"];
const DEFAULT_RELATIONS: Readonly<Record<string, RelationSpec>> = {
  basis: { kind: "doc-doc", acyclic: true, staleHop: 1, tracked: true }, anchors: { kind: "doc-state", tracked: true },
  plans: { kind: "any", closeGate: true, tracked: false }, supersedes: { kind: "doc-doc", acyclic: true, forbidActiveDependents: true, tracked: false }, mentions: { kind: "doc-doc", tracked: false },
};
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const errDiag = (code: string, at: Location, message: string, related?: readonly Location[]): Diagnostic => ({ code, level: "error", at, message, ...(related ? { related } : {}) });
const cfgFail = (msg: string, cause?: unknown): never => { throw new ReactorConfigError(`reactor.toml: ${msg}`, cause === undefined ? undefined : { cause }); };
const asTable = (v: unknown, label: string): Record<string, unknown> => (v === undefined ? {} : isRec(v) ? v : cfgFail(`${label} must be a table`));
const strArr = (v: unknown, label: string, fb: readonly string[]): readonly string[] => v === undefined ? fb : Array.isArray(v) && v.every((x) => typeof x === "string") ? [...v] : cfgFail(`${label} must be string[]`);
const optBool = (v: unknown, label: string): boolean | undefined => (v === undefined || typeof v === "boolean" ? v : cfgFail(`${label} must be boolean`));
const optNum = (v: unknown, label: string): number | undefined => (v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= 0) ? v : cfgFail(`${label} must be >= 0`));
const strMap = (v: unknown, label: string): Record<string, string> => { const o: Record<string, string> = {}; for (const [k, val] of Object.entries(asTable(v, label))) o[k] = typeof val === "string" ? val : cfgFail(`${label}.${k} must be string`); return o; };
function parseRelationSpec(name: string, raw: unknown, base?: RelationSpec): RelationSpec {
  const rec = asTable(raw, `[relations.${name}]`), kind = rec["kind"] ?? base?.kind;
  if (kind !== "doc-doc" && kind !== "doc-state" && kind !== "any") return cfgFail(`[relations.${name}].kind invalid`);
  const acyclic = optBool(rec["acyclic"], "acyclic") ?? base?.acyclic, tracked = optBool(rec["tracked"], "tracked") ?? base?.tracked;
  const staleHop = optNum(rec["stale_hop"] ?? rec["staleHop"], "stale_hop") ?? base?.staleHop, closeGate = optBool(rec["close_gate"] ?? rec["closeGate"], "close_gate") ?? base?.closeGate;
  const forbidActive = optBool(rec["forbid_active_dependents"] ?? rec["forbidActiveDependents"], "forbid_active_dependents") ?? base?.forbidActiveDependents;
  return { kind, ...(acyclic !== undefined ? { acyclic } : {}), ...(staleHop !== undefined ? { staleHop } : {}), ...(tracked !== undefined ? { tracked } : {}), ...(closeGate !== undefined ? { closeGate } : {}), ...(forbidActive !== undefined ? { forbidActiveDependents: forbidActive } : {}) };
}
function parseWorkspaceConfig(raw: string | undefined): WorkspaceConfig {
  if (raw === undefined) return { version: 1, relations: { ...DEFAULT_RELATIONS }, docExtensions: DEFAULT_DOC_EXTENSIONS, ignoreDirs: DEFAULT_IGNORE_DIRS, aliases: {}, cohesion: { enabled: false }, vocab: { phases: DEFAULT_PHASES, kinds: [], subkinds: [] } };
  let parsed: unknown;
  try { parsed = Bun.TOML.parse(raw); } catch (err) { if (err instanceof Error) cfgFail(`malformed TOML: ${err.message}`, err); cfgFail(`malformed TOML: ${String(err)}`); }
  if (!isRec(parsed)) return cfgFail("root must be a table");
  if (parsed["version"] !== undefined && parsed["version"] !== 1) return cfgFail(`unsupported version: ${String(parsed["version"])}`);
  const vocab = asTable(parsed["vocab"], "[vocab]"), ws = asTable(parsed["workspace"], "[workspace]"), coh = asTable(parsed["cohesion"], "[cohesion]");
  const phases = strArr(vocab["phases"], "vocab.phases", DEFAULT_PHASES);
  if (phases.length === 0) return cfgFail("vocab.phases must not be empty");
  const relations: Record<string, RelationSpec> = { ...DEFAULT_RELATIONS };
  for (const [name, spec] of Object.entries(asTable(parsed["relations"], "[relations]"))) relations[name] = parseRelationSpec(name, spec, DEFAULT_RELATIONS[name]);
  const maxDocLines = optNum(coh["max_doc_lines"] ?? coh["maxDocLines"], "cohesion.max_doc_lines"), maxParagraphSentences = optNum(coh["max_paragraph_sentences"] ?? coh["maxParagraphSentences"], "cohesion.max_paragraph_sentences");
  return {
    version: 1, relations, vocab: { phases, kinds: strArr(vocab["kinds"], "vocab.kinds", []), subkinds: strArr(vocab["subkinds"], "vocab.subkinds", []) },
    docExtensions: strArr(ws["doc_extensions"], "workspace.doc_extensions", DEFAULT_DOC_EXTENSIONS), ignoreDirs: strArr(ws["ignore_dirs"], "workspace.ignore_dirs", DEFAULT_IGNORE_DIRS),
    aliases: { ...strMap(parsed["aliases"], "aliases"), ...strMap(ws["aliases"], "workspace.aliases") },
    cohesion: { enabled: optBool(coh["enabled"], "cohesion.enabled") ?? false, ...(maxDocLines !== undefined ? { maxDocLines } : {}), ...(maxParagraphSentences !== undefined ? { maxParagraphSentences } : {}) },
  };
}
const toStrList = (v: unknown): readonly string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const splitPhysLines = (raw: string): string[] => (raw.endsWith("\n") ? raw.slice(0, -1).split("\n") : raw.length === 0 ? [] : raw.split("\n"));
function parseDocContent(uri: string, content: string, config: WorkspaceConfig): ParsedDoc {
  const text = normLf(content), diagnostics: Diagnostic[] = [], fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  let frontmatter: Record<string, unknown> | null = null, bodyLine = 1;
  if (fm !== null && fm[1] !== undefined) {
    bodyLine = fm[0].endsWith("\n") ? fm[0].slice(0, -1).split("\n").length + 1 : text.split("\n").length + 1;
    let parsed: unknown, parseErr: string | undefined;
    try { parsed = Bun.YAML.parse(fm[1]); } catch (err) { if (!(err instanceof Error)) throw err; parseErr = err.message; }
    if (parseErr !== undefined || !isRec(parsed)) { if (/^\s*reactor:\s*true(?:\s*(?:#.*)?)?$/m.test(fm[1])) diagnostics.push(errDiag("config/invalid-frontmatter", { uri, lineStart: 1, lineEnd: 1 }, `invalid YAML frontmatter${parseErr ? `: ${parseErr}` : ""}`)); }
    else frontmatter = parsed;
  }
  const governed = frontmatter !== null && frontmatter["reactor"] === true, rawPhase = frontmatter?.["phase"];
  const phase = typeof rawPhase === "string" ? rawPhase : rawPhase === undefined ? "exploring" : "";
  if (governed && !config.vocab.phases.includes(phase)) diagnostics.push(errDiag("config/invalid-frontmatter", { uri, lineStart: 1, lineEnd: 1 }, `unknown phase "${String(rawPhase)}"`));
  const physLines = splitPhysLines(text), lines: NonFencedLine[] = [], blocks = new Map<string, DocBlock>();
  for (let i = bodyLine - 1, fenceChar: string | null = null; i < physLines.length; i++) {
    const raw = physLines[i] ?? "", lineNo = i + 1, fence = FENCE_RE.exec(raw);
    if (fence !== null && fence[1] !== undefined) { const ch = fence[1][0] ?? null; if (fenceChar === null) { fenceChar = ch; continue; } if (fenceChar === ch) { fenceChar = null; continue; } }
    if (fenceChar !== null) continue;
    const bm = BLOCK_ID_RE.exec(raw);
    let blockId: string | undefined;
    if (bm !== null && bm[1] !== undefined) {
      const slug = bm[1], stmt = raw.replace(BLOCK_ID_RE, "").trim(), loc: Location = { uri, anchor: `^${slug}`, lineStart: lineNo, lineEnd: lineNo };
      if (stmt === "") { if (governed) diagnostics.push(errDiag("doc/empty-block", loc, `empty statement for ^${slug}`)); }
      else if (blocks.has(slug)) { const first = blocks.get(slug); if (governed && first !== undefined) diagnostics.push(errDiag("doc/duplicate-block-id", loc, `duplicate block id ^${slug}`, [first.location])); }
      else { blocks.set(slug, { id: slug, anchor: `^${slug}`, stmt, digest: sha256_16(stmt), line: lineNo, location: loc }); blockId = slug; }
    }
    lines.push({ line: lineNo, raw, ...(blockId !== undefined ? { blockId } : {}) });
  }
  const optStr = (k: string): string | undefined => (typeof frontmatter?.[k] === "string" ? frontmatter[k] : undefined);
  const kind = optStr("kind"), subkind = optStr("subkind"), state = optStr("state"), title = optStr("title");
  return {
    uri, governed, phase: phase === "" ? "exploring" : phase,
    ...(kind !== undefined ? { kind } : {}), ...(subkind !== undefined ? { subkind } : {}), ...(state !== undefined ? { state } : {}), ...(title !== undefined ? { title } : {}),
    tags: toStrList(frontmatter?.["tags"]), aliases: toStrList(frontmatter?.["aliases"]),
    legacyKeys: frontmatter === null ? [] : LEGACY_KEYS.filter((k) => k in frontmatter), frontmatter, bodyLine, lines, blocks, diagnostics,
  };
}
function peekNextCodeChar(physLines: readonly string[], startLine: number, startCol: number): string | undefined {
  for (let i = startLine, inBlock = false; i < physLines.length; i++) {
    const line = physLines[i] ?? "";
    for (let j = i === startLine ? startCol : 0; j < line.length; j++) {
      const ch = line[j] ?? "", next = line[j + 1] ?? "";
      if (inBlock) { if (ch === "*" && next === "/") { inBlock = false; j++; } continue; }
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") { inBlock = true; j++; continue; }
      if (!/\s/.test(ch)) return ch;
    }
  }
  return undefined;
}
function findSymbolRange(physLines: readonly string[], symbol: string): { readonly start: number; readonly end: number } | undefined {
  const start = physLines.findIndex((l) => SYMBOL_DECL_RE.exec(l)?.[1] === symbol);
  if (start < 0) return undefined;
  for (let i = start, braces = 0, parens = 0, sawBrace = false, inBlock = false; i < physLines.length; i++) {
    const line = physLines[i] ?? "";
    for (let j = 0, quote: string | null = null; j < line.length; j++) {
      const ch = line[j] ?? "", next = line[j + 1] ?? "";
      if (inBlock) { if (ch === "*" && next === "/") { inBlock = false; j++; } continue; }
      if (quote !== null) { if (ch === "\\") { j++; continue; } if (ch === quote) quote = null; continue; }
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") { inBlock = true; j++; continue; }
      if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
      if (ch === "(" || ch === "[") parens++;
      else if (ch === ")" || ch === "]") parens = Math.max(0, parens - 1);
      else if (parens === 0 && ch === "{") { braces++; sawBrace = true; }
      else if (parens === 0 && ch === "}") { braces--; if (sawBrace && braces === 0) { const nc = peekNextCodeChar(physLines, i, j + 1); if (nc !== undefined && "{=:|&?".includes(nc)) { sawBrace = false; continue; } return { start, end: i }; } }
      else if (ch === ";" && !sawBrace && braces === 0 && parens === 0) return { start, end: i };
    }
  }
  return { start, end: physLines.length - 1 };
}
const splitTarget = (raw: string): { readonly path: string; readonly anchor?: string } => { const hash = raw.indexOf("#"); if (hash < 0) return { path: raw }; const a = raw.slice(hash + 1); return a === "" ? { path: raw.slice(0, hash) } : { path: raw.slice(0, hash), anchor: a }; };
const expandAlias = (raw: string, aliases: Readonly<Record<string, string>>): string => { for (const k of Object.keys(aliases).sort((a, b) => b.length - a.length)) { const m = aliases[k]; if (m !== undefined && (raw === k || raw.startsWith(`${k}/`))) return `${m}${raw.slice(k.length)}`; } return raw; };
export const docServicePlugin = definePlugin<DocServiceConfig | undefined>({
  name: "service-doc",
  apply(ctx, config) {
    const configUri = config?.configUri ?? "reactor.toml";
    let cfgCache = new WeakMap<Snapshot, Promise<WorkspaceConfig>>(), docCache = new WeakMap<Snapshot, Map<string, Promise<ParsedDoc>>>();
    ctx.effect(() => () => { cfgCache = new WeakMap(); docCache = new WeakMap(); });
    const service: DocService = {
      loadConfig(snapshot) { const h = cfgCache.get(snapshot); if (h !== undefined) return h; const p = snapshot.readContent(configUri).then(parseWorkspaceConfig); cfgCache.set(snapshot, p); return p; },
      parseDoc(snapshot, node, cfg) {
        let byNode = docCache.get(snapshot);
        if (byNode === undefined) { byNode = new Map(); docCache.set(snapshot, byNode); }
        const key = `${node.uri}\u0000${node.digest}`, hit = byNode.get(key);
        if (hit !== undefined) return hit;
        const p = (async () => parseDocContent(node.uri, (await snapshot.readContent(node.uri)) ?? "", cfg ?? (await service.loadConfig(snapshot))))();
        byNode.set(key, p);
        return p;
      },
      async parseDocs(snapshot, nodes) { const cfg = await service.loadConfig(snapshot), out = new Map<string, ParsedDoc>(); for (const n of nodes) if (n.kind === "doc") out.set(n.uri, await service.parseDoc(snapshot, n, cfg)); return out; },
      async computeStateTargetDigest(snapshot, nodes, target) {
        const node = nodes.find((n) => n.uri === target.uri) ?? snapshot.nodes.find((n) => n.uri === target.uri);
        if (target.anchor === undefined && target.lineStart === undefined) return node === undefined ? { ok: false, diagnostic: errDiag("anchor/missing-target", target, `missing target "${target.uri}"`) } : { ok: true, digest: node.digest };
        const content = await snapshot.readContent(target.uri);
        if (content === undefined) return { ok: false, diagnostic: errDiag("anchor/missing-target", target, `missing target "${target.uri}"`) };
        if (content.includes("\u0000") || content.includes("\ufffd")) return { ok: false, diagnostic: errDiag("anchor/binary-range", target, `binary file "${target.uri}"`) };
        const physLines = splitPhysLines(normLf(content)), lr = target.anchor !== undefined ? LINE_RANGE_RE.exec(target.anchor) : null;
        if (lr !== null || target.lineStart !== undefined) {
          const s = lr !== null ? Number(lr[1]) : (target.lineStart ?? 0), e = lr !== null ? (lr[2] !== undefined ? Number(lr[2]) : s) : (target.lineEnd ?? s);
          if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || s > e || e > physLines.length) return { ok: false, diagnostic: errDiag("anchor/range-out-of-bounds", target, `range ${s}-${e} out of bounds`) };
          return { ok: true, digest: sha256_16(physLines.slice(s - 1, e).join("\n")), lineStart: s, lineEnd: e };
        }
        const sym = target.anchor ?? "", found = findSymbolRange(physLines, sym);
        return found === undefined ? { ok: false, diagnostic: errDiag("anchor/missing-symbol", target, `missing symbol "${sym}"`) } : { ok: true, digest: sha256_16(physLines.slice(found.start, found.end + 1).join("\n")), lineStart: found.start + 1, lineEnd: found.end + 1 };
      },
      resolveDocTarget(fromDocUri, rawTarget, nodes, cfg) {
        const { path, anchor } = splitTarget(rawTarget), tail = anchor !== undefined ? { anchor } : {};
        if (path === "") return { location: { uri: fromDocUri, ...tail } };
        const expanded = expandAlias(path, cfg.aliases), docUris = nodes.filter((n) => n.kind === "doc").map((n) => n.uri), docSet = new Set(docUris);
        const hit = (base: string): string | undefined => docSet.has(base) ? base : cfg.docExtensions.map((e) => `${base}${e.startsWith(".") ? e : `.${e}`}`).find((u) => docSet.has(u));
        if (expanded.startsWith("./") || expanded.startsWith("../")) { const rel = normalize(join(dirname(fromDocUri), expanded)); return { location: { uri: hit(rel) ?? rel, ...tail } }; }
        const repoHit = hit(normalize(expanded)) ?? hit(normalize(join(dirname(fromDocUri), expanded)));
        if (repoHit !== undefined) return { location: { uri: repoHit, ...tail } };
        if (!expanded.includes("/")) {
          const matches = docUris.filter((u) => { const b = u.split("/").at(-1) ?? ""; return b === expanded || b.replace(/\.[^.]+$/, "") === expanded; });
          if (matches.length === 1 && matches[0] !== undefined) return { location: { uri: matches[0], ...tail } };
          if (matches.length > 1) return { location: { uri: expanded, ...tail }, diagnostic: errDiag("doc/ambiguous-target", { uri: fromDocUri }, `ambiguous target "${expanded}"`, matches.map((u) => ({ uri: u }))) };
        }
        return { location: { uri: normalize(expanded), ...tail } };
      },
      resolveStateTarget(fromDocUri, rawTarget, cfg) {
        const { path, anchor } = splitTarget(rawTarget), expanded = expandAlias(path, cfg.aliases);
        const uri = expanded.startsWith("./") || expanded.startsWith("../") ? normalize(join(dirname(fromDocUri), expanded)) : normalize(expanded);
        const lr = anchor !== undefined ? LINE_RANGE_RE.exec(anchor) : null;
        if (lr !== null && anchor !== undefined) return { uri, anchor, lineStart: Number(lr[1]), lineEnd: lr[2] !== undefined ? Number(lr[2]) : Number(lr[1]) };
        return anchor !== undefined ? { uri, anchor } : { uri };
      },
      resolveTarget(fromDocUri, rawTarget, relSpec, nodes, cfg) {
        if (relSpec?.kind === "doc-state") return { kind: "doc-state", location: service.resolveStateTarget(fromDocUri, rawTarget, cfg) };
        if (relSpec?.kind === "doc-doc") return { kind: "doc-doc", ...service.resolveDocTarget(fromDocUri, rawTarget, nodes, cfg) };
        const { path } = splitTarget(rawTarget), stateLoc = service.resolveStateTarget(fromDocUri, rawTarget, cfg);
        if ((path !== "" && !isDocUri(path, cfg.docExtensions) && nodes.some((n) => n.kind === "state" && n.uri === stateLoc.uri)) || (path.includes(".") && !isDocUri(path, cfg.docExtensions))) return { kind: "doc-state", location: stateLoc };
        return { kind: "doc-doc", ...service.resolveDocTarget(fromDocUri, rawTarget, nodes, cfg) };
      },
    };
    ctx.provide("doc", service);
    const unregExtract = ctx.stage.extract(async (nodes, input) => { await service.loadConfig(input.snapshot); await service.parseDocs(input.snapshot, nodes); return []; });
    const unregAnalyze = ctx.stage.analyze(async ({ nodes, input }) => [...(await service.parseDocs(input.snapshot, nodes)).values()].flatMap((d) => d.diagnostics));
    ctx.effect(() => () => { unregExtract(); unregAnalyze(); });
  },
});
