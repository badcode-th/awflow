/** แปลงโฟลเดอร์ aidlc/ เป็นภาพล่าสุดที่ส่งขึ้นเว็บ อ่านอย่างเดียว */
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { loadStageDefs, RootFs, scanWorkspace, type AuditEvent, type IntentDetail } from "../../reader/src/index";
import type { InstalledStage, SnapshotRepo, SnapshotClosed, SnapshotDoc, SnapshotGate, SnapshotQuestion, SnapshotQuestionItem, WorkSnapshot } from "./protocol";
import { said } from "./chats";
import { installedStages, readPlan } from "./plan-file";
import { redact } from "./redact";
import { buildTrace, buildUnits } from "./units";
import { addCommits } from "./commits";
import { collectPushes } from "./pushes";
import { findRepos, forWeb } from "./repos";

export { redact };
const MAX_DOC = 512 * 1024;
const MAX_EVENTS = 300;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const field = (e: AuditEvent, k: string) => e.fields.find(([key]) => key === k)?.[1] ?? null;

export interface Binding { session: string; at: string }

export interface TurnRecord { session: string; endedAt: number; reply: string }
export interface TurnStore {
  load(work: string): Promise<TurnRecord | null>;
  save(work: string, turn: TurnRecord): Promise<void>;
}

export function fileTurnStore(file = path.join(process.env.AWFLOW_HOME ?? path.join(homedir(), ".awflow"), "turns.json")): TurnStore {
  const read = async (): Promise<Record<string, TurnRecord>> => {
    try {
      const value = JSON.parse(await readFile(file, "utf8")) as Record<string, TurnRecord>;
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  };
  return {
    async load(work) { return (await read())[work] ?? null; },
    async save(work, turn) {
      const all = await read();
      all[work] = turn;
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
      await chmod(file, 0o600).catch(() => {});
    },
  };
}

/** แชตของแต่ละงาน ดูจากไฟล์ผูกแชตของ AI-DLC เลือกอันที่ผูกล่าสุด */
export async function readBindings(root: string): Promise<Map<string, Binding>> {
  const dir = path.join(root, "aidlc", ".aidlc-engine", "sessions");
  const out = new Map<string, Binding>();
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const m = /^((?:sess_)?[0-9a-f-]{36}|\d{8}_\d{6}_[0-9a-f]+)\.binding\.json$/.exec(name);
    if (!m) continue;
    try {
      const b = JSON.parse(await readFile(path.join(dir, name), "utf8")) as { space?: string; intent?: string | null; boundAt?: string };
      if (!b.space || !b.intent) continue;
      const key = `${b.space}/${b.intent}`;
      const at = b.boundAt ?? "";
      if (!out.has(key) || out.get(key)!.at < at) out.set(key, { session: m[1], at });
    } catch {
      // ไฟล์กำลังถูกเขียน รอบหน้าอ่านใหม่
    }
  }
  return out;
}

/** ทุกแชตที่ผูกกับงานนี้ ไม่ใช่แค่อันล่าสุด */
async function chatsOf(root: string): Promise<Map<string, string[]>> {
  const dir = path.join(root, "aidlc", ".aidlc-engine", "sessions"), out = new Map<string, string[]>();
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const m = /^((?:sess_)?[0-9a-f-]{36}|\d{8}_\d{6}_[0-9a-f]+)\.binding\.json$/.exec(name);
    if (m) try {
      const b = JSON.parse(await readFile(path.join(dir, name), "utf8")) as { space?: string; intent?: string | null };
      if (b.space && b.intent) out.set(`${b.space}/${b.intent}`, [...(out.get(`${b.space}/${b.intent}`) ?? []), m[1]]);
    } catch { /* ไฟล์กำลังถูกเขียน รอบหน้าอ่านใหม่ */ }
  }
  return out;
}

