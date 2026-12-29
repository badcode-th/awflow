import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { RootFs, IntentDetail } from "../../reader/src/index";
import type { SnapshotCommit, SnapshotUnit } from "./protocol";
import { redact } from "./redact";

const execFile = promisify(execFileCallback);
const MAX_PATHS = 200;
const MAX_COMMITS = 20;
const MAX_OUTPUT = 1024 * 1024;
const MAX_MANIFEST = 1024 * 1024;
const CACHE_MS = 30_000;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;

export interface UnitManifestInput {
  unit: string;
  path: string;
  fingerprint: string;
  startedAt: string | null;
}

interface CachedCommits {
  checkedAt: number;
  signature: string;
  values: Map<string, { commits: SnapshotCommit[]; uncommitted: string[] }>;
}

const cache = new Map<string, CachedCommits>();

/** Only workspace-relative Git paths are allowed to become pathspecs. */
export function validGitPath(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.includes("\0") || value.startsWith(":")) return false;
  if (path.isAbsolute(value) || path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) return false;
  const parts = value.replaceAll("\\", "/").split("/");
  return !parts.includes("..");
}

// GIT_DIR และพวกเดียวกันอาจชี้ไป repo อื่น ส่วน lazy fetch ทำให้ partial clone ติดต่อเซิร์ฟเวอร์เอง
const gitEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" } as unknown as NodeJS.ProcessEnv;
const gitArgs = ["--literal-pathspecs", "--no-pager", "--no-lazy-fetch", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];

async function git(root: string, args: string[]): Promise<string> {
  const result = await execFile("git", [...gitArgs, ...args], {
    cwd: root,
    env: gitEnv,
    shell: false,
    timeout: 5_000,
    maxBuffer: MAX_OUTPUT,
    windowsHide: true,
    encoding: "utf8",
  });
  return result.stdout;
}

function dateOf(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function manifestPaths(raw: unknown): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const writes = (raw as { writes?: unknown }).writes;
  if (!Array.isArray(writes)) return [];
  const out: string[] = [];
  for (const write of writes) {
    if (!write || typeof write !== "object" || Array.isArray(write)) continue;
    const row = write as { path?: unknown; repo?: unknown };
    if (row.repo !== undefined && row.repo !== "") continue;
    if (!validGitPath(row.path)) continue;
    if (!out.includes(row.path)) out.push(row.path);
    if (out.length >= MAX_PATHS) break;
  }
  return out;
}

function parseLog(output: string): Array<{ sha: string; subject: string; author: string; at: string; files: string[] }> {
  const tokens = output.split("\0");
  const rows: Array<{ sha: string; subject: string; author: string; at: string; files: string[] }> = [];
  let i = 0;
  while (i + 3 < tokens.length && rows.length < MAX_COMMITS) {
    const sha = tokens[i++];
    if (!SHA.test(sha)) break;
    const author = tokens[i++], at = tokens[i++], subject = tokens[i++];
    const files: string[] = [];
    while (i < tokens.length) {
      const token = tokens[i++];
      if (SHA.test(token) && i + 2 < tokens.length) {
        i--;
        break;
      }
      const file = token.startsWith("\n") ? token.slice(1) : token;
      if (file && validGitPath(file) && !files.includes(file)) files.push(file);
    }
    rows.push({ sha, subject, author, at, files });
  }
  return rows;
}

function parseStatus(output: string): string[] {
  const out: string[] = [];
  const tokens = output.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const row = tokens[i];
    if (!row) continue;
    const status = row.slice(0, 2), file = row.slice(3);
    if (file && validGitPath(file) && !out.includes(file)) out.push(file);
    if ((status.startsWith("R") || status.startsWith("C")) && i + 1 < tokens.length) i++;
  }
  return out;
}

async function readGitSignal(root: string): Promise<string> {
  try {
    const dotGit = path.join(root, ".git");
    const dotGitStat = await stat(dotGit);
    let gitDir = dotGit;
    if (!dotGitStat.isDirectory()) {
      const text = await readFile(dotGit, "utf8");
      const match = /^gitdir:\s*(.+)\s*$/im.exec(text);
      if (!match) return "invalid";
      gitDir = path.resolve(root, match[1]);
    }
    const head = await readFile(path.join(gitDir, "HEAD"), "utf8");
    const ref = /^ref:\s*(\S+)\s*$/.exec(head)?.[1] ?? null;
    const refText = ref && validGitPath(ref) ? await readFile(path.join(gitDir, ref), "utf8").catch(() => "") : "";
    const packed = await readFile(path.join(gitDir, "packed-refs"), "utf8").catch(() => "");
    return createHash("sha256").update(`${head}\0${refText}\0${packed}`).digest("hex");
  } catch {
    return "missing";
  }
}

