import { hashPassword, newId, registerKnownDevice, startSession } from "@/server/auth";
import { audit } from "@/server/audit";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

/** สร้างผู้ดูแลคนแรก ใช้ได้ครั้งเดียวตอนยังไม่มีบัญชีเลย */
export const POST = handle(async (req) => {
  const b = await body<Record<string, unknown>>(req);
  const password = text(b.password, "รหัสผ่าน");
  if (password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  const id = newId(), hash = await hashPassword(password);
  await tx(async (q) => {
    await q("lock table users in exclusive mode");
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from users");
    if (n) throw new HttpError(409, "ตั้งค่าไปแล้ว กรุณาเข้าสู่ระบบ");
    const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase(), name = text(b.name, "ชื่อที่แสดง", 60);
    await q("insert into users (id,username,name,password_hash,is_admin) values ($1,$2,$3,$4,true)", [id, username, name, hash]);
    await audit(q, { action: "account_created", topic: "account", actorId: id, actorName: name, target: name, detail: { username, isAdmin: true } });
  });
  await startSession(id);
  await registerKnownDevice(id);
});
