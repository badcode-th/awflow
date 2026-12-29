import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { handle, HttpError } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (_req, { params }: Ctx) => {
  const actor = await requireUser();
  if (!actor.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  const id = (await params).id;
  if (id === actor.id) throw new HttpError(409, "รีเซ็ตยืนยันสองชั้นของตัวเองไม่ได้");
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    await q("select id from users where id=any($1::text[]) order by id for update", [[actor.id, id]]);
    const [target] = await q<{ id: string; name: string; username: string }>("select id,name,username from users where id=$1", [id]);
    if (!target) throw new HttpError(404, "ไม่พบบัญชีนี้");
    const sessions = await q("delete from sessions where user_id=$1 returning token_hash", [id]);
    await q("delete from known_devices where user_id=$1", [id]);
    await q("update users set totp_enabled=false,totp_secret=null,totp_pending_secret=null,totp_last_step=null,totp_recovery_codes='[]'::jsonb where id=$1", [id]);
    await audit(q, { action: "totp_reset", topic: "account", actorId: actor.id, actorName: actor.name, target: target.name, detail: { ended: sessions.length } });
    return { ended: sessions.length };
  });
});
