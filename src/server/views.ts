import "server-only";
import type { WorkSnapshot } from "../../packages/connector/src/protocol";
import { redact } from "../../packages/connector/src/redact";
import { planView } from "./plan";
import { customStages } from "./stages";
import { changedSince, stageGaps } from "@/lib/readiness";
import { allStages, isBuiltIn, requirementsFor, resolveRole, stageName, type Rule } from "@/lib/stages";
import type { DocRef, GateDetail, GateItem, HistoryPage, Person, MachineItem, Overview, ProjectAdmin, ProjectItem, StatusView, WebhookEvent, WorkDetail, WorkItem } from "@/lib/types";
import { requireMember, requireProjectAdmin, seesAll, type User } from "./auth";
import { approvalState, canSatisfy, type DecisionRow, type GateRow } from "./core";
import { sql } from "./db";
import { HttpError } from "./http";
import { wordsLike, type PageQuery } from "./page";
import { WORK_OWNER_IDS_SQL } from "./ownership";
import { questionItems } from "./questions";
import { roleSettings, rolesFor, usedDelegation } from "./roles";
import { webhookView } from "./webhooks";
import { mailStatus } from "./mail";
import { imagePaths } from "./images";
import { commitLink, machineRepos, reposOf, workGit } from "./repos";
import type { RepoWeb } from "@/lib/git-links";
import { expectedConnectorBuild, outdated } from "./connector-build";

const ONLINE = "coalesce(m.last_seen_at > now() - interval '60 seconds' and m.revoked_at is null, false)";
type WorkData = Omit<WorkSnapshot, "docs"> & { docs: DocRef[] };

const GATES = `select g.*, w.project_id, p.name as project, p.demo,
    case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
    case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles, w.data->>'label' as work, coalesce(me.roles,'[]') as my_roles, coalesce(me.is_admin,false) as my_admin, me.user_id is not null as is_member,
    ${WORK_OWNER_IDS_SQL} as owner_ids,
    m.name as machine, ${ONLINE} as online, m.last_seen_at,
    (select row_to_json(x) from (select id,kind,status,error,sent_at,confirmed_at,digest,chat_open,send_now,behind from deliveries where gate_id=g.id order by (digest=g.digest) desc,created_at desc limit 1) x) as delivery,
    coalesce(os.role_renames,'{}') as role_renames
  from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true
  left join members me on me.project_id=p.id and me.user_id=$1 left join machines m on m.id=w.session_machine_id`;
type GateJoin = GateRow & { project: string; demo: boolean; work: string; my_roles: string[]; my_admin: boolean; is_member: boolean; my_behalf_of: string | null; owner_can_approve: boolean; one_many_roles: boolean; owner_ids: string[]; machine: string | null; online: boolean; last_seen_at: Date | null; delivery: (GateItem["delivery"] & { digest: string; chat_open: boolean; send_now: boolean }) | null; role_renames: Record<string, string> };

