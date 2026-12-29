import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export const DELETE = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(), id = (await params).id;
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from doc_comments c join gates g on g.id=c.gate_id join works w on w.id=g.work_id where c.id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบความเห็นนี้");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    await q("select id from users where id=$1 for update", [user.id]);
    const [comment] = await q<{ user_id: string; sent_at: Date | null; deleted_at: Date | null }>("select user_id,sent_at,deleted_at from doc_comments where id=$1 for update", [id]);
    if (!comment || comment.deleted_at) throw new HttpError(404, "ไม่พบความเห็นนี้");
    if (comment.user_id !== user.id) throw new HttpError(403, "ลบได้เฉพาะความเห็นของตัวเอง");
    if (comment.sent_at) throw new HttpError(409, "ส่งความเห็นไปแล้ว ลบไม่ได้");
    await q("update doc_comments set deleted_at=now() where id=$1 and deleted_at is null", [id]);
    return { ok: true };
  });
});
