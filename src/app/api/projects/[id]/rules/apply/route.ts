import type { Rule } from "@/lib/stages";
import { audit } from "@/server/audit";
import { requireProjectAdmin, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { applyProjectRules, recheckProjectGates } from "@/server/project-rules";
import { getRuleSet } from "@/server/rule-sets";
import { isRulePresetId, presetIsForbidden } from "@/lib/rule-presets";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const actor = await requireUser(), projectId = (await params).id;
  await requireProjectAdmin(projectId, actor);
  const input = await body<{ ruleSetId?: unknown }>(req);
  if (typeof input.ruleSetId !== "string" || !input.ruleSetId) throw new HttpError(400, "ชุดกฎไม่ถูกต้อง");
  const ruleSet = await getRuleSet(input.ruleSetId);
  return tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const [project] = await q<{ id: string; name: string; rules: Rule[]; org_rules: Rule[]; demo: boolean; role_renames: Record<string, string>; owner_can_approve: boolean; one_many_roles: boolean; lock_owner: boolean; lock_roles: boolean }>(`select p.id,p.name,p.rules,p.demo,p.owner_can_approve,p.one_many_roles,coalesce(os.rules,'[]') as org_rules,coalesce(os.role_renames,'{}') as role_renames,coalesce(os.lock_owner,false) as lock_owner,coalesce(os.lock_roles,false) as lock_roles
      from projects p left join org_settings os on os.id=true where p.id=$1`, [projectId]);
    if (!project) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    const preset = isRulePresetId(ruleSet.builtIn ? ruleSet.id : null) ? ruleSet : null;
    if (!project.demo && preset?.policy && presetIsForbidden(preset.id as "solo" | "small" | "full", { lockOwner: project.lock_owner, lockRoles: project.lock_roles })) throw new HttpError(403, "กฎกลางไม่ให้ปิดข้อนี้");
    const changed = await applyProjectRules(q, project, ruleSet.rules, actor, true);
    let policyChanged = false;
    if (preset?.policy && (preset.policy.ownerCanApprove !== project.owner_can_approve || preset.policy.oneManyRoles !== project.one_many_roles)) {
      await q("update projects set owner_can_approve=$2,one_many_roles=$3 where id=$1", [projectId, preset.policy.ownerCanApprove, preset.policy.oneManyRoles]);
      await audit(q, { action: "policy_updated", topic: "rule", actorId: actor.id, actorName: actor.name, target: preset.name, projectId, projectName: project.name, detail: { before: { ownerCanApprove: project.owner_can_approve, oneManyRoles: project.one_many_roles }, after: preset.policy } });
      policyChanged = true;
    }
    if (changed || policyChanged) await recheckProjectGates(q, projectId);
    await audit(q, { action: "rule_set_applied", topic: "rule", actorId: actor.id, actorName: actor.name, target: ruleSet.name, projectId, projectName: project.name, detail: { ruleSetId: ruleSet.id } });
    return { ok: true };
  });
});