async function decisionsOf(ids: string[]) {
  return ids.length ? sql<DecisionRow>("select * from decisions where gate_id = any($1::text[]) order by serial", [ids]) : [];
}
function toItem(g: GateJoin, ds: DecisionRow[], user: User): GateItem {
  const local = ds.filter((d) => d.gate_id === g.id);
  const roleRenames = g.closed_at ? {} : g.role_renames;
  const live = g.delivery && ["held", "queued", "sent", "failed"].includes(g.delivery.status) ? g.delivery : null;
  const lenient = Boolean(g.closed_at || (g.delivery && g.delivery.digest === g.digest && g.delivery.status !== "stale"));
  const options = { oneManyRoles: g.one_many_roles, ownerCanApprove: g.owner_can_approve, ownerIds: g.owner_ids, excludedDelegators: g.owner_can_approve ? [] : g.owner_ids, lenient, roleRenames };
  const approvals = approvalState(g, local, options);
  const matches = g.requirements.some((r) => canSatisfy(r, g.my_roles, roleRenames));
  const used = local.some((d) => d.user_id === user.id && d.kind === "approve" && d.digest === g.digest && !d.voided_at);
  const owner = !g.owner_can_approve && g.owner_ids.includes(user.id);
  const before = approvals.filter((x) => x.by).length;
  const fake: DecisionRow = { id: "mine", serial: Number.MAX_SAFE_INTEGER, gate_id: g.id, user_id: user.id, user_name: user.name, kind: "approve", roles: [...g.my_roles], note: null, digest: g.digest, version: g.version, behalf_of: g.my_behalf_of, behalf_id: null, voided_at: null, created_at: new Date() };
  const after = approvalState(g, [...local, fake], { ...options, lenient: false }).filter((x) => x.by).length;
  return {
    id: g.id, workId: g.work_id, work: g.work, project: g.project, projectId: g.project_id, demo: g.demo, stage: g.stage, kind: g.kind ?? "stage", unit: g.unit ?? null, round: g.round, version: g.version,
    openedAt: iso(g.opened_at)!, closedAt: iso(g.closed_at), outcome: g.outcome, docCount: g.docs.length,
    approvals: approvals.map((a) => ({ roles: a.roles, by: a.by && { name: a.by.name, at: iso(a.by.at)! } })),
    canDecide: !user.is_auditor && !g.closed_at && !live && matches,
    canComment: !user.is_auditor && g.is_member,
    canRetry: !user.is_auditor && (g.my_admin || g.my_roles.length > 0),
    mine: !user.is_auditor && !g.closed_at && !live && matches && !owner && !used && after > before,
    blocked: owner && matches ? "owner" : used ? "used" : null,
    delivery: g.delivery && { id: g.delivery.id, kind: g.delivery.kind, status: g.delivery.status, error: g.delivery.error, sent_at: g.delivery.sent_at, confirmed_at: g.delivery.confirmed_at, chatOpen: g.delivery.status === "queued" && g.delivery.chat_open && !g.delivery.send_now, behind: g.delivery.behind },
    machine: g.machine, online: g.online, lastSeenAt: iso(g.last_seen_at), onBehalfOf: g.my_behalf_of,
  };
}
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

export function workUnits(value: unknown, repos: Map<string, RepoWeb> = new Map()): WorkDetail["units"] {
  if (!Array.isArray(value)) return [];
  return value.filter((unit): unit is Record<string, unknown> => Boolean(unit) && typeof unit === "object" && !Array.isArray(unit)).map((unit) => {
    const safeFile = (file: unknown): file is string => typeof file === "string" && file.length <= 1000 && !file.includes("\0") && !file.startsWith(":") && !/^([/\\]|[a-zA-Z]:[/\\])/.test(file) && !file.replaceAll("\\", "/").split("/").includes("..");
    const commits = Array.isArray(unit.commits) && unit.commits.length <= 20 ? unit.commits.filter((commit): commit is Record<string, unknown> => {
      if (!commit || typeof commit !== "object" || Array.isArray(commit)) return false;
      const row = commit as Record<string, unknown>;
      return typeof row.sha === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(row.sha)
        && typeof row.subject === "string" && row.subject.length <= 200
        && typeof row.author === "string" && row.author.length <= 200 && !row.author.includes("@")
        && typeof row.at === "string" && !Number.isNaN(new Date(row.at).getTime())
        && Array.isArray(row.files) && row.files.every(safeFile);
    }).map((commit) => ({ sha: commit.sha as string, subject: redact(commit.subject as string).slice(0, 200), author: commit.author as string, at: new Date(commit.at as string).toISOString(), files: (commit.files as string[]).slice(0, 200), ...(typeof commit.repo === "string" ? { repo: commit.repo.slice(0, 200), pushed: commit.pushed === true } : {}) })).map((commit) => ({ ...commit, url: commitLink(commit, repos) })) : [];
    const uncommitted = Array.isArray(unit.uncommitted) && unit.uncommitted.length <= 200 && unit.uncommitted.every(safeFile) ? unit.uncommitted : [];
    return { ...unit, commits, uncommitted } as WorkDetail["units"][number];
  });
}

export async function gateItems(user: User, where = "g.closed_at is null", params: unknown[] = [], all = Boolean(user.is_auditor)): Promise<GateItem[]> {
  const rows = await sql<GateJoin>(`${GATES} where ${all ? "true" : "me.user_id is not null"} and ${where} order by g.opened_at`, [user.id, ...params]);
  for (const row of rows) { const context = await rolesFor(sql, row.project_id, user.id, row.owner_ids, row.owner_can_approve); row.my_roles = context.effective; row.my_behalf_of = usedDelegation(context, [...new Set(row.requirements.flat())])?.name ?? null; }
  const ds = await decisionsOf(rows.map((r) => r.id));
  return rows.map((g) => toItem(g, ds, user));
}

