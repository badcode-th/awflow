import { requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const rows = await sql(
    `update deliveries d set status='queued', error=null from gates g, works w, members m
     where d.id=$1 and g.id=d.gate_id and w.id=g.work_id and m.project_id=w.project_id and m.user_id=$2 and (m.is_admin or m.roles <> '[]')
       and d.status='failed' and g.closed_at is null returning d.id`, [(await params).id, u.id]);
  if (!rows.length) throw new HttpError(409, "ส่งซ้ำไม่ได้ รายการนี้ไม่ได้ค้างอยู่แล้ว หรือคุณไม่มีสิทธิ์");
});