/** ชื่อ repo ที่ AI-DLC บันทึกไว้กับงานใน intents.json */
async function namedRepos(fs: RootFs, spaces: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const space of spaces) try {
    const rows = JSON.parse((await fs.readText(`aidlc/spaces/${space}/intents/intents.json`)).text) as { repos?: unknown }[];
    for (const row of Array.isArray(rows) ? rows : []) if (Array.isArray(row?.repos)) for (const r of row.repos) if (typeof r === "string") out.add(r);
  } catch { /* ไม่มีรายการหรือกำลังถูกเขียน */ }
  return [...out].sort();
}

export interface QuestionRef { id: string; type: string; stage: string | null; unit: string | null; chat: string | null; askedAt: string | null }
export interface Scan {
  aidlcVersion: string | null;
  stages: InstalledStage[];
  plan: string[] | null;
  repos: SnapshotRepo[];
  works: WorkSnapshot[];
  sessions: Map<string, string>;
  questionRefs: Map<string, QuestionRef>;
  gateRefs: Map<string, string>;
}

export async function snapshot(root: string, options: { turns?: TurnStore; commits?: boolean } = {}): Promise<Scan> {
  const fs = new RootFs(root);
  const { snapshot: snap, details } = await scanWorkspace(fs, { preferredHarness: ".claude", cli: null });
  const defs = snap.selectedInstallation ? (await loadStageDefs(fs, snap.selectedInstallation)).defs : [];
  const perUnit = defs.filter((x) => x.phase === "construction" && x.forEach === "unit-of-work").map((x) => x.slug);
  const bindings = await readBindings(root), chats = await chatsOf(root);
  const repos = await findRepos(root, await namedRepos(fs, [...new Set([...details.values()].map((d) => d.space))]));
  const turns = options.turns ?? fileTurnStore();
  const sessions = new Map<string, string>();
  const questionRefs = new Map<string, QuestionRef>();
  const gateRefs = new Map<string, string>();
  const works: WorkSnapshot[] = [];
  for (const [key, d] of details) {
    const docs = await readDocs(fs, d);
    const ledger = questionLedger(d, docs, await engineStep(root, d));
    const gates = await openGates(d, docs, ledger.open, bindings.get(key)?.session ?? null);
    const questions = await buildQuestions(docs, ledger.open, bindings.get(key)?.session ?? null);
    for (const q of questions) questionRefs.set(`${key}/${q.question.key}`, q.ref);
    // แชตที่ gate ถูกถามแม่นกว่าการผูกล่าสุด
    const asked = lastGateEvent(d, gates[0]?.stage);
    const session = (asked && field(asked, "Question Chat")) || bindings.get(key)?.session;
    if (session) sessions.set(key, session);
    for (const gate of gates) {
      const gateQuestion = ledger.open.find((entry) => gate.key === `q:${entry.id}`);
      const gateSession = (gateQuestion && field(gateQuestion.event, "Question Chat")) || (gate.kind === "stage" && asked && field(asked, "Question Chat")) || bindings.get(key)?.session;
      if (gateSession) gateRefs.set(`${key}/${gate.key}`, gateSession);
    }
    const chat = await chatQuestion(key, session ?? null, d, turns, gates.length > 0 || questions.length > 0);
    if (chat) questionRefs.set(`${key}/${chat.key}`, { id: chat.key, type: "chat", stage: chat.stage, unit: null, chat: session ?? null, askedAt: chat.askedAt });
    const builtUnits = await buildUnits(fs, d, perUnit);
    const units = options.commits === false
      ? builtUnits.map(({ commits: _commits, uncommitted: _uncommitted, ...unit }) => unit as typeof builtUnits[number])
      : await addCommits(root, fs, d, builtUnits, repos);
    const pushed = options.commits === false ? null : await collectPushes(root, d, units, repos, chats.get(key) ?? []);
    const trace = await buildTrace(fs, d);
    works.push({ ...toWork(d, docs, gates, questions.map(({ question }) => question), ledger.closed, Boolean(session), chat, units, trace), ...pushed });
  }
  const inst = snap.installations.find((i) => i.harnessDir === snap.selectedInstallation);
  const stages = installedStages(defs);
  return { aidlcVersion: inst?.frameworkVersion ?? null, stages, plan: await readPlan(fs), repos: repos.map(forWeb).map((r) => (options.commits === false ? { ...r, web: null, host: null, branch: null } : r)), works, sessions, questionRefs, gateRefs };
}

