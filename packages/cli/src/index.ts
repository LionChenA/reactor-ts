// allow: SIZE_OK — single-file CLI shell; the task boundary restricts this change to src/index.ts,
// so parseArgs extraction into its own module is deferred to a follow-up commit.
import type { StageName } from "@reactor/core";
import { createReactor, type RunResult } from "@reactor/core";
import {
  basicRenderersPlugin,
  docLinksExtractorPlugin,
  fsInputPlugin,
  gitInputPlugin,
  graphServicePlugin,
  stateAnchorsExtractorPlugin,
  stateFreshnessAnalyzerPlugin,
  whitelistFilterPlugin,
} from "@reactor/builtins";
import type { GitTarget } from "@reactor/builtins";

interface CheckArgs {
  root: string;
  source: "fs" | "git";
  target?: "worktree" | "staged";
  rev?: string;
  base?: string;
  history?: number;
  mode?: "frontmatter" | "glob" | "either";
  globs: string[];
  noWhitelist: boolean;
  includeState: boolean;
  pepHeaders: boolean;
  format: "text" | "json";
  upTo?: "snapshot" | StageName;
  strict: boolean;
  docExts: string[];
  freshness: boolean;
  matchBackticks: boolean;
  probe?: "late-chunking";
  python?: string;
  model?: string;
  orphanBoost?: number;
  ancestorPenaltyWeight?: number;
}

const USAGE =
  "check --root --source --target --rev --base --history --mode --glob --no-whitelist --include-state --pep-headers --doc-ext --freshness --match-backticks --probe --python --model --orphan-boost --ancestor-penalty --format --up-to --strict";

function parseArgs(argv: readonly string[]): CheckArgs {
  const args: CheckArgs = {
    root: process.cwd(),
    source: "fs",
    globs: [],
    noWhitelist: false,
    includeState: false,
    pepHeaders: false,
    format: "text",
    strict: false,
    docExts: [],
    freshness: false,
    matchBackticks: false,
  };
  let index = 0;
  const next = (flag: string): string => {
    const value = argv[index];
    if (value === undefined) throw new Error(`${flag} requires a value argument`);
    index += 1;
    return value;
  };
  while (index < argv.length) {
    const flag = argv[index];
    index += 1;
    if (flag === "check") continue;
    switch (flag) {
      case "--root":
        args.root = next("--root");
        break;
      case "--source": {
        const value = next("--source");
        if (value !== "fs" && value !== "git") throw new Error("--source requires fs|git");
        args.source = value;
        break;
      }
      case "--target": {
        const value = next("--target");
        if (value !== "worktree" && value !== "staged") throw new Error("--target requires worktree|staged");
        args.target = value;
        break;
      }
      case "--rev":
        args.rev = next("--rev");
        break;
      case "--base":
        args.base = next("--base");
        break;
      case "--history": {
        const raw = next("--history");
        if (!/^\d+$/.test(raw) || Number.parseInt(raw, 10) <= 0) throw new Error("--history requires a positive integer");
        args.history = Number.parseInt(raw, 10);
        break;
      }
      case "--mode": {
        const value = next("--mode");
        if (value !== "frontmatter" && value !== "glob" && value !== "either") {
          throw new Error("--mode requires frontmatter|glob|either");
        }
        args.mode = value;
        break;
      }
      case "--glob":
        args.globs.push(next("--glob"));
        break;
      case "--no-whitelist":
        args.noWhitelist = true;
        break;
      case "--include-state":
        args.includeState = true;
        break;
      case "--pep-headers":
        args.pepHeaders = true;
        break;
      case "--doc-ext": {
        const raw = next("--doc-ext");
        const ext = raw.startsWith(".") ? raw : `.${raw}`;
        if (ext.length < 2) throw new Error("--doc-ext requires a file extension like .rst");
        args.docExts.push(ext);
        break;
      }
      case "--freshness":
        args.freshness = true;
        break;
      case "--match-backticks":
        args.matchBackticks = true;
        break;
      case "--probe": {
        const value = next("--probe");
        if (value !== "late-chunking") throw new Error(`unknown probe: ${value} (supported: late-chunking)`);
        args.probe = value;
        break;
      }
      case "--python":
        args.python = next("--python");
        break;
      case "--model":
        args.model = next("--model");
        break;
      case "--orphan-boost": {
        const raw = next("--orphan-boost");
        const parsed = Number(raw);
        if (raw.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
          throw new Error("--orphan-boost requires a finite positive number");
        }
        args.orphanBoost = parsed;
        break;
      }
      case "--ancestor-penalty": {
        const raw = next("--ancestor-penalty");
        const parsed = Number(raw);
        if (raw.trim() === "" || !Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
          throw new Error("--ancestor-penalty requires a finite number in [0, 1]");
        }
        args.ancestorPenaltyWeight = parsed;
        break;
      }
      case "--format": {
        const value = next("--format");
        if (value !== "text" && value !== "json") throw new Error("--format requires text|json");
        args.format = value;
        break;
      }
      case "--up-to": {
        const value = next("--up-to");
        if (value !== "snapshot" && value !== "filter" && value !== "extract" && value !== "analyze") {
          throw new Error("--up-to requires snapshot|filter|extract|analyze");
        }
        args.upTo = value;
        break;
      }
      case "--strict":
        args.strict = true;
        break;
      default:
        throw new Error(`unknown flag: ${flag ?? ""} (supported: ${USAGE})`);
    }
  }
  if (args.source === "fs") {
    const gitOnly = [
      ["--target", args.target], ["--rev", args.rev], ["--base", args.base], ["--history", args.history],
    ] as const;
    for (const [flag, value] of gitOnly) {
      if (value !== undefined) throw new Error(`${flag} is only valid with --source git`);
    }
  }
  if (args.rev !== undefined && args.target !== undefined) throw new Error("--rev and --target are mutually exclusive");
  for (const [flag, value] of [
    ["--python", args.python],
    ["--model", args.model],
    ["--orphan-boost", args.orphanBoost],
    ["--ancestor-penalty", args.ancestorPenaltyWeight],
  ] as const) {
    if (value !== undefined && args.probe === undefined) throw new Error(`${flag} requires --probe late-chunking`);
  }
  if (args.matchBackticks && !args.freshness) throw new Error("--match-backticks requires --freshness");
  return args;
}

