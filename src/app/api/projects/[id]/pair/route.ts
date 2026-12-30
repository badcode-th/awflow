import { randomInt } from "node:crypto";
import { newId, requireProjectAdmin, requireUser, sha256 } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import type { PairCode } from "@/lib/types";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }): Promise<PairCode> => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  const b = !_req.headers.get("content-type") || _req.headers.get("content-length") === "0" ? {} : await body<{ userId?: unknown }>(_req);
  const ownerId = typeof b.userId === "string" && b.userId ? b.userId : u.id;
  const code = Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? "-" : "") + ALPHABET[randomInt(ALPHABET.length)]).join("");
  // จองรหัสเครื่องไว้ก่อน หน้าเว็บจะได้รู้ว่าเครื่องไหนมาจากคำสั่งนี้
  const machineId = newId();
  await tx(async (q) => {
    await q("select 1 from projects where id=$1 for update", [id]);
    await q("select id from users where id=any($1::text[]) order by id for update", [[u.id, ownerId]]);
    await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [id, [u.id, ownerId]]);
    const [creator] = await q<{ id: string; name: string; disabled_at: Date | null; is_auditor: boolean }>("select id,name,disabled_at,is_auditor from users where id=$1", [u.id]);
    const [creatorMember] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [id, u.id]);
    const [owner] = await q<{ id: string; disabled_at: Date | null; is_auditor: boolean }>("select id,disabled_at,is_auditor from users where id=$1", [ownerId]);
    const [member] = await q("select 1 from members where project_id=$1 and user_id=$2", [id, ownerId]);
    if (creator?.is_auditor || owner?.is_auditor) throw new HttpError(409, "บัญชีผู้ตรวจสอบจับคู่เครื่องไม่ได้");
    if (!creator || creator.disabled_at || !creatorMember?.is_admin || !owner || owner.disabled_at || !member) throw new HttpError(400, "เจ้าของเครื่องต้องเป็นสมาชิกที่เปิดใช้งาน");
    await q("delete from pair_codes where expires_at < now()");
    await q("insert into pair_codes (code_hash,project_id,created_by,owner_id,machine_id,expires_at) values ($1,$2,$3,$4,$5,now() + interval '10 minutes')", [sha256(code), id, u.id, ownerId, machineId]);
  });
  return { code, machineId };
});
