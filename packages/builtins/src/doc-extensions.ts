export const DEFAULT_DOC_EXTENSIONS: readonly string[] = [".md"];

export interface WorkspaceInputOverrides {
  readonly docExtensions?: readonly string[];
  readonly ignoreDirs?: readonly string[];
}

export function parseWorkspaceInputToml(raw: string | undefined): WorkspaceInputOverrides {
  if (raw === undefined) return {};
  let parsed: unknown;
  try { parsed = Bun.TOML.parse(raw); } catch { return {}; }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  const rec = Object.fromEntries(Object.entries(parsed));
  if (rec["version"] !== undefined && rec["version"] !== 1) return {};
  const wsRaw = rec["workspace"];
  if (typeof wsRaw !== "object" || wsRaw === null || Array.isArray(wsRaw)) return {};
  const ws = Object.fromEntries(Object.entries(wsRaw));
  const strList = (v: unknown): readonly string[] | undefined =>
    Array.isArray(v) && v.every((x): x is string => typeof x === "string") ? v : undefined;
  const docExtensions = strList(ws["doc_extensions"]);
  const ignoreDirs = strList(ws["ignore_dirs"]);
  return {
    ...(docExtensions !== undefined ? { docExtensions } : {}),
    ...(ignoreDirs !== undefined ? { ignoreDirs } : {}),
  };
}

// ponytail: per-call suffix scan — a prebuilt Set only pays off past ~20 extensions, which no
// corpus here has; switch to a normalized Set in the adapter if that ever changes.
export function isDocUri(uri: string, docExtensions: readonly string[] | undefined): boolean {
  const extensions = docExtensions ?? DEFAULT_DOC_EXTENSIONS;
  const lower = uri.toLowerCase();
  return extensions.some((raw) => {
    const ext = raw.toLowerCase();
    return lower.endsWith(ext.startsWith(".") ? ext : `.${ext}`);
  });
}
