import { ReactorInputError } from "./errors";
import type { Node, Snapshot } from "./types";

export function assertUniqueNodeUris(nodes: readonly Node[], label: string): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (seen.has(node.uri)) {
      throw new ReactorInputError(`${label}: duplicate node uri "${node.uri}"`, { uri: node.uri });
    }
    seen.add(node.uri);
  }
}

export function createMemorySnapshot(nodes: readonly Node[], meta?: Readonly<Record<string, unknown>>): Snapshot {
  assertUniqueNodeUris(nodes, "memory snapshot");
  const contentByUri = new Map<string, string>();
  for (const node of nodes) {
    if (node.content !== undefined) contentByUri.set(node.uri, node.content);
  }
  return {
    nodes: [...nodes],
    readContent: async (uri) => contentByUri.get(uri),
    ...(meta === undefined ? {} : { meta }),
  };
}
