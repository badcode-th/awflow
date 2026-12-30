import "server-only";
import { t } from "@/lib/i18n";
import type { SnapshotQuestion, SnapshotQuestionItem, WorkSnapshot } from "../../packages/connector/src/protocol";
import type { AnswerInput, Person, QuestionDetail, QuestionItem } from "@/lib/types";
import { newId, seesAll, type User } from "./auth";
import { json, sql, tx, type Sql } from "./db";
import { HttpError } from "./http";
import { WORK_OWNER_IDS_SQL } from "./ownership";
import { shouldHold, TYPED } from "./machines";
import { notify, readPrefix } from "./notifications";
import { rolesFor, usedDelegation } from "./roles";
import { enqueueWebhook } from "./webhooks";

type QuestionRow = {
  id: string; work_id: string; project_id: string; project: string; demo: boolean; type: string;
  stage: string | null; unit: string | null; digest: string; context: string | null;
  items: SnapshotQuestionItem[]; version: number; asked_at: Date; closed_at: Date | null; outcome: string | null;
  data: WorkSnapshot; work: string; my_roles: string[]; is_member: boolean; owner_ids: string[]; machine: string | null;
  online: boolean; last_seen_at: Date | null;
  answer: { id: string; serial: number; name: string; at: Date; status: "queued" | "sent" | "confirmed" | "failed" | "stale"; error: string | null; chat_open: boolean; send_now: boolean; behind: number } | null;
};

const iso = (v: Date | string | null | undefined) => v ? new Date(v).toISOString() : null;
const ONLINE = "coalesce(m.last_seen_at > now() - interval '60 seconds' and m.revoked_at is null, false)";
const QUESTIONS = `select q.*, w.project_id, p.name as project, p.demo, w.data, w.data->>'label' as work,
    coalesce(me.roles,'[]') as my_roles, me.user_id is not null as is_member, ${WORK_OWNER_IDS_SQL} as owner_ids, m.name as machine,
    ${ONLINE} as online, m.last_seen_at,
    (select row_to_json(x) from (
      select id,serial,user_name as name,created_at as at,status,error,chat_open,send_now,behind
      from answers where question_id=q.id and (digest=q.digest or status='sent')
      order by created_at desc limit 1
    ) x) as answer
  from questions q join works w on w.id=q.work_id join projects p on p.id=w.project_id
  left join members me on me.project_id=p.id and me.user_id=$1
  left join machines m on m.id=w.session_machine_id`;

const asQuestion = (r: QuestionRow, user: User): QuestionItem => ({
  id: r.id, workId: r.work_id, work: r.work, project: r.project, projectId: r.project_id, demo: r.demo,
  type: r.type, stage: r.stage, unit: r.unit, title: r.items[0]?.title ?? r.type,
  count: Math.max(1, r.items.length), askedAt: iso(r.asked_at)!, closedAt: iso(r.closed_at), outcome: r.outcome,
  canAnswer: !user.is_auditor && (r.my_roles.length > 0 || r.owner_ids.includes(user.id)),
  answer: r.answer && { id: r.answer.id, serial: r.answer.serial, name: r.answer.name, at: iso(r.answer.at)!, status: r.answer.status, error: r.answer.error, chatOpen: r.answer.status === "queued" && r.answer.chat_open && !r.answer.send_now, behind: r.answer.behind },
  machine: r.machine, online: r.online, lastSeenAt: iso(r.last_seen_at),
});

export async function questionItems(user: User, all = Boolean(user.is_auditor)) {
  const rows = await sql<QuestionRow>(`${QUESTIONS} where q.closed_at is null and (me.user_id is not null or $2::boolean) order by q.asked_at,q.id`, [user.id, all]);
  return Promise.all(rows.map(async (r) => { const roles = await rolesFor(sql, r.project_id, user.id); return asQuestion({ ...r, my_roles: roles.effective }, user); }));
}

