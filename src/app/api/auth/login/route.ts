import { checkPassword, clearLoginAttempt, createSession, hashPassword, knownDevice, registerKnownDevice, reserveLoginAttempt, setSessionCookie, sha256 } from "@/server/auth";
import { sql, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { body, handle, HttpError, text } from "@/server/http";
import { accountIsExpired, expireAccounts } from "@/server/expiry";
import { consumeTotpOrRecovery } from "@/server/totp";
import { enforceNetwork } from "@/server/network";

let dummy: Promise<string> | undefined;

export const POST = handle(async (req) => {
  await expireAccounts();
  await enforceNetwork();
  const b = await body<Record<string, unknown>>(req);
  const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const password = text(b.password, "รหัสผ่าน");
  const [u] = await sql<{ id: string; name: string; password_hash: string; disabled_at: Date | null; expires_on: string | null }>("select id,name,password_hash,disabled_at,expires_on::text as expires_on from users where username=$1", [username]);
  const device = u ? await knownDevice(u.id) : null;
  const bucket = device?.tokenHash ?? sha256(username);
  if (!await reserveLoginAttempt(bucket)) throw new HttpError(429, "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่");
  // ตรวจกับค่าหลอกเมื่อไม่มีชื่อนี้ เพื่อให้ใช้เวลาเท่ากัน
  const ok = await checkPassword(password, u?.password_hash ?? (await (dummy ??= hashPassword("-"))));
  if (!u || !ok) {
    await tx(async (q) => audit(q, { action: "login_failed", topic: "login", actorId: u?.id ?? null, actorName: u?.name ?? "ไม่รู้จัก", target: u ? username : null }));
    throw new HttpError(401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  }
  if (u.disabled_at || accountIsExpired(u.expires_on)) {
    await tx(async (q) => audit(q, { action: "login_failed", topic: "login", actorId: u.id, actorName: u.name, target: username, detail: { reason: "disabled" } }));
    throw new HttpError(403, "บัญชีนี้ถูกปิด ติดต่อผู้ดูแลระบบ");
  }
  const session = await tx(async (q) => {
    const [current] = await q<{ id: string; name: string; username: string; password_hash: string; disabled_at: Date | null; expires_on: string | null; totp_enabled: boolean }>("select id,name,username,password_hash,disabled_at,expires_on::text as expires_on,totp_enabled from users where id=$1 for update", [u.id]);
    if (!current) throw new HttpError(401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    if (current.disabled_at || accountIsExpired(current.expires_on)) {
      await audit(q, { action: "login_failed", topic: "login", actorId: u.id, actorName: current.name, target: current.username, detail: { reason: "disabled" } });
      return { disabled: true as const };
    }
    if (current.password_hash !== u.password_hash) throw new HttpError(401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    const code = typeof b.code === "string" ? b.code.trim() : "";
    if (current.totp_enabled) {
      if (!code) return { totp: true as const }; // ขั้นปกติของการเข้า ไม่ใช่การเข้าไม่สำเร็จ
      if (!await consumeTotpOrRecovery(q, u.id, code)) {
        await audit(q, { action: "login_failed", topic: "login", actorId: u.id, actorName: current.name, target: current.username, detail: { reason: "totp_failed" } });
        return { totpFailed: true as const };
      }
    }
    const result = await createSession(q, u.id);
    await clearLoginAttempt(q, bucket);
    await audit(q, { action: "login", topic: "login", actorId: u.id, actorName: current.name, target: current.username });
    return result;
  });
  if ("disabled" in session) throw new HttpError(403, "บัญชีนี้ถูกปิด ติดต่อผู้ดูแลระบบ");
  if ("totp" in session) throw new HttpError(401, "ต้องกรอกรหัสยืนยันสองชั้น", "totp");
  if ("totpFailed" in session) throw new HttpError(401, "รหัสยืนยันไม่ถูกต้อง", "totp");
  await setSessionCookie(session);
  await registerKnownDevice(u.id);
});
