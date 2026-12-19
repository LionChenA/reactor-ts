import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, createReactor } from "@reactor/core";
import type { Edge, Node } from "@reactor/core";
import { normLf, sha256_16 } from "../src/digest";
import { extractRelationsPlugin } from "../src/extract-relations";
import { docServicePlugin } from "../src/service-doc";

const doc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: sha256_16(normLf(content)), content });
const state = (uri: string, content: string): Node => ({ uri, kind: "state", digest: sha256_16(normLf(content)), content });

async function extractAll(nodes: readonly Node[]): Promise<readonly Edge[]> {
  const host = createReactor();
  host.use(docServicePlugin, {});
  host.use(extractRelationsPlugin, undefined);
  await host.boot();
  try {
    return (await host.run({ snapshot: createMemorySnapshot(nodes) }, { upTo: "extract" })).edges;
  } finally {
    await host.dispose();
  }
}

describe("extractRelationsPlugin dataview and endpoint extraction", () => {
  test("extracts bracket and paren dataview fields with nested brackets, multi-targets, and ^slug-id metadata", async () => {
    const line4 = "Grounded in [basis:: [[P-07#^h1]]] and (basis:: [[P-07]]) and [basis:: [[P-07|Premise 7]]].";
    const line5 = "[anchors:: [auth](src/auth.ts#L10-L25)] ^c1";
    const line6 = "Replaces [supersedes:: [[Old]]] and (anchors:: [auth](src/auth.ts#L10-L25))";
    const line7 = "Multi [basis:: [[A#^a1]], [[B#^b1]]] + [plans:: [val](src/val.ts)]";
    const specContent = ["---", "reactor: true", "---", line4, line5, line6, line7, ""].join("\n");

    const edges = await extractAll([
      doc("docs/spec.md", specContent),
      doc("docs/P-07.md", "---\nreactor: true\n---\nRule ^h1\n"),
      doc("docs/Old.md", "---\nreactor: true\n---\nOld\n"),
      doc("docs/A.md", "---\nreactor: true\n---\nA ^a1\n"),
      doc("docs/B.md", "---\nreactor: true\n---\nB ^b1\n"),
      state("src/auth.ts", "export const auth = 1;\n"),
      state("src/val.ts", "export const val = 2;\n"),
    ]);

    expect(edges).toHaveLength(9);
    expect(edges[0]).toEqual({
      from: { uri: "docs/spec.md", lineStart: 4, lineEnd: 4 },
      to: { uri: "docs/P-07.md", anchor: "^h1" },
      kind: "doc-doc",
      rel: "basis",
      meta: { syntax: "dataview", hasLineBlockId: false, rawLineDigest: sha256_16(line4.trim()) },
    });
    expect(edges[1]?.to).toEqual({ uri: "docs/P-07.md" });
    expect(edges[2]?.to).toEqual({ uri: "docs/P-07.md" });
    expect(edges[3]).toEqual({
      from: { uri: "docs/spec.md", anchor: "^c1", lineStart: 5, lineEnd: 5 },
      to: { uri: "src/auth.ts", anchor: "L10-L25", lineStart: 10, lineEnd: 25 },
      kind: "doc-state",
      rel: "anchors",
      meta: { syntax: "dataview", hasLineBlockId: true, rawLineDigest: sha256_16(line5.trim()) },
    });
    expect(edges[4]).toMatchObject({ rel: "supersedes", kind: "doc-doc", to: { uri: "docs/Old.md" } });
    expect(edges[5]).toMatchObject({ rel: "anchors", kind: "doc-state", to: { uri: "src/auth.ts", anchor: "L10-L25", lineStart: 10, lineEnd: 25 } });
    expect(edges.slice(6)).toEqual([
      {
        from: { uri: "docs/spec.md", lineStart: 7, lineEnd: 7 },
        to: { uri: "docs/A.md", anchor: "^a1" },
        kind: "doc-doc",
        rel: "basis",
        meta: { syntax: "dataview", hasLineBlockId: false, rawLineDigest: sha256_16(line7.trim()) },
      },
      {
        from: { uri: "docs/spec.md", lineStart: 7, lineEnd: 7 },
        to: { uri: "docs/B.md", anchor: "^b1" },
        kind: "doc-doc",
        rel: "basis",
        meta: { syntax: "dataview", hasLineBlockId: false, rawLineDigest: sha256_16(line7.trim()) },
      },
      {
        from: { uri: "docs/spec.md", lineStart: 7, lineEnd: 7 },
        to: { uri: "src/val.ts" },
        kind: "doc-state",
        rel: "plans",
        meta: { syntax: "dataview", hasLineBlockId: false, rawLineDigest: sha256_16(line7.trim()) },
      },
    ]);
  });

  test("marks unknown dataview relations with meta.unknownRel while still resolving target", async () => {
    const edges = await extractAll([
      doc("a.md", "---\nreactor: true\n---\n[unknown_rel:: [[Target]]]\n"),
      doc("docs/Target.md", "---\nreactor: true\n---\n"),
    ]);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      rel: "unknown_rel",
      kind: "doc-doc",
      to: { uri: "docs/Target.md" },
      meta: { syntax: "dataview", unknownRel: true, hasLineBlockId: false },
    });
  });
});

