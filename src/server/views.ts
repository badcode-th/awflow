import "server-only";
import type { WorkSnapshot } from "../../packages/connector/src/protocol";
import type { DocRef, GateDetail, GateItem, HistoryItem, MachineItem, Overview, ProjectAdmin, ProjectItem, StatusView, WorkDetail, WorkItem } from "@/lib/types";
import { requireMember, requireProjectAdmin, type User } from "./auth";
import { approvalState, canSatisfy, type DecisionRow, type GateRow } from "./core";
import { sql } from "./db";
import { HttpError } from "./http";
import { WORK_OWNER_IDS_SQL } from "./ownership";
import { questionItems } from "./questions";

const ONLINE = "coalesce(m.last_seen_at > now() - interval '60 seconds' and m.revoked_at is null, false)";
type WorkData = Omit<WorkSnapshot, "docs"> & { docs: DocRef[] };

const GATES = `select g.*, w.project_id, p.name as project, p.demo, p.owner_can_approve, p.one_many_roles, w.data->>'label' as work, me.roles as my_roles,
    ${WORK_OWNER_IDS_SQL} as owner_ids,
    m.name as machine, ${ONLINE} as online, m.last_seen_at,
    (select row_to_json(x) from (select id,kind,status,error,sent_at,confirmed_at,digest from deliveries where gate_id=g.id order by (digest=g.digest) desc,created_at desc limit 1) x) as delivery
  from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id
  join members me on me.project_id=p.id and me.user_id=$1 left join machines m on m.id=w.session_machine_id`;
type GateJoin = GateRow & { project: string; demo: boolean; work: string; my_roles: string[]; owner_can_approve: boolean; one_many_roles: boolean; owner_ids: string[]; machine: string | null; online: boolean; last_seen_at: Date | null; delivery: (GateItem["delivery"] & { digest: string }) | null };

async function decisionsOf(ids: string[]) {
  return ids.length ? sql<DecisionRow>("select * from decisions where gate_id = any($1::text[]) order by serial", [ids]) : [];
}
function toItem(g: GateJoin, ds: DecisionRow[], user: User): GateItem {
  const local = ds.filter((d) => d.gate_id === g.id);
  const live = g.delivery && ["queued", "sent", "failed"].includes(g.delivery.status) ? g.delivery : null;
  const lenient = Boolean(g.closed_at || (g.delivery && g.delivery.digest === g.digest && g.delivery.status !== "stale"));
  const options = { oneManyRoles: g.one_many_roles, ownerCanApprove: g.owner_can_approve, ownerIds: g.owner_ids, lenient };
  const approvals = approvalState(g, local, options);
  const matches = g.requirements.some((r) => canSatisfy(r, g.my_roles));
  const used = local.some((d) => d.user_id === user.id && d.kind === "approve" && d.digest === g.digest && !d.voided_at);
  const owner = !g.owner_can_approve && g.owner_ids.includes(user.id);
  const before = approvals.filter((x) => x.by).length;
  const fake: DecisionRow = { id: "mine", serial: Number.MAX_SAFE_INTEGER, gate_id: g.id, user_id: user.id, user_name: user.name, kind: "approve", roles: [...g.my_roles], note: null, digest: g.digest, version: g.version, voided_at: null, created_at: new Date() };
  const after = approvalState(g, [...local, fake], { ...options, lenient: false }).filter((x) => x.by).length;
  return {
    id: g.id, workId: g.work_id, work: g.work, project: g.project, projectId: g.project_id, demo: g.demo, stage: g.stage, kind: g.kind ?? "stage", unit: g.unit ?? null, round: g.round, version: g.version,
    openedAt: iso(g.opened_at)!, closedAt: iso(g.closed_at), outcome: g.outcome, docCount: g.docs.length,
    approvals: approvals.map((a) => ({ roles: a.roles, by: a.by && { name: a.by.name, at: iso(a.by.at)! } })),
    canDecide: !g.closed_at && !live && matches,
    mine: !g.closed_at && !live && matches && !owner && !used && after > before,
    blocked: owner && matches ? "owner" : used ? "used" : null,
    delivery: g.delivery && { id: g.delivery.id, kind: g.delivery.kind, status: g.delivery.status, error: g.delivery.error, sent_at: g.delivery.sent_at, confirmed_at: g.delivery.confirmed_at },
    machine: g.machine, online: g.online, lastSeenAt: iso(g.last_seen_at),
  };
}
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

