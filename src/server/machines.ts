import "server-only";
import type { Accepts } from "@/lib/types";
import { audit } from "./audit";
import { type User } from "./auth";
import { sql, tx, type Sql } from "./db";
import { HttpError } from "./http";
import { notify } from "./notifications";

const accepts = (v: unknown): v is Accepts => v === "all" || v === "choices" || v === "ask";
type HeldRow = { id: string; status: string; message: string; user_id: string; user_name: string; gate_id?: string; question_id?: string; stage: string | null; project_id: string; work: string; project: string; machine_id: string; machine: string; owner_id: string };
/** allowedBy คือเจ้าของเครื่องที่กดยอมให้ส่งข้อความนี้แล้ว ไม่ต้องถามซ้ำ */
export const shouldHold = (setting: Accepts, ownerId: string | null, senderId: string, textJob: boolean, allowedBy: string | null = null) =>
  ownerId !== null && ownerId !== senderId && ownerId !== allowedBy && (setting === "ask" || setting === "choices" && textJob);

export const TYPED = "exists (select 1 from jsonb_array_elements(a.items) x where coalesce(x->>'text','')<>'')";
type Job = { id: string; type: "delivery" | "answer"; status: "held" | "queued"; sender: string; name: string; work: string; typed: boolean; allowed_by: string | null };
/** ข้อความที่ยังไม่ถึงเครื่องนี้ */
const waitingJobs = (q: Sql, machineId: string) => q<Job>(`select * from (
    select d.id,'delivery' as type,d.status,de.user_id as sender,de.user_name as name,w.data->>'label' as work,d.kind='change' as typed,d.allowed_by from deliveries d join decisions de on de.id=d.decision_id
      join gates g on g.id=d.gate_id join works w on w.id=g.work_id where d.status in ('held','queued') and w.session_machine_id=$1
    union all select a.id,'answer',a.status,a.user_id,a.user_name,w.data->>'label',${TYPED},a.allowed_by from answers a
      join questions qn on qn.id=a.question_id join works w on w.id=qn.work_id where a.status in ('held','queued') and w.session_machine_id=$1) j`, [machineId]);
async function setHeld(q: Sql, job: Job, held: boolean, ownerId: string) {
  await q(`update ${job.type === "delivery" ? "deliveries" : "answers"} set status=$2 where id=$1 and status=$3`, [job.id, held ? "held" : "queued", job.status]);
  if (held) await notify(q, ownerId, "held", job.id, `${job.name}, ${job.work}`, "/account#held");
}
/** งานอาจย้ายมาเครื่องนี้หลังมีคนกดส่ง จึงตรวจอีกครั้งก่อนปล่อยให้ตัวเชื่อม */
export async function holdQueued(machineId: string) {
  const [m] = await sql<{ accepts: Accepts; owner_id: string | null }>("select accepts,owner_id from machines where id=$1", [machineId]);
  if (!m?.owner_id || m.accepts === "all") return;
  const jobs = (await waitingJobs(sql, machineId)).filter((j) => j.status === "queued" && shouldHold(m.accepts, m.owner_id, j.sender, j.typed, j.allowed_by));
  if (jobs.length) await tx(async (q) => { for (const j of jobs) await setHeld(q, j, true, m.owner_id!); });
}

async function heldInfo(q: Sql, id: string) {
  const [d] = await q<HeldRow>(`select d.id,d.status,d.message,de.user_id,de.user_name,g.id as gate_id,g.stage,w.project_id,w.data->>'label' as work,p.name as project,m.id as machine_id,m.name as machine,m.owner_id
    from deliveries d join decisions de on de.id=d.decision_id join gates g on g.id=d.gate_id join works w on w.id=g.work_id join projects p on p.id=w.project_id join machines m on m.id=w.session_machine_id where d.id=$1 for update`, [id]);
  if (d) return { ...d, type: "delivery" as const };
  const [a] = await q<HeldRow>(`select a.id,a.status,a.message,a.user_id,a.user_name,q.id as question_id,q.stage,w.project_id,w.data->>'label' as work,p.name as project,m.id as machine_id,m.name as machine,m.owner_id
    from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id join projects p on p.id=w.project_id join machines m on m.id=w.session_machine_id where a.id=$1 for update`, [id]);
  return a ? { ...a, type: "answer" as const } : null;
}

export async function changeMachineAccepts(id: string, user: User, setting: Accepts) {
  if (!accepts(setting)) throw new HttpError(400, "ค่าการรับข้อความไม่ถูกต้อง");
  return tx(async (q) => {
    const [peek] = await q<{ project_id: string; owner_id: string | null }>("select project_id,owner_id from machines where id=$1", [id]);
    if (!peek) throw new HttpError(404, "ไม่พบเครื่องนี้");
    await q("select id from projects where id=$1 for update", [peek.project_id]);
    const [owner] = await q<{ name: string; disabled_at: Date | null }>("select name,disabled_at from users where id=$1 for update", [peek.owner_id]);
    const [m] = await q<{ id: string; name: string; accepts: Accepts; owner_id: string | null; project_id: string; project: string }>("select m.*,p.name as project from machines m join projects p on p.id=m.project_id where m.id=$1 for update", [id]);
    if (!m) throw new HttpError(404, "ไม่พบเครื่องนี้");
    if (!owner || owner.disabled_at || m.owner_id !== user.id) throw new HttpError(403, "เฉพาะเจ้าของเครื่องเท่านั้น");
    if (m.accepts === setting) return { ok: true };
    await q("update machines set accepts=$2 where id=$1", [id, setting]);
    for (const job of await waitingJobs(q, id)) {
      const hold = shouldHold(setting, user.id, job.sender, job.typed, job.allowed_by);
      if (hold !== (job.status === "held")) await setHeld(q, job, hold, user.id);
    }
    await audit(q, { action: "machine_accepts", topic: "machine", actorId: user.id, actorName: user.name, target: m.name, projectId: m.project_id, projectName: m.project, detail: { before: { accepts: m.accepts }, after: { accepts: setting } } });
    return { ok: true };
  });
}

export async function releaseHeld(id: string, user: User, send: boolean) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>(`select w.project_id from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id where d.id=$1
      union all select w.project_id from answers a join questions qn on qn.id=a.question_id join works w on w.id=qn.work_id where a.id=$1`, [id]);
    if (!ref) throw new HttpError(404, "ไม่พบข้อความที่รออนุญาต");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    const row = await heldInfo(q, id);
    if (!row || row.status !== "held" || row.owner_id !== user.id) throw new HttpError(404, "ไม่พบข้อความที่รออนุญาต");
    const table = row.type === "delivery" ? "deliveries" : "answers";
    const next = send ? "queued" : "failed", error = send ? null : "เจ้าของเครื่องไม่ให้ส่งข้อความนี้";
    await q(`update ${table} set status=$2,error=$3,allowed_by=$4 where id=$1 and status='held'`, [id, next, error, send ? user.id : null]);
    if (!send && row.user_id !== user.id) await notify(q, row.user_id, "failed", id, row.work, row.type === "delivery" ? `/gates/${row.gate_id}` : `/questions/${row.question_id}`);
    await audit(q, { action: send ? "message_released" : "message_declined", topic: "machine", actorId: user.id, actorName: user.name, target: row.machine, projectId: row.project_id, projectName: row.project, detail: { message: id } });
    return { ok: true };
  });
}
