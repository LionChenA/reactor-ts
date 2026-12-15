import { ReactorConfigError, type GitTarget, type M1OutputFormat } from "@reactor/builtins";
import type { StageName } from "@reactor/core";

export type CliCommand = "init" | "status" | "inspect" | "check" | "sync";

export interface CliArgs {
  readonly command: CliCommand;
  readonly help: boolean;
  readonly root: string;
  readonly format: M1OutputFormat;
  readonly source?: "git" | "fs";
  readonly force: boolean;
  readonly targets: readonly string[];
  readonly reviewed: boolean;
  readonly target?: "worktree" | "staged";
  readonly rev?: string;
  readonly base?: GitTarget;
  readonly history?: number;
  readonly mode?: "frontmatter" | "glob" | "either";
  readonly globs: readonly string[];
  readonly noWhitelist: boolean;
  readonly includeState: boolean;
  readonly docExts: readonly string[];
  readonly close: boolean;
  readonly staged: boolean;
  readonly strict: boolean;
  readonly probe?: "late-chunking";
  readonly python?: string;
  readonly model?: string;
  readonly orphanBoost?: number;
  readonly ancestorPenaltyWeight?: number;
  readonly upTo?: "snapshot" | StageName;
}

const cfgErr = (msg: string): never => { throw new ReactorConfigError(msg); };
const CMDS = ["init", "status", "inspect", "check", "sync"] as const;
const FMTS = ["human", "text", "toon", "json"] as const;
const MODES = ["frontmatter", "glob", "either"] as const;
const STAGES = ["snapshot", "filter", "extract", "analyze"] as const;
function pickOne<T extends string>(v: string, opts: readonly T[], msg: string): T {
  for (const o of opts) if (o === v) return o;
  return cfgErr(msg);
}
const parsePosInt = (raw: string, flag: string): number =>
  !/^\d+$/.test(raw) || Number.parseInt(raw, 10) <= 0 ? cfgErr(`${flag} requires a positive integer`) : Number.parseInt(raw, 10);
const parseNum = (raw: string, flag: string, posOnly: boolean): number => {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n) || (posOnly ? n <= 0 : n < 0 || n > 1)) {
    cfgErr(posOnly ? `${flag} requires a finite positive number` : `${flag} requires a finite number in [0, 1]`);
  }
  return n;
};

export const CLI_USAGE = [
  "Usage: reactor <command> [options]",
  "",
  "Commands:",
  "  init [--force]                      Initialize reactor.toml, .reactor/ledger.toml, and SKILL.md",
  "  status                              Show tree waterlines, phases, open plans, and pending reviews",
  "  inspect <uri|uri#^slug-id>          Inspect inbound/outbound edges and sync state for a target",
  "  check [--staged|--close] [--strict] Run deterministic checks (bare check on worktree exits 0)",
  "  sync <target...|--reviewed>         Advance .reactor/ledger.toml waterlines for reviewed targets",
  "",
  "Common options: --root <dir>  --format human|toon|json  --source git|fs  -h|--help",
].join("\n");

