import type { Location, RunInput, Services } from "@reactor/core";
import { normLf, sha256_16 } from "./digest";
import { readBlobsBatch, runGit } from "./git-plumbing";

type WorkspaceLedgerEval = Awaited<ReturnType<Services["ledger"]["evaluateWorkspace"]>>;
type AnchorQuadrant = WorkspaceLedgerEval["anchorEdges"][number]["state"];

export interface PairedAnchorDiffCard {
  readonly from: string; readonly fromUri: string; readonly line: number; readonly to: string; readonly state: AnchorQuadrant;
  readonly fromBeforeDigest: string; readonly fromAfterDigest: string; readonly toBeforeDigest: string; readonly toAfterDigest: string;
  readonly docBefore: string; readonly docAfter: string; readonly codeDiff: string;
}
export interface CollectPairedDiffsOptions {
  readonly rootDir?: string; readonly input: RunInput; readonly evalState: WorkspaceLedgerEval;
  readonly target?: "worktree" | "staged" | { readonly rev: string };
}
export interface InitTemplates { readonly reactorToml: string; readonly ledgerToml: string; readonly skillMd: string; }

const BLOCK_ID_RE = /\s+\^([a-zA-Z0-9][a-zA-Z0-9-_]*)\s*$/;
const FENCE_RE = /^\s*(```|~~~)/;
const LINE_RANGE_RE = /^L(\d+)(?:-L?(\d+))?$/;
const HUNK_HEAD_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

const DEFAULT_REACTOR_TOML =
  'version = 1\n\n[workspace]\ndoc_extensions = [".md"]\nignore_dirs = [".git", "node_modules", "target", "dist", "archive", ".wayfinder", ".omo"]\n\n' +
  '[vocab]\nphases = ["chaos", "exploring", "lattice", "stone", "archived"]\nkinds = []\nsubkinds = []\n\n' +
  "[cohesion]\nenabled = false\n";

const DEFAULT_SKILL_MD = "---\nname: reactor-ts\ndescription: \"Operate the reactor-ts 0.1.0 M1 Demo closure loop: inspect the graph, edit freely, gate with check, audit paired anchor diffs through an isolated Reviewer Subagent, then sync the ledger.\"\n---\n\n# reactor-ts\n\nOperational protocol for M1 Demo v0.1 (`0.1.0`): the five-command `reactor` CLI, the light `.md` header, and the mandatory closure loop with a context-isolated Reviewer Subagent.\n\n## 1. Binary & Dual-Mode Invocation (`0.1.0`)\n\n- Binary: `reactor` on `PATH`.\n- `reactor init [--force]` provisions `reactor.toml`, `.reactor/ledger.toml`, and the Agent `SKILL.md` closure protocol.\n- `reactor status` shows tree waterlines, phase spread, open tasks, 1-hop `stale`, and pending `(Δ,Δ)` review counts.\n- `reactor inspect <uri|uri#^slug-id>` reverse-looks-up inbound and outbound `basis`, `anchors`, and `plans` edges plus sync state. A missing target is a gate failure.\n- `reactor check [--staged|--close] [--probe late-chunking]` runs the deterministic gate. Bare `check` on `worktree` is non-blocking.\n- `reactor sync <target...|--reviewed>` advances `.reactor/ledger.toml` waterlines for reviewed targets only.\n- Common flags: `--root <dir>`, `--format human|toon|json`.\n- `REACTOR_AGENT=1` defaults output to `--format toon`: TOON v4.4 homogeneous scalar subtables `table[N]{col1,...}:`, `\"-\"` for empty cells, and fixed 6-column `diagnostics{code,level,at,related,why,hint}` plus `paired_diffs{from,line,to,state,from_before_digest,from_after_digest,to_before_digest,to_after_digest,doc_before,doc_after,code_diff}`.\n- Default output is `human`; `--format json` serves pipelines.\n\n| Exit | Meaning |\n|---|---|\n| `0` | Pass, `warn` only, or in-flight `worktree` check |\n| `1` | Closure, structural, `sync`, or missing-target `inspect` gate failure |\n| `2` | CLI usage, `reactor.toml`, `.reactor/ledger.toml`, or frontmatter schema error; bare zero-arg `reactor sync` |\n| `3` | Git or IO error, such as non-Git `--source git` |\n\n## 2. Document, Block & Relation Authoring Rules\n\n- Frontmatter is minimal: strict boolean `reactor: true`, `phase` (`chaos | exploring | lattice | stone | archived`, default `exploring`), and optional open-vocabulary `kind`, `subkind`, `state`, `tags`, `aliases`, `title`.\n- Never add the abolished frontmatter keys `id`, `depends_on`, `anchors`, or `ack`. Address docs by normalized path or unique filename stem.\n- One sentence per line (Semantic Line Breaks). Attach `^slug-id` at line end: `\\s+\\^[a-zA-Z0-9][a-zA-Z0-9-_]*$`.\n- `^slug-id` is mandatory on `[anchors:: ...]` lines and on block-cited `[basis:: ...]` targets.\n- `block_digest` covers only that single physical line, so edits to neighboring lines give 0% false positives.\n- Five relations:\n  - `basis`: 1-hop `stale` damped DAG, `[basis:: [[Doc#^slug-id]]]`.\n  - `anchors`: `doc#^slug` to `code[#L<s>-L<e>|#symbol]`, tracked in all four quadrants inside `.reactor/ledger.toml`.\n  - `plans`: `- [ ]` task links plus read-only code comments `// TODO(Doc#^slug-id)`.\n  - `supersedes`: monotonic replacement DAG for retired docs.\n  - `mentions`: untracked `[[Note]]` or `[label](doc.md)` links for navigation only.\n- `code` is restated documentation. Every constant, branch, threshold, and error condition in an anchored slice must match its `^slug-id` statement.\n\n## 3. Mandatory 4-Step Closure Loop\n\n### Step 1: Problem and Graph Entry\n\n- Open or locate the problem: an `issue` node, or a `- [ ]` task under `plans`.\n- Run `REACTOR_AGENT=1 reactor inspect <uri|uri#^slug-id>` before touching anything. Read inbound and outbound edges and current sync state.\n\n### Step 2: Unblocked In-Flight Work\n\n- Edit `.md` and code freely.\n- Bare `reactor check` on `worktree` stays non-blocking (`exit 0`), unless a `- [ ] -> - [x]` transition or `state -> done` change triggers auto-closure.\n\n### Step 3: Closure Gate\n\n- Before you mark a task `- [x]`, set `state: done`, stage for commit, or finish the turn:\n  - Convert closed `- [ ]` `plans` entries into `[anchors:: ...] ^slug-id` or `[basis:: ...]` lines.\n  - Resolve every `TODO(Doc#^slug-id)` comment that the change satisfied.\n  - Run `REACTOR_AGENT=1 reactor check --close` (or `--staged`).\n\n### Step 4: Context-Isolated Reviewer Subagent Audit\n\nWhenever `check --close` or `--staged` emits `CODE_AHEAD` or `CO_MODIFIED_UNVERIFIED` in `paired_diffs`, never run `reactor sync` blindly. A bare zero-arg `reactor sync` is rejected with `exit 2`. Instead:\n\n- Spawn a fresh, read-only, context-isolated Reviewer Subagent with zero debugging or implementation chat history.\n- Pass only three things:\n  - The Paired Anchor Diff card: `doc_before` and `doc_after` single-line statements against `code_diff`.\n  - The referenced code slices and doc slices.\n  - The relevant test output.\n- The Reviewer Subagent must confirm that every constant, branch, threshold, and error condition in `code_diff` faithfully matches the `^slug-id` statement.\n- If it finds a mismatch, fix the code or the doc and rerun the closure gate. Do not sync around it.\n- Only after confirmation (or after the fix), advance the ledger with `REACTOR_AGENT=1 reactor sync <target... | --reviewed>`.\n- Re-run `REACTOR_AGENT=1 reactor check --close` and require `exit 0` before finishing.\n\nAnti-blind-sign rule: `(Δdoc, Δcode)` means both sides changed, never that they agree. A green human summary without a paired-diff review is a false pass.\n";

export function buildInitTemplates(options?: { readonly skillContent?: string }): InitTemplates {
  const emptyHash = sha256_16("");
  return {
    reactorToml: DEFAULT_REACTOR_TOML,
    ledgerToml: `base_code_tree = ${JSON.stringify(emptyHash)}\nbase_doc_tree = ${JSON.stringify(emptyHash)}\nversion = 1\n`,
    skillMd: options?.skillContent ?? DEFAULT_SKILL_MD,
  };
}

const splitPhysLines = (raw: string): string[] => {
  const lf = normLf(raw);
  return lf.endsWith("\n") ? lf.slice(0, -1).split("\n") : lf.length === 0 ? [] : lf.split("\n");
};

function extractBlockStmts(content: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (content === undefined) return map;
  const text = normLf(content);
  const fm = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text);
  const start = fm === null ? 0 : fm[0].endsWith("\n") ? fm[0].slice(0, -1).split("\n").length : text.split("\n").length;
  const lines = splitPhysLines(text);
  for (let i = start, fence: string | null = null; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const fmMatch = FENCE_RE.exec(raw);
    if (fmMatch?.[1] !== undefined) {
      const ch = fmMatch[1][0] ?? null;
      if (fence === null) { fence = ch; continue; }
      if (fence === ch) { fence = null; continue; }
    }
    if (fence !== null) continue;
    const bm = BLOCK_ID_RE.exec(raw);
    if (bm?.[1] !== undefined && !map.has(bm[1])) {
      const stmt = raw.replace(BLOCK_ID_RE, "").trim();
      if (stmt !== "") map.set(bm[1], stmt);
    }
  }
  return map;
}

