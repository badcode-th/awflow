import { newId, requireUser } from "@/server/auth";
import { json, tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";
import { projects } from "@/server/views";
import { audit } from "@/server/audit";
import { roleSettings } from "@/server/roles";
import { isRulePresetId, presetIsForbidden, rulePreset } from "@/lib/rule-presets";

export const GET = handle(async () => projects(await requireUser()));
export const POST = handle(async (req) => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเพิ่มโปรเจกต์ได้");
  const input = await body<Record<string, unknown>>(req), name = text(input.name, "ชื่อโปรเจกต์", 80), id = newId();
  const requestedPreset = input.presetId ?? input.preset;
  if (requestedPreset !== undefined && !isRulePresetId(requestedPreset)) throw new HttpError(400, "ชุดกฎไม่ถูกต้อง");
  const preset = requestedPreset === undefined ? null : rulePreset(requestedPreset);
  await tx(async (q) => {
    const settings = await roleSettings(q);
    const [locks] = await q<{ lock_owner: boolean; lock_roles: boolean }>("select coalesce(lock_owner,false) as lock_owner,coalesce(lock_roles,false) as lock_roles from org_settings where id=true");
    if (preset && presetIsForbidden(preset.id, { lockOwner: locks?.lock_owner ?? false, lockRoles: locks?.lock_roles ?? false })) throw new HttpError(403, "กฎกลางไม่ให้ปิดข้อนี้");
    const roles = settings.roles;
    if (preset) await q("insert into projects (id,name,rules,owner_can_approve,one_many_roles) values ($1,$2,$3,$4,$5)", [id, name, JSON.stringify(preset.rules), preset.policy.ownerCanApprove, preset.policy.oneManyRoles]);
    else await q("insert into projects (id,name) values ($1,$2)", [id, name]);
    // คนสร้างได้ทุกบทบาทก่อน แล้วค่อยแบ่งให้คนอื่นในหน้าสิทธิ์
    await q("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,true,$3)", [id, u.id, json(roles)]);
    await audit(q, { action: "project_created", topic: "member", actorId: u.id, actorName: u.name, target: name, projectId: id, projectName: name, detail: { preset: preset?.id ?? null } });
  });
  return { id };
});
