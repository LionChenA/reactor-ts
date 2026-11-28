import type { StageName } from "@reactor/core";
import { createReactor, type RunResult } from "@reactor/core";
import {
  basicRenderersPlugin,
  docLinksExtractorPlugin,
  fsInputPlugin,
  gitInputPlugin,
  graphServicePlugin,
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
}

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
        throw new Error(`unknown flag: ${flag ?? ""} (supported: check --root --source --target --rev --base --history --mode --glob --no-whitelist --include-state --pep-headers --format --up-to --strict)`);
    }
  }
  if (args.source === "fs") {
    const gitOnly: readonly (readonly [string, unknown])[] = [
      ["--target", args.target],
      ["--rev", args.rev],
      ["--base", args.base],
      ["--history", args.history],
    ];
    for (const [flag, value] of gitOnly) {
      if (value !== undefined) throw new Error(`${flag} is only valid with --source git`);
    }
  }
  if (args.rev !== undefined && args.target !== undefined) throw new Error("--rev and --target are mutually exclusive");
  return args;
}

function parseBase(spec: string): GitTarget {
  if (spec === "worktree" || spec === "staged") return spec;
  return { rev: spec };
}

async function main(): Promise<void> {
  const args = parseArgs(Bun.argv.slice(2));
  const reactor = createReactor();
  try {
    if (args.source === "git") {
      const target: GitTarget | undefined = args.rev === undefined ? args.target : { rev: args.rev };
      reactor.use(gitInputPlugin, {
        rootDir: args.root,
        includeState: args.includeState,
        ...(target === undefined ? {} : { target }),
        ...(args.base === undefined ? {} : { base: parseBase(args.base) }),
        ...(args.history === undefined ? {} : { historyLimit: args.history }),
      });
    } else {
      reactor.use(fsInputPlugin, { rootDir: args.root, includeState: args.includeState });
    }
    if (!args.noWhitelist) {
      reactor.use(whitelistFilterPlugin, {
        ...(args.mode === undefined ? {} : { mode: args.mode }),
        ...(args.globs.length === 0 ? {} : { globs: args.globs }),
      });
    }
    reactor.use(docLinksExtractorPlugin, { enablePepHeaders: args.pepHeaders });
    reactor.use(graphServicePlugin, {});
    reactor.use(basicRenderersPlugin, undefined);
    await reactor.boot();
    const input = await reactor.load(args.source);
    const result: RunResult = args.upTo === "snapshot"
      ? { nodes: input.snapshot.nodes, edges: [], diagnostics: [] }
      : await reactor.run(input, args.upTo === undefined ? undefined : { upTo: args.upTo });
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
