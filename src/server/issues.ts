import "server-only";
import { redact } from "../../packages/connector/src/redact";
import type { IssueItem, IssueList, IssueStatus } from "@/lib/types";
import { audit } from "./audit";
import { newId, newToken, requireProjectAdmin, seesAll, sha256, type User } from "./auth";
import { sql, tx } from "./db";
import { HttpError, text } from "./http";
import { enqueueWebhook } from "./webhooks";

/** กันระบบเฝ้าที่ส่งหัวข้อไม่ซ้ำกันรัวๆ จนคิวใช้ไม่ได้ */
const MAX_NEW = 200;
/** อัตโนมัติได้กี่งานต่อ 24 ชั่วโมง */
const AUTO_PER_DAY = 3;
const optional = (v: unknown, max: number) => (typeof v === "string" ? redact(v.trim()).slice(0, max) : "");

/** รับปัญหาจากระบบเฝ้าข้างนอก เปิดรายการให้คนคัดกรองเท่านั้น ไม่ส่งอะไรให้ agent */
export async function intake(token: string | undefined, b: Record<string, unknown>) {
  const [project] = token ? await sql<{ id: string }>("select id from projects where intake_hash=$1 and not demo", [sha256(token)]) : [];
  if (!project) throw new HttpError(401, "รหัสรับปัญหาใช้ไม่ได้");
  const title = redact(text(b.title, "หัวข้อ", 500)).slice(0, 200);
  const fingerprint = sha256(optional(b.key, 500) || title.toLowerCase());
  return tx(async (q) => {
    await q("select 1 from projects where id=$1 for update", [project.id]);
    const [old] = await q<{ id: string; status: IssueStatus; count: number }>("select id,status,count from issues where project_id=$1 and fingerprint=$2", [project.id, fingerprint]);
    if (!old || old.status === "closed") {
      const [{ n }] = await q<{ n: number }>("select count(*)::int as n from issues where project_id=$1 and status='new'", [project.id]);
      if (n >= MAX_NEW) throw new HttpError(429, "มีปัญหารอคัดกรองมากเกินไป คัดกรองก่อน");
    }
    let id = old?.id;
    if (!id) {
      id = newId();
      await q("insert into issues (id,project_id,fingerprint,title,detail,source) values ($1,$2,$3,$4,$5,$6)", [id, project.id, fingerprint, title, optional(b.detail, 4000), optional(b.source, 80)]);
    } else {
      // ปิดแล้วแต่ยังเกิด คือแก้ไม่หาย เปิดให้คัดกรองใหม่
      await q(`update issues set count=count+1, last_at=now(), detail=case when $2='' then detail else $2 end,
        status=case when status='closed' then 'new' else status end where id=$1`, [id, optional(b.detail, 4000)]);
    }
    if (!old || old.status === "closed") await enqueueWebhook(q, project.id, "issue.opened", { work: title, stage: null, unit: null, href: "/issues" });
    const [now] = await q<{ status: IssueStatus; count: number }>("select status,count from issues where id=$1", [id]);
    return { id, status: now.status, count: now.count };
  });
}

export async function listIssues(user: User, projectId: string | null): Promise<IssueList> {
  const seen = seesAll(user) ? "true" : "me.user_id is not null";
  const rows = await sql<Omit<IssueItem, "firstAt" | "lastAt"> & { firstAt: Date; lastAt: Date }>(`select i.id,i.project_id as "projectId",p.name as project,i.title,i.detail,i.source,i.status,i.count,
      i.first_at as "firstAt",i.last_at as "lastAt",i.handled_by as "handledBy",i.auto_note as "autoNote",
      coalesce(me.is_admin or jsonb_array_length(me.roles) > 0, false) as "canTriage"
    from issues i join projects p on p.id=i.project_id left join members me on me.project_id=p.id and me.user_id=$1
    where ${seen} and ($2::text is null or p.id=$2)
    order by array_position(array['new','accepted','closed','dismissed'], i.status), i.last_at desc limit 100`, [user.id, projectId]);
  const intake = await sql<IssueList["intake"][number]>(`select p.id as "projectId",p.name as project,p.intake_hash is not null as "on",p.autofix
    from projects p join members me on me.project_id=p.id and me.user_id=$1 and me.is_admin where not p.demo and ($2::text is null or p.id=$2) order by p.name`, [user.id, projectId]);
  return { items: rows.map((r) => ({ ...r, firstAt: r.firstAt.toISOString(), lastAt: r.lastAt.toISOString() })), intake };
}

