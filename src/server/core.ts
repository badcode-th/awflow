import "server-only";
import type { ConnectorEvent, DeliveryJob, DeliveryReport, WorkSnapshot } from "../../packages/connector/src/protocol";
import { requirementsFor, type Requirement, type Rule } from "@/lib/stages";
import { newId, type User } from "./auth";
import { json, sql, tx, type Sql } from "./db";
import { HttpError } from "./http";

const GATE_RESULTS: Record<string, "approved" | "changed"> = { GATE_APPROVED: "approved", GATE_REJECTED: "changed" };

/** รับภาพล่าสุดของงานจากเครื่อง แล้วปรับ gate และผลการส่งให้ตรงกับบันทึกของ AI-DLC */
export async function ingest(projectId: string, machineId: string | null, works: WorkSnapshot[]) {
  await tx(async (q) => {
    const [project] = await q<{ rules: Rule[] }>("select rules from projects where id=$1 for update", [projectId]);
    for (const w of works) {
      const [old] = await q<{ id: string; machine_id: string | null; last_activity: Date | null }>(
        "select id, machine_id, last_activity from works where project_id=$1 and space=$2 and dir=$3", [projectId, w.space, w.dir]);
      // เครื่องอื่นที่ยังไม่ได้ pull จะส่งข้อมูลเก่ามา ห้ามให้ทับของใหม่
      if (old && old.machine_id !== machineId && old.last_activity && (!w.lastActivity || new Date(w.lastActivity) < old.last_activity)) continue;
      const { docs, ...data } = w;
      const id = old?.id ?? newId();
      const light = { ...data, docs: docs.map(({ path, name, stage, sha }) => ({ path, name, stage, sha })) };
      await q(`insert into works (id,project_id,machine_id,session_machine_id,space,dir,data,last_activity) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (id) do update set machine_id=$3, session_machine_id=coalesce($4, works.session_machine_id), data=$7, last_activity=$8, updated_at=now()`,
        [id, projectId, machineId, w.hasSession ? machineId : null, w.space, w.dir, json(light), w.lastActivity]);
      for (const d of docs) {
        await q("insert into doc_versions (work_id,path,sha,body) values ($1,$2,$3,$4) on conflict do nothing", [id, d.path, d.sha, d.text]);
      }
      await syncGates(q, id, w, project.rules);
    }
  });
}

async function syncGates(q: Sql, workId: string, w: WorkSnapshot, rules: Rule[]) {
  for (const g of w.gates) {
    const [row] = await q<{ id: string; digest: string }>("select id,digest from gates where work_id=$1 and stage=$2 and gate_key=$3", [workId, g.stage, g.key]);
    if (!row) {
      const [{ v }] = await q<{ v: number }>("select coalesce(max(version),0)::int as v from gates where work_id=$1 and stage=$2", [workId, g.stage]);
      await q(`insert into gates (id,work_id,stage,gate_key,round,version,digest,docs,requirements,opened_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [newId(), workId, g.stage, g.key, g.round, v + 1, g.digest, json(g.docs), json(requirementsFor(g.stage, rules)), g.openedAt ?? new Date().toISOString()]);
    } else if (row.digest !== g.digest) {
      await q("update gates set digest=$2, docs=$3, version=version+1 where id=$1", [row.id, g.digest, json(g.docs)]);
      await q("update deliveries set status='stale', error='เอกสารเปลี่ยนหลังอนุมัติ' where gate_id=$1 and status in ('queued','failed')", [row.id]);
    }
  }
  const open = await q<{ id: string; stage: string; gate_key: string; opened_at: Date }>(
    "select id,stage,gate_key,opened_at from gates where work_id=$1 and closed_at is null", [workId]);
  for (const g of open) {
    if (w.gates.some((x) => x.stage === g.stage && x.key === g.gate_key)) continue;
    const result = w.events.find((e) => e.stage === g.stage && e.type in GATE_RESULTS && e.at && new Date(e.at) >= g.opened_at);
    const outcome = result ? GATE_RESULTS[result.type] : "closed";
    await q("update gates set closed_at=$2, outcome=$3 where id=$1", [g.id, result?.at ?? new Date().toISOString(), outcome]);
    // ยืนยันเฉพาะเมื่อผลใน AI-DLC ตรงกับที่คนกด
    await q(`update deliveries set status = case when kind=$2 then 'confirmed' else 'stale' end,
        confirmed_at = case when kind=$2 then $3::timestamptz end,
        error = case when kind=$2 then null else 'gate ปิดไปแล้วด้วยผลอื่น' end
      where gate_id=$1 and status in ('queued','sent','failed')`,
      [g.id, outcome === "changed" ? "change" : outcome === "approved" ? "approve" : "", result?.at ?? null]);
  }
}

export interface GateRow {
  id: string; work_id: string; stage: string; round: number; version: number; digest: string;
  docs: { path: string; name: string; sha: string }[]; requirements: Requirement[];
  opened_at: Date; closed_at: Date | null; outcome: string | null; project_id: string;
}
export interface DecisionRow {
  id: string; serial: number; gate_id: string; user_id: string; user_name: string; kind: "approve" | "change";
  roles: string[]; note: string | null; digest: string; version: number; created_at: Date;
}
export const canSatisfy = (req: Requirement, roles: string[]) => req.some((r) => roles.includes(r));

/** สถานะของแต่ละกลุ่มผู้อนุมัติ นับเฉพาะการกดกับเอกสารฉบับปัจจุบัน */
export function approvalState(gate: Pick<GateRow, "requirements" | "digest">, decisions: DecisionRow[]) {
  const valid = decisions.filter((d) => d.kind === "approve" && d.digest === gate.digest);
  return gate.requirements.map((roles) => {
    const by = valid.find((d) => canSatisfy(roles, d.roles));
    return { roles, by: by ? { name: by.user_name, at: by.created_at } : null };
  });
}

export async function decide(gateId: string, user: User, input: { kind: "approve" | "change"; digest: string; note: string | null }) {
  return tx(async (q) => {
    const [gate] = await q<GateRow>("select g.*, w.project_id from gates g join works w on w.id=g.work_id where g.id=$1 for update of g", [gateId]);
    const [m] = gate ? await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2", [gate.project_id, user.id]) : [];
    if (!gate || !m) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
    if (gate.closed_at) throw new HttpError(409, "ขั้นนี้ปิดไปแล้ว", "closed");
    const roles = [...new Set(gate.requirements.filter((r) => canSatisfy(r, m.roles)).flat())].filter((r) => m.roles.includes(r));
    if (!roles.length) throw new HttpError(403, "บทบาทของคุณอนุมัติขั้นนี้ไม่ได้", "role");
    if (gate.digest !== input.digest) throw new HttpError(409, "มีฉบับใหม่กว่าที่คุณอ่าน อ่านส่วนที่เปลี่ยนก่อน", "changed");
    const [live] = await q("select 1 from deliveries where gate_id=$1 and status in ('queued','sent','failed')", [gateId]);
    if (live) throw new HttpError(409, "มีคนตัดสินใจขั้นนี้แล้ว กำลังส่งให้ agent", "decided");
    const before = await q<DecisionRow>("select * from decisions where gate_id=$1", [gateId]);
    if (input.kind === "approve" && before.some((d) => d.user_id === user.id && d.kind === "approve" && d.digest === gate.digest)) {
      throw new HttpError(409, "คุณอนุมัติฉบับนี้ไปแล้ว", "decided");
    }
    const [d] = await q<DecisionRow>(
      `insert into decisions (id,gate_id,user_id,user_name,kind,roles,note,digest,version) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [newId(), gateId, user.id, user.name, input.kind, json(roles), input.note, gate.digest, gate.version]);
    const all = [...before, d];
    const complete = approvalState(gate, all).every((r) => r.by);
    if (input.kind === "change" || complete) {
      const who = input.kind === "change" ? `${user.name} (${roles.join(", ")})`
        : approvalState(gate, all).map((r) => `${r.by!.name} (${r.roles.join("/")})`).join(", ");
      // บอกให้ชัดว่าส่วนนี้ไว้อ้างอิง ไม่อย่างนั้น agent จะถามกลับว่าต้องทำอะไรกับมัน
      const ref = (did: string) => `(บันทึกอ้างอิง ไม่ต้องทำอะไรกับบรรทัดนี้: ${who} ${did}ขั้น ${gate.stage} ผ่านเว็บของทีม รายการ ${d.serial})`;
      const message = input.kind === "approve" ? `Approve\n\n${ref("อนุมัติ")}` : `Request Changes: ${input.note}\n\n${ref("ขอแก้ไข")}`;
      await q("insert into deliveries (id,gate_id,decision_id,kind,digest,message) values ($1,$2,$3,$4,$5,$6)",
        [newId(), gateId, d.id, input.kind, gate.digest, message]);
    }
    return { serial: d.serial, complete };
  });
}

