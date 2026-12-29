import { requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const rows = await sql(
    `update deliveries d set status='queued', error=null from gates g, works w, members m
     where d.id=$1 and g.id=d.gate_id and w.id=g.work_id and m.project_id=w.project_id and m.user_id=$2 and (m.is_admin or m.roles <> '[]')
       and d.status='failed' and g.closed_at is null and not exists (select 1 from machines sm where sm.id=w.session_machine_id and sm.revoked_at is not null)
       returning d.id`, [(await params).id, u.id]);
  if (!rows.length) {
    const [revoked] = await sql("select 1 from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id join machines m on m.id=w.session_machine_id where d.id=$1 and m.revoked_at is not null", [(await params).id]);
    if (revoked) throw new HttpError(409, "เครื่องเดิมถูกยกเลิกแล้ว จับคู่เครื่องใหม่ก่อน");
  }
  if (!rows.length) throw new HttpError(409, "ส่งซ้ำไม่ได้ รายการนี้ไม่ได้ค้างอยู่แล้ว หรือคุณไม่มีสิทธิ์");
});