/** เทียบจากสิ่งที่เครื่องส่งมาแล้วเท่านั้น คำถามของขั้นอื่นหรือ Unit อื่นไม่เกี่ยวกับเรื่องนี้ */
async function readinessOf(g: GateJoin, data: WorkData): Promise<GateDetail["readiness"]> {
  const [questions, approved] = await Promise.all([
    sql<{ id: string; type: string; items: { title?: string }[] }>("select id,type,items from questions where work_id=$1 and closed_at is null and (stage is null or stage=$2) and ($3::text is null or unit is null or unit=$3) order by asked_at,id", [g.work_id, g.stage, g.unit ?? null]),
    sql<{ id: string; stage: string; docs: GateRow["docs"] }>("select distinct on (stage) id,stage,docs from gates where work_id=$1 and kind='stage' and outcome='approved' and stage<>$2 order by stage,opened_at desc,version desc", [g.work_id, g.stage]),
  ]);
  const order = (data.phases ?? []).flatMap((p) => p.stages.map((s) => s.slug)), at = order.indexOf(g.stage);
  return {
    questions: questions.map((x) => ({ id: x.id, title: x.items[0]?.title || x.type })),
    gaps: stageGaps(data.trace ?? [], g.stage, g.unit ?? null),
    approved: approved.filter((x) => at < 0 || order.indexOf(x.stage) < at).length,
    changed: changedSince(approved, data.docs, order, g.stage),
  };
}

