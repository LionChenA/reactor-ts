// allow: SIZE_OK — plan mandates this exact test file and coverage list; splitting is forbidden by the task boundary
import { describe, expect, test } from "bun:test";
import { segmentMarkdown, utf16ToCodePointOffsets } from "../src/segment";
import type { SegmentResult } from "../src/segment";
import type { SpanRecord } from "../src/types";

function sliceCp(modelText: string, span: SpanRecord): string {
  return Array.from(modelText).slice(span.cpStart, span.cpEnd).join("");
}

function onlySpan(result: SegmentResult, why: string): SpanRecord {
  if (result.spans.length !== 1) throw new Error(`${why}: expected exactly one span, got ${result.spans.length}`);
  const span = result.spans[0];
  if (span === undefined) throw new Error(`${why}: span missing`);
  return span;
}

function codePointCount(text: string): number {
  return Array.from(text).length;
}

describe("utf16ToCodePointOffsets", () => {
  test("maps astral emoji to one code point and CJK to exact cp boundaries", () => {
    const text = "A😀中B";
    const offsets = utf16ToCodePointOffsets(text);
    expect(Array.from(offsets)).toEqual([0, 1, 1, 2, 3, 4]);
    expect(offsets.length).toBe(text.length + 1);
    const start16 = text.indexOf("中");
    expect(offsets[start16]).toBe(2);
    expect(offsets[start16 + 1]).toBe(3);
    expect(codePointCount(text)).toBe(4);
  });

  test("pure ASCII text yields identity offsets across the whole boundary", () => {
    const offsets = utf16ToCodePointOffsets("abc");
    expect(Array.from(offsets)).toEqual([0, 1, 2, 3]);
    expect(offsets.length).toBe(4);
  });

  test("unpaired high surrogate still counts as one code point", () => {
    const offsets = utf16ToCodePointOffsets("\uD800x");
    expect(Array.from(offsets)).toEqual([0, 1, 2]);
  });
});

