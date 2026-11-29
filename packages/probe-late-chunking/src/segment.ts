// allow: SIZE_OK — one cohesive markdown-to-spans translation; the task boundary fixes the 4-file set so it cannot be split
import type { SegmentGranularity, SpanRecord } from "./types.js";

export interface SegmentOptions {
  readonly granularity?: SegmentGranularity;
  readonly minSpanChars?: number;
}

export interface SegmentResult {
  readonly modelText: string;
  readonly spans: readonly SpanRecord[];
  readonly frontmatter: Record<string, unknown>;
}

const DEFAULT_MIN_SPAN_CHARS = 20;
const MAX_MERGED_SPAN_CHARS = 400;
const FENCE_LINE = /^\s*(```|~~~)/;
const ATX_HEADING = /^(#{1,6})\s+(.+)$/;
const INLINE_COMMENT = /<!--.*?-->/g;
const DELIMITER_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;
const THEMATIC_BREAK = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const SENTENCE_END = /[.!?;:]$/;
const CODE_MARKER = "[CODE]";

export function utf16ToCodePointOffsets(text: string): Int32Array {
  const offsets = new Int32Array(text.length + 1);
  let ascii = true;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0x7f) {
      ascii = false;
      break;
    }
  }
  if (ascii) {
    for (let i = 0; i <= text.length; i++) offsets[i] = i;
    return offsets;
  }
  let cp = 0;
  let i = 0;
  while (i < text.length) {
    offsets[i] = cp;
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code < 0xdc00 && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next < 0xe000) {
        offsets[i + 1] = cp;
        i += 2;
        cp += 1;
        continue;
      }
    }
    i += 1;
    cp += 1;
  }
  offsets[text.length] = cp;
  return offsets;
}

interface Entry {
  readonly text: string;
  readonly originalLine: number;
  readonly kind: "text" | "blank" | "fence" | "heading";
  readonly anchor?: string;
  readonly utf16Start: number;
  readonly utf16End: number;
}

interface Block {
  readonly lines: readonly Entry[];
  readonly anchor: string | undefined;
}

interface Draft {
  readonly lines: readonly Entry[];
  readonly anchor: string | undefined;
}

interface DraftRecord {
  readonly anchor: string | undefined;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly cpStart: number;
  readonly cpEnd: number;
}

function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\- ]/gu, "")
    .replace(/ /g, "-")
    .replace(/^-+|-+$/g, "");
}

function readFrontmatter(lines: readonly string[]): { readonly data: Record<string, unknown>; readonly bodyStart: number } {
  const opener = lines[0];
  if (opener !== "---") return { data: {}, bodyStart: 0 };
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined) break;
    if (!line.startsWith("---")) continue;
    let data: Record<string, unknown> = {};
    try {
      const parsed: unknown = Bun.YAML.parse(lines.slice(1, i).join("\n"));
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(parsed)) record[key] = value;
        data = record;
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      data = {};
    }
    return { data, bodyStart: i + 1 };
  }
  return { data: {}, bodyStart: 0 };
}

function parseEntries(lines: readonly string[], firstLineNumber: number): readonly Entry[] {
  const entries: Entry[] = [];
  let utf16 = 0;
  const push = (text: string, originalLine: number, kind: Entry["kind"], anchor?: string): void => {
    entries.push({
      text,
      originalLine,
      kind,
      ...(anchor !== undefined ? { anchor } : {}),
      utf16Start: utf16,
      utf16End: utf16 + text.length,
    });
    utf16 += text.length + 1;
  };
  let inComment = false;
  let fenceMarker: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const originalLine = firstLineNumber + i;
    const rawLine = lines[i];
    if (rawLine === undefined) break;
    if (fenceMarker !== undefined) {
      if (rawLine.trimStart().startsWith(fenceMarker)) fenceMarker = undefined;
      continue;
    }
    let touchedComment = false;
    let line = rawLine;
    if (inComment) {
      const close = line.indexOf("-->");
      if (close < 0) continue;
      line = line.slice(close + 3);
      inComment = false;
      touchedComment = true;
    }
    if (line.includes("<!--")) {
      line = line.replace(INLINE_COMMENT, " ");
      const open = line.indexOf("<!--");
      if (open >= 0) {
        line = line.slice(0, open);
        inComment = true;
      }
      touchedComment = true;
    }
    line = touchedComment ? line.replace(/ {2,}/g, " ").trim() : line.trim();
    if (line === "") {
      push("", originalLine, "blank");
      continue;
    }
    const fence = FENCE_LINE.exec(line);
    if (fence !== null) {
      const marker = fence[1];
      if (marker === undefined) throw new Error("fence marker capture missing");
      fenceMarker = marker;
      push(CODE_MARKER, originalLine, "fence");
      continue;
    }
    const heading = ATX_HEADING.exec(line);
    if (heading !== null) {
      const text = heading[2];
      if (text === undefined) throw new Error("heading text capture missing");
      push(line, originalLine, "heading", headingSlug(text));
      continue;
    }
    if (DELIMITER_ROW.test(line) || THEMATIC_BREAK.test(line)) continue;
    push(line, originalLine, "text");
  }
  return entries;
}

function buildBlocks(entries: readonly Entry[]): readonly Block[] {
  const blocks: Block[] = [];
  let current: Entry[] = [];
  let anchor: string | undefined;
  const flush = (): void => {
    if (current.length > 0) blocks.push({ lines: current, anchor });
    current = [];
  };
  for (const entry of entries) {
    if (entry.kind === "text") {
      current.push(entry);
      continue;
    }
    flush();
    if (entry.kind === "heading" && entry.anchor !== undefined) anchor = entry.anchor;
  }
  flush();
  return blocks;
}

function buildDrafts(blocks: readonly Block[], granularity: SegmentGranularity): readonly Draft[] {
  const drafts: Draft[] = [];
  for (const block of blocks) {
    if (granularity === "paragraph") {
      drafts.push({ lines: block.lines, anchor: block.anchor });
      continue;
    }
    if (granularity === "line") {
      for (const line of block.lines) drafts.push({ lines: [line], anchor: block.anchor });
      continue;
    }
    let group: Entry[] = [];
    for (const line of block.lines) {
      const last = group[group.length - 1];
      if (last !== undefined && SENTENCE_END.test(last.text)) {
        drafts.push({ lines: group, anchor: block.anchor });
        group = [];
      }
      group.push(line);
    }
    if (group.length > 0) drafts.push({ lines: group, anchor: block.anchor });
  }
  return drafts;
}

function cpAt(offsets: Int32Array, index: number): number {
  const value = offsets[index];
  if (value === undefined) throw new Error(`code point offset ${index} out of range`);
  return value;
}

function toRecords(drafts: readonly Draft[], offsets: Int32Array): readonly DraftRecord[] {
  return drafts.map((draft) => {
    const first = draft.lines[0];
    const last = draft.lines[draft.lines.length - 1];
    if (first === undefined || last === undefined) throw new Error("draft without lines");
    return {
      anchor: draft.anchor,
      lineStart: first.originalLine,
      lineEnd: last.originalLine,
      cpStart: cpAt(offsets, first.utf16Start),
      cpEnd: cpAt(offsets, last.utf16End),
    };
  });
}

export function segmentMarkdown(uri: string, rawContent: string, opts?: SegmentOptions): SegmentResult {
  const normalized = rawContent.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const frontmatter = readFrontmatter(lines);
  const entries = parseEntries(lines.slice(frontmatter.bodyStart), frontmatter.bodyStart + 1);
  const modelText = entries.map((entry) => entry.text).join("\n");
  const offsets = utf16ToCodePointOffsets(modelText);
  const drafts = buildDrafts(buildBlocks(entries), opts?.granularity ?? "auto");
  const minSpanChars = opts?.minSpanChars ?? DEFAULT_MIN_SPAN_CHARS;
  const merged: DraftRecord[] = [];
  for (const record of toRecords(drafts, offsets)) {
    const prev = merged[merged.length - 1];
    const length = record.cpEnd - record.cpStart;
    if (prev !== undefined && length < minSpanChars && prev.anchor === record.anchor && record.cpEnd - prev.cpStart <= MAX_MERGED_SPAN_CHARS) {
      merged[merged.length - 1] = { ...prev, lineEnd: record.lineEnd, cpEnd: record.cpEnd };
      continue;
    }
    merged.push(record);
  }
  const spans: SpanRecord[] = [];
  if (merged.length === 0) {
    if (modelText.trim() === "") return { modelText, spans, frontmatter: frontmatter.data };
    const firstEntry = entries[0];
    const lastEntry = entries[entries.length - 1];
    if (firstEntry === undefined || lastEntry === undefined) throw new Error("entries missing for whole-body fallback");
    spans.push({
      spanId: `${uri}#0`,
      uri,
      lineStart: firstEntry.originalLine,
      lineEnd: lastEntry.originalLine,
      cpStart: 0,
      cpEnd: cpAt(offsets, modelText.length),
    });
    return { modelText, spans, frontmatter: frontmatter.data };
  }
  merged.forEach((record, index) => {
    spans.push({
      spanId: `${uri}#${index}`,
      uri,
      ...(record.anchor !== undefined ? { anchor: record.anchor } : {}),
      lineStart: record.lineStart,
      lineEnd: record.lineEnd,
      cpStart: record.cpStart,
      cpEnd: record.cpEnd,
    });
  });
  return { modelText, spans, frontmatter: frontmatter.data };
}
