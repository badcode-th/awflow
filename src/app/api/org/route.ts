import { effectiveRequirements, STAGE_SLUGS, type Rule } from "@/lib/stages";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth";
import { deliverIfComplete, notifyGateWaiters } from "@/server/core";
import { json, sql, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import type { OrgRules } from "@/lib/types";

const validRule = (r: unknown, roles: Set<string>): r is Rule => Boolean(r && typeof r === "object" && STAGE_SLUGS.includes((r as Rule).stage) && Array.isArray((r as Rule).requirements) && (r as Rule).requirements.length > 0 && (r as Rule).requirements.every((g) => Array.isArray(g) && g.length > 0 && g.every((role) => typeof role === "string" && roles.has(role))));
const validShape = (b: Record<string, unknown>): boolean => Array.isArray(b.rules) && typeof b.lockOwner === "boolean" && typeof b.lockRoles === "boolean" && Object.keys(b).every((x) => ["rules", "lockOwner", "lockRoles"].includes(x));

export const GET = handle(async () => {
  await requireUser();
  const [r] = await sql<{ rules: Rule[]; lock_owner: boolean; lock_roles: boolean }>("select rules,lock_owner,lock_roles from org_settings where id=true");
  return { rules: r?.rules ?? [], lockOwner: r?.lock_owner ?? false, lockRoles: r?.lock_roles ?? false } satisfies OrgRules;
});

export const PATCH = handle(async (req) => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const b = await body<Record<string, unknown>>(req);
  if (!validShape(b)) throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
  return tx(async (q) => {
    await q("select id from projects order by id for update");
    const [before] = await q<{ rules: Rule[]; lock_owner: boolean; lock_roles: boolean; roles: string[]; role_renames: Record<string, string> }>("select rules,lock_owner,lock_roles,roles,role_renames from org_settings where id=true for update");
    if (!(b.rules as unknown[]).every((rule) => validRule(rule, new Set(before?.roles ?? [])))) throw new HttpError(400, "กฎกลางไม่ถูกต้อง");
    const after: OrgRules = { rules: b.rules as Rule[], lockOwner: b.lockOwner as boolean, lockRoles: b.lockRoles as boolean };
    if (JSON.stringify(before?.rules ?? []) === JSON.stringify(after.rules) && before?.lock_owner === after.lockOwner && before?.lock_roles === after.lockRoles) return { ok: true };
    await q("update org_settings set rules=$1,lock_owner=$2,lock_roles=$3 where id=true", [json(after.rules), after.lockOwner, after.lockRoles]);
    await audit(q, { action: "org_rules_updated", topic: "rule", actorId: u.id, actorName: u.name, target: "องค์กร", detail: { before: { rules: before?.rules ?? [], lockOwner: before?.lock_owner ?? false, lockRoles: before?.lock_roles ?? false }, after } });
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
