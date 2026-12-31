import "server-only";
import type { ConnectorEvent, DeliveryJob, DeliveryReport, WorkSnapshot } from "../../packages/connector/src/protocol";
import { effectiveRequirements, resolveRole, type Requirement, type RoleRenames, type Rule } from "@/lib/stages";
import { t } from "@/lib/i18n";
import { newId, type User } from "./auth";
import { json, sql, tx, type Sql } from "./db";
import { HttpError } from "./http";
import { WORK_OWNER_IDS_SQL } from "./ownership";
import { syncQuestions } from "./questions";
import { holdQueued, shouldHold } from "./machines";
import { notify, readPrefix } from "./notifications";
import { rolesFor, usedDelegation } from "./roles";
import { enqueueWebhook } from "./webhooks";
import { saveStages, stagesInWorks } from "./stages";
import { commentLines, unsentComments } from "./comments";

const GATE_RESULTS: Record<string, "approved" | "changed"> = { GATE_APPROVED: "approved", GATE_REJECTED: "changed" };

/** รับภาพล่าสุดของงานจากเครื่อง แล้วปรับ gate และผลการส่งให้ตรงกับบันทึกของ AI-DLC */
export async function ingest(projectId: string, machineId: string | null, works: WorkSnapshot[]) {
  await tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const [project] = await q<{ rules: Rule[]; demo: boolean; lock_owner: boolean; lock_roles: boolean; org_rules: Rule[]; role_renames: RoleRenames }>(`select p.rules,p.demo,coalesce(os.lock_owner,false) as lock_owner,coalesce(os.lock_roles,false) as lock_roles,coalesce(os.rules,'[]') as org_rules,coalesce(os.role_renames,'{}') as role_renames
      from projects p left join org_settings os on os.id=true where p.id=$1`, [projectId]);
    await saveStages(q, projectId, stagesInWorks(works));
    for (const w of works) {
      const [old] = await q<{ id: string; machine_id: string | null; last_activity: Date | null }>(
        "select id, machine_id, last_activity from works where project_id=$1 and space=$2 and dir=$3", [projectId, w.space, w.dir]);
      // เครื่องอื่นที่ยังไม่ได้ pull จะส่งข้อมูลเก่ามา ห้ามให้ทับของใหม่
      if (old && old.machine_id !== machineId && old.last_activity && (!w.lastActivity || new Date(w.lastActivity) < old.last_activity)) continue;
      const { docs, ...data } = w;
      const id = old?.id ?? newId();
      const light = { ...data, docs: docs.map(({ path, name, stage, sha }) => ({ path, name, stage, sha })) };
      // เครื่องที่รับคำตอบอยู่แล้วคงเดิม เครื่องอื่นที่เปิดแชตงานเดียวกันจำไว้ให้คนกดย้ายเอง เปลี่ยนเองเมื่อเครื่องเดิมถูกตัดสิทธิ์
      const keep = "exists (select 1 from machines k where k.id=works.session_machine_id and k.revoked_at is null)";
      await q(`insert into works (id,project_id,machine_id,session_machine_id,space,dir,data,last_activity) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (id) do update set machine_id=$3, session_machine_id=case when ${keep} then works.session_machine_id else coalesce($4, works.session_machine_id) end,
        other_session_machine_id=case when $4::text is not null and ${keep} and works.session_machine_id<>$4 then $4 when $4::text is not null then null else works.other_session_machine_id end,
        data=$7, last_activity=$8, updated_at=now()`,
        [id, projectId, machineId, w.hasSession ? machineId : null, w.space, w.dir, json(light), w.lastActivity]);
      for (const d of docs) {
        await q("insert into doc_versions (work_id,path,sha,body) values ($1,$2,$3,$4) on conflict do nothing", [id, d.path, d.sha, d.text]);
      }
      await syncGates(q, projectId, id, w, project.rules, project.org_rules, project.demo, project.role_renames);
      await syncQuestions(q, id, w);
    }
  });
}