export async function questionDetail(user: User, id: string): Promise<QuestionDetail> {
  const [r] = await sql<QuestionRow>(`${QUESTIONS} where q.id=$2 and (me.user_id is not null or $3::boolean)`, [user.id, id, seesAll(user)]);
  if (!r) throw new HttpError(404, "ไม่พบคำถามนี้ หรือคุณไม่มีสิทธิ์ดู");
  const [given] = await sql<{ items: AnswerInput[] }>(
    "select items from answers where question_id=$1 and (digest=$2 or status='sent') order by created_at desc limit 1", [id, r.digest]);
  const item = asQuestion({ ...r, my_roles: (await rolesFor(sql, r.project_id, user.id)).effective }, user);
  const forwards = await sql<{ from_name: string; to_name: string; note: string | null; created_at: Date }>("select from_name,to_name,note,created_at from question_forwards where question_id=$1 and question_version=$2 order by created_at", [id, r.version]);
  const candidates: Person[] = [];
  const people = await sql<Person>("select u.id,u.name,u.username from members m join users u on u.id=m.user_id where m.project_id=$1 and u.disabled_at is null and not u.is_auditor and u.id<>$2 order by u.name", [r.project_id, user.id]);
  // คนที่แค่เปิดดู ส่งคำถามต่อไม่ได้
  for (const person of r.is_member && !user.is_auditor ? people : []) {
    const roles = await rolesFor(sql, r.project_id, person.id, r.owner_ids).then((x) => x.effective);
    if (roles.length || r.owner_ids.includes(person.id)) candidates.push(person);
  }
  return {
    ...item, digest: r.digest, owner: (r.data as WorkSnapshot).owner, context: r.context, items: r.items,
    given: given?.items ?? null,
    forwards: forwards.map((x) => ({ from: x.from_name, to: x.to_name, note: x.note, at: iso(x.created_at)! })),
    candidates,
  };
}

export async function forwardQuestion(id: string, user: User, toId: string, note: string | null) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from questions q join works w on w.id=q.work_id where q.id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบคำถามนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    await q("select id from users where id=any($1::text[]) order by id for update", [[user.id, toId]]);
    await q("select user_id from members where project_id=$1 and user_id=any($2::text[]) order by user_id for update", [ref.project_id, [user.id, toId]]);
    const [current] = await q<{ id: string; name: string; disabled_at: Date | null; is_auditor: boolean }>("select id,name,disabled_at,is_auditor from users where id=$1", [user.id]);
    const [member] = await q("select 1 from members where project_id=$1 and user_id=$2", [ref.project_id, user.id]);
    const [target] = await q<{ id: string; name: string; disabled_at: Date | null; is_auditor: boolean }>("select u.id,u.name,u.disabled_at,u.is_auditor from users u join members m on m.user_id=u.id and m.project_id=$2 where u.id=$1", [toId, ref.project_id]);
    const [question] = await q<QuestionRow & { owner_ids: string[] }>(`select q.*,w.project_id,w.data,w.data->>'label' as work,${WORK_OWNER_IDS_SQL} as owner_ids
      from questions q join works w on w.id=q.work_id where q.id=$1 for update of q`, [id]);
    if (!current || current.disabled_at || !member || !target || target.disabled_at || target.is_auditor || toId === user.id || !question) throw new HttpError(400, "ผู้รับต้องเป็นสมาชิกที่เปิดใช้งาน");
    if (question.closed_at || (await q("select 1 from answers where question_id=$1 and status in ('held','queued','sent','failed','confirmed')", [id])).length) throw new HttpError(409, "คำถามต้องยังเปิดและยังไม่มีคำตอบ");
    const targetRoles = await rolesFor(q, ref.project_id, toId, question.owner_ids);
    if (!targetRoles.effective.length && !question.owner_ids.includes(toId)) throw new HttpError(409, "คนนี้ตอบคำถามนี้ไม่ได้");
    const [duplicate] = await q("select 1 from question_forwards where question_id=$1 and question_version=$2 and to_id=$3", [id, question.version, toId]);
    if (duplicate) throw new HttpError(409, "ส่งต่อคำถามนี้ให้คนเดิมในฉบับนี้แล้ว");
    const forwardId = newId();
    await q("insert into question_forwards (id,question_id,question_version,from_id,from_name,to_id,to_name,note) values ($1,$2,$3,$4,$5,$6,$7,$8)", [forwardId, id, question.version, user.id, current.name, toId, target.name, note]);
    await notify(q, toId, "question", `${id}:forward:${forwardId}`, `${question.work}${note ? `: ${note}` : ""}`, `/questions/${id}`);
    return { id: forwardId };
  });
}

