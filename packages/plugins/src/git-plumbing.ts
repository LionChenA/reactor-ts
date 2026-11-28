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
// demo corpus; exact `<oid> <type> <size>\n<size bytes>\n` byte parsing keeps multi-byte UTF-8
// and embedded \n intact. Records for missing objects throw (fail-fast, oids come from the index).
export async function readBlobsBatch(rootDir: string, oids: readonly string[]): Promise<Map<string, string>> {
  const blobs = new Map<string, string>();
  if (oids.length === 0) return blobs;
  const proc = Bun.spawn(["git", "cat-file", "--batch"], {
    cwd: rootDir,
    stdin: new TextEncoder().encode(`${oids.join("\n")}\n`),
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
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos < bytes.length) {
    const headerEnd = bytes.indexOf(0x0a, pos);
    const header = headerEnd < 0 ? "" : decoder.decode(bytes.subarray(pos, headerEnd));
    const [oid, type, sizeText] = header.split(" ");
    const size = Number(sizeText);
    if (headerEnd < 0 || oid === undefined || type !== "blob" || !Number.isSafeInteger(size) || size < 0 || headerEnd + 1 + size > bytes.length) {
      throw inputError(`git cat-file --batch returned no blob record: "${header}"`);
    }
    blobs.set(oid, decoder.decode(bytes.subarray(headerEnd + 1, headerEnd + 1 + size)));
    pos = headerEnd + 1 + size + 1;
  }
  return blobs;
}