async function readDocs(fs: RootFs, d: IntentDetail): Promise<SnapshotDoc[]> {
  const out: SnapshotDoc[] = [];
  for (const a of d.artifacts) {
    // memory.md เป็นสมุดจดของ agent ไม่ใช่เอกสารส่งต่อ
    if (a.kind !== "markdown" || a.name === "memory.md" || a.size > MAX_DOC) continue;
    const { text } = await fs.readText(a.path, MAX_DOC);
    out.push({ path: a.path, name: a.name, stage: a.stage, sha: sha(text), text: redact(text) });
  }
  return out;
}

const lastGateEvent = (d: IntentDetail, stage: string | undefined) =>
  stage ? d.events.filter((e) => e.type === "STAGE_AWAITING_APPROVAL" && e.stage === stage && !e.withdrawn).at(-1) : undefined;

interface LedgerEntry {
  id: string;
  type: string;
  stage: string | null;
  unit: string | null;
  askedAt: string | null;
  event: AuditEvent;
  file: string | null;
  /** คนพิมพ์ในแชตนั้นระหว่างที่คำถามยังเปิด */
  replied?: boolean;
}
interface Ledger { open: LedgerEntry[]; closed: SnapshotClosed[] }

const CHECKPOINT_TYPES: Record<string, string> = {
  "Consolidated Summary Confirmation": "summary-confirmation",
  "Construction Verification Command": "verification-command",
  "Construction Policy": "construction-policy",
  "Code Generation Plan Approval": "plan-approval",
  "plan-approval": "plan-approval",
  "Construction Unit Approval": "unit-checkpoint",
  "walking-skeleton": "unit-checkpoint",
  "construction-unit": "unit-checkpoint",
  "Swarm Batch Approval": "swarm-batch",
  "swarm-batch": "swarm-batch",
};
const ENGINE_ASK_TYPES = new Set(["scope-confirm", "compose-offer", "intent-pick", "unit-paused", "new-work-routing", "project-type", "construction-staffing", "repo-scope", "units-repos", "unit-plan-change", "guard-recovery", "unit-claim", "legacy-plan-approval-recovery", "team-handover", "repos-manifest", "unit-take", "unit-push", "unit-amend", "unit-signoff", "unit-turned-down", "unit-propose", "unit-move-onto", "unit-main-moved", "unit-to-fork", "unit-clone", "lead-plan-change", "intent-delete"]);
const STAGE_OWN_TYPES = new Set(["stage-question", "answer-mode", "learnings-note", "assumption-confirmation", "artifact-reuse", "summary-confirmation"]);
const ASKING_ROWS = new Set(["STAGE_AWAITING_APPROVAL", "DECISION_RECORDED", "QUESTION_ASKED", "QUESTION_SHOWN"]);

const questionType = (e: AuditEvent) => field(e, "Question Type") ?? (field(e, "Checkpoint") ? CHECKPOINT_TYPES[field(e, "Checkpoint")!] : e.type === "STAGE_AWAITING_APPROVAL" ? "gate" : null);
const sameStage = (entry: LedgerEntry, e: AuditEvent) => field(e, "Stage") === null || entry.stage === field(e, "Stage");

