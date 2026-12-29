import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { handle, HttpError } from "@/server/http";
import { scheduleWebhookSend, testPayload } from "@/server/webhooks";
import { newId } from "@/server/auth";
import { json } from "@/server/db";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle<Ctx>(async (_req, { params }) => {
  const u = await requireUser(), id = (await params).id;
  await tx(async (q) => {
    const [w] = await q<{ project_id: string; project: string; url: string; enabled: boolean }>("select w.project_id,p.name as project,w.url,w.enabled from webhooks w join projects p on p.id=w.project_id where w.id=$1 for update", [id]);
    if (!w) throw new HttpError(404, "ไม่พบ webhook นี้");
    const [m] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [w.project_id, u.id]);
    if (!m?.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    await q("insert into webhook_jobs (id,webhook_id,event,payload) values ($1,$2,'test',$3)", [newId(), id, json(testPayload(w.project, w.project_id))]);
  });
  scheduleWebhookSend();
  return { ok: true };
});
