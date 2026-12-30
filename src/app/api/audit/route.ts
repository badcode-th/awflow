import type { AuditItem, AuditPage, AuditTopic } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { retainAudit } from "@/server/audit";
import { handle, HttpError } from "@/server/http";

const topics = new Set<AuditTopic>(["login", "account", "member", "rule", "machine", "role", "webhook", "work", "token"]);
const iso = (v: string | null) => {
  if (v === null) return null;
  const d = new Date(v);
  if (!v || Number.isNaN(d.getTime())) throw new HttpError(400, "วันที่ไม่ถูกต้อง");
  return d.toISOString();
};

export const GET = handle(async (req): Promise<AuditPage> => {
  const user = await requireUser();
  if (!user.is_admin && !user.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const search = new URL(req.url).searchParams;
  const topic = search.get("topic");
  if (topic && !topics.has(topic as AuditTopic)) throw new HttpError(400, "หัวข้อไม่ถูกต้อง");
  const actor = search.get("actor");
  const from = iso(search.get("from")), to = iso(search.get("to"));
  if (from && to && from >= to) throw new HttpError(400, "ช่วงเวลาไม่ถูกต้อง");
  const before = search.get("before");
  if (before !== null && (!/^\d+$/.test(before) || Number(before) < 1)) throw new HttpError(400, "ตัวเลื่อนไม่ถูกต้อง");
  const limitText = search.get("limit"), limit = limitText === null ? 50 : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, "จำนวนรายการไม่ถูกต้อง");
  const where: string[] = [], params: unknown[] = [];
  const add = (sqlText: string, value: unknown) => { params.push(value); where.push(`${sqlText}$${params.length}`); };
  if (topic) add("topic=", topic);
  if (actor) add("actor_id=", actor);
  if (from) add("at>=", from);
  if (to) add("at<", to);
  if (before) add("id<", Number(before));
  params.push(limit);
  return tx(async (q) => {
    await retainAudit(q, user);
    const rows = await q<AuditItem>(`select id,at::text as at,actor_id as "actorId",actor_name as actor,topic,action,target,project_id as "projectId",project_name as project,ip,detail
      from audit_log ${where.length ? `where ${where.join(" and ")}` : ""} order by id desc limit $${params.length}`, params);
    const actors = await q<AuditPage["actors"][number]>(`select a.id,a.name,u.username from (select distinct on (actor_id) actor_id as id,actor_name as name from audit_log where actor_id is not null order by actor_id,id desc) a left join users u on u.id=a.id`);
    return { items: rows, next: rows.length === limit ? rows[rows.length - 1].id : null, actors: actors.toSorted((a, b) => a.name.localeCompare(b.name, "th")) };
  });
});
