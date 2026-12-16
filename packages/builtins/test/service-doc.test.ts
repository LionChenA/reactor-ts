import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { createMemorySnapshot, createReactor, definePlugin, ReactorStageError } from "@reactor/core";
import type { Diagnostic, Node } from "@reactor/core";
import * as digestMod from "../src/digest";
import { decodeUtf8OrBinary, normLf, sha256_16, treeDigest16 } from "../src/digest";
import { docServicePlugin, ReactorConfigError } from "../src/service-doc";
import type { DocService } from "../src/service-doc";

const doc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: sha256_16(normLf(content)), content });
const state = (uri: string, content: string): Node => ({ uri, kind: "state", digest: sha256_16(normLf(content)), content });

async function runWithDocService(
  nodes: readonly Node[],
  check?: (svc: DocService, nodes: readonly Node[], snapshot: ReturnType<typeof createMemorySnapshot>) => Promise<void>,
): Promise<{ readonly diagnostics: readonly Diagnostic[]; readonly service: DocService }> {
  let captured: DocService | undefined;
  const snapshot = createMemorySnapshot(nodes);
  const host = createReactor();
  host.use(docServicePlugin, {});
  host.use(definePlugin({ name: "probe", inject: ["doc"], apply(ctx) { captured = ctx.doc; } }), undefined);
  await host.boot();
  try {
    const result = await host.run({ snapshot });
    if (captured === undefined) throw new Error("doc service not injected");
    if (check !== undefined) await check(captured, result.nodes, snapshot);
    return { diagnostics: result.diagnostics, service: captured };
  } finally {
    await host.dispose();
  }
}

describe("digest utilities", () => {
  test("normLf and sha256_16 match node crypto SHA-256 16-hex prefix across CRLF and LF", () => {
    const expected = createHash("sha256").update("alpha\nbeta\n").digest("hex").slice(0, 16);
    expect(normLf("alpha\r\nbeta\r\n")).toBe("alpha\nbeta\n");
    expect(sha256_16(normLf("alpha\r\nbeta\r\n"))).toBe(expected);
    expect(sha256_16(new TextEncoder().encode("alpha\nbeta\n"))).toBe(expected);
  });

  test("decodeUtf8OrBinary normalizes UTF-8 LF and hashes raw bytes for NUL or invalid UTF-8", () => {
    const utf8 = decodeUtf8OrBinary(new TextEncoder().encode("line1\r\nline2"));
    expect(utf8).toEqual({ isBinary: false, text: "line1\nline2", digest: sha256_16("line1\nline2") });
    const nulBytes = new Uint8Array([0x61, 0x00, 0x62]);
    expect(decodeUtf8OrBinary(nulBytes)).toEqual({ isBinary: true, digest: sha256_16(nulBytes) });
    const badUtf8 = new Uint8Array([0xff, 0xfe, 0x0d, 0x0a]);
    expect(decodeUtf8OrBinary(badUtf8)).toEqual({ isBinary: true, digest: sha256_16(badUtf8) });
  });

  test("treeDigest16 hashes sorted lines with trailing LF and exports ReactorConfigError", () => {
    expect(digestMod.ReactorConfigError).toBe(ReactorConfigError);
    expect(treeDigest16([["b.md", "2222"], ["a.md", "1111"]])).toBe("10de8858d90e53d1");
    expect(treeDigest16(new Map([["b.md", "2222"], ["a.md", "1111"]]))).toBe(sha256_16("a.md\u00001111\nb.md\u00002222\n"));
    expect(treeDigest16([])).toBe(sha256_16(""));
  });
});

