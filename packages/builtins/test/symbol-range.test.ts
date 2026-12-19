import { describe, expect, test } from "bun:test";
import { findSymbolRange } from "../src/symbol-range";

describe("findSymbolRange", () => {
  test("slices object-typed params, arrow functions, and multi-line nested template literals", () => {
    const code = [
      "export function withObjParam(opts: { a: number }): { out: string } {",
      "  return { out: String(opts.a) };",
      "}",
      "export const arrowFn = (x: { a: number }): number => {",
      "  return x.a + 1;",
      "};",
      "export function tplFn(err: string): string {",
      "  const a = `line1 {",
      '  line2 ${err ? `nested: ${err}` : "none"}',
      "  }`;",
      "  return a;",
      "}",
      "export const afterTpl = 42;",
    ];
    expect(findSymbolRange(code, "withObjParam")).toEqual({ start: 0, end: 2 });
    expect(findSymbolRange(code, "arrowFn")).toEqual({ start: 3, end: 5 });
    expect(findSymbolRange(code, "tplFn")).toEqual({ start: 6, end: 11 });
    expect(findSymbolRange(code, "afterTpl")).toEqual({ start: 12, end: 12 });
    expect(findSymbolRange(code, "missingFn")).toBeUndefined();
  });

  test("ignores braces, backticks, slashes, and quotes inside regex literals", () => {
    const code = [
      "export function braceRe(): RegExp { return /\\}/; }",
      "export function tplRe(): RegExp {",
      "  const a = /\\{/;",
      "  const b = /`/;",
      "  const c = /https?:\\/\\//;",
      "  const d = /'/; // don't { fail",
      "  return a;",
      "}",
      "export const afterRe = 1;",
    ];
    expect(findSymbolRange(code, "braceRe")).toEqual({ start: 0, end: 0 });
    expect(findSymbolRange(code, "tplRe")).toEqual({ start: 1, end: 7 });
    expect(findSymbolRange(code, "afterRe")).toEqual({ start: 8, end: 8 });
  });
});