/** งานที่เครื่องนี้ต้องส่งเข้าแชต */
export async function jobsFor(machineId: string) {
  // ตัวเชื่อมรอหนึ่งเทิร์นนานสุด 60 นาที เกินนั้นแปลว่ามันดับกลางทาง ให้คนตัดสินใจส่งใหม่เอง
  await sql(`update deliveries d set status='failed', error='ตัวเชื่อมไม่ได้รายงานผลกลับมา ตรวจในแชตก่อนส่งซ้ำ' from gates g, works w
    where g.id=d.gate_id and w.id=g.work_id and w.session_machine_id=$1 and d.status='sent' and d.sent_at < now() - interval '65 minutes'`, [machineId]);
  return sql<DeliveryJob>(
  `select d.id, d.kind, w.space, w.dir, g.stage, g.gate_key as "gateKey", d.digest, d.message
   from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id
   where d.status='queued' and g.closed_at is null and w.session_machine_id=$1 order by d.created_at`, [machineId]);
}

export async function reportDelivery(machineId: string, id: string, r: DeliveryReport) {
  const [row] = await sql(`select d.id from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id where d.id=$1 and w.session_machine_id=$2`, [id, machineId]);
  if (!row) throw new HttpError(404, "ไม่พบรายการนี้");
  if (r.status === "sent") await sql("update deliveries set status='sent', attempts=attempts+1, sent_at=now(), error=null where id=$1 and status='queued'", [id]);
  // agent จบเทิร์นแล้วแต่ gate เดิมยังเปิดอยู่ แปลว่า AI-DLC ไม่ได้รับผลนี้
  else if (r.status === "finished") await sql(`update deliveries d set status='failed', error='agent จบการทำงานแล้ว แต่ AI-DLC ยังไม่บันทึกผลนี้'
      from gates g where d.id=$1 and g.id=d.gate_id and d.status='sent' and g.closed_at is null`, [id]);
  else await sql("update deliveries set status=$2, error=$3 where id=$1 and status in ('queued','sent')", [id, r.status, r.error.slice(0, 1000)]);
}

export async function addEvents(projectId: string, machineId: string, events: ConnectorEvent[]) {
  for (const e of events.slice(0, 50)) {
    await sql(`insert into connector_events (id,work_id,machine_id,stage,kind,body,at)
      select $1, id, $2, $3, $4, $5, $6 from works where project_id=$7 and space=$8 and dir=$9`,
      [newId(), machineId, e.stage, e.kind, String(e.text).slice(0, 2000), e.at, projectId, e.space, e.dir]);
  }
}
