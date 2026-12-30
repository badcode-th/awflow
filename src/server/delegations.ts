import "server-only";
import type { Delegation, MyDelegations, Person } from "@/lib/types";
import { newId, type User } from "./auth";
import { audit } from "./audit";
import { sql, tx } from "./db";
import { HttpError } from "./http";
import { notify } from "./notifications";

const iso = (v: Date | string) => new Date(v).toISOString();
const state = (start: Date, end: Date, ended: Date | null): Delegation["state"] => ended ? "ended" : start > new Date() ? "upcoming" : end > new Date() ? "active" : "ended";
const map = (r: { id: string; from_id: string; from_name: string; to_id: string; to_name: string; project_id: string; project_name: string; starts_at: Date; ends_at: Date; ended_at: Date | null }): Delegation => ({
  id: r.id, from: { id: r.from_id, name: r.from_name }, to: { id: r.to_id, name: r.to_name }, project: { id: r.project_id, name: r.project_name },
  startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), endedAt: r.ended_at ? iso(r.ended_at) : null, state: state(r.starts_at, r.ends_at, r.ended_at),
});

const DELEGATIONS = `select d.*,fu.name as from_name,tu.name as to_name,p.name as project_name
  from delegations d join users fu on fu.id=d.from_id join users tu on tu.id=d.to_id join projects p on p.id=d.project_id`;

export async function myDelegations(user: User): Promise<MyDelegations> {
  const rows = await sql<Parameters<typeof map>[0]>(`${DELEGATIONS} where d.from_id=$1 or d.to_id=$1 order by d.starts_at desc`, [user.id]);
  const projects = await sql<{ id: string; name: string; roles: string[]; people: Person[] }>(`select p.id,p.name,m.roles,
    coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'username',u.username) order by u.name) from members mm join users u on u.id=mm.user_id where mm.project_id=p.id and u.disabled_at is null and mm.user_id<>$1),'[]') as people
    from projects p join members m on m.project_id=p.id and m.user_id=$1 where m.roles<>'[]'::jsonb order by p.name`, [user.id]);
  return { given: rows.filter((r) => r.from_id === user.id).map(map), received: rows.filter((r) => r.to_id === user.id).map(map), projects };
}

export async function createDelegation(user: User, input: { projectId: string; toId: string; startsAt: string; endsAt: string }) {
  const start = new Date(input.startsAt), end = new Date(input.endsAt), now = new Date();
  if ([start, end].some((x) => Number.isNaN(x.getTime())) || end <= start || end <= now || end.getTime() - start.getTime() > 90 * 864e5) throw new HttpError(400, "ช่วงเวลามอบบทบาทไม่ถูกต้อง");
  return tx(async (q) => {
    const [p] = await q<{ id: string; name: string; demo: boolean }>("select id,name,demo from projects where id=$1 for update", [input.projectId]);
    if (!p) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    await q("select id from users where id=any($1::text[]) order by id for update", [[user.id, input.toId]]);
    await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [p.id, [user.id, input.toId]]);
    const [giver] = await q<{ name: string; disabled_at: Date | null; roles: string[]; is_auditor: boolean }>("select u.name,u.disabled_at,u.is_auditor,m.roles from users u join members m on m.user_id=u.id and m.project_id=$2 where u.id=$1", [user.id, p.id]);
    const [receiver] = await q<{ id: string; name: string; disabled_at: Date | null; is_auditor: boolean }>("select u.id,u.name,u.disabled_at,u.is_auditor from users u join members m on m.user_id=u.id and m.project_id=$2 where u.id=$1", [input.toId, p.id]);
    if (giver?.is_auditor || receiver?.is_auditor) throw new HttpError(409, "บัญชีผู้ตรวจสอบมอบหรือรับมอบบทบาทไม่ได้");
    if (!giver || !receiver || input.toId === user.id || giver.disabled_at || receiver.disabled_at || !giver.roles.length) throw new HttpError(400, "ผู้มอบและผู้รับต้องเป็นสมาชิกที่เปิดใช้งาน และผู้มอบต้องมีบทบาท");
    const [overlap] = await q("select 1 from delegations where project_id=$1 and from_id=$2 and to_id=$3 and ended_at is null and starts_at < $5 and ends_at > $4", [p.id, user.id, input.toId, start.toISOString(), end.toISOString()]);
    if (overlap) throw new HttpError(409, "มีการมอบบทบาทคู่นี้ในช่วงเวลาซ้ำกัน");
    const id = newId();
    await q("insert into delegations (id,project_id,from_id,to_id,starts_at,ends_at) values ($1,$2,$3,$4,$5,$6)", [id, p.id, user.id, input.toId, start.toISOString(), end.toISOString()]);
    if (!p.demo) await notify(q, input.toId, "delegated", id, `${giver.name}, ${p.name}`, "/account");
    await audit(q, { action: "delegation_created", topic: "role", actorId: user.id, actorName: user.name, target: receiver.name, projectId: p.id, projectName: p.name, detail: { roles: giver.roles, startsAt: start.toISOString(), endsAt: end.toISOString() } });
    return { id };
  });
}

export async function endDelegation(user: User, id: string) {
  return tx(async (q) => {
    const [peek] = await q<{ project_id: string }>("select project_id from delegations where id=$1", [id]);
    if (!peek) throw new HttpError(404, "ไม่พบการมอบบทบาทนี้");
    await q("select id from projects where id=$1 for update", [peek.project_id]);
    const [row] = await q<{ id: string; project_id: string; project_name: string; from_id: string; from_name: string; to_id: string; to_name: string; starts_at: Date; ends_at: Date; ended_at: Date | null }>(`${DELEGATIONS} where d.id=$1`, [id]);
    if (!row) throw new HttpError(404, "ไม่พบการมอบบทบาทนี้");
    const [member] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [row.project_id, user.id]);
    if (user.id !== row.from_id && user.id !== row.to_id && !member?.is_admin) throw new HttpError(403, "ไม่มีสิทธิ์จบการมอบบทบาทนี้");
    if (row.ended_at || row.ends_at <= new Date()) return { ok: true };
    await q("update delegations set ended_at=now() where id=$1", [id]);
    await audit(q, { action: "delegation_ended", topic: "role", actorId: user.id, actorName: user.name, target: row.to_name, projectId: row.project_id, projectName: row.project_name, detail: {} });
    return { ok: true };
  });
}
