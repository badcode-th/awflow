import { accountItems } from "@/server/accounts";
import { audit } from "@/server/audit";
import { hashPassword, newId, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

const adminOnly = async () => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return u;
};

export const GET = handle(async () => { await adminOnly(); return accountItems(); });

export const POST = handle(async (req) => {
  const actor = await adminOnly();
  const b = await body<Record<string, unknown>>(req);
  const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const name = text(b.name, "ชื่อที่แสดง", 60);
  const password = text(b.password, "รหัสผ่าน");
  if (password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  if (b.isAdmin !== undefined && typeof b.isAdmin !== "boolean") throw new HttpError(400, "ค่าผู้ดูแลระบบไม่ถูกต้อง");
  const id = newId();
  await tx(async (q) => {
    const rows = await q("insert into users (id,username,name,password_hash,is_admin) values ($1,$2,$3,$4,$5) on conflict (username) do nothing returning id", [id, username, name, await hashPassword(password), Boolean(b.isAdmin)]);
    if (!rows.length) throw new HttpError(409, "มีชื่อผู้ใช้นี้แล้ว");
    await audit(q, { action: "account_created", topic: "account", actorId: actor.id, actorName: actor.name, target: name, detail: { username, isAdmin: Boolean(b.isAdmin) } });
  });
  return { id };
});
