import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Sql } from "./db";
import { HttpError } from "./http";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const secretKey = () => {
  const secret = process.env.AWFLOW_SECRET;
  return secret && secret.length >= 32 ? createHash("sha256").update(secret).digest() : null;
};

export const totpAvailable = () => secretKey() !== null;

const requireSecretKey = () => secretKey() ?? (() => { throw new HttpError(409, "AWFLOW_SECRET ยังไม่ได้ตั้งค่า"); })();

export const encodeBase32 = (value: Buffer) => {
  let bits = 0, count = 0, out = "";
  for (const byte of value) {
    bits = (bits << 8) | byte;
    count += 8;
    while (count >= 5) { count -= 5; out += alphabet[(bits >>> count) & 31]; }
  }
  if (count) out += alphabet[(bits << (5 - count)) & 31];
  return out;
};

const decodeBase32 = (value: string) => {
  let bits = 0, count = 0;
  const out: number[] = [];
  for (const char of value.replace(/=+$/, "").toUpperCase()) {
    const n = alphabet.indexOf(char);
    if (n < 0) return null;
    bits = (bits << 5) | n;
    count += 5;
    if (count >= 8) { count -= 8; out.push((bits >>> count) & 255); }
  }
  return Buffer.from(out);
};

export const encryptSecret = (plain: string) => {
  const key = requireSecretKey(), iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
};

const decryptSecret = (value: string | null | undefined) => {
  const key = secretKey();
  if (!key || !value) return null;
  const [ivText, tagText, bodyText] = value.split(".");
  if (!ivText || !tagText || !bodyText) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
    decipher.setAuthTag(Buffer.from(tagText, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(bodyText, "base64url")), decipher.final()]).toString("utf8");
  } catch { return null; }
};

const safeCodeEqual = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const codeFor = (secret: string, step: number) => {
  const decoded = decodeBase32(secret);
  if (!decoded) return null;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decoded).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(number % 1_000_000).padStart(6, "0");
};

const stepNow = () => Math.floor(Date.now() / 30_000);

export const matchingStep = (secret: string, code: string, lastStep: number | null) => {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepNow();
  for (const step of [current - 1, current, current + 1]) {
    if (step <= (lastStep ?? -1)) continue;
    const expected = codeFor(secret, step);
    if (expected && safeCodeEqual(expected, code)) return step;
  }
  return null;
};

export const hashRecoveryCode = (code: string) => createHash("sha256").update(code).digest("hex");

export const newRecoveryCodes = () => Array.from({ length: 10 }, () => randomBytes(8).toString("hex"));

export const newTotpSecret = () => encodeBase32(randomBytes(20));

export const totpUri = (username: string, secret: string) => `otpauth://totp/awflow:${encodeURIComponent(username)}?secret=${secret}&issuer=awflow`;

export async function consumeTotpOrRecovery(q: Sql, userId: string, code: string) {
  const [row] = await q<{ totp_enabled: boolean; totp_secret: string | null; totp_last_step: number | string | null; totp_recovery_codes: string[] | null }>(
    "select totp_enabled,totp_secret,totp_last_step,totp_recovery_codes from users where id=$1 for update", [userId]);
  if (!row?.totp_enabled) return false;
  const lastStep = row.totp_last_step === null ? null : Number(row.totp_last_step);
  const secret = decryptSecret(row.totp_secret);
  const step = secret ? matchingStep(secret, code.trim(), lastStep) : null;
  if (step !== null) {
    await q("update users set totp_last_step=$2 where id=$1", [userId, step]);
    return true;
  }
  const hashes = Array.isArray(row.totp_recovery_codes) ? row.totp_recovery_codes : [];
  const hash = hashRecoveryCode(code.trim());
  const index = hashes.findIndex((item) => safeCodeEqual(item, hash));
  if (index < 0) return false;
  await q("update users set totp_recovery_codes=$2::jsonb where id=$1", [userId, JSON.stringify(hashes.filter((_, i) => i !== index))]);
  return true;
}

export { decryptSecret };