describe("extractRelationsPlugin task checkboxes and prose mentions", () => {
  test("extracts open, unconverted done, and converted done task checkboxes accurately", async () => {
    const openAuth = "- [ ] implement [auth](src/auth.ts)";
    const openSpec = "1. [ ] refine [[Spec#^s1]] ^t2";
    const doneUnconverted = "- [x] unconverted [auth](src/auth.ts)";
    const doneUpperUnconverted = "- [X] missing [auth](src/auth.ts)";
    const doneConverted = "- [x] validated [anchors:: [val](src/val.ts)] ^v1";
    const doneConvertedBasis = "* [x] grounded [basis:: [[Spec#^s1]]]";

    const content = ["---", "reactor: true", "---", openAuth, openSpec, doneUnconverted, doneUpperUnconverted, doneConverted, doneConvertedBasis, ""].join("\n");
    const edges = await extractAll([
      doc("plan.md", content),
      doc("docs/Spec.md", "---\nreactor: true\n---\nSpec ^s1\n"),
      state("src/auth.ts", "export const a = 1;\n"),
      state("src/val.ts", "export const v = 1;\n"),
    ]);

    expect(edges).toEqual([
      {
        from: { uri: "plan.md", lineStart: 4, lineEnd: 4 },
        to: { uri: "src/auth.ts" },
        kind: "doc-state",
        rel: "plans",
        meta: { syntax: "task-checkbox", taskState: "open", hasLineBlockId: false, rawLineDigest: sha256_16(openAuth.trim()) },
      },
      {
        from: { uri: "plan.md", anchor: "^t2", lineStart: 5, lineEnd: 5 },
        to: { uri: "docs/Spec.md", anchor: "^s1" },
        kind: "doc-doc",
        rel: "plans",
        meta: { syntax: "task-checkbox", taskState: "open", hasLineBlockId: true, rawLineDigest: sha256_16(openSpec.trim()) },
      },
      {
        from: { uri: "plan.md", lineStart: 6, lineEnd: 6 },
        to: { uri: "src/auth.ts" },
        kind: "doc-state",
        rel: "plans",
        meta: { syntax: "task-checkbox", taskState: "done", unconvertedDoneTask: true, hasLineBlockId: false, rawLineDigest: sha256_16(doneUnconverted.trim()) },
      },
      {
        from: { uri: "plan.md", lineStart: 7, lineEnd: 7 },
        to: { uri: "src/auth.ts" },
        kind: "doc-state",
        rel: "plans",
        meta: { syntax: "task-checkbox", taskState: "done", unconvertedDoneTask: true, hasLineBlockId: false, rawLineDigest: sha256_16(doneUpperUnconverted.trim()) },
      },
      {
        from: { uri: "plan.md", anchor: "^v1", lineStart: 8, lineEnd: 8 },
        to: { uri: "src/val.ts" },
        kind: "doc-state",
        rel: "anchors",
        meta: { syntax: "dataview", taskState: "done", hasLineBlockId: true, rawLineDigest: sha256_16(doneConverted.trim()) },
      },
      {
        from: { uri: "plan.md", lineStart: 9, lineEnd: 9 },
        to: { uri: "docs/Spec.md", anchor: "^s1" },
        kind: "doc-doc",
        rel: "basis",
        meta: { syntax: "dataview", taskState: "done", hasLineBlockId: false, rawLineDigest: sha256_16(doneConvertedBasis.trim()) },
      },
    ]);
  });

  test("extracts untyped prose mentions while ignoring external URLs, same-file headings, and non-doc state links", async () => {
    const content = [
      "---",
      "reactor: true",
      "---",
      "See [[Note]], [[Note#^slug|Alias]], and [other](other.md#anchor).",
      "Ignore [http](http://example.com), [https](https://example.com), [mail](mailto:a@b.com), [sec](#local), and [code](src/auth.ts).",
      "",
    ].join("\n");

    const edges = await extractAll([
      doc("docs/guide.md", content),
      doc("docs/Note.md", "---\nreactor: true\n---\nLine ^slug\n"),
      doc("docs/other.md", "---\nreactor: true\n---\nOther\n"),
      state("src/auth.ts", "export const a = 1;\n"),
    ]);

    expect(edges.map((e) => ({ rel: e.rel, kind: e.kind, to: e.to }))).toEqual([
      { rel: "mentions", kind: "doc-doc", to: { uri: "docs/Note.md" } },
      { rel: "mentions", kind: "doc-doc", to: { uri: "docs/Note.md", anchor: "^slug" } },
      { rel: "mentions", kind: "doc-doc", to: { uri: "docs/other.md", anchor: "anchor" } },
    ]);
  });
});