export async function gateItems(user: User, where = "g.closed_at is null", params: unknown[] = []): Promise<GateItem[]> {
  const rows = await sql<GateJoin>(`${GATES} where ${where} order by g.opened_at`, [user.id, ...params]);
  const ds = await decisionsOf(rows.map((r) => r.id));
  return rows.map((g) => toItem(g, ds, user));
}

const rank = (p: string) => (/\/reviews\//.test(p) ? 2 : /-questions\.md$/.test(p) ? 1 : 0);

export async function gateDetail(user: User, id: string): Promise<GateDetail> {
  const [g] = await sql<GateJoin>(`${GATES} where g.id=$2`, [user.id, id]);
  if (!g) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
  const ds = await decisionsOf([id]);
  const [w] = await sql<{ data: WorkData }>("select data from works where id=$1", [g.work_id]);
  // ฉบับก่อน: เอกสารที่คนตัดสินใจครั้งล่าสุดในขั้นเดียวกัน แต่เป็นคนละฉบับกับตอนนี้
  const [prev] = await sql<{ docs: GateRow["docs"] }>(
    "select docs from gates where work_id=$1 and stage=$2 and kind=$3 and unit is not distinct from $4 and id<>$5 and opened_at<$6 and digest<>$7 order by opened_at desc limit 1",
    [g.work_id, g.stage, g.kind ?? "stage", g.unit ?? null, id, g.opened_at.toISOString(), g.digest]);
  const refs = [...g.docs, ...(prev?.docs ?? [])];
  const bodies = await sql<{ path: string; sha: string; body: string }>("select path,sha,body from doc_versions where work_id=$1 and sha = any($2::text[])", [g.work_id, refs.map((r) => r.sha)]);
  const get = (r?: { path: string; sha: string }) => (r ? bodies.find((b) => b.path === r.path && b.sha === r.sha)?.body ?? null : null);
  return {
    ...toItem(g, ds, user), digest: g.digest, owner: w.data.owner, myRoles: g.my_roles, context: g.context ?? null,
    // เอกสารหลักขึ้นก่อน คำถามและผลตรวจของ AI ไว้ท้าย
    docs: g.docs.toSorted((a, b) => rank(a.path) - rank(b.path)).map((d) => {
      const old = prev?.docs.find((x) => x.path === d.path);
      return { path: d.path, name: d.name, text: get(d) ?? "", previous: prev && old?.sha !== d.sha ? get(old) ?? "" : null };
    }),
    hasPrevious: Boolean(prev),
    decisions: ds.map((d) => ({ serial: d.serial, name: d.user_name, roles: d.roles, kind: d.kind, note: d.note, version: d.version, current: d.digest === g.digest, at: iso(d.created_at)! })),
  };
}

function toWorkItem(r: { id: string; project_id: string; project: string; demo: boolean; data: WorkData; updated_at: Date; machine: string | null }, gates: GateItem[]): WorkItem {
  const g = gates.find((x) => x.workId === r.id) ?? null, d = r.data;
  return {
    id: r.id, projectId: r.project_id, project: r.project, demo: r.demo, label: d.label, lifecycle: d.lifecycle, completed: d.completed, planned: d.planned,
    stage: d.currentStage?.slug ?? null, lastActivity: d.lastActivity, owner: d.owner, questions: d.openQuestions.length, question: null, gate: g, machine: r.machine, updatedAt: iso(r.updated_at)!,
  };
}
const WORKS = `select w.id,w.project_id,p.name as project,p.demo,w.data,w.updated_at,m.name as machine from works w join projects p on p.id=w.project_id
  join members me on me.project_id=p.id and me.user_id=$1 left join machines m on m.id=w.machine_id`;

export async function projects(user: User): Promise<ProjectItem[]> {
  const ps = await sql<{ id: string; name: string; demo: boolean; is_admin: boolean }>(
    "select p.id,p.name,p.demo,m.is_admin from projects p join members m on m.project_id=p.id and m.user_id=$1 order by p.created_at", [user.id]);
  const gates = await gateItems(user);
  const questions = await questionItems(user);
  const works = (await sql(`${WORKS} order by w.last_activity desc nulls last`, [user.id])).map((w) => {
    const item = toWorkItem(w, gates);
    const open = questions.filter((x) => x.workId === item.id && !x.closedAt);
    return { ...item, questions: open.length ? open.reduce((n, x) => n + Math.max(1, x.count), 0) : item.questions, question: open[0] ?? null };
  });
  return ps.map((p) => ({ id: p.id, name: p.name, demo: p.demo, isAdmin: p.is_admin, works: works.filter((w) => w.projectId === p.id) }));
}

export async function overview(user: User, projectId: string | null): Promise<Overview> {
  if (projectId) await requireMember(projectId, user);
  const pick = <T extends { projectId: string }>(xs: T[]) => (projectId ? xs.filter((x) => x.projectId === projectId) : xs);
  const works = pick((await projects(user)).flatMap((p) => p.works)).filter((w) => !["complete", "archived"].includes(w.lifecycle));
  const gates = pick(await gateItems(user));
  const days = await sql<{ day: string; kind: string; n: number }>(
    `select to_char(d.created_at at time zone 'Asia/Bangkok','YYYY-MM-DD') as day, d.kind, count(*)::int as n
     from decisions d join gates g on g.id=d.gate_id join works w on w.id=g.work_id join members me on me.project_id=w.project_id and me.user_id=$1
     where d.created_at > now() - interval '15 days' and ($2::text is null or w.project_id=$2) group by 1,2`, [user.id, projectId]);
  const chart = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(Date.now() + 7 * 36e5 - (13 - i) * 864e5).toISOString().slice(0, 10);
    const n = (k: string) => days.find((d) => d.day === day && d.kind === k)?.n ?? 0;
    return { day, approve: n("approve"), change: n("change") };
  });
  return { gates, works, chart };
}

