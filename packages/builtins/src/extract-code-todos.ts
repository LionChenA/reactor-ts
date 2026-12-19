import { definePlugin, type Diagnostic, type Edge, type Node, type RunInput, type Services } from "@reactor/core";
import { normLf } from "./digest";

export interface ExtractCodeTodosConfig {
  readonly excludePrefixes?: readonly string[];
}

const CODE_TODO_RE = /(?:\/\/|#|\/\*+|\*|--)\s*TODO\(\s*([^)#\s]+?)(?:#\^([a-zA-Z0-9][a-zA-Z0-9-_]*))?\s*\)/g;
const DEFAULT_EXCLUDES: readonly string[] = [".reactor/"];
const REGEX_PREV_CHARS = "=([,{;:!&|?~^+-*%";
const REGEX_PREV_KW = /(?:^|[^a-zA-Z0-9_$])(?:return|case|typeof|yield|await|throw|delete|void|in|of|new|else)\s*$/;
const JS_TS_EXTS = new Set(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]);
const C_LIKE_EXTS = new Set(["rs", "go", "java", "c", "h", "cc", "cpp", "hpp", "cs", "swift", "kt", "scala", "css", "scss"]);
const HASH_EXTS = new Set(["py", "pyw", "sh", "bash", "zsh", "rb", "pl", "pm", "r", "yaml", "yml", "toml", "conf", "ini", "mk", "tf", "hcl", "nix", "ps1"]);
const DASH_EXTS = new Set(["sql", "lua", "hs", "elm", "ada", "vhdl"]);

type LexMode = "code" | "block" | "template" | "raw_bt" | "triple_dq" | "triple_sq";
interface SyntaxProfile {
  readonly slash: boolean;
  readonly block: boolean;
  readonly hash: boolean;
  readonly dash: boolean;
  readonly regex: boolean;
  readonly backtick: "template" | "raw" | false;
  readonly tripleQuote: boolean;
  readonly rustLifetime: boolean;
}

function syntaxForUri(uri: string): SyntaxProfile {
  const base = uri.split("/").at(-1) ?? "";
  if (base === "Makefile" || base === "Dockerfile") {
    return { slash: false, block: false, hash: true, dash: false, regex: false, backtick: false, tripleQuote: false, rustLifetime: false };
  }
  const dot = base.lastIndexOf(".");
  const ext = dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
  if (JS_TS_EXTS.has(ext)) return { slash: true, block: true, hash: false, dash: false, regex: true, backtick: "template", tripleQuote: false, rustLifetime: false };
  if (C_LIKE_EXTS.has(ext)) return { slash: true, block: true, hash: false, dash: false, regex: false, backtick: ext === "go" || ext === "scala" ? "raw" : false, tripleQuote: false, rustLifetime: ext === "rs" };
  if (HASH_EXTS.has(ext)) return { slash: false, block: ext === "nix", hash: true, dash: false, regex: false, backtick: false, tripleQuote: ext === "py" || ext === "pyw", rustLifetime: false };
  if (DASH_EXTS.has(ext)) return { slash: false, block: ext === "sql", hash: false, dash: true, regex: false, backtick: false, tripleQuote: false, rustLifetime: false };
  return { slash: true, block: true, hash: true, dash: true, regex: false, backtick: false, tripleQuote: false, rustLifetime: false };
}

function hasClosingQuote(line: string, start: number, quote: string): boolean {
  for (let i = start; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\") { i += 1; continue; }
    if (ch === quote) return true;
  }
  return false;
}

function skipQuoted(line: string, start: number, quote: string): number {
  for (let i = start + 1; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\") { i += 1; continue; }
    if (ch === quote) return i + 1;
  }
  return line.length;
}

