import { requireUser } from "@/server/auth";
import { audit } from "@/server/audit";
import { sql, tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { mailAvailable, parseEmail } from "@/server/mail";

export const GET = handle(async () => {
  const u = await requireUser();
  const [row] = await sql<{ email: string | null; email_on: boolean }>("select email,email_on from users where id=$1", [u.id]);
  return { id: u.id, name: u.name, username: u.username, isAdmin: u.is_admin, isAuditor: Boolean(u.is_auditor), mustSetupTotp: Boolean(u.require_totp && !u.totp_enabled), email: row?.email ?? null, emailOn: row?.email_on ?? true, mailAvailable: mailAvailable() };
});

export const PATCH = handle(async (req) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req), keys = Object.keys(b);
  if (!keys.length || keys.some((key) => !["email", "emailOn"].includes(key))) throw new HttpError(400, "ข้อมูลอีเมลไม่ถูกต้อง");
  if (b.emailOn !== undefined && typeof b.emailOn !== "boolean") throw new HttpError(400, "ค่าการแจ้งอีเมลไม่ถูกต้อง");
  const email = b.email === undefined ? undefined : parseEmail(b.email, true);
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [before] = await q<{ name: string; email: string | null; email_on: boolean }>("select name,email,email_on from users where id=$1 for update", [u.id]);
    if (!before) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
    const after = { email: email === undefined ? before.email : email, emailOn: b.emailOn === undefined ? before.email_on : b.emailOn };
    if (after.email !== before.email || after.emailOn !== before.email_on) {
      await q("update users set email=$2,email_on=$3 where id=$1", [u.id, after.email, after.emailOn]);
      await audit(q, { action: "account_updated", topic: "account", actorId: u.id, actorName: before.name, target: before.name, detail: { before: { email: before.email, emailOn: before.email_on }, after } });
    }
  });
  return { ok: true };
});