const rank = (p: string) => (/\/reviews\//.test(p) ? 2 : /-questions\.md$/.test(p) ? 1 : 0);

export async function gateDetail(user: User, id: string): Promise<GateDetail> {
  const [g] = await sql<GateJoin>(`${GATES} where g.id=$2 and ${seesAll(user) ? "true" : "me.user_id is not null"}`, [user.id, id]);
  if (!g) throw new HttpError(404, "ไม่พบเรื่องนี้ หรือคุณไม่มีสิทธิ์ดู");
  { const context = await rolesFor(sql, g.project_id, user.id, g.owner_ids, g.owner_can_approve); g.my_roles = context.effective; g.my_behalf_of = usedDelegation(context, [...new Set(g.requirements.flat())])?.name ?? null; }
  const ds = await decisionsOf([id]);
  const [w] = await sql<{ space: string; dir: string; data: WorkData }>("select space,dir,data from works where id=$1", [g.work_id]);
  // ฉบับก่อน: เอกสารที่คนตัดสินใจครั้งล่าสุดในขั้นเดียวกัน แต่เป็นคนละฉบับกับตอนนี้
  const [prev] = await sql<{ docs: GateRow["docs"] }>(
    "select docs from gates where work_id=$1 and stage=$2 and kind=$3 and unit is not distinct from $4 and id<>$5 and opened_at<$6 and digest<>$7 order by opened_at desc limit 1",
    [g.work_id, g.stage, g.kind ?? "stage", g.unit ?? null, id, g.opened_at.toISOString(), g.digest]);
  const refs = [...g.docs, ...(prev?.docs ?? [])];
  const bodies = await sql<{ path: string; sha: string; body: string }>("select path,sha,body from doc_versions where work_id=$1 and sha = any($2::text[])", [g.work_id, refs.map((r) => r.sha)]);
  const get = (r?: { path: string; sha: string }) => (r ? bodies.find((b) => b.path === r.path && b.sha === r.sha)?.body ?? null : null);
  const comments = await sql<{ id: string; path: string; sha: string; block: number; quote: string; user_name: string; user_id: string; body: string; created_at: Date; sent_at: Date | null }>(
    "select id,path,sha,block,quote,user_name,user_id,body,created_at,sent_at from doc_comments where gate_id=$1 and deleted_at is null and (path,sha) in (select x->>'path',x->>'sha' from jsonb_array_elements($2::jsonb) x) order by created_at", [id, JSON.stringify(g.docs)]);
  const readiness = g.closed_at ? null : await readinessOf(g, w.data);
  const images = await imagePaths(g.project_id);
  const prefix = `aidlc/spaces/${w.space}/intents/${w.dir}/`;
  const imageMatch = (filePath: string) => {
    if (!filePath.startsWith(prefix)) return false;
    const folders = filePath.slice(prefix.length).split("/").slice(0, -1);
    return folders.includes(g.stage) && (!g.unit || folders.includes(g.unit));
  };
  return {
    ...toItem(g, ds, user), digest: g.digest, owner: w.data.owner, myRoles: g.my_roles, context: g.context ?? null, readiness,
    // เอกสารหลักขึ้นก่อน คำถามและผลตรวจของ AI ไว้ท้าย
    docs: g.docs.toSorted((a, b) => rank(a.path) - rank(b.path)).map((d) => {
      const old = prev?.docs.find((x) => x.path === d.path);
      return { path: d.path, name: d.name, sha: d.sha, text: get(d) ?? "", previous: prev && old?.sha !== d.sha ? get(old) ?? "" : null };
    }),
    images: images.filter((image) => imageMatch(image.path)).map((image) => ({ path: image.path, name: image.path.slice(image.path.lastIndexOf("/") + 1) })),
    comments: comments.map((comment) => ({ id: comment.id, path: comment.path, sha: comment.sha, block: comment.block, quote: comment.quote, name: comment.user_name, mine: comment.user_id === user.id, body: comment.body, at: iso(comment.created_at)!, sent: Boolean(comment.sent_at) })),
    hasPrevious: Boolean(prev),
    decisions: ds.map((d) => ({ serial: d.serial, name: d.user_name, behalf: d.behalf_of, roles: d.roles, kind: d.kind, note: d.note, version: d.version, current: d.digest === g.digest, at: iso(d.created_at)! })),
  };
}

function toWorkItem(r: { id: string; project_id: string; project: string; demo: boolean; data: WorkData; updated_at: Date; machine: string | null; responsible: string | null }, gates: GateItem[]): WorkItem {
  const g = gates.find((x) => x.workId === r.id) ?? null, d = r.data;
  return {
    id: r.id, projectId: r.project_id, project: r.project, demo: r.demo, label: d.label, lifecycle: d.lifecycle, completed: d.completed, planned: d.planned,
    stage: d.currentStage?.slug ?? null, lastActivity: d.lastActivity, owner: d.owner, responsible: r.responsible, questions: d.openQuestions.length, question: null, gate: g, machine: r.machine, updatedAt: iso(r.updated_at)!,
  };
}
const WORKS = `select w.id,w.project_id,p.name as project,p.demo,w.data,w.updated_at,w.machine_id,m.name as machine,ru.name as responsible from works w join projects p on p.id=w.project_id
  left join members me on me.project_id=p.id and me.user_id=$1 left join users ru on ru.id=w.responsible_id left join machines m on m.id=w.machine_id`;

export async function projects(user: User): Promise<ProjectItem[]> {
  const ps = await sql<{ id: string; name: string; demo: boolean; is_admin: boolean }>(
    `select p.id,p.name,p.demo,coalesce(m.is_admin,false) as is_admin from projects p left join members m on m.project_id=p.id and m.user_id=$1
     where ${seesAll(user) ? "true" : "m.user_id is not null"} order by p.created_at`, [user.id]);
  const gates = await gateItems(user, undefined, undefined, seesAll(user));
  const questions = await questionItems(user, seesAll(user));
  const works = (await sql(`${WORKS} where ${seesAll(user) ? "true" : "me.user_id is not null"} order by w.last_activity desc nulls last`, [user.id])).map((w) => {
    const item = toWorkItem(w, gates);
    const open = questions.filter((x) => x.workId === item.id && !x.closedAt);
    return { ...item, questions: open.length ? open.reduce((n, x) => n + Math.max(1, x.count), 0) : item.questions, question: open[0] ?? null };
  });
  const repos = await reposOf(ps.map((p) => p.id));
  return ps.map((p) => ({ repos: repos.get(p.id) ?? null, id: p.id, name: p.name, demo: p.demo, isAdmin: p.is_admin, works: works.filter((w) => w.projectId === p.id) }));
}

export async function overview(user: User, projectId: string | null): Promise<Overview> {
  if (projectId && !seesAll(user)) await requireMember(projectId, user);
  const pick = <T extends { projectId: string }>(xs: T[]) => (projectId ? xs.filter((x) => x.projectId === projectId) : xs);
  const works = pick((await projects(user)).flatMap((p) => p.works)).filter((w) => !["complete", "archived"].includes(w.lifecycle));
  const gates = pick(await gateItems(user, undefined, undefined, seesAll(user)));
  const days = await sql<{ day: string; kind: string; n: number }>(
    `select to_char(d.created_at at time zone 'Asia/Bangkok','YYYY-MM-DD') as day, d.kind, count(*)::int as n
     from decisions d join gates g on g.id=d.gate_id join works w on w.id=g.work_id left join members me on me.project_id=w.project_id and me.user_id=$1
     where d.created_at > now() - interval '15 days' and (${seesAll(user) ? "true" : "me.user_id is not null"}) and ($2::text is null or w.project_id=$2) group by 1,2`, [user.id, projectId]);
  const chart = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(Date.now() + 7 * 36e5 - (13 - i) * 864e5).toISOString().slice(0, 10);
    const n = (k: string) => days.find((d) => d.day === day && d.kind === k)?.n ?? 0;
    return { day, approve: n("approve"), change: n("change") };
  });
  const waiting = await roleWaiting(user, projectId);
  const questions = pick(await questionItems(user, seesAll(user)));
  const speed = await deliverySpeed(user, projectId);
  return { gates, questions, works, chart, waiting, speed };
}