describe("segmentMarkdown structure", () => {
  test("normalizes CRLF and strips frontmatter while preserving original 1-based lines", () => {
    const raw = "---\r\nid: demo\r\n---\r\n\r\n# Title Here\r\n\r\nThis paragraph explains the normalized document.\r\n";
    const result = segmentMarkdown("docs/demo.md", raw);
    expect(result.frontmatter).toEqual({ id: "demo" });
    expect(result.modelText.includes("# Title Here")).toBe(true);
    const span = onlySpan(result, "crlf doc");
    expect(span.lineStart).toBe(7);
    expect(span.lineEnd).toBe(7);
    expect(span.anchor).toBe("title-here");
    expect(sliceCp(result.modelText, span)).toBe("This paragraph explains the normalized document.");
    expect(result.spans.some((candidate) => candidate.lineStart === 5)).toBe(false);
  });

  test("replaces fenced code blocks with [CODE] markers and emits zero code spans", () => {
    const raw = [
      "# Code Demo",
      "",
      "```python",
      "x = 1",
      "y = 2",
      "```",
      "",
      "After the code block finishes we return to prose.",
      "",
      "~~~text",
      "fenced tilde body",
      "~~~",
      "",
      "Final line concludes this small markdown document.",
    ].join("\n");
    const result = segmentMarkdown("docs/fenced.md", raw);
    expect(result.modelText.split("[CODE]").length - 1).toBe(2);
    expect(result.modelText.includes("x = 1")).toBe(false);
    expect(result.modelText.includes("fenced tilde body")).toBe(false);
    expect(result.spans.length).toBe(2);
    const first = result.spans[0];
    const second = result.spans[1];
    if (first === undefined || second === undefined) throw new Error("expected two spans");
    expect(first.lineStart).toBe(8);
    expect(first.lineEnd).toBe(8);
    expect(second.lineStart).toBe(14);
    expect(second.lineEnd).toBe(14);
    expect(sliceCp(result.modelText, first)).toBe("After the code block finishes we return to prose.");
    expect(sliceCp(result.modelText, second)).toBe("Final line concludes this small markdown document.");
  });

  test("masks multi-line and inline HTML comments without losing line positions", () => {
    const raw = [
      "# Comments",
      "",
      "<!-- a hidden note",
      "spanning lines -->",
      "",
      "Visible prose continues here onward.",
      "",
      "Inline <!-- sneaky --> text remains visible too.",
    ].join("\n");
    const result = segmentMarkdown("docs/comments.md", raw);
    expect(result.modelText.includes("hidden note")).toBe(false);
    expect(result.modelText.includes("spanning lines")).toBe(false);
    expect(result.modelText.includes("sneaky")).toBe(false);
    expect(result.spans.length).toBe(2);
    const first = result.spans[0];
    const second = result.spans[1];
    if (first === undefined || second === undefined) throw new Error("expected two spans");
    expect(first.lineStart).toBe(6);
    expect(sliceCp(result.modelText, first)).toBe("Visible prose continues here onward.");
    expect(second.lineStart).toBe(8);
    expect(sliceCp(result.modelText, second)).toBe("Inline text remains visible too.");
  });

  test("keeps ATX headings in model text, updates anchors, and emits no heading spans", () => {
    const raw = [
      "# My Section",
      "",
      "First paragraph under the top section heading.",
      "",
      "## Setup & Install",
      "",
      "Second paragraph under the nested section heading.",
    ].join("\n");
    const result = segmentMarkdown("docs/headings.md", raw);
    expect(result.spans.length).toBe(2);
    const first = result.spans[0];
    const second = result.spans[1];
    if (first === undefined || second === undefined) throw new Error("expected two spans");
    expect(first.anchor).toBe("my-section");
    expect(first.lineStart).toBe(3);
    expect(second.anchor).toBe("setup--install");
    expect(second.lineStart).toBe(7);
    expect(result.spans.some((candidate) => candidate.lineStart === 1 || candidate.lineStart === 5)).toBe(false);
  });

  test("derives CJK heading anchors and slices bilingual code points exactly", () => {
    const paragraph = "中文段落包含 emoji 😀 与 English mixed tokens.";
    const raw = `# 安装 指南\n\n${paragraph}\n`;
    const result = segmentMarkdown("docs/cjk.md", raw);
    const span = onlySpan(result, "cjk doc");
    expect(span.anchor).toBe("安装-指南");
    expect(sliceCp(result.modelText, span)).toBe(paragraph);
    expect(span.cpEnd - span.cpStart).toBe(codePointCount(paragraph));
  });

  test("skips table delimiter rows cleanly while keeping the surrounding table rows", () => {
    const raw = [
      "# Results",
      "",
      "| Col A | Col B |",
      "| --- | :---: |",
      "| 1 | 2 |",
      "",
      "Prose after the table keeps flowing along.",
    ].join("\n");
    const result = segmentMarkdown("docs/table.md", raw);
    expect(result.modelText.includes("---")).toBe(false);
    expect(result.spans.length).toBe(2);
    const tableSpan = result.spans[0];
    const proseSpan = result.spans[1];
    if (tableSpan === undefined || proseSpan === undefined) throw new Error("expected two spans");
    expect(tableSpan.lineStart).toBe(3);
    expect(tableSpan.lineEnd).toBe(5);
    expect(sliceCp(result.modelText, tableSpan)).toBe("| Col A | Col B |\n| 1 | 2 |");
    expect(proseSpan.lineStart).toBe(7);
    expect(sliceCp(result.modelText, proseSpan)).toBe("Prose after the table keeps flowing along.");
  });

  test("returns empty frontmatter and keeps body when frontmatter never closes", () => {
    const result = segmentMarkdown("docs/unclosed.md", "---\nnot frontmatter\n");
    expect(result.frontmatter).toEqual({});
    const span = onlySpan(result, "unclosed doc");
    expect(sliceCp(result.modelText, span)).toBe("not frontmatter");
    expect(span.lineStart).toBe(2);
  });
});

