import { hashPassword, newId, requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

export const POST = handle(async (req) => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเพิ่มคนได้");
  const b = await body<Record<string, unknown>>(req);
  const password = text(b.password, "รหัสผ่าน");
  if (password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  const id = newId();
  const rows = await sql("insert into users (id,username,name,password_hash) values ($1,$2,$3,$4) on conflict (username) do nothing returning id",
    [id, text(b.username, "ชื่อผู้ใช้", 60).toLowerCase(), text(b.name, "ชื่อที่แสดง", 60), await hashPassword(password)]);
  if (!rows.length) throw new HttpError(409, "มีชื่อผู้ใช้นี้แล้ว");
  return { id };
});