async function tryGit(rootDir: string | undefined, args: readonly string[]): Promise<{ readonly ok: boolean; readonly text: string }> {
  if (rootDir === undefined) return { ok: false, text: "" };
  try {
    return await runGit(rootDir, args);
  } catch (err) {
    if (err instanceof Error) return { ok: false, text: "" };
    throw err;
  }
}

async function readBlobsFromRev(rootDir: string | undefined, rev: string, uris: readonly string[]): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  if (uris.length === 0 || rootDir === undefined) return out;
  const tree = await tryGit(rootDir, ["ls-tree", "-r", "-z", rev, "--", ...uris]);
  if (!tree.ok) return out;
  const uriToOid = new Map<string, string>();
  for (const entry of tree.text.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [, type, oid] = entry.slice(0, tab).split(" ");
    const uri = entry.slice(tab + 1);
    if (type === "blob" && oid !== undefined && uri !== "") uriToOid.set(uri, oid);
  }
  const blobs = await readBlobsBatch(rootDir, [...uriToOid.values()]);
  for (const [uri, oid] of uriToOid) out.set(uri, extractBlockStmts(blobs.get(oid)));
  return out;
}

interface DiffHunk { readonly start: number; readonly end: number; readonly count: number; readonly text: string; }

function parseHunks(diffText: string): readonly DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let cur: { start: number; end: number; count: number; lines: string[] } | undefined;
  for (const line of splitPhysLines(diffText)) {
    const m = HUNK_HEAD_RE.exec(line);
    if (m !== null && m[1] !== undefined) {
      if (cur !== undefined) hunks.push({ start: cur.start, end: cur.end, count: cur.count, text: cur.lines.join("\n") });
      const start = Number(m[1]), count = m[2] !== undefined ? Number(m[2]) : 1;
      cur = { start, end: count === 0 ? start : start + count - 1, count, lines: [line] };
    } else if (cur !== undefined) cur.lines.push(line);
  }
  if (cur !== undefined) hunks.push({ start: cur.start, end: cur.end, count: cur.count, text: cur.lines.join("\n") });
  return hunks;
}

