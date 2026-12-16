import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, definePlugin, type Node } from "@reactor/core";
import { extractCodeTodosPlugin } from "../src/extract-code-todos";
import { docServicePlugin } from "../src/service-doc";
import { graphServicePlugin, type GraphService } from "../src/service-graph";
import { startReactor } from "./helpers";

const docNode = (uri: string, content?: string): Node => ({ uri, kind: "doc", digest: `d-${uri}`, ...(content !== undefined ? { content } : {}), meta: { governed: true } });
const stateNode = (uri: string, content?: string): Node => ({ uri, kind: "state", digest: `s-${uri}`, ...(content !== undefined ? { content } : {}) });

async function runCodeTodos(nodes: readonly Node[]) {
  const snapshot = createMemorySnapshot(nodes);
  let graph: GraphService | undefined;
  const host = await startReactor((h) => {
    h.use(
      definePlugin({
        name: "fixture-input",
        apply(ctx) {
          ctx.input.register("fixture", async () => ({ snapshot }));
        },
      }),
      undefined,
    );
    h.use(docServicePlugin, undefined);
    h.use(graphServicePlugin, undefined);
    h.use(extractCodeTodosPlugin, undefined);
    h.use(
      definePlugin({
        name: "capture-graph",
        inject: ["graph"],
        apply(ctx) {
          graph = ctx.graph;
        },
      }),
      undefined,
    );
  });
  const input = await host.load("fixture");
  const res = await host.run(input);
  if (!graph) throw new Error("graph service not mounted");
  return { host, res, graph };
}