type WaitingGate = Pick<GateRow, "id" | "requirements" | "digest" | "opened_at" | "closed_at"> & {
  project_id: string; demo: boolean; one_many_roles: boolean; owner_can_approve: boolean; owner_ids: string[]; live: boolean;
};

const median = (values: number[]) => {
  if (!values.length) return null;
  const xs = values.toSorted((a, b) => a - b), middle = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[middle] : (xs[middle - 1] + xs[middle]) / 2;
};

async function deliverySpeed(user: User, projectId: string | null): Promise<Overview["speed"]> {
  const seen = seesAll(user) ? "true" : "me.user_id is not null";
  const rows = await sql<{ chat: number | null; agent: number | null }>(`select extract(epoch from x.sent_at - x.created_at)::float8 as chat, extract(epoch from x.confirmed_at - x.created_at)::float8 as agent
    from (select w.id as work_id,d.created_at,d.sent_at,d.confirmed_at from deliveries d join gates g on g.id=d.gate_id join works w on w.id=g.work_id
          union all select w.id,a.created_at,a.sent_at,a.confirmed_at from answers a join questions q on q.id=a.question_id join works w on w.id=q.work_id) x
    join works w on w.id=x.work_id join projects p on p.id=w.project_id left join members me on me.project_id=p.id and me.user_id=$1
    where not p.demo and x.created_at > now() - interval '30 days' and ${seen} and ($2::text is null or p.id=$2)`, [user.id, projectId]);
  // เวลาของเครื่องอาจช้ากว่าเซิร์ฟเวอร์ จึงไม่ให้ติดลบ
  const chat = rows.flatMap((r) => (r.chat === null ? [] : [Math.max(0, r.chat)])), agent = rows.flatMap((r) => (r.agent === null ? [] : [Math.max(0, r.agent)]));
  return { sent: chat.length, chatSeconds: median(chat), withinMinute: chat.filter((s) => s <= 60).length, confirmed: agent.length, agentSeconds: median(agent) };
}

