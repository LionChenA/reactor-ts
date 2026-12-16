import { definePlugin, type Diagnostic, type Edge, type Location, type Node, type Services } from "@reactor/core";
import { sha256_16 } from "./digest";

export interface ExtractRelationsConfig {
  readonly includeMentions?: boolean;
}

type DocSvc = Services["doc"];
type Cfg = Awaited<ReturnType<DocSvc["loadConfig"]>>;
type ParsedDoc = Awaited<ReturnType<DocSvc["parseDoc"]>>;
type LineEntry = { readonly line: number; readonly raw: string; readonly blockId?: string };

interface ExtractEnv {
  readonly nodes: readonly Node[];
  readonly mentionNodes: readonly Node[];
  readonly docSvc: DocSvc;
  readonly cfg: Cfg;
  readonly parsedDocs: ReadonlyMap<string, ParsedDoc>;
  readonly includeMentions: boolean;
}

const DV_HEAD_RE = /^([a-zA-Z][a-zA-Z0-9_-]*)::\s*/;
const TASK_RE = /^\s*(?:[-*+]|\d+\.)\s+\[([ xX])\]\s+(.*)$/;
const WIKI_HEAD_RE = /^\[\[([^\]\n]+?)\]\]/;
const MD_HEAD_RE = /^\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/;
const EXTERNAL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

function maskInlineCode(line: string): string {
  let out = "";
  for (let i = 0; i < line.length; ) {
    if (line[i] !== "`") { out += line[i] ?? ""; i++; continue; }
    let open = 0;
    while (line[i + open] === "`") open++;
    let j = i + open, found = -1;
    while (j < line.length) {
      if (line[j] !== "`") { j++; continue; }
      let close = 0;
      while (line[j + close] === "`") close++;
      if (close === open) { found = j + close; break; }
      j += close;
    }
    if (found >= 0) { out += " ".repeat(found - i); i = found; }
    else { out += line.slice(i, i + open); i += open; }
  }
  return out;
}

function scanDataviewFields(line: string): { readonly fields: readonly { rel: string; value: string }[]; readonly remainder: string } {
  const fields: { rel: string; value: string }[] = [];
  let remainder = "";
  for (let i = 0; i < line.length; ) {
    const ch = line[i];
    if (ch !== "[" && ch !== "(") { remainder += ch ?? ""; i++; continue; }
    const closeCh = ch === "[" ? "]" : ")";
    const head = DV_HEAD_RE.exec(line.slice(i + 1));
    if (head === null || head[1] === undefined) { remainder += ch; i++; continue; }
    const valStart = i + 1 + head[0].length;
    let depth = 1, pos = i + 1;
    while (pos < line.length && depth > 0) {
      if (line[pos] === ch) depth++;
      else if (line[pos] === closeCh) depth--;
      pos++;
    }
    if (depth !== 0) { remainder += ch; i++; continue; }
    fields.push({ rel: head[1], value: line.slice(valStart, pos - 1) });
    remainder += " ".repeat(pos - i);
    i = pos;
  }
  return { fields, remainder };
}

function extractLinks(text: string): readonly { kind: "wiki" | "md"; target: string }[] {
  const links: { kind: "wiki" | "md"; target: string }[] = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] === "!" && text[i + 1] === "[") {
      const img = MD_HEAD_RE.exec(text.slice(i + 1));
      if (img !== null) { i += 1 + img[0].length; continue; }
    }
    if (text[i] !== "[") { i++; continue; }
    const wiki = WIKI_HEAD_RE.exec(text.slice(i));
    if (wiki !== null && wiki[1] !== undefined) {
      const target = (wiki[1].split("|")[0] ?? "").trim();
      if (target !== "") links.push({ kind: "wiki", target });
      i += wiki[0].length;
      continue;
    }
    const md = MD_HEAD_RE.exec(text.slice(i));
    if (md !== null && md[2] !== undefined) {
      const target = md[2].trim();
      if (target !== "") links.push({ kind: "md", target });
      i += md[0].length;
      continue;
    }
    i++;
  }
  return links;
}

