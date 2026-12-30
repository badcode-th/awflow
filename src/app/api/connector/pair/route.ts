import { newId, newToken, sha256 } from "@/server/auth";
import { tx } from "@/server/db";
import { audit } from "@/server/audit";
import { body, handle, HttpError, text } from "@/server/http";

export const POST = handle(async (req) => {
  const b = await body<Record<string, unknown>>(req);
  const code = text(b.code, "รหัสจับคู่").toUpperCase(), name = text(b.name, "ชื่อเครื่อง", 80);
  const token = newToken();
  return tx(async (q) => {
    const [found] = await q<{ project_id: string; created_by: string; owner_id: string; name: string }>(
      `select c.project_id,c.created_by,c.owner_id,p.name from pair_codes c join projects p on p.id=c.project_id
       where c.code_hash=$1 and c.used_at is null and c.expires_at>now()`, [sha256(code)]);
    const p = found;
    if (!p) throw new HttpError(400, "รหัสจับคู่ไม่ถูกต้องหรือหมดอายุแล้ว");
    await q("select 1 from projects where id=$1 for update", [p.project_id]);
    const [people] = await q<{ creator_name: string; owner_name: string; creator_disabled: Date | null; owner_disabled: Date | null; creator_auditor: boolean; owner_auditor: boolean }>(`select cu.name as creator_name,ou.name as owner_name,cu.disabled_at as creator_disabled,ou.disabled_at as owner_disabled,cu.is_auditor as creator_auditor,ou.is_auditor as owner_auditor
      from users cu, users ou where cu.id=$1 and ou.id=$2`, [p.created_by, p.owner_id]);
    await q("select id from users where id=any($1::text[]) order by id for update", [[p.created_by, p.owner_id]]);
    await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [p.project_id, [p.created_by, p.owner_id]]);
    const [codeRow] = await q<{ project_id: string; machine_id: string | null }>("select project_id,machine_id from pair_codes where code_hash=$1 and used_at is null and expires_at>now() for update", [sha256(code)]);
    if (!codeRow) throw new HttpError(400, "รหัสจับคู่ไม่ถูกต้องหรือหมดอายุแล้ว");
    const [membership] = await q<{ n: number }>("select count(distinct user_id)::int as n from members where project_id=$1 and user_id=any($2::text[])", [p.project_id, [p.created_by, p.owner_id]]);
    if (people?.creator_auditor || people?.owner_auditor) throw new HttpError(409, "บัญชีผู้ตรวจสอบจับคู่เครื่องไม่ได้");
    if (!people || membership.n !== new Set([p.created_by, p.owner_id]).size || people.creator_disabled || people.owner_disabled) throw new HttpError(400, "รหัสจับคู่ใช้ไม่ได้แล้ว");
    await q("update pair_codes set used_at=now() where code_hash=$1", [sha256(code)]);
    const id = codeRow.machine_id ?? newId();
    await q("insert into machines (id,project_id,name,token_hash,created_by,owner_id) values ($1,$2,$3,$4,$5,$6)", [id, p.project_id, name, sha256(token), p.created_by, p.owner_id]);
    await audit(q, { action: "machine_paired", topic: "machine", actorId: p.created_by, actorName: people.creator_name, target: name, projectId: p.project_id, projectName: p.name, detail: { owner: people.owner_name } });
    return { token, project: p.name };
  });
});
