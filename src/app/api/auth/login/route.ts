import { checkPassword, hashPassword, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

const fails = new Map<string, { n: number; until: number }>();
let dummy: Promise<string> | undefined;

export const POST = handle(async (req) => {
  const b = await body<Record<string, unknown>>(req);
  const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const f = fails.get(username);
  if (f && f.n >= 5 && f.until > Date.now()) throw new HttpError(429, "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่");
  const [u] = await sql<{ id: string; password_hash: string }>("select id,password_hash from users where username=$1", [username]);
  // ตรวจกับค่าหลอกเมื่อไม่มีชื่อนี้ เพื่อให้ใช้เวลาเท่ากัน
  const ok = await checkPassword(text(b.password, "รหัสผ่าน"), u?.password_hash ?? (await (dummy ??= hashPassword("-"))));
  if (!u || !ok) {
    if (fails.size > 1000) fails.clear();
    fails.set(username, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 300_000 });
    throw new HttpError(401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  }
  fails.delete(username);
  await startSession(u.id);
});
