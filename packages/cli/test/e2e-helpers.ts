import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const CLI_ENTRY = join(import.meta.dir, "..", "src", "index.ts");
export const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

const dirs: string[] = [];

export interface CliRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type JsonObj = Record<string, unknown>;

export function trackTempDir(prefix = "reactor-cli-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

export function cleanupTempDirs(): void {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
}

export function makeFixture(files: Readonly<Record<string, string>>): string {
  const dir = trackTempDir();
  writeFiles(dir, files);
  return dir;
}

export async function gitRun(dir: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
  return out.trim();
}

export async function gitCommit(dir: string, message: string): Promise<string> {
  await gitRun(dir, ["add", "."]);
  await gitRun(dir, ["commit", "-m", message]);
  return gitRun(dir, ["rev-parse", "HEAD"]);
}

export async function makeGitFixture(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = makeFixture(files);
  await gitRun(dir, ["init"]);
  await gitRun(dir, ["config", "user.email", "test@reactor.local"]);
  await gitRun(dir, ["config", "user.name", "Reactor CLI Test"]);
  await gitCommit(dir, "fixture");
  return dir;
}

export async function runExe(
  cmd: readonly string[],
  env?: Readonly<Record<string, string>>,
): Promise<CliRun> {
  const proc = Bun.spawn([...cmd], {
    stdout: "pipe",
    stderr: "pipe",
    ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

export function runCli(args: readonly string[], env?: Readonly<Record<string, string>>): Promise<CliRun> {
  return runExe([process.execPath, CLI_ENTRY, ...args], env);
}

export function writeExecutable(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

export function asObj(value: unknown): JsonObj {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected JSON object");
  }
  const out: JsonObj = {};
  for (const [k, v] of Object.entries(value)) out[k] = v;
  return out;
}

export function parseJsonObj(raw: string): JsonObj {
  const parsed: unknown = JSON.parse(raw);
  return asObj(parsed);
}

export function objArray(value: unknown): JsonObj[] {
  if (!Array.isArray(value)) throw new Error("expected JSON array");
  return value.map(asObj);
}
