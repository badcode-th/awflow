import { requireProjectAdmin, requireUser } from "@/server/auth";
import { newId } from "@/server/auth";
import { audit } from "@/server/audit";
import { json, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { validateEvents, validateWebhookUrl, webhookSecret } from "@/server/webhooks";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), projectId = (await params).id;
  await requireProjectAdmin(projectId, u);
  const b = await body<Record<string, unknown>>(req), url = await validateWebhookUrl(b.url), events = validateEvents(b.events);
  return tx(async (q) => {
    const [p] = await q<{ name: string; demo: boolean }>("select name,demo from projects where id=$1 for update", [projectId]);
    if (!p) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    if (p.demo) throw new HttpError(400, "โปรเจกต์ตัวอย่างใช้ webhook ไม่ได้");
    const [count] = await q<{ n: number }>("select count(*)::int as n from webhooks where project_id=$1", [projectId]);
    if ((count?.n ?? 0) >= 5) throw new HttpError(409, "โปรเจกต์หนึ่งมี webhook ได้ไม่เกิน 5 รายการ");
    const [same] = await q("select 1 from webhooks where project_id=$1 and url=$2", [projectId, url]);
    if (same) throw new HttpError(409, "มี webhook นี้อยู่แล้ว");
    const id = newId(), secret = webhookSecret();
    await q("insert into webhooks (id,project_id,url,secret,events) values ($1,$2,$3,$4,$5)", [id, projectId, url, secret, json(events)]);
    await audit(q, { action: "webhook_created", topic: "webhook", actorId: u.id, actorName: u.name, target: new URL(url).origin, projectId, projectName: p.name, detail: { events } });
    return { id, secret };
  });
});
