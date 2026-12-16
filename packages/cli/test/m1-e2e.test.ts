import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CLI_ENTRY,
  REPO_ROOT,
  cleanupTempDirs,
  gitCommit,
  gitRun,
  makeFixture,
  makeGitFixture,
  objArray,
  parseJsonObj,
  runCli,
  runExe,
  trackTempDir,
  writeFiles,
} from "./e2e-helpers";

afterEach(cleanupTempDirs);

const SPEC_AUTH_V1 = "---\nreactor: true\nphase: lattice\n---\nIntro note.\nAuth timeout is 5000ms. [anchors:: [auth](src/auth.ts#L1-L3)] ^c1\nOutro note.\n";
const AUTH_CODE_V1 = "export const AUTH_TIMEOUT_MS = 5000;\nexport function authTimeout(): number {\n  return AUTH_TIMEOUT_MS;\n}\n";

test("E2E-1: single-line ^slug-id neighbor edits keep check --close exit 0 with zero false positives", async () => {
  const root = await makeGitFixture({ "README.md": "# demo\n" });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  writeFiles(root, { "docs/spec.md": SPEC_AUTH_V1, "src/auth.ts": AUTH_CODE_V1 });
  await gitCommit(root, "add anchored spec");
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);

  writeFiles(root, {
    "docs/spec.md": "---\nreactor: true\nphase: lattice\n---\nAdded preface above.\nEdited intro.\nAuth timeout is 5000ms. [anchors:: [auth](src/auth.ts#L1-L3)] ^c1\nRewritten outro below.\nExtra trailing note.\n",
  });
  const res = await runCli(["check", "--close", "--root", root], { REACTOR_AGENT: "1" });
  expect(res.exitCode).toBe(0);
  expect(res.stdout).toContain("ok: true");
  expect(res.stdout).toContain("errors: 0");
  expect(res.stdout).toContain("warnings: 0");
});

test("E2E-2: in-flight check stays exit 0 while check --close blocks CODE_AHEAD with Paired Anchor Diff", async () => {
  const root = await makeGitFixture({ "docs/spec.md": SPEC_AUTH_V1, "src/auth.ts": AUTH_CODE_V1 });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "init ledger");
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "sync ledger");

  writeFiles(root, { "src/auth.ts": AUTH_CODE_V1.replace("5000", "3000") });
  const inFlight = await runCli(["check", "--root", root, "--format", "json"]);
  expect(inFlight.exitCode).toBe(0);
  expect(parseJsonObj(inFlight.stdout)["mode"]).toBe("in-flight");

  const closedToon = await runCli(["check", "--close", "--root", root], { REACTOR_AGENT: "1" });
  expect(closedToon.exitCode).toBe(1);
  expect(closedToon.stdout).toContain("ledger/code-ahead");
  expect(closedToon.stdout).toContain("CODE_AHEAD");
  expect(closedToon.stdout).toContain("paired_diffs[1]{");

  const closedHuman = await runCli(["check", "--close", "--root", root, "--format", "human"]);
  expect(closedHuman.exitCode).toBe(1);
  expect(closedHuman.stdout).toContain("+- Paired Anchor Diff");
});

test("E2E-3: concurrent doc and code drift emits CO_MODIFIED_UNVERIFIED, bare sync exits 2, reviewed sync restores exit 0", async () => {
  const root = await makeGitFixture({ "docs/spec.md": SPEC_AUTH_V1, "src/auth.ts": AUTH_CODE_V1 });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "init");
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "synced");

  writeFiles(root, {
    "docs/spec.md": SPEC_AUTH_V1.replace("5000ms.", "5000ms!"),
    "src/auth.ts": AUTH_CODE_V1.replace("5000", "100"),
  });
  const blocked = await runCli(["check", "--close", "--root", root], { REACTOR_AGENT: "1" });
  expect(blocked.exitCode).toBe(1);
  expect(blocked.stdout).toContain("CO_MODIFIED_UNVERIFIED");
  expect(blocked.stdout).toContain("5000ms.");
  expect(blocked.stdout).toContain("5000ms!");
  expect(blocked.stdout).toContain("5000");
  expect(blocked.stdout).toContain("100");

  const bareSync = await runCli(["sync", "--root", root]);
  expect(bareSync.exitCode).toBe(2);

  writeFiles(root, { "src/auth.ts": AUTH_CODE_V1 });
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  expect((await runCli(["check", "--close", "--root", root])).exitCode).toBe(0);
});

