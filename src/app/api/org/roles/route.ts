import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth";
import { deliverIfComplete, notifyGateWaiters } from "@/server/core";
import { json, sql, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { formerNameOf, nextRenames, renameRoles, renameRules, roleName, roleSettings, roleUsage } from "@/server/roles";
import type { Rule } from "@/lib/stages";

type Operation = { op: "add" | "rename" | "remove"; name?: unknown; from?: unknown };
const nameOf = (value: unknown): string => { if (!roleName(value) || typeof value !== "string") throw new HttpError(400, "ชื่อบทบาทไม่ถูกต้อง"); return value.trim(); };

export const GET = handle(async () => {
  await requireUser();
  const settings = await roleSettings(sql), usage = await roleUsage(sql, settings.roles);
  return settings.roles.map((name) => ({ name, used: usage.get(name) ?? 0 }));
});

export const POST = handle(async (req) => {
  const user = await requireUser();
  if (!user.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const b = await body<Operation>(req);
  if (b.op !== "add" && b.op !== "rename" && b.op !== "remove") throw new HttpError(400, "การทำงานไม่ถูกต้อง");
  const name = nameOf(b.name);
  const from = b.op === "rename" ? nameOf(b.from) : name;
  return tx(async (q) => {
    await q("select id from projects order by id for update");
    await q("select id from users order by id for update");
    await q("select project_id,user_id from members order by project_id,user_id for update");
    await q("select g.id from gates g join works w on w.id=g.work_id where g.closed_at is null order by g.id for update of g");
    await q("select id from rule_sets order by id for update");
    const [settings] = await q<{ roles: string[]; role_renames: Record<string, string>; rules: Rule[] }>("select roles,role_renames,rules from org_settings where id=true for update");
    const roles = settings?.roles ?? ["PO", "BA", "UX", "Tech Lead", "QA"];
    const existing = roles.find((role) => role.toLowerCase() === from.toLowerCase());
    if (b.op === "add") {
      if (existing) throw new HttpError(409, "มีชื่อบทบาทนี้แล้ว");
      if (formerNameOf(settings?.role_renames ?? {}, name)) throw new HttpError(409, "ชื่อนี้เคยเป็นชื่อของบทบาทอื่น ใช้ชื่ออื่น");
      if (roles.length >= 30) throw new HttpError(400, "มีบทบาทได้ไม่เกิน 30 บทบาท");
      await q("update org_settings set roles=$1 where id=true", [json([...roles, name])]);
      await audit(q, { action: "role_added", topic: "role", actorId: user.id, actorName: user.name, target: name, detail: {} });
      return { ok: true };
    }
    if (!existing) throw new HttpError(404, "ไม่พบบทบาทนี้");
    if (b.op === "rename") {
      if (existing === name) throw new HttpError(400, "ชื่อบทบาทเหมือนเดิม");
      if (roles.some((role) => role !== existing && role.toLowerCase() === name.toLowerCase())) throw new HttpError(409, "มีชื่อบทบาทนี้แล้ว");
      if (formerNameOf(settings?.role_renames ?? {}, name, existing)) throw new HttpError(409, "ชื่อนี้เคยเป็นชื่อของบทบาทอื่น ใช้ชื่ออื่น");
      const renames = nextRenames(settings?.role_renames ?? {}, existing, name);
      const projects = await q<{ id: string; rules: Rule[] }>("select id,rules from projects order by id");
      for (const project of projects) {
        const rules = renameRules(project.rules, existing, name);
        if (JSON.stringify(rules) !== JSON.stringify(project.rules)) await q("update projects set rules=$2 where id=$1", [project.id, json(rules)]);
      }
      const ruleSets = await q<{ id: string; rules: Rule[] }>("select id,rules from rule_sets order by id");
      for (const ruleSet of ruleSets) {
        const rules = renameRules(ruleSet.rules, existing, name);
        if (JSON.stringify(rules) !== JSON.stringify(ruleSet.rules)) await q("update rule_sets set rules=$2,updated_at=now() where id=$1", [ruleSet.id, json(rules)]);
      }
      const members = await q<{ project_id: string; user_id: string; roles: string[] }>("select project_id,user_id,roles from members order by project_id,user_id");
      for (const member of members) if (member.roles.includes(existing)) await q("update members set roles=$3 where project_id=$1 and user_id=$2", [member.project_id, member.user_id, json(renameRoles(member.roles, existing, name))]);
      const [org] = await q<{ rules: Rule[] }>("select rules from org_settings where id=true");
      await q("update org_settings set roles=$1,rules=$2,role_renames=$3 where id=true", [json(roles.map((role) => role === existing ? name : role)), json(renameRules(org?.rules ?? [], existing, name)), json(renames)]);
      const gates = await q<{ id: string; requirements: string[][] }>("select g.id,g.requirements from gates g where g.closed_at is null order by g.id for update");
      for (const gate of gates) {
        const requirements = renameRolesInGroups(gate.requirements, existing, name);
        await q("update gates set requirements=$2 where id=$1", [gate.id, json(requirements)]);
        await deliverIfComplete(q, gate.id);
        await notifyGateWaiters(q, gate.id);
      }
      await audit(q, { action: "role_renamed", topic: "role", actorId: user.id, actorName: user.name, target: name, detail: { before: existing, after: name } });
      return { ok: true };
    }
    const usage = await roleUsage(q, roles);
    if ((usage.get(existing) ?? 0) > 0) throw new HttpError(409, "ยังมีการใช้งานบทบาทนี้");
    const renames = Object.fromEntries(Object.entries(settings?.role_renames ?? {}).filter(([, current]) => current !== existing));
    await q("update org_settings set roles=$1,role_renames=$2 where id=true", [json(roles.filter((role) => role !== existing)), json(renames)]);
    await audit(q, { action: "role_removed", topic: "role", actorId: user.id, actorName: user.name, target: existing, detail: {} });
    return { ok: true };
  });
});

const renameRolesInGroups = (groups: string[][], from: string, to: string) => groups.map((group) => renameRoles(group, from, to));
