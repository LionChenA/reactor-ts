import { definePlugin, type Edge } from "@reactor/core";
import { normLf } from "./digest";

export interface ExtractCodeTodosConfig {
  readonly excludePrefixes?: readonly string[];
}

const CODE_TODO_RE = /(?:\/\/|#|\/\*+|\*|--)\s*TODO\(\s*([^)#\s]+?)(?:#\^([a-zA-Z0-9][a-zA-Z0-9-_]*))?\s*\)/g;
const DEFAULT_EXCLUDES: readonly string[] = [".reactor/"];

export const extractCodeTodosPlugin = definePlugin<ExtractCodeTodosConfig | undefined>({
  name: "extract-code-todos",
  inject: ["doc"],
  apply(ctx, config) {
    const excludes = config?.excludePrefixes ?? DEFAULT_EXCLUDES;
    let active = true;
    ctx.effect(() => () => {
      active = false;
    });

    ctx.stage.extract(async (nodes, input) => {
      if (!active) return [];
      const cfg = await ctx.doc.loadConfig(input.snapshot);
      const edges: Edge[] = [];

      for (const node of nodes) {
        if (node.kind !== "state") continue;
        if (node.uri === "reactor.toml" || excludes.some((p) => node.uri.startsWith(p))) continue;

        const content = await input.snapshot.readContent(node.uri);
        if (content === undefined) continue;

        const lines = normLf(content).split("\n");
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i] ?? "";
          CODE_TODO_RE.lastIndex = 0;
          for (let match = CODE_TODO_RE.exec(line); match !== null; match = CODE_TODO_RE.exec(line)) {
            const rawDocPath = match[1];
            if (rawDocPath === undefined) continue;
            const slug = match[2];
            const rawTarget = slug !== undefined ? `${rawDocPath}#^${slug}` : rawDocPath;
            const resolved = ctx.doc.resolveDocTarget(node.uri, rawTarget, nodes, cfg);
            const lineNo = i + 1;
            edges.push({
              kind: "doc-state",
              rel: "plans",
              from: {
                uri: resolved.location.uri,
                ...(slug !== undefined ? { anchor: `^${slug}` } : {}),
              },
              to: { uri: node.uri, lineStart: lineNo, lineEnd: lineNo },
              meta: { origin: "code-todo", rawTarget },
            });
          }
        }
      }

      return edges;
    });
  },
});