function closeMatches(entry: LedgerEntry, e: AuditEvent): boolean {
  const type = questionType(e);
  const unit = field(e, "Unit");
  const checkpoint = field(e, "Checkpoint");
  if (e.type === "QUESTION_WITHDRAWN" || e.type === "QUESTION_SUPERSEDED") return field(e, "Question Id") === entry.id;
  if (e.type === "QUESTION_ANSWERED" || e.type === "QUESTION_REPLIED") {
    const id = field(e, "Question Id");
    if (id) return id === entry.id;
    if (checkpoint) return type === entry.type && sameStage(entry, e) && (entry.unit === unit || unit === null || entry.type === "swarm-batch");
    return Boolean(type && ENGINE_ASK_TYPES.has(type) && entry.type === type);
  }
  if (e.type === "GATE_APPROVED" || e.type === "GATE_REJECTED") {
    if (checkpoint) return type === entry.type && (unit === null || entry.unit === unit || entry.type === "swarm-batch");
    return sameStage(entry, e) && (entry.unit === unit || unit === null) && (entry.type === "gate" || (e.type === "GATE_APPROVED" && (STAGE_OWN_TYPES.has(entry.type) || entry.type === "plan-approval")));
  }
  if (e.type === "PLAN_APPROVAL_RECORDED" || e.type === "PLAN_APPROVAL_SKIPPED" || e.type === "PLAN_APPROVAL_OVERRIDDEN") return entry.type === "plan-approval" && sameStage(entry, e) && (unit === null || entry.unit === unit);
  if (e.type === "VERIFICATION_COMMAND_RECORDED") return entry.type === "verification-command" && sameStage(entry, e);
  if (e.type === "CONSTRUCTION_POLICY_RECORDED") return entry.type === "construction-policy" && sameStage(entry, e);
  if (e.type === "SUMMARY_CONFIRMATION_RECORDED") return entry.type === "summary-confirmation" && sameStage(entry, e);
  if (e.type === "UNIT_OWNERSHIP_SET") return entry.type === "construction-staffing";
  if (e.type === "SYSTEM_INSTALL_ALLOWED") return entry.type === "system-install";
  if (e.type === "AUTONOMY_MODE_SET") return entry.type === "autonomy-choice";
  if (e.type === "REQUEST_ROUTED") return ENGINE_ASK_TYPES.has(entry.type);
  return false;
}

/** เรื่องที่ AI-DLC ใช้ค่าตั้งต้นแทนได้ถ้าคนพูดเรื่องอื่น จึงบอกว่าตอบแล้วได้เฉพาะเมื่อมีบันทึกของคำตอบ */
const DEFAULTED_ASKS = new Set(["construction-staffing", "repo-scope"]);
const openIds = (e: AuditEvent) => (field(e, "Open Questions") ?? "").split(",").map((x) => x.trim());

/** ขั้นที่ engine กำลังทำอยู่ อ่านอย่างเดียว ถ้าอ่านไม่ได้ให้ถือว่าไม่รู้ */
async function engineStep(root: string, d: IntentDetail): Promise<{ ask: string | null; at: number } | null> {
  try {
    const file = path.join(root, "aidlc", "spaces", d.space, "intents", d.dirName, ".aidlc-engine", "active-directive.json");
    const [text, info] = await Promise.all([readFile(file, "utf8"), stat(file)]);
    const m = JSON.parse(text);
    return m?.version === 2 && typeof m.kind === "string" ? { ask: m.kind === "ask" ? String(m.ask_type) : null, at: info.mtimeMs } : null;
  } catch { return null; }
}

