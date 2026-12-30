import type { Accepts } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { tx } from "@/server/db";
import { handle, HttpError } from "@/server/http";
import { shouldHold } from "@/server/machines";
import { notify } from "@/server/notifications";
import { rolesFor } from "@/server/roles";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id where d.id=$1", [id]);
    if (ref) await q("select id from projects where id=$1 for update", [ref.project_id]);
    const [d] = await q<{ kind: string; status: string; chat_open: boolean; allowed_by: string | null; user_id: string; user_name: string; work: string; is_admin: boolean; owner_id: string | null; accepts: Accepts | null; closed_at: Date | null; revoked_at: Date | null }>(`select d.kind,d.status,d.chat_open,d.allowed_by,de.user_id,de.user_name,w.data->>'label' as work,mem.is_admin,m.owner_id,m.accepts,g.closed_at,m.revoked_at
      from deliveries d join decisions de on de.id=d.decision_id join gates g on g.id=d.gate_id join works w on w.id=g.work_id
      join members mem on mem.project_id=w.project_id and mem.user_id=$2 left join machines m on m.id=w.session_machine_id where d.id=$1 for update of d`, [id, u.id]);
    if (d?.revoked_at) throw new HttpError(409, "เครื่องเดิมถูกยกเลิกแล้ว จับคู่เครื่องใหม่ก่อน");
    if (!d || d.closed_at || d.status !== "failed" && !(d.status === "queued" && d.chat_open) || !d.is_admin && !(await rolesFor(q, ref.project_id, u.id)).effective.length) throw new HttpError(409, "ส่งซ้ำไม่ได้ รายการนี้ไม่ได้ค้างอยู่แล้ว หรือคุณไม่มีสิทธิ์");
    // รอปิดแชตอยู่ ผ่านการกักของเจ้าของเครื่องมาแล้ว แค่ให้ตัวเชื่อมส่งโดยไม่รอ
    if (d.status === "queued") return void await q("update deliveries set send_now=true where id=$1", [id]);
    // เจ้าของเครื่องกดส่งใหม่เองก็คือยอมให้ส่ง
    const mine = u.id === d.owner_id, held = !mine && shouldHold(d.accepts ?? "all", d.owner_id, d.user_id, d.kind === "change", d.allowed_by);
    await q("update deliveries set status=$2,error=null,allowed_by=case when $3 then $4 else allowed_by end where id=$1", [id, held ? "held" : "queued", mine, u.id]);
    if (held) await notify(q, d.owner_id!, "held", id, `${d.user_name}, ${d.work}`, "/account#held");
  });
});
