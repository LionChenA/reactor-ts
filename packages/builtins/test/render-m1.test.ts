import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createMemorySnapshot, createReactor, ReactorRenderError } from "@reactor/core";
import type { Edge, RunInput } from "@reactor/core";
import { normLf, sha256_16 } from "../src/digest";
import { loadGitRunInput } from "../src/input-git";
import { docServicePlugin } from "../src/service-doc";
import { graphServicePlugin } from "../src/service-graph";
import { advanceLedger, ledgerServicePlugin, serializeLedgerToml, type LedgerService, type ParsedLedger } from "../src/service-ledger";
import { buildInitTemplates, collectPairedAnchorDiffs, type PairedAnchorDiffCard } from "../src/paired-diff";
import { attachCheckRenderMeta, formatCommandPayload, m1RenderersPlugin, type M1CommandPayload } from "../src/render-m1";
import { commitFixture, gitFixture, makeGitFixture, writeFixtureFiles } from "./helpers";
import { rm } from "node:fs/promises";

const extraDirs: string[] = [];
afterEach(async () => {
  for (const dir of extraDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

function splitToonRow(line: string): string[] {
  const raw = line.startsWith("  ") ? line.slice(2) : line;
  const cells: string[] = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === "\\" && i + 1 < raw.length) { cur += `${ch}${raw[i + 1] ?? ""}`; i++; continue; }
      if (ch === '"') { inQuotes = false; continue; }
      cur += ch;
    } else {
      if (ch === '"') { inQuotes = true; continue; }
      if (ch === ",") { cells.push(cur); cur = ""; continue; }
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

function parseToonTables(toon: string): Map<string, { readonly cols: string[]; readonly rows: string[][] }> {
  const tables = new Map<string, { readonly cols: string[]; readonly rows: string[][] }>();
  const lines = toon.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const empty = /^([a-z_]+): \[\]$/.exec(line);
    if (empty !== null && empty[1] !== undefined) { tables.set(empty[1], { cols: [], rows: [] }); continue; }
    const header = /^([a-z_]+)\[(\d+)\]\{([^}]+)\}:$/.exec(line);
    if (header !== null && header[1] !== undefined && header[2] !== undefined && header[3] !== undefined) {
      const count = Number(header[2]), cols = header[3].split(","), rows: string[][] = [];
      for (let j = 1; j <= count; j++) rows.push(splitToonRow(lines[i + j] ?? ""));
      tables.set(header[1], { cols, rows });
      i += count;
    }
  }
  return tables;
}

async function evaluateRepo(input: RunInput, edges: readonly Edge[]) {
  const host = createReactor();
  let ledgerSvc: LedgerService | undefined;
  host.use(docServicePlugin, {});
  host.use(ledgerServicePlugin, {});
  host.use({ name: "cap", inject: ["ledger"], apply(ctx) { ledgerSvc = ctx.ledger; } }, undefined);
  await host.boot();
  try {
    if (ledgerSvc === undefined) throw new Error("ledger missing");
    return await ledgerSvc.evaluateWorkspace(input, input.snapshot.nodes, edges);
  } finally {
    await host.dispose();
  }
}

describe("collectPairedAnchorDiffs", () => {
  test("spawns zero git subprocesses when every anchors edge is ALIGNED", async () => {
    const docTxt = "---\nreactor: true\n---\nPrice stays positive. ^c1\n";
    const codeTxt = "export function price(): number {\n  return 10;\n}\n";
    const emptyLedger: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
    const snap = createMemorySnapshot([
      { uri: "docs/spec.md", kind: "doc", digest: sha256_16(normLf(docTxt)), content: docTxt },
      { uri: "src/calc.ts", kind: "state", digest: sha256_16(normLf(codeTxt)), content: codeTxt },
    ]);
    const edges: Edge[] = [{ from: { uri: "docs/spec.md", anchor: "^c1", lineStart: 4 }, to: { uri: "src/calc.ts", anchor: "L1-L3", lineStart: 1, lineEnd: 3 }, kind: "doc-state", rel: "anchors" }];
    const ev1 = await evaluateRepo({ snapshot: snap }, edges);
    const synced = advanceLedger(emptyLedger, ev1, { reviewedAll: true, headRev: "rev-1" }).toml;
    const snap2 = createMemorySnapshot([...snap.nodes, { uri: ".reactor/ledger.toml", kind: "state", digest: sha256_16(synced), content: synced }]);
    const ev2 = await evaluateRepo({ snapshot: snap2 }, edges);
    expect(ev2.anchorEdges[0]?.state).toBe("ALIGNED");
    const cards = await collectPairedAnchorDiffs({ rootDir: "/nonexistent/repo/path/for/zero-git-check", input: { snapshot: snap2 }, evalState: ev2 });
    expect(cards).toEqual([]);
  });

  test("extracts docBefore/docAfter and intersecting hunk codeDiff across quadrants and unreachable parent_git_rev fallback", async () => {
    const dir = await makeGitFixture({
      "docs/spec.md": "---\nreactor: true\n---\nTax rate is 5%. ^c1\nLimit stays 10. ^c2\n",
      "src/calc.ts": "export const header = 1;\n\n\n\n\n\n\n\n\nexport function tax(): number {\n  return 5;\n}\nexport function limit(): number {\n  return 10;\n}\n",
    });
    extraDirs.push(dir);
    const initInput = await loadGitRunInput({ rootDir: dir, includeState: true });
    const edges: Edge[] = [
      { from: { uri: "docs/spec.md", anchor: "^c1", lineStart: 4 }, to: { uri: "src/calc.ts", anchor: "L10-L12", lineStart: 10, lineEnd: 12 }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "docs/spec.md", anchor: "^c2", lineStart: 5 }, to: { uri: "src/calc.ts", anchor: "L13-L15", lineStart: 13, lineEnd: 15 }, kind: "doc-state", rel: "anchors" },
    ];
    const headRev = (await gitFixture(dir, ["rev-parse", "HEAD"])).trim();
    const ev0 = await evaluateRepo(initInput, edges);
    const baseLedger: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
    const synced = advanceLedger(baseLedger, ev0, { reviewedAll: true, headRev }).toml;
    await writeFixtureFiles(dir, { ".reactor/ledger.toml": synced });
    await commitFixture(dir, "sync baseline");

    await writeFixtureFiles(dir, {
      "docs/spec.md": "---\nreactor: true\n---\nTax rate is 8%. ^c1\nLimit stays 10. ^c2\n",
      "src/calc.ts": "export const header = 999;\n\n\n\n\n\n\n\n\nexport function tax(): number {\n  return 12;\n}\nexport function limit(): number {\n  return 20;\n}\n",
      "src/new.ts": "export const fresh = true;\n",
    });
    const workInput = await loadGitRunInput({ rootDir: dir, includeState: true, base: { rev: "HEAD" } });
    const extraEdge: Edge = { from: { uri: "docs/spec.md", anchor: "^c2", lineStart: 5 }, to: { uri: "src/new.ts", anchor: "L1-L1", lineStart: 1, lineEnd: 1 }, kind: "doc-state", rel: "anchors" };
    const evWork = await evaluateRepo(workInput, [...edges, extraEdge]);
    const cards = await collectPairedAnchorDiffs({ rootDir: dir, input: workInput, evalState: evWork });
    const c1 = cards.find((c) => c.from === "docs/spec.md#^c1");
    const c2 = cards.find((c) => c.from === "docs/spec.md#^c2" && c.to === "src/calc.ts#L13-L15");
    const cNew = cards.find((c) => c.to === "src/new.ts#L1-L1");
    expect(c1?.state).toBe("CO_MODIFIED_UNVERIFIED");
    expect(c1?.docBefore).toBe("Tax rate is 5%.");
    expect(c1?.docAfter).toBe("Tax rate is 8%.");
    expect(c1?.codeDiff).toContain("return 12;");
    expect(c1?.codeDiff).not.toContain("header = 999");
    expect(c2?.state).toBe("CODE_AHEAD");
    expect(c2?.docBefore).toBe("Limit stays 10.");
    expect(c2?.docAfter).toBe("Limit stays 10.");
    expect(c2?.codeDiff).toContain("return 20;");
    expect(cNew?.state).toBe("UNRECORDED");
    expect(cNew?.codeDiff).toBe("@@ L1-L1 @@\n+export const fresh = true;");

    await writeFixtureFiles(dir, { ".reactor/ledger.toml": synced.replace(headRev, "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef") });
    const badRevInput = await loadGitRunInput({ rootDir: dir, includeState: true });
    const evBad = await evaluateRepo(badRevInput, edges);
    const fallbackCards = await collectPairedAnchorDiffs({ rootDir: dir, input: badRevInput, evalState: evBad });
    expect(fallbackCards.find((c) => c.from === "docs/spec.md#^c1")?.docBefore).toBe("Tax rate is 5%.");
    const noGitCards = await collectPairedAnchorDiffs({ input: workInput, evalState: evWork });
    expect(noGitCards.find((c) => c.from === "docs/spec.md#^c1")?.docBefore).toBe("Tax rate is 5%.");
  });

  test("preserves #symbol resolved line range for git hunk filtering and fallback slicing", async () => {
    const dir = await makeGitFixture({
      "docs/spec.md": "---\nreactor: true\n---\nTax rate is 5%. ^c1\nLimit stays 10. ^c2\n",
      "src/calc.ts": "export const header = 1;\n\n\n\n\n\n\n\n\nexport function tax(): number {\n  return 5;\n}\nexport function limit(): number {\n  return 10;\n}\n",
    });
    extraDirs.push(dir);
    const symEdges: Edge[] = [
      { from: { uri: "docs/spec.md", anchor: "^c1", lineStart: 4 }, to: { uri: "src/calc.ts", anchor: "tax" }, kind: "doc-state", rel: "anchors" },
      { from: { uri: "docs/spec.md", anchor: "^c2", lineStart: 5 }, to: { uri: "src/calc.ts", anchor: "limit" }, kind: "doc-state", rel: "anchors" },
    ];
    const headRev = (await gitFixture(dir, ["rev-parse", "HEAD"])).trim();
    const ev0 = await evaluateRepo(await loadGitRunInput({ rootDir: dir, includeState: true }), symEdges);
    const emptyL: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
    await writeFixtureFiles(dir, { ".reactor/ledger.toml": advanceLedger(emptyL, ev0, { reviewedAll: true, headRev }).toml });
    await commitFixture(dir, "sync sym baseline");
    await writeFixtureFiles(dir, {
      "src/calc.ts": "export const header = 999;\n\n\n\n\n\n\n\n\nexport function tax(): number {\n  return 12;\n}\nexport function limit(): number {\n  return 10;\n}\n",
    });
    const evWork = await evaluateRepo(await loadGitRunInput({ rootDir: dir, includeState: true }), symEdges);
    const cards = await collectPairedAnchorDiffs({ rootDir: dir, input: await loadGitRunInput({ rootDir: dir, includeState: true }), evalState: evWork });
    expect(cards.find((c) => c.to === "src/calc.ts#tax")?.codeDiff).toContain("return 12;");
    expect(cards.find((c) => c.to === "src/calc.ts#tax")?.codeDiff).not.toContain("header = 999");

    const unrecDoc = "---\nreactor: true\n---\nTax rate is 5%. ^c1\nLimit stays 10. ^c2\n";
    const unrecCode = "export const header = 999;\n\n\n\n\n\n\n\n\nexport function tax(): number {\n  return 12;\n}\nexport function limit(): number {\n  return 10;\n}\n";
    const unrecSnap = createMemorySnapshot([
      { uri: "docs/spec.md", kind: "doc", digest: sha256_16(unrecDoc), content: unrecDoc },
      { uri: "src/calc.ts", kind: "state", digest: sha256_16(unrecCode), content: unrecCode },
    ]);
    const unrecEv = await evaluateRepo({ snapshot: unrecSnap }, symEdges.slice(1));
    const unrecCards = await collectPairedAnchorDiffs({ input: { snapshot: unrecSnap }, evalState: unrecEv });
    expect(unrecCards[0]?.codeDiff).toBe("@@ L13-L15 @@\n+export function limit(): number {\n+  return 10;\n+}");
  });
});

