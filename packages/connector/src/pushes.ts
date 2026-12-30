/** branch, commit และ MR หรือ PR ของงานหนึ่ง ใช้เฉพาะสิ่งที่อยู่บนเครื่อง ไม่ถาม GitLab หรือ GitHub */
import type { IntentDetail } from "../../reader/src/index";
import type { SnapshotPush, SnapshotRequest, SnapshotUnit } from "./protocol";
import { chatGit, type ChatGit } from "./chat-git";
import { tryGit } from "./git";
import { redact } from "./redact";
import { webBase, type LocalRepo } from "./repos";

const MAX_PUSHES = 100, MAX_COMMITS = 20, CACHE_MS = 30_000;
type Commit = SnapshotPush["commits"][number];
interface Merge { number: number; branch: string | null }

const FORMAT = "--format=%H%x00%an%x00%aI%x00%s%x00%b%x1e";
async function log(dir: string, args: string[]): Promise<(Commit & { body: string })[]> {
  const out = await tryGit(dir, ["log", "--no-show-signature", FORMAT, ...args, "--"]);
  return out.split("\x1e").map((x) => x.trim().split("\0")).filter((x) => x.length >= 5 && !Number.isNaN(Date.parse(x[2]))).map(([sha, author, at, subject, body]) => ({ sha, author: redact(author.split("@")[0]).slice(0, 200), at: new Date(at).toISOString(), subject: redact(subject).slice(0, 200), body }));
}
const plain = ({ sha, subject, author, at }: Commit): Commit => ({ sha, subject, author, at });

/** เลข MR หรือ PR จากข้อความ commit ที่ GitLab และ GitHub เขียนให้ตอน merge */
export function mergeOf(repo: Pick<LocalRepo, "web" | "host">, subject: string, body: string): Merge | null {
  if (repo.host === "github") {
    const pr = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(subject), squash = / \(#(\d+)\)$/.exec(subject);
    return pr ? { number: Number(pr[1]), branch: pr[2] } : squash ? { number: Number(squash[1]), branch: null } : null;
  }
  const mr = /^See merge request (\S*?)!(\d+)\s*$/m.exec(body);
  // MR ของ repo อื่นถูกอ้างในข้อความได้ จึงต้องเป็นชื่อของ repo นี้
  if (!mr || (mr[1] && !repo.web?.toLowerCase().endsWith(`/${mr[1].toLowerCase()}`))) return null;
  return { number: Number(mr[2]), branch: /^Merge branch '(.+?)' into /.exec(subject)?.[1] ?? null };
}

const cache = new Map<string, { at: number; key: string; value: { pushes: SnapshotPush[]; requests: SnapshotRequest[] } }>();

export async function collectPushes(root: string, d: IntentDetail, units: SnapshotUnit[], repos: LocalRepo[], sessions: string[]) {
  const chats = await Promise.all(sessions.map(chatGit)), chat: ChatGit = { pushes: chats.flatMap((c) => c.pushes), requests: chats.flatMap((c) => c.requests) };
  const told = d.events.filter((e) => e.type === "UNIT_PUSHED" && !e.withdrawn).map((e) => ({ at: e.timestamp, ...Object.fromEntries(e.fields) as { Branch?: string; Repos?: string } }));
  const id = `${root}\0${d.space}/${d.dirName}`, old = cache.get(id);
  const key = JSON.stringify([repos.map((r) => [r.name, r.dir, r.web, r.host, r.main]), units.map((u) => u.commits.map((c) => [c.sha, c.pushed])), told, chat]);
  if (old && old.key === key && Date.now() - old.at < CACHE_MS) return old.value;
  const started = d.events.map((e) => e.timestamp).filter((x): x is string => Boolean(x)).sort()[0] ?? null;
  const pushes: SnapshotPush[] = [], requests: SnapshotRequest[] = [];
  for (const repo of repos) {
    if (repo.state !== "ok" || !repo.remote) continue;
    const r = await repoPushes(repo as LocalRepo & { remote: string }, started, chat, told, units);
    pushes.push(...r.pushes); requests.push(...r.requests);
  }
  const value = { pushes: pushes.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, MAX_PUSHES), requests: requests.sort((a, b) => Number(a.merged) - Number(b.merged) || b.number - a.number).slice(0, MAX_PUSHES) };
  cache.set(id, { at: Date.now(), key, value });
  return value;
}