const FROM: Record<string, { to: IssueStatus; from: IssueStatus[] }> = {
  accept: { to: "accepted", from: ["new"] }, dismiss: { to: "dismissed", from: ["new", "accepted"] },
  close: { to: "closed", from: ["accepted"] }, reopen: { to: "new", from: ["closed", "dismissed"] },
};
export async function triage(id: string, user: User, action: unknown) {
  const move = typeof action === "string" && Object.hasOwn(FROM, action) ? FROM[action] : null;
  if (!move) throw new HttpError(400, "สถานะไม่ถูกต้อง");
  await tx(async (q) => {
    const [row] = await q<{ status: IssueStatus; title: string; project_id: string; project: string; member: boolean; allowed: boolean }>(`select i.status,i.title,i.project_id,p.name as project,me.user_id is not null as member,
        coalesce(me.is_admin or jsonb_array_length(me.roles) > 0, false) as allowed
      from issues i join projects p on p.id=i.project_id left join members me on me.project_id=p.id and me.user_id=$2 where i.id=$1 for update of i`, [id, user.id]);
    if (!row || (!row.member && !seesAll(user))) throw new HttpError(404, "ไม่พบรายการนี้");
    if (!row.allowed) throw new HttpError(403, "ต้องมีบทบาทในโปรเจกต์จึงคัดกรองได้");
    if (!move.from.includes(row.status)) throw new HttpError(409, "มีคนจัดการรายการนี้ไปแล้ว รีเฟรชหน้า");
    await q("update issues set status=$2, handled_by=$3, handled_at=now() where id=$1", [id, move.to, user.name]);
    await audit(q, { action: "issue_triaged", topic: "issue", actorId: user.id, actorName: user.name, target: row.title, projectId: row.project_id, projectName: row.project, detail: { before: row.status, after: move.to } });
  });
}

/** รหัสใหม่แทนรหัสเดิมทันที เก็บแค่ค่าแฮช จึงแสดงได้ครั้งเดียว */
export async function setIntake(projectId: string, user: User, on: boolean) {
  await requireProjectAdmin(projectId, user);
  const token = on ? newToken() : null;
  await tx(async (q) => {
    const [p] = await q<{ name: string }>("update projects set intake_hash=$2 where id=$1 and not demo returning name", [projectId, token && sha256(token)]);
    if (!p) throw new HttpError(409, "โปรเจกต์ตัวอย่างรับปัญหาไม่ได้");
    await audit(q, { action: on ? "intake_created" : "intake_revoked", topic: "issue", actorId: user.id, actorName: user.name, target: p.name, projectId, projectName: p.name });
  });
  return { token };
}

/** ให้เครื่องที่ขอมารับปัญหาไปแก้ ทีละงาน จำกัดต่อวัน เรื่องที่เคยลองแล้วให้คนตัดสินเอง */
export async function takeFix(machine: { id: string; project_id: string }) {
  return tx(async (q) => {
    const [p] = await q<{ autofix: boolean; name: string }>("select autofix,name from projects where id=$1 and not demo for update", [machine.project_id]);
    const [m] = await q<{ name: string }>("select name from machines where id=$1 and owner_id is not null", [machine.id]);
    if (!p?.autofix || !m) return null;
    const [busy] = await q<{ open: number; today: number }>(`select count(*) filter (where status='accepted')::int as open,
      count(*) filter (where auto_at > now() - interval '24 hours')::int as today from issues where project_id=$1 and auto_at is not null`, [machine.project_id]);
    if (busy.open || busy.today >= AUTO_PER_DAY) return null;
    const [issue] = await q<{ id: string; title: string; detail: string }>("select id,title,detail from issues where project_id=$1 and status='new' and auto_at is null order by first_at limit 1", [machine.project_id]);
    if (!issue) return null;
    await q("update issues set status='accepted', handled_by=$2, handled_at=now(), auto_at=now() where id=$1", [issue.id, `อัตโนมัติ: ${m.name}`]);
    await audit(q, { action: "issue_triaged", topic: "issue", actorName: `เครื่อง ${m.name}`, target: issue.title, projectId: machine.project_id, projectName: p.name, detail: { before: "new", after: "accepted" } });
    return issue;
  });
}

/** เริ่มไม่ได้ให้กลับไปรอคน ไม่ลองซ้ำเอง */
export async function fixResult(machine: { id: string; project_id: string }, id: string, ok: boolean, note: string) {
  const [row] = await sql("update issues set auto_note=$3, status=case when $4 then status else 'new' end where id=$1 and project_id=$2 and status='accepted' and auto_at is not null returning id", [id, machine.project_id, redact(note).slice(0, 1000), ok]);
  if (!row) throw new HttpError(404, "ไม่พบรายการนี้");
}

export async function setAutofix(projectId: string, user: User, on: boolean) {
  await requireProjectAdmin(projectId, user);
  await tx(async (q) => {
    const [p] = await q<{ name: string }>("update projects set autofix=$2 where id=$1 and not demo returning name", [projectId, on]);
    if (!p) throw new HttpError(409, "โปรเจกต์ตัวอย่างรับปัญหาไม่ได้");
    await audit(q, { action: on ? "autofix_on" : "autofix_off", topic: "issue", actorId: user.id, actorName: user.name, target: p.name, projectId, projectName: p.name });
  });
}