function questionLedger(d: IntentDetail, docs: SnapshotDoc[], step: Awaited<ReturnType<typeof engineStep>>): Ledger {
  const rows = d.events.filter((e) => !e.withdrawn);
  const open: LedgerEntry[] = [];
  const closed: SnapshotClosed[] = [];
  const cutoff = Math.max(0, rows.length - 200);
  const close = (entry: LedgerEntry, e: AuditEvent, outcome: SnapshotClosed["outcome"]) => {
    const index = rows.indexOf(e);
    if (index >= cutoff && entry.type !== "gate") closed.push({ key: `q:${entry.id}`, outcome, at: e.timestamp });
  };
  const passed = (x: LedgerEntry): SnapshotClosed["outcome"] => (x.replied && !DEFAULTED_ASKS.has(x.type) ? "answered" : "closed");
  for (const e of rows) {
    const type = questionType(e);
    if (e.type === "QUESTION_SHOWN") continue;
    // AI-DLC แนบรหัสคำถามที่ยังเปิดไว้กับทุกข้อความของคน ถ้าไม่มีรหัสนี้แล้ว แปลว่าเรื่องนั้นจบไปโดยไม่มีบันทึกคำตอบ
    if (e.type === "HUMAN_TURN") {
      for (let i = open.length - 1; i >= 0; i--) {
        const x = open[i];
        if (!ENGINE_ASK_TYPES.has(x.type) || !field(x.event, "State Digest") || field(e, "Session") !== field(x.event, "Question Chat")) continue;
        if (openIds(e).includes(x.id)) x.replied = true;
        else { close(x, e, passed(x)); open.splice(i, 1); }
      }
      continue;
    }
    if (ASKING_ROWS.has(e.type) && field(e, "Question Id") && type) {
      const file = field(e, "Questions File")?.replace(/^<project-dir>[\\/]/, "").replaceAll("\\", "/") ?? null;
      for (let i = open.length - 1; i >= 0; i--) {
        const old = open[i];
        const sameFile = file !== null && old.file === file;
        const sameSlot = (ENGINE_ASK_TYPES.has(type) && ENGINE_ASK_TYPES.has(old.type)) || (type === old.type && old.stage === field(e, "Stage") && old.unit === field(e, "Unit"));
        if (sameFile || sameSlot) {
          close(old, e, "closed");
          open.splice(i, 1);
        }
      }
      open.push({ id: field(e, "Question Id")!, type, stage: field(e, "Stage"), unit: field(e, "Unit"), askedAt: e.timestamp, event: e, file });
      continue;
    }
    // คำตอบที่ไม่ระบุคำถาม หมายถึงเรื่องที่ถามล่าสุดของขั้นนั้น ส่วนคำถามในไฟล์ให้ไฟล์เป็นตัวบอก
    if (e.type === "QUESTION_ANSWERED" && !type && !field(e, "Question Id") && field(e, "Stage")) {
      const i = open.findLastIndex((x) => x.stage === field(e, "Stage") && STAGE_OWN_TYPES.has(x.type));
      if (i >= 0 && !(open[i].type === "stage-question" && questionFile(open[i], docs, open[i].stage))) { close(open[i], e, "answered"); open.splice(i, 1); }
      continue;
    }
    // แผนที่ขอแก้ไข AI-DLC บันทึกเป็น QUESTION_ANSWERED ที่มี Checkpoint ส่วนอนุมัติเป็น PLAN_APPROVAL_*
    const outcome = e.type === "GATE_APPROVED" || e.type.startsWith("PLAN_APPROVAL_") ? "approved" : e.type === "GATE_REJECTED" || (e.type === "QUESTION_ANSWERED" && type === "plan-approval") ? "changed" : e.type === "QUESTION_WITHDRAWN" || e.type === "QUESTION_SUPERSEDED" ? "closed" : "answered";
    for (let i = open.length - 1; i >= 0; i--) if (closeMatches(open[i], e)) {
      close(open[i], e, outcome);
      open.splice(i, 1);
    }
  }
  // engine ไปขั้นอื่นแล้ว เผื่อหนึ่งวินาทีเพราะเวลาในบันทึกละเอียดแค่วินาที
  if (step) for (let i = open.length - 1; i >= 0; i--) {
    const x = open[i];
    if (!ENGINE_ASK_TYPES.has(x.type) || !field(x.event, "State Digest") || step.ask === x.type || !x.askedAt || step.at <= Date.parse(x.askedAt) + 1000) continue;
    closed.push({ key: `q:${x.id}`, outcome: passed(x), at: new Date(step.at).toISOString() });
    open.splice(i, 1);
  }
  for (let i = open.length - 1; i >= 0; i--) {
    const file = open[i].type === "stage-question" ? questionFile(open[i], docs, open[i].stage) : null;
    if (!file || !/^\s*\[Answer\]:/m.test(file.text) || parseQuestions(file.text).length) continue;
    const last = rows.findLast((e) => e.type === "QUESTION_ANSWERED" && e.stage === open[i].stage);
    close(open[i], last ?? open[i].event, "answered");
    open.splice(i, 1);
  }
  return { open, closed };
}

