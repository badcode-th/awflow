import { cookies } from "next/headers";
import { audit } from "@/server/audit";
import { checkPassword, clearLoginAttempt, createSession, hashPassword, registerKnownDevice, requireUser, reserveLoginAttempt, setSessionCookie, sha256 } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

export const POST = handle(async (req) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req);
  const current = text(b.current, "รหัสผ่านปัจจุบัน"), next = text(b.next, "รหัสผ่านใหม่");
  if (next.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  if (current === next) throw new HttpError(400, "รหัสผ่านใหม่ต้องไม่ซ้ำรหัสผ่านเดิม");
  const bucket = `user:${user.id}`;
  if (!await reserveLoginAttempt(bucket)) throw new HttpError(429, "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่");
  const oldToken = (await cookies()).get("awflow_session")?.value;
  if (!oldToken) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
  let result: { session: { token: string; expires: Date }; ended: number };
  try {
    result = await tx(async (q) => {
      const [row] = await q<{ password_hash: string; disabled_at: Date | null }>("select password_hash,disabled_at from users where id=$1 for update", [user.id]);
      if (!row || row.disabled_at || !(await checkPassword(current, row.password_hash))) throw new HttpError(400, "รหัสผ่านปัจจุบันไม่ถูกต้อง", "wrong_current");
      const sessions = await q<{ token_hash: string }>("delete from sessions where user_id=$1 returning token_hash", [user.id]);
      if (!sessions.some((s) => s.token_hash === sha256(oldToken))) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
      await q("update users set password_hash=$2 where id=$1", [user.id, await hashPassword(next)]);
      await q("delete from known_devices where user_id=$1", [user.id]);
      const nextSession = await createSession(q, user.id);
      await clearLoginAttempt(q, bucket);
      await audit(q, { action: "password_changed", topic: "account", actorId: user.id, actorName: user.name, target: user.name, detail: { ended: sessions.length - 1 } });
      return { session: nextSession, ended: sessions.length - 1 };
    });
  } catch (e) {
    if (!(e instanceof HttpError) || e.code !== "wrong_current") throw e;
    throw new HttpError(400, "รหัสผ่านปัจจุบันไม่ถูกต้อง");
  }
  await setSessionCookie(result.session);
  await registerKnownDevice(user.id);
  return { ended: result.ended };
});
