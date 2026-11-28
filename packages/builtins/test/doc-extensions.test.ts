import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fsInputPlugin, gitInputPlugin } from "@reactor/builtins";
import type { GitTarget } from "@reactor/builtins";
import { GOVERNED, makeRepo, startReactor } from "./helpers";

const RST_V1 = "PEP: 1\nTitle: PEP Purpose and Guidelines\n\nv1 body\n";
const RST_V2 = "PEP: 1\nTitle: PEP Purpose and Guidelines\n\nv2 body\n";
const RST_V3 = "PEP: 1\nTitle: PEP Purpose and Guidelines\n\nv3 body\n";
const TXT_BODY = "Requirement: the system shall parse plain text corpora\n";
const LAW = "law export def concurrent_map()\n";
const DOC_EXTS: readonly string[] = [".md", ".rst", ".txt"];

let gitRepo: string | undefined;

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${err}`);
  return out;
}

async function write(dir: string, path: string, content: string): Promise<void> {
  const full = join(dir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}

async function makeGitRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "reactor-docext-git-"));
  gitRepo = dir;
  await git(dir, ["init"]);
  await git(dir, ["config", "user.email", "reactor-docext@example.test"]);
  await git(dir, ["config", "user.name", "Doc Extensions Test"]);
  await write(dir, "docs/s.md", GOVERNED);
  await write(dir, "peps/pep-0001.rst", RST_V1);
  await write(dir, "corpus/report.txt", TXT_BODY);
  await write(dir, ".reactor/laws/PROOF.bend", LAW);
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "init"]);
  await write(dir, "peps/pep-0001.rst", RST_V2);
  await git(dir, ["add", "peps/pep-0001.rst"]);
  await write(dir, "peps/pep-0001.rst", RST_V3);
  return dir;
}

afterEach(async () => {
  if (gitRepo !== undefined) {
    await rm(gitRepo, { recursive: true, force: true });
    gitRepo = undefined;
  }
});

const kindByUri = (input: { readonly snapshot: { readonly nodes: readonly { readonly uri: string; readonly kind: "doc" | "state" }[] } }): Map<string, "doc" | "state"> =>
  new Map(input.snapshot.nodes.map((n) => [n.uri, n.kind]));

describe("fsInputPlugin docExtensions", () => {
  test("configured extensions classify .rst as doc and keep it readable", async () => {
    const root = await makeRepo({ "docs/a.md": GOVERNED, "peps/pep-0008.rst": RST_V1 });
    const host = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root, docExtensions: [".md", ".rst"] }));
    try {
      const input = await host.load("fs");
      expect(input.snapshot.nodes.map((n) => `${n.uri}:${n.kind}`)).toEqual([
        "docs/a.md:doc",
        "peps/pep-0008.rst:doc",
      ]);
      expect(await input.snapshot.readContent("peps/pep-0008.rst")).toContain("v1 body");
    } finally {
      await host.dispose();
    }
  });

  test("default extensions keep .md-only classification", async () => {
    const root = await makeRepo({ "docs/a.md": GOVERNED, "peps/pep-0008.rst": RST_V1, "notes/x.txt": TXT_BODY });
    const host = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root, includeState: true }));
    try {
      const input = await host.load("fs");
      expect(input.snapshot.nodes.map((n) => `${n.uri}:${n.kind}`)).toEqual([
        "docs/a.md:doc",
        "notes/x.txt:state",
        "peps/pep-0008.rst:state",
      ]);
    } finally {
      await host.dispose();
    }
  });

  test("extension entries match case-insensitively with or without a leading dot", async () => {
    const root = await makeRepo({ "caps.MD": GOVERNED, "note.rst": RST_V1, "skip.txt": TXT_BODY });
    const host = await startReactor((host) =>
      host.use(fsInputPlugin, { rootDir: root, includeState: true, docExtensions: ["md", "RST"] }),
    );
    try {
      const input = await host.load("fs");
      expect(kindByUri(input).get("caps.MD")).toBe("doc");
      expect(kindByUri(input).get("note.rst")).toBe("doc");
      expect(kindByUri(input).get("skip.txt")).toBe("state");
    } finally {
      await host.dispose();
    }
  });

  test(".reactor governance files surface as state nodes when includeState is set", async () => {
    const root = await makeRepo({
      "docs/s.md": GOVERNED,
      ".reactor/laws/PROOF.bend": LAW,
      ".reactor/rules/cop.toml": "[rule]\n",
    });
    const guarded = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root, includeState: true }));
    try {
      const input = await guarded.load("fs");
      expect(input.snapshot.nodes.map((n) => `${n.uri}:${n.kind}`)).toEqual([
        ".reactor/laws/PROOF.bend:state",
        ".reactor/rules/cop.toml:state",
        "docs/s.md:doc",
      ]);
      expect(await input.snapshot.readContent(".reactor/laws/PROOF.bend")).toBe(LAW);
    } finally {
      await guarded.dispose();
    }
    const plain = await startReactor((host) => host.use(fsInputPlugin, { rootDir: root }));
    try {
      const input = await plain.load("fs");
      expect(input.snapshot.nodes.map((n) => n.uri)).toEqual(["docs/s.md"]);
    } finally {
      await plain.dispose();
    }
  });
});

describe("gitInputPlugin docExtensions", () => {
  test("docExtensions classify .rst/.txt as doc with per-target readContent across worktree, staged, and rev", async () => {
    const dir = await makeGitRepo();
    const targets: readonly GitTarget[] = ["worktree", "staged", { rev: "HEAD" }];
    for (const target of targets) {
      const host = await startReactor((host) =>
        host.use(gitInputPlugin, { rootDir: dir, target, docExtensions: DOC_EXTS }),
      );
      try {
        const input = await host.load("git");
        const kinds = kindByUri(input);
        expect(kinds.get("peps/pep-0001.rst")).toBe("doc");
        expect(kinds.get("corpus/report.txt")).toBe("doc");
        const expected = typeof target === "object" ? RST_V1 : target === "staged" ? RST_V2 : RST_V3;
        expect(await input.snapshot.readContent("peps/pep-0001.rst")).toBe(expected);
      } finally {
        await host.dispose();
      }
    }
  });

  test("includeState surfaces the tracked .reactor/laws/PROOF.bend state node in rev snapshots", async () => {
    const dir = await makeGitRepo();
    const host = await startReactor((host) =>
      host.use(gitInputPlugin, { rootDir: dir, target: { rev: "HEAD" }, includeState: true, docExtensions: DOC_EXTS }),
    );
    try {
      const input = await host.load("git");
      const bend = input.snapshot.nodes.find((n) => n.uri === ".reactor/laws/PROOF.bend");
      expect(bend?.kind).toBe("state");
      expect(bend?.digest).toMatch(/^[0-9a-f]{40}$/);
      expect(await input.snapshot.readContent(".reactor/laws/PROOF.bend")).toBe(LAW);
    } finally {
      await host.dispose();
    }
  });

  test("default git classification keeps .md as the only doc extension", async () => {
    const dir = await makeGitRepo();
    const host = await startReactor((host) =>
      host.use(gitInputPlugin, { rootDir: dir, target: { rev: "HEAD" }, includeState: true }),
    );
    try {
      const input = await host.load("git");
      const kinds = kindByUri(input);
      expect(kinds.get("docs/s.md")).toBe("doc");
      expect(kinds.get("peps/pep-0001.rst")).toBe("state");
      expect(kinds.get("corpus/report.txt")).toBe("state");
      expect(kinds.get(".reactor/laws/PROOF.bend")).toBe("state");
    } finally {
      await host.dispose();
    }
  });
});