async function openGates(d: IntentDetail, docs: SnapshotDoc[], openQuestions: LedgerEntry[], binding: string | null): Promise<SnapshotGate[]> {
  const gates: SnapshotGate[] = d.pending.filter((p) => p.kind === "approval-gate" && p.stage).map((p) => {
    const stage = p.stage!;
    const asked = lastGateEvent(d, stage);
    const mine = docs.filter((x) => x.stage === stage).map(({ path, name, sha }) => ({ path, name, sha })).sort((a, b) => a.path.localeCompare(b.path));
    const openedAt = asked?.timestamp ?? p.since;
    // การขอแก้ไขแต่ละครั้งเริ่มรอบใหม่ การถามซ้ำโดยไม่มีการแก้ไม่นับเป็นรอบ
    const round = 1 + d.events.filter((e) => e.type === "GATE_REJECTED" && e.stage === stage).length;
    return { key: `${round}:${openedAt ?? "unknown"}`, stage, openedAt, round, digest: sha(mine.map((x) => `${x.path}\0${x.sha}`).join("\n")), docs: mine, kind: "stage", unit: null, context: null };
  });
  for (const entry of openQuestions) {
    if (entry.type !== "plan-approval" && entry.type !== "unit-checkpoint" && entry.type !== "swarm-batch") continue;
    const stage = entry.stage ?? (entry.type === "plan-approval" ? "code-generation" : null);
    if (!stage) continue;
    const mine = checkpointDocs(docs, stage, entry.unit, entry.type === "plan-approval");
    const proof = entry.type === "plan-approval" ? "" : checkpointProof(d, entry);
    const changed = entry.type === "plan-approval" ? d.events.filter((e) => !e.withdrawn && (e.type === "GATE_REJECTED" || e.type === "QUESTION_ANSWERED") && e.stage === stage && field(e, "Checkpoint") && CHECKPOINT_TYPES[field(e, "Checkpoint")!] === "plan-approval" && (field(e, "Unit") === null || field(e, "Unit") === entry.unit)).length : 0;
    gates.push({ key: `q:${entry.id}`, stage, openedAt: entry.askedAt, round: 1 + changed, digest: sha(mine.map((x) => `${x.path}\0${x.sha}`).join("\n") + proof), docs: mine, kind: entry.type === "plan-approval" ? "plan" : "unit", unit: entry.unit, context: await transcriptContext(entry.event, field(entry.event, "Question Chat") ?? binding, entry.askedAt) });
  }
  return gates;
}

function toWork(d: IntentDetail, docs: SnapshotDoc[], gates: SnapshotGate[], questions: WorkSnapshot["questions"], closed: SnapshotClosed[], hasSession: boolean, chat: SnapshotQuestion | null, units: WorkSnapshot["units"], trace: WorkSnapshot["trace"]): WorkSnapshot {
  const names = d.events.map((e) => field(e, "Git Name")).filter(Boolean);
  // ขั้นเตรียมระบบผ่านเองเสมอ ไม่นับเป็นความคืบหน้าของงาน
  const plan = d.phases.filter((p) => p.id !== "initialization").flatMap((p) => p.stages).filter((s) => s.inPlan && s.state !== "skipped");
  return {
    space: d.space, dir: d.dirName, label: d.label, description: d.description && redact(d.description), scope: d.scope, lifecycle: d.lifecycle,
    completed: plan.filter((s) => s.state === "completed").length, planned: plan.length, currentStage: d.currentStage, lastActivity: d.lastActivity,
    hasSession, owner: names.at(-1) ?? null,
    openQuestions: d.pending.filter((p) => p.kind !== "approval-gate").map((p) => redact(p.title)),
    issues: d.issues.filter((i) => i.severity !== "info").map((i) => redact(i.message)),
    phases: d.phases.map((p) => ({
      id: p.id, name: p.name,
      stages: p.stages.map((s) => ({ slug: s.slug, name: s.name, number: s.number, state: s.state, inPlan: s.inPlan, completedAt: s.completedAt, revisions: s.revisionCount })),
    })),
    events: d.events.filter((e) => !e.withdrawn).slice(-MAX_EVENTS).map((e) => ({
      id: e.id, type: e.type, at: e.timestamp, stage: e.stage,
      text: redactNull(field(e, "Feedback") ?? field(e, "Person Reply") ?? field(e, "User Input") ?? field(e, "Error") ?? field(e, "Details") ?? field(e, "Decision") ?? field(e, "Question")),
    })),
    docs, gates, questions: chat ? [...questions, chat] : questions, closed, units, trace,
  };
}
const redactNull = (s: string | null) => (s === null ? null : redact(s).slice(0, 2000));

