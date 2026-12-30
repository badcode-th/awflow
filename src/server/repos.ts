import "server-only";
import type { SnapshotPush, SnapshotRepo, SnapshotRequest } from "../../packages/connector/src/protocol";
import { redact } from "../../packages/connector/src/redact";
import { branchUrl, commitUrl, findRequestUrl, requestUrl, type RepoWeb } from "@/lib/git-links";
import type { RepoItem, WorkPush, WorkRequest } from "@/lib/types";
import { json, sql, type Sql } from "./db";

const SHA = /^[0-9a-f]{7,64}$/i, NONE: RepoWeb = { web: null, host: null };
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max && !/[\0-\x1f]/.test(v) ? redact(v) : null);
const branchName = (v: unknown) => { const b = text(v, 250); return b && !/[\s~^:?*[\\]|\.\.|^[-/]/.test(b) ? b : null; };
const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const rows = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : []);
/** ค่าจากเครื่องกลายเป็นลิงก์ให้คนกด จึงรับเฉพาะ http(s) ที่ไม่มีชื่อผู้ใช้หรือรหัสผ่าน */
const webOf = (v: unknown) => (typeof v === "string" && v.length <= 500 && /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?(\/[\w.~-]+){2,}$/i.test(v) ? v : null);

export function cleanRepos(value: unknown): SnapshotRepo[] {
  return rows(value, 100).flatMap((r) => {
    const name = text(r.name, 200);
    if (!name) return [];
    const web = webOf(r.web);
    return [{ name, path: text(r.path, 500) ?? name, docs: r.docs === true, code: r.code === true, state: r.state === "missing" || r.state === "no-git" ? r.state : "ok", web, host: web && (r.host === "github" || r.host === "gitlab") ? r.host : null, branch: branchName(r.branch) }];
  });
}

/** ตัวเชื่อมรุ่นเก่าไม่ส่งรายการนี้ */
export async function saveRepos(q: Sql, machineId: string, value: unknown) {
  if (!Array.isArray(value)) return;
  await q("update machines set repos=$2::jsonb where id=$1 and repos is distinct from $2::jsonb", [machineId, json(cleanRepos(value))]);
}

/** repo ของแต่ละโปรเจกต์ รวมจากทุกเครื่องที่ยังเชื่อมอยู่ null คือยังไม่มีเครื่องไหนส่งมา */
export async function reposOf(projectIds: string[]): Promise<Map<string, RepoItem[]>> {
  const out = new Map<string, RepoItem[]>();
  if (!projectIds.length) return out;
  const machines = await sql<{ project_id: string; repos: unknown }>("select project_id,repos from machines where project_id=any($1::text[]) and repos is not null and revoked_at is null order by last_seen_at is null,created_at,id", [projectIds]);
  for (const m of machines) {
    const all = out.get(m.project_id) ?? [];
    for (const r of cleanRepos(m.repos)) {
      const old = all.find((x) => (x.web && r.web ? x.web.toLowerCase() === r.web.toLowerCase() : x.name === r.name));
      if (!old) { all.push({ ...r }); continue; }
      old.docs ||= r.docs; old.code ||= r.code; old.web ??= r.web; old.host ??= r.host;
      if (old.state !== "ok" && r.state === "ok") { old.state = "ok"; old.branch = r.branch; old.path = r.path; }
    }
    out.set(m.project_id, all);
  }
  for (const all of out.values()) all.sort((a, b) => Number(b.docs) - Number(a.docs) || a.name.localeCompare(b.name));
  return out;
}

/** repo ตามชื่อบนเครื่องที่ส่งงานนี้มา */
export async function machineRepos(machineId: string | null): Promise<Map<string, RepoWeb>> {
  const [m] = machineId ? await sql<{ repos: unknown }>("select repos from machines where id=$1", [machineId]) : [];
  return new Map(cleanRepos(m?.repos).map((r) => [r.name, r]));
}

export function workGit(data: { pushes?: SnapshotPush[]; requests?: SnapshotRequest[] }, repos: Map<string, RepoWeb>): { pushes: WorkPush[] | null; requests: WorkRequest[] } {
  const pushes = rows(data.pushes, 100).flatMap((p): WorkPush[] => {
    const repo = text(p.repo, 200), branch = branchName(p.branch);
    if (!repo || !branch) return [];
    const at = repos.get(repo) ?? NONE;
    return [{ repo, repoUrl: at.web, host: at.host, branch, url: branchUrl(at, branch), findUrl: findRequestUrl(at, branch), at: date(p.at), source: p.source === "chat" || p.source === "aidlc" ? p.source : "git", merged: p.merged === true,
      commits: rows(p.commits, 20).flatMap((c) => (typeof c.sha === "string" && SHA.test(c.sha) && date(c.at) ? [{ sha: c.sha, subject: redact(String(c.subject ?? "")).slice(0, 200), author: String(c.author ?? "").split("@")[0].slice(0, 200), at: date(c.at)!, url: commitUrl(at, c.sha) }] : [])) }];
  });
  const requests = rows(data.requests, 100).flatMap((r): WorkRequest[] => {
    const repo = text(r.repo, 200), n = r.number;
    if (!repo || typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) return [];
    const at = repos.get(repo) ?? NONE;
    return [{ repo, host: at.host, number: n, branch: branchName(r.branch), merged: r.merged === true, url: requestUrl(at, n) }];
  });
  return { pushes: Array.isArray(data.pushes) ? pushes : null, requests };
}
/** ลิงก์ได้เฉพาะ commit ที่อยู่บน remote แล้ว นอกนั้นเปิดไปจะไม่พบหน้า */
export const commitLink = (c: { sha: string; repo?: string; pushed?: boolean }, repos: Map<string, RepoWeb>) => (c.pushed && c.repo ? commitUrl(repos.get(c.repo) ?? NONE, c.sha) : null);