async function roleWaiting(user: User, projectId: string | null): Promise<Overview["waiting"]> {
  const settings = await roleSettings(sql);
  const projects = await sql<{ id: string; demo: boolean }>(`select p.id,p.demo from projects p left join members m on m.project_id=p.id and m.user_id=$1
    where (${seesAll(user) ? "true" : "m.user_id is not null"}) and ($2::text is null or p.id=$2) order by p.id`, [user.id, projectId]);
  const real = projects.some((project) => !project.demo);
  const visible = seesAll(user) ? projects : projects.filter((project) => projectId || !real || !project.demo);
  if (!visible.length) return settings.roles.map((role) => ({ role, open: 0, oldest: null, done: 0, medianHours: null }));
  const ids = visible.map((project) => project.id);
  const gates = await sql<WaitingGate>(`select g.id,g.requirements,g.digest,g.opened_at,g.closed_at,w.project_id,p.demo,
      exists(select 1 from deliveries d where d.gate_id=g.id and d.status in ('held','queued','sent','failed')) as live,
      case when p.demo or not coalesce(os.lock_owner,false) then p.owner_can_approve else false end as owner_can_approve,
      case when p.demo or not coalesce(os.lock_roles,false) then p.one_many_roles else false end as one_many_roles,
      ${WORK_OWNER_IDS_SQL} as owner_ids
    from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id left join org_settings os on os.id=true
    where w.project_id=any($1::text[]) and (g.closed_at is null or g.closed_at > now() - interval '30 days')`, [ids]);
  const decisions = await sql<DecisionRow>(`select d.* from decisions d join gates g on g.id=d.gate_id join works w on w.id=g.work_id
    where w.project_id=any($1::text[]) and (g.closed_at is null or g.closed_at > now() - interval '30 days')`, [ids]);
  const byGate = Map.groupBy(decisions, (decision) => decision.gate_id);
  const recent = Date.now() - 30 * 864e5;
  const open = new Map<string, { count: number; oldest: Date | null }>();
  const samples = new Map<string, number[]>();
  for (const gate of gates) {
    const roleRenames = gate.closed_at ? {} : settings.renames;
    const options = { oneManyRoles: gate.one_many_roles, ownerCanApprove: gate.owner_can_approve, ownerIds: gate.owner_ids, excludedDelegators: gate.owner_can_approve ? [] : gate.owner_ids, roleRenames };
    if (!gate.closed_at && !gate.live) {
      const missing = new Set(approvalState(gate, byGate.get(gate.id) ?? [], options).flatMap((group) => group.by ? [] : group.roles));
      for (const role of missing) {
        const current = open.get(role);
        if (!current) open.set(role, { count: 1, oldest: gate.opened_at });
        else { current.count++; if (!current.oldest || gate.opened_at < current.oldest) current.oldest = gate.opened_at; }
      }
    }
    const first = new Map<string, Date>();
    for (const decision of byGate.get(gate.id) ?? []) {
      if (decision.voided_at || decision.digest !== gate.digest || !["approve", "change"].includes(decision.kind) || decision.created_at < gate.opened_at) continue;
      for (const role of decision.roles.map((value) => resolveRole(value, settings.renames))) {
        const at = new Date(decision.created_at);
        if (!first.has(role) || at < first.get(role)!) first.set(role, at);
      }
    }
    for (const [role, at] of first) {
      if (at.getTime() < recent) continue;
      const hours = Math.max(0, (at.getTime() - new Date(gate.opened_at).getTime()) / 36e5);
      const values = samples.get(role) ?? [];
      values.push(hours); samples.set(role, values);
    }
  }
  return settings.roles.map((role) => ({ role, open: open.get(role)?.count ?? 0, oldest: iso(open.get(role)?.oldest), done: samples.get(role)?.length ?? 0, medianHours: median(samples.get(role) ?? []) }));
}

