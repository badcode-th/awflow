import "server-only";
import { audit } from "./audit";
import { type User } from "./auth";
import { deliverIfComplete, notifyGateWaiters } from "./core";
import { tx } from "./db";
import { HttpError } from "./http";
import { notify } from "./notifications";

/** ย้ายปลายทางคำตอบไปอีกเครื่อง กดได้เฉพาะเจ้าของเครื่องปลายทาง เพราะเป็นการยอมรับข้อความเข้าเครื่องตัวเอง */
export async function moveWorkMachine(id: string, actor: User) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select project_id from works where id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    const [work] = await q<{ label: string; project: string; from_name: string | null; to_id: string; to_name: string }>(`select w.data->>'label' as label,p.name as project,f.name as from_name,t.id as to_id,t.name as to_name
      from works w join projects p on p.id=w.project_id left join machines f on f.id=w.session_machine_id join machines t on t.id=w.other_session_machine_id
      join members me on me.project_id=w.project_id and me.user_id=$2 where w.id=$1 and t.owner_id=$2 and t.revoked_at is null for update of w`, [id, actor.id]);
    if (!work) throw new HttpError(403, "เฉพาะเจ้าของเครื่องปลายทางเท่านั้น");
    const gateRows = "select d.id from deliveries d join gates g on g.id=d.gate_id where g.work_id=$1";
    const answerRows = "select a.id from answers a join questions qn on qn.id=a.question_id where qn.work_id=$1";
    const [busy] = await q(`select 1 from deliveries where id in (${gateRows}) and status='sent' union all select 1 from answers where id in (${answerRows}) and status='sent'`, [id]);
    if (busy) throw new HttpError(409, "มีข้อความกำลังส่งเข้าเครื่องเดิม รอให้เสร็จก่อนแล้วย้าย");
    // ข้อความที่ค้างอยู่ใช้กติการับข้อความของเครื่องใหม่ ตรวจอีกครั้งตอนเครื่องมารับ
    await q(`update deliveries set status='queued', chat_open=false, behind=0 where id in (${gateRows}) and status in ('held','queued')`, [id]);
    await q(`update answers set status='queued', chat_open=false, behind=0 where id in (${answerRows}) and status in ('held','queued')`, [id]);
    await q("update works set session_machine_id=$2, other_session_machine_id=null where id=$1", [id, work.to_id]);
    await audit(q, { action: "work_machine_moved", topic: "work", actorId: actor.id, actorName: actor.name, target: work.label, projectId: ref.project_id, projectName: work.project, detail: { before: { machine: work.from_name }, after: { machine: work.to_name } } });
    return { ok: true };
  });
}

export async function handOverWork(id: string, actor: User, responsibleId: string | null) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select project_id from works where id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    const ids = [actor.id, responsibleId].filter((x): x is string => Boolean(x));
    await q("select id from users where id=any($1::text[]) order by id for update", [ids]);
    await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [ref.project_id, ids]);
    const [currentActor] = await q<{ name: string; is_admin: boolean; is_auditor: boolean; disabled_at: Date | null }>("select name,is_admin,is_auditor,disabled_at from users where id=$1", [actor.id]);
    const [project] = await q<{ name: string }>("select name from projects where id=$1", [ref.project_id]);
    const [membership] = await q<{ is_admin: boolean }>("select is_admin from members where project_id=$1 and user_id=$2", [ref.project_id, actor.id]);
    if (!currentActor || currentActor.disabled_at || currentActor.is_auditor || (!currentActor.is_admin && !membership?.is_admin)) throw new HttpError(403, "เฉพาะผู้ดูแลโปรเจกต์เท่านั้น");
    const [work] = await q<{ label: string; responsible_id: string | null; responsible_name: string | null }>("select w.data->>'label' as label,w.responsible_id,u.name as responsible_name from works w left join users u on u.id=w.responsible_id where w.id=$1 for update of w", [id]);
    if (!work) throw new HttpError(404, "ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์ดู");
    let nextName: string | null = null;
    if (responsibleId) {
      const [person] = await q<{ name: string; disabled_at: Date | null; is_auditor: boolean }>("select u.name,u.disabled_at,u.is_auditor from users u join members m on m.user_id=u.id and m.project_id=$2 where u.id=$1", [responsibleId, ref.project_id]);
      if (!person || person.disabled_at || person.is_auditor) throw new HttpError(400, "ผู้รับผิดชอบต้องเป็นสมาชิกที่เปิดใช้งาน");
      nextName = person.name;
    }
    if (work.responsible_id === responsibleId) return { ok: true };
    await q("update works set responsible_id=$2 where id=$1", [id, responsibleId]);
    if (responsibleId && nextName) await notify(q, responsibleId, "handover", id, work.label, `/works/${id}`);
    await audit(q, { action: "work_handed_over", topic: "work", actorId: actor.id, actorName: currentActor.name, target: work.label, projectId: ref.project_id, projectName: project?.name, detail: { before: { responsible: work.responsible_name }, after: { responsible: nextName } } });
    const gates = await q<{ id: string }>("select g.id from gates g where g.work_id=$1 and g.closed_at is null order by g.id for update", [id]);
    for (const gate of gates) { await deliverIfComplete(q, gate.id); await notifyGateWaiters(q, gate.id); }
    return { ok: true };
  });
}