/** นำคำถามใน snapshot เข้า DB; ผู้เรียกต้องล็อก project และอยู่ใน transaction แล้ว */
export async function syncQuestions(q: Sql, workId: string, w: WorkSnapshot) {
  // ตัวเชื่อมรุ่นเก่าไม่ส่งสองช่องนี้
  const incoming: SnapshotQuestion[] = w.questions ?? [], ended = w.closed ?? [];
  for (const item of incoming) {
    const [old] = await q<{ id: string; digest: string; version: number; closed_at: Date | null }>(
      "select id,digest,version,closed_at from questions where work_id=$1 and question_key=$2 for update", [workId, item.key]);
    if (!old) {
      const questionId = newId();
      await q(`insert into questions (id,work_id,question_key,type,stage,unit,digest,context,items,version,asked_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10)`, [
        questionId, workId, item.key, item.type, item.stage, item.unit, item.digest, item.context, json(item.items), item.askedAt ?? new Date().toISOString(),
      ]);
      await notifyQuestionWaiters(q, questionId);
      const [work] = await q<{ project_id: string }>("select project_id from works where id=$1", [workId]);
      await enqueueWebhook(q, work.project_id, "question.opened", { work: w.label, stage: item.stage, unit: item.unit, href: `/questions/${questionId}` });
      continue;
    }
    if (old.closed_at) {
      const [workInfo] = await q<{ demo: boolean }>("select p.demo from works w join projects p on p.id=w.project_id where w.id=$1", [workId]);
      if (!workInfo?.demo) {
        const affected = await q<{ user_id: string }>("select user_id from answers where question_id=$1 and status in ('held','queued','failed')", [old.id]);
        for (const person of affected) await notify(q, person.user_id, "changed", `${old.id}:${old.digest}`, w.label, `/questions/${old.id}`);
      }
      await q("update answers set status='stale',error='คำถามฉบับเดิมปิดไปแล้ว' where question_id=$1 and status in ('held','queued','sent','failed','confirmed')", [old.id]);
      await readPrefix(q, "question", `${old.id}:`);
      await q(`update questions set type=$2,stage=$3,unit=$4,digest=$5,context=$6,items=$7,version=version+1,asked_at=$8,closed_at=null,outcome=null where id=$1`, [
        old.id, item.type, item.stage, item.unit, item.digest, item.context, json(item.items), item.askedAt ?? new Date().toISOString(),
      ]);
    } else if (old.digest !== item.digest) {
      const [workInfo] = await q<{ demo: boolean }>("select p.demo from works w join projects p on p.id=w.project_id where w.id=$1", [workId]);
      if (!workInfo?.demo) {
        const affected = await q<{ user_id: string }>("select user_id from answers where question_id=$1 and status in ('held','queued','failed')", [old.id]);
        for (const person of affected) await notify(q, person.user_id, "changed", `${old.id}:${old.digest}`, w.label, `/questions/${old.id}`);
      }
      await q("update answers set status='stale',error='คำถามเปลี่ยนหลังจากตอบ' where question_id=$1 and status in ('held','queued','failed')", [old.id]);
      await readPrefix(q, "question", `${old.id}:`);
      await notifyQuestionWaiters(q, old.id);
      await q(`update questions set type=$2,stage=$3,unit=$4,digest=$5,context=$6,items=$7,version=version+1,asked_at=$8 where id=$1`, [
        old.id, item.type, item.stage, item.unit, item.digest, item.context, json(item.items), item.askedAt ?? new Date().toISOString(),
      ]);
    } else {
      await q("update questions set context=$2 where id=$1 and context is distinct from $2", [old.id, item.context]);
    }
  }

  const keys = incoming.map((x) => x.key);
  const open = await q<{ id: string; question_key: string }>("select id,question_key from questions where work_id=$1 and closed_at is null for update", [workId]);
  for (const old of open) {
    if (keys.includes(old.question_key)) continue;
    const closed = ended.find((x) => x.key === old.question_key);
    const outcome = closed?.outcome === "approved" ? "answered" : closed?.outcome ?? "closed";
    await q("update questions set closed_at=$2,outcome=$3 where id=$1", [old.id, closed?.at ?? new Date().toISOString(), outcome]);
    await q(`update answers set status=case when $2='answered' then 'confirmed' else 'stale' end,
        confirmed_at=case when $2='answered' then coalesce($3::timestamptz,now()) end,
        error=case when $2='answered' then null else 'คำถามปิดไปแล้วโดย agent' end
      where question_id=$1 and status in ('held','queued','sent','failed','confirmed')`, [old.id, outcome, closed?.at ?? null]);
    await readPrefix(q, "question", `${old.id}:`);
  }
}