export async function workDetail(user: User, id: string): Promise<WorkDetail> {
  const [r] = await sql(`${WORKS} where w.id=$2 and (${seesAll(user) ? "true" : "me.user_id is not null"})`, [user.id, id]);
  if (!r) throw new HttpError(404, "ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์ดู");
  const d = r.data as WorkData;
  const gates = await gateItems(user, "w.id=$2", [id]);
  const ds = await sql<DecisionRow & { stage: string; gate_version: number }>("select d.*, g.stage from decisions d join gates g on g.id=d.gate_id where g.work_id=$1 order by d.serial desc", [id]);
  const local = await sql<{ id: string; stage: string | null; kind: string; body: string; at: Date; machine: string | null }>(
    "select e.*, m.name as machine from connector_events e left join machines m on m.id=e.machine_id where e.work_id=$1 order by e.at desc limit 100", [id]);
  const questions = (await questionItems(user)).filter((x) => x.workId === id && !x.closedAt);
  const repos = await machineRepos(r.machine_id);
  const base = toWorkItem(r, gates.filter((g) => !g.closedAt));
  const [other] = await sql<{ from_name: string; to_name: string; owner_id: string | null }>(`select f.name as from_name,o.name as to_name,o.owner_id from works w
    join machines f on f.id=w.session_machine_id join machines o on o.id=w.other_session_machine_id where w.id=$1 and o.revoked_at is null`, [id]);
  return {
    otherChat: other ? { from: other.from_name, to: other.to_name, canMove: other.owner_id === user.id } : null,
    ...base, questions: questions.length ? questions.reduce((n, x) => n + Math.max(1, x.count), 0) : base.questions, question: questions[0] ?? null,
    description: d.description, scope: d.scope, phases: d.phases, docs: d.docs, openQuestions: d.openQuestions, issues: d.issues, units: workUnits(d.units, repos), ...workGit(d, repos), trace: d.trace ?? [],
    decisions: ds.map((x) => ({ serial: x.serial, stage: x.stage, name: x.user_name, behalf: x.behalf_of, roles: x.roles, kind: x.kind, note: x.note, version: x.version, at: iso(x.created_at)! })),
    events: [
      ...d.events.map((e) => ({ id: e.id, at: iso(e.at), type: e.type, stage: e.stage, text: e.text, source: "aidlc" as const, machine: null })),
      ...local.map((e) => ({ id: e.id, at: iso(e.at), type: e.kind, stage: e.stage, text: e.body, source: "connector" as const, machine: e.machine })),
    ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
  };
}

export async function workDoc(user: User, id: string, path: string) {
  const [r] = await sql<{ body: string }>(
    `select v.body from doc_versions v join works w on w.id=v.work_id left join members me on me.project_id=w.project_id and me.user_id=$1
     cross join lateral jsonb_array_elements(w.data->'docs') x where w.id=$2 and v.path=$3 and x->>'path'=v.path and x->>'sha'=v.sha and (${seesAll(user) ? "true" : "me.user_id is not null"})`, [user.id, id, path]);
  if (!r) throw new HttpError(404, "ไม่พบเอกสารนี้");
  return { text: r.body };
}

export interface HistoryFilter { q?: string | null; kind?: "approve" | "change" | null; person?: string | null; stage?: string | null; project?: string | null; from?: string | null; before?: number | null }
export async function history(user: User, f: HistoryFilter = {}, page: PageQuery = { limit: 25, offset: 0 }): Promise<HistoryPage> {
  const from = "from decisions d join gates g on g.id=d.gate_id join works w on w.id=g.work_id join projects p on p.id=w.project_id left join members me on me.project_id=p.id and me.user_id=$1";
  const seen = seesAll(user) ? "true" : "me.user_id is not null";
  const params: unknown[] = [user.id], where = [seen];
  const add = (column: string, value: unknown) => { if (value) { params.push(value); where.push(`${column}$${params.length}`); } };
  add("d.kind=", f.kind); add("d.user_id=", f.person); add("g.stage=", f.stage); add("p.id=", f.project); add("d.created_at>=", f.from); add("d.serial<", f.before);
  where.push(...wordsLike("concat_ws(' ',d.serial,d.user_name,w.data->>'label',p.name,d.note)", f.q ?? null, params));
  const [count] = await sql<{ n: number }>(`select count(*)::int as n ${from} where ${where.join(" and ")}`, params);
  const rows = await sql(
    `select d.serial,d.user_name,d.behalf_of,d.roles,d.kind,d.note,d.version,d.digest,d.created_at,g.id as gate_id,g.stage,g.outcome,w.id as work_id,w.data->>'label' as work,p.name as project,p.demo,
       dl.status,dl.confirmed_at ${from}
     left join lateral (select status,confirmed_at from deliveries where gate_id=g.id and digest=d.digest order by created_at desc limit 1) dl on true
     where ${where.join(" and ")} order by d.serial desc limit $${params.length + 1} offset $${params.length + 2}`, [...params, page.limit, page.offset]);
  const people = await sql<Person>(`select u.id,u.name,u.username from users u where u.id in (select d.user_id ${from} where ${seen}) order by u.name,u.username`, [user.id]);
  return { total: count.n, people, items: rows.map((r) => ({
    serial: r.serial, name: r.user_name, behalf: r.behalf_of, roles: r.roles, kind: r.kind, note: r.note, version: r.version, code: r.digest.slice(0, 7), at: iso(r.created_at)!,
    gateId: r.gate_id, stage: r.stage, workId: r.work_id, work: r.work, project: r.project, demo: r.demo, delivery: r.status ?? null, confirmedAt: iso(r.confirmed_at),
  })) };
}

const machinesSql = `select m.id,m.name,ou.name as owner,m.agent,m.aidlc_version,m.connector_build,m.plan,m.last_seen_at,m.project_id,p.name as project, ${ONLINE} as online,
  (select w.id from works w where w.session_machine_id=m.id order by w.last_activity desc nulls last limit 1) as work_id from machines m join projects p on p.id=m.project_id left join users ou on ou.id=m.owner_id`;
const toMachine = (m: { id: string; name: string; owner: string | null; agent: string; aidlc_version: string | null; connector_build: string | null; last_seen_at: Date | null; project: string; online: boolean; work_id: string | null }, expected: string | null): MachineItem =>
  ({ id: m.id, name: m.name, owner: m.owner, agent: m.agent, aidlcVersion: m.aidlc_version, lastSeenAt: iso(m.last_seen_at), project: m.project, online: m.online, outdated: outdated(m, expected), workId: m.work_id });

export async function status(user: User): Promise<StatusView> {
  const gates = await gateItems(user);
  const ms = await sql(`${machinesSql} left join members me on me.project_id=p.id and me.user_id=$1 where m.revoked_at is null and (${user.is_auditor ? "true" : "me.is_admin"}) order by m.name`, [user.id]);
  const expected = expectedConnectorBuild();
  return { stuck: gates.filter((g) => g.delivery?.status === "failed" || (g.delivery?.status === "queued" && !g.online)), machines: ms.map((m) => toMachine(m, expected)), ...(user.is_admin || user.is_auditor ? { mail: await mailStatus() } : {}) };
}

export async function projectAdmin(user: User, id: string): Promise<ProjectAdmin> {
  if (!seesAll(user)) await requireProjectAdmin(id, user);
  const [p] = await sql("select p.id,p.name,p.demo,p.plan,p.installed_stages,p.rules,p.owner_can_approve,p.one_many_roles,coalesce(os.rules,'[]') as org_rules,coalesce(os.lock_owner,false) as lock_owner,coalesce(os.lock_roles,false) as lock_roles,os.idle_minutes,coalesce(os.confirm_password,false) as confirm_password,coalesce(os.require_totp,false) as require_totp,coalesce(os.allowed_networks,'[]') as allowed_networks,os.audit_keep_days,coalesce(os.role_renames,'{}') as role_renames from projects p left join org_settings os on os.id=true where p.id=$1", [id]);
  const members = await sql(`select u.id,u.name,u.username,m.is_admin as "isAdmin",m.roles,u.disabled_at is not null as disabled,
      (select count(*)::int from machines mm where mm.project_id=$1 and mm.owner_id=u.id and mm.revoked_at is null) as machines
    from members m join users u on u.id=m.user_id where m.project_id=$1 order by u.name`, [id]);
  const others = await sql("select id,name,username from users where disabled_at is null and not is_auditor and id not in (select user_id from members where project_id=$1) order by name", [id]);
  const ms = await sql(`${machinesSql} where m.project_id=$1 and m.revoked_at is null order by m.name`, [id]);
  const hooks = p.demo ? [] : await sql<{ id: string; url: string; events: WebhookEvent[]; enabled: boolean; last_at: Date | null; last_error: string | null }>("select id,url,events,enabled,last_at,last_error from webhooks where project_id=$1 order by created_at", [id]);
  const expected = expectedConnectorBuild();
  // กฎที่มาจากชุดกฎอาจมีขั้นที่โปรเจกต์นี้ยังไม่ได้ติดตั้ง
  const found = await customStages(sql, id), stages = [...found, ...(p.rules as Rule[]).filter((r) => !isBuiltIn(r.stage) && !found.some((s) => s.slug === r.stage)).map((r) => ({ slug: r.stage, name: stageName(r.stage), phase: null }))];
  return { id: p.id, stages, plan: planView(p, found, ms), name: p.name, demo: p.demo, rules: allStages(stages).map(({ slug: stage }) => ({ stage, requirements: requirementsFor(stage, p.rules, p.role_renames) })), policy: { ownerCanApprove: p.owner_can_approve, oneManyRoles: p.one_many_roles }, org: { rules: p.org_rules, lockOwner: p.lock_owner, lockRoles: p.lock_roles, idleMinutes: p.idle_minutes, confirmPassword: p.confirm_password, requireTotp: p.require_totp, allowedNetworks: Array.isArray(p.allowed_networks) ? p.allowed_networks : [], auditKeepDays: p.audit_keep_days ?? null }, webhooks: hooks.map(webhookView), members, others, machines: ms.map((m) => toMachine(m, expected)) };
}