async function syncGates(q: Sql, projectId: string, workId: string, w: WorkSnapshot, rules: Rule[], orgRules: Rule[] = [], demo = false, roleRenames: RoleRenames = {}) {
  for (const g of w.gates) {
    const kind = g.kind ?? "stage", unit = g.unit ?? null, context = g.context ?? null;
    const [row] = await q<{ id: string; digest: string }>("select id,digest from gates where work_id=$1 and stage=$2 and kind=$3 and unit is not distinct from $4 and gate_key=$5", [workId, g.stage, kind, unit, g.key]);
    if (!row) {
      const [{ v }] = await q<{ v: number }>("select coalesce(max(version),0)::int as v from gates where work_id=$1 and stage=$2 and kind=$3 and unit is not distinct from $4", [workId, g.stage, kind, unit]);
      const id = newId();
      await q(`insert into gates (id,work_id,stage,gate_key,kind,unit,context,round,version,digest,docs,requirements,opened_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [id, workId, g.stage, g.key, kind, unit, context, g.round, v + 1, g.digest, json(g.docs), json(effectiveRequirements(g.stage, rules, orgRules, demo, roleRenames)), g.openedAt ?? new Date().toISOString()]);
      await notifyGateWaiters(q, id);
      await enqueueWebhook(q, projectId, "gate.opened", { work: w.label, stage: g.stage, unit, href: `/gates/${id}` });
    } else if (row.digest !== g.digest) {
      if (!demo) {
        const affected = await q<{ user_id: string }>(`select distinct d.user_id from deliveries dl join decisions d on d.id=dl.decision_id where dl.gate_id=$1 and dl.status in ('held','queued','failed')`, [row.id]);
        for (const person of affected) await notify(q, person.user_id, "changed", `${row.id}:${row.digest}`, w.label, `/gates/${row.id}`);
      }
      await q("update gates set digest=$2, docs=$3, context=$4, version=version+1 where id=$1", [row.id, g.digest, json(g.docs), context]);
      await q("update deliveries set status='stale', error='เอกสารเปลี่ยนหลังอนุมัติ' where gate_id=$1 and status in ('held','queued','failed')", [row.id]);
      await readPrefix(q, "gate", `${row.id}:`);
      await q("update decisions set voided_at=now() where gate_id=$1 and digest<>$2 and voided_at is null", [row.id, g.digest]);
      await notifyGateWaiters(q, row.id);
    } else {
      await q("update gates set context=$2 where id=$1 and context is distinct from $2", [row.id, context]);
    }
  }
  const open = await q<{ id: string; stage: string; gate_key: string; kind: string; unit: string | null; opened_at: Date }>(
    "select id,stage,gate_key,kind,unit,opened_at from gates where work_id=$1 and closed_at is null", [workId]);
  for (const g of open) {
    if (w.gates.some((x) => x.stage === g.stage && (x.kind ?? "stage") === g.kind && (x.unit ?? null) === g.unit && x.key === g.gate_key)) continue;
    // แผนและ Unit ใช้ผลที่ผูกกับตัวคำถาม เพราะขั้นเดียวกันมีผลของเรื่องอื่นปนอยู่
    const result = g.kind === "stage" ? w.events.find((e) => e.stage === g.stage && e.type in GATE_RESULTS && e.at && new Date(e.at) >= g.opened_at) : undefined;
    const ended = g.kind === "stage" ? undefined : w.closed?.find((x) => x.key === g.gate_key);
    const outcome = ended?.outcome ?? (result ? GATE_RESULTS[result.type] : "closed"), at = ended?.at ?? result?.at ?? new Date().toISOString();
    await q("update gates set closed_at=$2, outcome=$3 where id=$1", [g.id, at, outcome]);
    // ยืนยันเฉพาะเมื่อผลใน AI-DLC ตรงกับที่คนกด
    await q(`update deliveries set status = case when kind=$2 then 'confirmed' else 'stale' end,
        confirmed_at = case when kind=$2 then $3::timestamptz end,
        error = case when kind=$2 then null else 'gate ปิดไปแล้วด้วยผลอื่น' end
      where gate_id=$1 and status in ('held','queued','sent','failed')`,
      [g.id, outcome === "changed" ? "change" : outcome === "approved" ? "approve" : "", result?.at ?? null]);
    await readPrefix(q, "gate", `${g.id}:`);
    await enqueueWebhook(q, projectId, "gate.closed", { work: w.label, stage: g.stage, unit: g.unit ?? null, outcome, href: `/gates/${g.id}` });
  }
}

export interface GateRow {
  id: string; work_id: string; stage: string; kind: "stage" | "plan" | "unit"; unit: string | null; context: string | null; round: number; version: number; digest: string;
  docs: { path: string; name: string; sha: string }[]; requirements: Requirement[];
  opened_at: Date; closed_at: Date | null; outcome: string | null; project_id: string;
}
export interface DecisionRow {
  id: string; serial: number; gate_id: string; user_id: string; user_name: string; kind: "approve" | "change";
  roles: string[]; note: string | null; digest: string; version: number; behalf_of: string | null; behalf_id: string | null; voided_at: Date | null; created_at: Date;
}
export const canSatisfy = (req: Requirement, roles: string[], renames: RoleRenames = {}) => req.some((r) => roles.some((role) => resolveRole(role, renames) === r));

export interface ApprovalOptions {
  oneManyRoles?: boolean;
  ownerCanApprove?: boolean;
  ownerIds?: string[];
  lenient?: boolean;
  excludedDelegators?: string[];
  roleRenames?: RoleRenames;
}

/** สถานะของแต่ละกลุ่มผู้อนุมัติ นับเฉพาะการกดกับเอกสารฉบับปัจจุบัน */
export function approvalAssignment(gate: Pick<GateRow, "requirements" | "digest">, decisions: DecisionRow[], options: ApprovalOptions = {}) {
  const lenient = options.lenient === true;
  const valid = decisions.filter((d) => d.kind === "approve" && d.digest === gate.digest && !d.voided_at)
    .filter((d) => lenient || options.ownerCanApprove !== false || !options.ownerIds?.includes(d.user_id))
    .filter((d) => !d.behalf_id || !options.excludedDelegators?.includes(d.behalf_id))
    .map((d) => ({ ...d, roles: d.roles.map((role) => resolveRole(role, options.roleRenames)) }))
    .toSorted((a, b) => a.serial - b.serial);
  const byUser = [...new Map(valid.map((d) => [d.user_id, d])).values()];
  if (lenient || options.oneManyRoles === true) {
    return gate.requirements.map((roles) => byUser.find((x) => canSatisfy(roles, x.roles)) ?? null);
  }
  const matched: number[] = Array(byUser.length).fill(-1);
  const assign = (group: number, seen: Set<number>): boolean => {
    for (let i = 0; i < byUser.length; i++) {
      if (seen.has(i) || !canSatisfy(gate.requirements[group], byUser[i].roles)) continue;
      seen.add(i);
      if (matched[i] < 0 || assign(matched[i], seen)) { matched[i] = group; return true; }
    }
    return false;
  };
  for (let group = 0; group < gate.requirements.length; group++) assign(group, new Set());
  const assigned = new Map<number, DecisionRow>();
  matched.forEach((group, i) => { if (group >= 0) assigned.set(group, byUser[i]); });
  return gate.requirements.map((_, i) => assigned.get(i) ?? null);
}

export function approvalState(gate: Pick<GateRow, "requirements" | "digest">, decisions: DecisionRow[], options: ApprovalOptions = {}) {
  return approvalAssignment(gate, decisions, options).map((d, i) => ({
    roles: gate.requirements[i], by: d ? { name: d.user_name, behalf: d.behalf_of, at: d.created_at } : null,
  }));
}

type DeliveryGate = GateRow & { project_name: string; demo: boolean; owner_can_approve: boolean; one_many_roles: boolean; owner_ids: string[]; org_lock_owner: boolean; org_lock_roles: boolean; machine_owner_id: string | null; machine_accepts: "all" | "choices" | "ask"; work: string; role_renames: RoleRenames };
async function deliveryGate(q: Sql, gateId: string) {
  const [g] = await q<DeliveryGate>(`select g.*,w.project_id,p.name as project_name,p.demo,
      case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
      case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles,
      coalesce(os.lock_owner,false) as org_lock_owner,coalesce(os.lock_roles,false) as org_lock_roles,coalesce(os.role_renames,'{}') as role_renames,
      ${WORK_OWNER_IDS_SQL} as owner_ids,m.owner_id as machine_owner_id,m.accepts as machine_accepts,w.data->>'label' as work
    from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true left join machines m on m.id=w.session_machine_id where g.id=$1`, [gateId]);
  return g;
}

/** สร้างการส่งเมื่อกฎปัจจุบันทำให้ gate ครบ ใช้ร่วมกับการตัดสินใจและการเปลี่ยนนโยบาย */
export async function deliverIfComplete(q: Sql, gateId: string) {
  const gate = await deliveryGate(q, gateId);
  if (!gate || gate.closed_at) return false;
  const [existing] = await q<{ id: string; status: string; kind: string }>("select id,status,kind from deliveries where gate_id=$1 and status<>'stale'", [gateId]);
  const decisions = await q<DecisionRow>("select * from decisions where gate_id=$1 order by serial", [gateId]);
  const state = approvalState(gate, decisions, { oneManyRoles: gate.one_many_roles, ownerCanApprove: gate.owner_can_approve, ownerIds: gate.owner_ids, excludedDelegators: gate.owner_can_approve === false ? gate.owner_ids : [], roleRenames: gate.role_renames });
  if (!state.every((x) => x.by)) {
    if (existing?.kind === "approve" && ["held", "queued", "failed"].includes(existing.status)) await q("update deliveries set status='stale',error='กฎการอนุมัติเปลี่ยนไป' where id=$1", [existing.id]);
    return false;
  }
  if (existing) return false;
  const d = decisions.toSorted((a, b) => b.serial - a.serial).find((x) => x.kind === "approve" && x.digest === gate.digest && !x.voided_at);
  if (!d) return false;
  const who = state.map((r) => `${r.by!.name}${r.by!.behalf ? `${t(" แทน ", " for ")}${r.by!.behalf}` : ""} (${r.roles.join("/")})`).join(", ");
  const at = `${gate.stage}${gate.unit ? ` Unit ${gate.unit}` : ""}`;
  const ref = t(`(บันทึกอ้างอิง ไม่ต้องทำอะไรกับบรรทัดนี้: ${who} อนุมัติขั้น ${at} ผ่านเว็บของทีม รายการ ${d.serial})`, `(Reference only, nothing to do with this line: ${who} approved ${at} on the team's web app, record ${d.serial})`);
  const deliveryId = newId(), held = shouldHold(gate.machine_accepts ?? "all", gate.machine_owner_id, d.user_id, false);
  await q("insert into deliveries (id,gate_id,decision_id,kind,digest,message,status) values ($1,$2,$3,'approve',$4,$5,$6)",
    [deliveryId, gateId, d.id, gate.digest, `${gate.kind === "plan" ? "Approve Plan" : "Approve"}\n\n${ref}`, held ? "held" : "queued"]);
  if (held && gate.machine_owner_id && gate.machine_owner_id !== d.user_id) await notify(q, gate.machine_owner_id, "held", deliveryId, `${d.user_name}, ${gate.work}`, "/account#held");
  return true;
}

export async function decide(gateId: string, user: User, input: { kind: "approve" | "change"; digest: string; note: string | null; comments?: string[] }) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from gates g join works w on w.id=g.work_id where g.id=$1", [gateId]);
    if (!ref) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select 1 from projects where id=$1 for update", [ref.project_id]);
    const [current] = await q<User & { disabled_at: Date | null }>("select id,username,name,is_admin,disabled_at from users where id=$1 for update", [user.id]);
    const [m] = await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2 for update", [ref.project_id, user.id]);
    const [gate] = await q<GateRow & { owner_can_approve: boolean; one_many_roles: boolean; owner_ids: string[]; machine_owner_id: string | null; machine_accepts: "all" | "choices" | "ask"; work: string; demo: boolean; project_name: string; role_renames: RoleRenames }>(
      `select g.*,w.project_id,p.name as project_name,p.demo,
        case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
        case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles,coalesce(os.role_renames,'{}') as role_renames,
        ${WORK_OWNER_IDS_SQL} as owner_ids,m.owner_id as machine_owner_id,m.accepts as machine_accepts,w.data->>'label' as work
       from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true left join machines m on m.id=w.session_machine_id where g.id=$1 for update of g`, [gateId]);
    if (!gate || !m || !current || current.disabled_at) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
    if (gate.closed_at) throw new HttpError(409, "ขั้นนี้ปิดไปแล้ว", "closed");
    const roleContext = await rolesFor(q, ref.project_id, user.id, gate.owner_ids, gate.owner_can_approve);
    const roles = [...new Set(gate.requirements.filter((r) => canSatisfy(r, roleContext.effective)).flat())].filter((r) => roleContext.effective.includes(r));
    if (!roles.length) throw new HttpError(403, "บทบาทของคุณอนุมัติขั้นนี้ไม่ได้", "role");
    if (gate.digest !== input.digest) throw new HttpError(409, "มีฉบับใหม่กว่าที่คุณอ่าน อ่านส่วนที่เปลี่ยนก่อน", "changed");
    const [live] = await q("select 1 from deliveries where gate_id=$1 and status in ('held','queued','sent','failed')", [gateId]);
    if (live) throw new HttpError(409, "มีคนตัดสินใจขั้นนี้แล้ว กำลังส่งให้ agent", "decided");
    const before = await q<DecisionRow>("select * from decisions where gate_id=$1 order by serial", [gateId]);
    const owner = gate.owner_ids?.includes(user.id);
    if (input.kind === "approve" && !gate.owner_can_approve && owner) throw new HttpError(403, "เจ้าของงานอนุมัติไม่ได้", "owner");
    if (input.kind === "approve" && before.some((d) => d.user_id === user.id && d.kind === "approve" && d.digest === gate.digest && !d.voided_at)) {
      throw new HttpError(409, "คุณอนุมัติฉบับนี้ไปแล้ว", "decided");
    }
    const commentIds = input.kind === "change" ? [...new Set(input.comments ?? [])] : [];
    if (input.kind === "change" && !input.note?.trim() && !commentIds.length) throw new HttpError(400, "กรอกสิ่งที่อยากให้แก้ก่อน");
    const selectedComments = await unsentComments(q, gateId, gate.docs, commentIds);
    const lines = commentLines(selectedComments, gate.docs);
    const storedNote = lines.length ? [input.note, ...lines].filter(Boolean).join("\n") : input.note;
    const delegation = usedDelegation(roleContext, roles);
    const options = { oneManyRoles: gate.one_many_roles, ownerCanApprove: gate.owner_can_approve, ownerIds: gate.owner_ids, excludedDelegators: gate.owner_can_approve ? [] : gate.owner_ids, roleRenames: gate.role_renames };
    const prior = approvalState(gate, before, options).filter((x) => x.by).length;
    const [d] = await q<DecisionRow>(
      `insert into decisions (id,gate_id,user_id,user_name,kind,roles,note,digest,version,behalf_of,behalf_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [newId(), gateId, user.id, current.name, input.kind, json(roles), storedNote, gate.digest, gate.version, delegation?.name ?? null, delegation?.id ?? null]);
    const all = [...before, d];
    const state = approvalState(gate, all, options);
    const complete = state.every((r) => r.by);
    if (input.kind === "approve" && state.filter((x) => x.by).length <= prior) throw new HttpError(409, "คุณตัดสินใจส่วนนี้ไปแล้ว", "decided");
    if (input.kind === "change") {
      const who = `${current.name}${delegation ? `${t(" แทน ", " for ")}${delegation.name}` : ""} (${roles.join(", ")})`;
      // บอกให้ชัดว่าส่วนนี้ไว้อ้างอิง ไม่อย่างนั้น agent จะถามกลับว่าต้องทำอะไรกับมัน
      const at = `${gate.stage}${gate.unit ? ` Unit ${gate.unit}` : ""}`;
      const ref = t(`(บันทึกอ้างอิง ไม่ต้องทำอะไรกับบรรทัดนี้: ${who} ขอแก้ไขขั้น ${at} ผ่านเว็บของทีม รายการ ${d.serial})`, `(Reference only, nothing to do with this line: ${who} requested changes to ${at} on the team's web app, record ${d.serial})`);
      const message = [`Request Changes: ${input.note || "Please address these comments."}`, ...lines, "", ref].join("\n");
      const deliveryId = newId(), held = shouldHold(gate.machine_accepts ?? "all", gate.machine_owner_id, user.id, true);
      await q("insert into deliveries (id,gate_id,decision_id,kind,digest,message,status) values ($1,$2,$3,$4,$5,$6,$7)",
        [deliveryId, gateId, d.id, input.kind, gate.digest, message, held ? "held" : "queued"]);
      if (selectedComments.length) await q("update doc_comments set sent_at=now() where id=any($1::text[])", [selectedComments.map((comment) => comment.id)]);
      if (held && gate.machine_owner_id && gate.machine_owner_id !== user.id) await notify(q, gate.machine_owner_id, "held", deliveryId, `${current.name}, ${gate.work}`, "/account#held");
    } else if (complete) await deliverIfComplete(q, gateId);
    if (!gate.demo) await notifyGateWaiters(q, gateId);
    return { serial: d.serial, complete };
  });
}

/** Recompute the inbox candidates inside the same transaction as the gate change. */
export async function notifyGateWaiters(q: Sql, gateId: string) {
  const state = await gateWaiters(q, gateId);
  if (!state) return;
  for (const { userId, mine } of state.members) {
    if (mine) await notify(q, userId, "gate", `${gateId}:${state.gate.version}`, state.gate.work, `/gates/${gateId}`);
    else await readPrefix(q, "gate", `${gateId}:`, userId);
  }
}

/** ใครยังกดอนุมัติเรื่องนี้ได้ คืน null เมื่อไม่มีอะไรให้คนทำแล้ว (ปิดแล้ว ตัวอย่าง หรือรอส่งถึง agent) */
export async function gateWaiters(q: Sql, gateId: string) {
  const [g] = await q<GateRow & { project_id: string; project: string; demo: boolean; work: string; owner_ids: string[]; owner_can_approve: boolean; one_many_roles: boolean; role_renames: RoleRenames }>(`select g.*,w.project_id,p.name as project,p.demo,w.data->>'label' as work,${WORK_OWNER_IDS_SQL} as owner_ids,
      case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
      case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles,coalesce(os.role_renames,'{}') as role_renames
    from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true where g.id=$1`, [gateId]);
  if (!g || g.demo || g.closed_at) return null;
  const [live] = await q("select 1 from deliveries where gate_id=$1 and status in ('held','queued','sent','failed')", [gateId]);
  const decisions = await q<DecisionRow>("select * from decisions where gate_id=$1 order by serial", [gateId]);
  const members = await q<{ user_id: string; name: string }>(`select m.user_id,u.name from members m join users u on u.id=m.user_id
    where m.project_id=$1 and u.disabled_at is null`, [g.project_id]);
  const out: { userId: string; mine: boolean }[] = [];
  for (const member of members) {
    const ctx = await rolesFor(q, g.project_id, member.user_id, g.owner_ids, g.owner_can_approve);
    const matches = g.requirements.some((r) => canSatisfy(r, ctx.effective, g.role_renames));
    const owner = !g.owner_can_approve && g.owner_ids.includes(member.user_id);
    const used = decisions.some((d) => d.user_id === member.user_id && d.kind === "approve" && d.digest === g.digest && !d.voided_at);
    const delegation = usedDelegation(ctx, [...new Set(g.requirements.filter((r) => canSatisfy(r, ctx.effective, g.role_renames)).flat())]);
    const fake: DecisionRow = { id: "notice", serial: Number.MAX_SAFE_INTEGER, gate_id: g.id, user_id: member.user_id, user_name: member.name, kind: "approve", roles: ctx.effective, note: null, digest: g.digest, version: g.version, behalf_of: delegation?.name ?? null, behalf_id: delegation?.id ?? null, voided_at: null, created_at: new Date() };
    const before = approvalState(g, decisions, { oneManyRoles: g.one_many_roles, ownerCanApprove: g.owner_can_approve, ownerIds: g.owner_ids, excludedDelegators: g.owner_can_approve ? [] : g.owner_ids, roleRenames: g.role_renames }).filter((x) => x.by).length;
    const after = approvalState(g, [...decisions, fake], { oneManyRoles: g.one_many_roles, ownerCanApprove: g.owner_can_approve, ownerIds: g.owner_ids, excludedDelegators: g.owner_can_approve ? [] : g.owner_ids, roleRenames: g.role_renames }).filter((x) => x.by).length;
    const mine = !live && matches && !owner && !used && after > before;
    out.push({ userId: member.user_id, mine });
  }
  return { gate: g, live: Boolean(live), members: out };
}

/** งานที่เครื่องนี้ต้องส่งเข้าแชต */
export async function jobsFor(machineId: string) {
  // ตัวเชื่อมรอหนึ่งเทิร์นนานสุด 60 นาที เกินนั้นแปลว่ามันดับกลางทาง ให้คนตัดสินใจส่งใหม่เอง
  await sql(`update deliveries d set status='failed', error='ตัวเชื่อมไม่ได้รายงานผลกลับมา ตรวจในแชตก่อนส่งซ้ำ' from gates g, works w
    where g.id=d.gate_id and w.id=g.work_id and w.session_machine_id=$1 and d.status='sent' and d.sent_at < now() - interval '65 minutes'`, [machineId]);
  await sql(`update answers a set status='failed', error='ตัวเชื่อมไม่ได้รายงานผลกลับมา ตรวจในแชตก่อนส่งซ้ำ' from questions q, works w
    where q.id=a.question_id and w.id=q.work_id and w.session_machine_id=$1 and a.status='sent' and a.sent_at < now() - interval '65 minutes'`, [machineId]);
  await holdQueued(machineId);
  return sql<DeliveryJob>(
  `select id,kind,space,dir,stage,"gateKey",digest,message,send_now as force from (
    select jobs.*,row_number() over (partition by work_id order by created_at,id) as n from (
      select d.id,d.kind,w.space,w.dir,g.stage,g.gate_key as "gateKey",d.digest,d.message,d.send_now,d.created_at,w.id as work_id
      from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id
      where d.status='queued' and g.closed_at is null and w.session_machine_id=$1
      union all
      select a.id,'answer' as kind,w.space,w.dir,coalesce(q.stage,'') as stage,q.question_key as "gateKey",a.digest,a.message,a.send_now,a.created_at,w.id as work_id
      from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id
      where a.status='queued' and q.closed_at is null and w.session_machine_id=$1
    ) jobs
  ) jobs where n=1 order by created_at`, [machineId]);
}

export async function reportDelivery(machineId: string, id: string, r: DeliveryReport) {
  await tx(async (q) => {
    const [row] = await q<{ id: string; kind: string; actor_id: string; question_type: string | null; question_closed: Date | null; question_outcome: string | null; project_id: string; project: string; demo: boolean; work: string; stage: string | null; href: string }>(`select d.id,d.kind,de.user_id as actor_id,null::text as question_type,g.closed_at as question_closed,g.outcome as question_outcome,w.project_id,p.name as project,p.demo,w.data->>'label' as work,g.stage,'/gates/'||g.id as href from deliveries d join decisions de on de.id=d.decision_id join gates g on g.id=d.gate_id join works w on w.id=g.work_id join projects p on p.id=w.project_id where d.id=$1 and w.session_machine_id=$2
      union all select a.id,'answer',a.user_id,q.type,q.closed_at,q.outcome,w.project_id,p.name,p.demo,w.data->>'label',q.stage,'/questions/'||q.id from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id join projects p on p.id=w.project_id where a.id=$1 and w.session_machine_id=$2`, [id, machineId]);
    if (!row) throw new HttpError(404, "ไม่พบรายการนี้");
    if (r.status === "sent") {
      await q("update deliveries set status='sent', attempts=attempts+1, sent_at=now(), error=null where id=$1 and status='queued'", [id]);
      await q("update answers set status='sent', attempts=attempts+1, sent_at=now(), error=null where id=$1 and status='queued'", [id]);
    } else if (r.status === "waiting") {
      const behind = Math.min(Math.max(Math.trunc(Number(r.behind)) || 0, 0), 100_000);
      await q("update deliveries set chat_open=true, behind=$2 where id=$1 and status='queued'", [id, behind]);
      await q("update answers set chat_open=true, behind=$2 where id=$1 and status='queued'", [id, behind]);
    } else if (r.status === "finished") {
      if (row.kind === "answer" && row.question_type === "chat") {
        await q("update answers set status='confirmed',confirmed_at=now(),error=null where id=$1 and status='sent'", [id]);
      } else if (row.question_type !== null) {
        await q(`update answers set status='failed',error='agent จบการทำงานแล้ว แต่ AI-DLC ยังไม่บันทึกคำตอบนี้' where id=$1 and status='sent' and question_id in (select id from questions where closed_at is null)`, [id]);
      } else {
        await q(`update deliveries d set status='failed', error='agent จบการทำงานแล้ว แต่ AI-DLC ยังไม่บันทึกผลนี้' from gates g where d.id=$1 and g.id=d.gate_id and d.status='sent' and g.closed_at is null`, [id]);
      }
    } else {
      await q("update deliveries set status=$2, error=$3 where id=$1 and status in ('queued','sent')", [id, r.status, r.error.slice(0, 1000)]);
      await q("update answers set status=$2, error=$3 where id=$1 and status in ('queued','sent')", [id, r.status, r.error.slice(0, 1000)]);
    }
    if (r.status === "failed" || r.status === "finished") {
      const [failed] = await q("select 1 from deliveries where id=$1 and status='failed' union all select 1 from answers where id=$1 and status='failed'", [id]);
      if (failed && !row.demo) {
        await notify(q, row.actor_id, "failed", id, row.work, row.href);
        await enqueueWebhook(q, row.project_id, "delivery.failed", { work: row.work, stage: row.stage, unit: null, href: row.href });
      }
    }
  });
}

export async function addEvents(projectId: string, machineId: string, events: ConnectorEvent[]) {
  for (const e of events.slice(0, 50)) {
    await sql(`insert into connector_events (id,work_id,machine_id,stage,kind,body,at)
      select $1, id, $2, $3, $4, $5, $6 from works where project_id=$7 and space=$8 and dir=$9`,
      [newId(), machineId, e.stage, e.kind, String(e.text).slice(0, 2000), e.at, projectId, e.space, e.dir]);
  }
}