function parseLineRange(loc: Location): readonly [number, number] | undefined {
  if (loc.lineStart !== undefined) return [loc.lineStart, loc.lineEnd ?? loc.lineStart];
  const m = loc.anchor !== undefined ? LINE_RANGE_RE.exec(loc.anchor) : null;
  if (m === null || m[1] === undefined) return undefined;
  const s = Number(m[1]);
  return [s, m[2] !== undefined ? Number(m[2]) : s];
}

function formatSliceFallback(content: string | undefined, range: readonly [number, number] | undefined): string {
  if (content === undefined || content.includes("\u0000") || content.includes("\ufffd")) return "-";
  const lines = splitPhysLines(content);
  if (lines.length === 0) return "-";
  const s = range !== undefined ? Math.max(1, range[0]) : 1;
  const e = range !== undefined ? Math.min(lines.length, range[1]) : Math.min(lines.length, 40);
  if (s > e) return "-";
  return `@@ L${s}-L${e} @@\n${lines.slice(s - 1, e).map((l) => `+${l}`).join("\n")}`;
}

export async function collectPairedAnchorDiffs(options: CollectPairedDiffsOptions): Promise<readonly PairedAnchorDiffCard[]> {
  const pending = options.evalState.anchorEdges.filter((e) => e.state !== "ALIGNED");
  if (pending.length === 0) return [];
  const docUris = [...new Set(pending.map((e) => e.edge.from.uri))];
  const stateUris = [...new Set(pending.map((e) => e.edge.to.uri))];
  const rev = options.evalState.ledger.parentGitRev;
  const revValid = rev !== undefined && (await tryGit(options.rootDir, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`])).ok;
  const headValid = revValid || (await tryGit(options.rootDir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])).ok;
  const baseRev = revValid ? rev : headValid ? "HEAD" : undefined;

  const afterDocs = new Map<string, Map<string, string>>();
  const beforeDocs = revValid && rev !== undefined
    ? await readBlobsFromRev(options.rootDir, rev, docUris)
    : options.input.base !== undefined || !headValid
      ? new Map<string, Map<string, string>>()
      : await readBlobsFromRev(options.rootDir, "HEAD", docUris);

  await Promise.all(docUris.map(async (uri) => {
    afterDocs.set(uri, extractBlockStmts(await options.input.snapshot.readContent(uri)));
    if (!revValid && options.input.base !== undefined) beforeDocs.set(uri, extractBlockStmts(await options.input.base.readContent(uri)));
  }));

  const hunksByState = new Map<string, readonly DiffHunk[]>();
  const stateContents = new Map<string, string | undefined>();
  await Promise.all(stateUris.map(async (uri) => {
    stateContents.set(uri, await options.input.snapshot.readContent(uri));
    if (baseRev === undefined) return;
    const args = options.target === "staged"
      ? ["diff", "--no-color", "-U3", "--cached", baseRev, "--", uri]
      : typeof options.target === "object" ? ["diff", "--no-color", "-U3", baseRev, options.target.rev, "--", uri] : ["diff", "--no-color", "-U3", baseRev, "--", uri];
    const res = await tryGit(options.rootDir, args);
    if (res.ok && res.text.trim() !== "") hunksByState.set(uri, parseHunks(res.text));
  }));

  return pending.map((entry) => {
    const hashPos = entry.fromKey.indexOf("#^"), slug = hashPos >= 0 ? entry.fromKey.slice(hashPos + 2) : "";
    const range = parseLineRange(entry.edge.to) ?? (entry.toLineStart !== undefined ? [entry.toLineStart, entry.toLineEnd ?? entry.toLineStart] as const : undefined);
    const hunks = hunksByState.get(entry.edge.to.uri) ?? [];
    const matched = range === undefined ? hunks : hunks.filter((h) => (h.count === 0 ? h.start >= range[0] - 1 && h.start <= range[1] : h.end >= range[0] && h.start <= range[1]));
    return {
      from: entry.fromKey, fromUri: entry.edge.from.uri, line: entry.edge.from.lineStart ?? 0, to: entry.toKey, state: entry.state,
      fromBeforeDigest: entry.recFromDigest ?? "-", fromAfterDigest: entry.curFromDigest, toBeforeDigest: entry.recToDigest ?? "-", toAfterDigest: entry.curToDigest,
      docBefore: beforeDocs.get(entry.edge.from.uri)?.get(slug) ?? "-", docAfter: afterDocs.get(entry.edge.from.uri)?.get(slug) ?? "-",
      codeDiff: matched.length > 0 ? matched.map((h) => h.text).join("\n") : formatSliceFallback(stateContents.get(entry.edge.to.uri), range),
    };
  });
}