test("E2E-4: checkbox and state->done flips auto-escalate bare check to exit 1, --staged gates, conversion restores exit 0", async () => {
  const todoV1 = "---\nreactor: true\nphase: exploring\n---\n- [ ] add validation [src/val.ts](src/val.ts)\n";
  const issueOpen = "---\nreactor: true\nkind: issue\nphase: exploring\nstate: open\n---\nTrack validation.\n";
  const valWithTodo = "export const valid = true;\n// TODO(issue)\n";
  const root = await makeGitFixture({
    "docs/spec.md": SPEC_AUTH_V1,
    "src/auth.ts": AUTH_CODE_V1,
    "docs/todo.md": todoV1,
    "docs/issue.md": issueOpen,
    "src/val.ts": valWithTodo,
  });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "init");
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "synced");

  writeFiles(root, { "docs/todo.md": todoV1.replace("- [ ]", "- [x]") });
  const cbAuto = await runCli(["check", "--root", root, "--format", "json"]);
  expect(cbAuto.exitCode).toBe(1);
  const cbJson = parseJsonObj(cbAuto.stdout);
  expect(cbJson["trigger"]).toBe("auto:checkbox");
  expect(objArray(cbJson["diagnostics"]).some((d) => d["code"] === "plans/unclosed-plan")).toBe(true);

  writeFiles(root, { "docs/todo.md": todoV1, "docs/issue.md": issueOpen.replace("state: open", "state: done") });
  const issueAuto = await runCli(["check", "--root", root, "--format", "json"]);
  expect(issueAuto.exitCode).toBe(1);
  expect(parseJsonObj(issueAuto.stdout)["trigger"]).toBe("auto:issue-done");
  expect(objArray(parseJsonObj(issueAuto.stdout)["diagnostics"]).some((d) => d["code"] === "plans/unclosed-plan")).toBe(true);

  writeFiles(root, { "docs/issue.md": issueOpen, "src/auth.ts": AUTH_CODE_V1.replace("5000", "2500") });
  await gitRun(root, ["add", "src/auth.ts"]);
  const stagedFail = await runCli(["check", "--staged", "--root", root, "--format", "json"]);
  expect(stagedFail.exitCode).toBe(1);
  expect(parseJsonObj(stagedFail.stdout)["trigger"]).toBe("explicit:staged");

  writeFiles(root, {
    "src/auth.ts": AUTH_CODE_V1,
    "docs/todo.md": "---\nreactor: true\nphase: exploring\n---\n- [x] validated [anchors:: [val](src/val.ts)] ^v1\n",
    "docs/issue.md": issueOpen.replace("state: open", "state: done"),
    "src/val.ts": "export const valid = true;\n",
  });
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  expect((await runCli(["check", "--root", root])).exitCode).toBe(0);
  expect((await runCli(["check", "--close", "--root", root])).exitCode).toBe(0);
});

test("E2E-5: 3-node basis chain damps stale to 1 hop on B without cascading to C", async () => {
  const docA = "---\nreactor: true\nphase: stone\n---\nBase contract v1. ^a1\n";
  const docB = "---\nreactor: true\nphase: stone\n---\nBuilds on [basis:: [[a#^a1]]]. ^b1\n";
  const docC = "---\nreactor: true\nphase: stone\n---\nBuilds on [basis:: [[b#^b1]]]. ^c1\n";
  const root = await makeGitFixture({ "docs/a.md": docA, "docs/b.md": docB, "docs/c.md": docC });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  expect((await runCli(["sync", "--reviewed", "--root", root])).exitCode).toBe(0);
  await gitCommit(root, "synced chain");

  writeFiles(root, { "docs/a.md": docA.replace("v1", "v2") });
  expect((await runCli(["sync", "docs/a.md", "--root", root])).exitCode).toBe(0);

  const statusRun = await runCli(["status", "--root", root, "--format", "json"]);
  expect(statusRun.exitCode).toBe(0);
  expect(parseJsonObj(statusRun.stdout)["stale_1hop"]).toBe(1);

  const inspectB = await runCli(["inspect", "docs/b.md#^b1", "--root", root, "--format", "json"]);
  expect(inspectB.exitCode).toBe(0);
  expect(objArray(parseJsonObj(inspectB.stdout)["outgoing"])[0]?.["state"]).toBe("STALE");

  const inspectC = await runCli(["inspect", "docs/c.md", "--root", root, "--format", "json"]);
  expect(inspectC.exitCode).toBe(0);
  expect(objArray(parseJsonObj(inspectC.stdout)["outgoing"])[0]?.["state"]).toBe("ALIGNED");

  const closeCheck = await runCli(["check", "--close", "--root", root, "--format", "json"]);
  expect(closeCheck.exitCode).toBe(1);
  const staleDiags = objArray(parseJsonObj(closeCheck.stdout)["diagnostics"]).filter((d) => d["code"] === "basis/stale");
  expect(staleDiags).toHaveLength(1);
  expect(String(staleDiags[0]?.["at"])).toContain("docs/b.md");
});