describe("extractCodeTodosPlugin", () => {
  test("extracts //, #, /*, --, and * TODO comments with CRLF line numbers", async () => {
    const files: Record<string, string> = {
      "docs/specs/auth.md": "# Auth\nToken rule ^c1\n",
      "docs/I-03.md": "# I-03\n",
      "docs/sql-spec.md": "# SQL\nQuery ^q1\n",
      "docs/a.md": "# A\nItem ^x\n",
      "src/app.ts": [
        "// TODO(docs/specs/auth.md#^c1)",
        "/* TODO(I-03) */ const x = 1;",
        "/**",
        " * TODO(docs/a.md#^x)",
        " */",
      ].join("\r\n"),
      "scripts/run.py": "# TODO(auth#^c1)\n",
      "db/init.sql": "-- TODO(sql-spec#^q1)\n",
    };
    const nodes = [
      docNode("docs/specs/auth.md", files["docs/specs/auth.md"]),
      docNode("docs/I-03.md", files["docs/I-03.md"]),
      docNode("docs/sql-spec.md", files["docs/sql-spec.md"]),
      docNode("docs/a.md", files["docs/a.md"]),
      stateNode("src/app.ts", files["src/app.ts"]),
      stateNode("scripts/run.py", files["scripts/run.py"]),
      stateNode("db/init.sql", files["db/init.sql"]),
    ];
    const { host, res } = await runCodeTodos(nodes);
    try {
      expect(res.diagnostics).toEqual([]);
      expect(res.edges).toEqual([
        {
          kind: "doc-state",
          rel: "plans",
          from: { uri: "docs/specs/auth.md", anchor: "^c1" },
          to: { uri: "src/app.ts", lineStart: 1, lineEnd: 1 },
          meta: { origin: "code-todo", rawTarget: "docs/specs/auth.md#^c1" },
        },
        {
          kind: "doc-state",
          rel: "plans",
          from: { uri: "docs/I-03.md" },
          to: { uri: "src/app.ts", lineStart: 2, lineEnd: 2 },
          meta: { origin: "code-todo", rawTarget: "I-03" },
        },
        {
          kind: "doc-state",
          rel: "plans",
          from: { uri: "docs/a.md", anchor: "^x" },
          to: { uri: "src/app.ts", lineStart: 4, lineEnd: 4 },
          meta: { origin: "code-todo", rawTarget: "docs/a.md#^x" },
        },
        {
          kind: "doc-state",
          rel: "plans",
          from: { uri: "docs/specs/auth.md", anchor: "^c1" },
          to: { uri: "scripts/run.py", lineStart: 1, lineEnd: 1 },
          meta: { origin: "code-todo", rawTarget: "auth#^c1" },
        },
        {
          kind: "doc-state",
          rel: "plans",
          from: { uri: "docs/sql-spec.md", anchor: "^q1" },
          to: { uri: "db/init.sql", lineStart: 1, lineEnd: 1 },
          meta: { origin: "code-todo", rawTarget: "sql-spec#^q1" },
        },
      ]);
    } finally {
      await host.dispose();
    }
  });

  test("skips .reactor/**, reactor.toml, doc nodes, and binary state nodes", async () => {
    const nodes = [
      docNode("docs/spec.md", "# Spec\n// TODO(docs/spec.md)\n"),
      stateNode("reactor.toml", "# TODO(docs/spec.md)\n"),
      stateNode(".reactor/ledger.toml", "# TODO(docs/spec.md)\n"),
      stateNode("assets/logo.png"),
    ];
    const { host, res } = await runCodeTodos(nodes);
    try {
      expect(res.edges).toEqual([]);
      expect(res.diagnostics).toEqual([]);
    } finally {
      await host.dispose();
    }
  });

  test("preserves unresolved doc targets and missing slugs for graphServicePlugin", async () => {
    const nodes = [
      docNode("docs/spec.md", "# Spec\nReal block ^c1\n"),
      stateNode(
        "src/app.ts",
        [
          "1", "2", "3", "4", "5", "6",
          "// TODO(docs/missing.md#^c1)",
          "8", "9", "10", "11",
          "// TODO(spec#^missing-slug)",
        ].join("\n"),
      ),
    ];
    const { host, res } = await runCodeTodos(nodes);
    try {
      expect(res.edges).toHaveLength(2);
      const codes = res.diagnostics.map((d) => ({ code: d.code, uri: d.at.uri, line: d.at.lineStart }));
      expect(codes).toEqual([
        { code: "graph/broken-link", uri: "src/app.ts", line: 7 },
        { code: "graph/broken-anchor", uri: "src/app.ts", line: 12 },
      ]);
    } finally {
      await host.dispose();
    }
  });

  test("supports bidirectional graph.neighbors queries", async () => {
    const nodes = [
      docNode("docs/spec.md", "# Spec\nContract ^c1\n"),
      stateNode("src/app.ts", "// TODO(docs/spec.md#^c1)\n"),
    ];
    const { host, graph } = await runCodeTodos(nodes);
    try {
      const inEdges = graph.neighbors("src/app.ts", "in", ["plans"]);
      const outEdges = graph.neighbors("docs/spec.md#^c1", "out", ["plans"]);
      expect(inEdges).toHaveLength(1);
      expect(outEdges).toHaveLength(1);
      expect(inEdges[0]?.from).toEqual({ uri: "docs/spec.md", anchor: "^c1" });
      expect(outEdges[0]?.to).toEqual({ uri: "src/app.ts", lineStart: 1, lineEnd: 1 });
    } finally {
      await host.dispose();
    }
  });

  test("ignores TODO(...) inside strings/templates while preserving real comments with quotes or regexes", async () => {
    const nodes = [
      docNode("docs/spec.md", "# Spec\nRule ^c1\n"),
      stateNode(
        "src/tricky.ts",
        [
          'const a = "// TODO(docs/missing.md#^x)";',
          "const b = '/* TODO(docs/missing.md#^y) */';",
          "const c = `\n// TODO(docs/missing.md#^z)\n${1 /* TODO(docs/spec.md#^c1) */ + 2}\n`;",
          'const re = /[,:"\\[\\]{}#\\r\\n]/; // TODO(docs/spec.md#^c1)',
          "i--; const afterDec = '// TODO(docs/missing.md#^d)';",
          "// 'unclosed quote in comment must not leak",
          "// TODO(docs/spec.md#^c1) don't break on apostrophe",
          '/* "quoted"',
          " * TODO(docs/spec.md#^c1)",
          " */",
          "const ok = 1; // TODO(docs/spec.md#^c1)",
          "switch (ok) { case 1:// TODO(docs/spec.md#^c1)\n break; }",
          "class Priv { #x = '// TODO(docs/missing.md#^p1)'; #y = `\n// TODO(docs/missing.md#^p2)\n`; } // TODO(docs/spec.md#^c1)",
          "const f = () => /`/;\n// TODO(docs/spec.md#^c1)",
          "const div = ok\n  / 2; // TODO(docs/spec.md#^c1)",
          "const post = (ok++) / 2; // TODO(docs/spec.md#^c1)",
          "let dec = 1; dec--; const postDec = dec-- / 2; // TODO(docs/spec.md#^c1)",
        ].join("\n"),
      ),
      stateNode(
        "scripts/docstr.py",
        ['doc = """', "# TODO(docs/missing.md#^p)", '"""', "x = 1 # TODO(docs/spec.md#^c1)"].join("\n"),
      ),
      stateNode(
        "src/life.rs",
        [
          "fn f<'a>(x: &'a str) { /* ok */ } // TODO(docs/spec.md#^c1)",
          "#[doc = \"// TODO(docs/missing.md#^r)\"] fn g<'b>(s: &'b str) { /* TODO(docs/spec.md#^c1) */ } // don't",
          "const Q: [char; 2] = ['\\'', '\"']; // TODO(docs/spec.md#^c1) \"note\"",
          "let ok = matches!(c, '\\\\' | '\"'); // TODO(docs/spec.md#^c1) \"note\"",
        ].join("\n"),
      ),
      stateNode(
        "pkg/raw.go",
        [
          "const s = `foo\\`",
          "const t = `${ // TODO(docs/missing.md#^go)",
          "}`",
          "// TODO(docs/spec.md#^c1)",
        ].join("\n"),
      ),
    ];
    const { host, res } = await runCodeTodos(nodes);
    try {
      expect(res.diagnostics).toEqual([]);
      expect(res.edges.map((e) => `${e.to.uri}:${e.to.lineStart}->${e.from.uri}${e.from.anchor ?? ""}`)).toEqual([
        "src/tricky.ts:5->docs/spec.md^c1", "src/tricky.ts:7->docs/spec.md^c1", "src/tricky.ts:10->docs/spec.md^c1",
        "src/tricky.ts:12->docs/spec.md^c1", "src/tricky.ts:14->docs/spec.md^c1", "src/tricky.ts:15->docs/spec.md^c1",
        "src/tricky.ts:19->docs/spec.md^c1", "src/tricky.ts:21->docs/spec.md^c1", "src/tricky.ts:23->docs/spec.md^c1",
        "src/tricky.ts:24->docs/spec.md^c1", "src/tricky.ts:25->docs/spec.md^c1",
        "scripts/docstr.py:4->docs/spec.md^c1", "src/life.rs:1->docs/spec.md^c1", "src/life.rs:2->docs/spec.md^c1",
        "src/life.rs:3->docs/spec.md^c1", "src/life.rs:4->docs/spec.md^c1", "pkg/raw.go:4->docs/spec.md^c1",
      ]);
    } finally { await host.dispose(); }
  });

  test("resolves frontmatter aliases in TODO(...) and reports doc/ambiguous-target on duplicate aliases", async () => {
    const ok = await runCodeTodos([
      docNode("docs/specs/S-02.md", "---\nreactor: true\naliases: [todo-alias]\n---\nSpec ^s1\n"),
      stateNode("src/app.ts", "// TODO(todo-alias#^s1)\n"),
    ]);
    try {
      expect(ok.res.diagnostics).toEqual([]);
      expect(ok.res.edges.map((e) => `${e.to.uri}:${e.to.lineStart}->${e.from.uri}${e.from.anchor ?? ""}`)).toEqual(["src/app.ts:1->docs/specs/S-02.md^s1"]);
    } finally { await ok.host.dispose(); }

    const dup = await runCodeTodos([
      docNode("docs/a.md", "---\nreactor: true\naliases: [dup-alias]\n---\nA ^s1\n"),
      docNode("docs/b.md", "---\nreactor: true\naliases: [dup-alias]\n---\nB ^s1\n"),
      stateNode("src/app.ts", "// TODO(dup-alias#^s1)\n"),
    ]);
    try {
      expect(dup.res.edges).toEqual([]);
      expect(dup.res.diagnostics.map((d) => ({ code: d.code, line: d.at.lineStart }))).toEqual([{ code: "doc/ambiguous-target", line: 1 }]);
    } finally { await dup.host.dispose(); }
  });
});
