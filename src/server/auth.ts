import "server-only";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { sql } from "./db";
import { HttpError } from "./http";

const scryptAsync = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = "awflow_session";
const DAYS = 7;

export interface User { id: string; username: string; name: string; is_admin: boolean }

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

export async function startSession(userId: string) {
  const token = newToken();
  const expires = new Date(Date.now() + DAYS * 864e5);
  await sql("delete from sessions where expires_at < now()");
  await sql("insert into sessions (token_hash, user_id, expires_at) values ($1,$2,$3)", [sha256(token), userId, expires.toISOString()]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", expires,
    secure: process.env.AWFLOW_INSECURE_COOKIE !== "1" && process.env.NODE_ENV === "production",
  });
}
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await sql("delete from sessions where token_hash=$1", [sha256(token)]);
  jar.delete(COOKIE);
}
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [u] = await sql<User>(
    "select u.id,u.username,u.name,u.is_admin from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now()",
    [sha256(token)]);
  return u ?? null;
}
export async function requireUser() {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
  return u;
}

export interface Membership { is_admin: boolean; roles: string[] }
/** ไม่บอกว่าโปรเจกต์มีอยู่ ถ้าคนถามไม่มีสิทธิ์ */
export async function requireMember(projectId: string, user: User): Promise<Membership> {
  const [m] = await sql<Membership>("select is_admin, roles from members where project_id=$1 and user_id=$2", [projectId, user.id]);
  if (!m) throw new HttpError(404, "ไม่พบข้อมูล หรือคุณไม่มีสิทธิ์ดู");
  return m;
}
export async function requireProjectAdmin(projectId: string, user: User) {
  const m = await requireMember(projectId, user);
  if (!m.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
  return m;
}