export function answerMessage(items: SnapshotQuestionItem[], answers: AnswerInput[], name: string, serial: number) {
  const lines = answers.map((a) => {
    const values = a.values.join(", ");
    if (a.key === "answer") return values ? `${values}${a.text ? `: ${a.text}` : ""}` : a.text;
    return `${a.key}: ${values || "X"}${a.text ? `. ${a.text}` : ""}`;
  });
  const ref = t(`(บันทึกอ้างอิง ไม่ต้องทำอะไรกับบรรทัดนี้: ${name} ตอบผ่านเว็บของทีม รายการ ${serial})`, `(Reference only, nothing to do with this line: ${name} answered on the team's web app, record ${serial})`);
  return `${lines.join("\n")}\n\n${ref}`;
}

async function notifyQuestionWaiters(q: Sql, questionId: string) {
  const state = await questionWaiters(q, questionId);
  if (!state) return;
  if (state.answered) return readPrefix(q, "question", `${questionId}:`);
  for (const userId of state.userIds) await notify(q, userId, "question", `${questionId}:${state.question.version}`, state.question.work, `/questions/${questionId}`);
}

/** ใครตอบคำถามนี้ได้ คืน null เมื่อปิดแล้วหรือเป็นตัวอย่าง answered คือมีคนตอบแล้ว รอส่งถึง agent */
export async function questionWaiters(q: Sql, questionId: string) {
  const [question] = await q<QuestionRow & { demo: boolean; answered: boolean }>(`select q.*,w.project_id,p.demo,w.data,w.data->>'label' as work,${WORK_OWNER_IDS_SQL} as owner_ids,
      exists (select 1 from answers a where a.question_id=q.id and a.status in ('held','queued','sent','failed','confirmed')) as answered
    from questions q join works w on w.id=q.work_id join projects p on p.id=w.project_id where q.id=$1`, [questionId]);
  if (!question || question.demo || question.closed_at) return null;
  const userIds: string[] = [];
  if (!question.answered) {
    const members = await q<{ user_id: string }>("select m.user_id from members m join users u on u.id=m.user_id where m.project_id=$1 and u.disabled_at is null", [question.project_id]);
    for (const { user_id } of members) if (question.owner_ids.includes(user_id) || (await rolesFor(q, question.project_id, user_id)).effective.length) userIds.push(user_id);
  }
  return { question, answered: question.answered, userIds };
}

const isText = (x: unknown): x is string => typeof x === "string";

