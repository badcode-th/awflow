import "server-only";
import { sha256 } from "./auth";
import { sql } from "./db";
import { HttpError } from "./http";

export async function requireMachine(req: Request) {
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const [m] = token ? await sql<{ id: string; project_id: string; project: string }>(
    `update machines m set last_seen_at=now() from projects p where p.id=m.project_id and m.token_hash=$1 and m.revoked_at is null
     and (m.owner_id is null or exists (select 1 from users u where u.id=m.owner_id and u.disabled_at is null and (u.expires_on is null or u.expires_on >= (now() at time zone 'Asia/Bangkok')::date)))
     returning m.id, m.project_id, p.name as project`, [sha256(token)]) : [];
  if (!m) throw new HttpError(401, "เครื่องนี้ไม่มีสิทธิ์");
  return m;
}
