import type { Rule } from "@/lib/stages";
import { audit } from "@/server/audit";
import { requireProjectAdmin, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { applyProjectRules, recheckProjectGates } from "@/server/project-rules";
import { getRuleSet } from "@/server/rule-sets";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const actor = await requireUser(), projectId = (await params).id;
  await requireProjectAdmin(projectId, actor);
  const input = await body<{ ruleSetId?: unknown }>(req);
  if (typeof input.ruleSetId !== "string" || !input.ruleSetId) throw new HttpError(400, "ชุดกฎไม่ถูกต้อง");
  const ruleSet = await getRuleSet(input.ruleSetId);
  return tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const [project] = await q<{ id: string; name: string; rules: Rule[]; org_rules: Rule[]; demo: boolean; role_renames: Record<string, string> }>(`select p.id,p.name,p.rules,p.demo,coalesce(os.rules,'[]') as org_rules,coalesce(os.role_renames,'{}') as role_renames
      from projects p left join org_settings os on os.id=true where p.id=$1`, [projectId]);
    if (!project) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    const changed = await applyProjectRules(q, project, ruleSet.rules, actor, true);
    if (changed) await recheckProjectGates(q, projectId);
    await audit(q, { action: "rule_set_applied", topic: "rule", actorId: actor.id, actorName: actor.name, target: ruleSet.name, projectId, projectName: project.name, detail: { ruleSetId: ruleSet.id } });
    return { ok: true };
  });
});