async function repoPushes(repo: LocalRepo & { remote: string }, started: string | null, chat: ChatGit, told: { at: string | null; Branch?: string; Repos?: string }[], units: SnapshotUnit[]) {
  const { dir, remote, main } = repo, prefix = `refs/remotes/${remote}/`;
  const found = new Map<string, SnapshotPush>(), requests = new Map<number, SnapshotRequest>();
  const branch = (name: string, source: SnapshotPush["source"], at: string | null, sha: string | null) => {
    const old = found.get(name);
    if (!old) found.set(name, { repo: repo.name, branch: name, sha, at, source, merged: false, commits: [] });
    else { if ((at ?? "") > (old.at ?? "")) old.at = at; old.sha = sha ?? old.sha; }
    return found.get(name)!;
  };
  const addCommits = (p: SnapshotPush, xs: Commit[]) => { p.commits = [...new Map([...p.commits, ...xs.map(plain)].map((c) => [c.sha, c])).values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_COMMITS); };
  const request = (number: number, name: string | null, merged: boolean) => {
    const old = requests.get(number);
    requests.set(number, { repo: repo.name, number, branch: old?.branch ?? name, merged: merged || Boolean(old?.merged) });
  };

  for (const p of chat.pushes) {
    if (!repo.web || webBase(p.to)?.toLowerCase() !== repo.web.toLowerCase()) continue;
    const b = branch(p.branch, "chat", p.at, p.sha);
    if (p.from && p.sha) addCommits(b, await log(dir, [`--max-count=${MAX_COMMITS}`, "--no-merges", `${p.from}..${p.sha}`]));
  }
  for (const e of told) for (const part of (e.Repos ?? "").split(",")) {
    const m = /^\s*(.+)@([0-9a-f]{7,64})\s*$/.exec(part);
    if (m && e.Branch && (m[1] === "." ? repo.root : m[1] === repo.name)) branch(e.Branch, "aidlc", e.at, m[2]);
  }
  const mine = units.map((u) => u.commits.filter((c) => c.repo === repo.name)), merges: Merge[] = [];
  const upstream = main ? `${prefix}${main}` : null;
  for (const commits of mine) {
    // merge commit ไม่มีรายชื่อไฟล์ และไม่ใช่งานของ Unit เอง
    const pushed = commits.filter((c) => c.pushed && c.files.length), last = pushed[0];
    if (!last) continue;
    const inMain = upstream ? await tryGit(dir, ["merge-base", last.sha, upstream]) === last.sha : false;
    // merge แล้ว branch ใหม่ทุกอันมี commit นี้ จึงนับแค่ branch หลัก
    const names = inMain ? [main!] : (await tryGit(dir, ["for-each-ref", "--count=6", "--format=%(refname)", `--contains=${last.sha}`, prefix])).split("\n").map((x) => x.slice(prefix.length)).filter((x) => x && x !== "HEAD").slice(0, 5);
    for (const name of names) addCommits(branch(name, "git", last.at, null), pushed);
    if (inMain) {
      // merge ที่เก่าสุดที่มี commit นี้ คือตอนที่งานเข้า branch หลัก
      const via = (await log(dir, ["--merges", "--ancestry-path", "--max-count=500", `${last.sha}..${upstream}`])).map((c) => mergeOf(repo, c.subject, c.body)).filter((x) => x !== null).at(-1);
      if (via) request(via.number, via.branch, true);
      for (const c of pushed) { const squash = mergeOf(repo, c.subject, ""); if (squash) request(squash.number, null, true); }
    }
  }
  const web = repo.web?.toLowerCase();
  for (const r of chat.requests) if (web && (r.url.toLowerCase() === `${web}/-/merge_requests/${r.number}` || r.url.toLowerCase() === `${web}/pull/${r.number}`)) request(r.number, r.branch, false);

  if (upstream && (found.size || requests.size)) {
    for (const c of await log(dir, ["--max-count=500", ...(started ? [`--since=${started}`] : []), upstream])) { const m = mergeOf(repo, c.subject, c.body); if (m) merges.push(m); }
    for (const m of merges) if (requests.has(m.number) || (m.branch && m.branch !== main && found.has(m.branch))) request(m.number, m.branch, true);
  }
  for (const p of found.values()) {
    const tip = await tryGit(dir, ["rev-parse", "-q", "--verify", `${prefix}${p.branch}`]);
    p.sha = tip || p.sha;
    if (p.sha && p.sha.length < 40) p.sha = (await tryGit(dir, ["rev-parse", "-q", "--verify", `${p.sha}^{commit}`])) || p.sha;
    // push ตรงเข้า branch หลัก ไม่มีอะไรต้อง merge ต่อ
    if (p.branch === main) p.merged = true;
    else if (p.sha && upstream) {
      p.merged = [...requests.values()].some((r) => r.merged && r.branch === p.branch) || await tryGit(dir, ["merge-base", p.sha, upstream]) === p.sha;
      if (!p.merged) addCommits(p, await log(dir, [`--max-count=${MAX_COMMITS}`, "--no-merges", p.sha, `^${upstream}`]));
    }
    p.at ??= p.commits[0]?.at ?? null;
  }
  return { pushes: [...found.values()], requests: [...requests.values()] };
}
