import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  createMemorySnapshot, createReactor, definePlugin, ReactorRenderError, type Node, type ReactorHost,
} from "@reactor/core";
import {
  advanceLedger, attachCheckRenderMeta, buildInitTemplates, collectPairedAnchorDiffs,
  normLf, runGit, serializeLedgerToml, sha256_16, useM1Preset, type LedgerService,
} from "../src/index";

const tempDirs: string[] = [];
const hosts: ReactorHost[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.dispose();
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const trackHost = (host: ReactorHost): ReactorHost => { hosts.push(host); return host; };
const memDoc = (uri: string, content: string): Node => ({ uri, kind: "doc", digest: sha256_16(normLf(content)), content });
const memState = (uri: string, content: string): Node => ({ uri, kind: "state", digest: sha256_16(normLf(content)), content });

async function writeRepoFiles(rootDir: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = join(rootDir, relPath);
    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, content, "utf8");
  }
}

async function gitMust(rootDir: string, args: readonly string[]): Promise<string> {
  const res = await runGit(rootDir, args);
  if (!res.ok) throw new Error(`git ${args.join(" ")} failed: ${res.error}`);
  return res.text.trim();
}

describe("useM1Preset", () => {
  test("executes full M1 lifecycle across git and fs inputs, ledger sync, and toon/json/human renderers", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "reactor-preset-m1-"));
    tempDirs.push(rootDir);
    await gitMust(rootDir, ["init"]);
    await gitMust(rootDir, ["config", "user.email", "test@reactor.local"]);
    await gitMust(rootDir, ["config", "user.name", "Reactor Test"]);

    const templates = buildInitTemplates();
    await writeRepoFiles(rootDir, {
      "reactor.toml": templates.reactorToml,
      ".reactor/ledger.toml": templates.ledgerToml,
      ".reactor/SKILL.md": templates.skillMd,
      "docs/base.md": "---\nreactor: true\nphase: stone\n---\nClamp ceiling is 100. ^b1\n",
      "docs/spec.md": "---\nreactor: true\nphase: exploring\n---\nFollows base ceiling [basis:: [[base#^b1]]]. ^s0\nClamp returns at most 100 [anchors:: [calc](src/calc.ts#L1-L2)]. ^c1\n- [ ] ship clamp helper [src/calc.ts](src/calc.ts)\n",
      "docs/notes.md": "# Scratch\nUnmarked markdown is ignored by whitelist.\n",
      "src/calc.ts": "export const clamp100 = (n: number): number => Math.min(100, n);\n// TODO(spec#^c1)\n",
    });
    await gitMust(rootDir, ["add", "."]);
    const headRev = await gitMust(rootDir, ["commit", "-m", "initial m1 fixture"]);

    const gitHost = useM1Preset(trackHost(createReactor()), { rootDir, source: "git" });
    const fsHost = useM1Preset(trackHost(createReactor()), { rootDir, source: "fs" });
    await gitHost.boot();
    await fsHost.boot();

    const gitInFlight = await gitHost.run(await gitHost.load("git"));
    const fsInFlight = await fsHost.run(await fsHost.load("fs"));

    expect(gitInFlight.nodes.map((n) => `${n.kind}:${n.uri}:${n.digest}`)).toEqual(
      fsInFlight.nodes.map((n) => `${n.kind}:${n.uri}:${n.digest}`),
    );
    expect(gitInFlight.nodes.map((n) => n.uri)).toEqual(["docs/base.md", "docs/spec.md", "src/calc.ts"]);
    expect(gitInFlight.edges.map((e) => `${e.rel}:${e.meta?.["origin"] ?? e.meta?.["syntax"]}`).sort()).toEqual([
      "anchors:dataview", "basis:dataview", "plans:code-todo", "plans:task-checkbox",
    ]);
    expect(gitInFlight.diagnostics.filter((d) => d.level === "error")).toEqual([]);

    let ledgerSvc: LedgerService | undefined;
    const closeHost = useM1Preset(trackHost(createReactor()), { rootDir, source: "git", closureMode: "close" });
    closeHost.use(definePlugin({ name: "capture-ledger", inject: ["ledger"], apply(ctx) { ledgerSvc = ctx.ledger; } }), undefined);
    await closeHost.boot();

    const unsyncedResult = await closeHost.run(await closeHost.load("git"));
    const unsyncedErrorCodes = unsyncedResult.diagnostics.filter((d) => d.level === "error").map((d) => d.code);
    expect(unsyncedErrorCodes).toContain("ledger/unrecorded-anchor");
    expect(unsyncedErrorCodes).toContain("basis/unrecorded");
    if (ledgerSvc === undefined) throw new Error("expected ledger service");

    await writeRepoFiles(rootDir, {
      "docs/spec.md": "---\nreactor: true\nphase: stone\n---\nFollows base ceiling [basis:: [[base#^b1]]]. ^s0\nClamp returns at most 100 [anchors:: [calc](src/calc.ts#L1-L1)]. ^c1\n- [x] ship clamp helper [anchors:: [calc](src/calc.ts#L1-L1)] ^c2\n",
      "src/calc.ts": "export const clamp100 = (n: number): number => Math.min(100, n);\n",
    });

    const preSyncInput = await closeHost.load("git");
    const preSyncExtract = await closeHost.run(preSyncInput, { upTo: "extract" });
    const evalState = await ledgerSvc.evaluateWorkspace(preSyncInput, preSyncExtract.nodes, preSyncExtract.edges);
    const advanced = advanceLedger(evalState.ledger, evalState, { reviewedAll: true, headRev });
    expect(advanced.watermarkAdvanced).toBe(true);
    expect(advanced.toml).toBe(serializeLedgerToml(advanced.ledger));
    await writeRepoFiles(rootDir, { ".reactor/ledger.toml": advanced.toml });

    const syncedInput = await closeHost.load("git");
    const syncedResult = await closeHost.run(syncedInput);
    const syncedEval = ledgerSvc.lastEvaluation();
    const pairedDiffs = syncedEval === undefined ? [] : await collectPairedAnchorDiffs({ rootDir, input: syncedInput, evalState: syncedEval });
    attachCheckRenderMeta(syncedResult, { mode: "close", trigger: "explicit:close", pairedDiffs });

    expect(syncedResult.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(pairedDiffs).toEqual([]);

    const jsonOut = JSON.parse(closeHost.render(syncedResult, "json"));
    expect(jsonOut.command).toBe("check");
    expect(jsonOut.ok).toBe(true);
    expect(jsonOut.mode).toBe("close");
    expect(jsonOut.errors).toBe(0);
    expect(jsonOut.paired_diffs).toEqual([]);

    const toonOut = closeHost.render(syncedResult, "toon");
    expect(toonOut).toContain("command: check");
    expect(toonOut).toContain("ok: true");
    expect(toonOut).toContain("errors: 0");
    expect(toonOut).toContain("paired_diffs: []");

    const humanOut = closeHost.render(syncedResult, "human");
    expect(humanOut).toBe(closeHost.render(syncedResult, "text"));
    expect(humanOut).toContain("mode=close");
  });

  test("isolates multi-profile configurations across host.isolate scopes and cleans up on dispose", async () => {
    const host = trackHost(createReactor());
    const s1 = host.isolate("doc", "graph", "ledger", "closure");
    const s2 = host.isolate("doc", "graph", "ledger", "closure");
    useM1Preset(s1, { closureMode: "auto" });
    useM1Preset(s2, { closureMode: "close", includeMentions: false });
    await s1.boot();
    await s2.boot();

    const snapshot = createMemorySnapshot([
      memDoc("docs/a.md", "---\nreactor: true\n---\nSee [[b]] and [anchors:: [x](src/x.ts)] ^a1\n"),
      memDoc("docs/b.md", "---\nreactor: true\n---\nTarget doc.\n"),
      memState("src/x.ts", "export const x = 1;\n"),
    ], { origin: "git-worktree" });

    const r1 = await s1.run({ snapshot });
    const r2 = await s2.run({ snapshot });

    expect(r1.edges.map((e) => e.rel).sort()).toEqual(["anchors", "mentions"]);
    expect(r1.diagnostics.filter((d) => d.level === "error")).toEqual([]);
    expect(r2.edges.map((e) => e.rel)).toEqual(["anchors"]);
    expect(r2.diagnostics.some((d) => d.code === "ledger/unrecorded-anchor" && d.level === "error")).toBe(true);

    const parentResult = await host.run({ snapshot });
    expect(parentResult.edges).toEqual([]);
    expect(() => host.render(parentResult, "json")).toThrow(ReactorRenderError);

    await s1.dispose();
    expect(() => s1.render(r1, "json")).toThrow(ReactorRenderError);
    expect(JSON.parse(s2.render(r2, "json")).ok).toBe(false);
    await s2.dispose();
  });

  test("isolates a throwing custom stage.analyze plugin into core/analyzer-failed without losing closure diagnostics", async () => {
    const host = useM1Preset(trackHost(createReactor()), { closureMode: "close" });
    host.use(definePlugin({ name: "faulty-analyzer", apply(ctx) { ctx.stage.analyze(() => { throw new Error("boom"); }); } }), undefined);
    await host.boot();

    const snapshot = createMemorySnapshot([
      memDoc("docs/a.md", "---\nreactor: true\n---\nAnchored invariant [anchors:: [x](src/x.ts)] ^a1\n"),
      memState("src/x.ts", "export const x = 1;\n"),
    ]);
    const result = await host.run({ snapshot });

    const crash = result.diagnostics.find((d) => d.code === "core/analyzer-failed");
    expect(crash?.level).toBe("warn");
    expect(crash?.at.uri).toBe("plugin:faulty-analyzer");
    expect(crash?.message).toContain("boom");
    expect(result.diagnostics.some((d) => d.code === "ledger/unrecorded-anchor" && d.level === "error")).toBe(true);
  });

  test("honors whitelist: false and includeState: false toggles", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "reactor-preset-flags-"));
    tempDirs.push(rootDir);
    await writeRepoFiles(rootDir, {
      "docs/plain.md": "Plain doc without frontmatter [anchors:: [missing](src/missing.ts)] ^p1\n",
      "src/present.ts": "export const present = true;\n",
    });

    const defaultHost = useM1Preset(trackHost(createReactor()), { rootDir, source: "fs" });
    await defaultHost.boot();
    const defaultRun = await defaultHost.run(await defaultHost.load("fs"));
    expect(defaultRun.nodes.map((n) => n.uri)).toEqual(["src/present.ts"]);

    const docOnlyNoWhitelist = useM1Preset(trackHost(createReactor()), { rootDir, source: "fs", whitelist: false, includeState: false });
    await docOnlyNoWhitelist.boot();
    const docOnlyRun = await docOnlyNoWhitelist.run(await docOnlyNoWhitelist.load("fs"));
    expect(docOnlyRun.nodes.map((n) => n.uri)).toEqual(["docs/plain.md"]);
    expect(docOnlyRun.diagnostics.filter((d) => d.code === "graph/broken-link")).toEqual([]);

    const stateCheckedNoWhitelist = useM1Preset(trackHost(createReactor()), { rootDir, source: "fs", whitelist: false, includeState: true });
    await stateCheckedNoWhitelist.boot();
    const stateCheckedRun = await stateCheckedNoWhitelist.run(await stateCheckedNoWhitelist.load("fs"));
    expect(stateCheckedRun.nodes.map((n) => n.uri)).toEqual(["docs/plain.md", "src/present.ts"]);
    expect(stateCheckedRun.diagnostics.some((d) => d.code === "graph/broken-link" && d.level === "error")).toBe(true);
  });

  test("allows mentions to non-governed markdown files while flagging basis to non-governed markdown as broken", async () => {
    const host = useM1Preset(trackHost(createReactor()), { closureMode: "in-flight" });
    await host.boot();
    const snapshot = createMemorySnapshot([
      memDoc("docs/a.md", "---\nreactor: true\n---\nSee [glossary](GLOSSARY.md) and [[GLOSSARY]].\n"),
      memDoc("docs/b.md", "---\nreactor: true\n---\nNeeds [basis:: [glossary](GLOSSARY.md)].\n"),
      memDoc("docs/GLOSSARY.md", "# Glossary\n"),
    ]);
    const res = await host.run({ snapshot });
    const broken = res.diagnostics.filter((d) => d.code === "graph/broken-link");
    expect(broken).toHaveLength(1);
    expect(broken[0]?.at.uri).toBe("docs/b.md");
  });

  test("ignores target/dist by default and honors custom reactor.toml doc_extensions and ignore_dirs across fs and git", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "reactor-ws-cfg-"));
    tempDirs.push(rootDir);
    const files = {
      "docs/guide.rst": "---\nreactor: true\n---\nRST spec [anchors:: [app](src/app.ts#L1)] ^r1\n",
      "docs/main.md": "---\nreactor: true\n---\nMain.\n",
      "target/gen.md": "---\nreactor: true\n---\nTarget.\n",
      "dist/bundle.md": "---\nreactor: true\n---\nDist.\n",
      "skipme/ignored.md": "---\nreactor: true\n---\nIgnored.\n",
      "src/app.ts": "export const app = 1;\n",
    };
    await writeRepoFiles(rootDir, files);
    const runGitCmd = async (args: string[]) => {
      const p = Bun.spawn(["git", ...args], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
      if ((await p.exited) !== 0) throw new Error(await new Response(p.stderr).text());
    };
    await runGitCmd(["init"]);
    await runGitCmd(["config", "user.email", "t@example.com"]);
    await runGitCmd(["config", "user.name", "T"]);
    await runGitCmd(["add", "."]);
    await runGitCmd(["commit", "-m", "init"]);

    const loadBoth = async () => {
      const fsH = useM1Preset(trackHost(createReactor()), { rootDir, source: "fs" });
      const gitH = useM1Preset(trackHost(createReactor()), { rootDir, source: "git" });
      await Promise.all([fsH.boot(), gitH.boot()]);
      const [fsR, gitR] = await Promise.all([fsH.run(await fsH.load("fs")), gitH.run(await gitH.load("git"))]);
      return [
        fsR.nodes.map((n) => `${n.kind}:${n.uri}`).sort(),
        gitR.nodes.map((n) => `${n.kind}:${n.uri}`).sort(),
      ] as const;
    };
    const [defFs, defGit] = await loadBoth();
    expect(defFs).toEqual(["doc:docs/main.md", "doc:skipme/ignored.md", "state:docs/guide.rst", "state:src/app.ts"]);
    expect(defGit).toEqual(defFs);

    await writeRepoFiles(rootDir, {
      ...files,
      "reactor.toml": 'version = 1\n\n[workspace]\ndoc_extensions = [".md", ".rst"]\nignore_dirs = ["target", "dist", "skipme"]\n',
    });
    const [cfgFs, cfgGit] = await loadBoth();
    expect(cfgFs).toEqual(["doc:docs/guide.rst", "doc:docs/main.md", "state:src/app.ts"]);
    expect(cfgGit).toEqual(cfgFs);
  });
});