describe("segmentMarkdown granularity", () => {
  const DOC = [
    "# Styles",
    "",
    "The first style breaks each semantic sentence onto one line.",
    "A second semantic sentence lives on its own line here.",
    "",
    "This paragraph is hard wrapped at seventy two columns to mimic",
    "traditional RFC and PEP formatting conventions for prose blocks.",
  ].join("\n");
  const SENTENCE_A = "The first style breaks each semantic sentence onto one line.";
  const SENTENCE_B = "A second semantic sentence lives on its own line here.";
  const WRAPPED = "This paragraph is hard wrapped at seventy two columns to mimic\ntraditional RFC and PEP formatting conventions for prose blocks.";

  test("auto splits semantic line breaks but joins hard-wrapped prose", () => {
    const result = segmentMarkdown("docs/styles.md", DOC, { granularity: "auto" });
    expect(result.spans.length).toBe(3);
    const texts = result.spans.map((span) => sliceCp(result.modelText, span));
    expect(texts[0]).toBe(SENTENCE_A);
    expect(texts[1]).toBe(SENTENCE_B);
    expect(texts[2]).toBe(WRAPPED);
    const wrapped = result.spans[2];
    if (wrapped === undefined) throw new Error("expected wrapped span");
    expect(wrapped.lineStart).toBe(6);
    expect(wrapped.lineEnd).toBe(7);
  });

  test("paragraph mode merges whole blocks regardless of semantic breaks", () => {
    const result = segmentMarkdown("docs/styles.md", DOC, { granularity: "paragraph" });
    expect(result.spans.length).toBe(2);
    const texts = result.spans.map((span) => sliceCp(result.modelText, span));
    expect(texts[0]).toBe(`${SENTENCE_A}\n${SENTENCE_B}`);
    expect(texts[1]).toBe(WRAPPED);
  });

  test("line mode emits one span per line", () => {
    const result = segmentMarkdown("docs/styles.md", DOC, { granularity: "line" });
    expect(result.spans.length).toBe(4);
    const texts = result.spans.map((span) => sliceCp(result.modelText, span));
    expect(texts).toEqual([SENTENCE_A, SENTENCE_B, ...WRAPPED.split("\n")]);
  });
});

describe("segmentMarkdown span merging", () => {
  test("merges short fragments into the preceding same-section span", () => {
    const raw = [
      "# Merge",
      "",
      "This is a sufficiently long opening paragraph for stable testing.",
      "",
      "Short.",
      "",
      "Another sufficiently long paragraph appears at the very end now.",
    ].join("\n");
    const result = segmentMarkdown("docs/merge.md", raw);
    expect(result.spans.length).toBe(2);
    const first = result.spans[0];
    const second = result.spans[1];
    if (first === undefined || second === undefined) throw new Error("expected two spans");
    expect(sliceCp(result.modelText, first)).toBe(
      "This is a sufficiently long opening paragraph for stable testing.\n\nShort.",
    );
    expect(first.lineStart).toBe(3);
    expect(first.lineEnd).toBe(5);
    expect(second.lineStart).toBe(7);
    expect(sliceCp(result.modelText, second)).toBe("Another sufficiently long paragraph appears at the very end now.");
  });

  test("refuses to merge when the combined span would exceed 400 code points", () => {
    const long = "padding text ".repeat(34).trimEnd();
    const raw = `# Cap\n\n${long}\n\nShort.\n`;
    const result = segmentMarkdown("docs/cap.md", raw);
    expect(result.spans.length).toBe(2);
    const longSpan = result.spans[0];
    const shortSpan = result.spans[1];
    if (longSpan === undefined || shortSpan === undefined) throw new Error("expected two spans");
    expect(sliceCp(result.modelText, longSpan)).toBe(long);
    expect(sliceCp(result.modelText, shortSpan)).toBe("Short.");
    expect(shortSpan.cpEnd - shortSpan.cpStart).toBe(codePointCount("Short."));
  });

  test("honors an explicit minSpanChars option", () => {
    const raw = "# Threshold\n\nA paragraph that barely clears twenty chars.\n\nTiny.\n";
    const strict = segmentMarkdown("docs/threshold.md", raw, { minSpanChars: 100 });
    expect(strict.spans.length).toBe(1);
    const merged = strict.spans[0];
    if (merged === undefined) throw new Error("expected merged span");
    expect(sliceCp(strict.modelText, merged)).toBe("A paragraph that barely clears twenty chars.\n\nTiny.");
    const lenient = segmentMarkdown("docs/threshold.md", raw, { minSpanChars: 5 });
    expect(lenient.spans.length).toBe(2);
    const kept = lenient.spans[1];
    if (kept === undefined) throw new Error("expected kept short span");
    expect(sliceCp(lenient.modelText, kept)).toBe("Tiny.");
  });

  test("stub docs fall back to one whole-body span", () => {
    const result = segmentMarkdown("docs/stub.md", "stub.");
    const span = onlySpan(result, "stub doc");
    expect(sliceCp(result.modelText, span)).toBe("stub.");
    expect(span.cpStart).toBe(0);
    expect(span.cpEnd).toBe(codePointCount("stub."));
    expect(span.lineStart).toBe(1);
    expect(span.lineEnd).toBe(1);
  });

  test("empty content yields zero spans and empty frontmatter", () => {
    const result = segmentMarkdown("docs/empty.md", "");
    expect(result.spans).toEqual([]);
    expect(result.frontmatter).toEqual({});
  });
});
