import { effectiveRequirements, STAGE_SLUGS, type Rule } from "@/lib/stages";
import { revokeMachines, voidPending } from "@/server/access";
import { audit } from "@/server/audit";
import { requireProjectAdmin, requireUser } from "@/server/auth";
import { deliverIfComplete, notifyGateWaiters } from "@/server/core";
import { json, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { projectAdmin } from "@/server/views";
import { endDelegationsFor } from "@/server/roles";

type Ctx = { params: Promise<{ id: string }> };
const validRule = (rule: Rule, roles: Set<string>) => STAGE_SLUGS.includes(rule.stage) && Array.isArray(rule.requirements) && rule.requirements.length > 0 && rule.requirements.every((r) => Array.isArray(r) && r.length > 0 && r.every((role) => typeof role === "string" && roles.has(role)));

export const GET = handle(async (_req, { params }: Ctx) => projectAdmin(await requireUser(), (await params).id));

/** แก้กฎ สมาชิก และนโยบายใน transaction เดียวเพื่อไม่ให้สิทธิ์ค้างครึ่งทาง */
export const PATCH = handle(async (req, { params }: Ctx) => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  const b = await body<{ rule?: Rule; policy?: { ownerCanApprove: boolean; oneManyRoles: boolean }; member?: { userId: string; isAdmin: boolean; roles: string[]; remove?: boolean } }>(req);
  if (b.policy && (typeof b.policy.ownerCanApprove !== "boolean" || typeof b.policy.oneManyRoles !== "boolean")) throw new HttpError(400, "นโยบายไม่ถูกต้อง");
  if (b.member && (!Array.isArray(b.member.roles) || typeof b.member.isAdmin !== "boolean")) throw new HttpError(400, "บทบาทไม่ถูกต้อง");
  return tx(async (q) => {
    await q("select id from projects where id=$1 for update", [id]);
    const [p] = await q<{ id: string; name: string; rules: Rule[]; owner_can_approve: boolean; one_many_roles: boolean; demo: boolean; org_rules: Rule[]; lock_owner: boolean; lock_roles: boolean; roles: string[]; role_renames: Record<string, string> }>("select p.id,p.name,p.rules,p.owner_can_approve,p.one_many_roles,p.demo,coalesce(os.rules,'[]') as org_rules,coalesce(os.lock_owner,false) as lock_owner,coalesce(os.lock_roles,false) as lock_roles,coalesce(os.roles,'[]') as roles,coalesce(os.role_renames,'{}') as role_renames from projects p left join org_settings os on os.id=true where p.id=$1", [id]);
    if (!p) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    const roleSet = new Set(p.roles);
    if (b.rule && !validRule(b.rule, roleSet)) throw new HttpError(400, "ทุกขั้นต้องมีผู้อนุมัติอย่างน้อยหนึ่งบทบาท");
    if (b.member && !b.member.roles.every((role) => typeof role === "string" && roleSet.has(role))) throw new HttpError(400, "บทบาทไม่ถูกต้อง");
    if (b.member) await q("select id from users where id=any($1::text[]) order by id for update", [[u.id, b.member.userId]]);
    const [actor] = await q<{ disabled_at: Date | null }>("select disabled_at from users where id=$1", [u.id]);
    if (b.member) {
      await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [id, [u.id, b.member.userId]]);
    }
    const [actorMember] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [id, u.id]);
    if (!actor || actor.disabled_at || !actorMember?.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    if (!p.demo && b.policy && (b.policy.ownerCanApprove && !p.owner_can_approve && p.lock_owner || b.policy.oneManyRoles && !p.one_many_roles && p.lock_roles)) throw new HttpError(403, "กฎกลางไม่ให้ปิดข้อนี้");
    let changed = false;
    if (b.rule) {
      const rules = [...p.rules.filter((r) => r.stage !== b.rule!.stage), b.rule];
      const beforeRequirements = effectiveRequirements(b.rule.stage, p.rules, p.org_rules, p.demo, p.role_renames), afterRequirements = effectiveRequirements(b.rule.stage, rules, p.org_rules, p.demo, p.role_renames);
      if (JSON.stringify(beforeRequirements) !== JSON.stringify(afterRequirements)) {
        await q("update projects set rules=$2 where id=$1", [id, json(rules)]);
        await q(`update gates g set requirements=$3 from works w where w.id=g.work_id and w.project_id=$1 and g.stage=$2 and g.closed_at is null
          and not exists (select 1 from decisions d where d.gate_id=g.id and d.digest=g.digest and d.voided_at is null)`, [id, b.rule.stage, json(afterRequirements)]);
        await audit(q, { action: "rule_updated", topic: "rule", actorId: u.id, actorName: u.name, target: b.rule.stage, projectId: id, projectName: p.name, detail: { before: beforeRequirements, after: afterRequirements } });
        changed = true;
      }
    }
    if (b.policy && (b.policy.ownerCanApprove !== p.owner_can_approve || b.policy.oneManyRoles !== p.one_many_roles)) {
      await q("update projects set owner_can_approve=$2,one_many_roles=$3 where id=$1", [id, b.policy.ownerCanApprove, b.policy.oneManyRoles]);
      await audit(q, { action: "policy_updated", topic: "rule", actorId: u.id, actorName: u.name, target: null, projectId: id, projectName: p.name, detail: { before: { ownerCanApprove: p.owner_can_approve, oneManyRoles: p.one_many_roles }, after: b.policy } });
      changed = true;
    }
    if (b.member) {
      const m = b.member;
      const [person] = await q<{ id: string; name: string; username: string; disabled_at: Date | null; is_auditor: boolean }>("select id,name,username,disabled_at,is_auditor from users where id=$1 for update", [m.userId]);
      if (!person) throw new HttpError(404, "ไม่พบคนนี้");
      const [old] = await q<{ is_admin: boolean; roles: string[] }>("select is_admin,roles from members where project_id=$1 and user_id=$2 for update", [id, m.userId]);
      if (m.remove) {
        if (!old) throw new HttpError(404, "ไม่พบสมาชิกนี้");
        const [remain] = await q<{ n: number }>(`select count(*)::int as n from members mm join users uu on uu.id=mm.user_id
          where mm.project_id=$1 and mm.is_admin and uu.disabled_at is null and mm.user_id<>$2`, [id, m.userId]);
        if (!remain || remain.n < 1) throw new HttpError(409, "ต้องมีผู้ดูแลโปรเจกต์ที่เปิดใช้งานเหลืออย่างน้อยหนึ่งคน");
        const stopped = await voidPending(q, m.userId, id);
        await endDelegationsFor(q, m.userId, id);
        const machines = await q<{ id: string }>("select id from machines where project_id=$1 and owner_id=$2 and revoked_at is null for update", [id, m.userId]);
        const revoked = await revokeMachines(q, machines.map((x) => x.id));
        for (const machine of revoked.rows) {
          const [owner] = await q<{ name: string }>("select name from users where id=$1", [machine.owner_id]);
          await audit(q, { action: "machine_revoked", topic: "machine", actorId: u.id, actorName: u.name, target: machine.name, projectId: id, projectName: p.name, detail: { owner: owner?.name ?? null, reason: "member_removed" } });
        }
        await q("delete from pair_codes where project_id=$1 and used_at is null and (created_by=$2 or owner_id=$2)", [id, m.userId]);
        await q("delete from members where project_id=$1 and user_id=$2", [id, m.userId]);
        await audit(q, { action: "member_removed", topic: "member", actorId: u.id, actorName: u.name, target: person.name, projectId: id, projectName: p.name, detail: { machines: revoked.machines, stopped: stopped + revoked.stopped } });
      } else {
        if (person.disabled_at) throw new HttpError(400, "เพิ่มบัญชีที่ปิดใช้งานไม่ได้");
        if (person.is_auditor) throw new HttpError(409, "บัญชีผู้ตรวจสอบเพิ่มเข้าโปรเจกต์ไม่ได้");
        const [admins] = await q<{ n: number }>(`select count(*)::int as n from members mm join users uu on uu.id=mm.user_id
          where mm.project_id=$1 and mm.is_admin and uu.disabled_at is null and mm.user_id<>$2`, [id, m.userId]);
        if (old?.is_admin && !m.isAdmin && (!admins || admins.n < 1)) throw new HttpError(409, "ต้องมีผู้ดูแลโปรเจกต์ที่เปิดใช้งานเหลืออย่างน้อยหนึ่งคน");
        await q(`insert into members (project_id,user_id,is_admin,roles) values ($1,$2,$3,$4)
          on conflict (project_id,user_id) do update set is_admin=$3,roles=$4`, [id, m.userId, m.isAdmin, json(m.roles)]);
        if (!old) await audit(q, { action: "member_added", topic: "member", actorId: u.id, actorName: u.name, target: person.name, projectId: id, projectName: p.name, detail: { roles: m.roles, isAdmin: m.isAdmin } });
        else if (old.is_admin !== m.isAdmin || JSON.stringify(old.roles) !== JSON.stringify(m.roles)) await audit(q, { action: "member_updated", topic: "member", actorId: u.id, actorName: u.name, target: person.name, projectId: id, projectName: p.name, detail: { before: { roles: old.roles, isAdmin: old.is_admin }, after: { roles: m.roles, isAdmin: m.isAdmin } } });
      }
    }
    if (changed) {
      const gates = await q<{ id: string }>("select g.id from gates g join works w on w.id=g.work_id where w.project_id=$1 and g.closed_at is null", [id]);
      for (const gate of gates) { await deliverIfComplete(q, gate.id); await notifyGateWaiters(q, gate.id); }
    }
    return { ok: true };
  });
});
