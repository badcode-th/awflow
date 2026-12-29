import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { handle, HttpError } from "@/server/http";
import { mailAvailable, sendTestMail } from "@/server/mail";

export const POST = handle(async () => {
  const u = await requireUser();
  if (!mailAvailable()) throw new HttpError(503, "ยังไม่ได้ตั้งค่าอีเมล");
  const result = await tx(async (q) => {
    const [row] = await q<{ email: string | null; mail_test_at: Date | null }>("select email,mail_test_at from users where id=$1 for update", [u.id]);
    if (!row?.email) throw new HttpError(400, "ยังไม่ได้ตั้งอีเมลของคุณ");
    if (row.mail_test_at && new Date(row.mail_test_at).getTime() > Date.now() - 60_000) throw new HttpError(429, "ส่งอีเมลทดสอบได้ทุก 1 นาที");
    await q("update users set mail_test_at=now() where id=$1", [u.id]);
    return { email: row.email };
  });
  try { await sendTestMail(result.email!, u.name); }
  catch {
    throw new HttpError(502, "ส่งอีเมลทดสอบไม่ได้");
  }
  return { ok: true };
});
