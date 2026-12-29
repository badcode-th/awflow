import { ROLES, requirementsFor, STAGE_SLUGS, type Rule } from "@/lib/stages";
import { requireProjectAdmin, requireUser } from "@/server/auth";
import { json, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { projectAdmin } from "@/server/views";

type Ctx = { params: Promise<{ id: string }> };
const isRole = (r: unknown): r is string => (ROLES as readonly unknown[]).includes(r);

export const GET = handle(async (_req, { params }: Ctx) => projectAdmin(await requireUser(), (await params).id));

/** แก้ทีละเรื่อง: กฎของหนึ่งขั้น หรือสิทธิ์ของหนึ่งคน */
export const PATCH = handle(async (req, { params }: Ctx) => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  const b = await body<{ rule?: Rule; member?: { userId: string; isAdmin: boolean; roles: string[]; remove?: boolean } }>(req);
  if (b.rule) {
    const { stage, requirements } = b.rule;
    if (!STAGE_SLUGS.includes(stage) || !Array.isArray(requirements) || !requirements.length || !requirements.every((r) => Array.isArray(r) && r.length && r.every(isRole))) {
      throw new HttpError(400, "ทุกขั้นต้องมีผู้อนุมัติอย่างน้อยหนึ่งบทบาท");
    }
    await tx(async (q) => {
      const [p] = await q<{ rules: Rule[] }>("select rules from projects where id=$1 for update", [id]);
      const rules = [...p.rules.filter((r) => r.stage !== stage), { stage, requirements }];
      await q("update projects set rules=$2 where id=$1", [id, json(rules)]);
      // เรื่องที่ค้างอยู่ใช้กฎใหม่ทันที ยกเว้นเรื่องที่มีคนตัดสินใจฉบับนี้ไปแล้ว
      await q(`update gates g set requirements=$3 from works w where w.id=g.work_id and w.project_id=$1 and g.stage=$2 and g.closed_at is null
        and not exists (select 1 from decisions d where d.gate_id=g.id and d.digest=g.digest)`, [id, stage, json(requirementsFor(stage, rules))]);
    });
  }
  if (b.member) {
    const { userId, isAdmin, roles, remove } = b.member;
    if (!Array.isArray(roles) || !roles.every(isRole)) throw new HttpError(400, "บทบาทไม่ถูกต้อง");
    await tx(async (q) => {
      await q("select 1 from projects where id=$1 for update", [id]);
      if (remove) await q("delete from members where project_id=$1 and user_id=$2", [id, userId]);
      else {
        const [exists] = await q("select 1 from users where id=$1", [userId]);
        if (!exists) throw new HttpError(404, "ไม่พบคนนี้");
        await q(`insert into members (project_id,user_id,is_admin,roles) values ($1,$2,$3,$4)
          on conflict (project_id,user_id) do update set is_admin=$3, roles=$4`, [id, userId, Boolean(isAdmin), json(roles)]);
      }
      const [{ n }] = await q<{ n: number }>("select count(*)::int as n from members where project_id=$1 and is_admin", [id]);
      if (!n) throw new HttpError(409, "ต้องมีผู้ดูแลเหลืออย่างน้อยหนึ่งคน");
    });
  }
});
