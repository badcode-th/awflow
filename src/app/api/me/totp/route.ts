import { cookies } from "next/headers";
import { checkPassword, requireUser, sha256 } from "@/server/auth";
import { audit } from "@/server/audit";
import { sql, tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";
import { consumeTotpOrRecovery, decryptSecret, encryptSecret, hashRecoveryCode, matchingStep, newRecoveryCodes, newTotpSecret, totpAvailable, totpUri } from "@/server/totp";

export const GET = handle(async () => {
  const user = await requireUser();
  const [row] = await sql<{ totp_enabled: boolean; totp_recovery_codes: string[] | null }>("select totp_enabled,totp_recovery_codes from users where id=$1", [user.id]);
  return { enabled: Boolean(row?.totp_enabled), available: totpAvailable(), recoveryLeft: Array.isArray(row?.totp_recovery_codes) ? row.totp_recovery_codes.length : 0 };
});

export const POST = handle(async (req) => {
  const user = await requireUser();
  if (!totpAvailable()) throw new HttpError(409, "AWFLOW_SECRET ยังไม่ได้ตั้งค่า");
  const b = await body<Record<string, unknown>>(req), password = text(b.password, "รหัสผ่าน");
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [row] = await q<{ username: string; password_hash: string; totp_enabled: boolean }>("select username,password_hash,totp_enabled from users where id=$1 for update", [user.id]);
    if (!row || !(await checkPassword(password, row.password_hash))) throw new HttpError(401, "รหัสผ่านไม่ถูกต้อง");
    if (row.totp_enabled) throw new HttpError(409, "เปิดใช้ยืนยันสองชั้นอยู่แล้ว");
    const secret = newTotpSecret();
    await q("update users set totp_pending_secret=$2 where id=$1", [user.id, encryptSecret(secret)]);
    return { secret, uri: totpUri(row.username, secret) };
  });
});

export const PUT = handle(async (req) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req), code = text(b.code, "รหัสยืนยัน", 100).replace(/\s/g, "");
  const recoveryCodes = newRecoveryCodes();
  const result = await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [row] = await q<{ name: string; username: string; totp_enabled: boolean; totp_pending_secret: string | null }>("select name,username,totp_enabled,totp_pending_secret from users where id=$1 for update", [user.id]);
    if (!row?.totp_pending_secret) throw new HttpError(409, "ยังไม่ได้เริ่มตั้งค่ายืนยันสองชั้น");
    if (row.totp_enabled) throw new HttpError(409, "เปิดใช้ยืนยันสองชั้นอยู่แล้ว");
    const secret = decryptSecret(row.totp_pending_secret);
    const step = secret ? matchingStep(secret, code, null) : null;
    if (step === null) throw new HttpError(400, "รหัสยืนยันไม่ถูกต้อง");
    const currentToken = (await cookies()).get("awflow_session")?.value;
    const sessions = await q("delete from sessions where user_id=$1 and token_hash<>$2 returning token_hash", [user.id, currentToken ? sha256(currentToken) : ""]);
    await q("update users set totp_enabled=true,totp_secret=totp_pending_secret,totp_pending_secret=null,totp_last_step=$2,totp_recovery_codes=$3::jsonb where id=$1", [user.id, step, JSON.stringify(recoveryCodes.map(hashRecoveryCode))]);
    await audit(q, { action: "totp_enabled", topic: "account", actorId: user.id, actorName: row.name, target: row.username, detail: { ended: sessions.length } });
    return { sessions: sessions.length };
  });
  return { recoveryCodes, ended: result.sessions };
});

export const DELETE = handle(async (req) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req), password = text(b.password, "รหัสผ่าน"), code = text(b.code, "รหัสยืนยัน", 100).replace(/\s/g, "");
  return tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [row] = await q<{ name: string; username: string; password_hash: string; totp_enabled: boolean }>("select name,username,password_hash,totp_enabled from users where id=$1 for update", [user.id]);
    if (!row || !(await checkPassword(password, row.password_hash))) throw new HttpError(401, "รหัสผ่านไม่ถูกต้อง");
    const [settings] = await q<{ require_totp: boolean }>("select require_totp from org_settings where id=true for update");
    if (settings?.require_totp) throw new HttpError(409, "องค์กรบังคับใช้ยืนยันสองชั้นอยู่");
    if (!row.totp_enabled || !await consumeTotpOrRecovery(q, user.id, code)) throw new HttpError(400, "รหัสยืนยันไม่ถูกต้อง");
    await q("update users set totp_enabled=false,totp_secret=null,totp_pending_secret=null,totp_last_step=null,totp_recovery_codes='[]'::jsonb where id=$1", [user.id]);
    await audit(q, { action: "totp_disabled", topic: "account", actorId: user.id, actorName: row.name, target: row.username });
    return { ok: true };
  });
});