describe("extractRelationsPlugin masking, custom relations, and disposal", () => {
  test("produces zero edges for fenced code, inline backtick spans, and abolished frontmatter depends_on/anchors", async () => {
    const content = [
      "---", "reactor: true", "depends_on:", "  - Old", "anchors:", "  - src/auth.ts", "---",
      "Inline `[basis:: [[Fake]]]` and `` `[plans:: [a](src/auth.ts)]` `` and `[[Ignored]]`.",
      "```ts", "[basis:: [[FakeFence]]]", "- [ ] [auth](src/auth.ts)", "```",
      "~~~md", "[[TildeFence]]", "~~~", "",
    ].join("\n");

    const edges = await extractAll([
      doc("mask.md", content),
      doc("Old.md", "---\nreactor: true\n---\n"),
      state("src/auth.ts", "export const a = 1;\n"),
    ]);
    expect(edges).toEqual([]);
  });

  test("extracts custom reactor.toml relation without unknownRel and unregisters stage hook on disposal", async () => {
    const nodes = [
      state("reactor.toml", '[relations.verifies]\nkind = "doc-state"\ntracked = true\n'),
      doc("spec.md", "---\nreactor: true\n---\n[verifies:: [auth](src/auth.ts#L1)]\n"),
      state("src/auth.ts", "export const a = 1;\n"),
    ];

    const host = createReactor();
    host.use(docServicePlugin, {});
    const unuse = host.use(extractRelationsPlugin, undefined);
    await host.boot();
    try {
      const snap = createMemorySnapshot(nodes);
      const first = await host.run({ snapshot: snap }, { upTo: "extract" });
      expect(first.edges).toHaveLength(1);
      expect(first.edges[0]?.rel).toBe("verifies");
      expect(first.edges[0]?.kind).toBe("doc-state");
      expect(first.edges[0]?.meta?.["unknownRel"]).toBeUndefined();

      await unuse();
      const afterDispose = await host.run({ snapshot: snap }, { upTo: "extract" });
      expect(afterDispose.edges).toEqual([]);
    } finally {
      await host.dispose();
    }
  });

  test("emits doc/malformed-relation for known dataview fields lacking links and resolves frontmatter aliases", async () => {
    const nodes = [
      doc("docs/a.md", "---\nreactor: true\n---\n[basis:: plain-target]\n[basis:: [[spec-alias#^c1]]]\n[note:: plain prose note]\n[toString:: prototype key]\n"),
      doc("docs/specs/S-01.md", "---\nreactor: true\naliases: [spec-alias]\n---\nContract ^c1\n"),
    ];
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(extractRelationsPlugin, undefined);
    await host.boot();
    try {
      const res = await host.run({ snapshot: createMemorySnapshot(nodes) });
      expect(res.edges.map((e) => e.to)).toEqual([{ uri: "docs/specs/S-01.md", anchor: "^c1" }]);
      expect(res.diagnostics.map((d) => ({ code: d.code, line: d.at.lineStart }))).toEqual([{ code: "doc/malformed-relation", line: 4 }]);
    } finally { await host.dispose(); }
  });

  test("emits doc/ambiguous-target without emitting a duplicate broken edge on duplicate aliases", async () => {
    const nodes = [
      doc("docs/a.md", "---\nreactor: true\n---\n[basis:: [[dup#^c1]]]\nSee [[dup]].\n"),
      doc("docs/one.md", "---\nreactor: true\naliases: [dup]\n---\nOne ^c1\n"),
      doc("docs/two.md", "---\nreactor: true\naliases: [dup]\n---\nTwo ^c1\n"),
    ];
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(extractRelationsPlugin, undefined);
    await host.boot();
    try {
      const res = await host.run({ snapshot: createMemorySnapshot(nodes) });
      expect(res.edges).toEqual([]);
      expect(res.diagnostics.map((d) => ({ code: d.code, line: d.at.lineStart }))).toEqual([
        { code: "doc/ambiguous-target", line: 4 }, { code: "doc/ambiguous-target", line: 5 },
      ]);
    } finally { await host.dispose(); }
  });
});
