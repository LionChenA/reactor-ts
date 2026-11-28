export const DEFAULT_DOC_EXTENSIONS: readonly string[] = [".md"];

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