function skipRustChar(line: string, start: number): number | undefined {
  const next = line[start + 1];
  if (next === undefined || next === "'") return undefined;
  if (next !== "\\") return line[start + 2] === "'" ? start + 3 : undefined;
  for (let i = start + 3; i < Math.min(line.length, start + 14); i += 1) {
    if (line[i] === "'") return i + 1;
  }
  return undefined;
}

function skipRegexLiteral(line: string, start: number): number | undefined {
  if (line[start + 1] === "/") return undefined;
  let inClass = false;
  for (let i = start + 1; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\") { i += 1; continue; }
    if (inClass) { if (ch === "]") inClass = false; continue; }
    if (ch === "[") { inClass = true; continue; }
    if (ch === "/") return i + 1;
  }
  return undefined;
}

function isRegexStart(line: string, idx: number, lastSig: string): boolean {
  if (lastSig === "" || lastSig === "=>" || (lastSig.length === 1 && REGEX_PREV_CHARS.includes(lastSig))) return true;
  return REGEX_PREV_KW.test(line.slice(0, idx));
}

function extractCommentLines(uri: string, content: string): readonly { readonly lineNo: number; readonly text: string }[] {
  const syntax = syntaxForUri(uri);
  const lines = normLf(content).split("\n");
  const out: { lineNo: number; text: string }[] = [];
  let mode: LexMode = "code";
  let lastSig = "";
  const tplBraces: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    let buf = "";

    for (let j = 0; j < line.length; ) {
      const ch = line[j] ?? "";
      const next = line[j + 1] ?? "";
      if (mode === "block") {
        if (ch === "*" && next === "/") { buf += "*/"; j += 2; mode = "code"; continue; }
        buf += ch; j += 1; continue;
      }
      if (mode === "triple_dq") {
        if (ch === "\\") { j += 2; continue; }
        if (line.startsWith('"""', j)) { j += 3; mode = "code"; lastSig = '"'; continue; }
        j += 1; continue;
      }
      if (mode === "triple_sq") {
        if (ch === "\\") { j += 2; continue; }
        if (line.startsWith("'''", j)) { j += 3; mode = "code"; lastSig = "'"; continue; }
        j += 1; continue;
      }
      if (mode === "template") {
        if (ch === "\\") { j += 2; continue; }
        if (ch === "`") { j += 1; mode = "code"; lastSig = "`"; continue; }
        if (ch === "$" && next === "{") { tplBraces.push(1); j += 2; mode = "code"; lastSig = "{"; continue; }
        j += 1; continue;
      }
      if (mode === "raw_bt") {
        if (ch === "`") { j += 1; mode = "code"; lastSig = "`"; continue; }
        j += 1; continue;
      }
      if (ch === " " || ch === "\t" || ch === "\r") { j += 1; continue; }
      if (tplBraces.length > 0 && ch === "{") { tplBraces[tplBraces.length - 1] = (tplBraces[tplBraces.length - 1] ?? 0) + 1; lastSig = "{"; j += 1; continue; }
      if (tplBraces.length > 0 && ch === "}") {
        const d = (tplBraces[tplBraces.length - 1] ?? 1) - 1;
        if (d === 0) { tplBraces.pop(); mode = "template"; } else { tplBraces[tplBraces.length - 1] = d; }
        lastSig = "}"; j += 1; continue;
      }
      if (syntax.tripleQuote && line.startsWith('"""', j)) { mode = "triple_dq"; j += 3; continue; }
      if (syntax.tripleQuote && line.startsWith("'''", j)) { mode = "triple_sq"; j += 3; continue; }
      if (ch === "'" && syntax.rustLifetime) {
        const end = skipRustChar(line, j);
        j = end ?? j + 1;
        lastSig = "'";
        continue;
      }
      if ((ch === '"' || ch === "'") && hasClosingQuote(line, j + 1, ch)) { j = skipQuoted(line, j, ch); lastSig = ch; continue; }
      if (syntax.backtick !== false && ch === "`") { mode = syntax.backtick === "raw" ? "raw_bt" : "template"; j += 1; continue; }
      if (syntax.slash && ch === "/" && next === "/") { buf += line.slice(j); break; }
      if (syntax.block && ch === "/" && next === "*") { buf += "/*"; j += 2; mode = "block"; continue; }
      if (syntax.hash && ch === "#" && (j === 0 || /\s/.test(line[j - 1] ?? ""))) { buf += line.slice(j); break; }
      if (syntax.dash && ch === "-" && next === "-" && (j === 0 || /\s/.test(line[j - 1] ?? "")) && (j + 2 === line.length || /\s/.test(line[j + 2] ?? ""))) { buf += line.slice(j); break; }
      if (syntax.regex && ch === "/" && isRegexStart(line, j, lastSig)) {
        const end = skipRegexLiteral(line, j);
        if (end !== undefined) { j = end; lastSig = "r"; continue; }
      }
      if (ch === ">" && lastSig === "=") lastSig = "=>";
      else if ((ch === "+" || ch === "-") && j > 0 && line[j - 1] === ch) lastSig = ch + ch;
      else lastSig = ch;
      j += 1;
    }
    if (buf !== "") out.push({ lineNo: i + 1, text: buf });
  }
  return out;
}

