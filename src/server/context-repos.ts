import "server-only";
import { MAX_CONTEXT_REPOS, urlParts, validBranch, validNote, validRepoName, validRepoUrl, type ContextRepo } from "../../packages/connector/src/context-list";
import { webBase } from "../../packages/connector/src/repos";
import type { ContextRepoItem } from "@/lib/context-repos";
import { audit } from "./audit";
import type { User } from "./auth";
import { json, sql, tx } from "./db";
import { HttpError } from "./http";

export async function contextRepos(projectId: string): Promise<ContextRepoItem[]> {
  const [p] = await sql<{ context_repos: ContextRepo[] }>("select context_repos from projects where id=$1", [projectId]);
  return (p?.context_repos ?? []).map((r) => ({ ...r, web: webBase(r.url) }));
}

/** คำอธิบายเป็นข้อความที่คนอื่นพิมพ์ ส่งให้เฉพาะเครื่องที่เจ้าของรับทุกอย่าง */
export async function machineContext(machineId: string): Promise<ContextRepo[]> {
  const [m] = await sql<{ accepts: string; context_repos: ContextRepo[] }>("select m.accepts,p.context_repos from machines m join projects p on p.id=m.project_id where m.id=$1", [machineId]);
  return (m?.context_repos ?? []).map((r) => ({ name: r.name, url: r.url, branch: r.branch, note: m.accepts === "all" ? r.note : null }));
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const address = (url: string) => (webBase(url) ?? url).toLowerCase();

/** ชื่อโฟลเดอร์มาจากที่อยู่ ถ้าซ้ำให้เติมชื่อกลุ่ม เช่น shop-web */
function nameFor(url: string, taken: string[]) {
  const parts = urlParts(url), free = (n: string) => validRepoName(n) && !taken.some((x) => same(x, n));
  for (let i = 1; i <= parts.length; i++) { const n = parts.slice(-i).join("-").replace(/^[^a-z0-9_]+/i, ""); if (free(n)) return n; }
  for (let i = 2; i <= MAX_CONTEXT_REPOS + 1; i++) { const n = `${parts.at(-1)}-${i}`; if (free(n)) return n; }
  throw new HttpError(400, "ที่อยู่ repo ไม่ถูกต้อง ใช้ https:// หรือ ssh และห้ามมีรหัสผ่านหรือ token");
}

function clean(value: unknown) {
  const v = (value ?? {}) as Record<string, unknown>, str = (x: unknown) => (typeof x === "string" ? x.trim() : x ?? "");
  const url = str(v.url), branch = str(v.branch) || null, note = str(v.note) || null;
  if (!validRepoUrl(url)) throw new HttpError(400, "ที่อยู่ repo ไม่ถูกต้อง ใช้ https:// หรือ ssh และห้ามมีรหัสผ่านหรือ token");
  if (branch !== null && !validBranch(branch)) throw new HttpError(400, "ชื่อ branch ไม่ถูกต้อง");
  if (note !== null && !validNote(note)) throw new HttpError(400, "คำอธิบายต้องเป็นบรรทัดเดียว ไม่เกิน 200 ตัวอักษร");
  return { url, branch, note };
}

/** name ว่างคือเพิ่ม repo ว่างคือลบ ชื่อเดิมคงไว้เมื่อแก้ โฟลเดอร์บนเครื่องจะได้ไม่ย้าย */
export async function changeContextRepo(user: User, projectId: string, name: unknown, repo: unknown) {
  const next = repo === null ? null : clean(repo);
  if (name !== null && typeof name !== "string" || name === null && !next) throw new HttpError(400, "ไม่พบ repo นี้ในรายการ");
  return tx(async (q) => {
    const [p] = await q<{ name: string; context_repos: ContextRepo[] }>("select name,context_repos from projects where id=$1 for update", [projectId]);
    if (!p) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    const [actor] = await q("select 1 from members m join users u on u.id=m.user_id where m.project_id=$1 and m.user_id=$2 and m.is_admin and u.disabled_at is null", [projectId, user.id]);
    if (!actor) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    const list = p.context_repos, old = name === null ? null : list.find((r) => r.name === name);
    if (name !== null && !old) throw new HttpError(404, "ไม่พบ repo นี้ในรายการ");
    if (next && list.some((r) => r !== old && address(r.url) === address(next.url) && r.branch === next.branch)) throw new HttpError(409, "มี repo นี้อยู่แล้ว");
    if (!old && list.length >= MAX_CONTEXT_REPOS) throw new HttpError(409, "เพิ่ม repo อ้างอิงได้ไม่เกิน 30 รายการ");
    const row = next && { name: old?.name ?? nameFor(next.url, list.map((r) => r.name)), ...next };
    const after = old ? list.flatMap((r) => (r === old ? (row ? [row] : []) : [r])) : [...list, row!];
    if (json(after) === json(list)) return { ok: true };
    await q("update projects set context_repos=$2::jsonb where id=$1", [projectId, json(after)]);
    const show = (r: ContextRepo | null | undefined) => (r ? { url: r.url, branch: r.branch, note: r.note } : {});
    await audit(q, { action: row ? "context_repo_saved" : "context_repo_removed", topic: "machine", actorId: user.id, actorName: user.name, target: (row ?? old)!.name, projectId, projectName: p.name, detail: { before: show(old), after: row ? show(row) : { url: null } } });
    return { ok: true };
  });
}