function checkpointDocs(docs: SnapshotDoc[], stage: string, unit: string | null, plan: boolean): { path: string; name: string; sha: string }[] {
  const names = plan ? new Set(["code-generation-plan.md", "unit-test-instructions.md"]) : null;
  const byUnit = docs.filter((d) => d.stage === stage && (!unit || pathHasPart(d.path, unit)) && (!names || names.has(d.name)));
  return byUnit.length ? byUnit.map(({ path, name, sha }) => ({ path, name, sha })).sort((a, b) => a.path.localeCompare(b.path)) : docs.filter((d) => d.stage === stage && (!names || names.has(d.name))).map(({ path, name, sha }) => ({ path, name, sha })).sort((a, b) => a.path.localeCompare(b.path));
}

function pathHasPart(value: string, part: string): boolean { return value.split("/").includes(part); }

function checkpointProof(d: IntentDetail, entry: LedgerEntry): string {
  const proofNames = /fingerprint|verified|evidence|run floors/i;
  const rows = d.events.filter((e) => !e.withdrawn && e.stage === entry.stage && (!entry.unit || field(e, "Unit") === entry.unit || e.id === entry.event.id));
  const fields = rows.flatMap((e) => e.fields.filter(([k]) => proofNames.test(k)).map(([k, v]) => [e.type, k, v] as const));
  return JSON.stringify(fields.sort((a, b) => a.join("\0").localeCompare(b.join("\0"))));
}

export function parseQuestions(text: string): SnapshotQuestionItem[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: SnapshotQuestionItem[] = [];
  let heading = "", body: string[] = [], options: { value: string; label: string }[] = [], answer: string | null = null, inEntry = false, seenOption = false;
  const finish = () => {
    if (!inEntry || !/^Q\d+\b/i.test(heading) || answer === null || answer.trim() && !/^_+$/.test(answer.trim())) return;
    const m = /^Q(\d+)\b/i.exec(heading)!;
    out.push({ key: `Q${m[1]}`, title: heading.replace(/^Q\d+[.)]?\s*/i, "").trim(), body: body.join("\n").trim(), options, multi: /select all that apply/i.test(`${heading}\n${body.join("\n")}`) });
  };
  for (const line of lines) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { finish(); heading = h[1]; body = []; options = []; answer = null; inEntry = !/^Sources$/i.test(heading); seenOption = false; continue; }
    if (!inEntry) continue;
    const a = /^\s*\[Answer\]:\s*(.*)$/.exec(line);
    if (a) { answer = a[1]; continue; }
    const o = /^\s*([A-Z])\.\s+(.+?)\s*$/.exec(line);
    if (o) { seenOption = true; if (o[1] !== "X") options.push({ value: o[1], label: o[2] }); continue; }
    if (!seenOption) body.push(line);
  }
  finish();
  return out;
}

