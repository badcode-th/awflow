import { blocks } from "@/lib/blocks";
import { newId, requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { body, handle, HttpError, text } from "@/server/http";

type Draft = { path: unknown; sha: unknown; block: unknown; body: unknown };

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(), gateId = (await params).id, b = await body<Draft>(req);
  const path = text(b.path, "ไฟล์", 500), sha = text(b.sha, "รหัสฉบับ", 500), value = text(b.body, "ความเห็น", 2000);
  if (typeof b.block !== "number" || !Number.isInteger(b.block) || b.block < 0) throw new HttpError(400, "ย่อหน้าไม่ถูกต้อง");
  const block = b.block;
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from gates g join works w on w.id=g.work_id where g.id=$1", [gateId]);
    if (!ref) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    await q("select id from users where id=$1 for update", [user.id]);
    const [member] = await q("select user_id from members where project_id=$1 and user_id=$2 for update", [ref.project_id, user.id]);
    if (!member) throw new HttpError(403, "คุณไม่ได้อยู่ในโปรเจกต์นี้");
    const [gate] = await q<{ work_id: string; closed_at: Date | null; docs: { path: string; name: string; sha: string }[] }>("select work_id,closed_at,docs from gates where id=$1 for update", [gateId]);
    if (!gate) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
    if (gate.closed_at) throw new HttpError(409, "ขั้นนี้ปิดไปแล้ว");
    const doc = gate.docs.find((item) => item.path === path && item.sha === sha);
    if (!doc) throw new HttpError(409, "เอกสารเปลี่ยนไปแล้ว ลองใหม่");
    const [version] = await q<{ body: string }>("select body from doc_versions where work_id=$1 and path=$2 and sha=$3", [gate.work_id, path, sha]);
    const parts = blocks(version?.body ?? "");
    if (!version || block >= parts.length) throw new HttpError(400, "ย่อหน้าไม่มีอยู่ในเอกสาร");
    const id = newId();
    await q("insert into doc_comments (id,gate_id,path,sha,block,quote,user_id,user_name,body) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [id, gateId, path, sha, block, parts[block].slice(0, 500), user.id, user.name, value]);
    return { id };
  });
});