describe("docServicePlugin reactor.toml config", () => {
  test("provides default 5-relation registry and vocab when reactor.toml is absent", async () => {
    await runWithDocService([doc("a.md", "---\nreactor: true\n---\nhello\n")], async (svc, _nodes, snap) => {
      const cfg = await svc.loadConfig(snap);
      expect(cfg.version).toBe(1);
      expect(Object.keys(cfg.relations).sort()).toEqual(["anchors", "basis", "mentions", "plans", "supersedes"]);
      expect(cfg.relations["basis"]).toEqual({ kind: "doc-doc", acyclic: true, staleHop: 1, tracked: true });
      expect(cfg.relations["anchors"]).toEqual({ kind: "doc-state", tracked: true });
      expect(cfg.relations["plans"]).toEqual({ kind: "any", closeGate: true, tracked: false });
      expect(cfg.relations["supersedes"]).toEqual({ kind: "doc-doc", acyclic: true, forbidActiveDependents: true, tracked: false });
      expect(cfg.relations["mentions"]).toEqual({ kind: "doc-doc", tracked: false });
      expect(cfg.vocab.phases).toEqual(["chaos", "exploring", "lattice", "stone", "archived"]);
      expect(cfg.docExtensions).toEqual([".md"]);
    });
  });

  test("merges custom relations, open vocab, workspace aliases fallback, and cohesion", async () => {
    const toml = [
      '[aliases]\n"@pkg" = "packages/core"\n[workspace]\ndoc_extensions = [".md", ".mdx"]\nignore_dirs = [".git", "tmp"]',
      '[workspace.aliases]\n"@app" = "packages/app"\n[vocab]\nphases = ["draft", "exploring", "locked"]',
      'kinds = ["spec", "adr"]\nsubkinds = ["protocol"]\n[cohesion]\nenabled = true\nmax_doc_lines = 120',
      'max_paragraph_sentences = 3\n[relations.implements]\nkind = "doc-state"\ntracked = true',
    ].join("\n");
    await runWithDocService([state("reactor.toml", toml)], async (svc, _nodes, snap) => {
      const cfg = await svc.loadConfig(snap);
      expect(cfg.docExtensions).toEqual([".md", ".mdx"]);
      expect(cfg.ignoreDirs).toEqual([".git", "tmp"]);
      expect(cfg.aliases).toEqual({ "@pkg": "packages/core", "@app": "packages/app" });
      expect(cfg.vocab).toEqual({ phases: ["draft", "exploring", "locked"], kinds: ["spec", "adr"], subkinds: ["protocol"] });
      expect(cfg.cohesion).toEqual({ enabled: true, maxDocLines: 120, maxParagraphSentences: 3 });
      expect(cfg.relations["implements"]).toEqual({ kind: "doc-state", tracked: true });
      expect(cfg.relations["basis"]?.acyclic).toBe(true);
    });
  });

  test("fails fast with ReactorConfigError exitCode 2 on malformed TOML, wrong version, or bad relation schema", async () => {
    for (const badToml of ['bad = "unterminated', "version = 2\n", '[relations.bad]\nkind = "invalid-kind"\n']) {
      const host = createReactor();
      host.use(docServicePlugin, {});
      await host.boot();
      let caught: unknown;
      try { await host.run({ snapshot: createMemorySnapshot([state("reactor.toml", badToml)]) }); }
      catch (err) { caught = err; }
      finally { await host.dispose(); }
      expect(caught).toBeInstanceOf(ReactorStageError);
      const cause = caught instanceof ReactorStageError ? caught.cause : undefined;
      expect(cause).toBeInstanceOf(ReactorConfigError);
      expect(cause instanceof ReactorConfigError ? cause.exitCode : 0).toBe(2);
    }
  });
});

