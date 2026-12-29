import { requireUser } from "@/server/auth";
import { audit } from "@/server/audit";
import { json, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { validateEvents, validateWebhookUrl } from "@/server/webhooks";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle<Ctx>(async (req, { params }) => {
  const u = await requireUser(), id = (await params).id, b = await body<Record<string, unknown>>(req);
  const newUrl = b.url === undefined ? null : await validateWebhookUrl(b.url);
  return tx(async (q) => {
    const [w] = await q<{ id: string; project_id: string; project: string; url: string; events: string[]; enabled: boolean }>("select w.*,p.name as project from webhooks w join projects p on p.id=w.project_id where w.id=$1 for update", [id]);
    if (!w) throw new HttpError(404, "ไม่พบ webhook นี้");
    const [m] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [w.project_id, u.id]);
    if (!m?.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    const nextUrl = newUrl ?? w.url, nextEvents = b.events === undefined ? w.events : validateEvents(b.events), enabled = b.enabled === undefined ? w.enabled : b.enabled;
    if (typeof enabled !== "boolean") throw new HttpError(400, "สถานะ webhook ไม่ถูกต้อง");
    await q("update webhooks set url=$2,events=$3,enabled=$4 where id=$1", [id, nextUrl, json(nextEvents), enabled]);
    await audit(q, { action: "webhook_updated", topic: "webhook", actorId: u.id, actorName: u.name, target: new URL(nextUrl).origin, projectId: w.project_id, projectName: w.project, detail: { before: { url: new URL(w.url).origin, events: w.events, enabled: w.enabled }, after: { url: new URL(nextUrl).origin, events: nextEvents, enabled } } });
    return { ok: true };
  });
});

export const DELETE = handle<Ctx>(async (_req, { params }) => {
  const u = await requireUser(), id = (await params).id;
  return tx(async (q) => {
    const [w] = await q<{ project_id: string; project: string; url: string }>("select w.project_id,p.name as project,w.url from webhooks w join projects p on p.id=w.project_id where w.id=$1 for update", [id]);
    if (!w) throw new HttpError(404, "ไม่พบ webhook นี้");
    const [m] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [w.project_id, u.id]);
    if (!m?.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    await q("delete from webhooks where id=$1", [id]);
    await audit(q, { action: "webhook_deleted", topic: "webhook", actorId: u.id, actorName: u.name, target: new URL(w.url).origin, projectId: w.project_id, projectName: w.project, detail: {} });
    return { ok: true };
  });
});
