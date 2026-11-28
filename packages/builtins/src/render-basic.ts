import type { RunResult } from "@reactor/core";
import { definePlugin } from "@reactor/core";

function renderText(result: RunResult): string {
  const lines = [
    `nodes: ${result.nodes.length}`,
    `edges: ${result.edges.length}`,
    `diagnostics: ${result.diagnostics.length}`,
  ];
  for (const diagnostic of result.diagnostics) {
    const at = diagnostic.at.lineStart === undefined ? diagnostic.at.uri : `${diagnostic.at.uri}:${diagnostic.at.lineStart}`;
    lines.push(`[${diagnostic.level}] ${diagnostic.code} at ${at}: ${diagnostic.message}`);
  }
  return lines.join("\n");
}

export const basicRenderersPlugin = definePlugin({
  name: "render-basic",
  apply(ctx) {
    ctx.renderer.register("json", (result) => JSON.stringify(result, null, 2));
    ctx.renderer.register("text", renderText);
  },
});
