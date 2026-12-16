const SYMBOL_DECL_RE = /^\s*(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:async\s+)?(?:function\*?|class|interface|type|const|let|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/;
const REGEX_PREV_CHARS = "=([,{;:!&|?~^+-*%";
const REGEX_PREV_KW = /(?:^|[^a-zA-Z0-9_$])(?:return|case|typeof|yield|await|throw|delete|void|in|of|new|else)\s*$/;

function hasClosingQuote(line: string, start: number, quote: string): boolean {
  for (let i = start; i < line.length; i++) {
    if (line[i] === "\\") { i++; continue; }
    if (line[i] === quote) return true;
  }
  return false;
}

function skipRegexLiteral(line: string, start: number): number | undefined {
  if (line[start + 1] === "/" || line[start + 1] === "*") return undefined;
  for (let i = start + 1, inClass = false; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") { i++; continue; }
    if (inClass) { if (ch === "]") inClass = false; continue; }
    if (ch === "[") { inClass = true; continue; }
    if (ch === "/") return i + 1;
  }
  return undefined;
}

const isRegexStart = (line: string, idx: number, lastSig: string): boolean =>
  lastSig === "" || lastSig === "=>" || (lastSig.length === 1 && REGEX_PREV_CHARS.includes(lastSig)) || REGEX_PREV_KW.test(line.slice(0, idx));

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

export function findSymbolRange(physLines: readonly string[], symbol: string): { readonly start: number; readonly end: number } | undefined {
  const start = physLines.findIndex((l) => SYMBOL_DECL_RE.exec(l)?.[1] === symbol);
  if (start < 0) return undefined;
  let braces = 0, parens = 0, sawBrace = false, inBlock = false, inTpl = false, lastSig = "";
  const tplBraces: number[] = [];
  for (let i = start; i < physLines.length; i++) {
    const line = physLines[i] ?? "";
    for (let j = 0, quote: string | null = null; j < line.length; j++) {
      const ch = line[j] ?? "", next = line[j + 1] ?? "";
      if (inBlock) { if (ch === "*" && next === "/") { inBlock = false; j++; } continue; }
      if (quote !== null) { if (ch === "\\") { j++; continue; } if (ch === quote) { lastSig = quote; quote = null; } continue; }
      if (inTpl) {
        if (ch === "\\") { j++; continue; }
        if (ch === "`") { inTpl = false; lastSig = "`"; continue; }
        if (ch === "$" && next === "{") { tplBraces.push(1); inTpl = false; lastSig = "{"; j++; }
        continue;
      }
      if (/\s/.test(ch)) continue;
      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") { inBlock = true; j++; continue; }
      if ((ch === "'" || ch === '"') && hasClosingQuote(line, j + 1, ch)) { quote = ch; continue; }
      if (ch === "`") { inTpl = true; continue; }
      if (ch === "/" && isRegexStart(line, j, lastSig)) {
        const end = skipRegexLiteral(line, j);
        if (end !== undefined) { j = end - 1; lastSig = "r"; continue; }
      }
      if (tplBraces.length > 0 && ch === "{") { tplBraces[tplBraces.length - 1] = (tplBraces[tplBraces.length - 1] ?? 0) + 1; lastSig = "{"; continue; }
      if (tplBraces.length > 0 && ch === "}") {
        const d = (tplBraces[tplBraces.length - 1] ?? 1) - 1;
        if (d === 0) { tplBraces.pop(); inTpl = true; } else tplBraces[tplBraces.length - 1] = d;
        lastSig = "}"; continue;
      }
      if (ch === "(" || ch === "[") parens++;
      else if (ch === ")" || ch === "]") parens = Math.max(0, parens - 1);
      else if (parens === 0 && ch === "{") { braces++; sawBrace = true; }
      else if (parens === 0 && ch === "}") {
        braces--;
        if (sawBrace && braces === 0) {
          const nc = peekNextCodeChar(physLines, i, j + 1);
          if (nc !== undefined && "{=:|&?".includes(nc)) { sawBrace = false; lastSig = "}"; continue; }
          return { start, end: i };
        }
      } else if (ch === ";" && !sawBrace && braces === 0 && parens === 0) return { start, end: i };
      lastSig = ch === ">" && lastSig === "=" ? "=>" : (ch === "+" || ch === "-") && j > 0 && line[j - 1] === ch ? ch + ch : ch;
    }
  }
  return { start, end: physLines.length - 1 };
}