function copy(values: { commits: SnapshotCommit[]; uncommitted: string[] }) {
  return { commits: values.commits.map((commit) => ({ ...commit, files: [...commit.files] })), uncommitted: [...values.uncommitted] };
}

async function readUnit(root: string, input: UnitManifestInput): Promise<{ commits: SnapshotCommit[]; uncommitted: string[] }> {
  const paths = manifestPaths(JSON.parse(input.fingerprint));
  if (!paths.length || !dateOf(input.startedAt)) return { commits: [], uncommitted: [] };
  const pathArgs = ["--", ...paths];
  const since = `--since=${dateOf(input.startedAt)}`;
  const log = parseLog(await git(root, ["log", "--full-history", "--no-ext-diff", "--no-textconv", "--no-show-signature", since, `--max-count=${MAX_COMMITS}`, "--format=%H%x00%an%x00%aI%x00%s", "--name-only", "-z", ...pathArgs]));
  const commits = log.map((row) => ({
    sha: row.sha,
    subject: redact(row.subject).slice(0, 200),
    author: redact(row.author.split("@")[0]).slice(0, 200),
    at: dateOf(row.at)!,
    files: row.files,
  })).filter((row) => row.at);
  const status = parseStatus(await git(root, ["status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=all", "-z", ...pathArgs]));
  return { commits, uncommitted: status };
}

export async function collectCommits(root: string, manifests: UnitManifestInput[]): Promise<Map<string, { commits: SnapshotCommit[]; uncommitted: string[] }>> {
  const values = new Map<string, { commits: SnapshotCommit[]; uncommitted: string[] }>();
  const inputs = manifests.slice(0, MAX_PATHS);
  const signature = JSON.stringify({ git: await readGitSignal(root), manifests: inputs.map(({ unit, path: manifestPath, fingerprint, startedAt }) => ({ unit, path: manifestPath, fingerprint, startedAt })) });
  const old = cache.get(root);
  if (old && Date.now() - old.checkedAt < CACHE_MS && old.signature === signature) {
    for (const [unit, value] of old.values) values.set(unit, copy(value));
    return values;
  }
  try {
    for (const input of inputs) values.set(input.unit, await readUnit(root, input));
  } catch {
    values.clear();
  }
  cache.set(root, { checkedAt: Date.now(), signature, values: new Map([...values].map(([unit, value]) => [unit, copy(value)])) });
  return values;
}

const constructionPart = (value: string) => value.replaceAll("\\", "/").split("/").lastIndexOf("construction");

export async function addCommits(root: string, fs: RootFs, d: IntentDetail, units: SnapshotUnit[]): Promise<SnapshotUnit[]> {
  const manifests: UnitManifestInput[] = [];
  const startedAt = d.events.map((event) => event.timestamp).filter((at): at is string => Boolean(at)).sort()[0] ?? null;
  for (const unit of units) {
    const artifact = d.artifacts.find((item) => {
      if (item.name !== "source-manifest.json") return false;
      const parts = item.path.replaceAll("\\", "/").split("/");
      const at = constructionPart(item.path);
      return at >= 0 && parts[at + 1] === unit.name && parts[at + 2] === "code-generation" && parts.at(-1) === "source-manifest.json";
    });
    if (!artifact) continue;
    try {
      const { text } = await fs.readText(artifact.path, MAX_MANIFEST);
      JSON.parse(text);
      manifests.push({ unit: unit.name, path: artifact.path, fingerprint: text, startedAt });
    } catch {
      // A manifest being written or malformed is not allowed to stop sync.
    }
  }
  const found = await collectCommits(root, manifests);
  return units.map((unit) => ({ ...unit, ...(found.has(unit.name) ? copy(found.get(unit.name)!) : { commits: [], uncommitted: [] }) }));
}