test("E2E-6a: 30-doc 60-edge offline check finishes <1s and exit codes 1/2/3 hold", async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 30; i++) {
    const src = `src/mod${i}.ts`;
    const basis = i > 0 ? `Uses [basis:: [[doc${i - 1}#^k${i - 1}]]]. ` : "";
    files[src] = `export const val${i} = ${i};\n`;
    files[`docs/doc${i}.md`] = `---\nreactor: true\nphase: stone\n---\n${basis}Contract ${i} [anchors:: [m](${src}#L1-L1)] ^k${i}\n`;
  }
  const perfRoot = await makeGitFixture(files);
  expect((await runCli(["init", "--root", perfRoot])).exitCode).toBe(0);
  expect((await runCli(["sync", "--reviewed", "--root", perfRoot])).exitCode).toBe(0);
  const t0 = performance.now();
  const perfCheck = await runCli(["check", "--close", "--root", perfRoot], { REACTOR_AGENT: "1" });
  const elapsedMs = performance.now() - t0;
  expect(perfCheck.exitCode).toBe(0);
  expect(elapsedMs).toBeLessThan(1000);

  const cycleRoot = await makeGitFixture({
    "docs/x.md": "---\nreactor: true\nphase: stone\n---\n[basis:: [[y#^y1]]] ^x1\n",
    "docs/y.md": "---\nreactor: true\nphase: stone\n---\n[basis:: [[x#^x1]]] ^y1\n",
    "docs/z.md": "---\nreactor: true\nphase: stone\n---\n[basis:: [[early#^missing]]] ^z1\n",
    "docs/early.md": "---\nreactor: true\nphase: exploring\n---\nDraft. ^e1\n",
    "docs/stone.md": "---\nreactor: true\nphase: stone\n---\nCites [basis:: [[early#^e1]]]. ^s1\n",
  });
  expect((await runCli(["init", "--root", cycleRoot])).exitCode).toBe(0);
  expect((await runCli(["sync", "--reviewed", "--root", cycleRoot])).exitCode).toBe(1);
  expect((await runCli(["check", "--close", "--root", cycleRoot])).exitCode).toBe(1);

  const badTomlRoot = makeFixture({ "reactor.toml": "version = 99\n", "docs/a.md": "---\nreactor: true\n---\nHi.\n" });
  expect((await runCli(["check", "--root", badTomlRoot])).exitCode).toBe(2);
  const badPhaseRoot = makeFixture({ "docs/a.md": "---\nreactor: true\nphase: bogus\n---\nHi.\n" });
  expect((await runCli(["check", "--root", badPhaseRoot])).exitCode).toBe(2);
  expect((await runCli(["sync", "--root", perfRoot])).exitCode).toBe(2);

  const plainTmp = makeFixture({ "a.md": "---\nreactor: true\n---\nHi.\n" });
  expect((await runCli(["status", "--source", "git", "--root", plainTmp])).exitCode).toBe(3);
});

test("E2E-6b: probe fallback exits 0, init SKILL.md matches shipped skill, and compiled binary status exits 0", async () => {
  const docB = "---\nreactor: true\nphase: lattice\n---\nSibling governed contract note.\n";
  const root = await makeGitFixture({ "docs/spec.md": SPEC_AUTH_V1, "docs/other.md": docB, "src/auth.ts": AUTH_CODE_V1 });
  expect((await runCli(["init", "--root", root])).exitCode).toBe(0);
  expect(readFileSync(join(root, ".reactor", "SKILL.md"), "utf8")).toBe(
    readFileSync(join(REPO_ROOT, "skills", "reactor-ts", "SKILL.md"), "utf8"),
  );
  const probeRun = await runCli([
    "check", "--root", root, "--probe", "late-chunking", "--python", "/nonexistent/python", "--strict", "--format", "json",
  ]);
  expect(probeRun.exitCode).toBe(0);
  expect(objArray(parseJsonObj(probeRun.stdout)["diagnostics"]).some((d) => d["code"] === "late-chunking/unavailable")).toBe(true);

  const binDir = trackTempDir("reactor-bin-");
  const binPath = join(binDir, "reactor");
  const build = await runExe(["bun", "build", "--compile", CLI_ENTRY, "--outfile", binPath]);
  expect(build.exitCode).toBe(0);
  expect(existsSync(binPath)).toBe(true);

  const binStatus = await runExe([binPath, "status", "--root", root], { REACTOR_AGENT: "1" });
  expect(binStatus.exitCode).toBe(0);
  expect(binStatus.stdout).toContain("command: status");
  expect(binStatus.stdout).toContain("ok: true");

  const aliasRoot = await makeGitFixture({
    "docs/spec.md": "---\nreactor: true\naliases: [auth-spec]\n---\nAuth [anchors:: [auth](src/auth.ts#L1-L3)] ^a1\n",
    "src/auth.ts": AUTH_CODE_V1,
  });
  expect((await runCli(["init", "--root", aliasRoot])).exitCode).toBe(0);
  const inspAlias = await runCli(["inspect", "auth-spec", "--root", aliasRoot, "--format", "json"]);
  expect(inspAlias.exitCode).toBe(0);
  expect(parseJsonObj(inspAlias.stdout)["target"]).toBe("docs/spec.md");
  expect((await runCli(["sync", "auth-spec", "--root", aliasRoot])).exitCode).toBe(0);
  expect((await runCli(["check", "--close", "--root", aliasRoot])).exitCode).toBe(0);
});
