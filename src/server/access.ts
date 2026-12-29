import "server-only";
import { approvalAssignment, approvalState, deliverIfComplete, type DecisionRow, type GateRow } from "./core";
import type { RoleRenames } from "@/lib/stages";
import { type Sql } from "./db";
import { WORK_OWNER_IDS_SQL } from "./ownership";

const ownerIds = async (q: Sql, gateId: string) => {
  const [r] = await q<{ ids: string[] }>(`select ${WORK_OWNER_IDS_SQL} as ids from gates g join works w on w.id=g.work_id where g.id=$1`, [gateId]);
  return r?.ids ?? [];
};

export async function revokeMachines(q: Sql, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return { machines: 0, stopped: 0, rows: [] as { id: string; owner_id: string | null; name: string; project_id: string }[] };
  const rows = await q<{ id: string; owner_id: string | null; name: string; project_id: string }>(
    "select id,owner_id,name,project_id from machines where id=any($1::text[]) and revoked_at is null for update", [unique]);
  const active = rows.map((r) => r.id);
  if (!active.length) return { machines: 0, stopped: 0, rows };
  const result = await q<{ id: string }>(`update deliveries d set status='failed',
      error=case when d.status='sent' then 'เครื่องถูกยกเลิกสิทธิ์ระหว่างส่ง ตรวจในแชตก่อนส่งซ้ำ' else 'เครื่องถูกยกเลิกสิทธิ์ จับคู่เครื่องใหม่ก่อน แล้วส่งอีกครั้ง' end
    from gates g join works w on w.id=g.work_id
    where d.gate_id=g.id and w.session_machine_id=any($1::text[]) and d.status in ('held','queued','sent') returning d.id`, [active]);
  const answers = await q<{ id: string }>(`update answers a set status='failed',
      error=case when a.status='sent' then 'เครื่องถูกยกเลิกสิทธิ์ระหว่างส่ง ตรวจในแชตก่อนส่งซ้ำ' else 'เครื่องถูกยกเลิกสิทธิ์ จับคู่เครื่องใหม่ก่อน แล้วส่งอีกครั้ง' end
    from questions qn join works w on w.id=qn.work_id
    where a.question_id=qn.id and w.session_machine_id=any($1::text[]) and a.status in ('held','queued','sent') returning a.id`, [active]);
  await q("update machines set revoked_at=now() where id=any($1::text[])", [active]);
  return { machines: rows.length, stopped: result.length + answers.length, rows };
}

type PendingGate = GateRow & { project_id: string; owner_can_approve: boolean; one_many_roles: boolean; owner_ids: string[]; role_renames: RoleRenames };
type PendingInfo = { gate: PendingGate; delivery: { id: string; decision_id: string; kind: "approve" | "change"; status: "held" | "queued" | "failed" } | null; decisions: DecisionRow[]; ids: string[]; contributed: boolean; afterComplete: boolean };
async function pendingInfos(q: Sql, userId: string, projectId: string | null): Promise<PendingInfo[]> {
  const gates = await q<PendingGate>(`select g.*,w.project_id,case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
    case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles,coalesce(os.role_renames,'{}') as role_renames,${WORK_OWNER_IDS_SQL} as owner_ids from gates g
    join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true
      where g.closed_at is null and not exists (select 1 from deliveries sd where sd.gate_id=g.id and sd.status in ('held','sent','confirmed'))
      and ($1::text is null or w.project_id=$1) order by w.project_id,g.id for update of g`, [projectId]);
  const infos: PendingInfo[] = [];
  for (const gate of gates) {
    const [delivery = null] = await q<NonNullable<PendingInfo["delivery"]>>(
      "select id,decision_id,kind,status from deliveries where gate_id=$1 and status in ('held','queued','failed') order by created_at desc limit 1", [gate.id]);
    const decisions = await q<DecisionRow>("select * from decisions where gate_id=$1 order by serial", [gate.id]);
    const mine = decisions.filter((d) => d.user_id === userId && d.digest === gate.digest && !d.voided_at);
    if (!mine.length) continue;
    const ids = mine.map((d) => d.id);
    const owner = await ownerIds(q, gate.id);
    const options = { oneManyRoles: gate.one_many_roles, ownerCanApprove: gate.owner_can_approve, ownerIds: owner, excludedDelegators: gate.owner_can_approve ? [] : gate.owner_ids, roleRenames: gate.role_renames };
    const beforeAssignment = approvalAssignment(gate, decisions, options);
    const afterDecisions = decisions.map((d) => ids.includes(d.id) ? { ...d, voided_at: new Date() } : d);
    const afterComplete = approvalState(gate, afterDecisions, options).every((x) => x.by);
    const contributed = delivery?.kind === "change"
      ? mine.some((d) => d.id === delivery.decision_id)
      : beforeAssignment.some((d) => d?.user_id === userId);
    infos.push({ gate, delivery, decisions, ids, contributed, afterComplete });
  }
  return infos;
}

export async function pendingDeliveryCount(q: Sql, userId: string, projectId: string | null) {
  const infos = await pendingInfos(q, userId, projectId);
  const deliveries = infos.filter((x) => x.delivery && x.contributed && !x.afterComplete).length;
  const [answers] = await q<{ n: number }>(`select count(*)::int as n from answers a join questions qn on qn.id=a.question_id join works w on w.id=qn.work_id
    where a.user_id=$1 and a.status in ('held','queued','failed') and ($2::text is null or w.project_id=$2)`, [userId, projectId]);
  return deliveries + (answers?.n ?? 0);
}

export async function voidPending(q: Sql, userId: string, projectId: string | null) {
  let stopped = 0;
  for (const { gate, delivery, ids, contributed, afterComplete } of await pendingInfos(q, userId, projectId)) {
    await q("update decisions set voided_at=now() where id=any($1::text[])", [ids]);
    if (!delivery || !contributed) continue;
    // queued approve ต้องเปลี่ยนข้อความใหม่เสมอถ้าคนอื่นทำให้ครบได้ ส่วน failed ห้ามส่งซ้ำอัตโนมัติ
    if (delivery.status === "failed" && afterComplete) continue;
    await q("update deliveries set status='stale',error='คนที่กดถูกนำออกแล้ว' where id=$1 and status in ('held','queued','failed')", [delivery.id]);
    const recreated = delivery.status === "queued" && afterComplete ? await deliverIfComplete(q, gate.id) : false;
    if (!recreated) stopped++;
  }
  const answers = await q<{ id: string }>(`update answers a set status='stale',voided_at=now(),error='คนที่ตอบถูกนำออกแล้ว'
    from questions qn join works w on w.id=qn.work_id
    where a.question_id=qn.id and a.user_id=$1 and a.status in ('held','queued','failed')
      and ($2::text is null or w.project_id=$2) returning a.id`, [userId, projectId]);
  return stopped + answers.length;
}
