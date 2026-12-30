import type { Rule } from "@/lib/stages";
import { effectiveRequirements } from "@/lib/stages";
import type { User } from "./auth";
import { audit } from "./audit";
import { json, type Sql } from "./db";
import { HttpError } from "./http";
import { deliverIfComplete, notifyGateWaiters } from "./core";

export const validRule = (rule: unknown, roles: Set<string>, stages: Set<string>): rule is Rule => Boolean(
  rule && typeof rule === "object" && stages.has((rule as Rule).stage) &&
  Array.isArray((rule as Rule).requirements) && (rule as Rule).requirements.length > 0 &&
  (rule as Rule).requirements.every((group) => Array.isArray(group) && group.length > 0 && group.every((role) => typeof role === "string" && roles.has(role))),
);

export interface ProjectRuleRow {
  id: string; name: string; rules: Rule[]; org_rules: Rule[]; demo: boolean; role_renames: Record<string, string>;
}

export async function applyProjectRule(q: Sql, project: ProjectRuleRow, rule: Rule, actor: User) {
  return applyProjectRules(q, project, [rule], actor);
}

export async function applyProjectRules(q: Sql, project: ProjectRuleRow, rules: Rule[], actor: User, copyWhenEffectiveSame = false) {
  const stages = new Set(rules.map((rule) => rule.stage));
  const nextRules = [...project.rules.filter((current) => !stages.has(current.stage)), ...rules];
  if (JSON.stringify(project.rules) === JSON.stringify(nextRules)) return false;
  const changes = rules.map((rule) => ({ rule, before: effectiveRequirements(rule.stage, project.rules, project.org_rules, project.demo, project.role_renames), after: effectiveRequirements(rule.stage, nextRules, project.org_rules, project.demo, project.role_renames) }));
  if (!copyWhenEffectiveSame && changes.every((change) => JSON.stringify(change.before) === JSON.stringify(change.after))) return false;
  await q("update projects set rules=$2 where id=$1", [project.id, json(nextRules)]);
  for (const { rule, before, after } of changes) {
    if (JSON.stringify(before) !== JSON.stringify(after)) await q(`update gates g set requirements=$3 from works w where w.id=g.work_id and w.project_id=$1 and g.stage=$2 and g.closed_at is null
      and not exists (select 1 from decisions d where d.gate_id=g.id and d.digest=g.digest and d.voided_at is null)`, [project.id, rule.stage, json(after)]);
    await audit(q, { action: "rule_updated", topic: "rule", actorId: actor.id, actorName: actor.name, target: rule.stage, projectId: project.id, projectName: project.name, detail: { before, after } });
  }
  return true;
}

export async function recheckProjectGates(q: Sql, projectId: string) {
  const gates = await q<{ id: string }>("select g.id from gates g join works w on w.id=g.work_id where w.project_id=$1 and g.closed_at is null order by g.id for update of g", [projectId]);
  for (const gate of gates) { await deliverIfComplete(q, gate.id); await notifyGateWaiters(q, gate.id); }
}

export function requireValidRule(rule: unknown, roles: Set<string>, stages: Set<string>) {
  if (!validRule(rule, roles, stages)) throw new HttpError(400, "ทุกขั้นต้องมีผู้อนุมัติอย่างน้อยหนึ่งบทบาท");
  return rule;
}