async function scanCodeTodos(
  nodes: readonly Node[],
  input: RunInput,
  docSvc: Services["doc"],
  excludes: readonly string[],
): Promise<{ readonly edges: Edge[]; readonly diagnostics: Diagnostic[] }> {
  const [cfg, parsedDocs] = await Promise.all([docSvc.loadConfig(input.snapshot), docSvc.parseDocs(input.snapshot, nodes)]);
  const edges: Edge[] = [];
  const diagnostics: Diagnostic[] = [];

  for (const node of nodes) {
    if (node.kind !== "state") continue;
    if (node.uri === "reactor.toml" || excludes.some((p) => node.uri.startsWith(p))) continue;

    const content = await input.snapshot.readContent(node.uri);
    if (content === undefined) continue;

    for (const { lineNo, text } of extractCommentLines(node.uri, content)) {
      CODE_TODO_RE.lastIndex = 0;
      for (let match = CODE_TODO_RE.exec(text); match !== null; match = CODE_TODO_RE.exec(text)) {
        const rawDocPath = match[1];
        if (rawDocPath === undefined) continue;
        const slug = match[2];
        const rawTarget = slug !== undefined ? `${rawDocPath}#^${slug}` : rawDocPath;
        const resolved = docSvc.resolveDocTarget(node.uri, rawTarget, nodes, cfg, parsedDocs);
        if (resolved.diagnostic !== undefined) {
          diagnostics.push({ ...resolved.diagnostic, at: { uri: node.uri, lineStart: lineNo, lineEnd: lineNo } });
          continue;
        }
        edges.push({
          kind: "doc-state",
          rel: "plans",
          from: {
            uri: resolved.location.uri,
            ...(slug !== undefined ? { anchor: `^${slug}` } : {}),
          },
          to: { uri: node.uri, lineStart: lineNo, lineEnd: lineNo },
          meta: { origin: "code-todo", rawTarget },
        });
      }
    }
  }

  return { edges, diagnostics };
}

export const extractCodeTodosPlugin = definePlugin<ExtractCodeTodosConfig | undefined>({
  name: "extract-code-todos",
  inject: ["doc"],
  apply(ctx, config) {
    const excludes = config?.excludePrefixes ?? DEFAULT_EXCLUDES;
    const unregister = ctx.stage.extract(async (nodes, input) => (await scanCodeTodos(nodes, input, ctx.doc, excludes)).edges);
    const unregAnalyze = ctx.stage.analyze(async ({ nodes, input }) => (await scanCodeTodos(nodes, input, ctx.doc, excludes)).diagnostics);
    ctx.effect(() => () => { unregister(); unregAnalyze(); });
  },
});
