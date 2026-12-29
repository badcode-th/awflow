import { newId, newToken, sha256 } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

export const POST = handle(async (req) => {
  const b = await body<Record<string, unknown>>(req);
  const code = text(b.code, "รหัสจับคู่").toUpperCase(), name = text(b.name, "ชื่อเครื่อง", 80);
  const token = newToken();
  return tx(async (q) => {
    const [p] = await q<{ project_id: string; created_by: string; name: string }>(
      `update pair_codes c set used_at=now() from projects p where p.id=c.project_id and c.code_hash=$1 and c.used_at is null and c.expires_at>now()
       returning c.project_id, c.created_by, p.name`, [sha256(code)]);
    if (!p) throw new HttpError(400, "รหัสจับคู่ไม่ถูกต้องหรือหมดอายุแล้ว");
    await q("insert into machines (id,project_id,name,token_hash,created_by) values ($1,$2,$3,$4,$5)", [newId(), p.project_id, name, sha256(token), p.created_by]);
    return { token, project: p.name };
  });
});
