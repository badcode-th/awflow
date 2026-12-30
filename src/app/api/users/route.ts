import { accountPage } from "@/server/accounts";
import { audit } from "@/server/audit";
import { hashPassword, newId, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";
import { pageQuery } from "@/server/page";
import { validExpiryDate } from "@/server/expiry";
import { parseEmail } from "@/server/mail";

const adminOnly = async () => {
  const u = await requireUser();
  if (!u.is_admin && !u.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return u;
};

export const GET = handle(async (req) => { await adminOnly(); const search = new URL(req.url).searchParams; return accountPage(search.get("q"), pageQuery(search)); });

export const POST = handle(async (req) => {
  const actor = await adminOnly();
  const b = await body<Record<string, unknown>>(req);
  const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const name = text(b.name, "ชื่อที่แสดง", 60);
  const password = text(b.password, "รหัสผ่าน");
  const email = b.email === undefined ? null : parseEmail(b.email, true);
  if (b.emailOn !== undefined && typeof b.emailOn !== "boolean") throw new HttpError(400, "ค่าการแจ้งอีเมลไม่ถูกต้อง");
  if (password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  if (b.isAdmin !== undefined && typeof b.isAdmin !== "boolean") throw new HttpError(400, "ค่าผู้ดูแลระบบไม่ถูกต้อง");
  if (b.isAuditor !== undefined && typeof b.isAuditor !== "boolean") throw new HttpError(400, "ค่าผู้ตรวจสอบไม่ถูกต้อง");
  if (b.isAuditor === true && b.isAdmin === true) throw new HttpError(409, "บัญชีผู้ตรวจสอบเป็นผู้ดูแลระบบไม่ได้");
  const expiresOn = b.expiresOn === null ? null : b.expiresOn === undefined ? null : validExpiryDate(b.expiresOn) ? b.expiresOn : (() => { throw new HttpError(400, "วันหมดอายุไม่ถูกต้อง"); })();
  if (expiresOn && expiresOn < new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)) throw new HttpError(400, "วันหมดอายุห้ามเป็นอดีต");
  const id = newId();
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    await q("select id from users where id=$1 for update", [actor.id]);
    const [actorRow] = await q<{ disabled_at: Date | null; is_admin: boolean; is_auditor: boolean }>("select disabled_at,is_admin,is_auditor from users where id=$1", [actor.id]);
    if (!actorRow || actorRow.disabled_at || !actorRow.is_admin || actorRow.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
    const rows = await q("insert into users (id,username,name,password_hash,is_admin,is_auditor,expires_on,email,email_on) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (username) do nothing returning id", [id, username, name, await hashPassword(password), Boolean(b.isAdmin), Boolean(b.isAuditor), expiresOn, email, b.emailOn ?? true]);
    if (!rows.length) throw new HttpError(409, "มีชื่อผู้ใช้นี้แล้ว");
    await audit(q, { action: "account_created", topic: "account", actorId: actor.id, actorName: actor.name, target: name, detail: { username, isAdmin: Boolean(b.isAdmin), isAuditor: Boolean(b.isAuditor), expiresOn } });
  });
  return { id };
});
