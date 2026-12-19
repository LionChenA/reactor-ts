import type { ReactorHost } from "@reactor/core";
import { closureAnalyzerPlugin, type ClosureMode } from "./analyze-closure";
import { extractCodeTodosPlugin } from "./extract-code-todos";
import { extractRelationsPlugin } from "./extract-relations";
import { whitelistFilterPlugin, type WhitelistConfig } from "./filter-whitelist";
import { fsInputPlugin } from "./input-fs";
import { gitInputPlugin, type GitTarget } from "./input-git";
import { m1RenderersPlugin } from "./render-m1";
import { docServicePlugin } from "./service-doc";
import { graphServicePlugin } from "./service-graph";
import { ledgerServicePlugin } from "./service-ledger";

export interface M1PresetConfig {
  readonly rootDir?: string;
  readonly source?: "git" | "fs";
  readonly target?: GitTarget;
  readonly base?: GitTarget | false;
  readonly historyLimit?: number;
  readonly includeState?: boolean;
  readonly docExtensions?: readonly string[];
  readonly ignoreDirs?: readonly string[];
  readonly configUri?: string;
  readonly ledgerUri?: string;
  readonly whitelist?: boolean | WhitelistConfig;
  readonly includeMentions?: boolean;
  readonly excludeCodeTodoPrefixes?: readonly string[];
  readonly acyclicRels?: readonly string[];
  readonly checkBrokenLinks?: boolean;
  readonly checkBrokenStateLinks?: boolean;
  readonly closureMode?: ClosureMode | "auto";
}

const DEFAULT_M1_ACYCLIC_RELS = ["basis", "supersedes"] as const;

export function useM1Preset(host: ReactorHost, config: M1PresetConfig = {}): ReactorHost {
  const source = config.source ?? "git";
  const rootDir = config.rootDir ?? ".";
  const includeState = config.includeState !== false;
  const inputCommon = {
    rootDir,
    includeState,
    ...(config.configUri === undefined ? {} : { configUri: config.configUri }),
    ...(config.docExtensions === undefined ? {} : { docExtensions: config.docExtensions }),
    ...(config.ignoreDirs === undefined ? {} : { ignoreDirs: config.ignoreDirs }),
  };
  if (source === "fs") {
    host.use(fsInputPlugin, inputCommon);
  } else {
    const target = config.target ?? "worktree";
    const base =
      config.base === false ? undefined : config.base ?? (target === "worktree" ? { rev: "HEAD" } : undefined);
    host.use(gitInputPlugin, {
      ...inputCommon,
      target,
      ...(base === undefined ? {} : { base }),
      ...(config.historyLimit === undefined ? {} : { historyLimit: config.historyLimit }),
    });
  }
  host.use(docServicePlugin, config.configUri === undefined ? undefined : { configUri: config.configUri });
  if (config.whitelist !== false) {
    host.use(whitelistFilterPlugin, typeof config.whitelist === "object" ? config.whitelist : {});
  }
  host.use(
    extractRelationsPlugin,
    config.includeMentions === undefined ? undefined : { includeMentions: config.includeMentions },
  );
  host.use(
    extractCodeTodosPlugin,
    config.excludeCodeTodoPrefixes === undefined ? undefined : { excludePrefixes: config.excludeCodeTodoPrefixes },
  );
  host.use(graphServicePlugin, {
    acyclicRels: config.acyclicRels ?? DEFAULT_M1_ACYCLIC_RELS,
    checkBrokenLinks: config.checkBrokenLinks ?? true,
    checkBrokenStateLinks: config.checkBrokenStateLinks ?? includeState,
  });
  host.use(ledgerServicePlugin, config.ledgerUri === undefined ? undefined : { ledgerUri: config.ledgerUri });
  host.use(
    closureAnalyzerPlugin,
    config.closureMode === undefined || config.closureMode === "auto" ? undefined : { mode: config.closureMode },
  );
  host.use(m1RenderersPlugin, undefined);
  return host;
}