describe("frontmatter, ^slug-id blocks, and diagnostics", () => {
  test("parses strict reactor opt-in, open metadata, and legacy keys", async () => {
    const md = "---\nreactor: true\nkind: adr\nsubkind: storage\nstate: active\ntitle: Light Header\ntags: [m1, core]\naliases: [lh]\nid: LEGACY-1\ndepends_on: [P-01]\n---\nBody.\n";
    const nonStrict = doc("b.md", '---\nreactor: "true"\n---\nBody\n');
    await runWithDocService([doc("a.md", md), nonStrict], async (svc, [n0, n1], snap) => {
      if (n0 === undefined || n1 === undefined) throw new Error("expected two nodes");
      const parsedA = await svc.parseDoc(snap, n0);
      expect({ governed: parsedA.governed, phase: parsedA.phase, kind: parsedA.kind, subkind: parsedA.subkind, state: parsedA.state, title: parsedA.title, tags: parsedA.tags, aliases: parsedA.aliases, legacyKeys: parsedA.legacyKeys }).toEqual({
        governed: true, phase: "exploring", kind: "adr", subkind: "storage", state: "active", title: "Light Header", tags: ["m1", "core"], aliases: ["lh"], legacyKeys: ["id", "depends_on"],
      });
      expect((await svc.parseDoc(snap, n1)).governed).toBe(false);
    });
  });

  test("emits config/invalid-frontmatter for malformed YAML candidate, unknown phase, or non-empty vocab kind/subkind mismatch", async () => {
    const cfg = state("reactor.toml", '[vocab]\nkinds = ["spec"]\nsubkinds = ["core"]\n');
    const badYaml = doc("bad-yaml.md", "---\nreactor: true\nbad: [unclosed\n---\ntext\n");
    const badPhase = doc("bad-phase.md", "---\nreactor: true\nphase: cosmic\n---\ntext\n");
    const badVocab = doc("bad-vocab.md", "---\nreactor: true\nkind: guide\nsubkind: ui\n---\ntext\n");
    const nonStrVocab = doc("nonstr-vocab.md", "---\nreactor: true\nkind: 123\nsubkind: [core]\n---\ntext\n");
    const okVocab = doc("ok-vocab.md", "---\nreactor: true\nkind: spec\n---\ntext\n");
    const { diagnostics } = await runWithDocService([cfg, badYaml, badPhase, badVocab, nonStrVocab, okVocab]);
    expect(diagnostics.map((d) => `${d.at.uri}:${d.code}:${d.level}`).sort()).toEqual([
      "bad-phase.md:config/invalid-frontmatter:error",
      "bad-vocab.md:config/invalid-frontmatter:error",
      "bad-vocab.md:config/invalid-frontmatter:error",
      "bad-yaml.md:config/invalid-frontmatter:error",
      "nonstr-vocab.md:config/invalid-frontmatter:error",
      "nonstr-vocab.md:config/invalid-frontmatter:error",
    ]);
  });

  test("computes adjacent-line-invariant block_digest and catches empty or duplicate ^slug-id", async () => {
    const base = doc("spec.md", "---\nreactor: true\n---\nIntro\nContract line ^c1\nOutro\n```\nContract line ^c1\n```\n~~~\nFake ^c2\n~~~\n");
    const padded = doc("spec.md", "---\nreactor: true\n---\nA1\nA2\nA3\nA4\nA5\nIntro\nContract line ^c1\nB1\nB2\nB3\nB4\nB5\nOutro\n");
    let dBase = "", dPadded = "";
    await runWithDocService([base], async (svc, [n0], snap) => {
      if (n0 === undefined) throw new Error("missing node");
      const parsed = await svc.parseDoc(snap, n0);
      const b = parsed.blocks.get("c1");
      expect(b?.stmt).toBe("Contract line");
      expect(b?.line).toBe(5);
      expect(b?.location).toEqual({ uri: "spec.md", anchor: "^c1", lineStart: 5, lineEnd: 5 });
      expect(parsed.blocks.has("c2")).toBe(false);
      dBase = b?.digest ?? "";
    });
    await runWithDocService([padded], async (svc, [n0], snap) => {
      if (n0 === undefined) throw new Error("missing node");
      const b = (await svc.parseDoc(snap, n0)).blocks.get("c1");
      expect(b?.line).toBe(10);
      dPadded = b?.digest ?? "";
    });
    expect(dBase).toMatch(/^[0-9a-f]{16}$/);
    expect(dBase).toBe(dPadded);

    const errDoc = doc("err.md", "---\nreactor: true\n---\n  ^empty\nFirst ^dup-id\nSecond ^dup-id\n");
    const { diagnostics } = await runWithDocService([errDoc], async (svc, [n0], snap) => {
      if (n0 === undefined) throw new Error("missing node");
      const b = (await svc.parseDoc(snap, n0)).blocks.get("dup-id");
      expect(b?.line).toBe(5);
      expect(b?.stmt).toBe("First");
    });
    const emptyDiag = diagnostics.find((d) => d.code === "doc/empty-block");
    const dupDiag = diagnostics.find((d) => d.code === "doc/duplicate-block-id");
    expect(emptyDiag?.at.lineStart).toBe(4);
    expect(dupDiag?.at.lineStart).toBe(6);
    expect(dupDiag?.related?.[0]?.lineStart).toBe(5);
  });
});

