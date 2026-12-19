import { ReactorInputError } from "@reactor/core";

export interface GitRun {
  readonly ok: boolean;
  readonly text: string;
  readonly error: string;
}

export async function runGit(rootDir: string, args: readonly string[]): Promise<GitRun> {
  const proc = Bun.spawn(["git", ...args], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
  const [text, error, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, text, error };
}

export function inputError(message: string, uri?: string): ReactorInputError {
  return new ReactorInputError(
    `git input adapter: ${message}`,
    uri === undefined ? { adapter: "git" } : { adapter: "git", uri },
  );
}

// ponytail: ONE `git cat-file --batch` subprocess for N oids — 52 serial spawns cost 1.78s on the
// demo corpus; exact `<oid> <type> <size>\n<size bytes>\n` byte parsing keeps raw binary frames
// intact without lossy UTF-8 replacement. Missing OID records (`<oid> missing\n`) are skipped.
export async function readBlobBytesBatch(rootDir: string, oids: readonly string[]): Promise<Map<string, Uint8Array>> {
  const blobs = new Map<string, Uint8Array>();
  const unique = [...new Set(oids)];
  if (unique.length === 0) return blobs;
  const proc = Bun.spawn(["git", "cat-file", "--batch"], {
    cwd: rootDir,
    stdin: new TextEncoder().encode(`${unique.join("\n")}\n`),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [raw, error, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw inputError(`git cat-file --batch failed: ${error.trim()}`);
  const bytes = new Uint8Array(raw);
  const headerDecoder = new TextDecoder();
  let pos = 0;
  while (pos < bytes.length) {
    const headerEnd = bytes.indexOf(0x0a, pos);
    if (headerEnd < 0) throw inputError("git cat-file --batch returned truncated header");
    const header = headerDecoder.decode(bytes.subarray(pos, headerEnd));
    const parts = header.split(" ");
    if (parts.length === 2 && parts[1] === "missing") {
      pos = headerEnd + 1;
      continue;
    }
    const [oid, type, sizeText] = parts;
    const size = Number(sizeText);
    const bodyStart = headerEnd + 1;
    if (parts.length !== 3 || oid === undefined || type !== "blob" || !Number.isSafeInteger(size) || size < 0 || bodyStart + size > bytes.length) {
      throw inputError(`git cat-file --batch returned no blob record: "${header}"`);
    }
    blobs.set(oid, bytes.slice(bodyStart, bodyStart + size));
    pos = bodyStart + size + 1;
  }
  return blobs;
}

export async function readBlobsBatch(rootDir: string, oids: readonly string[]): Promise<Map<string, string>> {
  const raw = await readBlobBytesBatch(rootDir, oids);
  const decoder = new TextDecoder();
  const blobs = new Map<string, string>();
  for (const [oid, bytes] of raw) blobs.set(oid, decoder.decode(bytes));
  return blobs;
}
