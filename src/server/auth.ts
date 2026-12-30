import "server-only";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies, headers } from "next/headers";
import { sql, type Sql } from "./db";
import { HttpError } from "./http";
import { tx } from "./db";
import { audit } from "./audit";
import { expireAccounts } from "./expiry";
import { forwardedIpFromHeaders, requestContext, requestIp } from "./http";
import { networkAllows } from "./network";

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = "awflow_session";
const DEVICE_COOKIE = "awflow_device";
const DAYS = 7;
const DEVICE_DAYS = 180;

export interface User { id: string; username: string; name: string; is_admin: boolean; is_auditor?: boolean; totp_enabled?: boolean; require_totp?: boolean; must_setup_totp?: boolean }

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const newId = () => randomUUID();

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}
export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scryptAsync(password, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}

const secureCookie = () => process.env.AWFLOW_INSECURE_COOKIE !== "1" && process.env.NODE_ENV === "production";
const deviceTokens = (value: string | undefined) => value?.split(".").filter(Boolean).slice(0, 5) ?? [];

export async function knownDevice(userId: string, q: Sql = sql) {
  const jar = await cookies();
  const tokens = deviceTokens(jar.get(DEVICE_COOKIE)?.value);
  await q("delete from known_devices where last_used_at < now() - interval '180 days'");
  if (!tokens.length) return null;
  const hashes = tokens.map(sha256);
  const rows = await q<{ token_hash: string }>("select token_hash from known_devices where user_id=$1 and token_hash=any($2::text[])", [userId, hashes]);
  const row = rows.find((x) => hashes.includes(x.token_hash));
  if (!row) return null;
  const token = tokens[hashes.indexOf(row.token_hash)];
  await q("update known_devices set last_used_at=now() where token_hash=$1", [row.token_hash]);
  return { token, tokenHash: row.token_hash };
}

export async function registerKnownDevice(userId: string) {
  const jar = await cookies();
  const tokens = deviceTokens(jar.get(DEVICE_COOKIE)?.value);
  await sql("delete from known_devices where last_used_at < now() - interval '180 days'");
  const hashes = tokens.map(sha256);
  const rows = hashes.length ? await sql<{ token_hash: string; user_id: string }>("select token_hash,user_id from known_devices where token_hash=any($1::text[])", [hashes]) : [];
  const own = rows.find((x) => x.user_id === userId);
  if (own) {
    await sql("update known_devices set last_used_at=now() where token_hash=$1", [own.token_hash]);
    return tokens[hashes.indexOf(own.token_hash)];
  }
  const token = newToken(), tokenHash = sha256(token);
  await sql("insert into known_devices (token_hash,user_id) values ($1,$2)", [tokenHash, userId]);
  const valid = tokens.filter((_, i) => rows.some((x) => x.token_hash === hashes[i]));
  const expires = new Date(Date.now() + DEVICE_DAYS * 864e5);
  jar.set(DEVICE_COOKIE, [token, ...valid].slice(0, 5).join("."), {
    httpOnly: true, sameSite: "lax", path: "/api", expires, secure: secureCookie(),
  });
  return token;
}

export async function reserveLoginAttempt(bucket: string) {
  return tx(async (q) => {
    await q("delete from login_attempts where until <= now()");
    const [row] = await q<{ n: number }>(`insert into login_attempts (bucket,n,until) values ($1,1,now()+interval '5 minutes')
      on conflict (bucket) do update set
        n=login_attempts.n+1
      where login_attempts.until > now() and login_attempts.n < 5
      returning n`, [bucket]);
    return row !== undefined;
  });
}

export async function clearLoginAttempt(q: Sql, bucket: string) {
  await q("delete from login_attempts where bucket=$1", [bucket]);
}

