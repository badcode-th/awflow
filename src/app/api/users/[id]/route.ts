import { accountDetail } from "@/server/accounts";
import { revokeMachines, voidPending } from "@/server/access";
import { audit } from "@/server/audit";
import { hashPassword, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";
import { endDelegationsFor } from "@/server/roles";

type Ctx = { params: Promise<{ id: string }> };
const adminOnly = async () => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return u;
};

export const GET = handle(async (_req, { params }: Ctx) => {
  await adminOnly();
  const result = await accountDetail((await params).id);
  if (!result) throw new HttpError(404, "ไม่พบบัญชีนี้");
  return result;
});

export const PATCH = handle(async (req, { params }: Ctx) => {
  const actor = await adminOnly(), id = (await params).id;
  const b = await body<Record<string, unknown>>(req);
  const keys = Object.keys(b);
  if (!keys.length || keys.some((k) => !["name", "username", "isAdmin", "password", "disabled"].includes(k))) throw new HttpError(400, "ข้อมูลบัญชีไม่ถูกต้อง");
  if (b.isAdmin !== undefined && typeof b.isAdmin !== "boolean") throw new HttpError(400, "ค่าผู้ดูแลระบบไม่ถูกต้อง");
  if (b.disabled !== undefined && typeof b.disabled !== "boolean") throw new HttpError(400, "ค่าการปิดบัญชีไม่ถูกต้อง");
  const name = b.name === undefined ? undefined : text(b.name, "ชื่อที่แสดง", 60);
  const username = b.username === undefined ? undefined : text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const password = b.password === undefined ? undefined : text(b.password, "รหัสผ่าน");
  if (password !== undefined && password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");

  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738422]);
    if (b.disabled === true) await q("select id from projects order by id for update");
    await q("select id from users where id=any($1::text[]) order by id for update", [[actor.id, id]]);
    const [actorRow] = await q<{ disabled_at: Date | null; is_admin: boolean }>("select disabled_at,is_admin from users where id=$1", [actor.id]);
    if (!actorRow || actorRow.disabled_at || !actorRow.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
    const [peek] = await q<{ id: string; disabled_at: Date | null }>("select id,disabled_at from users where id=$1", [id]);
    if (!peek) throw new HttpError(404, "ไม่พบบัญชีนี้");
    const [target] = await q<{ id: string; name: string; username: string; is_admin: boolean; disabled_at: Date | null }>("select id,name,username,is_admin,disabled_at from users where id=$1", [id]);
    if (!target) throw new HttpError(404, "ไม่พบบัญชีนี้");
    if (b.disabled === true && target.disabled_at) return { sessions: 0, machines: 0, stopped: 0, tookOver: [] };
    if (b.disabled === true && !target.disabled_at) await q("select project_id from members where user_id=$1 order by project_id for update", [id]);
    if (password !== undefined && id === actor.id) throw new HttpError(400, "เปลี่ยนรหัสของตัวเองที่หน้าบัญชีของฉัน");
    const wantsDisable = b.disabled === true && !target.disabled_at;
    if (id === actor.id && (wantsDisable || (b.isAdmin === false && target.is_admin))) throw new HttpError(400, "เปลี่ยนสิทธิ์ของตัวเองไม่ได้");
    if (wantsDisable || (b.isAdmin === false && target.is_admin && !target.disabled_at)) {
      const [admins] = await q<{ n: number }>("select count(*)::int as n from users where is_admin and disabled_at is null and id<>$1", [id]);
      if (!admins || admins.n < 1) throw new HttpError(409, "ต้องมีผู้ดูแลระบบที่เปิดใช้งานเหลืออย่างน้อยหนึ่งคน");
    }
    if (username !== undefined && username !== target.username) {
      const [taken] = await q("select 1 from users where username=$1 and id<>$2", [username, id]);
      if (taken) throw new HttpError(409, "มีชื่อผู้ใช้นี้แล้ว");
    }
    const before = { name: target.name, username: target.username, isAdmin: target.is_admin };
    const after = { name: name ?? target.name, username: username ?? target.username, isAdmin: b.isAdmin ?? target.is_admin };
    const changed = (Object.keys(before) as (keyof typeof before)[]).filter((k) => before[k] !== after[k]);
    if (changed.length) await q("update users set name=$2,username=$3,is_admin=$4 where id=$1", [id, after.name, after.username, after.isAdmin]);
    if (changed.length) {
      const detail = { before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) };
      await audit(q, { action: "account_updated", topic: "account", actorId: actor.id, actorName: actor.name, target: after.name, detail });
    }
    if (password !== undefined) {
      const sessions = await q<{ token_hash: string }>("delete from sessions where user_id=$1 returning token_hash", [id]);
      await q("delete from known_devices where user_id=$1", [id]);
      await q("update users set password_hash=$2 where id=$1", [id, await hashPassword(password)]);
      await audit(q, { action: "password_reset", topic: "account", actorId: actor.id, actorName: actor.name, target: after.name, detail: { ended: sessions.length } });
    }
    if (wantsDisable) {
      const sessions = await q<{ token_hash: string }>("delete from sessions where user_id=$1 returning token_hash", [id]);
      await q("delete from known_devices where user_id=$1", [id]);
      const stopped = await voidPending(q, id, null);
      await endDelegationsFor(q, id, null);
      const machines = await q<{ id: string }>("select id from machines where owner_id=$1 and revoked_at is null for update", [id]);
      const revoked = await revokeMachines(q, machines.map((m) => m.id));
      for (const machine of revoked.rows) {
        const [owner] = await q<{ name: string }>("select name from users where id=$1", [machine.owner_id]);
        const [project] = await q<{ name: string }>("select name from projects where id=$1", [machine.project_id]);
        await audit(q, { action: "machine_revoked", topic: "machine", actorId: actor.id, actorName: actor.name, target: machine.name, projectId: machine.project_id, projectName: project?.name, detail: { owner: owner?.name ?? null, reason: "account_disabled" } });
      }
      await q("delete from pair_codes where used_at is null and (created_by=$1 or owner_id=$1)", [id]);
      const projects = await q<{ id: string; name: string }>(`select p.id,p.name from projects p join members m on m.project_id=p.id and m.user_id=$1 and m.is_admin
        where (select count(*) from members mm join users uu on uu.id=mm.user_id and mm.is_admin where mm.project_id=p.id and uu.disabled_at is null)=1`, [id]);
      const tookOver: string[] = [];
      for (const project of projects) {
        await q("select 1 from projects where id=$1 for update", [project.id]);
        const [existing] = await q<{ is_admin: boolean; roles: string[] }>("select is_admin,roles from members where project_id=$1 and user_id=$2 for update", [project.id, actor.id]);
        if (existing) {
          if (!existing.is_admin) {
            await q("update members set is_admin=true where project_id=$1 and user_id=$2", [project.id, actor.id]);
            await audit(q, { action: "member_updated", topic: "member", actorId: actor.id, actorName: actor.name, target: actor.name, projectId: project.id, projectName: project.name, detail: { before: { isAdmin: false }, after: { isAdmin: true }, reason: "takeover" } });
          }
        } else {
          await q("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,true,'[]')", [project.id, actor.id]);
          await audit(q, { action: "member_added", topic: "member", actorId: actor.id, actorName: actor.name, target: actor.name, projectId: project.id, projectName: project.name, detail: { roles: [], isAdmin: true, reason: "takeover" } });
        }
        tookOver.push(project.name);
      }
      await q("update users set disabled_at=now() where id=$1", [id]);
      await audit(q, { action: "account_disabled", topic: "account", actorId: actor.id, actorName: actor.name, target: after.name, detail: { sessions: sessions.length, machines: revoked.machines, stopped: stopped + revoked.stopped, tookOver } });
      return { sessions: sessions.length, machines: revoked.machines, stopped: stopped + revoked.stopped, tookOver };
    }
    if (b.disabled === false && target.disabled_at) {
      await q("update users set disabled_at=null where id=$1", [id]);
      await audit(q, { action: "account_enabled", topic: "account", actorId: actor.id, actorName: actor.name, target: after.name, detail: {} });
    }
    return { ok: true };
  });
});
