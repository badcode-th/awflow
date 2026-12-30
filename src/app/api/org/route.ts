import { effectiveRequirements, type Rule } from "@/lib/stages";
import { ruleStages } from "@/server/stages";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth";
import { deliverIfComplete, notifyGateWaiters } from "@/server/core";
import { json, sql, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { clientNetworkAllowed, validNetworks } from "@/server/network";

const validRule = (r: unknown, roles: Set<string>, stages: Set<string>): r is Rule => Boolean(r && typeof r === "object" && stages.has((r as Rule).stage) && Array.isArray((r as Rule).requirements) && (r as Rule).requirements.length > 0 && (r as Rule).requirements.every((g) => Array.isArray(g) && g.length > 0 && g.every((role) => typeof role === "string" && roles.has(role))));
const validShape = (b: Record<string, unknown>): boolean => Object.keys(b).every((x) => ["rules", "lockOwner", "lockRoles", "idleMinutes", "confirmPassword", "requireTotp", "allowedNetworks", "auditKeepDays"].includes(x));

export const GET = handle(async () => {
  const viewer = await requireUser();
  if (!viewer.is_admin && !viewer.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const [r] = await sql<{ rules: Rule[]; lock_owner: boolean; lock_roles: boolean; idle_minutes: number | null; confirm_password: boolean; require_totp: boolean; allowed_networks: string[] | null; audit_keep_days: number | null }>("select rules,lock_owner,lock_roles,idle_minutes,confirm_password,require_totp,allowed_networks,audit_keep_days from org_settings where id=true");
  return { rules: r?.rules ?? [], lockOwner: r?.lock_owner ?? false, lockRoles: r?.lock_roles ?? false, idleMinutes: r?.idle_minutes ?? null, confirmPassword: r?.confirm_password ?? false, requireTotp: Boolean(r?.require_totp), allowedNetworks: Array.isArray(r?.allowed_networks) ? r.allowed_networks : [], auditKeepDays: r?.audit_keep_days ?? null };
});

export const PATCH = handle(async (req) => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const b = await body<Record<string, unknown>>(req);
  if (!validShape(b)) throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
  if (b.rules !== undefined && !Array.isArray(b.rules)) throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
  if (b.lockOwner !== undefined && typeof b.lockOwner !== "boolean") throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
  if (b.lockRoles !== undefined && typeof b.lockRoles !== "boolean") throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
  if (b.idleMinutes !== undefined && b.idleMinutes !== null && (!Number.isInteger(b.idleMinutes) || (b.idleMinutes as number) < 15 || (b.idleMinutes as number) > 10080)) throw new HttpError(400, "ค่านาทีไม่ถูกต้อง");
  if (b.confirmPassword !== undefined && typeof b.confirmPassword !== "boolean") throw new HttpError(400, "ค่าการยืนยันรหัสผ่านไม่ถูกต้อง");
  if (b.requireTotp !== undefined && typeof b.requireTotp !== "boolean") throw new HttpError(400, "ค่าการยืนยันสองชั้นไม่ถูกต้อง");
  if (b.allowedNetworks !== undefined && (!validNetworks(b.allowedNetworks) || (b.allowedNetworks as string[]).length > 50)) throw new HttpError(400, "รายการเครือข่ายไม่ถูกต้อง");
  if (b.auditKeepDays !== undefined && b.auditKeepDays !== null && (!Number.isInteger(b.auditKeepDays) || (b.auditKeepDays as number) < 90 || (b.auditKeepDays as number) > 3650)) throw new HttpError(400, "จำนวนวันเก็บประวัติไม่ถูกต้อง");
  return tx(async (q) => {
    await q("select id from projects order by id for update");
    await q("select id from users where id=$1 for update", [u.id]);
    const [before] = await q<{ rules: Rule[]; lock_owner: boolean; lock_roles: boolean; roles: string[]; role_renames: Record<string, string>; idle_minutes: number | null; confirm_password: boolean; require_totp: boolean; allowed_networks: string[] | null; audit_keep_days: number | null }>("select rules,lock_owner,lock_roles,roles,role_renames,idle_minutes,confirm_password,require_totp,allowed_networks,audit_keep_days from org_settings where id=true for update");
    const rules = b.rules === undefined ? before?.rules ?? [] : b.rules as Rule[];
    const stages = await ruleStages(q, null, before?.rules ?? []);
    if (!rules.every((rule) => validRule(rule, new Set(before?.roles ?? []), stages))) throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
    const allowedNetworks = b.allowedNetworks === undefined ? (Array.isArray(before?.allowed_networks) ? before.allowed_networks : []) : b.allowedNetworks as string[];
    if (allowedNetworks.length && !clientNetworkAllowed(allowedNetworks)) throw new HttpError(409, "ที่อยู่ที่คุณใช้อยู่ไม่อยู่ในรายการ บันทึกแล้วคุณจะเข้าไม่ได้");
    const [actorRow] = await q<{ totp_enabled: boolean }>("select totp_enabled from users where id=$1", [u.id]);
    const requireTotp = b.requireTotp === undefined ? Boolean(before?.require_totp) : b.requireTotp as boolean;
    if (requireTotp && !before?.require_totp && !actorRow?.totp_enabled) throw new HttpError(409, "เปิดใช้ยืนยันสองชั้นก่อนบังคับใช้");
    const after = { rules, lockOwner: b.lockOwner === undefined ? before?.lock_owner ?? false : b.lockOwner as boolean, lockRoles: b.lockRoles === undefined ? before?.lock_roles ?? false : b.lockRoles as boolean, idleMinutes: b.idleMinutes === undefined ? before?.idle_minutes ?? null : b.idleMinutes as number | null, confirmPassword: b.confirmPassword === undefined ? before?.confirm_password ?? false : b.confirmPassword as boolean, requireTotp, allowedNetworks, auditKeepDays: b.auditKeepDays === undefined ? before?.audit_keep_days ?? null : b.auditKeepDays as number | null };
    if (JSON.stringify(before?.rules ?? []) === JSON.stringify(after.rules) && before?.lock_owner === after.lockOwner && before?.lock_roles === after.lockRoles && before?.idle_minutes === after.idleMinutes && before?.confirm_password === after.confirmPassword && Boolean(before?.require_totp) === after.requireTotp && JSON.stringify(before?.allowed_networks ?? []) === JSON.stringify(after.allowedNetworks) && (before?.audit_keep_days ?? null) === after.auditKeepDays) return { ok: true };
    await q("update org_settings set rules=$1,lock_owner=$2,lock_roles=$3,idle_minutes=$4::int,confirm_password=$5::boolean,require_totp=$6::boolean,allowed_networks=$7::jsonb,audit_keep_days=$8::int,idle_started_at=case when $4::int is not null and idle_minutes is null then now() when $4::int is null then null else idle_started_at end where id=true", [json(after.rules), after.lockOwner, after.lockRoles, after.idleMinutes, after.confirmPassword, after.requireTotp, json(after.allowedNetworks), after.auditKeepDays]);
    if (after.idleMinutes !== null && before?.idle_minutes === null) await q("update sessions set last_seen_at=now()");
    await audit(q, { action: "org_rules_updated", topic: "rule", actorId: u.id, actorName: u.name, target: "องค์กร", detail: { before: { rules: before?.rules ?? [], lockOwner: before?.lock_owner ?? false, lockRoles: before?.lock_roles ?? false, idleMinutes: before?.idle_minutes ?? null, confirmPassword: before?.confirm_password ?? false, requireTotp: Boolean(before?.require_totp), allowedNetworks: before?.allowed_networks ?? [], auditKeepDays: before?.audit_keep_days ?? null }, after } });
    const projects = await q<{ id: string; rules: Rule[]; demo: boolean }>("select id,rules,demo from projects order by id for update");
    for (const p of projects) {
      if (p.demo) continue;
      const gates = await q<{ id: string; stage: string; digest: string }>(`select g.id,g.stage,g.digest from gates g join works w on w.id=g.work_id where w.project_id=$1 and g.closed_at is null`, [p.id]);
      for (const g of gates) {
        const [has] = await q("select 1 from decisions where gate_id=$1 and digest=$2 and voided_at is null", [g.id, g.digest]);
        if (!has) await q("update gates set requirements=$2 where id=$1", [g.id, json(effectiveRequirements(g.stage, p.rules, after.rules, false, before?.role_renames ?? {}))]);
        await deliverIfComplete(q, g.id);
        await notifyGateWaiters(q, g.id);
      }
    }
    return { ok: true };
  });
});
