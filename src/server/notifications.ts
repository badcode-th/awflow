import "server-only";
import type { Notice, Notices } from "@/lib/types";
import { newId } from "./auth";
import { sql, type Sql } from "./db";
import { enqueueNoticeMail } from "./mail";
import { wordsLike, type PageQuery } from "./page";

export type NoticeKind = Notice["kind"] | "handover";
/** body เป็นข้อมูล (ชื่องาน ชื่อคน) หน้าเว็บเติมหัวเรื่องตาม kind เอง
 *  เรื่องที่รอทำแจ้งครั้งเดียวต่อฉบับ ส่วนผลการส่งแจ้งซ้ำได้เมื่อเกิดใหม่ */
export async function notify(q: Sql, userId: string, kind: NoticeKind, ref: string, body: string, href: string, projectId?: string) {
  const again = kind === "gate" || kind === "question" ? "do nothing" : "do update set body=$5,href=$6,read_at=null,created_at=now()";
  const [created] = await q<{ id: string }>(`insert into notifications (id,user_id,kind,ref,title,body,href) values ($1,$2,$3,$4,'',$5,$6) on conflict (user_id,kind,ref) ${again} returning id`,
    [newId(), userId, kind, ref, body, href]);
  if (created) await enqueueNoticeMail(q, created.id, userId, kind, body, href, ref, projectId);
}

/** เรื่องจบแล้ว ให้ถือว่าอ่านแล้ว ของทุกคนหรือเฉพาะคนที่ระบุ */
export async function readPrefix(q: Sql, kind: NoticeKind, prefix: string, userId: string | null = null) {
  // เตือนซ้ำของคนคนนั้นจบพร้อมเรื่องเดิม
  const also = kind === "gate" || kind === "question" ? "reminder" : kind;
  await q("update notifications set read_at=now() where kind in ($1,$4) and starts_with(ref,$2) and read_at is null and ($3::text is null or user_id=$3)", [kind, prefix, userId, also]);
}

const iso = (v: Date | string) => new Date(v).toISOString();
export const NOTICE_KINDS = ["gate", "question", "held", "failed", "changed", "delegated", "handover", "reminder", "overdue"] as const satisfies readonly NoticeKind[];
export interface NoticeFilter { unread?: boolean; kind?: string | null; project?: string | null; q?: string | null }
// แจ้งเตือนเก็บแค่ลิงก์กับรหัสอ้างอิง ชื่อขั้นและโปรเจกต์จึงหาจากเรื่องที่ลิงก์ไปถึง
const FROM = `from notifications n
  left join deliveries dl on n.kind in ('held','failed') and dl.id=n.ref
  left join answers an on n.kind in ('held','failed') and an.id=n.ref
  left join delegations dg on n.kind='delegated' and dg.id=n.ref
  left join gates g on g.id=coalesce(substring(n.href from '^/gates/([^/?#]+)'),dl.gate_id)
  left join questions x on x.id=coalesce(substring(n.href from '^/questions/([^/?#]+)'),an.question_id)
  left join works w on w.id=coalesce(g.work_id,x.work_id,substring(n.href from '^/works/([^/?#]+)'))
  left join projects p on p.id=coalesce(w.project_id,dg.project_id)`;
type Row = { id: string; kind: Notice["kind"]; body: string; href: string; created_at: Date; read_at: Date | null; stage: string | null; gate_kind: string | null; unit: string | null; type: string | null; asked_stage: string | null; project: string | null; closed: boolean };

export async function notices(userId: string, f: NoticeFilter = {}, page: PageQuery = { limit: 50, offset: 0 }): Promise<Notices> {
  await sql("delete from notifications where user_id=$1 and read_at is not null and created_at < now() - interval '90 days'", [userId]);
  // ข้อความที่พักไว้จบได้หลายทาง (ส่ง ไม่ส่ง หมดอายุ ขั้นปิด) จึงตรวจจากสถานะจริงที่นี่ที่เดียว
  await sql(`update notifications n set read_at=now() where n.user_id=$1 and n.kind='held' and n.read_at is null
    and not exists (select 1 from deliveries d where d.id=n.ref and d.status='held') and not exists (select 1 from answers a where a.id=n.ref and a.status='held')`, [userId]);
  await sql(`update notifications n set read_at=now() where n.user_id=$1 and n.kind in ('reminder','overdue') and n.read_at is null
    and not exists (select 1 from gates g where n.href='/gates/'||g.id and g.closed_at is null) and not exists (select 1 from questions x where n.href='/questions/'||x.id and x.closed_at is null)`, [userId]);
  const params: unknown[] = [userId], where = ["n.user_id=$1"];
  if (f.unread) where.push("n.read_at is null");
  if (f.kind) { params.push(f.kind); where.push(`n.kind=$${params.length}`); }
  if (f.project) { params.push(f.project); where.push(`p.id=$${params.length}`); }
  where.push(...wordsLike("concat_ws(' ',n.body,w.data->>'label',p.name)", f.q ?? null, params));
  const [count] = await sql<{ unread: number; all: number }>('select count(*) filter (where read_at is null)::int as unread,count(*)::int as "all" from notifications where user_id=$1', [userId]);
  const [found] = await sql<{ n: number }>(`select count(*)::int as n ${FROM} where ${where.join(" and ")}`, params);
  const rows = await sql<Row>(`select n.id,n.kind,n.body,n.href,n.created_at,n.read_at,g.stage,g.kind as gate_kind,g.unit,x.type,x.stage as asked_stage,p.name as project,coalesce(g.closed_at,x.closed_at) is not null as closed ${FROM}
    where ${where.join(" and ")} order by n.created_at desc,n.id limit $${params.length + 1} offset $${params.length + 2}`, [...params, page.limit, page.offset]);
  return { unread: count.unread, all: count.all, total: found.n, items: rows.map((r) => ({
    id: r.id, kind: r.kind, body: r.body, href: r.href, at: iso(r.created_at), readAt: r.read_at ? iso(r.read_at) : null, project: r.project, closed: r.closed,
    gate: r.stage && r.gate_kind ? { stage: r.stage, kind: r.gate_kind, unit: r.unit } : null, question: r.type ? { type: r.type, stage: r.asked_stage } : null,
  })) };
}

export async function markNoticesRead(userId: string, ids?: string[]) {
  if (ids === undefined) await sql("update notifications set read_at=coalesce(read_at,now()) where user_id=$1", [userId]);
  else if (ids.length) await sql("update notifications set read_at=coalesce(read_at,now()) where user_id=$1 and id=any($2::text[])", [userId, ids]);
}
