import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createReactor } from "@reactor/core";
import {
  docLinksExtractorPlugin,
  fsInputPlugin,
  gitInputPlugin,
  graphServicePlugin,
  useM1Preset,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import type { GitTarget } from "@reactor/builtins";

const WORKSPACE_ROOT = resolve(import.meta.dir, "../../..");
const AGENT_REACTOR_ROOT = process.env["AGENT_REACTOR_ROOT"] ?? "";
const HAS_AGENT_REACTOR = AGENT_REACTOR_ROOT !== "" && existsSync(AGENT_REACTOR_ROOT);
const FREEZE_TAG = "v1.2-demo-freeze";

interface GovernedRun {
  readonly uris: readonly string[];
  readonly edgeKeys: readonly string[];
  readonly brokenCount: number;
  readonly digests: readonly string[];
}

async function runGovernedGraph(root: string, git: boolean, target?: GitTarget): Promise<GovernedRun> {
  const reactor = createReactor();
  try {
    if (git) {
      reactor.use(gitInputPlugin, { rootDir: root, ...(target === undefined ? {} : { target }) });
    } else {
      reactor.use(fsInputPlugin, { rootDir: root });
    }
    reactor.use(whitelistFilterPlugin, { mode: "frontmatter" });
    reactor.use(docLinksExtractorPlugin, undefined);
    reactor.use(graphServicePlugin, {});
    await reactor.boot();
    const input = await reactor.load(git ? "git" : "fs");
    const result = await reactor.run(input);
    return {
      uris: result.nodes.map((node) => node.uri).sort(),
      edgeKeys: result.edges
        .map((edge) => `${edge.from.uri}|${edge.from.anchor ?? ""}|${edge.from.lineStart ?? ""}|${edge.to.uri}|${edge.to.anchor ?? ""}|${edge.rel}`)
        .sort(),
      brokenCount: result.diagnostics.filter((diagnostic) => diagnostic.code === "graph/broken-link").length,
      digests: result.nodes.map((node) => node.digest),
    };
  } finally {
    await reactor.dispose();
  }
}

test.skipIf(!HAS_AGENT_REACTOR)("agent-reactor: fs and git worktree agree on governed URIs, edges, and zero broken links", async () => {
  const fsRun = await runGovernedGraph(AGENT_REACTOR_ROOT, false);
  const gitRun = await runGovernedGraph(AGENT_REACTOR_ROOT, true);
  expect(fsRun.uris.length).toBeGreaterThan(0);
  expect(gitRun.uris).toEqual(fsRun.uris);
  expect(gitRun.edgeKeys).toEqual(fsRun.edgeKeys);
  expect(fsRun.brokenCount).toBe(0);
  expect(gitRun.brokenCount).toBe(0);
});

test.skipIf(!HAS_AGENT_REACTOR)("agent-reactor: git rev snapshot at the freeze tag closes with 16-hex digests and zero broken links", async () => {
  const probe = Bun.spawn(["git", "rev-parse", "--verify", `${FREEZE_TAG}^{commit}`], {
    cwd: AGENT_REACTOR_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [, probeErr, probeCode] = await Promise.all([new Response(probe.stdout).text(), new Response(probe.stderr).text(), probe.exited]);
  if (probeCode !== 0) {
    console.log(`skipping freeze-tag smoke: tag not resolvable (${probeErr.trim()})`);
    return;
  }
  const revRun = await runGovernedGraph(AGENT_REACTOR_ROOT, true, { rev: FREEZE_TAG });
  expect(revRun.uris.length).toBeGreaterThan(0);
  expect(revRun.digests.every((digest) => /^[0-9a-f]{16}$/.test(digest))).toBe(true);
  expect(revRun.brokenCount).toBe(0);
});

async function runM1WorkspaceSmoke(rootDir: string, source: "git" | "fs", includeState: boolean) {
  const host = useM1Preset(createReactor(), { rootDir, source, includeState });
  try {
    await host.boot();
    const input = await host.load(source);
    const result = await host.run(input);
    const docNodes = result.nodes.filter((node) => node.kind === "doc");
    return {
      docPairs: docNodes.map((node) => `${node.uri}:${node.digest}`).sort(),
      digests: docNodes.map((node) => node.digest),
      errors: result.diagnostics.filter((diagnostic) => diagnostic.level === "error"),
      renderedJson: JSON.parse(host.render(result, "json")),
    };
  } finally {
    await host.dispose();
  }
}

test("reactor-ts workspace: useM1Preset agrees across git and fs on 16-hex doc digests with zero in-flight errors", async () => {
  const [gitRun, fsRun] = await Promise.all([
    runM1WorkspaceSmoke(WORKSPACE_ROOT, "git", true),
    runM1WorkspaceSmoke(WORKSPACE_ROOT, "fs", true),
  ]);
  expect(gitRun.docPairs.length).toBeGreaterThan(0);
  expect(gitRun.docPairs).toEqual(fsRun.docPairs);
  expect(gitRun.digests.every((digest) => /^[0-9a-f]{16}$/.test(digest))).toBe(true);
  expect(gitRun.errors).toEqual([]);
  expect(fsRun.errors).toEqual([]);
  expect(gitRun.renderedJson.ok).toBe(true);
});

test.skipIf(!HAS_AGENT_REACTOR)("agent-reactor: useM1Preset agrees across git and fs with zero in-flight errors", async () => {
  const [gitRun, fsRun] = await Promise.all([
    runM1WorkspaceSmoke(AGENT_REACTOR_ROOT, "git", true),
    runM1WorkspaceSmoke(AGENT_REACTOR_ROOT, "fs", true),
  ]);
  expect(gitRun.docPairs.length).toBeGreaterThan(0);
  expect(gitRun.docPairs).toEqual(fsRun.docPairs);
  expect(gitRun.digests.every((digest) => /^[0-9a-f]{16}$/.test(digest))).toBe(true);
  expect(gitRun.errors).toEqual([]);
  expect(fsRun.errors).toEqual([]);
  expect(gitRun.renderedJson.ok).toBe(true);
});