function validateAnswers(items: SnapshotQuestionItem[], input: unknown): AnswerInput[] {
  if (!Array.isArray(input) || input.length !== items.length) throw new HttpError(400, "ต้องตอบคำถามให้ครบทุกข้อ");
  const byKey = new Map(items.map((x) => [x.key, x]));
  const seen = new Set<string>();
  return input.map((raw) => {
    if (!raw || typeof raw !== "object") throw new HttpError(400, "รูปแบบคำตอบไม่ถูกต้อง");
    const a = raw as Record<string, unknown>, key = a.key;
    if (!isText(key) || seen.has(key) || !byKey.has(key)) throw new HttpError(400, "ข้อคำถามไม่ถูกต้อง");
    seen.add(key);
    const item = byKey.get(key)!;
    if (!Array.isArray(a.values) || !a.values.every(isText) || new Set(a.values).size !== a.values.length) throw new HttpError(400, "ตัวเลือกไม่ถูกต้อง");
    const values = (a.values as string[]).map((x) => x.trim()).filter(Boolean), text = isText(a.text) ? a.text.trim() : "";
    if (new Set(values).size !== values.length) throw new HttpError(400, "ตัวเลือกไม่ถูกต้อง");
    if (values.length > 1 && !item.multi) throw new HttpError(400, "เลือกได้เพียงข้อเดียว");
    if (values.some((v) => !item.options.some((o) => o.value === v))) throw new HttpError(400, "ตัวเลือกไม่ถูกต้อง");
    if (text.length > 4000) throw new HttpError(400, "คำตอบยาวเกิน 4000 ตัวอักษร");
    if (!values.length && !text) throw new HttpError(400, "กรอกคำตอบให้ครบทุกข้อ");
    if (values.some((v) => /^request changes$/i.test(v)) && !text) throw new HttpError(400, "ขอแก้ไขต้องบอกรายละเอียด");
    if (!item.options.length && !text) throw new HttpError(400, "คำถามนี้ต้องการข้อความ");
    return { key, values, text };
  });
}

export async function answerQuestion(id: string, user: User, digest: string, rawAnswers: unknown) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from questions q join works w on w.id=q.work_id where q.id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบคำถามนี้ หรือคุณไม่มีสิทธิ์ดู");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    const [current] = await q<User & { disabled_at: Date | null }>("select id,username,name,is_admin,disabled_at from users where id=$1 for update", [user.id]);
    const [member] = await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2 for update", [ref.project_id, user.id]);
    const [question] = await q<QuestionRow & { owner_ids: string[] }>(`select q.*,w.project_id,w.data,w.data->>'label' as work,${WORK_OWNER_IDS_SQL} as owner_ids
      from questions q join works w on w.id=q.work_id where q.id=$1 for update of q`, [id]);
    if (!current || current.disabled_at || !member || !question) throw new HttpError(404, "ไม่พบคำถามนี้ หรือคุณไม่มีสิทธิ์ดู");
    const roleContext = await rolesFor(q, ref.project_id, user.id);
    if (!roleContext.effective.length && !question.owner_ids.includes(user.id)) throw new HttpError(403, "คุณตอบคำถามของโปรเจกต์นี้ไม่ได้");
    if (question.closed_at) throw new HttpError(409, "คำถามปิดไปแล้ว", "closed");
    if (question.digest !== digest) throw new HttpError(409, "คำถามเปลี่ยนไปแล้ว อ่านใหม่ก่อนตอบ", "changed");
    const [live] = await q("select 1 from answers where question_id=$1 and status in ('held','queued','sent','failed','confirmed')", [id]);
    if (live) throw new HttpError(409, "มีคนตอบคำถามนี้แล้ว", "decided");
    const answers = validateAnswers(question.items, rawAnswers);
    const answerId = newId(), textJob = answers.some((a) => a.text.length > 0), delegation = usedDelegation(roleContext, roleContext.effective);
    const [machine] = await q<{ owner_id: string | null; accepts: "all" | "choices" | "ask"; name: string | null }>("select m.owner_id,m.accepts,m.name from questions q join works w on w.id=q.work_id left join machines m on m.id=w.session_machine_id where q.id=$1", [id]);
    const held = shouldHold(machine?.accepts ?? "all", machine?.owner_id ?? null, user.id, textJob);
    const [row] = await q<{ serial: number }>(`insert into answers (id,question_id,user_id,user_name,digest,items,message,status,behalf_of,behalf_id)
      values ($1,$2,$3,$4,$5,$6,'',$7,$8,$9) returning serial`, [answerId, id, user.id, current.name, question.digest, json(answers), held ? "held" : "queued", delegation?.name ?? null, delegation?.id ?? null]);
    const answerText = answerMessage(question.items, answers, `${current.name}${delegation ? `${t(" แทน ", " for ")}${delegation.name}` : ""}`, row.serial);
    await q("update answers set message=$2 where id=$1", [answerId, answerText]);
    if (held && machine?.owner_id && machine.owner_id !== user.id) await notify(q, machine.owner_id, "held", answerId, `${current.name}, ${question.work}`, "/account#held");
    await notifyQuestionWaiters(q, id);
    return { serial: row.serial };
  });
}