describe("state target digests, target resolution, and cache disposal", () => {
  test("computes whole-file, #L range, and #symbol digests and reports range/binary/symbol errors", async () => {
    const tsCode = "export const HEADER = 1;\nexport function greet(name: string): string {\n  const msg = `hi {${name}}`;\n  return msg;\n}\nexport type Mode =\n  | \"fast\"\n  | \"safe\";\n";
    const binNode: Node = { uri: "bin.dat", kind: "state", digest: "deadbeef00112233", content: "ab\u0000cd\nef" };
    const codeNode = state("src/a.ts", tsCode);
    await runWithDocService([codeNode, binNode], async (svc, nodes, snap) => {
      expect(await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts" })).toEqual({ ok: true, digest: codeNode.digest });
      const lines = await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "L2-L5" });
      expect(lines).toEqual({ ok: true, digest: sha256_16(tsCode.split("\n").slice(1, 5).join("\n")), lineStart: 2, lineEnd: 5 });
      expect(await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "L1" })).toEqual({ ok: true, digest: sha256_16("export const HEADER = 1;"), lineStart: 1, lineEnd: 1 });
      expect(await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "greet" })).toEqual(lines);
      expect(await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "Mode" })).toEqual({ ok: true, digest: sha256_16('export type Mode =\n  | "fast"\n  | "safe";'), lineStart: 6, lineEnd: 8 });
      const oob = await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "L99-L120" });
      expect(!oob.ok ? oob.diagnostic.code : "").toBe("anchor/range-out-of-bounds");
      const binErr = await svc.computeStateTargetDigest(snap, nodes, { uri: "bin.dat", anchor: "L1-2" });
      expect(!binErr.ok ? binErr.diagnostic.code : "").toBe("anchor/binary-range");
      const missSym = await svc.computeStateTargetDigest(snap, nodes, { uri: "src/a.ts", anchor: "missingFn" });
      expect(!missSym.ok ? missSym.diagnostic.code : "").toBe("anchor/missing-symbol");
    });
  });

  test("resolves relative, alias, frontmatter aliases, unique-stem, and ambiguous doc/state targets", async () => {
    const n = [
      state("reactor.toml", '[workspace.aliases]\n"@core" = "packages/core"\n'),
      doc("docs/specs/S-01.md", "---\nreactor: true\naliases:\n  - core-spec\n  - v1.2\n---\n"),
      doc("docs/a/guide.md", "---\nreactor: true\naliases: [dup-alias]\n---\n"),
      doc("docs/b/guide.md", "---\nreactor: true\naliases: [dup-alias]\n---\n"),
      state("packages/core/src/types.ts", "export type X = 1;\n"),
    ];
    await runWithDocService(n, async (svc, nodes, snap) => {
      const cfg = await svc.loadConfig(snap);
      const parsed = await svc.parseDocs(snap, nodes);
      expect(svc.resolveDocTarget("docs/a/guide.md", "../specs/S-01.md#^c1", nodes, cfg, parsed).location).toEqual({ uri: "docs/specs/S-01.md", anchor: "^c1" });
      expect(svc.resolveDocTarget("docs/a/guide.md", "S-01", nodes, cfg, parsed).location).toEqual({ uri: "docs/specs/S-01.md" });
      expect(svc.resolveDocTarget("docs/a/guide.md", "core-spec#^c1", nodes, cfg, parsed).location).toEqual({ uri: "docs/specs/S-01.md", anchor: "^c1" });
      expect(svc.resolveTarget("docs/a/guide.md", "v1.2#^c1", undefined, nodes, cfg, parsed)).toEqual({ kind: "doc-doc", location: { uri: "docs/specs/S-01.md", anchor: "^c1" } });
      expect(svc.resolveDocTarget("docs/specs/S-01.md", "guide", nodes, cfg, parsed).diagnostic?.code).toBe("doc/ambiguous-target");
      expect(svc.resolveDocTarget("docs/specs/S-01.md", "dup-alias", nodes, cfg, parsed).diagnostic?.code).toBe("doc/ambiguous-target");
      expect(svc.resolveStateTarget("docs/specs/S-01.md", "@core/src/types.ts#L1", cfg)).toEqual({ uri: "packages/core/src/types.ts", anchor: "L1", lineStart: 1, lineEnd: 1 });
      expect(svc.resolveTarget("docs/specs/S-01.md", "@core/src/types.ts#X", cfg.relations["plans"], nodes, cfg, parsed).kind).toBe("doc-state");
      expect(svc.resolveTarget("docs/specs/S-01.md", "S-01#^c1", cfg.relations["basis"], nodes, cfg, parsed).kind).toBe("doc-doc");
      const sym1 = await svc.computeStateTargetDigest(snap, nodes, { uri: "packages/core/src/types.ts", anchor: "X" });
      expect(sym1.ok && sym1.lineStart === 1 && sym1.lineEnd === 1).toBe(true);
    });
  });

  test("parseDocs caches per doc without dropping newly passed nodes and clears WeakMap on disposal", async () => {
    const nA = doc("a.md", "---\nreactor: true\n---\nHello ^h1\n");
    const nB = doc("b.md", "---\nreactor: true\n---\nWorld ^w1\n");
    const snap = createMemorySnapshot([nA, nB]);
    let svc: DocService | undefined;
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(definePlugin({ name: "cap", inject: ["doc"], apply(ctx) { svc = ctx.doc; } }), undefined);
    await host.boot();
    if (svc === undefined) throw new Error("doc service missing");
    const res1 = await svc.parseDocs(snap, [nA]);
    expect([...res1.keys()]).toEqual(["a.md"]);
    const res2 = await svc.parseDocs(snap, [nA, nB]);
    expect([...res2.keys()]).toEqual(["a.md", "b.md"]);
    const first = await svc.loadConfig(snap);
    expect(await svc.loadConfig(snap)).toBe(first);
    await host.dispose();
    expect(await svc.loadConfig(snap)).not.toBe(first);
  });
});
