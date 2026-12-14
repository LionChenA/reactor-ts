import type { Node } from "@reactor/core";
import { definePlugin } from "@reactor/core";

export interface WhitelistConfig {
  readonly mode?: "frontmatter" | "glob" | "either";
  readonly frontmatterKey?: string;
  readonly globs?: readonly string[];
  readonly keepStateNodes?: boolean;
  readonly excludeStatePrefixes?: readonly string[];
  readonly excludeStateUris?: readonly string[];
}

export function parseFrontmatter(content: string): Record<string, unknown> | null {
  if (!content.startsWith("---")) return null;
  const end = content.indexOf("\n---", 3);
  if (end < 0) return null;
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(content.slice(3, end));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) record[key] = value;
  return record;
}

export const whitelistFilterPlugin = definePlugin<WhitelistConfig>({
  name: "filter-whitelist",
  apply(ctx, config = {}) {
    const mode = config.mode ?? "frontmatter";
    const key = config.frontmatterKey ?? "reactor";
    const keepState = config.keepStateNodes !== false;
    const excludePrefixes = config.excludeStatePrefixes ?? [".reactor/"];
    const excludeUris = new Set(config.excludeStateUris ?? ["reactor.toml"]);
    const globs = (config.globs ?? []).map((pattern) => new Bun.Glob(pattern));
    const matchesGlobs = (uri: string): boolean => globs.some((glob) => glob.match(uri));
    const cleanup = ctx.stage.filter(async (nodes, input) => {
      const kept: Node[] = [];
      for (const node of nodes) {
        if (node.kind === "state") {
          const excluded = excludeUris.has(node.uri) || excludePrefixes.some((p) => node.uri.startsWith(p));
          if (keepState && !excluded) kept.push(node);
          continue;
        }
        const content = node.content ?? (await input.snapshot.readContent(node.uri));
        const frontmatter = content === undefined ? null : parseFrontmatter(content);
        const governed = frontmatter !== null && frontmatter[key] === true;
        const selected = mode === "frontmatter" ? governed : mode === "glob" ? matchesGlobs(node.uri) : governed || matchesGlobs(node.uri);
        if (selected) kept.push(node);
      }
      return kept;
    });
    ctx.effect(() => () => {
      cleanup();
    });
  },
});