export async function workDetail(user: User, id: string): Promise<WorkDetail> {
  const [r] = await sql(`${WORKS} where w.id=$2`, [user.id, id]);
  if (!r) throw new HttpError(404, "ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์ดู");
  const d = r.data as WorkData;
  const gates = await gateItems(user, "w.id=$2", [id]);
  const ds = await sql<DecisionRow & { stage: string; gate_version: number }>("select d.*, g.stage from decisions d join gates g on g.id=d.gate_id where g.work_id=$1 order by d.serial desc", [id]);
  const local = await sql<{ id: string; stage: string | null; kind: string; body: string; at: Date; machine: string | null }>(
    "select e.*, m.name as machine from connector_events e left join machines m on m.id=e.machine_id where e.work_id=$1 order by e.at desc limit 100", [id]);
  const questions = (await questionItems(user)).filter((x) => x.workId === id && !x.closedAt);
  const base = toWorkItem(r, gates.filter((g) => !g.closedAt));
  return {
    ...base, questions: questions.length ? questions.reduce((n, x) => n + Math.max(1, x.count), 0) : base.questions, question: questions[0] ?? null,
    description: d.description, scope: d.scope, phases: d.phases, docs: d.docs, openQuestions: d.openQuestions, issues: d.issues,
    decisions: ds.map((x) => ({ serial: x.serial, stage: x.stage, name: x.user_name, roles: x.roles, kind: x.kind, note: x.note, version: x.version, at: iso(x.created_at)! })),
    events: [
      ...d.events.map((e) => ({ id: e.id, at: iso(e.at), type: e.type, stage: e.stage, text: e.text, source: "aidlc" as const, machine: null })),
      ...local.map((e) => ({ id: e.id, at: iso(e.at), type: e.kind, stage: e.stage, text: e.body, source: "connector" as const, machine: e.machine })),
    ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
  };
}

export async function workDoc(user: User, id: string, path: string) {
  const [r] = await sql<{ body: string }>(
    `select v.body from doc_versions v join works w on w.id=v.work_id join members me on me.project_id=w.project_id and me.user_id=$1
     cross join lateral jsonb_array_elements(w.data->'docs') x where w.id=$2 and v.path=$3 and x->>'path'=v.path and x->>'sha'=v.sha`, [user.id, id, path]);
  if (!r) throw new HttpError(404, "ไม่พบเอกสารนี้");
  return { text: r.body };
}

export async function history(user: User): Promise<HistoryItem[]> {
  const rows = await sql(
    `select d.serial,d.user_name,d.roles,d.kind,d.note,d.version,d.digest,d.created_at,g.id as gate_id,g.stage,g.outcome,w.id as work_id,w.data->>'label' as work,p.name as project,p.demo,
       dl.status,dl.confirmed_at from decisions d join gates g on g.id=d.gate_id join works w on w.id=g.work_id join projects p on p.id=w.project_id
     join members me on me.project_id=p.id and me.user_id=$1
     left join lateral (select status,confirmed_at from deliveries where gate_id=g.id and digest=d.digest order by created_at desc limit 1) dl on true
     order by d.serial desc limit 500`, [user.id]);
  return rows.map((r) => ({
    serial: r.serial, name: r.user_name, roles: r.roles, kind: r.kind, note: r.note, version: r.version, code: r.digest.slice(0, 7), at: iso(r.created_at)!,
    gateId: r.gate_id, stage: r.stage, workId: r.work_id, work: r.work, project: r.project, demo: r.demo, delivery: r.status ?? null, confirmedAt: iso(r.confirmed_at),
  }));
}

const machinesSql = `select m.id,m.name,ou.name as owner,m.agent,m.aidlc_version,m.last_seen_at,m.project_id,p.name as project, ${ONLINE} as online from machines m join projects p on p.id=m.project_id left join users ou on ou.id=m.owner_id`;
const toMachine = (m: { id: string; name: string; owner: string | null; agent: string; aidlc_version: string | null; last_seen_at: Date | null; project: string; online: boolean }): MachineItem =>
  ({ id: m.id, name: m.name, owner: m.owner, agent: m.agent, aidlcVersion: m.aidlc_version, lastSeenAt: iso(m.last_seen_at), project: m.project, online: m.online });

export async function status(user: User): Promise<StatusView> {
  const gates = await gateItems(user);
  const ms = await sql(`${machinesSql} join members me on me.project_id=p.id and me.user_id=$1 and me.is_admin where m.revoked_at is null order by m.name`, [user.id]);
  return { stuck: gates.filter((g) => g.delivery?.status === "failed" || (g.delivery?.status === "queued" && !g.online)), machines: ms.map(toMachine) };
}

export async function projectAdmin(user: User, id: string): Promise<ProjectAdmin> {
  await requireProjectAdmin(id, user);
  const [p] = await sql("select id,name,demo,rules,owner_can_approve,one_many_roles from projects where id=$1", [id]);
  const members = await sql(`select u.id,u.name,u.username,m.is_admin as "isAdmin",m.roles,u.disabled_at is not null as disabled,
      (select count(*)::int from machines mm where mm.project_id=$1 and mm.owner_id=u.id and mm.revoked_at is null) as machines
    from members m join users u on u.id=m.user_id where m.project_id=$1 order by u.name`, [id]);
  const others = await sql("select id,name,username from users where disabled_at is null and id not in (select user_id from members where project_id=$1) order by name", [id]);
  const ms = await sql(`${machinesSql} where m.project_id=$1 and m.revoked_at is null order by m.name`, [id]);
  return { id: p.id, name: p.name, demo: p.demo, rules: p.rules, policy: { ownerCanApprove: p.owner_can_approve, oneManyRoles: p.one_many_roles }, members, others, machines: ms.map(toMachine) };
}