describe("buildInitTemplates", () => {
  test("produces valid reactor.toml, byte-exact empty ledger.toml, and byte-exact shipped SKILL.md", () => {
    const t = buildInitTemplates();
    const parsedToml = Bun.TOML.parse(t.reactorToml);
    expect(typeof parsedToml === "object" && parsedToml !== null && "version" in parsedToml ? parsedToml.version : undefined).toBe(1);
    expect(typeof parsedToml === "object" && parsedToml !== null && "workspace" in parsedToml).toBe(true);
    expect(typeof parsedToml === "object" && parsedToml !== null && "vocab" in parsedToml).toBe(true);
    expect(typeof parsedToml === "object" && parsedToml !== null && "cohesion" in parsedToml).toBe(true);
    const emptyLedger: ParsedLedger = { exists: false, version: 1, baseDocTree: sha256_16(""), baseCodeTree: sha256_16(""), blocks: new Map(), edges: new Map() };
    expect(t.ledgerToml).toBe(serializeLedgerToml(emptyLedger));
    const shippedSkill = readFileSync(join(import.meta.dir, "../../../skills/reactor-ts/SKILL.md"), "utf8");
    expect(t.skillMd).toBe(shippedSkill);
  });
});

describe("formatCommandPayload and m1RenderersPlugin", () => {
  const sampleCard: PairedAnchorDiffCard = {
    from: "docs/spec.md#^c1", fromUri: "docs/spec.md", line: 12, to: "src/auth.ts#L10-L25", state: "CO_MODIFIED_UNVERIFIED",
    fromBeforeDigest: "1111111111111111", fromAfterDigest: "2222222222222222", toBeforeDigest: "3333333333333333", toAfterDigest: "4444444444444444",
    docBefore: 'Rate, "old": [1] #tag', docAfter: "Rate, new:\nline2", codeDiff: "@@ -10,2 +10,2 @@\n-const x = 1;\n+const x = 2;",
  };

  test("encodes all 5 M1 commands in TOON v4.4 with homogeneous columns and single-line escaping", () => {
    const payloads: readonly [M1CommandPayload, readonly [string, number][]][] = [
      [{ command: "init", ok: true, root: "/tmp/demo", files: [{ path: "reactor.toml", action: "created" }] }, [["files", 2]]],
      [{ command: "status", ok: true, doc_tree: "aaaa", code_tree: "bbbb", base_doc_tree: "aaaa", base_code_tree: "cccc", open_plans: 1, stale_1hop: 2, code_ahead: 1, co_modified: 1, unrecorded: 0, phases: [{ phase: "stone", count: 3 }] }, [["phases", 2]]],
      [{ command: "inspect", ok: true, target: "docs/spec.md#^c1", kind: "spec", phase: "stone", blocks: [{ anchor: "^c1", line: 12, digest: "2222", statement: "Rate, ok" }], outgoing: [{ from: "docs/spec.md#^c1", rel: "anchors", to: "src/auth.ts#L10-L25", state: "CO_MODIFIED_UNVERIFIED" }], incoming: [] }, [["blocks", 4], ["outgoing", 4], ["incoming", 0]]],
      [{ command: "check", ok: false, mode: "close", trigger: "explicit:close", nodes: 2, edges: 1, errors: 1, warnings: 0, diagnostics: [{ code: "ledger/co-modified-unverified", level: "error", at: "docs/spec.md:12", related: "src/auth.ts#L10-L25", why: 'both changed: a, "b" [c]', hint: "audit\nnow" }], paired_diffs: [sampleCard] }, [["diagnostics", 6], ["paired_diffs", 11]]],
      [{ command: "sync", ok: true, reviewed_all: false, watermark_advanced: true, base_doc_tree: "aaaa", base_code_tree: "bbbb", parent_git_rev: "abc123", updated_blocks: 1, updated_edges: 1, pruned_edges: 0, synced: [{ from: "docs/spec.md#^c1", rel: "anchors", to: "src/auth.ts#L10-L25", from_digest: "2222", to_digest: "4444" }] }, [["synced", 5]]],
    ];
    for (const [payload, expectedTables] of payloads) {
      const toon = formatCommandPayload(payload, "toon");
      const parsedTables = parseToonTables(toon);
      for (const [name, colCount] of expectedTables) {
        const tbl = parsedTables.get(name);
        expect(tbl).toBeDefined();
        if (colCount === 0) {
          expect(tbl?.rows).toEqual([]);
        } else {
          expect(tbl?.cols.length).toBe(colCount);
          for (const row of tbl?.rows ?? []) expect(row.length).toBe(colCount);
        }
      }
      expect(JSON.parse(formatCommandPayload(payload, "json"))).toEqual(payload);
    }
    const humanCheck = formatCommandPayload({
      command: "check", ok: false, mode: "close", trigger: "explicit:close", nodes: 2, edges: 1, errors: 1, warnings: 0,
      diagnostics: [{ code: "ledger/co-modified-unverified", level: "error", at: "docs/spec.md:12", why: "both sides changed", hint: "review before sync" }],
      paired_diffs: [sampleCard],
    }, "human");
    expect(humanCheck).toContain("[ERROR] ledger/co-modified-unverified at docs/spec.md:12");
    expect(humanCheck).toContain("[CO_MODIFIED_UNVERIFIED] docs/spec.md:12 (#^c1) ⇄ src/auth.ts#L10-L25");
    expect(humanCheck).toContain('- Rate, "old": [1] #tag');
    expect(humanCheck).toContain("+ Rate, new:");
    expect(humanCheck).toContain("Reviewer Subagent");
  });

  test("m1RenderersPlugin renders toon/json/human/text from RunResult and unregisters on dispose", async () => {
    const host = createReactor();
    host.use(docServicePlugin, {});
    host.use(graphServicePlugin, {});
    host.use(ledgerServicePlugin, {});
    host.use(m1RenderersPlugin, undefined);
    await host.boot();
    const snap = createMemorySnapshot([{ uri: "docs/spec.md", kind: "doc", digest: "1111", content: "---\nreactor: true\n---\nhi ^c1\n" }]);
    const raw = await host.run({ snapshot: snap });
    const result = attachCheckRenderMeta({
      ...raw,
      diagnostics: [{ code: "ledger/co-modified-unverified", level: "error", at: { uri: "docs/spec.md", lineStart: 12 }, related: [{ uri: "src/auth.ts" }], message: "drift", hint: "sync" }],
    }, { mode: "close", trigger: "explicit:close", pairedDiffs: [sampleCard] });
    expect(host.render(result, "toon")).toContain("paired_diffs[1]{");
    expect(host.render(result, "text")).toBe(host.render(result, "human"));
    expect(JSON.parse(host.render(result, "json"))).toMatchObject({ command: "check" });
    const viaMeta = { ...raw, meta: { mode: "close", trigger: "explicit:close", pairedDiffs: [sampleCard] } };
    expect(host.render(viaMeta, "toon")).toContain('Rate, \\"old\\": [1] #tag');
    await host.dispose();
    expect(() => host.render(result, "toon")).toThrow(ReactorRenderError);
  });
});
