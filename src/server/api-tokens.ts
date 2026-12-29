import "server-only";
import type { ApiToken } from "@/lib/types";
import { audit } from "./audit";
import { newId, newToken, requireUser, sha256, type User } from "./auth";
import { sql, tx } from "./db";
import { HttpError, text } from "./http";
import { validExpiryDate } from "./expiry";

const iso = (value: Date | string | null | undefined) => value ? new Date(value).toISOString() : null;
const systemAdmin = async () => {
  const user = await requireUser();
  if (!user.is_admin || user.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return user;
};

export const requireSystemAdmin = systemAdmin;

type TokenRow = { id: string; name: string; created_by: string; creator_name: string; created_at: Date | string; last_used_at: Date | string | null; expires_on: string | null; revoked_at: Date | string | null; project_ids: string[] | null };
const view = (row: TokenRow): ApiToken => ({
  id: row.id, name: row.name, createdBy: row.creator_name, createdAt: iso(row.created_at)!, lastUsedAt: iso(row.last_used_at),
  expiresOn: row.expires_on, projectIds: row.project_ids,
});

export async function listApiTokens() {
  const rows = await sql<TokenRow>(`select t.id,t.name,t.created_by,u.name as creator_name,t.created_at,t.last_used_at,
    t.expires_on::text as expires_on,t.revoked_at,t.project_ids from api_tokens t join users u on u.id=t.created_by where t.revoked_at is null order by t.created_at desc,t.id`, []);
  return rows.map(view);
}

export async function createApiToken(actor: User, input: Record<string, unknown>) {
  const name = text(input.name, "ชื่อรหัส API", 80);
  const expiresOn = input.expiresOn === undefined || input.expiresOn === null ? null : validExpiryDate(input.expiresOn) ? input.expiresOn : (() => { throw new HttpError(400, "วันหมดอายุไม่ถูกต้อง"); })();
  if (expiresOn && expiresOn < new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)) throw new HttpError(400, "วันหมดอายุห้ามเป็นอดีต");
  const rawProjectIds = input.projectIds;
  const projectIds = rawProjectIds === undefined || rawProjectIds === null ? null : Array.isArray(rawProjectIds) && rawProjectIds.every((value) => typeof value === "string" && value.length > 0) ? [...new Set(rawProjectIds as string[])] : (() => { throw new HttpError(400, "ข้อมูลรหัส APIไม่ถูกต้อง"); })();
  const id = newId(), token = `awf_${newToken()}`;
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [current] = await q<{ id: string; name: string; is_admin: boolean; is_auditor: boolean; disabled_at: Date | null }>("select id,name,is_admin,is_auditor,disabled_at from users where id=$1 for update", [actor.id]);
    if (!current || current.disabled_at || !current.is_admin || current.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
    if (projectIds !== null) {
      const rows = await q<{ id: string }>("select id from projects where id=any($1::text[]) and not demo order by id for update", [projectIds]);
      if (rows.length !== projectIds.length) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
    }
    await q("insert into api_tokens (id,name,token_hash,created_by,expires_on,project_ids) values ($1,$2,$3,$4,$5,$6)", [id, name, sha256(token), actor.id, expiresOn, projectIds === null ? null : JSON.stringify(projectIds)]);
    await audit(q, { action: "token_created", topic: "token", actorId: actor.id, actorName: actor.name, target: name, detail: { expiresOn, projectIds } });
  });
  return { id, token };
}

export async function revokeApiToken(actor: User, id: string) {
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock($1)", [738424]);
    const [current] = await q<{ is_admin: boolean; is_auditor: boolean; disabled_at: Date | null }>("select is_admin,is_auditor,disabled_at from users where id=$1 for update", [actor.id]);
    if (!current || current.disabled_at || !current.is_admin || current.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
    const [token] = await q<{ id: string; name: string; revoked_at: Date | null }>("select id,name,revoked_at from api_tokens where id=$1 for update", [id]);
    if (!token) throw new HttpError(404, "ไม่พบรหัส APIนี้");
    if (token.revoked_at) return;
    await q("update api_tokens set revoked_at=now() where id=$1", [id]);
    await audit(q, { action: "token_revoked", topic: "token", actorId: actor.id, actorName: actor.name, target: token.name, detail: {} });
  });
  return { ok: true };
}

export interface ApiTokenAccess { id: string; projectIds: string[] | null }
export interface ApiTokenAuth { access: ApiTokenAccess | null; status: "ok" | "invalid" | "limited"; retryAfter?: number }

export async function authenticateApiToken(req: Request): Promise<ApiTokenAuth> {
  const header = req.headers.get("authorization");
  if (!header || !/^Bearer awf_[A-Za-z0-9_-]+$/.test(header)) return { access: null, status: "invalid" };
  const raw = header.slice("Bearer ".length);
  return tx(async (q) => {
    const [row] = await q<{ id: string; project_ids: string[] | null }>(`select t.id,t.project_ids from api_tokens t join users u on u.id=t.created_by
      where t.token_hash=$1 and t.revoked_at is null and u.is_admin and not u.is_auditor and u.disabled_at is null
        and (u.expires_on is null or u.expires_on >= (now() at time zone 'Asia/Bangkok')::date)
        and (t.expires_on is null or t.expires_on >= (now() at time zone 'Asia/Bangkok')::date) for update of t`, [sha256(raw)]);
    if (!row) return { access: null, status: "invalid" } as const;
    const [now] = await q<{ window_start: string }>("select date_trunc('minute',now())::text as window_start");
    const [rate] = await q<{ window_start: string; request_count: number }>("select window_start::text as window_start,request_count from api_token_rate_limits where token_id=$1 for update", [row.id]);
    const current = new Date(now.window_start).getTime();
    if (rate && new Date(rate.window_start).getTime() === current && rate.request_count >= 120) {
      const retryAfter = Math.max(1, Math.ceil((current + 60_000 - Date.now()) / 1000));
      return { access: null, status: "limited", retryAfter } as const;
    }
    if (!rate) await q("insert into api_token_rate_limits (token_id,window_start,request_count) values ($1,$2,1)", [row.id, now.window_start]);
    else if (new Date(rate.window_start).getTime() !== current) await q("update api_token_rate_limits set window_start=$2,request_count=1 where token_id=$1", [row.id, now.window_start]);
    else await q("update api_token_rate_limits set request_count=request_count+1 where token_id=$1", [row.id]);
    await q("update api_tokens set last_used_at=now() where id=$1", [row.id]);
    return { access: { id: row.id, projectIds: row.project_ids }, status: "ok" } as const;
  });
}

