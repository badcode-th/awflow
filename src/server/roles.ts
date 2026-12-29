import "server-only";
import { defaultRules, ROLES, type RoleRenames, type Rule } from "@/lib/stages";
import type { Sql } from "./db";

export const DEFAULT_ROLES = [...ROLES];

export interface RoleSettings { roles: string[]; renames: RoleRenames }

export async function roleSettings(q: Sql): Promise<RoleSettings> {
  const [row] = await q<{ roles: string[]; role_renames: RoleRenames }>("select roles,role_renames from org_settings where id=true");
  return { roles: row?.roles ?? DEFAULT_ROLES, renames: row?.role_renames ?? {} };
}

export const roleName = (value: unknown) => typeof value === "string" && value.trim().length >= 1 && value.trim().length <= 40 && !/[,'"\u0000-\u001f\u007f]/.test(value) && !/ หรือ | และ /.test(value);
export const renameRoles = (values: string[], from: string, to: string) => values.map((value) => value === from ? to : value);
export const renameRule = (rule: Rule, from: string, to: string): Rule => ({ stage: rule.stage, requirements: renameRolesInGroups(rule.requirements, from, to) });
export const renameRules = (rules: Rule[], from: string, to: string) => rules.map((rule) => renameRule(rule, from, to));
const renameRolesInGroups = (groups: string[][], from: string, to: string) => groups.map((group) => renameRoles(group, from, to));

export function nextRenames(renames: RoleRenames, from: string, to: string): RoleRenames {
  return Object.fromEntries([...Object.entries(renames).map(([old, current]) => [old, current === from ? to : current]), [from, to]]);
}

/** ชื่อเดิมของบทบาทอื่นยังอยู่ในประวัติ ถ้าเอามาตั้งใหม่ คนใหม่จะได้สิทธิ์ของบทบาทนั้น */
export const formerNameOf = (renames: RoleRenames, name: string, role?: string) =>
  Object.entries(renames).some(([old, current]) => old.toLowerCase() === name.toLowerCase() && current !== old && current !== role);

export async function roleUsage(q: Sql, names: string[]) {
  const members = await q<{ roles: string[] }>("select roles from members");
  const projects = await q<{ rules: Rule[] }>("select rules from projects");
  const ruleSets = await q<{ rules: Rule[] }>("select rules from rule_sets");
  const settings = await q<{ rules: Rule[]; role_renames: RoleRenames }>("select rules,role_renames from org_settings where id=true");
  const gates = await q<{ requirements: string[][] }>("select requirements from gates where closed_at is null");
  const counts = new Map(names.map((name) => [name, 0]));
  const add = (role: string) => { if (counts.has(role)) counts.set(role, counts.get(role)! + 1); };
  const addRules = (rules: Rule[]) => rules.forEach((rule) => rule.requirements.forEach((group) => group.forEach(add)));
  members.forEach((member) => member.roles.forEach(add));
  projects.forEach((project) => {
    addRules(project.rules);
    const stages = new Set(project.rules.map((rule) => rule.stage));
    defaultRules(settings[0]?.role_renames ?? {}).filter((rule) => !stages.has(rule.stage)).forEach((rule) => rule.requirements.forEach((group) => group.forEach(add)));
  });
  ruleSets.forEach((ruleSet) => addRules(ruleSet.rules));
  // โปรเจกต์ใหม่ใช้กฎเริ่มต้นเสมอ บทบาทในนั้นจึงลบไม่ได้
  addRules(defaultRules(settings[0]?.role_renames ?? {}));
  addRules(settings[0]?.rules ?? []);
  gates.forEach((gate) => gate.requirements.forEach((group) => group.forEach(add)));
  return counts;
}

export interface DelegatedRole {
  role: string;
  delegatorId: string;
  delegatorName: string;
}

export interface RoleContext {
  own: string[];
  effective: string[];
  delegated: DelegatedRole[];
}

/** Own roles plus the roles of currently enabled, active delegators. */
export async function rolesFor(q: Sql, projectId: string, userId: string, ownerIds: string[] = [], ownerCanApprove = true): Promise<RoleContext> {
  const [member] = await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2", [projectId, userId]);
  const own = member?.roles ?? [];
  const rows = await q<{ id: string; name: string; roles: string[] }>(`select u.id,u.name,m.roles
    from delegations d join users u on u.id=d.from_id join members m on m.project_id=d.project_id and m.user_id=d.from_id
    where d.project_id=$1 and d.to_id=$2 and d.ended_at is null and d.starts_at<=now() and d.ends_at>now()
      and u.disabled_at is null and d.from_id<>d.to_id`, [projectId, userId]);
  const delegated = rows.flatMap((r) => (ownerCanApprove || !ownerIds.includes(r.id))
    ? r.roles.map((role) => ({ role, delegatorId: r.id, delegatorName: r.name })) : []);
  return { own, delegated, effective: [...new Set([...own, ...delegated.map((x) => x.role)])] };
}

/** ใช้บทบาทที่รับมอบล้วน ๆ จึงถือว่าทำแทน ถ้ารับมอบจากหลายคนให้จดชื่อครบ */
export function usedDelegation(ctx: RoleContext, used: string[]) {
  if (used.some((role) => ctx.own.includes(role))) return null;
  const from = new Map(ctx.delegated.filter((x) => used.includes(x.role)).map((x) => [x.delegatorId, x.delegatorName]));
  return from.size ? { id: [...from.keys()][0], name: [...from.values()].join(", ") } : null;
}

/** projectId เป็น null คือจบทุกโปรเจกต์ ใช้ตอนปิดบัญชี */
export async function endDelegationsFor(q: Sql, userId: string, projectId: string | null) {
  await q("update delegations set ended_at=now() where ended_at is null and ends_at>now() and (from_id=$1 or to_id=$1) and ($2::text is null or project_id=$2)", [userId, projectId]);
}