function parseBase(spec: string): GitTarget {
  if (spec === "worktree" || spec === "staged") return spec;
  return { rev: spec };
}

// Lazy Dynamic Import Firewall: the optional probe package is only imported when --probe
// late-chunking is requested, keeping the default fast-track zero-ML and free of heavy modules.
async function useProbePlugin(
  reactor: ReturnType<typeof createReactor>,
  args: CheckArgs,
): Promise<boolean> {
  if (args.probe !== "late-chunking") return false;
  try {
    const { lateChunkingProbePlugin } = await import("@reactor/probe-late-chunking");
    reactor.use(lateChunkingProbePlugin, {
      ...(args.python === undefined ? {} : { pythonPath: args.python }),
      ...(args.model === undefined ? {} : { model: args.model }),
      ...(args.orphanBoost === undefined ? {} : { orphanBoost: args.orphanBoost }),
      ...(args.ancestorPenaltyWeight === undefined ? {} : { ancestorPenaltyWeight: args.ancestorPenaltyWeight }),
    });
    return false;
  } catch {
    // no-excuse-ok: catch — absence of the optional probe package is the documented advisory path.
    return true;
  }
}

const PROBE_UNAVAILABLE = {
  code: "late-chunking/unavailable",
  level: "info",
  at: { uri: "cli" },
  message: "probe late-chunking is unavailable: the optional @reactor/probe-late-chunking package failed to load",
  hint: "Install the optional probe package or omit --probe; deterministic checks remain active.",
} as const;

async function main(): Promise<void> {
  const args = parseArgs(Bun.argv.slice(2));
  const reactor = createReactor();
  try {
    const docExtensions = args.docExts.length === 0 ? undefined : { docExtensions: [...args.docExts] };
    if (args.source === "git") {
      const target: GitTarget | undefined = args.rev === undefined ? args.target : { rev: args.rev };
      reactor.use(gitInputPlugin, {
        rootDir: args.root,
        includeState: args.includeState,
        ...(target === undefined ? {} : { target }),
        ...(args.base === undefined ? {} : { base: parseBase(args.base) }),
        ...(args.history === undefined ? {} : { historyLimit: args.history }),
        ...(docExtensions ?? {}),
      });
    } else {
      reactor.use(fsInputPlugin, {
        rootDir: args.root,
        includeState: args.includeState,
        ...(docExtensions ?? {}),
      });
    }
    if (!args.noWhitelist) {
      reactor.use(whitelistFilterPlugin, {
        ...(args.mode === undefined ? {} : { mode: args.mode }),
        ...(args.globs.length === 0 ? {} : { globs: args.globs }),
      });
    }
    reactor.use(docLinksExtractorPlugin, { enablePepHeaders: args.pepHeaders });
    if (args.freshness) {
      reactor.use(stateAnchorsExtractorPlugin, { enableBacktickMentions: args.matchBackticks });
    }
    reactor.use(graphServicePlugin, {});
    const probeUnavailable = await useProbePlugin(reactor, args);
    if (args.freshness) {
      reactor.use(stateFreshnessAnalyzerPlugin, undefined);
    }
    reactor.use(basicRenderersPlugin, undefined);
    await reactor.boot();
    const input = await reactor.load(args.source);
    let result: RunResult = args.upTo === "snapshot"
      ? { nodes: input.snapshot.nodes, edges: [], diagnostics: [] }
      : await reactor.run(input, args.upTo === undefined ? undefined : { upTo: args.upTo });
    if (probeUnavailable) {
      result = { ...result, diagnostics: [...result.diagnostics, { ...PROBE_UNAVAILABLE }] };
    }
    console.log(reactor.render(result, args.format));
    if (args.strict && result.diagnostics.some((diagnostic) => diagnostic.level === "error")) {
      process.exitCode = 1;
    }
  } finally {
    await reactor.dispose();
  }
}

try {
  await main();
} catch (error) {
  console.error(`reactor: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