function extractDocEdges(doc: { readonly uri: string; readonly lines: readonly LineEntry[] }, env: ExtractEnv): Edge[] {
  const edges: Edge[] = [];
  const { nodes, mentionNodes, docSvc, cfg, parsedDocs, includeMentions } = env;
  for (const line of doc.lines) {
    const masked = maskInlineCode(line.raw);
    const taskMatch = TASK_RE.exec(masked);
    const taskState: "open" | "done" | undefined = taskMatch === null ? undefined : taskMatch[1] === " " ? "open" : "done";
    const { fields, remainder } = scanDataviewFields(masked);
    const hasLineBlockId = line.blockId !== undefined;
    const rawLineDigest = sha256_16(line.raw.trim());
    const from: Location = line.blockId !== undefined
      ? { uri: doc.uri, anchor: `^${line.blockId}`, lineStart: line.line, lineEnd: line.line }
      : { uri: doc.uri, lineStart: line.line, lineEnd: line.line };

    for (const field of fields) {
      const relSpec = Object.hasOwn(cfg.relations, field.rel) ? cfg.relations[field.rel] : undefined;
      const unknownRel = relSpec === undefined;
      for (const link of extractLinks(field.value)) {
        if (EXTERNAL_SCHEME_RE.test(link.target)) continue;
        const pool = field.rel === "mentions" ? mentionNodes : nodes;
        const resolved = docSvc.resolveTarget(doc.uri, link.target, relSpec, pool, cfg, parsedDocs);
        edges.push({
          from,
          to: resolved.location,
          kind: resolved.kind,
          rel: field.rel,
          meta: {
            syntax: "dataview",
            hasLineBlockId,
            rawLineDigest,
            ...(taskState !== undefined ? { taskState } : {}),
            ...(taskState === "done" && field.rel === "plans" ? { unconvertedDoneTask: true } : {}),
            ...(unknownRel ? { unknownRel: true } : {}),
          },
        });
      }
    }

    const convertedDone = taskState === "done" && fields.some((f) => f.rel !== "plans");
    if (taskState !== undefined && !convertedDone) {
      for (const link of extractLinks(remainder)) {
        if (EXTERNAL_SCHEME_RE.test(link.target) || link.target.startsWith("#")) continue;
        const resolved = docSvc.resolveTarget(doc.uri, link.target, cfg.relations["plans"], nodes, cfg, parsedDocs);
        edges.push({
          from,
          to: resolved.location,
          kind: resolved.kind,
          rel: "plans",
          meta: { syntax: "task-checkbox", taskState, ...(taskState === "done" ? { unconvertedDoneTask: true } : {}), hasLineBlockId, rawLineDigest },
        });
      }
    } else if (includeMentions) {
      for (const link of extractLinks(remainder)) {
        if (EXTERNAL_SCHEME_RE.test(link.target) || link.target.startsWith("#")) continue;
        const resolved = docSvc.resolveTarget(doc.uri, link.target, link.kind === "md" ? undefined : cfg.relations["mentions"], mentionNodes, cfg, parsedDocs);
        if (link.kind === "md" && resolved.kind !== "doc-doc") continue;
        edges.push({ from, to: resolved.location, kind: resolved.kind, rel: "mentions", meta: { syntax: "prose", hasLineBlockId, rawLineDigest } });
      }
    }
  }
  return edges;
}

export const extractRelationsPlugin = definePlugin<ExtractRelationsConfig | undefined>({
  name: "extract-relations",
  inject: ["doc"],
  apply(ctx, config) {
    const includeMentions = config?.includeMentions !== false;
    const unregister = ctx.stage.extract(async (nodes, input) => {
      const cfg = await ctx.doc.loadConfig(input.snapshot);
      const parsedDocs = await ctx.doc.parseDocs(input.snapshot, nodes);
      const env: ExtractEnv = { nodes, mentionNodes: input.snapshot.nodes, docSvc: ctx.doc, cfg, parsedDocs, includeMentions };
      const edges: Edge[] = [];
      for (const parsed of parsedDocs.values()) edges.push(...extractDocEdges(parsed, env));
      return edges;
    });
    const unregAnalyze = ctx.stage.analyze(async ({ nodes, input }) => {
      const [cfg, parsedDocs] = await Promise.all([ctx.doc.loadConfig(input.snapshot), ctx.doc.parseDocs(input.snapshot, nodes)]);
      const out: Diagnostic[] = [];
      for (const parsed of parsedDocs.values()) {
        if (!parsed.governed) continue;
        for (const line of parsed.lines) {
          for (const field of scanDataviewFields(maskInlineCode(line.raw)).fields) {
            if (!Object.hasOwn(cfg.relations, field.rel) || extractLinks(field.value).length > 0) continue;
            out.push({
              code: "doc/malformed-relation",
              level: "error",
              at: { uri: parsed.uri, lineStart: line.line, lineEnd: line.line },
              message: `dataview field "${field.rel}::" in "${parsed.uri}" has no [[wikilink]] or [label](target) link`,
              hint: "Use [[Doc]] or [label](path) inside [rel:: ...], or wrap literal syntax examples in backticks.",
            });
          }
        }
      }
      return out;
    });
    ctx.effect(() => () => { unregister(); unregAnalyze(); });
  },
});
