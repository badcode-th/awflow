import type { AuditItem, AuditPage, AuditTopic } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { retainAudit } from "@/server/audit";
import { handle, HttpError } from "@/server/http";
import { isoDate, pageQuery } from "@/server/page";

const topics = new Set<AuditTopic>(["login", "account", "member", "rule", "machine", "role", "webhook", "work", "token"]);
export const GET = handle(async (req): Promise<AuditPage> => {
  const user = await requireUser();
  if (!user.is_admin && !user.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const search = new URL(req.url).searchParams;
  const topic = search.get("topic");
  if (topic && !topics.has(topic as AuditTopic)) throw new HttpError(400, "หัวข้อไม่ถูกต้อง");
  const actor = search.get("actor");
  const from = isoDate(search.get("from")), to = isoDate(search.get("to"));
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
  const filter = where.length ? `where ${where.join(" and ")}` : "", { offset } = pageQuery(new URLSearchParams({ page: search.get("page") ?? "1", size: String(limit) }));
  return tx(async (q) => {
    await retainAudit(q, user);
    const rows = await q<AuditItem>(`select id,at::text as at,actor_id as "actorId",actor_name as actor,topic,action,target,project_id as "projectId",project_name as project,ip,detail
      from audit_log ${filter} order by id desc limit $${params.length + 1} offset $${params.length + 2}`, [...params, limit, offset]);
    const [count] = await q<{ n: number }>(`select count(*)::int as n from audit_log ${filter}`, params);
    const actors = await q<AuditPage["actors"][number]>(`select a.id,a.name,u.username from (select distinct on (actor_id) actor_id as id,actor_name as name from audit_log where actor_id is not null order by actor_id,id desc) a left join users u on u.id=a.id`);
    return { items: rows, total: count.n, next: rows.length === limit ? rows[rows.length - 1].id : null, actors: actors.toSorted((a, b) => a.name.localeCompare(b.name, "th")) };
  });
});
