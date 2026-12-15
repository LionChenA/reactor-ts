export class ReactorConfigError extends Error {
  readonly exitCode = 2 as const;
  override name = "ReactorConfigError";
}

export interface DecodedContent {
  readonly isBinary: boolean;
  readonly text?: string;
  readonly digest: string;
}

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export function normLf(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export function sha256_16(input: string | Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(input).digest("hex").slice(0, 16);
}

export function decodeUtf8OrBinary(bytes: Uint8Array): DecodedContent {
  if (bytes.includes(0)) {
    return { isBinary: true, digest: sha256_16(bytes) };
  }
  try {
    const text = normLf(utf8Decoder.decode(bytes));
    return { isBinary: false, text, digest: sha256_16(text) };
  } catch (err) {
    if (err instanceof TypeError) {
      return { isBinary: true, digest: sha256_16(bytes) };
    }
    throw err;
  }
}

export function treeDigest16(
  entries: ReadonlyMap<string, string> | readonly (readonly [string, string])[],
): string {
  const pairs = [...entries];
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256_16(pairs.map(([uri, digest]) => `${uri}\u0000${digest}\n`).join(""));
}