export async function retryAnswer(id: string, user: User) {
  return tx(async (q) => {
    const [ref] = await q<{ project_id: string }>("select w.project_id from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id where a.id=$1", [id]);
    if (!ref) throw new HttpError(404, "ไม่พบรายการนี้");
    await q("select id from projects where id=$1 for update", [ref.project_id]);
    await q("select id from users where id=$1 for update", [user.id]);
    const [member] = await q<{ roles: string[] }>("select roles from members where project_id=$1 and user_id=$2 for update", [ref.project_id, user.id]);
    const [answer] = await q<{ id: string; status: string; closed_at: Date | null; session_machine_id: string | null; owner_ids: string[]; machine_owner_id: string | null; machine_accepts: "all" | "choices" | "ask" | null; user_id: string; user_name: string; work: string; typed: boolean; allowed_by: string | null; chat_open: boolean }>(`select a.chat_open,a.id,a.status,a.user_id,a.user_name,a.allowed_by,w.data->>'label' as work,${TYPED} as typed,q.closed_at,w.session_machine_id,${WORK_OWNER_IDS_SQL} as owner_ids,m.owner_id as machine_owner_id,m.accepts as machine_accepts
      from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id left join machines m on m.id=w.session_machine_id where a.id=$1 for update of a`, [id]);
    if (!member) throw new HttpError(404, "ไม่พบรายการนี้");
    if (!(await rolesFor(q, ref.project_id, user.id)).effective.length && !answer?.owner_ids.includes(user.id)) throw new HttpError(409, "ส่งซ้ำไม่ได้ รายการนี้ไม่ได้ค้างอยู่แล้ว หรือคุณไม่มีสิทธิ์");
    if (!answer || answer.closed_at || answer.status !== "failed" && !(answer.status === "queued" && answer.chat_open)) throw new HttpError(409, "ส่งซ้ำไม่ได้ รายการนี้ไม่ได้ค้างอยู่แล้ว หรือคุณไม่มีสิทธิ์");
    const [revoked] = answer.session_machine_id ? await q("select 1 from machines where id=$1 and revoked_at is not null", [answer.session_machine_id]) : [];
    if (revoked) throw new HttpError(409, "เครื่องเดิมถูกยกเลิกแล้ว จับคู่เครื่องใหม่ก่อน");
    if (answer.status === "queued") return void await q("update answers set send_now=true where id=$1", [id]);
    // เจ้าของเครื่องกดส่งใหม่เองก็คือยอมให้ส่ง
    const held = user.id !== answer.machine_owner_id && shouldHold(answer.machine_accepts ?? "all", answer.machine_owner_id, answer.user_id, answer.typed, answer.allowed_by);
    await q("update answers set status=$2,error=null,allowed_by=case when $3 then $4 else allowed_by end where id=$1", [id, held ? "held" : "queued", user.id === answer.machine_owner_id, user.id]);
    if (held) await notify(q, answer.machine_owner_id!, "held", id, `${answer.user_name}, ${answer.work}`, "/account#held");
  });
}
