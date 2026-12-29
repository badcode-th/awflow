import { requireProjectAdmin, requireUser } from "@/server/auth";
import { sql, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { revokeMachines } from "@/server/access";
import { handle, HttpError } from "@/server/http";
import { changeMachineAccepts } from "@/server/machines";
import { body } from "@/server/http";

export const DELETE = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  const [m] = await sql<{ project_id: string }>("select project_id from machines where id=$1", [id]);
  if (!m) throw new HttpError(404, "ไม่พบเครื่องนี้");
  await requireProjectAdmin(m.project_id, u);
  await tx(async (q) => {
    await q("select 1 from projects where id=$1 for update", [m.project_id]);
    const [actor] = await q<{ disabled_at: Date | null }>("select disabled_at from users where id=$1 for update", [u.id]);
    const [member] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2 for update", [m.project_id, u.id]);
    if (!actor || actor.disabled_at || !member?.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    const result = await revokeMachines(q, [id]);
    const [project] = await q<{ name: string }>("select name from projects where id=$1", [m.project_id]);
    const [machine] = await q<{ name: string; owner: string | null }>("select m.name,u.name as owner from machines m left join users u on u.id=m.owner_id where m.id=$1", [id]);
    if (result.machines && machine) await audit(q, { action: "machine_revoked", topic: "machine", actorId: u.id, actorName: u.name, target: machine.name, projectId: m.project_id, projectName: project?.name, detail: { owner: machine.owner, reason: "manual" } });
  });
});

export const PATCH = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req);
  return changeMachineAccepts((await params).id, u, b.accepts as never);
});