export async function createSession(q: Sql, userId: string) {
  const token = newToken();
  const expires = new Date(Date.now() + DAYS * 864e5);
  await q("delete from sessions where expires_at < now()");
  await q("insert into sessions (token_hash, user_id, expires_at,last_seen_at) values ($1,$2,$3,now())", [sha256(token), userId, expires.toISOString()]);
  return { token, expires };
}
export async function setSessionCookie(session: { token: string; expires: Date }) {
  (await cookies()).set(COOKIE, session.token, {
    httpOnly: true, sameSite: "lax", path: "/", expires: session.expires,
    secure: secureCookie(),
  });
}
export async function startSession(userId: string) {
  const session = await createSession(sql, userId);
  await setSessionCookie(session);
  return session;
}
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await tx(async (q) => {
    const [u] = await q<User>("select u.id,u.name,u.username,u.is_admin from sessions s join users u on u.id=s.user_id where s.token_hash=$1", [sha256(token)]);
    await q("delete from sessions where token_hash=$1", [sha256(token)]);
    if (u) await audit(q, { action: "logout", topic: "login", actorId: u.id, actorName: u.name, target: u.username });
  });
  jar.delete(COOKIE);
}
export async function currentUser(): Promise<User | null> {
  await expireAccounts();
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [u] = await sql<User & { session_last_seen: Date; idle_minutes: number | null; idle_started_at: Date | null; require_totp: boolean; allowed_networks: string[] | null }>(
    `select u.id,u.username,u.name,u.is_admin,u.is_auditor,u.totp_enabled,s.last_seen_at as session_last_seen,os.idle_minutes,os.idle_started_at,os.require_totp,os.allowed_networks
     from sessions s join users u on u.id=s.user_id cross join org_settings os
     where s.token_hash=$1 and s.expires_at>now() and u.disabled_at is null
       and (u.expires_on is null or u.expires_on >= (now() at time zone 'Asia/Bangkok')::date)`,
    [sha256(token)]);
  if (!u) return null;
  const allowedNetworks = Array.isArray(u.allowed_networks) ? u.allowed_networks : [];
  const storedIp = requestIp.getStore();
  let clientIp = storedIp;
  if (allowedNetworks.length && storedIp === undefined) {
    try { clientIp = forwardedIpFromHeaders((await headers()) as unknown as Pick<Headers, "get">); } catch { clientIp = null; }
  }
  if (!networkAllows(allowedNetworks, clientIp)) throw new HttpError(403, "เครือข่ายนี้ไม่ได้รับอนุญาต", "network");
  if (u.idle_minutes !== null && new Date(u.session_last_seen).getTime() < Math.max(new Date(u.idle_started_at ?? 0).getTime(), Date.now() - u.idle_minutes * 60_000)) {
    await sql("delete from sessions where token_hash=$1", [sha256(token)]);
    return null;
  }
  await sql("update users set last_seen_at=now() where id=$1 and (last_seen_at is null or last_seen_at < now() - interval '1 minute')", [u.id]);
  const request = requestContext.getStore();
  if (request?.active) await sql("update sessions set last_seen_at=now() where token_hash=$1 and last_seen_at < now() - interval '1 minute'", [sha256(token)]);
  return u;
}
export async function requireUser() {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
  const request = requestContext.getStore();
  if (u.is_auditor && request && request.method !== "GET" && !["/api/auth/logout", "/api/me", "/api/me/totp", "/api/me/test-mail", "/api/me/password", "/api/me/notices"].includes(request.path)) throw new HttpError(403, "บัญชีผู้ตรวจสอบดูได้อย่างเดียว");
  if (u.require_totp && !u.totp_enabled && request && !["/api/me", "/api/me/totp", "/api/auth/logout", "/api/me/password"].includes(request.path)) throw new HttpError(403, "ต้องตั้งค่ายืนยันสองชั้นก่อนใช้งาน", "totp_setup");
  return u;
}

export interface Membership { is_admin: boolean; roles: string[] }
/** ผู้ดูแลระบบและผู้ตรวจสอบเปิดดูได้ทุกโปรเจกต์ การแก้และอนุมัติยังต้องเป็นสมาชิก */
export const seesAll = (user: Pick<User, "is_admin" | "is_auditor">) => Boolean(user.is_admin || user.is_auditor);
/** ไม่บอกว่าโปรเจกต์มีอยู่ ถ้าคนถามไม่มีสิทธิ์ */
export async function requireMember(projectId: string, user: User): Promise<Membership> {
  const [m] = await sql<Membership>("select is_admin, roles from members where project_id=$1 and user_id=$2", [projectId, user.id]);
  // เส้นทางที่แก้ข้อมูลต้องเช็คสมาชิกหรือ requireProjectAdmin เอง ค่านี้ให้แค่อ่าน
  if (!m && seesAll(user) && (await sql("select 1 from projects where id=$1", [projectId])).length) return { is_admin: false, roles: [] };
  if (!m) throw new HttpError(404, "ไม่พบข้อมูล หรือคุณไม่มีสิทธิ์ดู");
  return m;
}
export async function requireProjectAdmin(projectId: string, user: User) {
  const m = await requireMember(projectId, user);
  if (!m.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
  return m;
}
