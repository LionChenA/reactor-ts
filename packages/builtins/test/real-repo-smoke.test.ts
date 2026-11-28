import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { createReactor } from "@reactor/core";
import {
  docLinksExtractorPlugin,
  fsInputPlugin,
  gitInputPlugin,
  graphServicePlugin,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import type { GitTarget } from "@reactor/builtins";

const AGENT_REACTOR_ROOT = "/Users/lion/agent-reactor";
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

test.skipIf(!existsSync(AGENT_REACTOR_ROOT))("agent-reactor: fs and git worktree agree on governed URIs, edges, and zero broken links", async () => {
  const fsRun = await runGovernedGraph(AGENT_REACTOR_ROOT, false);
  const gitRun = await runGovernedGraph(AGENT_REACTOR_ROOT, true);
  expect(fsRun.uris.length).toBeGreaterThan(0);
  expect(gitRun.uris).toEqual(fsRun.uris);
  expect(gitRun.edgeKeys).toEqual(fsRun.edgeKeys);
  expect(fsRun.brokenCount).toBe(0);
  expect(gitRun.brokenCount).toBe(0);
});

test.skipIf(!existsSync(AGENT_REACTOR_ROOT))("agent-reactor: git rev snapshot at the freeze tag closes with 40-hex OIDs and zero broken links", async () => {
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
  expect(revRun.digests.every((digest) => /^[0-9a-f]{40}$/.test(digest))).toBe(true);
  expect(revRun.brokenCount).toBe(0);
});