/** engine เขียนเป็น JSON ส่วน agent เขียนเป็นรายการ ที่ขึ้นต้นด้วย | แบ่งด้วย | นอกนั้นแบ่งด้วยลูกน้ำ ตามที่ AI-DLC เขียน ข้อ X เว็บมีช่องให้พิมพ์อยู่แล้ว */
function rowOptions(raw: string | null): { value: string; label: string }[] {
  const text = (raw ?? "").trimStart();
  let list = text.startsWith("|") ? text.slice(1).split("|") : text.split(",");
  if (text.startsWith("[")) try { list = (JSON.parse(text) as unknown[]).map(String); } catch { /* ไม่ใช่ JSON ก็แบ่งด้วยลูกน้ำ */ }
  return list.map((x) => redact(x.trim())).filter((x) => x && !/^X\. /.test(x)).map((x) => ({ value: x, label: x }));
}

function questionFile(entry: Pick<LedgerEntry, "file" | "unit">, docs: SnapshotDoc[], stage: string | null): SnapshotDoc | null {
  const exact = entry.file && docs.find((d) => d.path === entry.file);
  if (exact) return exact;
  const slug = stage ? `${stage}-questions.md` : "";
  return docs.find((d) => d.name === slug && (!entry.unit || pathHasPart(d.path, entry.unit))) ?? docs.find((d) => /-questions\.md$/.test(d.name) && d.stage === stage && (!entry.unit || pathHasPart(d.path, entry.unit))) ?? null;
}

async function buildQuestions(docs: SnapshotDoc[], open: LedgerEntry[], binding: string | null): Promise<Array<{ question: SnapshotQuestion; ref: QuestionRef }>> {
  const out: Array<{ question: SnapshotQuestion; ref: QuestionRef }> = [];
  for (const { id, type, stage, unit, askedAt, event } of open.filter((x) => !["gate", "plan-approval", "unit-checkpoint", "swarm-batch"].includes(x.type))) {
    const file = type === "stage-question" ? questionFile({ unit, file: open.find((x) => x.id === id)!.file }, docs, stage) : null;
    const parsed = file ? parseQuestions(file.text) : [];
    const items = parsed.length ? parsed : [{ key: "answer", title: redact(field(event, "Decision") ?? field(event, "Question") ?? "agent รอคำตอบ"), body: "", options: rowOptions(field(event, "Options")), multi: false }];
    const chat = field(event, "Question Chat") ?? binding;
    out.push({
      question: { key: `q:${id}`, type, stage, unit, askedAt, digest: sha(JSON.stringify({ type, items })), context: await transcriptContext(event, chat, askedAt), items },
      ref: { id, type, stage, unit, chat, askedAt },
    });
  }
  return out;
}

async function transcriptContext(_event: AuditEvent, session: string | null, askedAt: string | null): Promise<string | null> {
  if (!session) return null;
  const since = askedAt ? Date.parse(askedAt) - 2 * 60_000 : -Infinity;
  const last = (await said(session)).findLast((x) => x.role === "assistant" && x.text && !(x.at < since));
  return last ? redact(last.text).slice(-20_000) : null;
}

async function chatQuestion(work: string, session: string | null, d: IntentDetail, turns: TurnStore, blocked: boolean): Promise<SnapshotQuestion | null> {
  const turn = await turns.load(work);
  if (!turn || !session || turn.session !== session || blocked || d.lifecycle === "complete") return null;
  const newer = await hasNewerHumanTurn(session, turn.endedAt);
  if (newer) return null;
  const item = { key: "answer", title: "agent รอคำตอบ", body: "", options: [], multi: false };
  return { key: `chat:${session}:${turn.endedAt}`, type: "chat", stage: d.currentStage?.slug ?? null, unit: null, askedAt: new Date(turn.endedAt).toISOString(), digest: sha(redact(turn.reply)), context: redact(turn.reply).slice(-20_000), items: [item] };
}

const hasNewerHumanTurn = async (session: string, after: number) => (await said(session)).some((x) => x.role === "user" && x.at > after);
