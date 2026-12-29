import { checkPassword, clearLoginAttempt, requireUser, reserveLoginAttempt } from "@/server/auth";
import { decide } from "@/server/core";
import { body, handle, HttpError, text } from "@/server/http";
import { scheduleWebhookSend } from "@/server/webhooks";
import { sql } from "@/server/db";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const gateId = (await params).id;
  const b = await body<Record<string, unknown>>(req);
  if (b.kind !== "approve" && b.kind !== "change") throw new HttpError(400, "ผลไม่ถูกต้อง");
  if (b.kind === "approve") {
    const [policy] = await sql<{ demo: boolean; password_hash: string; confirm_password: boolean }>("select p.demo,u.password_hash,os.confirm_password from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id join users u on u.id=$2 cross join org_settings os where g.id=$1", [gateId, user.id]);
    if (!policy?.demo && policy?.confirm_password) {
      if (typeof b.password !== "string" || !b.password) throw new HttpError(428, "ต้องยืนยันรหัสผ่าน", "password");
      if (!await reserveLoginAttempt(`user:${user.id}`) || !await checkPassword(b.password, policy.password_hash)) throw new HttpError(403, "รหัสผ่านไม่ถูกต้อง", "password");
      await clearLoginAttempt(sql, `user:${user.id}`);
    }
  }
  if (b.comments !== undefined && (!Array.isArray(b.comments) || !b.comments.every((id) => typeof id === "string"))) throw new HttpError(400, "ความเห็นไม่ถูกต้อง");
  const comments = b.kind === "change" ? b.comments as string[] | undefined : [];
  let note = "";
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string" || b.note.length > 4000) throw new HttpError(400, "สิ่งที่อยากให้แก้ยาวเกิน 4000 ตัวอักษร");
    note = b.note.trim();
  }
  const result = await decide(gateId, user, {
    kind: b.kind, digest: text(b.digest, "รหัสฉบับ"), note: b.kind === "change" ? note : null, comments,
  });
  scheduleWebhookSend();
  return result;
});
