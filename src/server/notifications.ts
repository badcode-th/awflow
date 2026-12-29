import "server-only";
import type { Notice, Notices } from "@/lib/types";
import { newId } from "./auth";
import { sql, type Sql } from "./db";
import { enqueueNoticeMail } from "./mail";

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
  await q("update notifications set read_at=now() where kind=$1 and starts_with(ref,$2) and read_at is null and ($3::text is null or user_id=$3)", [kind, prefix, userId]);
}

const iso = (v: Date | string) => new Date(v).toISOString();
export async function notices(userId: string): Promise<Notices> {
  await sql("delete from notifications where user_id=$1 and read_at is not null and created_at < now() - interval '90 days'", [userId]);
  // ข้อความที่พักไว้จบได้หลายทาง (ส่ง ไม่ส่ง หมดอายุ ขั้นปิด) จึงตรวจจากสถานะจริงที่นี่ที่เดียว
  await sql(`update notifications n set read_at=now() where n.user_id=$1 and n.kind='held' and n.read_at is null
    and not exists (select 1 from deliveries d where d.id=n.ref and d.status='held') and not exists (select 1 from answers a where a.id=n.ref and a.status='held')`, [userId]);
  const rows = await sql<{ id: string; kind: NoticeKind; body: string; href: string; created_at: Date; read_at: Date | null }>("select id,kind,body,href,created_at,read_at from notifications where user_id=$1 order by created_at desc limit 50", [userId]);
  const [unread] = await sql<{ n: number }>("select count(*)::int as n from notifications where user_id=$1 and read_at is null", [userId]);
  return { unread: unread?.n ?? 0, items: rows.map((r) => ({ id: r.id, kind: r.kind as Notice["kind"], body: r.body, href: r.href, at: iso(r.created_at), readAt: r.read_at ? iso(r.read_at) : null })) };
}

export async function markNoticesRead(userId: string, ids?: string[]) {
  if (ids === undefined) await sql("update notifications set read_at=coalesce(read_at,now()) where user_id=$1", [userId]);
  else if (ids.length) await sql("update notifications set read_at=coalesce(read_at,now()) where user_id=$1 and id=any($2::text[])", [userId, ids]);
}
