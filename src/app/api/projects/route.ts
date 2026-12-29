import { newId, requireUser } from "@/server/auth";
import { json, tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";
import { projects } from "@/server/views";
import { audit } from "@/server/audit";
import { roleSettings } from "@/server/roles";

export const GET = handle(async () => projects(await requireUser()));
export const POST = handle(async (req) => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเพิ่มโปรเจกต์ได้");
  const name = text((await body<Record<string, unknown>>(req)).name, "ชื่อโปรเจกต์", 80), id = newId();
  await tx(async (q) => {
    const roles = (await roleSettings(q)).roles;
    await q("insert into projects (id,name) values ($1,$2)", [id, name]);
    // คนสร้างได้ทุกบทบาทก่อน แล้วค่อยแบ่งให้คนอื่นในหน้าสิทธิ์
    await q("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,true,$3)", [id, u.id, json(roles)]);
    await audit(q, { action: "project_created", topic: "member", actorId: u.id, actorName: u.name, target: name, projectId: id, projectName: name, detail: {} });
  });
  return { id };
});