export function parseCliArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): CliArgs {
  let i = 0;
  const first = argv[0];
  const command: CliCommand = first !== undefined && !first.startsWith("-") ? (i = 1, pickOne(first, CMDS, `unknown command: ${first}`)) : "check";
  let root = process.cwd(), format: M1OutputFormat = env["REACTOR_AGENT"] === "1" ? "toon" : "human";
  let help = false, source: "git" | "fs" | undefined, force = false, reviewed = false, target: "worktree" | "staged" | undefined;
  let rev: string | undefined, base: GitTarget | undefined, history: number | undefined;
  let mode: "frontmatter" | "glob" | "either" | undefined, noWhitelist = false, includeState = true;
  let close = false, staged = false, strict = false, probe: "late-chunking" | undefined;
  let python: string | undefined, model: string | undefined, orphanBoost: number | undefined;
  let ancestorPenaltyWeight: number | undefined, upTo: "snapshot" | StageName | undefined;
  const targets: string[] = [], globs: string[] = [], docExts: string[] = [];
  const next = (flag: string): string => { const v = argv[i]; if (v === undefined) return cfgErr(`${flag} requires a value argument`); i += 1; return v; };
  const needCheck = (flag: string): void => { if (command !== "check") cfgErr(`${flag} is only valid with check`); };

  while (i < argv.length) {
    const tok = argv[i] ?? "";
    i += 1;
    if (!tok.startsWith("-")) {
      if (!help && command !== "inspect" && command !== "sync") cfgErr(`unexpected positional argument: ${tok}`);
      targets.push(tok);
      continue;
    }
    switch (tok) {
      case "--help": case "-h": help = true; break;
      case "--root": root = next("--root"); break;
      case "--format": format = pickOne(next("--format"), FMTS, "--format requires human|text|toon|json"); break;
      case "--source":
        if (command === "init") cfgErr("--source is not valid with init");
        source = pickOne(next("--source"), ["git", "fs"] as const, "--source requires fs|git");
        break;
      case "--force": if (command !== "init") cfgErr("--force is only valid with init"); force = true; break;
      case "--reviewed": if (command !== "sync") cfgErr("--reviewed is only valid with sync"); reviewed = true; break;
      case "--target": needCheck("--target"); target = pickOne(next("--target"), ["worktree", "staged"] as const, "--target requires worktree|staged"); break;
      case "--rev": needCheck("--rev"); rev = next("--rev"); break;
      case "--base": { needCheck("--base"); const v = next("--base"); base = v === "worktree" || v === "staged" ? v : { rev: v }; break; }
      case "--history": needCheck("--history"); history = parsePosInt(next("--history"), "--history"); break;
      case "--mode": needCheck("--mode"); mode = pickOne(next("--mode"), MODES, "--mode requires frontmatter|glob|either"); break;
      case "--glob": needCheck("--glob"); globs.push(next("--glob")); break;
      case "--no-whitelist": needCheck("--no-whitelist"); noWhitelist = true; break;
      case "--no-state": needCheck("--no-state"); includeState = false; break;
      case "--include-state": needCheck("--include-state"); includeState = true; break;
      case "--doc-ext": { needCheck("--doc-ext"); const r = next("--doc-ext"), e = r.startsWith(".") ? r : `.${r}`; if (e.length < 2) cfgErr("--doc-ext requires a file extension like .rst"); docExts.push(e); break; }
      case "--close": needCheck("--close"); close = true; break;
      case "--staged": needCheck("--staged"); staged = true; break;
      case "--strict": needCheck("--strict"); strict = true; break;
      case "--probe": { needCheck("--probe"); const v = next("--probe"); probe = pickOne(v, ["late-chunking"] as const, `unknown probe: ${v} (supported: late-chunking)`); break; }
      case "--python": needCheck("--python"); python = next("--python"); break;
      case "--model": needCheck("--model"); model = next("--model"); break;
      case "--orphan-boost": needCheck("--orphan-boost"); orphanBoost = parseNum(next("--orphan-boost"), "--orphan-boost", true); break;
      case "--ancestor-penalty": needCheck("--ancestor-penalty"); ancestorPenaltyWeight = parseNum(next("--ancestor-penalty"), "--ancestor-penalty", false); break;
      case "--up-to": needCheck("--up-to"); upTo = pickOne(next("--up-to"), STAGES, "--up-to requires snapshot|filter|extract|analyze"); break;
      default: cfgErr(`unknown flag: ${tok}`);
    }
  }
  if (!help) {
    if (command === "inspect" && targets.length !== 1) cfgErr("inspect requires exactly one <uri|uri#^slug-id> target");
    if (command === "sync" && ((reviewed && targets.length > 0) || (!reviewed && targets.length === 0))) cfgErr("sync requires target arguments or --reviewed");
    if (source === "fs") {
      for (const [f, v] of [["--target", target], ["--rev", rev], ["--base", base], ["--history", history], ["--staged", staged ? true : undefined]] as const) {
        if (v !== undefined) cfgErr(`${f} is only valid with --source git`);
      }
    }
    if (rev !== undefined && (target !== undefined || staged)) cfgErr("--rev and --target/--staged are mutually exclusive");
    for (const [f, v] of [["--python", python], ["--model", model], ["--orphan-boost", orphanBoost], ["--ancestor-penalty", ancestorPenaltyWeight]] as const) {
      if (v !== undefined && probe === undefined) cfgErr(`${f} requires --probe late-chunking`);
    }
  }
  return {
    command, help, root, format, ...(source !== undefined ? { source } : {}), force, targets, reviewed,
    ...(target !== undefined ? { target } : {}), ...(rev !== undefined ? { rev } : {}), ...(base !== undefined ? { base } : {}),
    ...(history !== undefined ? { history } : {}), ...(mode !== undefined ? { mode } : {}), globs, noWhitelist, includeState,
    docExts, close, staged, strict, ...(probe !== undefined ? { probe } : {}), ...(python !== undefined ? { python } : {}),
    ...(model !== undefined ? { model } : {}), ...(orphanBoost !== undefined ? { orphanBoost } : {}),
    ...(ancestorPenaltyWeight !== undefined ? { ancestorPenaltyWeight } : {}), ...(upTo !== undefined ? { upTo } : {}),
  };
}
